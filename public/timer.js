// A kitchen, garage and karaoke-turn timer. It is kept in the browser, so it survives a reload.
import { h, store } from './core.js';

const PRESETS = [1, 3, 5, 10, 15, 20, 30, 45, 60];
const LONGEST = 599 * 60; // seconds
const RING_FOR = 60; // seconds

/** Seconds left, below zero once it has run out. t is { length, endsAt } running or { length, left } held. */
export const secondsLeft = (t, now = Date.now()) => (t.endsAt ? (t.endsAt - now) / 1000 : t.left);

export function timerText(s) {
  const n = Math.max(0, Math.ceil(s));
  const two = (v) => String(v).padStart(2, '0');
  return n >= 3600 ? `${Math.floor(n / 3600)}:${two(Math.floor(n / 60) % 60)}:${two(n % 60)}` : `${Math.floor(n / 60)}:${two(n % 60)}`;
}

export function createTimer() {
  let t = store.get('timer', { length: 300, left: 300 });
  let rung = -1; // the last second a chime was played for
  let audio = null;
  const fill = h('div', { class: 'fill' });
  const time = h('div', { class: 'time', role: 'timer' });
  const note = h('div', { class: 'note', 'aria-live': 'polite' });
  const go = h('button', { class: 'go' });
  const less = h('button', { onclick: () => add(-60) }, '1 min less');
  const more = h('button', { onclick: () => add(60) }, '1 min more');
  const reset = h('button', { onclick: () => { change({ length: t.length, left: t.length }); } }, 'Reset');
  const el = h('section', { class: 'app timer' }, fill, h('div', { class: 'left' }, time, note),
    h('div', { class: 'controls' }, h('div', { class: 'presets', role: 'group', 'aria-label': 'Start a timer' }, PRESETS.map((m) =>
      h('button', { onclick: () => { ready(); change({ length: m * 60, endsAt: Date.now() + m * 60e3 }); } }, h('b', {}, String(m)), ' min'))),
    h('div', { class: 'row' }, less, more, reset), go));

  function change(next) {
    t = next;
    rung = -1;
    store.set('timer', t);
    paint();
  }
  function add(s) {
    const left = Math.max(0, secondsLeft(t)) + s;
    if (left < 1 || left > LONGEST) return;
    const length = Math.max(left, t.length + s);
    change(t.endsAt ? { length, endsAt: Date.now() + left * 1000 } : { length, left });
  }
  // Browsers only allow sound after a tap, so the tap that starts the timer also readies the chime.
  function ready() {
    try { audio ??= new AudioContext(); audio.resume(); } catch { audio = null; }
  }
  function chime() {
    if (audio?.state !== 'running') return;
    [880, 1174.7].forEach((pitch, n) => {
      const at = audio.currentTime + n * 0.22;
      const tone = audio.createOscillator();
      const loud = audio.createGain();
      tone.frequency.value = pitch;
      loud.gain.setValueAtTime(0.0001, at);
      loud.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
      tone.connect(loud).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.75);
    });
  }
  go.addEventListener('click', () => {
    const left = secondsLeft(t);
    if (t.endsAt && left <= 0) change({ length: t.length, left: t.length });
    else if (t.endsAt) change({ length: t.length, left });
    else { ready(); change({ length: t.length, endsAt: Date.now() + left * 1000 }); }
  });

  function paint() {
    const left = secondsLeft(t);
    const over = Boolean(t.endsAt) && left <= 0;
    const say = over ? "Time's up" : t.endsAt ? `Ends at ${new Date(t.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : left < t.length ? 'Paused' : 'Ready';
    const press = over ? 'Stop' : t.endsAt ? 'Pause' : left < t.length ? 'Carry on' : 'Start';
    time.textContent = timerText(left);
    if (note.textContent !== say) note.textContent = say;
    if (go.textContent !== press) go.textContent = press;
    fill.style.width = `${over ? 100 : Math.min(100, (1 - left / t.length) * 100)}%`;
    el.classList.toggle('over', over);
    el.classList.toggle('long', left > 3599);
    less.disabled = over || left <= 60;
    more.disabled = over;
    reset.disabled = over || (!t.endsAt && left === t.length);
  }

  /** Called a few times a second. Returns the tab's label, and whether the timer has just run out. */
  function tick() {
    const left = secondsLeft(t);
    let done = false;
    if (t.endsAt && left <= 0) {
      const second = Math.floor(-left);
      if (-left > RING_FOR + 1) change({ length: t.length, left: t.length }); // nobody came
      else if (second !== rung) {
        done = rung < 0;
        rung = second;
        if (second % 2 === 0) chime();
      }
    }
    if (el.isConnected) paint();
    return { label: t.endsAt ? timerText(secondsLeft(t)) : 'Timer', done };
  }

  return { el, update: paint, tick };
}
