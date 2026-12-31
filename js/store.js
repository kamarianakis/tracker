import * as db from './db.js';
import { authed, ApiError } from './api.js';
import { normalize, applyOp, fillFromList, itemKey, parseKey } from './model.js';

const EPISODES = { extended: 'full', episode_watched_at: 'yes', include_all_episodes: 'yes', next_watch_info: 'yes', language: 'en' };
// How each catalog is named in Simkl's sync calls.
const SOURCES = {
  anime: { path: 'anime', activity: 'anime', params: { ...EPISODES, extended: 'full,full_anime_seasons' } },
  tv: { path: 'shows', activity: 'tv_shows', params: EPISODES },
  movie: { path: 'movies', activity: 'movies', params: { language: 'en' } },
};
const SCORES = { anime: 'anime', tv: 'tv', movie: 'movies' };
const LISTS = ['watching', 'plantowatch', 'hold', 'completed', 'dropped'];

export const state = {
  items: new Map(), snapshot: null, syncedAt: 0, fullAt: 0, outbox: [], syncing: false, error: null, ready: false,
  scores: {}, // Simkl's average ratings by item key, null when it has none
  scoresAt: {},
};
/** Choices for this device only. */
export const prefs = { ignoreSpecials: true, tab: 'anime', discover: 'anime', ...JSON.parse(localStorage.getItem('prefs') || '{}') };
export function setPref(key, value) {
  prefs[key] = value;
  localStorage.setItem('prefs', JSON.stringify(prefs));
  changed();
}

const bus = new EventTarget();
export const onChange = (fn) => bus.addEventListener('change', fn);
const changed = () => bus.dispatchEvent(new Event('change'));
export const allItems = (kind) => [...state.items.values()].filter((i) => !kind || i.kind === kind);

export async function load() {
  const saved = await db.get('library').catch(() => null);
  if (saved && saved.version !== 2) {
    // Saved when the app only knew anime: show it as it is, and download everything once.
    state.items = new Map(saved.items.map((i) => [itemKey('anime', i.id), {
      ...i, kind: 'anime', key: itemKey('anime', i.id), nextKey: i.nextMark ? String(i.nextMark) : null,
    }]));
  } else if (saved) {
    state.items = new Map(saved.items.map((i) => [i.key, i]));
    state.snapshot = saved.snapshot; state.syncedAt = saved.syncedAt; state.fullAt = saved.fullAt || 0;
  }
  state.outbox = ((await db.get('outbox').catch(() => null)) || []).map((op) => ({ ...op, key: op.key || itemKey('anime', op.id) }));
  const kept = await db.get('scores').catch(() => null);
  if (kept) Object.assign(state, { scores: kept.scores, scoresAt: kept.at });
  state.ready = true;
}

const save = () => db.set('library', { version: 2, items: allItems(), snapshot: state.snapshot, syncedAt: state.syncedAt, fullAt: state.fullAt });
const saveOutbox = () => db.set('outbox', state.outbox);

export async function reset() {
  Object.assign(state, { items: new Map(), snapshot: null, syncedAt: 0, fullAt: 0, outbox: [], error: null, scores: {}, scoresAt: {} });
  await db.clear();
  changed();
}

/* ---------- Reading from Simkl ---------- */

async function fullLibrary({ path, params }) {
  const rows = (r) => r?.[path] || [];
  try { return rows(await authed(`/sync/all-items/${path}`, { params })); } catch (e) {
    if (e.code !== 'max_items') throw e;
  }
  // Very large library: fetch one list at a time, with fewer rows if still too big.
  const out = [];
  for (const list of LISTS) {
    out.push(...rows(await authed(`/sync/all-items/${path}/${list}`, { params }).catch((e) => {
      if (e.code !== 'max_items' || !params.include_all_episodes) throw e;
      return authed(`/sync/all-items/${path}/${list}`, { params: { ...params, include_all_episodes: 'original' } });
    })));
  }
  return out;
}

const rowId = (row) => (row.show || row.anime || row.movie).ids.simkl;

/** Shows new data at once, keeping taps that are still waiting to be sent. */
function commit(items) {
  state.items = items;
  for (const op of state.outbox) applyLocal(op);
  changed();
}

async function pull() {
  // Read the timestamps before the data, so a change made meanwhile is caught next time.
  const now = await authed('/sync/activities');
  const old = state.snapshot;
  // One catalog after the other: Simkl asks apps not to fetch them in parallel.
  for (const [kind, source] of Object.entries(SOURCES)) {
    if (!old) {
      const rows = await fullLibrary(source);
      const items = new Map([...state.items].filter(([, i]) => i.kind !== kind));
      for (const row of rows) { const it = normalize(row, kind); items.set(it.key, it); }
      commit(items);
    } else if (now.all !== old.all) await delta(kind, source, now[source.activity] || {}, old[source.activity] || {}, old.all);
  }
  if (!old) state.fullAt = Date.now();
  state.snapshot = now;
  state.syncedAt = Date.now();
  await save();
}

async function delta(kind, { path, params }, a, b, since) {
  const moved = (k) => a[k] !== b[k];
  const rows = (r) => r?.[path] || [];
  const fresh = LISTS.some(moved) || moved('notinteresting')
    ? rows(await authed(`/sync/all-items/${path}`, { params: { ...params, date_from: since } })) : [];
  const rated = moved('rated_at') ? rows(await authed(`/sync/ratings/${path}`, { params: { date_from: since } })) : [];
  const left = moved('removed_from_list')
    ? new Set(rows(await authed(`/sync/all-items/${path}`, { params: { extended: 'simkl_ids_only' } })).map((r) => itemKey(kind, rowId(r)))) : null;
  if (!fresh.length && !rated.length && !left) return;
  const items = new Map(state.items);
  for (const row of fresh) { const it = normalize(row, kind); items.set(it.key, it); }
  for (const row of rated) {
    const it = items.get(itemKey(kind, rowId(row)));
    if (it) items.set(it.key, { ...it, rating: row.user_rating ?? null });
  }
  if (left) for (const it of state.items.values()) if (it.kind === kind && !left.has(it.key)) items.delete(it.key);
  commit(items);
}

/** Simkl's average rating for everything in the library: once a day, or when a title has none yet. */
async function pullScores() {
  for (const [kind, type] of Object.entries(SCORES)) {
    const items = allItems(kind);
    const fresh = Date.now() - (state.scoresAt[kind] || 0) < 86400e3;
    if (!items.length || (fresh && items.every((i) => i.key in state.scores))) continue;
    const rows = await authed(`/ratings/${type}`, { params: { user_watchlist: '1', fields: 'simkl' } });
    const scores = { ...state.scores };
    for (const i of items) scores[i.key] = null;
    for (const r of rows || []) scores[itemKey(kind, r.id)] = r.simkl?.rating || null;
    Object.assign(state, { scores, scoresAt: { ...state.scoresAt, [kind]: Date.now() } });
    await db.set('scores', { scores, at: state.scoresAt }).catch(() => {});
    changed();
  }
}

let running = null;
/** Sends waiting changes, then fetches what's new. Safe to call at any time. */
export function sync({ full = false } = {}) {
  running ??= (async () => {
    state.syncing = true; state.error = null; changed();
    try {
      await flush();
      // Episode totals change on Simkl without being flagged, so start over once a week.
      if (full || Date.now() - state.fullAt > 7 * 86400e3) state.snapshot = null;
      await pull();
      await flush();
      await pullScores().catch(() => {}); // nice to have: the library is fine without them
    } catch (e) {
      state.error = e;
      if (!(e instanceof ApiError)) console.error(e);
    } finally {
      state.syncing = false; running = null; changed();
    }
    return !state.error;
  })();
  return running;
}

/* ---------- Writing to Simkl. Every change goes through a saved outbox, so
   nothing is lost when offline. ---------- */

function applyLocal(op) {
  if (op.kind === 'remove') { state.items.delete(op.key); return; }
  const item = state.items.get(op.key) || op.item;
  if (item) state.items.set(op.key, applyOp(item, op));
}

let timer;
export function change(op) {
  if (op.eps && !op.eps.length) return; // an empty list would delete the whole title
  op.at = new Date().toISOString();
  state.outbox.push(op);
  applyLocal(op);
  changed();
  save().catch(() => {}); saveOutbox().catch(() => {});
  clearTimeout(timer);
  // Wait for a pause in tapping, then send everything in one request.
  timer = setTimeout(() => { if (!running) flush().catch((e) => { state.error = e; changed(); }); }, 900);
}

function toRequest(op) {
  const [kind, id] = op.key.split(':');
  const ids = { simkl: Number(id) };
  const list = kind === 'movie' ? 'movies' : 'shows';
  const send = (path, item) => [path, { [list]: [{ ids, ...item }] }];

  if (op.kind === 'status') return ['/sync/add-to-list', { [kind === 'anime' ? 'anime' : list]: [{ to: op.to, ids }] }];
  if (op.kind === 'remove') return send('/sync/history/remove'); // no episodes listed: clears the whole title
  if (op.kind === 'rate') return op.rating ? send('/sync/ratings', { rating: op.rating }) : send('/sync/ratings/remove');
  if (kind === 'movie') {
    const when = op.when && { watched_at: op.when };
    return op.kind === 'date' ? send('/sync/history/edit-dates', when) : send('/sync/history', { status: 'completed', ...when });
  }
  const seasons = new Map();
  for (const { season, number } of op.eps.map(parseKey)) {
    if (!seasons.has(season)) seasons.set(season, { number: season, episodes: [] });
    seasons.get(season).episodes.push({ number, ...(op.when && { watched_at: op.when }) });
  }
  const body = { seasons: [...seasons.values()] };
  if (op.kind === 'date') return send('/sync/history/edit-dates', body);
  if (op.kind === 'complete') return send('/sync/history', { status: 'completed', ...(op.when && { watched_at: op.when }), ...body });
  return send(op.kind === 'watch' ? '/sync/history' : '/sync/history/remove', body);
}

let flushing = null;
function flush() {
  flushing ??= (async () => {
    while (state.outbox.length) {
      // Join neighbouring changes of the same kind to the same title.
      const op = { ...state.outbox[0] };
      let n = 1;
      while (['watch', 'unwatch'].includes(op.kind) && state.outbox[n]?.kind === op.kind && state.outbox[n].key === op.key) {
        op.eps = [...new Set([...op.eps, ...state.outbox[n].eps])]; n++;
      }
      let rejected = null;
      try {
        const res = await authed(...((r) => [r[0], { body: r[1] }])(toRequest(op)));
        const missing = res?.not_found || {};
        if (res?.errors?.length || Object.values(missing).some((v) => v?.length)) rejected = new ApiError('Simkl didn’t accept that change, so it wasn’t saved.', 0, 'not_found');
        const status = res?.added?.statuses?.[0]?.response?.status;
        const item = state.items.get(op.key);
        if (typeof status === 'string' && item && state.outbox.length === n) state.items.set(op.key, { ...item, status });
      } catch (e) {
        if (!(e.status >= 400 && e.status < 500) || [401, 403, 408, 429].includes(e.status)) throw e;
        rejected = e;
      }
      state.outbox.splice(0, n);
      await saveOutbox();
      if (rejected) { state.snapshot = null; await save(); throw rejected; } // next sync restores the truth
      await new Promise((r) => setTimeout(r, 1100)); // Simkl allows one write per second
    }
    await save();
    changed();
  })().finally(() => { flushing = null; });
  return flushing;
}

/** Episode totals grow as shows air without Simkl flagging the change, so correct them when seen. */
export function updateTotals(key, list) {
  const it = state.items.get(key);
  const eps = list.filter((e) => e.type !== 'special' && e.season !== 0);
  if (!it || !eps.length) return;
  const total = Math.max(it.total, eps.length);
  const notAired = total - eps.filter((e) => e.aired).length;
  if (total === it.total && notAired === it.notAired && !it.countOnly) return;
  state.items.set(key, { ...fillFromList(it, list), total, notAired });
  save().catch(() => {});
}
