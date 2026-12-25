// This PC: processor, memory, graphics card, media controls and the running game.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { DATA, ROOT } from './config.mjs';

/** Starts a helper again if it stops, waiting longer each time it fails quickly. */
export function keepRunning(start) {
  let child;
  let closing = false;
  let wait = 2000;
  const go = () => {
    const began = Date.now();
    child = start();
    child.on('error', () => {});
    child.on('close', () => {
      if (closing) return;
      wait = Date.now() - began > 60e3 ? 2000 : Math.min(wait * 2, 300e3);
      setTimeout(go, wait).unref();
    });
  };
  go();
  return { get child() { return child; }, stop(end = (c) => c.kill()) { closing = true; if (child) end(child); } };
}

const totals = () => os.cpus().reduce((a, c) => {
  const all = Object.values(c.times).reduce((x, y) => x + y, 0);
  return { idle: a.idle + c.times.idle, all: a.all + all };
}, { idle: 0, all: 0 });

export function parseGpu(line) {
  const v = line.split(',').map((s) => s.trim());
  if (v.length < 6) return null;
  const n = (s) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : null);
  return { name: v[0].replace(/^NVIDIA (GeForce )?/, ''), load: n(v[1]), temp: n(v[2]),
    memUsed: n(v[3]), memTotal: n(v[4]), watts: n(v[5]) };
}

/** Game names for Steam app ids, from the libraries on this PC. */
export function steamName(id, steam = 'C:\\Program Files (x86)\\Steam') {
  const libs = [steam];
  try {
    const vdf = fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.push(m[1].replaceAll('\\\\', '\\'));
  } catch { /* Steam is somewhere else, or not installed */ }
  for (const lib of libs) {
    try {
      const acf = fs.readFileSync(path.join(lib, 'steamapps', `appmanifest_${id}.acf`), 'utf8');
      const name = /"name"\s+"([^"]+)"/.exec(acf)?.[1];
      if (name) return name;
    } catch { /* not in this library */ }
  }
  return null;
}

export class Pc {
  constructor(config) {
    this.gpu = null;
    this.media = null;
    this.mediaAt = 0;
    this.art = null;
    this.artId = null;
    this.game = null;
    this.cpu = 0;
    this.last = totals();
    this.jobs = [];
    this.timer = setInterval(() => {
      const t = totals();
      const all = t.all - this.last.all;
      if (all > 0) this.cpu = Math.round(100 * (1 - (t.idle - this.last.idle) / all));
      this.last = t;
    }, 1000);
    this.startGpu();
    if (process.platform === 'win32') this.startHelper(config.games);
  }

  startGpu() {
    const fields = 'name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw';
    this.jobs.push(keepRunning(() => {
      const c = spawn('nvidia-smi', [`--query-gpu=${fields}`, '--format=csv,noheader,nounits', '-l', '1'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      readline.createInterface({ input: c.stdout }).on('line', (l) => { this.gpu = parseGpu(l) || this.gpu; });
      c.on('close', () => { this.gpu = null; });
      return c;
    }));
  }

  startHelper(extraGames) {
    const known = JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'games.json'), 'utf8'));
    fs.mkdirSync(DATA, { recursive: true });
    const list = path.join(DATA, 'games.json');
    fs.writeFileSync(list, JSON.stringify({ ...known, ...extraGames }));
    this.helper = keepRunning(() => {
      const script = path.join(ROOT, 'server', 'win-helper.ps1');
      const c = spawn('powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-GameList', list],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      c.stdin.on('error', () => {});
      readline.createInterface({ input: c.stdout }).on('line', (l) => this.onHelper(l));
      c.on('close', () => { this.media = null; });
      return c;
    });
    this.jobs.push(this.helper);
  }

  onHelper(line) {
    let d;
    try { d = JSON.parse(line); } catch { return; }
    if (d.art) {
      this.art = Buffer.from(d.art, 'base64');
      this.artTitle = d.media?.title;
      this.artId = Date.now();
    }
    this.media = d.media;
    this.mediaAt = Date.now();
    if (d.steamId) {
      if (this.steam?.id !== d.steamId) {
        this.steam = { id: d.steamId, name: steamName(d.steamId) || 'Steam game', startedAt: Date.now() };
      }
      this.game = { name: this.steam.name, startedAt: this.steam.startedAt };
    } else {
      this.steam = null;
      this.game = d.game || null;
    }
  }

  command(c, value) {
    const stdin = this.helper?.child?.stdin;
    if (!stdin?.writable) return false;
    stdin.write(`${c === 'seek' ? `seek ${Number(value) || 0}` : c}\n`);
    return true;
  }

  stats() {
    return { cpu: this.cpu, memUsed: os.totalmem() - os.freemem(), memTotal: os.totalmem(), gpu: this.gpu };
  }

  stop() {
    clearInterval(this.timer);
    this.jobs.forEach((j) => j.stop());
  }
}
