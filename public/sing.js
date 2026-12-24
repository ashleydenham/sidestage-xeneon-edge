import { canvasFor, get, h, icon, mmss, notice, post } from './core.js';
import { lineAt, prepare, stampedFill, wordFill } from './timing.js';

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};

const LANGUAGES = { ja: 'Japanese', ko: 'Korean', zh: 'Chinese', other: 'Original' };

export function createSing() {
  const el = h('section', { class: 'app sing' });
  let state = null;
  let song = { key: null, lines: null, plain: null };
  let shown = null; // which layout is on screen
  let line = -1;
  let seen = { position: 0, at: 0 };
  let duet = store.get('duet', false);
  let phonetic = store.get('phonetic', true); // other languages in English letters
  let parts = {};
  let picker = null;
  let timing = false; // whether the lyric timing buttons are open
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const nudgeKey = () => `nudge-${state?.now?.source}`;
  const nudge = () => store.get(nudgeKey(), 0);
  const position = () => seen.position + (state?.now?.playing ? (performance.now() - seen.at) / 1000 : 0);
  const length = () => state.now.duration || (song.lines ? song.lines.at(-1).end + 8 : 0);
  const singer = (l) => (duet ? l.singer : 0);

  async function loadLyrics(key) {
    song = { key, lines: null, plain: null };
    const d = await get('/api/lyrics').catch(() => null);
    if (!d || d.key !== key || song.key !== key) { if (song.key === key) song.key = null; return; }
    song = { key, data: d, instrumental: d.instrumental };
    useVersion(store.get(`language-${key}`, d.language));
  }

  /** Some songs come in several languages under one title. This picks which words to show. */
  function useVersion(name) {
    const d = song.data;
    const v = d.versions?.[name] || d;
    const lines = v.lines?.length ? prepare(v.lines) : [];
    Object.assign(song, { language: d.versions?.[name] ? name : d.language, lines: lines.length ? lines : null,
      plain: v.plain, plainSay: v.plainSay, foreign: Boolean(v.plainSay || lines.some((l) => l.say)) });
    shown = null;
    render();
  }

  const spelled = (l) => (phonetic && l?.say ? l.say.map((w) => w.text).join(' ') : l?.text || '');

  function update(next) {
    state = next;
    const now = next.now;
    if (now) {
      // Small differences are only network delay. Jump when it is really a seek.
      const drift = now.position - position();
      const keep = now.playing && Math.abs(drift) < 0.35;
      seen = { position: keep ? position() + drift * 0.2 : now.position, at: performance.now() };
    }
    const l = next.lyrics;
    if (!l.key) song = { key: null, lines: null, plain: null };
    else if (!l.loading && !l.error && song.key !== l.key) loadLyrics(l.key);
    render();
  }

  // ---------- layouts ----------
  function header() {
    const now = state.now;
    const value = h('span', {}, `${nudge() >= 0 ? '+' : '−'}${Math.abs(nudge()).toFixed(1)}s`);
    const move = (d) => () => {
      store.set(nudgeKey(), Math.round((nudge() + d) * 10) / 10);
      value.textContent = `${nudge() >= 0 ? '+' : '−'}${Math.abs(nudge()).toFixed(1)}s`;
    };
    return h('header', {},
      now.art && h('img', { class: 'art', src: now.art, alt: '', onerror: (e) => e.currentTarget.remove() }),
      h('div', { class: 'what' }, h('b', { class: 'clip' }, now.title), h('span', { class: 'clip' }, now.artist)),
      song.lines && h('div', { class: 'nudge' },
        timing && [h('button', { class: 'pill', 'aria-label': 'Lyrics later', onclick: move(-0.2) }, 'Later'), value,
          h('button', { class: 'pill', 'aria-label': 'Lyrics sooner', onclick: move(0.2) }, 'Sooner')],
        h('button', { class: 'pill timing', 'aria-expanded': String(timing), onclick: () => {
          timing = !timing;
          el.querySelector('header').replaceWith(header());
          el.querySelector('.timing').focus({ preventScroll: true });
        } }, timing ? 'Done' : 'Timing')),
      Object.keys(song.data?.versions || {}).length > 1 && h('button', { class: 'pill', 'aria-label': `Lyrics in ${LANGUAGES[song.language]}. Change language`, onclick: () => {
        const all = Object.keys(song.data.versions);
        const next = all[(all.indexOf(song.language) + 1) % all.length];
        store.set(`language-${song.key}`, next);
        useVersion(next);
      } }, LANGUAGES[song.language]),
      song.foreign && h('button', { class: 'pill', 'aria-pressed': String(phonetic), onclick: () => {
        phonetic = !phonetic; store.set('phonetic', phonetic); shown = null; render();
      } }, 'Phonetics'),
      song.lines && h('button', { class: 'pill', 'aria-pressed': String(duet), onclick: () => {
        duet = !duet; store.set('duet', duet); shown = null; render();
      } }, 'Duet'),
      now.source === 'solo' && h('button', { class: 'pill', onclick: () => post('/api/stop') }, 'Stop'),
      h('button', { class: 'pill', onclick: openPicker }, state.queue.length ? `Songs (${state.queue.length})` : 'Songs'));
  }

  function footer() {
    parts.play = h('button', { class: 'round', 'aria-label': 'Play or pause', onclick: () => post('/api/transport', { cmd: 'toggle' }) });
    parts.playing = null;
    parts.time = h('span', { class: 'clock-text' });
    parts.map = h('canvas', { 'aria-label': 'Song map', role: 'img' });
    const seek = (e) => {
      if (!state.now.canSeek || !length()) return;
      const box = parts.map.getBoundingClientRect();
      let t = ((e.clientX - box.left) / box.width) * length();
      // Land just before a line, so there is a moment to come in.
      const near = song.lines?.findLast((l) => l.t <= t + 1);
      if (near) t = Math.max(0, near.t - 1.5 - nudge());
      post('/api/transport', { cmd: 'seek', value: t });
    };
    const step = (e) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by || !state.now.canSeek || !song.lines) return;
      e.preventDefault();
      const to = song.lines[Math.max(0, Math.min(song.lines.length - 1, line + by))];
      post('/api/transport', { cmd: 'seek', value: Math.max(0, to.t - 1.5 - nudge()) });
    };
    return h('footer', {},
      h('button', { class: 'round', 'aria-label': 'Previous', onclick: () => post('/api/transport', { cmd: 'prev' }) }, icon('prev')),
      parts.play,
      h('button', { class: 'round', 'aria-label': 'Next', onclick: () => post('/api/transport', { cmd: 'next' }) }, icon('next')),
      h('div', { class: 'map', tabindex: state.now.canSeek ? '0' : null, role: state.now.canSeek ? 'group' : null, 'aria-label': state.now.canSeek ? 'Song position. Use the left and right arrow keys to move by a line.' : null, onclick: seek, onkeydown: step }, parts.map), parts.time);
  }

  function emptyView() {
    const remote = state.remote;
    return h('div', { class: 'empty' },
      h('h1', {}, 'Play a song and sing along'),
      h('p', {}, 'Start one on your Apple TV or in any music app on this PC. The words appear here by themselves.'),
      remote && h('p', {}, `On your Mac or phone, open ${remote.address} and enter ${remote.code}.`),
      h('button', { class: 'pill main', onclick: openPicker }, 'Pick a song'));
  }

  function render() {
    if (!state) return;
    const now = state.now;
    const mode = !now ? 'empty' : song.lines ? 'timed' : song.plain ? 'plain' : 'none';
    const id = [mode, now?.title, now?.artist, now?.source, now?.art, state.queue.length, state.lyrics.loading, state.lyrics.error, state.remote?.address].join('|');
    if (id === shown) return;
    shown = id;
    line = -1;
    parts = {};
    if (mode === 'empty') { el.replaceChildren(emptyView()); } else if (mode === 'timed') {
      parts.count = h('div', { class: 'count' }, h('i'), h('i'), h('i'));
      parts.now = h('div', { class: 'now' });
      parts.next = h('div', { class: 'next clip' });
      parts.who = h('div', { class: 'who' });
      parts.band = h('div', { class: 'band' }, parts.count, parts.now);
      parts.lyric = h('div', { class: 'lyric' }, parts.band, h('div', { class: 'after' }, parts.next, parts.who));
      el.replaceChildren(header(), parts.lyric, footer());
    } else if (mode === 'plain') {
      el.replaceChildren(header(), h('div', { class: 'plain', tabindex: '0' }, (phonetic && song.plainSay) || song.plain), footer());
    } else {
      const waiting = state.lyrics.loading || (song.key !== state.lyrics.key && !state.lyrics.error);
      const words = state.lyrics.error || (waiting ? 'Finding the words'
        : song.instrumental ? 'This one is instrumental' : 'No lyrics for this song yet');
      el.replaceChildren(header(), h('div', { class: 'empty' }, h('h1', {}, words),
        !waiting && !state.lyrics.error && !song.instrumental && h('p', {}, 'Lyrics come from LRCLIB, a free community library. You can add this song at lrclib.net.')), footer());
    }
    if (picker) {
      for (const c of el.children) c.inert = true;
      el.append(picker);
    }
  }

  // ---------- drawing ----------
  /** Fits a line as large as it can be: narrower letters first, then two rows, then smaller. */
  function fit(node) {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const width = node.clientWidth;
    const room = parts.band.clientHeight - parseFloat(getComputedStyle(parts.band).paddingTop);
    const set = (size, stretch, wrap) => {
      node.style.fontSize = `${size * rem}px`;
      node.style.fontStretch = `${stretch}%`;
      node.style.whiteSpace = wrap ? 'normal' : 'nowrap';
    };
    for (const [size, stretch] of [[13, 100], [13, 87], [13, 75], [11, 75], [9.5, 75], [8.4, 75]]) {
      set(size, stretch, false);
      if (node.scrollWidth <= width && node.offsetHeight <= room) return;
    }
    for (let size = 9.5; size >= 5; size -= 0.5) {
      set(size, 75, true);
      if (node.offsetHeight <= Math.min(room, size * rem * 2.4) && node.scrollWidth <= width) return;
    }
  }

  /** The next line is what everyone reads ahead to, so it is shown whole when it can be. */
  function fitNext(node) {
    for (const [size, stretch] of [[5.4, 100], [5.4, 75], [4.2, 75], [3.4, 75], [2.8, 75]]) {
      node.style.fontSize = `${size}rem`;
      node.style.fontStretch = `${stretch}%`;
      if (node.scrollWidth <= node.clientWidth) return;
    }
  }

  /** One strip of colour for each row of the line. Together they cover the band from top to bottom. */
  function layRows() {
    parts.band.querySelectorAll('.fill').forEach((old) => old.remove());
    const tall = parts.now.offsetHeight / Math.max(1, new Set(parts.words.map((w) => w.offsetTop)).size);
    parts.rows = [];
    for (const word of parts.words) {
      let row = parts.rows.at(-1);
      if (!row || row.y !== word.offsetTop) {
        row = { y: word.offsetTop, words: [], fill: h('i', { class: 'fill' }) };
        parts.rows.push(row);
      }
      row.words.push({ left: word.offsetLeft, width: word.offsetWidth });
    }
    parts.rows.forEach((row, n) => {
      row.fill.style.top = n ? `${parts.now.offsetTop + n * tall}px` : '0';
      row.fill.style.bottom = n < parts.rows.length - 1 ? `${parts.band.clientHeight - parts.now.offsetTop - (n + 1) * tall}px` : '0';
    });
    parts.band.prepend(...parts.rows.map((r) => r.fill));
  }

  /** Moves the edge of the colour, and splits the letters exactly where it falls. */
  function paint(fill) {
    let n = 0;
    for (const row of parts.rows) {
      let edge = 0;
      let from = 0;
      for (const w of row.words) {
        const end = w.left + w.width;
        // The gap before a word belongs to it, so the edge never jumps.
        const x = from + (end - from) * fill[n];
        if (fill[n] > 0) edge = x;
        parts.words[n].style.setProperty('--p', `${w.width ? Math.max(0, Math.min(100, ((x - w.left) / w.width) * 100)) : 0}%`);
        from = end;
        n += 1;
      }
      row.fill.style.width = `${edge}px`;
    }
  }

  const afterBreak = (i) => song.lines[i].t - (song.lines[i - 1]?.end ?? 0) > 3.2;

  function showLine(i) {
    const from = i === line + 1 && line >= 0 && !calm.matches ? parts.next.getBoundingClientRect() : null;
    const fromSize = parseFloat(getComputedStyle(parts.next).fontSize);
    line = i;
    const l = song.lines[i];
    // Named as well as coloured, for anyone who cannot tell the two colours apart.
    parts.who.textContent = duet ? `Singer ${singer(l) + 1}` : '';
    const say = phonetic && l.say;
    parts.beats = say ? say.map((w) => w.beats) : undefined;
    const words = say ? say.map((w) => w.text) : l.words ? l.words.map((w) => w.text) : l.text.split(' ');
    parts.lyric.className = `lyric singer-${singer(l)} ${afterBreak(i) ? 'cued' : ''}`;
    parts.words = words.map((w) => h('span', {}, w));
    parts.now.replaceChildren(...parts.words.flatMap((s, n) => (n ? [' ', s] : [s])));
    parts.next.textContent = spelled(song.lines[i + 1]);
    fitNext(parts.next);
    fit(parts.now);
    layRows();
    if (from) {
      // The next line rises into place, so the eye follows it up instead of hunting for it.
      const to = parts.now.getBoundingClientRect();
      parts.now.animate([{ transformOrigin: '0 0', transform: `translateY(${from.top - to.top}px) scale(${fromSize / parseFloat(parts.now.style.fontSize)})` },
        { transformOrigin: '0 0', transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      parts.next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 160, fill: 'backwards' });
    }
  }

  function drawMap(t) {
    const { c, w, h: ht, rem } = canvasFor(parts.map);
    const total = length();
    if (!total) return;
    const x = (s) => (s / total) * w;
    const base = ht - rem * 0.6;
    c.fillStyle = 'rgb(255 255 255 / .2)';
    c.fillRect(0, base, w, rem * 0.2);
    for (const l of song.lines || []) {
      const tall = Math.min(1, 0.25 + l.pace / 7) * (base - rem * 0.6);
      const x0 = x(l.t);
      const x1 = Math.max(x0 + 2, x(l.end) - 2);
      const done = Math.max(0, Math.min(1, (t - l.t) / (l.end - l.t)));
      const colour = singer(l) ? '#5fe6d2' : '#ffd23f';
      c.globalAlpha = duet ? 0.38 : 1;
      c.fillStyle = duet ? colour : '#8868a3';
      c.fillRect(x0, base - tall, x1 - x0, tall);
      c.globalAlpha = 1;
      c.fillStyle = colour;
      c.fillRect(x0, base - tall, (x1 - x0) * done, tall);
    }
    c.fillStyle = '#fbf5ff';
    c.fillRect(x(Math.min(total, Math.max(0, t))) - rem * 0.1, 0, rem * 0.2, ht);
  }

  function frame() {
    if (!state?.now || !parts.map) return;
    if (parts.playing !== state.now.playing) {
      parts.playing = state.now.playing;
      parts.play.replaceChildren(icon(parts.playing ? 'pause' : 'play'));
    }
    const real = Math.max(0, position());
    parts.time.textContent = `${mmss(real)} / ${mmss(length())}`;
    const t = real + nudge();
    drawMap(t);
    if (!song.lines || !parts.now) return;
    const i = lineAt(song.lines, t);
    if (i !== line) showLine(i);
    const l = song.lines[i];
    const fill = l.words && !parts.beats ? stampedFill(l.words, l.end, t) : wordFill(parts.words.map((s) => s.textContent), Math.max(0, Math.min(1, (t - l.t) / (l.end - l.t))), parts.beats);
    paint(fill);
    // Count in when there was a break before this line.
    const wait = l.t - t;
    parts.count.style.visibility = wait > 0 && afterBreak(i) ? 'visible' : 'hidden';
    [...parts.count.children].forEach((d, n) => d.classList.toggle('out', wait < 3 - n));
  }

  // ---------- song picker ----------
  function openPicker() {
    const opener = document.activeElement;
    const input = h('input', { type: 'search', placeholder: 'Song or artist', 'aria-label': 'Song or artist', autocomplete: 'off' });
    const list = h('ul');
    const title = h('span', {}, 'Up next');
    const row = (s, queued) => h('li', {},
      h('button', { class: 'song', onclick: () => { close(); post('/api/sing', s); } },
        h('b', { class: 'clip' }, s.title), h('span', { class: 'clip' }, `${s.artist}${s.duration ? `, ${mmss(s.duration)}` : ''}`)),
      queued
        ? h('button', { class: 'pill', onclick: async (e) => { const li = e.target.closest('li'); if (await post('/api/unqueue', { id: s.id })) li.remove(); } }, 'Remove')
        : h('button', { class: 'pill', onclick: async () => { if (await post('/api/queue', s)) notice(`Added ${s.title} to the queue`); } }, 'Add to queue'));
    const showQueue = () => {
      title.textContent = state.queue.length ? 'Up next' : 'Search for a song to sing without a player';
      list.replaceChildren(...state.queue.map((s) => row(s, true)));
    };
    let timer;
    let asked = 0;
    const search = () => {
      clearTimeout(timer);
      asked += 1;
      const mine = asked;
      const q = input.value.trim();
      if (q.length < 3) return showQueue();
      timer = setTimeout(async () => {
        title.textContent = 'Searching';
        try {
          const found = await get(`/api/search?q=${encodeURIComponent(q)}`);
          if (mine !== asked) return;
          title.textContent = found.length ? 'Tap a song to sing it now' : 'No songs with timed lyrics match. Try the artist as well.';
          list.replaceChildren(...found.map((s) => row(s, false)));
        } catch {
          if (mine === asked) title.textContent = "Can't reach the lyrics service. Check the internet connection.";
        }
      }, 450);
      return undefined;
    };
    input.addEventListener('input', search);
    const type = (k) => () => {
      input.value = k === 'back' ? input.value.slice(0, -1) : k === 'clear' ? '' : input.value + k;
      search();
    };
    const key = (k, label = k, cls = '') => h('button', { class: cls, onclick: type(k), 'aria-label': k === ' ' ? 'Space' : k === 'back' ? 'Delete' : k }, label);
    const close = () => {
      picker.remove();
      picker = null;
      for (const c of el.children) c.inert = false;
      (opener?.isConnected ? opener : [...el.querySelectorAll('.pill')].at(-1))?.focus({ preventScroll: true });
    };
    picker = h('div', { class: 'picker', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Songs', onkeydown: (e) => { if (e.key === 'Escape') close(); } },
      h('div', {}, input, h('div', { class: 'keys' },
        ...['1234567890', 'qwertyuiop', "asdfghjkl'"].map((r) => h('div', {}, [...r].map((k) => key(k)))),
        h('div', {}, [...'zxcvbnm'].map((k) => key(k)), key('back', 'Delete', 'wide')),
        h('div', {}, key('clear', 'Clear', 'wide'), key(' ', 'Space', 'wide')))),
      h('div', { class: 'side' }, h('div', { class: 'bar' }, title, h('button', { class: 'pill', onclick: close }, 'Close')), list));
    showQueue();
    for (const c of el.children) c.inert = true;
    el.append(picker);
    input.focus({ preventScroll: true });
  }

  return { el, update, frame, resize() { line = -1; }, hasLyrics: () => Boolean(song.lines), openPicker };
}
