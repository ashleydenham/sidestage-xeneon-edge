// Finds and installs new versions of Sidestage from its releases on GitHub. Nothing is looked up until
// Settings is opened at Updates, and nothing is installed until someone taps Update.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA, ROOT } from './config.mjs';

const REPO = 'https://api.github.com/repos/ashleydenham/sidestage-xeneon-edge';
const TAG = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const run = promisify(execFile);

export const versionIn = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
export const VERSION = versionIn(ROOT);

/** Whether version a is newer than version b. Anything that is not a plain version number is not. */
export function newer(a, b) {
  const [x, y] = [a, b].map((v) => TAG.exec(v)?.slice(1).map(Number));
  if (!x || !y) return false;
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i] > y[i];
}

export class Updates {
  constructor({ root = ROOT, data = DATA, api = REPO, version = VERSION } = {}) {
    Object.assign(this, { root, data, api, version, found: null, at: 0 });
  }

  /** A copy made with Git is updated with Git, so nobody's own changes are written over. */
  get git() { return fs.existsSync(path.join(this.root, '.git')); }

  async check() {
    if (Date.now() - this.at > 10 * 60e3) {
      const r = await fetch(`${this.api}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
      if (r.status !== 404 && !r.ok) throw new Error(`GitHub answered ${r.status}`);
      const d = r.ok ? await r.json() : null;
      this.found = d && TAG.test(d.tag_name) ? { tag: d.tag_name, notes: String(d.body || '').slice(0, 3000) } : null;
      this.at = Date.now();
    }
    const fresh = this.found && newer(this.found.tag, this.version);
    return { version: this.version, git: this.git, next: fresh ? this.found.tag.replace(/^v/, '') : null, notes: fresh ? this.found.notes : '' };
  }

  /** Downloads the new version beside this one and checks it is whole. Returns its folder. */
  async fetchNew() {
    const { next } = await this.check();
    if (!next || this.git) return null;
    const dir = path.join(this.data, 'update');
    const zip = path.join(this.data, 'update.zip');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const r = await fetch(`${this.api}/zipball/${this.found.tag}`, { signal: AbortSignal.timeout(120e3) });
    if (!r.ok) throw new Error(`The download failed: GitHub answered ${r.status}`);
    fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    await run(tar, ['-xf', zip, '-C', dir, '--strip-components=1'], { windowsHide: true });
    fs.rmSync(zip, { force: true });
    const whole = ['server/index.mjs', 'public/index.html', 'start.ps1', 'update.ps1', 'package-lock.json'].every((f) => fs.existsSync(path.join(dir, f)));
    if (!whole || versionIn(dir) !== next) throw new Error('The download was not complete, so nothing was changed.');
    return dir;
  }

  /** Hands over to update.ps1, which waits for this process to end. */
  async install(leave) {
    const dir = await this.fetchNew();
    if (!dir) return false;
    // The new version's own script, run from the download, so it is never written over while running.
    // Started by way of a second PowerShell, because Node takes its own children with it when it closes.
    const q = (p) => `"${p}"`;
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', q(path.join(dir, 'update.ps1')), '-From', q(dir), '-To', q(this.root), '-WaitFor', process.pid];
    await run('powershell.exe', ['-NoProfile', '-Command', 'Start-Process powershell.exe -WindowStyle Hidden -ArgumentList $env:SIDESTAGE_UPDATE'],
      { windowsHide: true, env: { ...process.env, SIDESTAGE_UPDATE: args.join(' ') } });
    setTimeout(leave, 700);
    return true;
  }
}
