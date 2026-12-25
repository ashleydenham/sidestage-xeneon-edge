import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { ClaudeHistory } from './claude.mjs';
import { ROOT, loadConfig, saveConfig } from './config.mjs';
import { Guard } from './guard.mjs';
import { Home } from './home.mjs';
import { findLyrics, searchSongs } from './lyrics.mjs';
import { Music } from './music.mjs';
import { Pc } from './pc.mjs';
import { artJpeg } from './art.mjs';
import { TABS, checkSetting, tabOrder } from './settings.mjs';
import { Tv } from './tv.mjs';
import { Updates, VERSION } from './update.mjs';

const APPS = [...TABS, 'settings'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const PUBLIC = path.join(ROOT, 'public');

const config = loadConfig();
const home = new Home(config.homeAssistant);
const claude = config.claude.enabled ? new ClaudeHistory(config.claude) : null;
const tv = { now: null, at: 0 };
const tvRemote = new Tv(config.appleTv, home);
const music = new Music(config.music, home);
const guard = new Guard();
const updates = new Updates();
let heard = null; // which player was playing last
const screens = new Set();
let pc; // started once the port is ours
let weather = null;
let queue = [];
let solo = null; // a song sung without a player: { title, artist, duration, startedAt, heldAt }
let show = { app: null, n: 0 };
let lyrics = { key: null, data: null, loading: false, error: null };
const code = String(crypto.randomInt(100000, 1000000));
const remoteKey = crypto.randomBytes(24).toString('hex');

// ---------- what is playing ----------
async function pollTv() {
  try {
    const r = await fetch(`${config.appleTv.url}/now`, { signal: AbortSignal.timeout(2500) });
    tv.now = r.ok ? await r.json() : null;
    tv.at = Date.now();
  } catch { tv.now = null; }
}

const soloPosition = () => ((solo.heldAt ?? Date.now()) - solo.startedAt) / 1000;

function nowPlaying() {
  if (solo?.duration && soloPosition() > solo.duration + 3) solo = null;
  if (solo) {
    return { source: 'solo', title: solo.title, artist: solo.artist, album: '', duration: solo.duration,
      position: soloPosition(), at: Date.now(), playing: solo.heldAt === null, canSeek: true, art: null };
  }
  const j = music.now();
  const t = tv.now?.connected && tv.now.title ? {
    source: 'appletv', title: tv.now.title, artist: tv.now.artist || '', album: tv.now.album || '',
    duration: tv.now.duration || 0, position: tv.now.position || 0, at: tv.at, playing: Boolean(tv.now.playing),
    canSeek: Boolean(tv.now.features?.seek) || tvRemote.canSeek(tv.now.title), volume: Boolean(tv.now.features?.volstep), art: tv.now.art_id ? `/art/tv/${tv.now.art_id}` : null,
  } : null;
  const m = pc.media ? {
    source: 'pc', title: pc.media.title, artist: pc.media.artist || '', album: pc.media.album || '',
    duration: pc.media.duration, position: pc.media.position, at: pc.mediaAt, playing: pc.media.playing,
    canSeek: pc.media.canSeek, art: pc.artId && pc.artTitle === pc.media.title ? `/art/pc/${pc.artId}` : null,
  } : null;
  // Something playing wins. When everything is paused, stay with the one that was playing last.
  const all = [j, t, m].filter(Boolean);
  const now = all.find((x) => x.playing) || all.find((x) => x.source === heard) || t || m || j;
  heard = now?.source ?? heard;
  if (now?.source === 'music' && music.current.attributes.entity_picture_local) now.art = `/art/music/${encodeURIComponent(now.title)}`;
  return now;
}

function updateLyrics(now) {
  const key = now?.title ? `${now.title}|${now.artist}` : null;
  if (key === lyrics.key) return;
  const job = { key, data: null, loading: Boolean(key), error: null };
  lyrics = job;
  if (!key) return;
  findLyrics(now)
    .then((d) => { job.data = d; })
    .catch(() => {
      job.error = "Can't reach the lyrics service. Trying again in 20 seconds.";
      setTimeout(() => { if (lyrics === job) lyrics = { key: null }; }, 20000);
    })
    .finally(() => { job.loading = false; push(); });
}

function startSong(song) {
  // Held at zero, so you can press play at the same moment as the backing track.
  const at = Date.now();
  solo = song ? { ...song, startedAt: at, heldAt: at } : null;
}

async function transport(cmd, value) {
  if (solo) {
    const clock = solo.heldAt ?? Date.now();
    if (cmd === 'toggle' && solo.heldAt === null) solo.heldAt = Date.now();
    else if (cmd === 'toggle') {
      solo.startedAt += Date.now() - solo.heldAt;
      solo.heldAt = null;
    } else if (cmd === 'seek') solo.startedAt = clock - Math.max(0, Number(value) || 0) * 1000;
    else if (cmd === 'prev') solo.startedAt = clock;
    else if (cmd === 'next') startSong(queue.shift());
    return true;
  }
  const { source } = nowPlaying() || {};
  if (source === 'music') return music.transport(cmd, value);
  if (source === 'appletv' && ['louder', 'quieter'].includes(cmd)) return tvRemote.press(cmd === 'louder' ? 'volup' : 'voldown');
  if (['shuffle', 'repeat', 'louder', 'quieter'].includes(cmd)) return false;
  if (source === 'appletv') {
    if (cmd === 'seek' && !tv.now.features?.seek) return tvRemote.press('seek', value);
    const r = await fetch(`${config.appleTv.url}/cmd?${new URLSearchParams({ c: cmd, v: value ?? '' })}`,
      { signal: AbortSignal.timeout(8000) });
    const { ok } = await r.json();
    await pollTv();
    return ok;
  }
  return pc.command(cmd, value);
}

const text = (v, max = 200) => String(v ?? '').slice(0, max);
const cleanSong = (s) => (s?.title ? { id: crypto.randomUUID(), title: text(s.title), artist: text(s.artist),
  duration: Number(s.duration) || 0 } : null);

// ---------- state sent to the screen ----------
function remoteAddress() {
  const nets = Object.values(os.networkInterfaces()).flat().filter((n) => n.family === 'IPv4' && !n.internal);
  const lan = nets.find((n) => n.address.startsWith('192.168.')) || nets.find((n) => n.address.startsWith('10.')) || nets[0];
  return lan ? `${lan.address}:${config.remote.port}` : null;
}

function songState() {
  const now = nowPlaying();
  updateLyrics(now);
  let out = null;
  if (now) {
    const { at, ...rest } = now;
    out = { ...rest, position: now.position + (now.playing ? (Date.now() - at) / 1000 : 0) };
  }
  return { now: out, queue, lyrics: { key: lyrics.key, loading: lyrics.loading, error: lyrics.error } };
}

function fullState() {
  const { hidden, clock24, keep, doorMinutes } = config.screen;
  return { ...songState(), show, screen: { tabs: tabOrder(config.screen.tabs), hidden, clock24, keep, doorMinutes }, version: VERSION, music: music.state(), pc: pc.stats(), game: pc.game, claude: claude?.summary ?? null, weather,
    home: home.state(), tv: tvRemote.state(tv.now), remote: config.remote.enabled ? { address: remoteAddress(), code } : null };
}

function push() {
  if (!screens.size) return;
  const data = `data: ${JSON.stringify(fullState())}\n\n`;
  screens.forEach((res) => res.write(data));
}

async function pollWeather() {
  const { latitude, longitude } = config.weather;
  if (latitude === null || longitude === null) { weather = null; return; }
  const q = new URLSearchParams({ latitude, longitude, current: 'temperature_2m,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min', timezone: 'auto', forecast_days: 1 });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(8000) });
  const d = await r.json();
  weather = { temp: d.current.temperature_2m, code: d.current.weather_code,
    high: d.daily.temperature_2m_max[0], low: d.daily.temperature_2m_min[0] };
}

// ---------- settings ----------
async function findPlaces(q) {
  if (q.trim().length < 2) return [];
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q.trim(), count: 8 })}`,
    { signal: AbortSignal.timeout(8000) });
  const { results = [] } = await r.json();
  return results.map((p) => ({ name: p.name, area: [p.admin1, p.country].filter(Boolean).join(', '), latitude: p.latitude, longitude: p.longitude }));
}

/** Everything the Settings screen shows. The Home Assistant token is deliberately not part of it. */
const settings = () => ({ home: home.choices(), tv: tvRemote.choices(), weather: config.weather,
  claude: { enabled: config.claude.enabled, showTitles: config.claude.showTitles },
  remote: config.remote.enabled ? { address: remoteAddress(), code } : null });

async function changeSetting(name, value) {
  const changes = checkSetting(name, value);
  if (!changes) return false;
  saveConfig(changes);
  for (const [k, v] of Object.entries(changes)) Object.assign(config[k], v);
  if (changes.homeAssistant) home.choose(changes.homeAssistant);
  if (changes.screen) guard.set(config.screen.keep);
  if (changes.music) { music.wanted = changes.music.player; await music.poll(); }
  if (changes.appleTv) tvRemote.apps = changes.appleTv.apps;
  if (changes.weather) await pollWeather().catch((e) => console.error(`Weather: ${e.message}`));
  if (changes.claude) claude?.refresh().then(push, () => {}); // a first look through can take a minute
  if (changes.remote) await (changes.remote.enabled ? startRemote() : stopRemote());
  return true;
}

function every(ms, name, job) {
  const run = async () => {
    try { await job(); } catch (e) { console.error(`${name}: ${e.message}`); }
    setTimeout(run, ms);
  };
  run();
}

// ---------- web server ----------
const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 20000) { reject(new Error('Too large')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { reject(new Error('Not JSON')); } });
    req.on('error', reject);
  });
}

function serveFile(res, name) {
  const file = path.resolve(PUBLIC, `.${path.posix.normalize(`/${name}`)}`);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, { error: 'Not found' });
  }
  return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
}

/** Requests that both the screen and the phone or Mac remote may make. */
async function sharedPost(route, b) {
  switch (route) {
    case '/api/show':
      if (!APPS.includes(b.app)) return false;
      show = { app: b.app, n: show.n + 1 };
      return true;
    case '/api/transport':
      return ['toggle', 'next', 'prev', 'seek', 'shuffle', 'repeat', 'louder', 'quieter'].includes(b.cmd) && transport(b.cmd, b.value);
    case '/api/sing': {
      const song = queue.find((s) => s.id === b.id) || cleanSong(b);
      if (!song) return false;
      queue = queue.filter((s) => s.id !== song.id);
      startSong(song);
      show = { app: 'sing', n: show.n + 1 };
      return true;
    }
    case '/api/stop': solo = null; return true;
    case '/api/queue': {
      const song = cleanSong(b);
      if (!song || queue.length >= 50) return false;
      queue.push(song);
      return true;
    }
    case '/api/unqueue': queue = queue.filter((s) => s.id !== b.id); return true;
    default: return undefined;
  }
}

async function answerPost(res, result) {
  const ok = await result;
  push();
  return ok === undefined ? send(res, 404, { error: 'Not found' }) : send(res, ok ? 200 : 400, { ok: Boolean(ok) });
}

async function screenRequest(req, res) {
  // Only pages opened on this PC: stops other websites reaching in through DNS tricks.
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) return send(res, 403, { error: 'Local only' });
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (req.method === 'POST') {
    // Other sites cannot send this header without permission.
    if (req.headers['x-sidestage'] !== '1') return send(res, 403, { error: 'Missing header' });
    const b = await readBody(req);
    if (p === '/api/home') return answerPost(res, home.act(text(b.id), text(b.action, 20), b.value));
    if (p === '/api/settings') return answerPost(res, changeSetting(text(b.name, 20), b.value));
    if (p === '/api/music') {
      const played = await music.play(b);
      if (played) { solo = null; show = { app: 'sing', n: show.n + 1 }; }
      return answerPost(res, played);
    }
    if (p === '/api/update') return answerPost(res, updates.install(leave));
    if (p === '/api/tv') return answerPost(res, tvRemote.press(text(b.cmd, 20), b.value));
    return answerPost(res, sharedPost(p, b));
  }
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(`data: ${JSON.stringify(fullState())}\n\n`);
    screens.add(res);
    return req.on('close', () => screens.delete(res));
  }
  if (p === '/api/settings') return send(res, 200, settings());
  if (p === '/api/places') return send(res, 200, await findPlaces(text(url.searchParams.get('q'), 80)));
  if (p === '/api/update') return send(res, 200, await updates.check());
  if (p === '/api/music') return send(res, 200, await music.browse(Object.fromEntries(['list', 'uri', 'q'].map((k) => [k, text(url.searchParams.get(k), 260)]))));
  if (p === '/api/lyrics') return send(res, 200, { ...(lyrics.data || {}), key: lyrics.key });
  if (p === '/api/search') return send(res, 200, await searchSongs(text(url.searchParams.get('q'))));
  if (p.startsWith('/art/pc/') && pc.art) return send(res, 200, pc.art, pc.art[0] === 0x89 ? 'image/png' : 'image/jpeg');
  if (p.startsWith('/art/music/')) {
    const from = music.current?.attributes?.entity_picture_local;
    if (!from?.startsWith('/api/')) return send(res, 404, { error: 'No artwork' });
    const r = await fetch(home.url + from, { signal: AbortSignal.timeout(6000) });
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\/(png|jpe?g|webp)$/.test(type)) return send(res, 404, { error: 'No artwork' });
    return send(res, 200, Buffer.from(await r.arrayBuffer()), type);
  }
  if (p.startsWith('/art/tv/')) {
    const r = await fetch(`${config.appleTv.url}/art`, { signal: AbortSignal.timeout(4000) });
    const type = r.headers.get('content-type') || '';
    if (r.ok && /^image\/hei[cf]$/.test(type)) return send(res, 200, await artJpeg(p, Buffer.from(await r.arrayBuffer())), 'image/jpeg');
    if (!r.ok || !/^image\/(png|jpe?g|webp)$/.test(type)) return send(res, 404, { error: 'No artwork' });
    return send(res, 200, Buffer.from(await r.arrayBuffer()), type);
  }
  return serveFile(res, p === '/' || APPS.includes(p.slice(1)) ? 'index.html' : p);
}

// The remote is a separate server with a short list of requests: no home controls, no Claude history.
let misses = 0;
let lockedUntil = 0;
async function pair(req, res) {
  const b = await readBody(req);
  if (Date.now() < lockedUntil) {
    return send(res, 429, { error: 'Too many tries. Wait a minute, then enter the code again.' });
  }
  if (text(b.code, 6) !== code) {
    misses += 1;
    if (misses >= 5) { misses = 0; lockedUntil = Date.now() + 60e3; }
    return send(res, 401, { error: "That code doesn't match the one on the screen." });
  }
  misses = 0;
  res.setHeader('Set-Cookie', `sidestage=${remoteKey}; HttpOnly; SameSite=Strict; Path=/`);
  return send(res, 200, { ok: true });
}

async function remoteRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (req.method === 'GET' && p === '/') return serveFile(res, 'remote.html');
  if (req.method === 'POST' && req.headers['x-sidestage'] !== '1') return send(res, 403, { error: 'Missing header' });
  if (req.method === 'POST' && p === '/api/pair') return pair(req, res);
  if (!(req.headers.cookie || '').split(/;\s*/).includes(`sidestage=${remoteKey}`)) {
    return send(res, 401, { error: 'Enter the code' });
  }
  if (req.method === 'POST') return answerPost(res, sharedPost(p, await readBody(req)));
  if (p === '/api/state') return send(res, 200, { ...songState(), show });
  if (p === '/api/search') return send(res, 200, await searchSongs(text(url.searchParams.get('q'))));
  return send(res, 404, { error: 'Not found' });
}

const serve = (handler) => http.createServer((req, res) => {
  handler(req, res).catch((e) => (res.headersSent ? res.end() : send(res, 502, { error: e.message })));
});

let remote = null;
function startRemote() {
  if (remote) return;
  remote = serve(remoteRequest);
  remote.on('error', (e) => { remote = null; console.error(`The remote could not start: ${e.message}`); });
  remote.listen(config.remote.port, '0.0.0.0', () => console.log(`Remote: http://${remoteAddress()}  code ${code}`));
}
function stopRemote() {
  remote?.close();
  remote?.closeAllConnections();
  remote = null;
}

const screen = serve(screenRequest);
screen.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is in use. Sidestage may already be running.` : e.message);
  process.exit(1);
});
screen.listen(config.port, '127.0.0.1', () => {
  pc = new Pc(config);
  console.log(`Sidestage: http://127.0.0.1:${config.port}`);
  every(1500, 'Apple TV', pollTv);
  every(3000, 'Home Assistant', () => home.refresh());
  every(1000, 'Music', () => music.poll());
  guard.set(config.screen.keep);
  every(15 * 60e3, 'Weather', pollWeather);
  if (claude) every(10000, 'Claude history', () => claude.refresh());
  setInterval(push, 1000);
  if (config.remote.enabled) startRemote();
});
function leave() { pc?.stop(); guard.stop(); setTimeout(() => process.exit(0), 100); }
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, leave);
