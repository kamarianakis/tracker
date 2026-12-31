// Pure data logic: no DOM, no network. Covered by tests/model.test.mjs.

/** The three catalogs Simkl keeps. Anime films live under anime, not movies. */
export const KINDS = {
  anime: { name: 'Anime', many: 'anime' },
  tv: { name: 'TV series', many: 'TV series' },
  movie: { name: 'Movies', many: 'movies' },
};
export const itemKey = (kind, id) => `${kind}:${id}`;

export const STATUSES = {
  watching: 'Watching', plantowatch: 'Plan to watch', hold: 'On hold', completed: 'Completed', dropped: 'Dropped',
};
export const FORMATS = {
  tv: 'Series', movie: 'Movie', ova: 'OVA', ona: 'Web series', special: 'Special', 'music video': 'Music video',
};
export const isMovie = (item) => item.type === 'movie';
export const formatName = (item) => (item.kind === 'tv' ? 'TV series' : FORMATS[item.type] || 'Series');

/** Episode keys: "5" for anime (numbered straight through), "2x5" for TV season 2, "s5" for special 5. */
export const epKey = (ep) => {
  if (ep.type === 'special' || ep.season === 0) return `s${ep.episode}`;
  return ep.season ? `${ep.season}x${ep.episode}` : String(ep.episode);
};
export function parseKey(key) {
  if (key[0] === 's') return { season: 0, number: Number(key.slice(1)) };
  const [a, b] = key.split('x').map(Number);
  return b === undefined ? { season: 1, number: a } : { season: a, number: b };
}

const regular = (item) => Object.keys(item.watched).filter((k) => k[0] !== 's');
export const airedCount = (item) => Math.max(0, item.total - item.notAired);
export const watchedCount = (item) => (item.countOnly ? item.watchedCount : regular(item).length || item.watchedCount);

/** Turns one /sync/all-items row into the shape the app stores. */
export function normalize(row, kind = 'anime') {
  const show = row.show || row.anime || row.movie;
  const status = row.status === 'notinteresting' ? 'dropped' : row.status;
  const film = kind === 'movie';
  const watched = {};
  if (film && status === 'completed') watched[1] = row.last_watched_at || true;
  for (const season of row.seasons || []) {
    for (const ep of season.episodes || []) {
      const key = epKey({ season: kind === 'tv' || season.number === 0 ? season.number : undefined, episode: ep.number });
      watched[key] = ep.watched_at || row.last_watched_at || true;
    }
  }
  const mark = /^(?:S(\d+))?E(\d+)$/.exec(row.next_to_watch || '');
  const next = row.next_to_watch_info;
  const item = {
    kind, key: itemKey(kind, show.ids.simkl), id: show.ids.simkl, slug: show.ids.slug || '', ids: show.ids,
    title: show.title, year: show.year, poster: show.poster || null,
    type: film ? 'movie' : kind === 'tv' ? 'tv' : row.anime_type || 'tv', status,
    rating: row.user_rating ?? null,
    addedAt: row.added_to_watchlist_at || null, lastWatchedAt: row.last_watched_at || null,
    watchedCount: film ? Number(status === 'completed') : row.watched_episodes_count || 0,
    total: film ? 1 : row.total_episodes_count || 0, notAired: film ? 0 : row.not_aired_episodes_count || 0,
    nextKey: mark && !film ? epKey({ season: kind === 'tv' ? Number(mark[1] || 1) : undefined, episode: Number(mark[2]) }) : null,
    next: next ? { season: next.season, episode: next.episode, title: next.title, date: next.date } : null,
    seasons: row.mapped_tvdb_seasons || [], watched,
  };
  // A show marked complete in one tap can come back without (all) its episode rows.
  if (item.status === 'completed' && regular(item).length < item.watchedCount) {
    if (kind === 'tv') item.countOnly = true; // season lengths unknown until the episode list is loaded
    else fillWatched(item, item.watchedCount, item.lastWatchedAt);
  }
  return item;
}

/** Once the episode list is known, a show that only had a count gets its episodes ticked. */
export function fillFromList(item, list) {
  if (!item.countOnly || !list.length) return item;
  const it = { ...item, watched: { ...item.watched }, countOnly: false };
  for (const ep of list) if (ep.aired && epKey(ep)[0] !== 's') it.watched[epKey(ep)] ??= item.lastWatchedAt || true;
  return it;
}

function fillWatched(item, upTo, when) {
  for (let n = 1; n <= upTo; n++) item.watched[n] ??= when || true;
}

/** An empty library entry for a title found through details or recommendations. */
export const fromCatalog = (d, status, kind = 'anime') => ({
  kind, key: itemKey(kind, d.ids.simkl || d.ids.simkl_id), id: d.ids.simkl || d.ids.simkl_id, slug: d.ids.slug || '', ids: d.ids,
  title: d.en_title || d.title, year: d.year, poster: d.poster || null,
  type: kind === 'movie' ? 'movie' : kind === 'tv' ? 'tv' : d.anime_type || 'tv', status,
  rating: null, addedAt: new Date().toISOString(), lastWatchedAt: null, watchedCount: 0,
  total: kind === 'movie' ? 1 : d.total_episodes || 0, notAired: 0, nextKey: null, next: null,
  seasons: d.mapped_tvdb_seasons || [], watched: {},
});

/** Next regular episode that has aired: {key, season?, episode, title?}, or null when caught up. */
export function nextEpisode(item) {
  if (isMovie(item)) return null;
  let key = item.nextKey;
  if (item.kind === 'tv') {
    if (!key || key in item.watched) return null;
  } else {
    const n = Math.max(0, ...regular(item).map(Number)) + 1;
    if (n > airedCount(item) && key !== String(n)) return null;
    key = String(n);
  }
  const { season, number } = parseKey(key);
  const at = { key, episode: number, ...(item.kind === 'tv' && { season }) };
  const known = item.next?.episode === number && (item.kind !== 'tv' || item.next.season === season);
  return known ? { ...item.next, ...at } : at;
}

/** The first unwatched aired episode after the last one watched. TV needs this because seasons restart at 1. */
export function nextInList(list, watched) {
  const eps = list.filter((e) => e.aired && epKey(e)[0] !== 's');
  const last = eps.findLastIndex((e) => epKey(e) in watched);
  const ep = eps.slice(last + 1).find((e) => !(epKey(e) in watched));
  return ep ? { key: epKey(ep), season: ep.season, episode: ep.episode, title: ep.title, date: ep.date } : null;
}

export function airing(item) {
  if (item.total > 0 && item.notAired >= item.total) return 'upcoming';
  return item.notAired > 0 ? 'ongoing' : 'finished';
}
export const AIRING = { upcoming: 'Not aired yet', ongoing: 'Ongoing', finished: 'Finished airing' };

/** Applies a user's change to an item. Used for instant feedback, then confirmed by the next sync. */
export function applyOp(item, op) {
  const it = { ...item, watched: { ...item.watched } };
  const now = op.at || new Date().toISOString();
  if (it.kind === 'tv') {
    if ('next' in op) { it.next = op.next; it.nextKey = op.next?.key || null; } else if (op.eps?.includes(it.nextKey)) it.nextKey = null;
  }
  if (op.kind === 'watch') {
    for (const k of op.eps) it.watched[k] ??= now;
    it.lastWatchedAt = now;
    const done = it.total > 0 && it.notAired === 0 && regular(it).length >= it.total;
    if (done) it.status = 'completed';
    else if (it.status !== 'completed') it.status = 'watching';
  } else if (op.kind === 'unwatch') {
    for (const k of op.eps) delete it.watched[k];
    if (it.status === 'completed' && op.eps.some((k) => k[0] !== 's')) it.status = 'watching';
  } else if (op.kind === 'complete') {
    for (const k of op.eps) it.watched[k] ??= op.when || now;
    it.lastWatchedAt = op.when || now;
    // Simkl keeps a show that is still airing under "watching".
    it.status = isMovie(it) || it.notAired === 0 ? 'completed' : 'watching';
  } else if (op.kind === 'date') {
    for (const k of op.eps) it.watched[k] = op.when;
    it.lastWatchedAt = op.when;
  } else if (op.kind === 'rate') {
    it.rating = op.rating;
  } else if (op.kind === 'status') {
    it.status = op.to;
    if (op.to === 'completed') {
      if (it.kind === 'tv') Object.assign(it, { countOnly: true, watchedCount: airedCount(it), nextKey: null });
      else fillWatched(it, airedCount(it), now);
      it.lastWatchedAt = now;
      if (!isMovie(it) && it.notAired > 0) it.status = 'watching';
    } else if (it.kind === 'movie') Object.assign(it, { watched: {}, lastWatchedAt: null });
  }
  if (!it.countOnly) it.watchedCount = regular(it).length;
  return it;
}

/** Episodes still to mark when finishing a whole title. Works without the episode list too. */
export function unwatchedKeys(item, list, { specials = false } = {}) {
  if (item.kind === 'tv' && !list?.length) return []; // seasons unknown
  const keys = list?.length
    ? list.filter((e) => e.aired).map(epKey).filter((k) => specials || k[0] !== 's')
    : Array.from({ length: isMovie(item) ? Math.max(1, item.total) : airedCount(item) }, (_, i) => String(i + 1));
  return keys.filter((k) => !(k in item.watched));
}

/* ---------- Franchises: Simkl stores every season as its own title. Seasons that
   share a TVDB or TMDB show are put back together. Movies stay separate because
   their IDs come from a different number range and could collide. ---------- */

export function groupItems(items, { ignoreSpecials = false } = {}) {
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  const add = (k) => { if (!parent.has(k)) parent.set(k, k); return k; };
  const keyOf = (it) => add(`simkl:${it.key}`);
  for (const it of items) {
    const self = keyOf(it);
    if (isMovie(it) || it.kind !== 'anime') continue;
    for (const src of ['tvdb', 'tmdb']) {
      if (it.ids[src]) parent.set(find(self), find(add(`${src}:${it.ids[src]}`)));
    }
  }
  const groups = new Map();
  for (const it of items) {
    const root = find(keyOf(it));
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(it);
  }
  return [...groups.values()].map((g) => makeGroup(g, ignoreSpecials));
}

const TYPE_ORDER = { tv: 0, ona: 0, special: 1, ova: 2, movie: 3 };
const mainSeason = (it) => it.seasons.find((n) => n > 0) ?? 999;

const isExtra = (it) => it.kind === 'anime' && (it.type === 'special' || it.type === 'ova');

function makeGroup(list, ignoreSpecials) {
  const items = [...list].sort((a, b) =>
    (TYPE_ORDER[a.type] ?? 2) - (TYPE_ORDER[b.type] ?? 2)
    || mainSeason(a) - mainSeason(b) || (a.year || 9999) - (b.year || 9999) || a.id - b.id);
  const lead = items[0];
  // Status and progress can leave out specials and OVAs, unless that's all there is.
  const main = items.filter((i) => !isExtra(i));
  const counted = ignoreSpecials && main.length ? main : items;
  const has = (s) => counted.some((i) => i.status === s);
  const status = ['watching', 'hold'].find(has)
    // Finished one season with the next still waiting: that is a plan, not "completed".
    || (has('plantowatch') ? 'plantowatch' : has('completed') && !(has('dropped') && counted.at(-1).status === 'dropped') ? 'completed' : 'dropped');
  const air = counted.map(airing);
  return {
    id: lead.key, kind: lead.kind, items, counted, lead, status,
    title: lead.kind === 'anime' && items.length > 1 ? baseTitle(lead.title) : lead.title,
    poster: lead.poster || items.find((i) => i.poster)?.poster || null,
    movie: items.every(isMovie),
    airing: air.includes('ongoing') ? 'ongoing' : air.every((a) => a === 'upcoming') ? 'upcoming' : 'finished',
    watched: counted.reduce((n, i) => n + watchedCount(i), 0),
    total: counted.reduce((n, i) => n + Math.max(i.total, watchedCount(i)), 0),
    rating: Math.max(0, ...items.map((i) => i.rating || 0)) || null,
    lastWatchedAt: items.map((i) => i.lastWatchedAt || '').sort().at(-1),
    addedAt: items.map((i) => i.addedAt || '').sort().at(-1),
  };
}

/** "Black Clover Second Season" → "Black Clover". */
export function baseTitle(title) {
  const out = title
    .replace(/[\s:,-]*\(?(?:the\s+)?(?:final|first|second|third|fourth|fifth|\d+(?:st|nd|rd|th))\s+season\b.*$/i, '')
    .replace(/[\s:,-]*\(?season\s+\d+.*$/i, '').trim();
  return out || title;
}

/** Labels such as "Season 3", "Season 3, part 2" or "OVA" for each entry of a franchise. */
export function seasonLabels(items) {
  const main = items.filter((i) => ['tv', 'ona'].includes(i.type));
  const numbered = (i) => { const s = i.seasons.filter((n) => n > 0); return s.length ? s : null; };
  const labels = new Map();
  for (const it of items) {
    const s = numbered(it);
    if (!main.includes(it)) labels.set(it.id, formatName(it));
    else if (!s) labels.set(it.id, main.length === 1 ? 'Season 1' : it.title);
    else if (s.length > 1) labels.set(it.id, `Seasons ${Math.min(...s)}–${Math.max(...s)}`);
    else {
      const same = main.filter((o) => numbered(o)?.length === 1 && numbered(o)[0] === s[0]);
      labels.set(it.id, same.length > 1 ? `Season ${s[0]}, part ${same.indexOf(it) + 1}` : `Season ${s[0]}`);
    }
  }
  return labels;
}

/** Splits a long absolute-numbered show (One Piece) into its broadcast seasons. */
export function splitSeasons(list) {
  const buckets = new Map();
  let last = 1;
  for (const ep of list) {
    const special = epKey(ep)[0] === 's';
    const season = ep.season || ep.tvdb?.season;
    if (!special && season > 0) last = season;
    const key = special ? 0 : last;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(ep);
  }
  return [...buckets].map(([number, eps]) => ({ number, eps }))
    .sort((a, b) => (a.number || 1e9) - (b.number || 1e9));
}

/* ---------- Recommendations ---------- */

export function pickSeeds(items, limit = 15) {
  return items
    .filter((i) => i.status !== 'dropped' && (i.rating >= 7 || (!i.rating && (i.status === 'completed' || i.status === 'watching') && watchedCount(i) > 0)))
    .sort((a, b) => (b.rating || 6.5) - (a.rating || 6.5) || (b.lastWatchedAt || '').localeCompare(a.lastWatchedAt || ''))
    .slice(0, limit);
}

const isAdult = (x) => (x.genres || []).some((g) => /hentai|erotica/i.test(g));

/** Combines what fans of your favourites also recommend, minus everything you already track. */
const kindOf = (r) => ({ movie: 'movie', anime: 'anime', tv: 'tv', show: 'tv' })[r.type];

export function rankRecommendations(seeds, detailsById, items, kind = 'anime', limit = 24) {
  const known = new Set(items.map((i) => String(i.id)));
  const knownShows = new Set(items.filter((i) => !isMovie(i) && i.ids.tvdb).map((i) => String(i.ids.tvdb)));
  const found = new Map();
  for (const seed of seeds) {
    const d = detailsById.get(seed.id);
    if (!d) continue;
    const weight = (seed.rating || 6.5) / 10;
    const add = (r, score) => {
      const id = String(r.ids?.simkl || r.ids?.simkl_id || '');
      if (!id || known.has(id) || isAdult(r) || (r.type && kindOf(r) !== kind)) return;
      if (kind === 'anime' && r.anime_type !== 'movie' && r.ids.tvdb && knownShows.has(String(r.ids.tvdb))) return;
      const e = found.get(id) || { item: r, score: 0, because: [] };
      e.score += score * weight;
      const name = kind === 'anime' ? baseTitle(seed.title) : seed.title;
      if (!e.because.includes(name)) e.because.push(name);
      found.set(id, e);
    };
    for (const r of d.users_recommendations || []) add(r, 5 + (parseFloat(r.users_percent) || 0));
    for (const r of d.similar || []) add(r, 3);
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

export function freshTrending(list, items, limit = 18) {
  const known = new Set(items.map((i) => String(i.id)));
  const shows = new Set(items.filter((i) => !isMovie(i) && i.ids.tvdb).map((i) => String(i.ids.tvdb)));
  return list.filter((t) => !known.has(String(t.ids.simkl_id)) && !isAdult(t)
    && !(t.anime_type && t.anime_type !== 'movie' && shows.has(String(t.ids.tvdb)))).slice(0, limit);
}

/** The prompt to paste into Claude. One line per franchise to stay compact. */
export function claudePrompt(groups, { kind = 'anime', mood = '', format = 'any', count = 10 } = {}) {
  const { many } = KINDS[kind];
  const films = kind === 'movie';
  const line = (g) => {
    const bits = [];
    if (g.movie && !films) bits.push('movie');
    if (g.rating) bits.push(`I rated it ${g.rating}/10`);
    if (g.status !== 'completed' && !g.movie && g.watched) bits.push(`${g.watched} of ${g.total} episodes watched`);
    return `- ${g.title}${g.lead.year ? ` (${g.lead.year})` : ''}${bits.length ? `: ${bits.join(', ')}` : ''}`;
  };
  const byTaste = [...groups].sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.lastWatchedAt || '').localeCompare(a.lastWatchedAt || ''));
  const sections = [
    [films ? 'Watched' : 'Finished', 'completed', 150], ['Watching now', 'watching', 40], ['On hold', 'hold', 40],
    ['Dropped (avoid things like these)', 'dropped', 60], ['Already on my plan-to-watch list', 'plantowatch', 100],
  ].map(([name, status, max]) => {
    const all = byTaste.filter((g) => g.status === status);
    if (!all.length) return '';
    const extra = all.length > max ? `\n(and ${all.length - max} more)` : '';
    return `## ${name}\n${all.slice(0, max).map(line).join('\n')}${extra}`;
  }).filter(Boolean);
  const want = { any: 'series or movies', series: 'series only, no movies', movie: 'movies only' }[format];
  return `Recommend ${count} ${many} for me, based on my watch history below.
${kind === 'anime' ? `\nWhat I want: ${want}.` : ''}${mood.trim() ? `\nWhat I'm in the mood for: ${mood.trim()}` : ''}

How to choose:
- Start by describing my taste in two or three sentences, using my ratings, what I finished and what I dropped.
- Don't suggest anything listed below${films ? '' : ', or another season of it'}.
- Mix well-known titles with a few less obvious ones.
- For each pick give the title, year, ${films ? 'runtime, director' : kind === 'tv' ? 'number of seasons' : 'number of episodes'}, one spoiler-free sentence on the premise, and which of my titles it connects to and why.
- Order them from the safest match to the boldest, and end with the one I should ${films ? 'watch' : 'start'} tonight.
- If you're not sure a title exists or a detail is right, leave it out.

# My ${many}

${sections.join('\n\n') || 'Nothing tracked yet.'}
`;
}
