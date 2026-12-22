// The Apple TV remote. The pad works like the one on a Siri Remote: press an edge to move,
// press the middle to choose, or swipe anywhere on it.
import { h, icon, post } from './core.js';

const SWIPE = 45; // pixels before a touch counts as a swipe
const STEP = 260; // pixels of swipe for each extra move

export function createTv() {
  const el = h('section', { class: 'app tv' });
  let last = '';
  let busy = Promise.resolve();
  let waiting = 0;

  // One at a time and in order, so quick presses land the way they were made.
  function press(cmd, value) {
    if (waiting > 4) return busy;
    waiting += 1;
    busy = busy.then(() => post('/api/tv', { cmd, value })).finally(() => { waiting -= 1; });
    return busy;
  }

  function pad() {
    const way = (cmd, label) => h('button', { class: `way ${cmd}`, 'data-cmd': cmd, 'aria-label': label }, icon('chevron'));
    const node = h('div', { class: 'pad', role: 'group', 'aria-label': 'Move around the Apple TV' },
      way('up', 'Up'), way('left', 'Left'), h('button', { class: 'way select', 'data-cmd': 'select' }, 'Select'), way('right', 'Right'), way('down', 'Down'));
    let start = null;
    let hold = null;
    const flash = (cmd) => {
      const b = node.querySelector(`.${cmd}`);
      b.classList.add('hit');
      setTimeout(() => b.classList.remove('hit'), 160);
    };
    const go = (cmd, n) => { flash(cmd); return press(cmd, n); };
    const letGo = () => { clearTimeout(hold); hold = null; };
    node.addEventListener('pointerdown', (e) => {
      const cmd = e.target.closest('.way')?.dataset.cmd;
      start = { x: e.clientX, y: e.clientY, cmd, held: false };
      node.setPointerCapture(e.pointerId);
      if (!cmd || cmd === 'select') return;
      const mine = start;
      const repeat = async () => {
        if (start !== mine) return;
        mine.held = true;
        if (await go(cmd) && start === mine) hold = setTimeout(repeat, 120);
      };
      hold = setTimeout(repeat, 450);
    });
    node.addEventListener('pointermove', (e) => {
      if (start && !start.held && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SWIPE) letGo();
    });
    node.addEventListener('pointerup', (e) => {
      letGo();
      const s = start;
      start = null;
      if (!s || s.held) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      const far = Math.max(Math.abs(dx), Math.abs(dy));
      if (far > SWIPE) {
        const cmd = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        go(cmd, Math.min(5, 1 + Math.floor(far / STEP)));
      } else if (s.cmd) go(s.cmd);
    });
    node.addEventListener('pointercancel', () => { letGo(); start = null; });
    // Pointer presses are handled above, so a click here can only come from a keyboard or screen reader.
    node.addEventListener('click', (e) => { if (e.detail === 0 && e.target.closest('.way')) go(e.target.closest('.way').dataset.cmd); });
    return node;
  }

  const button = (cmd, label, content = label, cls = '') => h('button', { class: `key ${cls}`, 'aria-label': label, onclick: () => press(cmd) }, content);

  function update(s) {
    const t = s.tv || { ready: false };
    const { title, by, playing, ...shape } = t;
    const id = JSON.stringify(shape);
    if (id !== last) {
      last = id;
      if (!t.ready) {
        el.replaceChildren(h('div', { class: 'empty' }, h('h1', {}, 'Connect your Apple TV'),
          h('p', {}, 'Add the Apple TV integration in Home Assistant and connect Home Assistant to Sidestage. The remote appears here by itself. You can also run the Apple TV bridge that comes with Sidestage.')));
        return;
      }
      const wake = !t.on && t.power;
      el.replaceChildren(pad(),
        h('div', { class: 'side' },
          h('div', { class: 'on' }, h('b', { class: 'clip' }), h('span', { class: 'clip' })),
          h('div', { class: 'buttons' }, button('back', 'Back'), button('home', 'TV home'),
            h('button', { class: 'key play', onclick: () => press('play') }),
            t.power && button(wake ? 'wake' : 'sleep', wake ? 'Wake' : 'Sleep', undefined, wake ? 'main' : ''),
            t.volume && [button('voldown', 'Volume down', 'Quieter'), button('volup', 'Volume up', 'Louder')])),
        t.apps.length > 0 && h('div', { class: 'apps', role: 'group', 'aria-label': 'Open an app' },
          t.apps.map((a) => h('button', { class: `clip ${a === t.app ? 'open' : ''}`, onclick: () => press('app', a) }, a))));
    }
    if (!t.ready) return;
    const [b, span] = el.querySelector('.on').children;
    b.textContent = !t.on ? 'Asleep' : title || 'Nothing playing';
    span.textContent = title && t.on ? by : t.name;
    const play = el.querySelector('.play');
    const label = playing ? 'Pause' : 'Play';
    if (play.getAttribute('aria-label') !== label) {
      play.setAttribute('aria-label', label);
      play.replaceChildren(icon(playing ? 'pause' : 'play'));
    }
  }

  /** Arrow keys, Enter, Escape and Space work while this app is open. */
  function key(e) {
    if (!el.querySelector('.pad')) return false;
    const onButton = e.target.closest?.('button');
    const cmd = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Escape: 'back' }[e.key]
      || (!onButton && { Enter: 'select', ' ': 'play' }[e.key]);
    if (!cmd) return false;
    press(cmd);
    return true;
  }

  return { el, update, key };
}
