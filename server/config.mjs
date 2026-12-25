import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');

const DEFAULTS = {
  port: 4747,
  remote: { enabled: false, port: 4748 },
  appleTv: { url: 'http://127.0.0.1:8790', entity: '', apps: [] },
  homeAssistant: { url: '', token: '', name: 'Home', entities: [] },
  claude: { enabled: true, showTitles: true },
  music: { player: '' },
  weather: { name: '', latitude: null, longitude: null },
  screen: { tabs: [], hidden: [], clock24: null, keep: true, doorMinutes: 15 },
  games: {},
};

const FILE = path.join(ROOT, 'config.json');

function readUser(file) {
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`config.json is not valid JSON: ${e.message}`);
  }
}

/** Saves some settings and leaves the rest of config.json as it was. */
export function saveConfig(changes, file = FILE) {
  const user = readUser(file);
  for (const [k, v] of Object.entries(changes)) user[k] = { ...user[k], ...v };
  // Written beside it first, so a power cut can't leave half a file.
  fs.writeFileSync(`${file}.new`, `${JSON.stringify(user, null, 2)}\n`);
  fs.renameSync(`${file}.new`, file);
}

export function loadConfig(file = FILE) {
  const user = readUser(file);
  const out = {};
  for (const [k, v] of Object.entries(DEFAULTS)) {
    const isObject = v && typeof v === 'object' && !Array.isArray(v);
    out[k] = isObject ? { ...v, ...(user[k] || {}) } : (user[k] ?? v);
  }
  return out;
}
