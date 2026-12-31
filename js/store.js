import * as db from './db.js';
import { authed, ApiError } from './api.js';
import { normalize, applyOp } from './model.js';

const FULL = {
  extended: 'full,full_anime_seasons', episode_watched_at: 'yes', include_all_episodes: 'yes',
  next_watch_info: 'yes', language: 'en',
};
const LISTS = ['watching', 'plantowatch', 'hold', 'completed', 'dropped'];

export const state = {
  items: new Map(), snapshot: null, syncedAt: 0, fullAt: 0, outbox: [], syncing: false, error: null, ready: false,
};
/** Choices for this device only. */
export const prefs = { ignoreSpecials: true, ...JSON.parse(localStorage.getItem('prefs') || '{}') };
export function setPref(key, value) {
  prefs[key] = value;
  localStorage.setItem('prefs', JSON.stringify(prefs));
  changed();
}

const bus = new EventTarget();
export const onChange = (fn) => bus.addEventListener('change', fn);
const changed = () => bus.dispatchEvent(new Event('change'));
export const allItems = () => [...state.items.values()];

export async function load() {
  const saved = await db.get('library').catch(() => null);
  if (saved) {
    state.items = new Map(saved.items.map((i) => [i.id, i]));
    state.snapshot = saved.snapshot; state.syncedAt = saved.syncedAt; state.fullAt = saved.fullAt || 0;
  }
  state.outbox = (await db.get('outbox').catch(() => null)) || [];
  state.ready = true;
}

const save = () => db.set('library', { items: allItems(), snapshot: state.snapshot, syncedAt: state.syncedAt, fullAt: state.fullAt });
const saveOutbox = () => db.set('outbox', state.outbox);

export async function reset() {
  Object.assign(state, { items: new Map(), snapshot: null, syncedAt: 0, fullAt: 0, outbox: [], error: null });
  await db.clear();
  changed();
}

/* ---------- Reading from Simkl ---------- */

async function fullLibrary() {
  const rows = (r) => r?.anime || [];
  try { return rows(await authed('/sync/all-items/anime', { params: FULL })); } catch (e) {
    if (e.code !== 'max_items') throw e;
  }
  // Very large library: fetch one list at a time, with fewer rows if still too big.
  const out = [];
  for (const list of LISTS) {
    const path = `/sync/all-items/anime/${list}`;
    out.push(...rows(await authed(path, { params: FULL }).catch((e) => {
      if (e.code !== 'max_items') throw e;
      return authed(path, { params: { ...FULL, include_all_episodes: 'original' } });
    })));
  }
  return out;
}

const merge = (rows, into) => {
  for (const row of rows) { const it = normalize(row); into.set(it.id, it); }
};

async function pull() {
  // Read the timestamps before the data, so a change made meanwhile is caught next time.
  const now = await authed('/sync/activities');
  const old = state.snapshot;
  if (!old) {
    const items = new Map();
    merge(await fullLibrary(), items);
    state.items = items;
    state.fullAt = Date.now();
  } else if (now.all !== old.all) {
    const a = now.anime || {}; const b = old.anime || {};
    const moved = (k) => a[k] !== b[k];
    const items = new Map(state.items);
    if (LISTS.some(moved) || moved('notinteresting')) {
      merge((await authed('/sync/all-items/anime', { params: { ...FULL, date_from: old.all } }))?.anime || [], items);
    }
    if (moved('rated_at')) {
      const r = await authed('/sync/ratings/anime', { params: { date_from: old.all } });
      for (const row of r?.anime || []) {
        const it = items.get((row.show || row.anime).ids.simkl);
        if (it) items.set(it.id, { ...it, rating: row.user_rating ?? null });
      }
    }
    if (moved('removed_from_list')) {
      const r = await authed('/sync/all-items/anime', { params: { extended: 'simkl_ids_only' } });
      const ids = new Set((r?.anime || []).map((row) => (row.show || row.anime).ids.simkl));
      for (const id of items.keys()) if (!ids.has(id)) items.delete(id);
    }
    state.items = items;
  }
  state.snapshot = now;
  state.syncedAt = Date.now();
  // Keep taps made while the download was running.
  for (const op of state.outbox) applyLocal(op);
  await save();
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
  const item = state.items.get(op.id) || op.item;
  if (item) state.items.set(op.id, applyOp(item, op));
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
  if (op.kind === 'status') return ['/sync/add-to-list', { anime: [{ to: op.to, ids: { simkl: op.id } }] }];
  const ids = { simkl: op.id };
  if (op.kind === 'rate') {
    return op.rating ? ['/sync/ratings', { shows: [{ rating: op.rating, ids }] }] : ['/sync/ratings/remove', { shows: [{ ids }] }];
  }
  const dated = (number) => (op.when ? { number, watched_at: op.when } : { number });
  const seasons = [];
  const normal = op.eps.filter((k) => k[0] !== 's'); const specials = op.eps.filter((k) => k[0] === 's');
  if (normal.length) seasons.push({ number: 1, episodes: normal.map((k) => dated(Number(k))) });
  if (specials.length) seasons.push({ number: 0, episodes: specials.map((k) => dated(Number(k.slice(1)))) });
  if (op.kind === 'date') return ['/sync/history/edit-dates', { shows: [{ ids, seasons }] }];
  if (op.kind === 'complete') return ['/sync/history', { shows: [{ ids, status: 'completed', ...(op.when && { watched_at: op.when }), seasons }] }];
  return [op.kind === 'watch' ? '/sync/history' : '/sync/history/remove', { shows: [{ ids, seasons }] }];
}

let flushing = null;
function flush() {
  flushing ??= (async () => {
    while (state.outbox.length) {
      // Join neighbouring changes of the same kind to the same title.
      const op = { ...state.outbox[0] };
      let n = 1;
      while (['watch', 'unwatch'].includes(op.kind) && state.outbox[n]?.kind === op.kind && state.outbox[n].id === op.id) {
        op.eps = [...new Set([...op.eps, ...state.outbox[n].eps])]; n++;
      }
      let rejected = null;
      try {
        const res = await authed(...((r) => [r[0], { body: r[1] }])(toRequest(op)));
        const missing = res?.not_found || {};
        if (res?.errors?.length || Object.values(missing).some((v) => v?.length)) rejected = new ApiError('Simkl didn’t accept that change, so it wasn’t saved.', 0, 'not_found');
        const status = res?.added?.statuses?.[0]?.response?.status;
        const item = state.items.get(op.id);
        if (typeof status === 'string' && item && state.outbox.length === n) state.items.set(op.id, { ...item, status });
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
export function updateTotals(id, list) {
  const it = state.items.get(id);
  const eps = list.filter((e) => e.type !== 'special' && e.season !== 0);
  if (!it || !eps.length) return;
  const total = Math.max(it.total, eps.length);
  const notAired = total - eps.filter((e) => e.aired).length;
  if (total === it.total && notAired === it.notAired) return;
  state.items.set(id, { ...it, total, notAired });
  save().catch(() => {});
}
