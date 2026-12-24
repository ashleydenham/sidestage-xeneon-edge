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
  weather: { latitude: null, longitude: null },
  games: {},
};

export function loadConfig(file = path.join(ROOT, 'config.json')) {
  let user = {};
  if (fs.existsSync(file)) {
    try {
      user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error(`config.json is not valid JSON: ${e.message}`);
    }
  }
  const out = {};
  for (const [k, v] of Object.entries(DEFAULTS)) {
    const isObject = v && typeof v === 'object' && !Array.isArray(v);
    out[k] = isObject ? { ...v, ...(user[k] || {}) } : (user[k] ?? v);
  }
  return out;
}
