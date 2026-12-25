import { DEMO, h, icon, listen, params, post } from './core.js';
import { createHome } from './home.js';
import { createClaude, createClock, createGame } from './panels.js';
import { doorAlert } from './doors.js';
import { createSettings } from './settings.js';
import { createSing } from './sing.js';
import { createTimer } from './timer.js';
import { createTv } from './tv.js';

const NAMES = { clock: 'Clock', sing: 'Sing', game: 'Game', claude: 'Claude', home: 'Home', tv: 'TV', timer: 'Timer', settings: 'Settings' };
const stage = document.getElementById('stage');
const rail = document.getElementById('rail');

let auto = true;
try { auto = localStorage.getItem('auto') !== 'off'; } catch { /* private window */ }

const apps = { clock: createClock(open), sing: createSing(), game: createGame(), claude: createClaude(), home: createHome(), tv: createTv(), timer: createTimer() };
apps.settings = createSettings({ names: () => ({ ...NAMES, home: state?.home?.name || NAMES.home }), sing: apps.sing,
  get auto() { return auto; }, set auto(v) { setAuto(v); } });
// /sing, /game and so on show one app without the rail, for an iCUE slot of its own.
const single = Object.keys(NAMES).find((a) => a === location.pathname.split('/').pop() || a === params.get('only'));
let current = null;
let state = null;
let before = { game: null, sang: false, showN: null };

function open(app) {
  if (app === current || !apps[app]) return;
  current = app;
  document.body.dataset.app = app;
  stage.replaceChildren(apps[app].el);
  for (const b of rail.querySelectorAll('[data-app]')) {
    if (b.dataset.app === app) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  showTab();
  if (state) apps[app].update(state);
  apps[app].shown?.();
}

// ---------- the left bar: it slides up and down when there are more tabs than fit ----------
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const glide = () => (calm.matches ? 'auto' : 'smooth');
const autoTab = h('button', { class: 'auto', title: 'Switch apps when a song or game starts', onclick: () => setAuto(!auto) });
const tabs = h('div', { class: 'tabs', onscroll: () => arrows() });
// Tab reaches every app without these, so they are left out of the keyboard order.
const slide = (cls, dir) => h('button', { class: `slide ${cls}`, tabindex: '-1', 'aria-hidden': 'true', onclick: () => tabs.scrollBy({ top: dir * tabs.clientHeight * 0.6, behavior: glide() }) }, icon('chevron'));
const up = slide('up', -1);
const down = slide('down', 1);
let laid = '';
let visible = Object.keys(NAMES);
rail.append(tabs, up, down);

function arrows() {
  up.hidden = tabs.scrollTop < 8;
  down.hidden = tabs.scrollTop + tabs.clientHeight > tabs.scrollHeight - 8;
}
function showTab() {
  const b = tabs.querySelector('[aria-current]');
  if (!b) return;
  // Leave a little of the next tab in view on each side, so it is plain there are more.
  const spare = b.offsetHeight * 0.5;
  const top = b.offsetTop < tabs.scrollTop + spare ? b.offsetTop - spare : b.offsetTop + b.offsetHeight + spare > tabs.scrollTop + tabs.clientHeight ? b.offsetTop + b.offsetHeight + spare - tabs.clientHeight : null;
  if (top !== null) tabs.scrollTo({ top, behavior: glide() });
}
function setAuto(on) {
  auto = on;
  try { localStorage.setItem('auto', on ? 'on' : 'off'); } catch { /* private window */ }
  autoTab.textContent = on ? 'Auto on' : 'Auto off';
  autoTab.setAttribute('aria-pressed', String(on));
}
function layRail(screen) {
  const id = JSON.stringify([screen?.tabs, screen?.hidden]);
  if (id === laid) return;
  laid = id;
  const order = screen?.tabs || Object.keys(NAMES).filter((t) => t !== 'settings');
  visible = [...order.filter((t) => apps[t] && !screen?.hidden.includes(t)), 'settings'];
  tabs.replaceChildren(...visible.map((t) => h('button', { 'data-app': t, 'aria-current': t === current ? 'page' : null, style: { background: `var(--${t})` }, onclick: () => open(t) },
    icon(t), h('span', { class: 'clip' }, t === 'home' ? state?.home?.name || NAMES.home : NAMES[t]))), autoTab);
  arrows();
}
setAuto(auto);
layRail(null);
document.body.classList.toggle('solo-app', Boolean(single));

const busy = () => current === 'settings';

/** Opens an app only when something starts, so a tap is never undone a moment later. */
function follow(s) {
  const playing = Boolean(s.now?.playing) && apps.sing.hasLyrics();
  const game = s.game?.name || null;
  if (before.showN !== null && s.show.n !== before.showN) open(s.show.app);
  else if (busy()) { /* leave a half-finished change in Settings alone */ }
  else if (auto && playing && !before.sang && visible.includes('sing')) open('sing');
  else if (auto && game && game !== before.game && visible.includes('game')) open('game');
  before = { game, sang: playing, showN: s.show.n };
}

open(single || (DEMO && params.get('app')) || 'clock');
const door = doorAlert(() => open('home'));
if (!single) document.body.append(door.el);
let version = null;
listen((s) => {
  // After an update the page itself is out of date too.
  if (version && s.version && s.version !== version) { location.reload(); return; }
  version = s.version || version;
  state = s;
  door.update(s);
  layRail(s.screen);
  const homeTab = rail.querySelector('[data-app="home"]')?.lastChild;
  if (homeTab && s.home?.name && homeTab.textContent !== s.home.name) homeTab.textContent = s.home.name;
  // Sing and game keep running in the background: one watches for lyrics, one keeps its chart.
  apps.sing.update(s);
  apps.game.update(s);
  if (current !== 'sing' && current !== 'game') apps[current].update(s);
  if (!single && !DEMO) follow(s);
});

(function loop() {
  if (current === 'sing') apps.sing.frame();
  requestAnimationFrame(loop);
}());
if (!single || single === 'timer') {
  setInterval(() => {
    const { label, done } = apps.timer.tick();
    const tab = rail.querySelector('[data-app="timer"]')?.lastChild;
    if (tab && tab.textContent !== label) tab.textContent = label;
    if (done) open('timer');
  }, 250);
}
addEventListener('resize', () => { arrows(); apps.sing.resize(); apps[current].shown?.(); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (current === 'tv' && apps.tv.key(e)) { e.preventDefault(); return; }
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') post('/api/transport', { cmd: 'toggle' });
  const app = visible[Number(e.key) - 1];
  if (app && !single) open(app);
});
