// Home Assistant. The access token stays in this process and never reaches the screen.
const TOGGLES = ['light', 'switch', 'fan', 'input_boolean'];
const BUTTONS = ['scene', 'script'];
const domainOf = (id) => id.split('.')[0];
const COLOURS = ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'];

/** Moods for the lights on show, for homes that have no scenes yet. */
export const MOODS = {
  bright: { name: 'Bright', pct: 100, kelvin: 4500, rgb: [255, 236, 214] },
  cosy: { name: 'Cosy', pct: 45, kelvin: 2700, rgb: [255, 169, 87] },
  sing: { name: 'Sing', pct: 70, rgb: [176, 38, 255] },
  game: { name: 'Game', pct: 45, rgb: [0, 170, 190] },
  off: { name: 'All off', pct: 0 },
};

/** What one light should do for a mood, using only what that light can show. */
export function moodService(light, id) {
  const mood = MOODS[id];
  if (!mood || light.offline) return null;
  const target = { entity_id: light.id };
  if (!mood.pct) return ['light', 'turn_off', target];
  const data = light.dimmable ? { ...target, brightness_pct: mood.pct } : target;
  if (mood.kelvin && light.modes.includes('color_temp')) data.color_temp_kelvin = mood.kelvin;
  else if (light.modes.some((m) => COLOURS.includes(m))) data.rgb_color = mood.rgb;
  return ['light', 'turn_on', data];
}

const KINDS = [...TOGGLES, ...BUTTONS, 'climate', 'cover', 'media_player'];
const nameOf = (s) => s.attributes?.friendly_name || s.entity_id.split('.')[1].replaceAll('_', ' ');

export function shapeStates(states, wanted = []) {
  const usable = states.filter((s) => KINDS.includes(domainOf(s.entity_id)));
  let list;
  if (wanted.length) {
    list = wanted.map((w) => usable.find((s) => s.entity_id === (w.id || w))).filter(Boolean);
  } else {
    // Nothing chosen yet: lights, scenes and heating only. Doors are left out so nobody opens one
    // by surprise, and switches because one may be the plug this PC, the router or a freezer runs on.
    const take = (domains, n) => usable
      .filter((s) => domains.includes(domainOf(s.entity_id)) && s.state !== 'unavailable').slice(0, n);
    list = [...take(['light'], 9), ...take(['scene'], 5), ...take(['climate'], 1)];
  }
  return list.map((s) => {
    const a = s.attributes || {};
    const kind = domainOf(s.entity_id);
    const item = { id: s.entity_id, kind, on: s.state === 'on', offline: s.state === 'unavailable',
      name: wanted.find((w) => w.id === s.entity_id)?.name || nameOf(s) };
    const picture = wanted.find((w) => w.id === s.entity_id)?.icon;
    if (picture) item.icon = picture;
    if (kind === 'light') {
      item.modes = a.supported_color_modes || [];
      item.dimmable = item.modes.some((m) => m !== 'onoff');
      item.colour = item.modes.some((m) => COLOURS.includes(m));
      if (item.modes.includes('color_temp')) item.kelvins = [a.min_color_temp_kelvin || 2700, a.max_color_temp_kelvin || 6500];
      if (item.on && a.color_mode === 'color_temp') item.kelvin = a.color_temp_kelvin;
      if (item.on && Array.isArray(a.hs_color)) item.hs = a.hs_color.slice(0, 2).map((v) => Math.round(Number(v) || 0));
      if (item.on && Array.isArray(a.rgb_color)) item.rgb = a.rgb_color.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))));
      item.level = item.on ? Math.round(((a.brightness ?? 255) / 255) * 100) : 0;
    }
    if (kind === 'cover') {
      Object.assign(item, { on: s.state !== 'closed', state: s.state });
      // Nobody minds how long a blind has been open.
      if (!['blind', 'curtain', 'shade', 'shutter', 'awning', 'window', 'damper'].includes(a.device_class)) item.since = Date.parse(s.last_changed) || null;
    }
    if (kind === 'media_player') {
      // A TV gets an on and off tile. Anything else gets a volume tile, where a tap mutes it.
      item.power = a.device_class === 'tv' || !Number.isFinite(a.volume_level);
      const awake = !['off', 'standby', 'unavailable', 'unknown'].includes(s.state);
      item.muted = awake && Boolean(a.is_volume_muted);
      item.awake = awake;
      item.on = awake && !item.muted;
      if (!item.power) Object.assign(item, { dimmable: awake, level: item.on ? Math.round(a.volume_level * 100) : 0 });
    }
    if (kind === 'climate') Object.assign(item, { now: a.current_temperature, target: a.temperature, mode: s.state });
    return item;
  });
}

/** The Home Assistant service for a tap or drag, or null if it is not allowed. */
export function serviceFor(item, action, value) {
  const target = { entity_id: item.id };
  if (action === 'level' && item.kind === 'light') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    return pct ? ['light', 'turn_on', { ...target, brightness_pct: pct }] : ['light', 'turn_off', target];
  }
  if (action === 'colour' && item.kind === 'light') {
    const [hue, sat] = Array.isArray(value) ? value.map(Number) : [];
    return item.colour && hue >= 0 && hue <= 360 && sat >= 0 && sat <= 100 ? ['light', 'turn_on', { ...target, hs_color: [hue, sat] }] : null;
  }
  if (action === 'white' && item.kind === 'light') {
    const k = Number(value);
    if (!item.kelvins || !Number.isFinite(k)) return null;
    return ['light', 'turn_on', { ...target, color_temp_kelvin: Math.round(Math.max(item.kelvins[0], Math.min(item.kelvins[1], k))) }];
  }
  if (item.kind === 'cover') {
    // Asked for by name, never as a toggle, so an old screen can't do the opposite of what it says.
    if (action === 'open' && item.state === 'closed') return ['cover', 'open_cover', target];
    if (action === 'close' && item.state === 'open') return ['cover', 'close_cover', target];
    return null;
  }
  if (item.kind === 'media_player') {
    if (action === 'level' && !item.power && item.awake) {
      return ['media_player', 'volume_set', { ...target, volume_level: Math.max(0, Math.min(100, Math.round(Number(value) || 0))) / 100 }];
    }
    if (action !== 'tap') return null;
    if (item.power || !item.awake) return ['media_player', item.awake ? 'turn_off' : 'turn_on', target];
    return ['media_player', 'volume_mute', { ...target, is_volume_muted: !item.muted }];
  }
  if (action === 'temperature' && item.kind === 'climate') {
    const t = Number(value);
    return t >= 5 && t <= 35 ? ['climate', 'set_temperature', { ...target, temperature: t }] : null;
  }
  if (action !== 'tap') return null;
  if (BUTTONS.includes(item.kind)) return [item.kind, 'turn_on', target];
  if (TOGGLES.includes(item.kind)) return [item.kind, 'toggle', target];
  return null;
}

export class Home {
  constructor({ url, token, entities, name }) {
    this.name = name || 'Home';
    this.url = (url || '').replace(/\/+$/, '');
    this.token = token;
    this.wanted = entities || [];
    this.items = [];
    this.raw = []; // everything Home Assistant sent; never leaves the server
    this.error = null;
  }

  get ready() { return Boolean(this.url && this.token); }

  async call(route, body, wait = 6000, as = 'json') {
    const r = await fetch(`${this.url}/api/${route}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(wait),
    });
    if (r.status === 401) {
      throw new Error('Home Assistant refused the access token. Create a new one and put it in config.json.');
    }
    if (!r.ok) throw new Error(`Home Assistant answered ${r.status}`);
    return r[as]();
  }

  async refresh() {
    if (!this.ready) return;
    try {
      this.raw = await this.call('states');
      this.items = shapeStates(this.raw, this.wanted);
      this.error = null;
    } catch (e) {
      this.error = e.message.startsWith('Home Assistant') ? e.message : `Can't reach Home Assistant at ${this.url}`;
    }
  }

  /** For Settings: what is on show now, and everything that could be. */
  choices() {
    const all = this.raw.filter((s) => KINDS.includes(domainOf(s.entity_id)))
      .map((s) => ({ id: s.entity_id, kind: domainOf(s.entity_id), name: nameOf(s), offline: s.state === 'unavailable' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const chosen = this.wanted.length ? this.wanted.map((w) => ({ id: w.id || w, name: w.name || '', icon: w.icon || '' }))
      : this.items.map((i) => ({ id: i.id, name: '', icon: '' }));
    return { name: this.name, ready: this.ready, error: this.error, all, chosen };
  }

  choose({ name, entities }) {
    if (name) this.name = name;
    if (entities) this.wanted = entities;
    this.items = shapeStates(this.raw, this.wanted);
  }

  get moods() {
    return this.items.some((i) => i.kind === 'light') && !this.items.some((i) => BUTTONS.includes(i.kind))
      ? Object.entries(MOODS).map(([id, m]) => ({ id, name: m.name })) : [];
  }

  async act(id, action, value) {
    if (action === 'mood') {
      const calls = this.items.filter((i) => i.kind === 'light').map((l) => moodService(l, id)).filter(Boolean);
      await Promise.all(calls.map((c) => this.call(`services/${c[0]}/${c[1]}`, c[2])));
      await this.refresh();
      return calls.length > 0;
    }
    if (id === 'lights' && ['colour', 'white', 'level'].includes(action)) {
      // Every light the colour picker covers, each doing as much of it as it can.
      const calls = this.items.filter((i) => i.kind === 'light' && !i.offline && (i.colour || i.kelvins))
        .map((l) => serviceFor(l, action, value)).filter(Boolean);
      await Promise.all(calls.map((c) => this.call(`services/${c[0]}/${c[1]}`, c[2])));
      await this.refresh();
      return calls.length > 0;
    }
    const item = this.items.find((i) => i.id === id);
    const call = item && serviceFor(item, action, value);
    if (!call) return false;
    await this.call(`services/${call[0]}/${call[1]}`, call[2]);
    await this.refresh();
    return true;
  }

  state() { return { name: this.name, ready: this.ready, error: this.error, items: this.items, moods: this.moods }; }
}
