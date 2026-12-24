// Shared helpers: building elements, formatting, and talking to the server (or the demo).
export const params = new URLSearchParams(location.search);
export const DEMO = params.has('demo') || location.hostname.endsWith('github.io');

/** Choices kept in this browser. */
export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const PATHS = {
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-1 3h2v5.6l3.6 2.1-1 1.7L11 12.7z',
  sing: 'M15.5 3a5.5 5.5 0 0 0-5.3 7L3 18.6 5.4 21l8.6-7.2A5.5 5.5 0 1 0 15.5 3z',
  game: 'M7 7h10a5 5 0 0 1 5 5c0 3-1 6-3.2 6-1.6 0-2.3-2-3.8-2H9c-1.500 0-2.200 2-3.800 2C3 18 2 15 2 12a5 5 0 0 1 5-5zm0 2.500v1.500H5.500v2H7v1.500h2V13h1.500v-2H9V9.500zM16 10v2h2v-2z',
  claude: 'M4 4h16v12H10l-5 4v-4H4z',
  home: 'M12 3 2.500 11H5v9h5v-6h4v6h5v-9h2.500z',
  tv: 'M2.5 4h19v13h-19zm2 2v9h15V6zM8 19h8v2H8z',
  timer: 'M9 1.500h6v2H9zM12 5a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zm-1 3.500h2v6h-2z',
  settings: 'M3 5h9V3h3v2h6v2.500h-6v2h-3v-2H3zM3 10.800h3v-2h3v2h12v2.500H9v2H6v-2H3zM3 16.500h11v-2h3v2h4V19h-4v2h-3v-2H3z',
  chevron: 'M5 15.500 12 8.500l7 7-1.700 1.700L12 11.900l-5.300 5.300z',
  play: 'M7 4l13 8-13 8z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  next: 'M5 4l10 8-10 8zM16 4h3v16h-3z', prev: 'M19 4 9 12l10 8zM5 4h3v16H5z',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('fill-rule', 'evenodd');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
export function hoursMinutes(ms) {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m}m` : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
}

let noticeTimer;
export function notice(text, lasting = false) {
  const el = document.getElementById('notice');
  clearTimeout(noticeTimer);
  el.textContent = text || '';
  el.hidden = !text;
  if (text && !lasting) noticeTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

const demo = DEMO ? await import('./demo.js') : null;

export async function get(path) {
  if (demo) return demo.get(path);
  const r = await fetch(path);
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Something went wrong');
  return d;
}

export async function post(path, body = {}) {
  try {
    if (demo) return demo.post(path, body);
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sidestage': '1' },
      body: JSON.stringify(body) });
    if (!r.ok) notice((await r.json()).error || "That didn't work. The player may not allow it.");
    return r.ok;
  } catch {
    notice("Can't reach Sidestage. Check that it is running on this PC.");
    return false;
  }
}

export function listen(onState) {
  if (demo) return demo.listen(onState);
  const es = new EventSource('/api/events');
  let lost = false;
  es.onmessage = (e) => {
    if (lost) notice('');
    lost = false;
    onState(JSON.parse(e.data));
  };
  es.onerror = () => { lost = true; notice('Sidestage has stopped on this PC. Start it again and this screen will reconnect.', true); };
  return es;
}

/** Sizes a canvas to its box and returns a context that draws in CSS pixels. */
export function canvasFor(canvas) {
  const { clientWidth: w, clientHeight: ht } = canvas;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(ht * dpr);
  }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, ht);
  return { c, w, h: ht, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) };
}
