// Choosing what to sing: playlists, favourites and search through Music Assistant, or just the words of a
// song for singing without a player.
import { get, h, icon, mmss, notice, post } from './core.js';
import { keyboard } from './keyboard.js';

const LISTS = { playlists: 'Playlists', favourites: 'Favourites', recent: 'Recent' };
const FRESH = 5 * 60e3; // how long a list is kept before asking again

/** close is called when a song has been chosen, or Close is tapped. */
export function createSongs({ close }) {
  const bar = h('div', { class: 'bar' });
  const body = h('div', { class: 'body' });
  const el = h('div', { class: 'picker one songs' }, bar, body);
  let music = null;
  let at = 'playlists';
  let from = null; // the playlist that is open
  let closable = true;
  let asked = 0;
  let laid = '';
  const kept = new Map();

  async function fetchList(query) {
    const key = JSON.stringify(query);
    const old = kept.get(key);
    if (old && Date.now() - old.at < FRESH) return old.items;
    const items = await get(`/api/music?${new URLSearchParams(query)}`);
    if (items.length) kept.set(key, { at: Date.now(), items });
    return items;
  }

  // ---------- playing ----------
  async function play(request, name) {
    notice(`Starting ${name}`);
    kept.delete('{"list":"recent"}');
    if (await post('/api/music', request)) { notice(''); close(); }
  }
  async function wordsOnly(song) { if (await post('/api/sing', song)) close(); }

  // ---------- pieces ----------
  const art = (i) => (i.image ? h('img', { src: i.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.currentTarget.replaceWith(blank()) }) : blank());
  const blank = () => h('span', { class: 'art' }, icon('sing'));
  const message = (title, text) => h('div', { class: 'empty' }, h('h1', {}, title), text && h('p', {}, text));
  const card = (p) => h('button', { class: 'card', onclick: () => { from = p; draw(); } }, art(p), h('b', { class: 'clip' }, p.title));
  const row = (i, onclick, note = i.artist) => h('button', { class: 'song', onclick }, art(i), h('span', { class: 'words' }, h('b', { class: 'clip' }, i.title), h('span', { class: 'clip' }, note)));
  /** Starts at one song and carries on down the list. */
  const rows = (items) => items.map((i, n) => row(i, () => play({ uris: items.slice(n, n + 100).map((x) => x.uri) }, i.title)));

  /** A different hundred each time, because that is the most one request can hold. */
  const mixed = (items) => items.map((i) => [Math.random(), i.uri]).sort((a, b) => a[0] - b[0]).slice(0, 100).map(([, uri]) => uri);

  // ---------- pages ----------
  async function load(query, show) {
    asked += 1;
    const mine = asked;
    const wait = setTimeout(() => { if (mine === asked) body.replaceChildren(message('Loading')); }, 250);
    try {
      const items = await fetchList(query);
      if (mine === asked) show(items);
    } catch {
      if (mine === asked) body.replaceChildren(message("Can't load your music", 'Check that Home Assistant and Music Assistant are running, then try again.'));
    } finally { clearTimeout(wait); }
  }

  const listPage = () => load({ list: at }, (items) => {
    if (!items.length) {
      body.replaceChildren(at === 'favourites' ? message('No favourites yet', 'Songs you mark as a favourite in Music Assistant show up here.')
        : message('Nothing here yet', at === 'recent' ? 'Songs you play show up here.' : 'Playlists from your music services show up here once Music Assistant has them.'));
    } else if (at === 'playlists') body.replaceChildren(h('div', { class: 'cards scroll' }, items.map(card)));
    else {
      body.replaceChildren(h('div', { class: 'album' }, h('div', { class: 'lead' }, h('h1', {}, LISTS[at]), h('p', {}, `${items.length} songs`),
        h('button', { class: 'pill main', onclick: () => play({ uris: items.slice(0, 100).map((i) => i.uri) }, LISTS[at].toLowerCase()) }, 'Play'),
        h('button', { class: 'pill', onclick: () => play({ uris: mixed(items), shuffle: true }, LISTS[at].toLowerCase()) }, 'Shuffle')),
      h('div', { class: 'rows scroll' }, rows(items))));
    }
  });

  const albumPage = () => load({ uri: from.uri }, (items) => {
    const start = (more) => play({ uri: from.uri, ...more }, from.title);
    body.replaceChildren(h('div', { class: 'album' }, h('div', { class: 'lead' }, art(from), h('h1', {}, from.title), h('p', {}, items.length === 1 ? '1 song' : `${items.length} songs`),
      h('button', { class: 'pill main', disabled: !items.length, onclick: () => start() }, 'Play'), h('button', { class: 'pill', disabled: !items.length, onclick: () => start({ shuffle: true }) }, 'Shuffle')),
    h('div', { class: 'rows scroll' }, items.map((i) => row(i, () => play({ uri: from.uri, from: i.uri }, i.title))))));
  });

  /** Search the music services, or the lyrics library when singing without a player. */
  function searchPage() {
    const words = at === 'words';
    asked += 1;
    const input = h('input', { type: 'search', placeholder: 'Song or artist', 'aria-label': 'Song or artist', autocomplete: 'off', inputmode: 'none' });
    const hint = h('p', { class: 'soft', 'aria-live': 'polite' });
    const found = h('div', { class: 'rows scroll' });
    const rest = words ? 'Finds the words only, for singing along to something Sidestage cannot hear.' : 'Finds songs and playlists on your music services.';
    let timer;
    const search = () => {
      clearTimeout(timer);
      const mine = ++asked;
      const q = input.value.trim();
      if (q.length < 3) { hint.textContent = rest; found.replaceChildren(); return; }
      timer = setTimeout(async () => {
        hint.textContent = 'Searching';
        try {
          const items = await (words ? get(`/api/search?q=${encodeURIComponent(q)}`) : fetchList({ q }));
          if (mine !== asked) return;
          hint.textContent = items.length ? 'Tap one to start it.' : words ? 'No songs with timed lyrics match. Try the artist as well.' : 'Nothing matches. Check the spelling, or try the artist.';
          found.replaceChildren(...items.map((i) => (words ? row(i, () => wordsOnly(i), `${i.artist}${i.duration ? `, ${mmss(i.duration)}` : ''}`)
            : i.type === 'playlist' ? row(i, () => { from = i; draw(); }, 'Playlist') : row(i, () => play({ uri: i.uri }, i.title)))));
        } catch { if (mine === asked) hint.textContent = "Can't search just now. Check the internet connection."; }
      }, 450);
    };
    input.addEventListener('input', search);
    body.replaceChildren(h('div', { class: 'find' }, h('div', {}, input, keyboard(input, search)), h('div', { class: 'side' }, hint, found)));
    search();
    input.focus({ preventScroll: true });
  }

  function playersPage() {
    asked += 1;
    body.replaceChildren(h('div', { class: 'choose' }, h('h1', {}, 'Where should songs play?'), h('div', {}, music.players.map((p) =>
      h('button', { class: 'pill', 'aria-pressed': String(p.id === music.player?.id), onclick: async () => { if (await post('/api/settings', { name: 'musicPlayer', value: p.id })) { at = 'playlists'; draw(); } } }, p.name)))));
  }

  function draw() {
    const ready = Boolean(music?.ready);
    if (!ready) { at = 'words'; from = null; }
    const tab = (id, name) => h('button', { class: 'pill', 'aria-pressed': String(at === id && !from), onclick: () => { at = id; from = null; draw(); } }, name);
    bar.replaceChildren(h('div', { class: 'choice' }, from && h('button', { class: 'pill', onclick: () => { from = null; draw(); } }, 'Back'),
      ready && [Object.entries(LISTS).map(([id, name]) => tab(id, name)), tab('search', 'Search')], tab('words', 'Words only')),
    h('div', { class: 'choice' }, ready && h('button', { class: 'pill where clip', 'aria-pressed': String(at === 'players'), onclick: () => { at = 'players'; from = null; draw(); } }, `Play on ${music.player.name}`),
      closable && h('button', { class: 'pill', onclick: close }, 'Close')));
    if (from) albumPage();
    else if (at === 'players') playersPage();
    else if (at === 'search' || at === 'words') searchPage();
    else listPage();
  }

  return { el,
    update(m) {
      music = m;
      const id = JSON.stringify([m?.ready, m?.player, m?.players]);
      if (id === laid) return;
      const had = laid;
      laid = id;
      if (m?.ready && at === 'words' && (!had || !JSON.parse(had)[0])) at = 'playlists';
      if (el.isConnected) draw();
    },
    open(canClose) {
      closable = canClose;
      draw();
      return el;
    } };
}
