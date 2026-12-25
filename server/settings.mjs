// What the Settings screen may change. Everything it sends is checked here before it is saved.
export const TABS = ['clock', 'sing', 'game', 'claude', 'home', 'tv', 'timer'];

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
const flag = (v) => (typeof v === 'boolean' ? v : undefined);
const unique = (list) => [...new Set(list)];

/** Every tab once: the saved order first, then any that are new since it was saved. */
export function tabOrder(saved = []) {
  return unique([...saved.filter((t) => TABS.includes(t)), ...TABS]);
}

const CHECKS = {
  tabs: (v) => Array.isArray(v) && { screen: { tabs: tabOrder(v) } },
  hidden: (v) => {
    if (!Array.isArray(v)) return null;
    const hidden = unique(v.filter((t) => TABS.includes(t)));
    return hidden.length < TABS.length && { screen: { hidden } };
  },
  clock24: (v) => (v === null || flag(v) !== undefined) && { screen: { clock24: v } },
  keep: (v) => flag(v) !== undefined && { screen: { keep: v } },
  doorMinutes: (v) => [0, 5, 15, 30, 60].includes(v) && { screen: { doorMinutes: v } },
  musicPlayer: (v) => /^media_player\.[a-z0-9_]+$/.test(v ?? '') && { music: { player: v } },
  homeName: (v) => text(v, 14) && { homeAssistant: { name: text(v, 14) } },
  entities: (v) => {
    if (!Array.isArray(v) || !v.length || v.length > 30) return null;
    if (!v.every((e) => /^[a-z_]+\.[a-z0-9_]+$/.test(e?.id))) return null;
    const list = v.map((e) => ({ id: e.id, ...(text(e.name, 40) && { name: text(e.name, 40) }), ...(/^[a-z-]{1,20}$/.test(e.icon ?? '') && { icon: e.icon }) }));
    return new Set(list.map((e) => e.id)).size === list.length && { homeAssistant: { entities: list } };
  },
  tvApps: (v) => Array.isArray(v) && v.length > 0 && v.length <= 12 && { appleTv: { apps: unique(v.map((a) => text(a, 60)).filter(Boolean)) } },
  weather: (v) => {
    if (v === null) return { weather: { name: '', latitude: null, longitude: null } };
    const { latitude, longitude } = v || {};
    return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
      && { weather: { name: text(v.name, 60), latitude, longitude } };
  },
  claudeTitles: (v) => flag(v) !== undefined && { claude: { showTitles: v } },
  remote: (v) => flag(v) !== undefined && { remote: { enabled: v } },
};

/** The parts of config.json one change touches, or null if it is not allowed. */
export function checkSetting(name, value) {
  return (Object.hasOwn(CHECKS, name) && CHECKS[name](value)) || null;
}
