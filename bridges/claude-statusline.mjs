#!/usr/bin/env node
// Claude Code status line that also saves your plan limits for Sidestage.
// Claude Code sends JSON on stdin; Pro and Max plans include rate_limits.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const data = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { /* print an empty line */ }
const limits = input.rate_limits;
if (limits) {
  fs.mkdirSync(data, { recursive: true });
  const file = path.join(data, 'claude-limits.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ rate_limits: limits }));
  fs.renameSync(`${file}.tmp`, file);
}
const pct = (x, label) => (x ? `${label} ${Math.round(x.used_percentage)}%` : null);
console.log([input.model?.display_name, pct(limits?.five_hour, '5-hour'), pct(limits?.seven_day, 'week')]
  .filter(Boolean).join('  '));
