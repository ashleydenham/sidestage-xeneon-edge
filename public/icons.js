// Line icons for things around the home, drawn on a 24 by 24 grid, and the colours of lights.
const LINES = {
  bulb: 'M9 17.500h6M10 21h4M9 17.500c0-2.500-3-3.800-3-8a6 6 0 0 1 12 0c0 4.200-3 5.500-3 8',
  lamp: 'M8 3h8l3.500 9h-15zM12 12v9M8 21h8',
  wall: 'M4 3v18M4 12h5M9 8h6l3 8H9zM12 5V3M17 5.500l1.500-1.500M20 10h1.500',
  spot: 'M4 3h16M12 3v3M8 6h8l1 6H7zM8 15l-2 5M12 15v6M16 15l2 5',
  strip: 'M3 9c3-5 6-5 9 0s6 5 9 0M3 15c3-5 6-5 9 0s6 5 9 0M7.500 5.200v6M16.500 12.800v6',
  garage: 'M3 21V9l9-6 9 6v12M6.500 21V11h11v10M6.500 14.300h11M6.500 17.700h11',
  'garage-open': 'M3 21V9l9-6 9 6v12M6.500 21V11h11v10M6.500 13h11M9 21v-3.500l1.200-2h3.600l1.200 2V21M9 18.500h6',
  gate: 'M3 21V6M21 21V6M3 9c6 0 12-3 18 0M3 18h18M7.500 8.700V18M12 7.800V18M16.500 7.800V18',
  door: 'M6 21V3h12v18M3 21h18M14.500 12v1',
  blind: 'M3 3.500h18M5 3.500V16h14V3.500M5 7.600h14M5 11.800h14M12 16v4M10.500 20h3',
  speaker: 'M6 3h12v18H6zM12 11a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM12 6.500v.6',
  soundbar: 'M2.500 9h19v6h-19zM6 12h.6M9.500 12h5M17.500 12h.6M5 15v2M19 15v2',
  tv: 'M2.500 4.500h19v12h-19zM8 20.500h8M12 16.500v4',
  plug: 'M8.500 3v5M15.500 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  fan: 'M12 10.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM12 10.500c-3-3-2.500-7.500.5-7.500s3 4-.5 7.500M13.500 12c3-3 7.500-2.500 7.500.5s-4 3-7.500-.5M12 13.500c3 3 2.500 7.500-.5 7.500s-3-4 .5-7.500M10.500 12c-3 3-7.500 2.500-7.500-.5s4-3 7.500.5',
  tools: 'M14.500 6.500a4 4 0 0 1 5-3.800L17 5.200l1.800 1.800 2.500-2.500a4 4 0 0 1-5.300 5L7 18.500a2.100 2.100 0 0 1-3-3l9-9M5.600 16.900h.1',
  star: 'M12 3l2.700 5.800 6.300.8-4.600 4.300 1.200 6.300L12 17.100l-5.600 3.100 1.200-6.300L3 9.600l6.300-.8z',
  heat: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8M17 5h3M17 9h2',
};
/** The ones offered in Settings. An open garage is chosen for you when the door is up. */
export const CHOICES = Object.keys(LINES).filter((k) => k !== 'garage-open' && k !== 'heat');

export function lineIcon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'line-icon', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', LINES[name] || LINES.bulb);
  svg.append(path);
  return svg;
}

/** The icon for a device: the one picked in Settings, or a guess from what it is and what it is called. */
export function iconFor({ kind, name = '', icon, power, on }) {
  let pick = CHOICES.includes(icon) ? icon : null;
  const has = (words) => new RegExp(`\\b(${words})`, 'i').test(name);
  if (!pick && kind === 'light') pick = has('strip|led|neon') ? 'strip' : has('wall') ? 'wall' : has('spot|down') ? 'spot' : has('lamp|desk|bed') ? 'lamp' : 'bulb';
  if (!pick && kind === 'cover') pick = has('gate') ? 'gate' : has('blind|curtain|shade|awning') ? 'blind' : 'garage';
  if (!pick && kind === 'media_player') pick = power || has('tv') ? 'tv' : has('bar|bose|sound') ? 'soundbar' : 'speaker';
  pick ||= { fan: 'fan', scene: 'star', script: 'star', climate: 'heat' }[kind] || 'plug';
  return pick === 'garage' && on ? 'garage-open' : pick;
}

/** Hue 0 to 360 and saturation 0 to 100 as a CSS colour at full brightness. */
export function hsCss(hue, sat) {
  const part = (n) => {
    const k = (n + hue / 60) % 6;
    return Math.round(255 * (1 - (sat / 100) * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return `rgb(${part(5)} ${part(3)} ${part(1)})`;
}

export function ago(ms) {
  const m = Math.floor(ms / 60e3);
  if (m < 60) return m === 1 ? '1 minute' : `${m} minutes`;
  const hours = Math.floor(m / 60);
  return hours < 24 ? `${hours}h ${m % 60}m` : hours < 48 ? '1 day' : `${Math.floor(hours / 24)} days`;
}

/** The door that has been open longest, past the limit, that nobody has said to leave. */
export function doorLeftOpen(items = [], minutes = 0, now = Date.now(), left = new Set()) {
  if (!minutes) return null;
  return items.filter((i) => i.kind === 'cover' && i.state === 'open' && i.since && now - i.since >= minutes * 60e3 && !left.has(`${i.id} ${i.since}`))
    .sort((a, b) => a.since - b.since)[0] || null;
}
