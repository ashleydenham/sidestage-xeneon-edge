// The home app: a small tile for each thing, and a colour picker for the lights that can use one.
import { h, post } from './core.js';
import { openFor } from './doors.js';
import { hsCss, iconFor, lineIcon } from './icons.js';

const TILES = ['light', 'switch', 'fan', 'input_boolean', 'cover', 'media_player'];
const SWATCHES = [[0, 100, 'Red'], [22, 100, 'Orange'], [45, 100, 'Yellow'], [120, 100, 'Green'], [170, 100, 'Aqua'],
  [205, 100, 'Sky blue'], [240, 100, 'Blue'], [275, 100, 'Purple'], [310, 100, 'Magenta'], [335, 65, 'Pink']];
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

export function createHome() {
  const el = h('section', { class: 'app home' });
  let last = '';
  let held = 0; // while a finger is down, and just after, what the finger chose wins over old news
  let picked = 'lights';
  let state = null;
  const hold = (ms) => { held = performance.now() + ms; };

  // Drags make a lot of values. Send one at a time, and always finish on the newest.
  const queue = new Map();
  let sending = false;
  async function send(id, action, value) {
    hold(2500);
    queue.set(`${id} ${action}`, { id, action, value });
    if (sending) return;
    sending = true;
    while (queue.size) {
      const [key, body] = queue.entries().next().value;
      queue.delete(key);
      await post('/api/home', body);
      await new Promise((r) => setTimeout(r, 120));
    }
    sending = false;
    hold(1500);
  }

  // ---------- tiles ----------
  function tile(item, props, label) {
    const node = h('button', { 'data-id': item.id, disabled: item.offline, ...props, class: `tile ${item.on ? 'on' : ''} ${props.class || ''}` },
      h('span', { class: 'disc' }, lineIcon(iconFor(item))), h('span', { class: 'words' }, h('b', { class: 'clip' }, item.name), label));
    if (item.rgb) node.style.setProperty('--glow', `rgb(${item.rgb.join(' ')})`);
    return node;
  }

  /** A garage door asks for a second tap before it moves. */
  function door(item) {
    const moving = { opening: 'Opening', closing: 'Closing' }[item.state];
    const label = h('span', { class: 'state', 'aria-live': 'polite' });
    const rest = () => { label.textContent = item.offline ? 'Offline' : moving || (item.state === 'closed' ? 'Closed' : item.state === 'open' ? openFor(item.since) : 'Not known'); };
    if (item.state === 'open' && item.since) label.dataset.since = item.since;
    const next = item.state === 'closed' ? 'open' : item.state === 'open' ? 'close' : null;
    let armed = null;
    let armedAt = 0;
    const node = tile(item, { class: 'door', disabled: item.offline || !next, onclick: () => {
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
    } }, label);
    rest();
    return node;
  }

  /** Tap to switch. Drag sideways to dim a light or set a speaker's volume. */
  function device(item) {
    if (item.kind === 'cover') return door(item);
    const sound = item.kind === 'media_player' && !item.power;
    let value = item.kind === 'light' || sound ? item.level : item.on ? 100 : 0;
    const label = h('span', { class: 'state' });
    const bar = h('i', { class: 'fill' });
    const node = tile(item, { 'aria-pressed': String(item.on), class: item.dimmable ? 'dims' : '' }, label);
    if (item.dimmable) node.append(h('span', { class: 'bar' }, bar));
    const paint = (v) => {
      node.classList.toggle('on', v > 0);
      bar.style.width = `${v}%`;
      label.textContent = item.offline ? 'Offline' : v <= 0 ? (item.muted ? 'Muted' : sound && item.awake ? 'Silent' : 'Off') : sound ? `Volume ${Math.round(v)}%` : item.dimmable ? `${Math.round(v)}%` : 'On';
    };
    paint(value);
    let start = null;
    node.addEventListener('pointerdown', (e) => { if (item.dimmable) { start = { x: e.clientX, from: value, moved: false }; node.setPointerCapture(e.pointerId); hold(10000); } });
    node.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      if (Math.abs(dx) > 12) start.moved = true;
      if (!start.moved) return;
      value = clamp(Math.round(start.from + (dx / node.clientWidth) * 100), sound ? 0 : 1, 100);
      paint(value);
    });
    const finish = (sent) => () => {
      hold(0);
      if (sent && start?.moved) send(item.id, 'level', value);
      // The click that follows a drag must not switch the light off again.
      setTimeout(() => { start = null; }, 0);
    };
    node.addEventListener('pointerup', finish(true));
    node.addEventListener('pointercancel', finish(false));
    node.addEventListener('click', () => {
      if (start?.moved) return;
      paint(item.on ? 0 : item.level || 100);
      post('/api/home', { id: item.id, action: 'tap' });
    });
    node.addEventListener('keydown', (e) => {
      const by = { ArrowUp: 10, ArrowRight: 10, ArrowDown: -10, ArrowLeft: -10 }[e.key];
      if (!by || !item.dimmable) return;
      e.preventDefault();
      value = clamp(value + by, 0, 100);
      paint(value);
      send(item.id, 'level', value);
    });
    return node;
  }

  const climate = (i) => {
    const set = (d) => () => post('/api/home', { id: i.id, action: 'temperature', value: i.target + d });
    const adjustable = typeof i.target === 'number';
    return h('div', { class: 'tile climate' }, h('span', { class: 'disc' }, lineIcon('heat')),
      h('span', { class: 'words' }, h('b', { class: 'clip' }, `${i.now ?? '--'}° ${i.name}`), h('span', { class: 'state clip' }, adjustable && i.mode !== 'off' ? `Set to ${i.target}°` : 'Off')),
      adjustable && [h('button', { class: 'round', 'aria-label': 'Cooler', onclick: set(-0.5) }, '−'), h('button', { class: 'round', 'aria-label': 'Warmer', onclick: set(0.5) }, '+')]);
  };

  // ---------- colours ----------
  /** Something to press or drag. move gets how far across and down the finger is, from 0 to 1. */
  function drag(node, move, keys) {
    let down = false;
    const at = (e) => {
      const box = node.getBoundingClientRect();
      move(clamp((e.clientX - box.left) / box.width, 0, 1), clamp((e.clientY - box.top) / box.height, 0, 1));
    };
    node.addEventListener('pointerdown', (e) => { down = true; node.setPointerCapture(e.pointerId); at(e); });
    node.addEventListener('pointermove', (e) => { if (down) at(e); });
    for (const end of ['pointerup', 'pointercancel']) node.addEventListener(end, () => { down = false; });
    node.addEventListener('keydown', (e) => {
      const by = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (by) { e.preventDefault(); keys(...by); }
    });
    return node;
  }

  function colours(lights) {
    if (picked !== 'lights' && !lights.some((l) => l.id === picked)) picked = 'lights';
    if (lights.length === 1) picked = lights[0].id;
    const group = picked === 'lights' ? lights : lights.filter((l) => l.id === picked);
    const lead = group.find((l) => l.on) || group[0];
    const low = Math.min(...group.map((l) => l.kelvins?.[0] ?? 2700));
    const high = Math.max(...group.map((l) => l.kelvins?.[1] ?? 6500));
    let [hue, sat] = lead.hs || [30, 60];
    let kelvin = clamp(lead.kelvin || 2700, low, high);
    let level = lead.on ? lead.level : 0;

    const dot = h('i', { class: 'dot' });
    const field = h('div', { class: 'field', tabindex: '0', role: 'slider', 'aria-label': 'Colour', 'aria-valuemin': '0', 'aria-valuemax': '360' }, dot);
    const whiteDot = h('i', { class: 'dot' });
    const white = h('div', { class: 'white', tabindex: '0', role: 'slider', 'aria-label': 'White, from warm to cool', 'aria-valuemin': low, 'aria-valuemax': high }, whiteDot);
    const levelFill = h('i', { class: 'fill' });
    const levelText = h('span', {});
    const bright = h('div', { class: 'bright', tabindex: '0', role: 'slider', 'aria-label': 'Brightness', 'aria-valuemin': '1', 'aria-valuemax': '100' }, levelFill, levelText);
    let mode = lead.on ? (lead.kelvin ? 'white' : 'colour') : null;

    function paint() {
      dot.hidden = mode !== 'colour';
      Object.assign(dot.style, { left: `${(hue / 360) * 100}%`, top: `${100 - sat}%`, background: hsCss(hue, sat) });
      field.setAttribute('aria-valuenow', Math.round(hue));
      field.setAttribute('aria-valuetext', `Hue ${Math.round(hue)}, strength ${Math.round(sat)}%`);
      whiteDot.hidden = mode !== 'white';
      whiteDot.style.left = `${((kelvin - low) / (high - low || 1)) * 100}%`;
      white.setAttribute('aria-valuenow', kelvin);
      levelFill.style.width = `${level}%`;
      levelText.textContent = level ? `Brightness ${level}%` : 'Off';
      bright.setAttribute('aria-valuenow', level);
    }
    /** The tiles show the new colour at once, without waiting for the lights to answer. */
    function tint(css) {
      for (const l of group) {
        const t = el.querySelector(`.tile[data-id="${CSS.escape(l.id)}"]`);
        if (!t) continue;
        t.style.setProperty('--glow', css);
        if (!l.on) { // choosing a colour switches the light on
          t.classList.add('on');
          t.querySelector('.state').textContent = 'On';
        }
      }
    }
    const colour = (a, b) => {
      hue = Math.round(clamp(a, 0, 360)); sat = Math.round(clamp(b, 0, 100)); mode = 'colour';
      level ||= 100;
      paint(); tint(hsCss(hue, sat));
      send(picked, 'colour', [hue, sat]);
    };
    const warmth = (k) => {
      kelvin = Math.round(clamp(k, low, high) / 50) * 50; mode = 'white';
      level ||= 100;
      paint(); tint(`color-mix(in srgb, #ffa757, #f2f6ff ${((kelvin - low) / (high - low || 1)) * 100}%)`);
      send(picked, 'white', kelvin);
    };
    const dim = (v) => { level = Math.round(clamp(v, 1, 100)); paint(); send(picked, 'level', level); };
    drag(field, (x, y) => colour(x * 360, (1 - y) * 100), (x, y) => colour(hue + x * 10, sat - y * 10));
    drag(white, (x) => warmth(low + x * (high - low)), (x) => warmth(kelvin + x * 200));
    drag(bright, (x) => dim(x * 100), (x, y) => dim(level + (x || -y) * 10));
    paint();
    const tab = (id, name) => h('button', { class: 'pill clip', 'aria-pressed': String(picked === id), 'data-id': `pick ${id}`, onclick: () => { picked = id; draw(); } }, name);
    const canColour = group.some((l) => l.colour);
    return h('aside', { class: 'colours', 'aria-label': 'Light colours' },
      lights.length > 1 && h('div', { class: 'which', role: 'group', 'aria-label': 'Which lights' }, tab('lights', 'All lights'), lights.map((l) => tab(l.id, l.name))),
      canColour && [field, h('div', { class: 'swatches' }, SWATCHES.map(([a, b, name]) => h('button', { 'aria-label': name, style: { background: hsCss(a, b) }, onclick: () => colour(a, b) })))],
      group.some((l) => l.kelvins) && white, bright);
  }

  // ---------- the whole screen ----------
  function draw() {
    const { ready, error, items, moods } = state;
    if (!ready || (error && !items.length)) {
      el.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, error || 'Connect Home Assistant'),
        !error && h('p', {}, 'In Home Assistant, open your profile, then Security, and create a long-lived access token. Put it and your Home Assistant address in config.json in the Sidestage folder, then restart Sidestage.')));
      return;
    }
    const focused = el.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const across = el.querySelector('.which')?.scrollLeft || 0;
    const tiles = items.filter((i) => TILES.includes(i.kind)).slice(0, 10);
    const scenes = items.filter((i) => ['scene', 'script'].includes(i.kind)).slice(0, 5);
    const temps = items.filter((i) => i.kind === 'climate').slice(0, 1);
    const lights = tiles.filter((i) => i.kind === 'light' && !i.offline && (i.colour || i.kelvins));
    const mood = (id, name, action) => h('button', { class: `scene ${action === 'mood' ? `mood-${id}` : ''}`, 'data-id': id, onclick: () => { hold(0); post('/api/home', { id, action }); } }, h('i', {}), h('span', { class: 'clip' }, name));
    const quick = [...scenes.map((i) => mood(i.id, i.name, 'tap')), ...(moods || []).map((m) => mood(m.id, m.name, 'mood'))];
    el.replaceChildren(h('div', { class: 'things' }, h('div', { class: 'tiles' }, tiles.map(device), temps.map(climate)),
      quick.length > 0 && h('div', { class: 'scenes' }, quick)), lights.length ? colours(lights) : '');
    const which = el.querySelector('.which');
    if (which) which.scrollLeft = across;
    if (focused) el.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  function update(s) {
    state = s.home;
    // How long a door has been open moves on without redrawing the screen.
    for (const l of el.querySelectorAll('.tile:not(.armed) [data-since]')) if (l.textContent.startsWith('Open') && l.textContent !== 'Opening') l.textContent = openFor(Number(l.dataset.since));
    if (performance.now() < held) return;
    const id = JSON.stringify(s.home);
    if (id === last) return;
    last = id;
    draw();
  }
  return { el, update };
}
