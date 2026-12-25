import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ClaudeHistory, projectName, readEntry, readLimits, summarise, topicOf } from '../server/claude.mjs';
import { moodService, serviceFor, shapeStates } from '../server/home.mjs';
import { askedFor, cleanTitle, parseLrc, pickBest } from '../server/lyrics.mjs';
import { parseGpu } from '../server/pc.mjs';
import { korean, language, phonetics, romaji } from '../server/phonetics.mjs';
import { TABS, checkSetting, tabOrder } from '../server/settings.mjs';
import { loadConfig, saveConfig } from '../server/config.mjs';
import { Tv, findTv, pickApps, tvService } from '../server/tv.mjs';
import { ago, doorLeftOpen, hsCss, iconFor } from '../public/icons.js';
import { Music, musicPlayers, musicService, picture, playRequest, playingOn, shapeChild, withoutRepeats } from '../server/music.mjs';
import { Updates, newer } from '../server/update.mjs';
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

test('spells Korean the way it is said', () => {
  const said = { 좋아: 'joa', 같이: 'gachi', 없어: 'eopseo', 못해: 'mothae', 독립: 'dongnip', 한국말: 'hangungmal', 신라: 'shilla', 감사합니다: 'gamsahamnida' };
  for (const [word, sound] of Object.entries(said)) assert.equal(korean(word), sound);
});

test('spells Japanese kana, with small and long sounds', () => {
  assert.equal(romaji('きゃりーぱみゅぱみゅ'), 'kyariipamyupamyu');
  assert.equal(romaji('マッチ'), 'matchi');
  assert.equal(romaji('ファイティン'), 'faitin');
  assert.equal(romaji('しんよう'), "shin'you");
});

test('spells whole lines and leaves the English in them alone', async () => {
  const line = async (l) => (await phonetics([l, l]))[0].map((w) => w.text).join(' ');
  assert.equal(await line('東京へ行きたい baby'), 'toukyou e ikitai baby');
  assert.equal(await line('私は「さよなら」と言った。'), 'watashi wa "sayonara" to itta.');
  assert.equal(await line('你好朋友们, hello'), 'ni hao peng you men, hello');
  assert.equal(await phonetics(['Only English here']), null);
  const [mixed, english] = await phonetics(['사랑해 너를 정말로', 'Hey boy']);
  assert.deepEqual(mixed.map((w) => w.beats), [3, 2, 3]);
  assert.equal(english, null);
});

test('knows which language a song is in and which one was asked for', () => {
  assert.equal(language('後がない Pity my bad boy 見事な手口ね'), 'ja');
  assert.equal(language('똑바로 해, 넌 정말'), 'ko');
  assert.equal(language('月亮代表我的心'), 'zh');
  assert.equal(language('Bésame mucho'), null);
  assert.equal(askedFor('Song (Japanese Version)'), 'ja');
  assert.equal(askedFor('Song'), null);
});

test('garage doors only do what the screen said, and speakers mute rather than switch off', () => {
  const [door, tv, bar] = shapeStates([
    { entity_id: 'cover.shed', state: 'closed', attributes: {} },
    { entity_id: 'media_player.tv', state: 'off', attributes: { device_class: 'tv' } },
    { entity_id: 'media_player.bar', state: 'playing', attributes: { volume_level: 0.53 } }], ['cover.shed', 'media_player.tv', 'media_player.bar']);
  assert.deepEqual(serviceFor(door, 'open'), ['cover', 'open_cover', { entity_id: 'cover.shed' }]);
  assert.equal(serviceFor(door, 'close'), null);
  assert.equal(serviceFor(door, 'tap'), null);
  assert.equal(serviceFor({ ...door, state: 'opening' }, 'open'), null);
  assert.equal(serviceFor(tv, 'tap')[1], 'turn_on');
  assert.equal(bar.level, 53);
  assert.deepEqual(serviceFor(bar, 'level', 40)[2], { entity_id: 'media_player.bar', volume_level: 0.4 });
  assert.deepEqual(serviceFor(bar, 'tap')[2], { entity_id: 'media_player.bar', is_volume_muted: true });
  assert.deepEqual(shapeStates([{ entity_id: 'cover.shed', state: 'closed' }]), []);
});

test('settings only accept what the screen is allowed to change', () => {
  assert.deepEqual(tabOrder(['tv', 'nope', 'tv']).slice(0, 2), ['tv', 'clock']);
  assert.equal(tabOrder([]).length, TABS.length);
  assert.equal(checkSetting('hidden', TABS), null, 'one tab always stays');
  assert.deepEqual(checkSetting('homeName', ' Shed '), { homeAssistant: { name: 'Shed' } });
  assert.deepEqual(checkSetting('entities', [{ id: 'light.kitchen', name: 'Kitchen', token: 'x' }, { id: 'cover.shed' }]),
    { homeAssistant: { entities: [{ id: 'light.kitchen', name: 'Kitchen' }, { id: 'cover.shed' }] } });
  for (const [name, value] of [['token', 'x'], ['homeAssistant', { url: 'x' }], ['constructor', 1], ['entities', []], ['entities', [{ id: '../x' }]],
    ['entities', [{ id: 'light.a' }, { id: 'light.a' }]], ['weather', { latitude: 'x', longitude: 1 }], ['remote', 'yes'], ['tvApps', []], ['homeName', '']]) {
    assert.equal(checkSetting(name, value), null, name);
  }
});

test('saving a setting keeps the rest of config.json, and never replaces a broken file', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sidestage-')), 'config.json');
  fs.writeFileSync(file, '\uFEFF{"mine":1,"homeAssistant":{"token":"keep","name":"Home"}}');
  saveConfig(checkSetting('homeName', 'Shed'), file);
  saveConfig(checkSetting('remote', true), file);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.mine, 1);
  assert.deepEqual(saved.homeAssistant, { token: 'keep', name: 'Shed' });
  assert.equal(loadConfig(file).remote.enabled, true);
  fs.writeFileSync(file, '{oops');
  assert.throws(() => saveConfig(checkSetting('remote', false), file));
  assert.equal(fs.readFileSync(file, 'utf8'), '{oops');
});

test('colours and whites go only to lights that can show them', () => {
  const [strip, plain] = shapeStates([
    { entity_id: 'light.strip', state: 'on', attributes: { supported_color_modes: ['color_temp', 'rgbw'], color_mode: 'rgbw', hs_color: [280.4, 90.2], brightness: 128, min_color_temp_kelvin: 2700, max_color_temp_kelvin: 5000 } },
    { entity_id: 'light.plain', state: 'on', attributes: { supported_color_modes: ['brightness'], brightness: 255 } }]);
  assert.deepEqual([strip.colour, strip.hs, strip.kelvin, strip.kelvins], [true, [280, 90], undefined, [2700, 5000]]);
  assert.deepEqual(serviceFor(strip, 'colour', [120, 100]), ['light', 'turn_on', { entity_id: 'light.strip', hs_color: [120, 100] }]);
  assert.equal(serviceFor(strip, 'white', 9000)[2].color_temp_kelvin, 5000);
  for (const bad of [null, [400, 50], ['x', 1], [1]]) assert.equal(serviceFor(strip, 'colour', bad), null);
  assert.equal(serviceFor(plain, 'colour', [120, 100]), null);
  assert.equal(serviceFor(plain, 'white', 3000), null);
  assert.deepEqual(checkSetting('entities', [{ id: 'light.a', icon: 'strip' }, { id: 'light.b', icon: '<b>' }]),
    { homeAssistant: { entities: [{ id: 'light.a', icon: 'strip' }, { id: 'light.b' }] } });
  assert.deepEqual([hsCss(0, 100), hsCss(120, 100), hsCss(240, 100), hsCss(50, 0)], ['rgb(255 0 0)', 'rgb(0 255 0)', 'rgb(0 0 255)', 'rgb(255 255 255)']);
  assert.equal(iconFor({ kind: 'cover', name: 'Shed door', on: true }), 'garage-open');
  assert.equal(iconFor({ kind: 'light', name: 'Strip light', icon: 'lamp' }), 'lamp');
});

test('finds Music Assistant players and what one is playing', () => {
  const states = [{ entity_id: 'media_player.tv', state: 'playing', attributes: { friendly_name: 'TV' } },
    ...['a', 'b'].map((n) => ({ entity_id: `media_player.${n}`, state: 'idle', attributes: { friendly_name: 'Shed', mass_player_type: 'player' } })),
    { entity_id: 'media_player.gone', state: 'unavailable', attributes: { mass_player_type: 'player' } }];
  assert.deepEqual(musicPlayers(states), [{ id: 'media_player.a', name: 'Shed' }, { id: 'media_player.b', name: 'Shed 2' }]);
  const m = new Music({ player: 'media_player.b' }, { ready: true, raw: states });
  assert.equal(m.player.id, 'media_player.b');
  m.wanted = 'media_player.missing';
  assert.equal(m.player.id, 'media_player.a');
  assert.equal(m.now(), null);
  assert.equal(new Music({}, { ready: false, raw: [] }).state().ready, false);
  const on = { entity_id: 'media_player.a', state: 'playing', attributes: { media_title: 'One', media_position: 10, media_position_updated_at: '2026-01-01T00:00:00Z', media_duration: 200, supported_features: 6, volume_level: 0.98, repeat: 'all', shuffle: true } };
  const at = Date.parse('2026-01-01T00:00:05Z');
  assert.deepEqual([playingOn(on, at).at, playingOn(on, at).canSeek, playingOn(on, at).volume], [at - 5000, true, true]);
  assert.equal(playingOn(on, at - 10000).at, at - 10000, 'a clock that runs ahead never gives a time to come');
  assert.deepEqual(musicService(on, 'louder'), ['volume_set', { entity_id: 'media_player.a', volume_level: 1 }]);
  assert.equal(musicService(on, 'repeat')[1].repeat, 'one');
  assert.equal(musicService(on, 'shuffle')[1].shuffle, false);
  assert.equal(musicService(on, 'seek', 900), null);
  assert.equal(musicService(on, 'turn_off'), null);
});

test('only plays songs and playlists, and only addresses that look like them', () => {
  assert.deepEqual(playRequest({ uri: 'library://playlist/9', from: 'spotify--x://track/1', shuffle: true }),
    { shuffle: true, data: { media_id: 'library://playlist/9', media_type: 'playlist', enqueue: 'replace', start_item: 'spotify--x://track/1' } });
  assert.deepEqual(playRequest({ uris: ['a://track/1', 'a://track/2'] }).data.media_id, ['a://track/1', 'a://track/2']);
  for (const bad of [undefined, {}, { uri: 'http://example.com/x.mp3' }, { uris: [] }, { uris: ['a://track/1', 'a://playlist/1'] }, { uris: Array(101).fill('a://track/1') },
    { uri: 'a://track/1', from: 'a://track/2' }, { uri: 'a://playlist/1', from: 'x' }]) assert.equal(playRequest(bad), null);
  assert.deepEqual(shapeChild({ title: 'Kim - Treat - Remix', media_content_id: 'a://track/1' }), { uri: 'a://track/1', type: 'track', title: 'Treat - Remix', artist: 'Kim', image: null });
  assert.equal(picture('https://x.test/a/1000x1000bb.jpg'), 'https://x.test/a/300x300bb.jpg');
  assert.equal(picture('http://x.test/a.jpg'), null);
  assert.equal(withoutRepeats([{ type: 'track', title: 'A', artist: 'B' }, { type: 'track', title: 'a', artist: 'b' }]).length, 1);
});

test('reminds about a door left open, once, and never about blinds', () => {
  const [door, blind] = shapeStates([{ entity_id: 'cover.shed', state: 'open', last_changed: '2026-01-01T00:00:00Z', attributes: { device_class: 'garage' } },
    { entity_id: 'cover.blind', state: 'open', last_changed: '2026-01-01T00:00:00Z', attributes: { device_class: 'blind' } }], ['cover.shed', 'cover.blind']);
  const at = door.since + 16 * 60e3;
  assert.equal(doorLeftOpen([blind, door], 15, at).id, 'cover.shed');
  assert.equal(doorLeftOpen([door], 30, at), null);
  assert.equal(doorLeftOpen([door], 0, at), null);
  assert.equal(doorLeftOpen([door], 15, at, new Set([`cover.shed ${door.since}`])), null);
  assert.deepEqual([ago(60e3), ago(59 * 60e3), ago(125 * 60e3), ago(30 * 3600e3)], ['1 minute', '59 minutes', '2h 5m', '1 day']);
});

test('knows a newer version, and leaves a copy made with Git alone', async () => {
  assert.deepEqual([newer('v0.10.0', '0.9.9'), newer('0.2.0', '0.2.0'), newer('v0.1.9', '0.2.0'), newer('v9.0.0; rm', '0.1.0')], [true, false, false, false]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sidestage-'));
  fs.mkdirSync(path.join(root, '.git'));
  const u = new Updates({ root, data: root, version: '0.1.0' });
  Object.assign(u, { found: { tag: 'v0.2.0', notes: 'New' }, at: Date.now() });
  assert.deepEqual(await u.check(), { version: '0.1.0', git: true, next: '0.2.0', notes: 'New' });
  assert.equal(await u.install(() => assert.fail('must not close')), false);
});
