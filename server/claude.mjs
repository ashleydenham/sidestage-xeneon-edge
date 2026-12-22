// Summarises Claude Code's own history files. Everything stays on this computer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { DATA } from './config.mjs';

const HOME = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const SLOT = 5 * 60e3; // activity is counted in five-minute slots
const DAY = 24 * 3600e3;
const KEEP_DAYS = 30;

// First match wins, so the specific topics come before the broad ones.
const TOPICS = [
  ['Making and 3D printing', /3d ?print|printer|filament|\bstl\b|esp32|arduino|raspberry|\bpi zero\b|clamp|solder|rotary|\bcad\b/i],
  ['Music and TV', /karaoke|lyric|apple ?tv|spotify|airplay|soundbar|speaker|jellyfin|\bplex\b|\btv\b|playlist/i],
  ['Smart home and servers', /home ?assistant|home ?lab|server|\bnas\b|docker|network|router|camera|solar|tapo|zigbee|tailscale|\bssh\b/i],
  ['Games', /\bgam(e|es|er|ing)\b(?! pc)|steam|minecraft|diablo|path of exile|\bpoe ?2?\b|warcraft|aion|\bbuild guide\b/i],
  ['Setting up computers', /windows|gaming pc|\bpc\b|\bmac\b|driver|bluetooth|keyboard|monitor|screen|startup|icue|install/i],
  ['Writing', /email|letter|message|essay|resume|draft|rewrite|proofread/i],
  ['Code', /\bcode|\bbug|refactor|\bapi\b|\bapp\b|website|deploy|github|\btest|function|script|typescript|python/i],
];

export function topicOf(text) {
  return TOPICS.find(([, re]) => re.test(text))?.[0] || 'Everything else';
}

export function projectName(cwd) {
  const base = String(cwd || '').split(/[\\/]/).filter(Boolean).pop() || 'Unknown';
  return /^scratch-\d{4}/.test(base) ? 'Quick chats' : base;
}

const blank = () => ({
  offset: 0, title: '', prompt: '', cwd: '', slots: {}, tokens: {}, last: 0, waiting: false,
});

/** Adds one history line to a session. Exported for the tests. */
export function readEntry(s, line) {
  let e;
  try { e = JSON.parse(line); } catch { return; }
  if (e.type === 'custom-title' || e.type === 'ai-title') {
    s.title = e.customTitle || e.aiTitle || s.title;
    return;
  }
  if (e.type !== 'user' && e.type !== 'assistant') return;
  const at = Date.parse(e.timestamp);
  if (!at) return;
  if (e.cwd && !s.cwd) s.cwd = e.cwd;
  s.last = Math.max(s.last, at);
  s.slots[Math.floor(at / SLOT)] = 1;
  const content = e.message?.content;
  if (e.type === 'user') {
    s.waiting = false;
    const text = typeof content === 'string' ? content : content?.find?.((c) => c.type === 'text')?.text;
    if (!s.prompt && text && !e.isMeta && !text.startsWith('<')) s.prompt = text.slice(0, 300);
  } else {
    s.waiting = e.message?.stop_reason === 'end_turn';
    // One reply is written as several lines that repeat the same usage, so count each reply once.
    const id = e.message?.id || e.uuid;
    const n = e.message?.usage?.output_tokens || 0;
    const day = new Date(at).toDateString();
    if (id !== s.replyId) { s.replyId = id; s.replyTokens = 0; }
    s.tokens[day] = (s.tokens[day] || 0) + Math.max(0, n - s.replyTokens);
    s.replyTokens = Math.max(n, s.replyTokens);
  }
}

export function summarise(sessions, { now = Date.now(), showTitles = true } = {}) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const topics = new Map();
  const today = [];
  const activeSlots = new Set();
  let tokensToday = 0;
  for (const [id, s] of Object.entries(sessions)) {
    if (!s.last) continue;
    const slots = Object.keys(s.slots).map((k) => k * SLOT);
    const recent = slots.filter((t) => t > now - KEEP_DAYS * DAY).length;
    if (recent) {
      // The title and the first request say the most; the folder only breaks a tie.
      let topic = topicOf(`${s.title} ${s.prompt}`);
      if (topic === 'Everything else') topic = topicOf(projectName(s.cwd));
      topics.set(topic, (topics.get(topic) || 0) + recent * SLOT);
    }
    const mine = slots.filter((t) => t >= midnight && t <= now);
    if (!mine.length) continue;
    mine.forEach((t) => activeSlots.add(t));
    tokensToday += s.tokens[new Date(now).toDateString()] || 0;
    today.push({
      id: id.slice(0, 8),
      name: (showTitles && s.title) || projectName(s.cwd),
      slots: mine.sort((a, b) => a - b),
      last: s.last,
      state: now - s.last < 90e3 && !s.waiting ? 'working'
        : s.waiting && now - s.last < 30 * 60e3 ? 'waiting' : 'done',
    });
  }
  return {
    slotMs: SLOT,
    today: today.sort((a, b) => b.last - a.last).slice(0, 6),
    sessionsToday: today.length,
    activeMsToday: activeSlots.size * SLOT,
    tokensToday,
    topics: [...topics].map(([name, ms]) => ({ name, ms })).sort((a, b) => b.ms - a.ms),
  };
}

const CACHE = path.join(DATA, 'claude-history.json');

export class ClaudeHistory {
  constructor(options) {
    this.options = options;
    this.sessions = {};
    this.busy = false;
    this.summary = null;
    try { this.sessions = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* first run */ }
  }

  async refresh() {
    if (this.busy) return this.summary;
    this.busy = true;
    try {
      const root = path.join(HOME, 'projects');
      if (!fs.existsSync(root)) return (this.summary = null);
      let changed = false;
      for (const dir of await fs.promises.readdir(root, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue;
        for (const name of await fs.promises.readdir(path.join(root, dir.name))) {
          if (!name.endsWith('.jsonl')) continue;
          const file = path.join(root, dir.name, name);
          const st = await fs.promises.stat(file);
          if (st.mtimeMs < Date.now() - KEEP_DAYS * DAY) continue;
          changed = (await this.read(name.slice(0, -6), file, st.size)) || changed;
        }
      }
      if (changed) {
        await fs.promises.mkdir(DATA, { recursive: true });
        await fs.promises.writeFile(CACHE, JSON.stringify(this.sessions));
      }
      this.summary = { ...summarise(this.sessions, this.options), limits: readLimits() };
    } finally {
      this.busy = false;
    }
    return this.summary;
  }

  /** Reads only what was added since last time; the files can be hundreds of megabytes. */
  async read(id, file, size) {
    let s = this.sessions[id];
    if (!s || s.offset > size) s = this.sessions[id] = blank();
    if (s.offset === size) return false;
    const input = fs.createReadStream(file, { start: s.offset, end: size - 1 });
    let tail = '';
    input.on('data', (chunk) => { tail = chunk.subarray(-1).toString(); });
    let pending = null;
    for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
      if (pending !== null) readEntry(s, pending);
      pending = line;
    }
    // A last line without a newline is still being written: leave it for next time.
    if (tail === '\n') {
      if (pending !== null) readEntry(s, pending);
      s.offset = size;
    } else {
      s.offset = size - Buffer.byteLength(pending || '');
    }
    return true;
  }
}

/** Plan limits, saved by bridges/claude-statusline.mjs when Claude Code runs in a terminal. */
export function readLimits(file = path.join(DATA, 'claude-limits.json'), now = Date.now()) {
  try {
    const { rate_limits: r } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const one = (x) => (x && x.resets_at * 1000 > now
      ? { used: x.used_percentage, resetsAt: x.resets_at * 1000 } : null);
    const out = { fiveHour: one(r.five_hour), week: one(r.seven_day) };
    return out.fiveHour || out.week ? out : null;
  } catch {
    return null;
  }
}
