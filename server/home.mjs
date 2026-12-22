// Home Assistant. The access token stays in this process and never reaches the screen.
const TOGGLES = ['light', 'switch', 'fan', 'input_boolean'];
const BUTTONS = ['scene', 'script'];
const domainOf = (id) => id.split('.')[0];

export function shapeStates(states, wanted = []) {
  const usable = states.filter((s) => [...TOGGLES, ...BUTTONS, 'climate'].includes(domainOf(s.entity_id)));
  let list;
  if (wanted.length) {
    list = wanted.map((id) => usable.find((s) => s.entity_id === id)).filter(Boolean);
  } else {
    // Nothing chosen yet: show the lights first, and skip anything that is offline.
    const take = (domains, n) => usable
      .filter((s) => domains.includes(domainOf(s.entity_id)) && s.state !== 'unavailable').slice(0, n);
    const lights = take(['light'], 9);
    list = [...lights, ...take(['switch', 'fan'], 9 - lights.length), ...take(['scene'], 4), ...take(['climate'], 1)];
  }
  return list.map((s) => {
    const a = s.attributes || {};
    const kind = domainOf(s.entity_id);
    const item = { id: s.entity_id, kind, on: s.state === 'on', offline: s.state === 'unavailable',
      name: a.friendly_name || s.entity_id.split('.')[1].replaceAll('_', ' ') };
    if (kind === 'light') {
      item.dimmable = (a.supported_color_modes || []).some((m) => m !== 'onoff');
      item.level = item.on ? Math.round(((a.brightness ?? 255) / 255) * 100) : 0;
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
  constructor({ url, token, entities }) {
    this.url = (url || '').replace(/\/+$/, '');
    this.token = token;
    this.wanted = entities || [];
    this.items = [];
    this.error = null;
  }

  get ready() { return Boolean(this.url && this.token); }

  async call(route, body) {
    const r = await fetch(`${this.url}/api/${route}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 401) {
      throw new Error('Home Assistant refused the access token. Create a new one and put it in config.json.');
    }
    if (!r.ok) throw new Error(`Home Assistant answered ${r.status}`);
    return r.json();
  }

  async refresh() {
    if (!this.ready) return;
    try {
      this.items = shapeStates(await this.call('states'), this.wanted);
      this.error = null;
    } catch (e) {
      this.error = e.message.startsWith('Home Assistant') ? e.message : `Can't reach Home Assistant at ${this.url}`;
    }
  }

  async act(id, action, value) {
    const item = this.items.find((i) => i.id === id);
    const call = item && serviceFor(item, action, value);
    if (!call) return false;
    await this.call(`services/${call[0]}/${call[1]}`, call[2]);
    await this.refresh();
    return true;
  }

  state() { return { ready: this.ready, error: this.error, items: this.items }; }
}
