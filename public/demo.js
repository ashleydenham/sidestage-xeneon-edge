// Made-up data, so the apps can be tried with nothing connected. Open /?demo to see it.
// The song was written for this demo and is covered by the same licence as the code.
import { hsCss } from './icons.js';

const LINES = [
  [4, 'Leave the kitchen light on, I am coming home'],
  [8.2, 'Shoes beside the doorway, rain on every stone'],
  [12.4, 'Half a tune is playing from another room'],
  [16.6, 'You were never quiet, so I sing it too'],
  [21, ''],
  [27, 'Turn it up, turn it up'],
  [29.6, 'Let the neighbours learn the words'],
  [32.8, 'Turn it up, turn it up'],
  [35.4, 'We are louder than we ever were'],
  [39.5, ''],
  [44, 'Leave the kitchen light on, leave the window wide'],
  [48.2, 'Every song we ruined kept the cold outside'],
  [52.4, 'Pass me the good microphone, the one shaped like a spoon'],
  [57, 'We can hold the last note underneath the moon'],
  [62, ''],
];
const LYRICS = { key: 'demo', lines: LINES.map(([t, text]) => ({ t, text })), plain: null };
const began = performance.now();
const jump = Number(new URLSearchParams(location.search).get('t'));
let offset = Number.isFinite(jump) && jump > 0 ? jump : 9;
let playing = true;
let heldAt = 0;
const queue = [{ id: 'q1', title: 'Second Kettle', artist: 'The Spare Rooms', duration: 201 }];
const clockNow = () => (playing ? (performance.now() - began) / 1000 : heldAt);
const position = () => (offset + clockNow()) % 68;

const hour = 3600e3;
const today = (h, m = 0) => new Date().setHours(h, m, 0, 0);
const run = (from, minutes) => Array.from({ length: Math.ceil(minutes / 5) }, (_, i) => from + i * 300e3);
const now = Date.now();
const start = Math.max(today(0, 5), now - 9 * hour);
const at = (share) => Math.floor((start + (now - start) * share) / 300e3) * 300e3;
const claude = {
  slotMs: 300e3, sessionsToday: 5, activeMsToday: 3.4 * hour, tokensToday: 184200,
  today: [
    { id: '1', name: 'Karaoke app for the Edge', slots: [...run(at(0.62), 45), ...run(at(0.9), 40)], last: now, state: 'working' },
    { id: '2', name: 'Plan the garden lights', slots: [...run(at(0.7), 30), ...run(at(0.88), 20)], last: now - 9 * 60e3, state: 'waiting' },
    { id: '3', name: 'Camera mount for the shelf', slots: run(at(0.4), 70), last: at(0.55), state: 'done' },
    { id: '4', name: 'Fix the lamp automation', slots: [...run(at(0.18), 30), ...run(at(0.33), 25)], last: at(0.37), state: 'done' },
    { id: '5', name: 'Best build for my sorcerer', slots: run(at(0.02), 35), last: at(0.1), state: 'done' },
  ],
  topics: [['Smart home and servers', 21], ['Setting up computers', 14], ['Making and 3D printing', 9], ['Games', 6], ['Music and TV', 5], ['Writing', 2]]
    .map(([name, h]) => ({ name, ms: h * hour })),
  limits: { fiveHour: { used: 42, resetsAt: now + 2.2 * hour }, week: { used: 61, resetsAt: now + 52 * hour } },
};
const tv = { ready: true, name: 'Lounge Apple TV', on: true, power: true, volume: true, playing: true, title: 'Kitchen Light', by: 'The Spare Rooms', app: 'Music',
  apps: ['Netflix', 'YouTube', 'Disney+', 'Music', 'TV', 'Spotify', 'Prime Video', 'Sing'] };
const light = (id, name, level, dimmable = true, rgb = null, hs = null) => ({ id: `light.${id}`, kind: 'light', name, level, on: level > 0, dimmable,
  ...(rgb && { rgb, hs, colour: true, kelvins: [2200, 6500] }) });
const items = [
  light('kitchen', 'Kitchen', 100), light('lounge', 'Lounge strip', 45, true, [176, 38, 255], [278, 85]), light('hall', 'Hallway', 0), light('desk', 'Desk lamp', 70, true, [0, 200, 255], [193, 100]),
  light('bedroom', 'Bedroom', 0), light('workshop', 'Workshop', 85), light('porch', 'Porch', 100, false),
  { id: 'switch.stage', kind: 'switch', name: 'Party lights', on: true },
  { id: 'scene.karaoke', kind: 'scene', name: 'Karaoke night' }, { id: 'scene.game', kind: 'scene', name: 'Game time' },
  { id: 'scene.movie', kind: 'scene', name: 'Movie' }, { id: 'scene.bed', kind: 'scene', name: 'Goodnight' },
  { id: 'climate.lounge', kind: 'climate', name: 'Lounge', now: 21.5, target: 21, mode: 'heat' },
];
let tick = 0;
const screen = { tabs: ['clock', 'sing', 'game', 'claude', 'home', 'tv', 'timer'], hidden: [], clock24: null, keep: true, doorMinutes: 15 };
const players = [{ id: 'media_player.lounge', name: 'Lounge TV' }, { id: 'media_player.kitchen', name: 'Kitchen speaker' }];
const music = { ready: true, player: players[0], players };
const mix = { shuffle: false, repeat: 'off' };
const cover = (a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path fill="${a}" d="M0 0h9v9H0z"/><circle fill="${b}" cx="6" cy="5" r="3"/></svg>`)}`;
const playlists = [['Friday karaoke', '#b026ff', '#ffd23f'], ['Power ballads', '#d8344f', '#ffc9a8'], ['Kitchen dancing', '#0a8f88', '#ffe27a'], ['Duets', '#2a57d6', '#ff9ec0'], ['Songs Mum knows', '#c8641b', '#fff0c9'], ['Road trip', '#3b7d2b', '#d9f28a'],
  ['Two thousands', '#5b2bb8', '#6ee7ff'], ['Slow ones', '#1d3b52', '#9cc9e8'], ['Musicals', '#8c1040', '#ffd23f'], ['Around the house', '#7a6a10', '#fff5b8']].map(([title, a, b], n) => ({ uri: `demo://playlist/${n}`, type: 'playlist', title, artist: '', image: cover(a, b) }));
const songs = ['Kitchen Light', 'Second Kettle', 'Louder Than We Were', 'The Good Microphone', 'Rain on Every Stone', 'Half a Tune', 'Window Wide', 'Every Song We Ruined', 'Underneath the Moon'].map((title, n) => ({ uri: `demo://track/${n}`, type: 'track', title, artist: 'The Spare Rooms', image: playlists[n].image }));
const settings = { home: { name: 'Home', ready: true, error: null, chosen: items.map((i) => ({ id: i.id, name: '' })),
  all: [...items.map(({ id, kind, name }) => ({ id, kind, name })), { id: 'light.garden', kind: 'light', name: 'Garden' }, { id: 'cover.garage', kind: 'cover', name: 'Garage door' },
    { id: 'media_player.kitchen', kind: 'media_player', name: 'Kitchen speaker' }] },
tv: { all: [...tv.apps, 'Plex', 'Photos', 'Podcasts'], chosen: tv.apps }, weather: { name: 'Exampleville', latitude: 0, longitude: 0 },
claude: { enabled: true, showTitles: true }, remote: null };
function change({ name, value }) {
  if (name in screen) screen[name] = value;
  if (name === 'musicPlayer') music.player = players.find((p) => p.id === value);
  if (name === 'homeName') settings.home.name = value;
  if (name === 'entities') settings.home.chosen = value;
  if (name === 'tvApps') { settings.tv.chosen = value; tv.apps = value; }
  if (name === 'weather') settings.weather = value || { name: '', latitude: null, longitude: null };
  if (name === 'claudeTitles') settings.claude.showTitles = value;
  if (name === 'remote') settings.remote = value ? { address: '192.0.2.10:4748', code: '123456' } : null;
}
const wave = (base, size, speed) => base + size * Math.sin(tick / speed) + size * 0.5 * Math.sin(tick / (speed * 0.31)) + Math.random() * 4;
let listener;
function set(i, b) {
  const x = { ...items[i] };
  if (b.action === 'level') { x.level = b.value; x.on = b.value > 0; }
  if (b.action === 'temperature') x.target = b.value;
  if (b.action === 'colour') Object.assign(x, { hs: b.value, kelvin: undefined, rgb: hsCss(...b.value).match(/\d+/g).map(Number) });
  if (b.action === 'white') Object.assign(x, { kelvin: b.value, rgb: b.value < 4000 ? [255, 185, 110] : [242, 246, 255] });
  if (['colour', 'white'].includes(b.action) && !x.on) Object.assign(x, { on: true, level: 100 });
  if (b.action === 'tap' && x.kind !== 'scene') { x.on = !x.on; if (x.kind === 'light') x.level = x.on ? 100 : 0; }
  items[i] = x;
}

function state() {
  tick += 1;
  const gpu = Math.min(99, wave(78, 11, 17));
  return {
    screen: { ...screen }, now: { source: 'music', volume: true, ...mix, title: 'Kitchen Light', artist: 'The Spare Rooms', duration: 68, position: position(), playing, canSeek: true, art: null },
    lyrics: { key: 'demo', loading: false, error: null }, queue, music: { ...music }, show: { app: null, n: 0 },
    pc: { cpu: Math.min(99, wave(38, 12, 11)), memUsed: 19.4 * 1024 ** 3, memTotal: 32 * 1024 ** 3,
      gpu: { name: 'Graphics card', load: gpu, temp: Math.round(58 + gpu / 12), memUsed: 9120, memTotal: 12282, watts: 120 + gpu * 1.4 } },
    game: { name: 'Lanterns of the Deep', startedAt: now - 1.7 * hour }, claude, home: { name: settings.home.name, ready: true, error: null, items }, tv: { ...tv },
    weather: { temp: 24.3, code: 2, high: 29, low: 17 }, remote: null,
  };
}

export const get = async (path) => (path === '/api/settings' ? structuredClone(settings) : path.startsWith('/api/places') ? [{ name: 'Exampleville', area: 'Demo', latitude: 0, longitude: 0 }] : path.startsWith('/api/lyrics') ? LYRICS : path === '/api/update' ? { version: '0.2.0', git: false, next: null, notes: '' } : path === '/api/music?list=playlists' ? playlists : path.startsWith('/api/music') ? songs : [
  { title: 'Kitchen Light', artist: 'The Spare Rooms', duration: 68 }, { title: 'Second Kettle', artist: 'The Spare Rooms', duration: 201 }]);

export async function post(path, b) {
  if (path === '/api/settings') change(b);
  if (path === '/api/transport' && b.cmd === 'toggle') {
    if (playing) { heldAt = clockNow(); playing = false; } else { playing = true; offset += heldAt - clockNow(); }
  }
  if (path === '/api/transport' && (b.cmd === 'seek' || b.cmd === 'prev')) offset = (b.value || 0) - clockNow() + 68;
  if (path === '/api/transport' && b.cmd === 'shuffle') mix.shuffle = !mix.shuffle;
  if (path === '/api/transport' && b.cmd === 'repeat') mix.repeat = { off: 'all', all: 'one', one: 'off' }[mix.repeat];
  if (path === '/api/music') offset = 3 - clockNow() + 68;
  if (path === '/api/queue') queue.push({ ...b, id: String(Math.random()) });
  if (path === '/api/unqueue') queue.splice(queue.findIndex((s) => s.id === b.id), 1);
  if (path === '/api/tv') {
    if (b.cmd === 'play') tv.playing = !tv.playing;
    if (b.cmd === 'sleep' || b.cmd === 'wake') tv.on = b.cmd === 'wake';
    if (b.cmd === 'app') tv.app = b.value;
  }
  if (path === '/api/home' && b.id === 'lights') {
    items.forEach((x, n) => { if (x.colour) set(n, b); });
  } else if (path === '/api/home') {
    const i = items.findIndex((x) => x.id === b.id);
    if (i >= 0) set(i, b);
  }
  listener?.(state());
  return true;
}

export function listen(f) {
  listener = f;
  // Fill the chart first, so it does not start empty.
  setTimeout(() => { for (let i = 0; i < 180; i += 1) f(state()); }, 0);
  setInterval(() => f(state()), 1000);
}
