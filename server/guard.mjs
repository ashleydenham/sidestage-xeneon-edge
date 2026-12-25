// Keeps the Xeneon Edge for Sidestage, using a small Windows helper. See guard.ps1 for what it does.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { DATA, ROOT } from './config.mjs';
import { keepRunning } from './pc.mjs';

export class Guard {
  job = null;

  set(on) {
    if (process.platform !== 'win32' || on === Boolean(this.job)) return;
    if (!on) { this.stop(); return; }
    this.job = keepRunning(() => {
      const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'server', 'guard.ps1'),
        '-BrowserData', path.join(DATA, 'browser')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      c.stdin.on('error', () => {});
      readline.createInterface({ input: c.stdout }).on('line', (l) => { if (l.startsWith('error')) console.error(`Screen guard: ${l}`); });
      return c;
    });
  }

  /** Closing its input lets the helper give the screen back before it goes. */
  stop() {
    this.job?.stop((c) => c.stdin.end());
    this.job = null;
  }
}
