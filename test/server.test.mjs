import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ClaudeHistory, projectName, readEntry, readLimits, summarise, topicOf } from '../server/claude.mjs';
import { moodService, serviceFor, shapeStates } from '../server/home.mjs';
import { cleanTitle, parseLrc, pickBest } from '../server/lyrics.mjs';
import { parseGpu } from '../server/pc.mjs';
import { Tv, findTv, pickApps, tvService } from '../server/tv.mjs';
import { lineEnd, lineProgress, syllables, wordFill } from '../public/timing.js';

test('reads line stamps, repeated lines, offsets and word stamps', () => {
  const l = parseLrc('[ar:Test]\n[00:10.50]Hello there\n[00:20.00][00:05.00]Chorus\n[00:30.00]<00:30.00>One <00:31.00>two\n[00:33.00]');
  assert.deepEqual(l.map((x) => x.t), [5, 10.5, 20, 30, 33]);
  assert.equal(l[3].text, 'One two');
  assert.deepEqual(l[3].words, [{ t: 30, text: 'One' }, { t: 31, text: 'two' }]);
  assert.equal(l[4].text, '');
  assert.equal(parseLrc('[offset:500]\n[00:02.00]Hi')[0].t, 1.5);
});

test('drops extras from titles but keeps real words', () => {
  assert.equal(cleanTitle('Song (feat. Someone) - 2011 Remaster'), 'Song');
  assert.equal(cleanTitle('Song [Official Video]'), 'Song');
  assert.equal(cleanTitle('Live and Learn'), 'Live and Learn');
});

test('prefers timed lyrics of the right length', () => {
  const best = pickBest([{ duration: 200 }, { duration: 250, syncedLyrics: 'x' }, { duration: 201, syncedLyrics: 'y' }], 200);
  assert.equal(best.syncedLyrics, 'y');
});

test('a line does not stretch across a long instrumental', () => {
  const lines = [{ t: 0, text: 'Short line' }, { t: 30, text: 'Next' }];
  assert.ok(lineEnd(lines, 0) < 5);
  assert.equal(lineProgress(lines, 0, 29), 1);
});

test('words fill in order and use word stamps when there are some', () => {
  assert.equal(syllables('beautiful'), 3);
  const fill = wordFill(['one', 'two'], 0.5);
  assert.equal(fill[0], 1);
  assert.equal(fill[1], 0);
});

test('counts each Claude reply once and spots who is waiting', () => {
  const s = { title: '', prompt: '', cwd: '', slots: {}, tokens: {}, last: 0, waiting: false };
  const at = new Date();
  const reply = (id, n, stop) => JSON.stringify({ type: 'assistant', timestamp: at.toISOString(), cwd: 'C:\\x\\Shed',
    message: { id, stop_reason: stop, usage: { output_tokens: n } } });
  readEntry(s, reply('a', 100, null));
  readEntry(s, reply('a', 100, 'end_turn'));
  readEntry(s, reply('b', 50, 'end_turn'));
  readEntry(s, 'not json');
  const sum = summarise({ abc: s }, { now: at.getTime() + 1000 });
  assert.equal(sum.tokensToday, 150);
  assert.equal(sum.today[0].state, 'waiting');
  assert.equal(sum.today[0].name, 'Shed');
});

test('a half-written history line is picked up once it is finished', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidestage-'));
  const file = path.join(dir, 'a.jsonl');
  const line = JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { content: 'Fix the lights é' } });
  const h = new ClaudeHistory({});
  h.sessions = {};
  fs.writeFileSync(file, `${line}\n${line.slice(0, 20)}`);
  await h.read('a', file, fs.statSync(file).size);
  assert.equal(h.sessions.a.offset, Buffer.byteLength(line) + 1);
  fs.writeFileSync(file, `${line}\n${line}\n`);
  await h.read('a', file, fs.statSync(file).size);
  assert.equal(h.sessions.a.offset, fs.statSync(file).size);
  fs.rmSync(dir, { recursive: true });
});

test('topics and project names', () => {
  assert.equal(topicOf('Print settings for my 3D printer'), 'Making and 3D printing');
  assert.equal(topicOf('Home Assistant lights'), 'Smart home and servers');
  assert.equal(projectName('/a/scratch-2026-01-01-abc'), 'Quick chats');
});

test('old plan limits are not shown', () => {
  const file = path.join(os.tmpdir(), `limits-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify({ rate_limits: { five_hour: { used_percentage: 40, resets_at: 1 }, seven_day: { used_percentage: 60, resets_at: 9e9 } } }));
  const r = readLimits(file);
  assert.equal(r.fiveHour, null);
  assert.equal(r.week.used, 60);
  fs.rmSync(file);
});

test('home controls allow only sensible actions', () => {
  const [lamp, lock] = [shapeStates([{ entity_id: 'light.lamp', state: 'on', attributes: { brightness: 128, supported_color_modes: ['brightness'] } }])[0],
    shapeStates([{ entity_id: 'lock.front', state: 'locked' }])[0]];
  assert.equal(lamp.level, 50);
  assert.equal(lock, undefined);
  assert.deepEqual(serviceFor(lamp, 'level', 0), ['light', 'turn_off', { entity_id: 'light.lamp' }]);
  assert.equal(serviceFor(lamp, 'level', 400)[2].brightness_pct, 100);
  assert.equal(serviceFor({ id: 'climate.a', kind: 'climate' }, 'temperature', 90), null);
});

test('reads nvidia-smi output', () => {
  assert.equal(parseGpu('NVIDIA GeForce RTX 4070 Ti, 45, 61, 5000, 12282, 180.5').name, 'RTX 4070 Ti');
  assert.equal(parseGpu('error'), null);
});

const TV_STATES = [
  { entity_id: 'remote.garage_tv_remote', state: 'on', attributes: {} },
  { entity_id: 'remote.lounge_apple_tv', state: 'on', attributes: {} },
  { entity_id: 'media_player.lounge_apple_tv', state: 'playing', attributes: { friendly_name: 'Lounge', supported_features: 2 | 1024 | 2048,
    source_list: ['Stan', 'Netflix', 'Settings'], media_title: 'Song', media_duration: 200, entity_picture: '/x?token=secret' } },
];

test('finds the Apple TV in Home Assistant and only sends known buttons', () => {
  const f = findTv(TV_STATES);
  assert.equal(f.remote.entity_id, 'remote.lounge_apple_tv');
  assert.equal(findTv(TV_STATES, 'remote.garage_tv_remote'), null);
  assert.deepEqual(tvService(f, 'back')[2].command, ['menu']);
  assert.equal(tvService(f, 'left', 99)[2].num_repeats, 5);
  assert.equal(tvService(f, 'app', 'Netflix')[1], 'select_source');
  assert.equal(tvService(f, 'app', 'Something else'), null);
  assert.equal(tvService(f, 'seek', 900), null);
  assert.equal(tvService(f, 'constructor'), null);
  assert.deepEqual(pickApps(['Stan', 'Netflix', 'Settings']), ['Netflix', 'Stan']);
});

test('the remote keeps Home Assistant details off the screen and falls back to the bridge', () => {
  const tv = new Tv({ url: 'http://127.0.0.1:1' }, { ready: true, error: null, raw: TV_STATES });
  assert.ok(!JSON.stringify(tv.state(null)).includes('secret'));
  assert.equal(tv.canSeek('Song'), true);
  assert.equal(tv.canSeek('Another'), false);
  const plain = new Tv({ url: 'http://127.0.0.1:1' }, { ready: false, raw: [] });
  assert.equal(plain.state(null).ready, false);
  assert.equal(plain.state({ connected: true, title: 'Song' }).ready, true);
});

test('switches are never picked unasked, and moods use what a light can do', () => {
  const states = [{ entity_id: 'switch.gaming_pc', state: 'on', attributes: {} },
    { entity_id: 'light.a', state: 'on', attributes: { supported_color_modes: ['color_temp', 'rgbw'], rgb_color: [1, 2, 300] } },
    { entity_id: 'light.b', state: 'on', attributes: { supported_color_modes: ['onoff'] } }];
  const [a, b] = shapeStates(states);
  assert.equal(shapeStates(states).length, 2);
  assert.equal(shapeStates(states, [{ id: 'light.b', name: 'Shed' }])[0].name, 'Shed');
  assert.deepEqual(a.rgb, [1, 2, 255]);
  assert.equal(moodService(a, 'cosy')[2].color_temp_kelvin, 2700);
  assert.equal(moodService(a, 'sing')[2].rgb_color.length, 3);
  assert.deepEqual(moodService(b, 'sing')[2], { entity_id: 'light.b' });
  assert.equal(moodService(a, 'off')[1], 'turn_off');
  assert.equal(moodService(a, 'nope'), null);
});
