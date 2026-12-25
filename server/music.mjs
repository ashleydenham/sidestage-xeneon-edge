// Playlists and playback through Music Assistant, which joins music services such as Apple Music and
// Spotify to the speakers and TVs in Home Assistant. Without it, this part of Sidestage stays out of sight.
const LISTS = {
  playlists: { media_type: 'playlist', order_by: 'last_played_desc', limit: 500 },
  favourites: { media_type: 'track', favorite: true, order_by: 'timestamp_added_desc', limit: 500 },
  recent: { media_type: 'track', order_by: 'last_played_desc', limit: 60 },
};
const REPEATS = ['off', 'all', 'one'];
const CAN = { seek: 2, volume: 4 };
const URI = /^[a-z0-9_.-]+:\/\/(track|playlist)\/[^\s]{1,250}$/i;
const alive = (s) => !['unavailable', 'unknown'].includes(s.state);

/** The players Music Assistant looks after. Two can share a name, so the later ones are numbered. */
export function musicPlayers(states) {
  const seen = new Map();
  return states.filter((s) => s.entity_id.startsWith('media_player.') && s.attributes?.mass_player_type && alive(s))
    .map((s) => {
      const name = s.attributes.friendly_name || s.entity_id.slice(13).replaceAll('_', ' ');
      const n = (seen.get(name) || 0) + 1;
      seen.set(name, n);
      return { id: s.entity_id, name: n > 1 ? `${name} ${n}` : name };
    });
}

/** Pictures come from the music service. Ask for a small one, and only over a safe address. */
export const picture = (url) => (/^https:\/\//.test(url || '') ? url.replace(/\/1000x1000([a-z]*\.)/, '/300x300$1') : null);

export function shapeItem(i) {
  return { uri: i.uri, type: i.media_type, title: i.version ? `${i.name} (${i.version})` : i.name,
    artist: (i.artists || []).map((a) => a.name).join(', '), image: picture(i.image || i.album?.image) };
}

/** Inside a playlist, Home Assistant only gives "Artist - Title" as one piece of text. */
export function shapeChild(c) {
  const at = c.title.indexOf(' - ');
  return { uri: c.media_content_id, type: 'track', title: at > 0 ? c.title.slice(at + 3) : c.title,
    artist: at > 0 ? c.title.slice(0, at) : '', image: picture(c.thumbnail) };
}

/** The same song often comes back from two music services. Keep the first. */
export function withoutRepeats(items) {
  const seen = new Set();
  return items.filter((i) => {
    const key = `${i.type}|${i.title}|${i.artist}`.toLowerCase();
    return !seen.has(key) && seen.add(key);
  });
}

/** What Home Assistant says a player is playing, in the shape Sing uses, or null. */
export function playingOn(s, now = Date.now()) {
  const a = s?.attributes || {};
  if (!['playing', 'paused'].includes(s?.state) || !a.media_title) return null;
  const said = Date.parse(a.media_position_updated_at);
  return { source: 'music', title: a.media_title, artist: a.media_artist || '', album: a.media_album_name || '',
    duration: a.media_duration || 0, position: a.media_position || 0, at: Math.min(Number.isNaN(said) ? now : said, now),
    playing: s.state === 'playing', canSeek: Boolean(a.supported_features & CAN.seek),
    volume: Number.isFinite(a.volume_level) && Boolean(a.supported_features & CAN.volume),
    shuffle: Boolean(a.shuffle), repeat: REPEATS.includes(a.repeat) ? a.repeat : 'off' };
}

/** The media_player service for a button, or null if it is not allowed. */
export function musicService(s, cmd, value) {
  const a = s.attributes || {};
  const on = { entity_id: s.entity_id };
  switch (cmd) {
    case 'toggle': return ['media_play_pause', on];
    case 'next': return ['media_next_track', on];
    case 'prev': return ['media_previous_track', on];
    case 'seek': {
      const t = Number(value);
      return t >= 0 && t <= (a.media_duration || 0) ? ['media_seek', { ...on, seek_position: t }] : null;
    }
    case 'shuffle': return ['shuffle_set', { ...on, shuffle: !a.shuffle }];
    case 'repeat': return ['repeat_set', { ...on, repeat: REPEATS[(REPEATS.indexOf(a.repeat) + 1) % REPEATS.length] }];
    case 'louder':
    case 'quieter': {
      if (!Number.isFinite(a.volume_level)) return null;
      const v = a.volume_level + (cmd === 'louder' ? 0.05 : -0.05);
      return ['volume_set', { ...on, volume_level: Math.round(Math.max(0, Math.min(1, v)) * 100) / 100 }];
    }
    default: return null;
  }
}

/** Checks a request to play something, and turns it into what Music Assistant expects. */
export function playRequest({ uri, uris, from, shuffle } = {}) {
  const list = uris ?? [uri];
  if (!Array.isArray(list) || !list.length || list.length > 100 || !list.every((u) => typeof u === 'string' && URI.test(u))) return null;
  const type = URI.exec(list[0])[1].toLowerCase();
  if (list.some((u) => URI.exec(u)[1].toLowerCase() !== type) || (type === 'playlist' && list.length > 1)) return null;
  if (from !== undefined && !(type === 'playlist' && typeof from === 'string' && URI.test(from))) return null;
  return { shuffle: Boolean(shuffle), data: { media_id: list.length > 1 ? list : list[0], media_type: type, enqueue: 'replace', ...(from && { start_item: from }) } };
}

export class Music {
  constructor({ player } = {}, home) {
    Object.assign(this, { wanted: player || '', home, live: null, entry: null });
  }

  get players() { return this.home.ready ? musicPlayers(this.home.raw) : []; }

  /** The chosen player, or else one that is playing, or else the first. */
  get player() {
    const { players } = this;
    const state = (p) => this.home.raw.find((s) => s.entity_id === p.id)?.state;
    return players.find((p) => p.id === this.wanted) || players.find((p) => state(p) === 'playing') || players[0] || null;
  }

  /** The newest news about the player: the quick check below, or the last full look. */
  get current() {
    const { player } = this;
    if (!player) return null;
    return this.live?.entity_id === player.id ? this.live : this.home.raw.find((s) => s.entity_id === player.id);
  }

  /** Looks at the one player more often than at the rest of the house, so the words keep up. */
  async poll() {
    const { player } = this;
    this.live = player ? await this.home.call(`states/${player.id}`).catch(() => null) : null;
  }

  now() { return playingOn(this.current); }

  async transport(cmd, value) {
    const call = this.current && musicService(this.current, cmd, value);
    if (!call) return false;
    await this.home.call(`services/media_player/${call[0]}`, call[1]);
    await this.poll();
    return true;
  }

  /** Asks Home Assistant for an answer rather than an action. */
  async ask(service, body) {
    const r = await this.home.call(`services/${service}?return_response`, body, 20000);
    return r.service_response || {};
  }

  async entryId() {
    if (!this.entry && this.player) {
      const id = await this.home.call('template', { template: `{{ config_entry_id("${this.player.id}") }}` }, 6000, 'text');
      this.entry = /^\w{10,40}$/.test(id) ? id : null;
    }
    if (!this.entry) throw new Error('Music Assistant is not ready in Home Assistant');
    return this.entry;
  }

  async list(name) {
    const { items = [] } = await this.ask('music_assistant/get_library', { config_entry_id: await this.entryId(), ...LISTS[name] });
    return withoutRepeats(items.map(shapeItem));
  }

  async inside(uri) {
    const { player } = this;
    if (!player || URI.exec(uri)?.[1] !== 'playlist') return [];
    const r = await this.ask('media_player/browse_media', { entity_id: player.id, media_content_id: uri, media_content_type: 'playlist' });
    return (r[player.id]?.children || []).filter((c) => c.can_play && URI.test(c.media_content_id)).map(shapeChild);
  }

  async search(name) {
    const r = await this.ask('music_assistant/search', { config_entry_id: await this.entryId(), name, media_type: ['track', 'playlist'], limit: 15 });
    return withoutRepeats([...(r.tracks || []), ...(r.playlists || [])].map(shapeItem));
  }

  browse({ list, uri, q }) {
    if (!this.player) return [];
    if (uri) return this.inside(uri);
    if (q) return this.search(q);
    return Object.hasOwn(LISTS, list) ? this.list(list) : [];
  }

  async play(b) {
    const { player } = this;
    const want = playRequest(b);
    if (!player || !want) return false;
    const on = { entity_id: player.id };
    // Shuffle first, so the first song is already a surprise.
    if (Boolean(this.current?.attributes?.shuffle) !== want.shuffle) await this.home.call('services/media_player/shuffle_set', { ...on, shuffle: want.shuffle });
    await this.home.call('services/music_assistant/play_media', { ...on, ...want.data }, 30000);
    await this.poll();
    return true;
  }

  state() { return { ready: Boolean(this.player), player: this.player, players: this.players }; }
}
