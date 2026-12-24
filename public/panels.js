// The clock, game, Claude and home apps.
import { canvasFor, h, hoursMinutes, icon, post } from './core.js';

const GB = 1024 ** 3;
const timeOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// ---------- clock ----------
const SKY = [ // hour it starts, colour: the field follows the day outside
  [0, '#151b4d'], [5, '#4b2f7f'], [7, '#8a3b57'], [9, '#1b5c9e'], [16, '#1d4a94'], [18, '#93402f'], [20, '#3a2a7a'], [22, '#151b4d'],
];
const WEATHER = [[0, 'Clear'], [2, 'Partly cloudy'], [3, 'Cloudy'], [48, 'Fog'], [57, 'Drizzle'], [67, 'Rain'],
  [77, 'Snow'], [82, 'Showers'], [86, 'Snow showers'], [99, 'Storms']];

export function createClock(open) {
  const time = h('div', { class: 'time' });
  const date = h('div', { class: 'date' });
  const right = h('div', { class: 'right' });
  // The day from midnight to midnight. The band for now is the same colour as the screen, so the
  // present opens upwards into it and the rest of the day lies on either side.
  const hourName = (hour) => new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric' });
  const mark = h('i');
  const day = h('div', { class: 'day', 'aria-hidden': 'true' }, SKY.map(([hour, colour], n) =>
    h('div', { style: { 'flex-grow': String((SKY[n + 1]?.[0] ?? 24) - hour), background: colour } }, hour ? hourName(hour) : '')), mark);
  const el = h('section', { class: 'app clock' }, h('div', { class: 'left' }, time, date), right, day);
  let last = '';
  function tick(clock24) {
    const d = new Date();
    const cycle = typeof clock24 === 'boolean' ? { hourCycle: clock24 ? 'h23' : 'h12' } : {};
    const bits = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', ...cycle }).formatToParts(d);
    time.textContent = bits.filter((b) => ['hour', 'minute'].includes(b.type)).map((b) => b.value).join(':');
    date.textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    document.documentElement.style.setProperty('--clock', SKY.findLast(([hour]) => hour <= d.getHours())[1]);
    mark.style.left = `${((d.getHours() * 60 + d.getMinutes()) / 1440) * 100}%`;
  }
  function update(s) {
    tick(s.screen?.clock24);
    const rows = [];
    if (s.weather) {
      rows.push([null, `${Math.round(s.weather.temp)}° ${WEATHER.find(([c]) => s.weather.code <= c)?.[1] || ''}`,
        `High ${Math.round(s.weather.high)}°, low ${Math.round(s.weather.low)}°`]);
    }
    if (s.now) rows.push(['sing', s.now.title, s.now.artist || 'Now playing']);
    if (s.game) rows.push(['game', s.game.name, s.game.startedAt ? `Playing for ${hoursMinutes(Date.now() - s.game.startedAt)}` : 'Playing now']);
    const waiting = s.claude?.today.find((t) => t.state === 'waiting');
    const working = s.claude?.today.find((t) => t.state === 'working');
    if (waiting) rows.push(['claude', waiting.name, 'Claude has finished and is waiting for you']);
    else if (working) rows.push(['claude', working.name, 'Claude is working on this']);
    const lit = s.home.items.filter((i) => i.kind === 'light' && i.on).length;
    if (s.home.ready && !s.home.error) rows.push(['home', lit ? `${lit} ${lit === 1 ? 'light' : 'lights'} on` : 'All lights off', s.home.name || 'Home']);
    const id = JSON.stringify(rows);
    if (id === last) return;
    last = id;
    right.replaceChildren(...rows.slice(0, 4).map(([app, big, small]) => h('button', { onclick: app && (() => open(app)), disabled: !app },
      h('b', { class: 'clip' }, big), h('span', {}, small))));
  }
  return { el, update };
}

// ---------- game ----------
const SPAN = 180; // seconds on the chart
export function createGame() {
  const history = [];
  const name = h('h1');
  const time = h('div', { class: 'big' });
  const note = h('div', { class: 'soft' });
  const canvas = h('canvas', { role: 'img', 'aria-label': 'Graphics card and processor load over three minutes' });
  const list = h('dl');
  const el = h('section', { class: 'app game' }, h('div', { class: 'who' }, name, h('div', {}, time, note)), h('div', { class: 'plot' }, canvas), list);

  function draw() {
    const { c, w, h: ht, rem } = canvasFor(canvas);
    if (!w) return;
    const gutter = rem * 12;
    const mid = ht / 2;
    const reach = mid - rem * 1.2;
    const plot = w - gutter;
    // Graphics card grows up from the middle, processor grows down.
    const side = (key, dir, colour, label) => {
      const pts = history.map((s, i) => [plot - ((history.length - 1 - i) / (SPAN - 1)) * plot, mid + dir * (rem * 0.25 + ((s[key] ?? 0) / 100) * reach)]);
      if (!pts.length || history.at(-1)[key] === null) return;
      c.beginPath();
      c.moveTo(pts[0][0], mid + dir * rem * 0.25);
      pts.forEach((p) => c.lineTo(...p));
      c.lineTo(pts.at(-1)[0], mid + dir * rem * 0.25);
      c.fillStyle = colour;
      c.fill();
      c.fillStyle = '#fbf5ff';
      c.font = `300 ${rem * 5}px Bahnschrift, "Avenir Next", sans-serif`;
      c.textBaseline = dir < 0 ? 'bottom' : 'top';
      c.fillText(`${Math.round(history.at(-1)[key])}%`, plot + rem * 1.2, mid + dir * rem * 2.6);
      c.font = `400 ${rem * 1.7}px Bahnschrift, "Avenir Next", sans-serif`;
      c.fillStyle = colour;
      c.fillText(label, plot + rem * 1.2, mid + dir * rem * 0.7);
    };
    c.fillStyle = 'rgb(255 255 255 / .22)';
    c.fillRect(0, mid - rem * 0.06, plot, rem * 0.12);
    side('gpu', -1, '#ff7a59', 'Graphics');
    side('cpu', 1, '#6fd0dc', 'Processor');
  }

  const row = (label, value, unit, hot) => h('div', {}, h('dt', {}, label), h('dd', { class: hot ? 'hot' : '' }, value, h('small', {}, ` ${unit}`)));

  return { el,
    update(s) {
      const g = s.pc.gpu;
      history.push({ cpu: s.pc.cpu, gpu: g?.load ?? null });
      if (history.length > SPAN) history.shift();
      name.textContent = s.game?.name || 'No game running';
      time.textContent = s.game?.startedAt ? hoursMinutes(Date.now() - s.game.startedAt) : '';
      note.textContent = s.game?.startedAt ? `Started at ${timeOf(s.game.startedAt)}` : s.game ? '' : 'Start one and this screen opens by itself.';
      list.replaceChildren(...[
        g?.temp != null && row(g.temp >= 83 ? 'Graphics running hot' : 'Graphics temperature', `${Math.round(g.temp)}`, '°C', g.temp >= 83),
        g?.memTotal && row('Graphics memory', (g.memUsed / 1024).toFixed(1), `of ${Math.round(g.memTotal / 1024)} GB`, g.memUsed / g.memTotal > 0.95),
        row('Memory', (s.pc.memUsed / GB).toFixed(1), `of ${Math.round(s.pc.memTotal / GB)} GB`, s.pc.memUsed / s.pc.memTotal > 0.92),
        g?.watts != null && row('Graphics power', `${Math.round(g.watts)}`, 'watts'),
      ].filter(Boolean));
      if (el.isConnected) draw();
    },
    shown: draw };
}

// ---------- Claude ----------
export function createClaude() {
  const el = h('section', { class: 'app claude' });
  let last = '';
  const meter = (share) => h('div', { class: 'meter' }, h('i', { style: { width: `${Math.max(0.5, share * 100)}%` } }));

  function lane(s, from, to, slotMs) {
    const at = (t) => ((t - from) / (to - from)) * 100;
    const blocks = [];
    for (const t of s.slots) { // join neighbouring five-minute slots
      const b = blocks.at(-1);
      if (b && t - b[1] <= slotMs) b[1] = t + slotMs; else blocks.push([t, t + slotMs]);
    }
    const label = { working: 'Working', waiting: 'Waiting for you', done: timeOf(s.last) }[s.state];
    return h('div', { class: 'lane' },
      h('div', { class: 'name' }, h('span', { class: 'clip' }, s.name), h('em', { class: s.state === 'done' ? '' : 'live' }, label)),
      h('div', { class: 'track' }, blocks.map(([a, b]) => h('i', { style: { left: `${at(a)}%`, width: `${Math.max(0.4, at(Math.min(b, to)) - at(a))}%` } }))));
  }

  const limit = (label, l) => l && h('div', {}, `${label}: ${Math.round(l.used)}% used`, meter(l.used / 100),
    h('span', { class: 'soft' }, `Resets ${new Date(l.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`));

  /** The first thing to know from across the room: whose turn is it? */
  function turn(today) {
    const waiting = today.filter((t) => t.state === 'waiting');
    const working = today.filter((t) => t.state === 'working');
    const busy = working.length === 1 ? `Claude is still working on ${working[0].name}` : `Claude is still working on ${working.length} others`;
    if (waiting.length) {
      const more = waiting.length > 1 && `${waiting.length - 1} more waiting for you`;
      return [`Your turn: ${waiting[0].name}`, more || (working.length ? busy : '')];
    }
    if (working.length) return [`Claude is working on ${working[0].name}`, working.length > 1 ? `And ${working.length - 1} more` : ''];
    return ['Nothing is running', today.length ? `Last session: ${today[0].name}` : 'Start a session and it will show up here.'];
  }

  function update(s) {
    const c = s.claude;
    const id = JSON.stringify(c) + Math.floor(Date.now() / 60000);
    if (id === last) return;
    last = id;
    if (!c) {
      el.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'No Claude Code history here yet'),
        h('p', {}, 'Use Claude Code on this PC, in the desktop app or a terminal, and your day will show up here. The first look through a long history can take a minute.')));
      return;
    }
    const to = Date.now();
    const first = Math.min(...c.today.flatMap((t) => t.slots), to - 3600e3);
    const from = new Date(first).setMinutes(0, 0, 0);
    const [headline, also] = turn(c.today);
    el.replaceChildren(
      h('section', { class: 'lead' }, h('h1', {}, headline), h('p', { class: 'also' }, also),
        h('p', { class: 'sum' }, `${hoursMinutes(c.activeMsToday)} today in ${c.sessionsToday} ${c.sessionsToday === 1 ? 'session' : 'sessions'}, ${c.tokensToday.toLocaleString()} tokens written`),
        c.limits && h('div', { class: 'limits' }, limit('5-hour limit', c.limits.fiveHour), limit('Weekly limit', c.limits.week))),
      h('section', { class: 'day' },
        h('div', { class: 'lanes' }, c.today.map((t) => lane(t, from, to, c.slotMs))),
        h('div', { class: 'hours' }, h('span', {}, timeOf(from)), h('span', {}, 'Now'))),
      c.topics.length > 0 && h('section', { class: 'uses' }, h('h2', {}, 'What you used Claude for in the last 30 days'),
        h('div', { class: 'strip' }, c.topics.slice(0, 7).map((t) => h('div', { style: { 'flex-grow': String(t.ms / 60000) } },
          h('span', {}, t.name), h('b', {}, hoursMinutes(t.ms)))))));
  }
  return { el, update };
}

// ---------- home ----------
export function createHome() {
  const el = h('section', { class: 'app home' });
  let last = '';
  let dragging = false;

  /** A garage door: a roller that is down when it is shut. It asks for a second tap before it moves. */
  function door(item) {
    const moving = { opening: 'Opening', closing: 'Closing' }[item.state];
    const label = h('div', { class: 'level' });
    const rest = () => { label.textContent = item.offline ? 'Offline' : moving || (item.state === 'closed' ? 'Closed' : item.state === 'open' ? 'Open' : 'Not known'); };
    const next = item.state === 'closed' ? 'open' : item.state === 'open' ? 'close' : null;
    let armed = null;
    let armedAt = 0;
    const node = h('button', { class: `pane door ${item.on ? 'on' : ''} ${item.offline ? 'offline' : ''}`, disabled: item.offline || !next, 'data-id': item.id,
      onclick: () => {
        if (armed && performance.now() - armedAt < 600) return; // a stray double tap is not a yes
        node.classList.toggle('armed', !armed);
        if (!armed) {
          label.textContent = `Tap again to ${next}`;
          armedAt = performance.now();
          armed = setTimeout(() => { armed = null; node.classList.remove('armed'); rest(); }, 4000);
          return;
        }
        clearTimeout(armed);
        armed = null;
        label.textContent = next === 'open' ? 'Opening' : 'Closing';
        node.disabled = true;
        // Doors take a while. If nothing is heard back, let it be tried again.
        setTimeout(() => { node.disabled = false; rest(); }, 20000);
        post('/api/home', { id: item.id, action: next });
      } },
    h('div', { class: 'glass' }, h('div', { class: 'blind', style: { height: moving ? '50%' : item.on ? '12%' : '100%' } })),
    h('div', { class: 'sill' }), h('div', { class: 'name clip' }, item.name), label);
    label.setAttribute('aria-live', 'polite');
    rest();
    return node;
  }

  function pane(item) {
    if (item.kind === 'cover') return door(item);
    const sound = item.kind === 'media_player' && !item.power;
    const level = item.kind === 'light' || sound ? item.level : item.on ? 100 : 0;
    const blind = h('div', { class: 'blind' });
    const label = h('div', { class: 'level' });
    const node = h('button', { class: `pane ${item.offline ? 'offline' : ''}`, disabled: item.offline, 'data-id': item.id, 'aria-pressed': String(item.on), 'aria-label': item.name },
      h('div', { class: 'glass' }, blind, h('div', { class: 'bar' })), h('div', { class: 'sill' }), h('div', { class: 'name clip' }, item.name), label);
    // The glass takes the colour of the real light when Home Assistant knows it.
    if (item.rgb) node.style.setProperty('--glow', `rgb(${item.rgb.join(' ')})`);
    const paint = (v) => {
      node.classList.toggle('on', v > 0);
      blind.style.height = v > 0 ? `${(100 - v) * 0.9}%` : '0';
      label.textContent = item.offline ? 'Offline' : v <= 0 ? (item.muted ? 'Muted' : sound && item.awake ? 'Silent' : 'Off') : sound ? `Volume ${Math.round(v)}%` : item.dimmable ? `${Math.round(v)}%` : 'On';
    };
    paint(level);
    let start = null;
    let value = level;
    node.addEventListener('pointerdown', (e) => { start = { y: e.clientY, moved: false }; node.setPointerCapture(e.pointerId); });
    node.addEventListener('pointermove', (e) => {
      if (!start || !item.dimmable) return;
      if (Math.abs(e.clientY - start.y) > 12) { start.moved = true; dragging = true; }
      if (!start.moved) return;
      const box = node.querySelector('.glass').getBoundingClientRect();
      value = Math.max(0, Math.min(100, Math.round(((e.clientY - box.top) / box.height) * 100)));
      paint(value);
    });
    const finish = (send) => () => {
      if (send && start?.moved) post('/api/home', { id: item.id, action: 'level', value });
      dragging = false;
      // The click that follows a drag must not switch the light off again.
      setTimeout(() => { start = null; }, 0);
    };
    node.addEventListener('pointerup', finish(true));
    node.addEventListener('pointercancel', finish(false));
    node.addEventListener('click', () => {
      if (start?.moved) return;
      paint(level > 0 ? 0 : 100);
      post('/api/home', { id: item.id, action: 'tap' });
    });
    node.addEventListener('keydown', (e) => {
      const by = { ArrowUp: 10, ArrowDown: -10 }[e.key];
      if (!by || !item.dimmable) return;
      e.preventDefault();
      value = Math.max(0, Math.min(100, value + by));
      paint(value);
      post('/api/home', { id: item.id, action: 'level', value });
    });
    return node;
  }

  const climate = (i) => {
    const set = (d) => () => post('/api/home', { id: i.id, action: 'temperature', value: i.target + d });
    const adjustable = typeof i.target === 'number';
    return h('div', { class: 'climate' },
      adjustable ? h('button', { class: 'round', 'aria-label': 'Cooler', onclick: set(-0.5) }, '−') : h('i'),
      h('b', {}, `${i.now ?? '--'}°`),
      adjustable ? h('button', { class: 'round', 'aria-label': 'Warmer', onclick: set(0.5) }, '+') : h('i'),
      h('span', {}, adjustable && i.mode !== 'off' ? `${i.name}, set to ${i.target}°` : i.name));
  };

  function update(s) {
    if (dragging) return;
    const { ready, error, items } = s.home;
    const id = JSON.stringify(s.home);
    if (id === last) return;
    last = id;
    if (!ready || (error && !items.length)) {
      el.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, error || 'Connect Home Assistant'),
        !error && h('p', {}, 'In Home Assistant, open your profile, then Security, and create a long-lived access token. Put it and your Home Assistant address in config.json in the Sidestage folder, then restart Sidestage.')));
      return;
    }
    const focused = document.activeElement?.dataset.id;
    const panes = items.filter((i) => ['light', 'switch', 'fan', 'input_boolean', 'cover', 'media_player'].includes(i.kind));
    const scenes = items.filter((i) => ['scene', 'script'].includes(i.kind));
    const temps = items.filter((i) => i.kind === 'climate');
    el.replaceChildren(h('div', { class: `house ${panes.length < 5 ? 'few' : ''}` }, panes.slice(0, 10).map(pane)),
      scenes.length || temps.length || s.home.moods?.length ? h('aside', {}, temps.slice(0, 1).map(climate), scenes.slice(0, 5).map((i) =>
        h('button', { class: 'scene clip', onclick: () => post('/api/home', { id: i.id, action: 'tap' }) }, i.name)),
      (s.home.moods || []).map((m) => h('button', { class: 'scene clip', onclick: () => post('/api/home', { id: m.id, action: 'mood' }) }, m.name))) : '');
    if (focused) el.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }
  return { el, update };
}

export { icon };
