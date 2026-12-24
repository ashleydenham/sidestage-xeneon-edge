// The Apple TV remote. Home Assistant is used when it has the Apple TV, because it can also open
// apps and wake the TV. Otherwise the buttons go through the Apple TV bridge.
const NAV = { up: 'up', down: 'down', left: 'left', right: 'right', select: 'select', back: 'menu', home: 'home' };
const BRIDGE = { ...NAV, play: 'toggle', volup: 'volup', voldown: 'voldown' };
const LIKELY = ['Netflix', 'YouTube', 'Disney+', 'Music', 'TV', 'Spotify', 'Prime Video', 'Sing', 'Stan', 'Plex',
  'Infuse', 'Swiftfin', 'Max', 'HBO Max', 'Hulu', 'Twitch'];
const CAN = { seek: 2, volume: 1024, source: 2048 };
const alive = (s) => s && s.state !== 'unavailable';

/** Finds the Apple TV in Home Assistant: a remote and a media player with the same name and a list of apps. */
export function findTv(states, wanted) {
  const byId = new Map(states.map((s) => [s.entity_id, s]));
  const names = wanted ? [wanted.split('.').pop()]
    : states.filter((s) => s.entity_id.startsWith('remote.')).map((s) => s.entity_id.slice(7));
  for (const name of names) {
    const remote = byId.get(`remote.${name}`);
    const player = byId.get(`media_player.${name}`);
    const known = wanted || /apple.?tv/i.test(`${name} ${player?.attributes?.friendly_name}`);
    if (known && alive(remote) && alive(player)) return { remote, player };
  }
  return null;
}

export function pickApps(list = [], wanted = []) {
  return (wanted.length ? wanted : LIKELY).filter((a) => list.includes(a)).slice(0, 12);
}

/** The Home Assistant service for a button, or null if it is not allowed. */
export function tvService({ remote, player }, cmd, value) {
  const a = player.attributes || {};
  const media = { entity_id: player.entity_id };
  const tv = { entity_id: remote.entity_id };
  if (Object.hasOwn(NAV, cmd)) {
    const times = Math.max(1, Math.min(5, Math.round(Number(value)) || 1));
    return ['remote', 'send_command', { ...tv, command: [NAV[cmd]], num_repeats: times, delay_secs: 0.1 }];
  }
  switch (cmd) {
    case 'play': return ['media_player', 'media_play_pause', media];
    case 'volup': return ['media_player', 'volume_up', media];
    case 'voldown': return ['media_player', 'volume_down', media];
    case 'wake': return ['remote', 'turn_on', tv];
    case 'sleep': return ['remote', 'turn_off', tv];
    case 'app': return (a.source_list || []).includes(value) ? ['media_player', 'select_source', { ...media, source: value }] : null;
    case 'seek': {
      const t = Number(value);
      return t >= 0 && t <= (a.media_duration || 0) ? ['media_player', 'media_seek', { ...media, seek_position: t }] : null;
    }
    default: return null;
  }
}

export class Tv {
  constructor({ url, entity, apps }, home) {
    Object.assign(this, { url, entity, apps: apps || [], home });
  }

  get found() { return this.home.ready && !this.home.error ? findTv(this.home.raw, this.entity) : null; }

  /** Whether Home Assistant can move to a point in this song, which the bridge may not be able to do. */
  canSeek(title) {
    const a = this.found?.player.attributes;
    return Boolean(a && a.media_title === title && a.supported_features & CAN.seek);
  }

  async press(cmd, value) {
    const f = this.found;
    if (f) {
      const call = tvService(f, cmd, value);
      if (!call) return false;
      await this.home.call(`services/${call[0]}/${call[1]}`, call[2]);
      return true;
    }
    if (!Object.hasOwn(BRIDGE, cmd)) return false;
    const times = Object.hasOwn(NAV, cmd) ? Math.max(1, Math.min(5, Math.round(Number(value)) || 1)) : 1;
    for (let i = 0; i < times; i += 1) {
      const r = await fetch(`${this.url}/cmd?c=${BRIDGE[cmd]}`, { signal: AbortSignal.timeout(8000) });
      if (!(await r.json()).ok) return false;
    }
    return true;
  }

  /** For Settings: the app buttons on show, and every app on the TV. */
  choices() {
    const all = this.found?.player.attributes?.source_list || [];
    return { all: [...all].sort((a, b) => a.localeCompare(b)), chosen: this.apps.length ? this.apps : pickApps(all) };
  }

  /** bridge is the last answer from the Apple TV bridge, or null. */
  state(bridge) {
    const f = this.found;
    if (f) {
      const a = f.player.attributes || {};
      const on = f.remote.state === 'on' && f.player.state !== 'off' && f.player.state !== 'standby';
      return { ready: true, name: a.friendly_name || 'Apple TV', on, power: true, volume: Boolean(a.supported_features & CAN.volume),
        playing: f.player.state === 'playing', title: a.media_title || '', by: a.media_artist || a.app_name || '',
        app: a.app_name || '', apps: a.supported_features & CAN.source ? pickApps(a.source_list, this.apps) : [] };
    }
    if (!bridge?.connected) return { ready: false };
    return { ready: true, name: 'Apple TV', on: true, power: false, volume: bridge.features?.volstep ?? true,
      playing: Boolean(bridge.playing), title: bridge.title || '', by: bridge.artist || bridge.app || '', app: bridge.app || '', apps: [] };
  }
}
