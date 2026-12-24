// A keyboard on the screen, because the Edge has no keys of its own.
import { h } from './core.js';

/** Types into an input. With shift, the first letter of the text and any after Shift are capitals. */
export function keyboard(input, changed, { shift = false } = {}) {
  let upper = shift && !input.value;
  const letters = [];
  const paint = () => {
    for (const b of letters) b.textContent = upper ? b.dataset.k.toUpperCase() : b.dataset.k;
    shiftKey?.setAttribute('aria-pressed', String(upper));
  };
  const type = (k) => () => {
    const max = input.maxLength > 0 ? input.maxLength : Infinity;
    if (k === 'back') input.value = input.value.slice(0, -1);
    else if (k === 'clear') input.value = '';
    else if (input.value.length < max) input.value += upper ? k.toUpperCase() : k;
    if (shift) { upper = !input.value; paint(); }
    changed?.();
  };
  const key = (k, label = k, cls = '') => h('button', { class: cls, onclick: type(k), 'aria-label': { ' ': 'Space', back: 'Delete' }[k] || k }, label);
  const row = (keys) => [...keys].map((k) => {
    const b = key(k);
    b.dataset.k = k;
    letters.push(b);
    return b;
  });
  const shiftKey = shift ? h('button', { class: 'wide', onclick: () => { upper = !upper; paint(); } }, 'Shift') : null;
  const el = h('div', { class: 'keys' }, ['1234567890', 'qwertyuiop', "asdfghjkl'"].map((r) => h('div', {}, row(r))),
    h('div', {}, shiftKey, row('zxcvbnm'), key('back', 'Delete', 'wide')),
    h('div', {}, key('clear', 'Clear', 'wide'), key(' ', 'Space', 'wide')));
  paint();
  return el;
}
