// Garage doors that have been left open: how long for, and a reminder over whichever app is open.
import { h } from './core.js';
import { ago, doorLeftOpen } from './icons.js';

export const openFor = (since) => (since && Date.now() - since > 60e3 ? `Open for ${ago(Date.now() - since)}` : 'Open');

export function doorAlert(show) {
  const words = h('b', { class: 'clip' });
  const left = new Set(); // doors someone has said to leave, until they close
  let door = null;
  const el = h('div', { id: 'door', role: 'alert', hidden: true }, words,
    h('button', { class: 'pill main', onclick: () => { el.hidden = true; left.add(door); show(); } }, 'Show the door'),
    h('button', { class: 'pill', onclick: () => { el.hidden = true; left.add(door); } }, 'Leave it open'));
  return { el,
    update(s) {
      const d = doorLeftOpen(s.home?.items, s.screen?.doorMinutes, Date.now(), left);
      door = d && `${d.id} ${d.since}`;
      el.hidden = !d;
      const text = d ? `${d.name} has been open for ${ago(Date.now() - d.since)}` : '';
      if (d && words.textContent !== text) words.textContent = text;
    } };
}
