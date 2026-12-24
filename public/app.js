import { DEMO, h, icon, listen, params, post } from './core.js';
import { createClaude, createClock, createGame, createHome } from './panels.js';
import { createSing } from './sing.js';
import { createTv } from './tv.js';

const NAMES = { clock: 'Clock', sing: 'Sing', game: 'Game', claude: 'Claude', home: 'Home', tv: 'TV' };
const stage = document.getElementById('stage');
const rail = document.getElementById('rail');

const apps = { clock: createClock(open), sing: createSing(), game: createGame(), claude: createClaude(), home: createHome(), tv: createTv() };
// /sing, /game and so on show one app without the rail, for an iCUE slot of its own.
const single = Object.keys(NAMES).find((a) => a === location.pathname.split('/').pop() || a === params.get('only'));
let current = null;
let state = null;
let before = { game: null, sang: false, showN: null };
let auto = true;
try { auto = localStorage.getItem('auto') !== 'off'; } catch { /* private window */ }

function open(app) {
  if (app === current || !apps[app]) return;
  current = app;
  document.body.dataset.app = app;
  stage.replaceChildren(apps[app].el);
  for (const b of rail.querySelectorAll('[data-app]')) {
    if (b.dataset.app === app) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (state) apps[app].update(state);
  apps[app].shown?.();
}

rail.append(...Object.entries(NAMES).map(([id, name]) => h('button', { 'data-app': id, style: { background: `var(--${id})` }, onclick: () => open(id) }, icon(id), name)),
  h('button', { class: 'auto', title: 'Switch apps when a song or game starts', onclick: (e) => {
    auto = !auto;
    try { localStorage.setItem('auto', auto ? 'on' : 'off'); } catch { /* private window */ }
    e.currentTarget.textContent = auto ? 'Auto on' : 'Auto off';
  } }, auto ? 'Auto on' : 'Auto off'));
document.body.classList.toggle('solo-app', Boolean(single));

/** Opens an app only when something starts, so a tap is never undone a moment later. */
function follow(s) {
  const playing = Boolean(s.now?.playing) && apps.sing.hasLyrics();
  const game = s.game?.name || null;
  if (before.showN !== null && s.show.n !== before.showN) open(s.show.app);
  else if (auto && playing && !before.sang) open('sing');
  else if (auto && game && game !== before.game) open('game');
  before = { game, sang: playing, showN: s.show.n };
}

open(single || (DEMO && params.get('app')) || 'clock');
listen((s) => {
  state = s;
  const homeTab = rail.querySelector('[data-app="home"]').lastChild;
  if (s.home?.name && homeTab.textContent !== s.home.name) homeTab.textContent = s.home.name;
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
addEventListener('resize', () => { apps.sing.resize(); apps[current].shown?.(); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (current === 'tv' && apps.tv.key(e)) { e.preventDefault(); return; }
  if (e.key === ' ' && e.target.tagName !== 'BUTTON') post('/api/transport', { cmd: 'toggle' });
  const app = Object.keys(NAMES)[Number(e.key) - 1];
  if (app && !single) open(app);
});
