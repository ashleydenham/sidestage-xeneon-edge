// Finds time-stamped lyrics on LRCLIB (lrclib.net) and keeps them in data/lyrics.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA } from './config.mjs';

const API = 'https://lrclib.net/api';
const HEADERS = { 'User-Agent': 'Sidestage/0.1' };
const DIR = path.join(DATA, 'lyrics');
const MISS_TTL = 24 * 3600e3;

const toSeconds = (m, s) => Number(m) * 60 + Number(s);

/** Turns LRC text into [{ t, text, words? }]. Empty text marks the end of a phrase. */
export function parseLrc(lrc) {
  const lines = [];
  const offset = Number(/\[offset:\s*([+-]?\d+)\]/i.exec(lrc)?.[1] || 0) / 1000;
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const body = raw.replace(/\[\d+:\d+(?:\.\d+)?\]/g, '').trim();
    // "Enhanced" LRC also carries a stamp before each word.
    const words = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>\s*([^<]*)/g)]
      .map((w) => ({ t: toSeconds(w[1], w[2]) - offset, text: w[3].trim() }))
      .filter((w) => w.text);
    const text = body.replace(/<\d+:\d+(?:\.\d+)?>/g, '').replace(/\s+/g, ' ').trim();
    for (const s of stamps) {
      const line = { t: Math.max(0, toSeconds(s[1], s[2]) - offset), text };
      if (words.length && stamps.length === 1) line.words = words;
      lines.push(line);
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

/** Drops "(feat. X)", "(Official Video)" and "- 2011 Remaster", which stop titles from matching. */
export function cleanTitle(title) {
  return title
    .replace(/\s*[([](feat\.?|ft\.?|with) [^)\]]*[)\]]/gi, '')
    // YouTube titles carry these.
    .replace(/\s*[([][^)\]]*\b(official|video|audio|lyrics?|karaoke|visuali[sz]er|instrumental|remaster(ed)?)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*\b(remaster(ed)?|version|edit|mix|live|mono|stereo)\b.*$/i, '')
    .trim();
}

async function ask(route, params) {
  const url = `${API}/${route}?${new URLSearchParams(params)}`;
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`LRCLIB answered ${r.status}`);
  return r.json();
}

export function pickBest(results, duration) {
  const gap = (x) => (duration ? Math.abs((x.duration || 0) - duration) : 0);
  // A different-length recording would run out of step, so prefer the closest one.
  return [...results].sort((a, b) =>
    (a.syncedLyrics ? 0 : 1) - (b.syncedLyrics ? 0 : 1) || gap(a) - gap(b))[0] || null;
}

function shape(found) {
  if (!found) return { lines: null, plain: null };
  return {
    lines: found.syncedLyrics ? parseLrc(found.syncedLyrics) : null,
    plain: found.plainLyrics || null,
    instrumental: Boolean(found.instrumental),
    duration: found.duration || null,
  };
}

export async function findLyrics({ title, artist = '', album = '', duration = 0 }) {
  const key = crypto.createHash('sha1')
    .update(`${artist}|${title}|${Math.round(duration || 0)}`.toLowerCase()).digest('hex');
  const file = path.join(DIR, `${key}.json`);
  try {
    const hit = JSON.parse(await fs.readFile(file, 'utf8'));
    if (hit.lines || Date.now() - hit.at < MISS_TTL) return hit;
  } catch { /* not saved yet */ }

  let found = null;
  if (artist && duration) {
    found = await ask('get', {
      track_name: title, artist_name: artist, album_name: album || '', duration: Math.round(duration),
    });
  }
  if (!found?.syncedLyrics) {
    const results = await ask('search', { track_name: cleanTitle(title), artist_name: artist });
    const best = pickBest(results || [], duration);
    if (best && (best.syncedLyrics || !found)) found = best;
  }
  const out = { ...shape(found), at: Date.now() };
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(file, JSON.stringify(out));
  return out;
}

export async function searchSongs(q) {
  const results = (await ask('search', { q })) || [];
  const seen = new Set();
  return results.filter((r) => r.syncedLyrics).filter((r) => {
    const k = `${r.trackName}|${r.artistName}`.toLowerCase();
    return !seen.has(k) && seen.add(k);
  }).slice(0, 12).map((r) => ({
    title: r.trackName, artist: r.artistName, album: r.albumName, duration: r.duration,
  }));
}
