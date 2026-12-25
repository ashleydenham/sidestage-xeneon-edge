// Settings. Every change is saved as it is made, so there is no Save button to forget.
import { get, h, icon, notice, post, store } from './core.js';
import { CHOICES, iconFor, lineIcon } from './icons.js';
import { keyboard } from './keyboard.js';

const TILES = ['light', 'switch', 'fan', 'input_boolean', 'cover', 'media_player'];
const GROUPS = [['Lights', ['light'], 10], ['Garage doors and blinds', ['cover'], 10], ['Sound and TVs', ['media_player'], 10],
  ['Switches and fans', ['switch', 'fan', 'input_boolean'], 10], ['Scenes and scripts', ['scene', 'script'], 5], ['Heating and cooling', ['climate'], 1]];
const MOST_APPS = 12;
const ICON_NAMES = { bulb: 'Bulb', lamp: 'Lamp', wall: 'Wall light', spot: 'Spotlight', strip: 'Light strip', garage: 'Garage', gate: 'Gate', door: 'Door', blind: 'Blind',
  speaker: 'Speaker', soundbar: 'Soundbar', tv: 'TV', plug: 'Plug', fan: 'Fan', tools: 'Tools', star: 'Star' };

/** Whether one more of this kind would still fit on the Home screen. */
export function roomFor(kind, chosenKinds) {
  if (TILES.includes(kind)) return chosenKinds.filter((k) => TILES.includes(k)).length < 10;
  const [, kinds, most] = GROUPS.find(([, k]) => k.includes(kind));
  return chosenKinds.filter((k) => kinds.includes(k)).length < most;
}

export function moved(list, from, by) {
  const to = from + by;
  if (to < 0 || to >= list.length) return list;
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/** app is what the rest of Sidestage lends this screen: names(), auto and sing. */
export function createSettings(app) {
  const menu = h('div', { class: 'menu', role: 'group', 'aria-label': 'Settings' });
  const page = h('div', { class: 'page' });
  const el = h('section', { class: 'app settings' }, menu, page);
  let state = null;
  let data = null;
  let failed = false;
  let at = 'tabs';
  let dialog = null;
  let last = '';

  async function load() {
    try { data = await get('/api/settings'); failed = false; } catch { failed = true; }
    render();
  }
  async function save(name, value) {
    const ok = await post('/api/settings', { name, value });
    await load(); // shows what was really saved, whether or not it worked
    return ok;
  }

  // ---------- pieces ----------
  const small = (label, name, onclick, off = false) => h('button', { class: 'round', 'aria-label': `${label} ${name}`, 'data-f': `${label} ${name}`, disabled: off, onclick }, icon('chevron'));
  const pill = (label, name, onclick, props = {}) => h('button', { class: 'pill', 'aria-label': `${label} ${name}`, 'data-f': `${label} ${name}`, onclick, ...props }, label);
  const row = (label, note, ...controls) => h('div', { class: 'line' }, h('div', { class: 'what' }, h('b', {}, label), note && h('span', {}, note)), ...controls);
  const toggle = (label, note, on, change) => row(label, note, h('button', { class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': label, 'data-f': label, onclick: () => change(!on) }, on ? 'On' : 'Off'));
  const choice = (label, note, options, value, change) => row(label, note, h('div', { class: 'choice', role: 'group', 'aria-label': label }, options.map(([v, name]) =>
    h('button', { class: 'pill', 'aria-pressed': String(v === value), 'data-f': `${label} ${name}`, onclick: () => change(v) }, name))));
  const list = (key, title, items) => h('div', { class: 'list' }, h('h2', {}, title), h('div', { class: 'scroll', 'data-scroll': key }, items));

  /** Asks for some text. find, if given, looks things up as you type and pick is called with the one tapped. */
  function ask({ title, value = '', max = 40, save: done, find, pick }) {
    const opener = document.activeElement?.dataset.f;
    const input = h('input', { 'aria-label': title, maxlength: max, autocomplete: 'off', spellcheck: 'false', inputmode: 'none' });
    input.value = value;
    const results = h('div', { class: 'scroll' });
    const hint = h('p', { class: 'soft', 'aria-live': 'polite' });
    let timer;
    let asked = 0;
    const look = () => {
      if (!find) return;
      clearTimeout(timer);
      const mine = ++asked;
      const q = input.value.trim();
      if (q.length < 2) { results.replaceChildren(); hint.textContent = 'Type the name of your town or suburb.'; return; }
      timer = setTimeout(async () => {
        const found = await find(q).catch(() => null);
        if (mine !== asked) return;
        hint.textContent = !found ? "Can't look up places. Check the internet connection." : found.length ? 'Tap the right one.' : 'No place with that name. Check the spelling.';
        results.replaceChildren(...(found || []).map((f) => h('button', { class: 'line pick', onclick: () => { close(); pick(f); } }, h('div', { class: 'what' }, h('b', {}, f.name), h('span', {}, f.area)))));
      }, 400);
    };
    const close = () => {
      clearTimeout(timer);
      asked += 1;
      dialog.remove();
      dialog = null;
      menu.inert = page.inert = false;
      if (opener) el.querySelector(`[data-f="${CSS.escape(opener)}"]`)?.focus({ preventScroll: true });
    };
    const finish = () => { const v = input.value.trim(); close(); if (v !== value) done(v); };
    input.addEventListener('input', look);
    dialog = h('div', { class: 'picker', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onkeydown: (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && e.target === input && !find) finish();
    } },
    h('div', {}, input, keyboard(input, look, { shift: true })),
    h('div', { class: 'side' }, h('div', { class: 'bar' }, h('span', {}, title), h('div', { class: 'choice' }, h('button', { class: 'pill', onclick: close }, 'Cancel'), !find && h('button', { class: 'pill main', onclick: finish }, 'Save'))), hint, results));
    menu.inert = page.inert = true;
    el.append(dialog);
    look();
    input.focus({ preventScroll: true });
  }

  /** Asks which picture to use for a device. */
  function askIcon(name, now, done) {
    const f = document.activeElement?.dataset.f;
    const close = () => {
      dialog.remove();
      dialog = null;
      menu.inert = page.inert = false;
      if (f) el.querySelector(`[data-f="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
    };
    dialog = h('div', { class: 'picker one', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Icon for ${name}`, onkeydown: (e) => { if (e.key === 'Escape') close(); } },
      h('div', { class: 'bar' }, h('span', {}, `Icon for ${name}`), h('button', { class: 'pill', onclick: close }, 'Cancel')),
      h('div', { class: 'icons' }, CHOICES.map((c) => h('button', { 'aria-pressed': String(c === now), onclick: () => { close(); done(c); } }, lineIcon(c), h('span', {}, ICON_NAMES[c])))));
    menu.inert = page.inert = true;
    el.append(dialog);
    (dialog.querySelector('[aria-pressed="true"]') || dialog.querySelector('button')).focus({ preventScroll: true });
  }

  // ---------- pages ----------
  function tabs() {
    const { tabs: order, hidden } = state.screen;
    const names = app.names();
    const show = (id) => () => save('hidden', hidden.includes(id) ? hidden.filter((t) => t !== id) : [...hidden, id]);
    return [h('p', { class: 'intro' }, 'Put the tabs in the order you like, and hide the ones you never use. Slide the bar up and down to reach the rest.'),
      h('div', { class: 'cards' }, order.map((id, n) => {
        const off = hidden.includes(id);
        return h('div', { class: `card ${off ? 'off' : ''}`, style: { background: `var(--${id})` } }, icon(id), h('b', { class: 'clip' }, names[id]),
          h('div', { class: 'move earlier' }, small('Move up', names[id], () => save('tabs', moved(order, n, -1)), n === 0), small('Move down', names[id], () => save('tabs', moved(order, n, 1)), n === order.length - 1)),
          pill(off ? 'Show' : 'Hide', names[id], show(id), { disabled: !off && hidden.length >= order.length - 1 }));
      })),
      toggle('Switch by itself', 'Opens Sing when a song with timed words starts, and Game when a game starts.', app.auto, (v) => { app.auto = v; render(); }),
      toggle('Keep this screen for Sidestage', 'Stays on top, and moves any other window that opens here to your main screen.', state.screen.keep, (v) => save('keep', v))];
  }

  function home() {
    const d = data.home;
    const names = app.names();
    const name = row(`Tab name: ${d.name}`, null, pill('Rename', 'this tab', () => ask({ title: 'Name for this tab', value: d.name, max: 14, save: (v) => v && save('homeName', v) })));
    if (!d.ready) return [name, h('p', { class: 'intro' }, 'To choose lights and doors, first put your Home Assistant address and access token in config.json in the Sidestage folder, then restart Sidestage. The token is left off this screen on purpose.')];
    if (!d.all.length) return [name, h('p', { class: 'intro' }, d.error || 'Waiting for Home Assistant.')];
    const alerts = choice('Remind me about open doors', 'Shows a message when a garage door has been open this long.', [[0, 'Off'], [5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour']], state.screen.doorMinutes, (v) => save('doorMinutes', v));
    const hasDoor = d.chosen.some((c) => c.id.startsWith('cover.'));
    const known = new Map(d.all.map((x) => [x.id, x]));
    const put = (next) => save('entities', next);
    const kinds = d.chosen.map((c) => c.id.split('.')[0]);
    const label = (c) => c.name || known.get(c.id)?.name || c.id;
    const add = (x) => () => {
      if (!roomFor(x.kind, kinds)) { notice(`There is no room for more of these on ${names.home}. Take one off first.`); return; }
      put([...d.chosen, { id: x.id, name: '' }]);
    };
    return [name, hasDoor && alerts, h('div', { class: 'two' },
      list('chosen', `On ${names.home} now`, d.chosen.map((c, n) => {
        const kind = c.id.split('.')[0];
        const picture = iconFor({ kind, name: label(c), icon: c.icon });
        const line = row(label(c), !known.has(c.id) ? 'Not in Home Assistant any more' : known.get(c.id).offline ? 'Offline' : null,
        small('Move up', label(c), () => put(moved(d.chosen, n, -1)), n === 0), small('Move down', label(c), () => put(moved(d.chosen, n, 1)), n === d.chosen.length - 1),
        pill('Rename', label(c), () => ask({ title: `New name for ${label(c)}`, value: label(c), save: (v) => put(d.chosen.map((x) => (x === c ? { ...x, name: v } : x))) })),
        pill('Take off', label(c), () => put(d.chosen.filter((x) => x !== c)), { disabled: d.chosen.length === 1 }));
        if (TILES.includes(kind)) line.prepend(h('button', { class: 'round', 'aria-label': `Change the icon for ${label(c)}`, 'data-f': `Icon ${c.id}`, onclick: () => askIcon(label(c), picture, (icon) => put(d.chosen.map((x) => (x === c ? { ...x, icon } : x)))) }, lineIcon(picture)));
        return line;
      })),
      list('all', 'Add from Home Assistant', GROUPS.map(([title, group]) => {
        const items = d.all.filter((x) => group.includes(x.kind) && !d.chosen.some((c) => c.id === x.id));
        return items.length ? [h('h3', {}, title), title.startsWith('Switches') && h('p', { class: 'soft' }, 'One tap turns these off. Leave out any plug that runs this PC, the internet or a freezer.'),
          items.map((x) => row(x.name, x.offline ? 'Offline' : null, pill('Add', x.name, add(x), { 'data-f': `Add ${x.id}` })))] : [];
      })))];
  }

  function tv() {
    const { all, chosen } = data.tv;
    if (!all.length) return [h('p', { class: 'intro' }, 'The app buttons can be changed while the Apple TV is awake and connected through Home Assistant. Wake it, then open Settings again.')];
    const put = (next) => save('tvApps', next);
    return [h('div', { class: 'two' },
      list('apps', 'App buttons', chosen.map((a, n) => row(a, all.includes(a) ? null : 'Not on this Apple TV', small('Move up', a, () => put(moved(chosen, n, -1)), n === 0), small('Move down', a, () => put(moved(chosen, n, 1)), n === chosen.length - 1),
        pill('Take off', a, () => put(chosen.filter((x) => x !== a)), { disabled: chosen.length === 1 })))),
      list('more', `Add an app (${chosen.length} of ${MOST_APPS})`, all.filter((a) => !chosen.includes(a)).map((a) => row(a, null, pill('Add', a, () => put([...chosen, a]), { disabled: chosen.length >= MOST_APPS })))))];
  }

  function sing() {
    const o = app.sing.options;
    const set = (k) => (v) => { o[k] = v; render(); };
    const from = { appletv: 'songs from the Apple TV', music: 'songs from Music Assistant', pc: 'songs from this PC', solo: 'songs sung without a player' }[state.now?.source];
    const n = o.nudge;
    const { music } = state;
    return [music?.ready && row(`Songs play on ${music.player.name}`, null, music.players.length > 1 && pill('Next player', 'for songs', () => save('musicPlayer', music.players[(music.players.findIndex((p) => p.id === music.player.id) + 1) % music.players.length].id))),
      toggle('Phonetics', 'Spells Japanese, Korean, Chinese and other languages in English letters.', o.phonetic, set('phonetic')),
      toggle('Duet', 'Splits each song between two singers.', o.duet, set('duet')),
      from ? row('Lyric timing', `${n === 0 ? 'Normal' : `${Math.abs(n).toFixed(1)} seconds ${n < 0 ? 'later' : 'sooner'}`}, for all ${from}`, h('div', { class: 'choice' },
        pill('Later', 'lyrics', () => set('nudge')(n - 0.2)), pill('Sooner', 'lyrics', () => set('nudge')(n + 0.2)), pill('Back to normal', 'lyric timing', () => set('nudge')(0), { disabled: n === 0 })))
        : row('Lyric timing', 'Play a song to change this.')];
  }

  function clock() {
    const w = data.weather;
    const set = w.latitude !== null;
    return [choice('Clock style', null, [[null, 'Same as Windows'], [false, '12-hour'], [true, '24-hour']], state.screen.clock24, (v) => save('clock24', v)),
      row('Weather', set ? w.name || 'Set by its position on the map' : 'Not set. Choose a place to see the weather on the clock.',
        pill(set ? 'Change' : 'Choose', 'weather place', () => ask({ title: 'Where is the weather for?', max: 60, find: (q) => get(`/api/places?q=${encodeURIComponent(q)}`),
          pick: (p) => save('weather', { name: `${p.name}${p.area ? `, ${p.area}` : ''}`, latitude: p.latitude, longitude: p.longitude }) })),
        set && pill('Turn off', 'weather', () => save('weather', null)))];
  }

  const claude = () => [data.claude.enabled
    ? toggle('Show session names', 'Turn this off to show folder names, if other people can see the screen.', data.claude.showTitles, (v) => save('claudeTitles', v))
    : h('p', { class: 'intro' }, 'Claude is turned off in config.json.')];

  const remote = () => [toggle('Remote for a phone or Mac', 'Search, queue and pause songs, and switch tabs, from another device on your network. It cannot reach your home controls or Claude.', Boolean(data.remote), (v) => save('remote', v)),
    data.remote && h('div', { class: 'code' }, h('p', {}, 'On your phone or Mac, open'), h('b', {}, `http://${data.remote.address}`), h('p', {}, 'and enter'), h('b', {}, data.remote.code)),
    data.remote && h('p', { class: 'soft' }, 'Windows may ask whether to allow Node.js. Allow it on private networks only.')];

  // ---------- updates ----------
  let news = null; // null until looked up, then what the server found, or 'failed'
  let updating = false;
  async function lookForNews() {
    news = null;
    render();
    news = await get('/api/update').catch(() => 'failed');
    render();
  }
  function updates() {
    if (updating) return [h('p', { class: 'intro' }, 'Updating. This takes about a minute, and the screen comes back by itself.')];
    if (!news) return [h('p', { class: 'intro' }, 'Looking for a new version.')];
    if (news === 'failed') return [row("Can't look for updates", 'Check the internet connection.', pill('Try again', 'updates', lookForNews))];
    if (!news.next) return [row('Sidestage is up to date', `Version ${news.version}`, pill('Check again', 'for updates', lookForNews))];
    return [row(`Version ${news.next} is ready`, news.git ? `You have ${news.version}. This copy came from Git, so update it with git pull.` : `You have ${news.version}. Your settings are kept.`,
      !news.git && h('button', { class: 'pill main', 'data-f': 'update', onclick: async () => {
        updating = true;
        render();
        if (!await post('/api/update')) { updating = false; render(); }
        setTimeout(() => { updating = false; lookForNews(); }, 150e3);
      } }, 'Update')),
    h('div', { class: 'scroll notes' }, news.notes)];
  }

  const PAGES = { tabs: ['Left bar', tabs], home: [null, home], tv: ['TV apps', tv], sing: ['Singing', sing], clock: ['Clock and weather', clock], claude: ['Claude', claude], remote: ['Phone remote', remote], updates: ['Updates', updates] };

  function render() {
    if (!state || dialog) return;
    const focus = el.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    const scrolls = Object.fromEntries([...page.querySelectorAll('[data-scroll]')].map((s) => [s.dataset.scroll, s.scrollTop]));
    menu.replaceChildren(...Object.entries(PAGES).map(([id, [name]]) => h('button', { 'data-f': `page ${id}`, 'aria-current': id === at ? 'page' : null, onclick: () => { at = id; render(); if (id === 'updates') lookForNews(); else load(); } }, name || app.names().home)));
    page.replaceChildren(...(data ? PAGES[at][1]().filter(Boolean) : [h('p', { class: 'intro' }, failed ? "Can't reach Sidestage. Check that it is running on this PC." : 'Loading')]));
    for (const s of page.querySelectorAll('[data-scroll]')) s.scrollTop = scrolls[s.dataset.scroll] || 0;
    if (focus) el.querySelector(`[data-f="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }

  return { el,
    update(s) {
      state = s;
      // Only redraw when something on this screen changed, so a tap is never lost to a redraw.
      const id = JSON.stringify([s.screen, s.home?.name, s.now?.source, s.music]);
      if (id !== last) { last = id; render(); }
    },
    shown: load };
}
