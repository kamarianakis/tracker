import { CONFIG } from './config.js';
import * as api from './api.js';
import * as db from './db.js';
import { art, date, dayToIso, dayValue, h, icon, plural, toast } from './dom.js';
import {
  AIRING, KINDS, STATUSES, airedCount, airing, claudePrompt, epKey, formatName, freshTrending, fromCatalog,
  groupItems, isMovie, itemKey, nextEpisode, nextInList, pickSeeds, rankRecommendations, seasonLabels, splitSeasons, unwatchedKeys, watchedCount,
} from './model.js';
import { allItems, change, prefs, reset, setPref, state, sync, updateTotals } from './store.js';

const simklUrl = (kind, x) => `https://simkl.com/${{ anime: 'anime', tv: 'tv', movie: 'movies' }[kind]}/${x.ids?.simkl || x.ids?.simkl_id || x.id}/${x.ids?.slug || x.slug || ''}`;
const external = (href, props, ...kids) => h('a', { href, target: '_blank', rel: 'noopener noreferrer', ...props }, ...kids);
const chip = (kind, text) => h('span', { class: `chip ${kind}` }, text);
const pct = (a, b) => `${b ? Math.min(100, (a / b) * 100) : 0}%`;

const groups = (kind) => groupItems(allItems(kind), prefs);
const link = (kind, id) => `#/${kind}/${id}`;

/** Marks or unmarks episodes, working out what comes next for TV, where seasons restart at 1. */
function mark(item, kind, eps, list, extra = {}) {
  const op = { kind, key: item.key, eps, ...extra };
  if (item.kind === 'tv' && list) {
    const watched = { ...(state.items.get(item.key) || item).watched };
    for (const k of eps) if (kind === 'unwatch') delete watched[k]; else watched[k] = true;
    op.next = nextInList(list, watched);
  }
  change(op);
}

function banner() {
  if (db.demo) {
    return h('div', { class: 'banner' }, h('span', {}, 'You’re looking at sample data.'),
      h('button', { onclick: () => leaveDemo() }, 'Use my account'));
  }
  if (!api.signedIn()) {
    return h('div', { class: 'banner' }, h('span', {}, 'You’re signed out. This is your last saved library.'),
      h('a', { href: '#/settings' }, 'Sign in'));
  }
  if (state.error) {
    return h('div', { class: 'banner bad' }, h('span', {}, state.error.message || 'Something went wrong while syncing.'),
      h('button', { onclick: () => sync() }, 'Try again'));
  }
  return null;
}

function leaveDemo() { sessionStorage.removeItem('demo'); location.hash = ''; location.reload(); }

/* ---------- Welcome and sign-in ---------- */

export function welcomeView() {
  document.getElementById('view').dataset.live = 'self';
  return h('section', { class: 'welcome' },
    h('div', { class: 'mark', 'aria-hidden': 'true' }, Array.from({ length: 12 }, (_, i) => h('i', { class: i < 7 ? 'on' : '' }))),
    h('h1', {}, 'Everything you watch, one place.'),
    h('p', { class: 'lede' }, 'Connect your Simkl account to see your anime, series and movies, and what’s next.'),
    signIn(),
    h('button', { class: 'link', onclick: () => { sessionStorage.setItem('demo', '1'); location.reload(); } }, 'Look around with sample data'));
}

let polling = null;
function signIn() {
  const box = h('div', { class: 'signin' });
  const fail = (e) => h('p', { class: 'error', role: 'alert' }, e.code === 'invalid_client'
    ? 'Simkl doesn’t recognise that client ID. Check that you copied all of it, and that the app was created with AUTH V2.' : e.message);

  function askId(error) {
    const input = h('input', { id: 'client-id', value: api.clientId(), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    box.replaceChildren(
      h('ol', { class: 'steps' },
        h('li', {}, 'Open ', external('https://simkl.com/settings/developer/', {}, 'Simkl’s developer settings'), ' and create a new app.'),
        h('li', {}, 'For the type, choose “TV, devices & command line”.'),
        h('li', {}, 'Copy the client ID and paste it here.')),
      h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) { api.setClientId(input.value); start(); } } },
        h('label', { for: 'client-id' }, 'Simkl client ID'), input,
        h('button', { class: 'primary' }, 'Connect to Simkl')),
      ...(error ? [fail(error)] : []));
  }

  async function start() {
    box.replaceChildren(h('p', { class: 'muted' }, 'Getting a sign-in code…'));
    try { waitFor(await api.startDevice()); } catch (e) {
      if (CONFIG.clientId) box.replaceChildren(fail(e), connect()); else askId(e);
    }
  }

  function waitFor(device) {
    polling?.abort();
    const stop = polling = new AbortController();
    const link = device.verification_uri_complete || device.verification_uri;
    const safe = /^https:\/\/([a-z0-9-]+\.)*simkl\.com\//.test(link) ? link : 'https://simkl.com/pin';
    box.replaceChildren(
      h('p', {}, 'Open Simkl, check that the code matches, and approve.'),
      h('p', { class: 'code' }, device.user_code),
      external(safe, { class: 'button primary' }, 'Open Simkl to approve'),
      h('p', { class: 'muted' }, 'Then come back here. Your library loads by itself within a few seconds.'),
      h('button', { class: 'link', onclick: () => { stop.abort(); api.cancelDevice(); idle(); } }, 'Cancel'));
    api.pollDevice(device, stop.signal).then((ok) => {
      if (stop.signal.aborted) return;
      if (ok) { location.hash = `#/${prefs.tab}`; sync(); } else idle(new Error('That code expired. Get a new one to try again.'));
    }, (e) => idle(e));
  }

  const connect = () => h('button', { class: 'primary', onclick: start }, 'Connect to Simkl');
  function idle(error) {
    if (!api.clientId()) return askId(error);
    box.replaceChildren(connect(), ...(error ? [fail(error)] : []),
      ...(CONFIG.clientId ? [] : [h('button', { class: 'link', onclick: () => askId() }, 'Change client ID')]));
  }

  const pending = api.pendingDevice(); // iOS may have closed the app while you were approving
  if (pending) waitFor(pending); else idle();
  return box;
}

/* ---------- Library ---------- */

const blank = () => ({ status: 'all', format: 'all', text: '', sort: 'recent' });
const filtersFor = { anime: blank(), tv: blank(), movie: blank() };
export function clearFilters(kind) {
  const filters = filtersFor[kind];
  const active = filters.status !== 'all' || filters.format !== 'all' || filters.text;
  Object.assign(filters, { status: 'all', format: 'all', text: '' });
  return !!active;
}
const SORTS = {
  recent: ['Last watched', (a, b) => (b.lastWatchedAt || b.addedAt).localeCompare(a.lastWatchedAt || a.addedAt)],
  title: ['Title', (a, b) => a.title.localeCompare(b.title)],
  rating: ['My rating', (a, b) => (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title)],
  progress: ['Nearly done', (a, b) => (b.watched < b.total) - (a.watched < a.total) || b.watched / (b.total || 1) - a.watched / (a.total || 1)],
};

function syncButton() {
  const label = state.syncing ? 'Syncing…' : state.syncedAt
    ? `Synced ${new Date(state.syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Sync';
  return h('button', { class: `sync ${state.syncing ? 'busy' : ''}`, disabled: state.syncing || !api.signedIn(), onclick: () => sync() }, icon('sync'), h('span', {}, label));
}

export function libraryView(kind) {
  const all = groups(kind);
  const filters = filtersFor[kind];
  const films = kind === 'movie';
  const header = h('header', { class: 'top' }, h('h1', {}, KINDS[kind].name), syncButton());
  if (!all.length) {
    return [header, banner(), h('p', { class: 'empty' }, state.syncing ? 'Loading your Simkl library. A big one can take a minute.'
      : `No ${KINDS[kind].many} in your Simkl library yet. Find something under Discover.`)].filter(Boolean);
  }
  const grid = h('div', { class: 'grid' });
  const statusBar = h('div', { class: 'pills', role: 'group', 'aria-label': 'My status' });
  const matches = (g, status) => (status === 'all' || g.status === status || g.counted.some((i) => i.status === status))
    && (filters.format === 'all' || (filters.format === 'movie') === g.movie)
    && (!filters.text || [g.title, ...g.items.map((i) => i.title)].some((t) => t.toLowerCase().includes(filters.text.toLowerCase())));

  function draw() {
    statusBar.replaceChildren(...Object.entries({ all: 'All', ...STATUSES }).filter(([k]) => !films || !['watching', 'hold'].includes(k)).map(([key, label]) => h('button', {
      'aria-pressed': String(filters.status === key), onclick: () => { filters.status = key; draw(); },
    }, label, h('small', {}, all.filter((g) => matches(g, key)).length))));
    const shown = all.filter((g) => matches(g, filters.status)).sort(SORTS[filters.sort][1]);
    grid.replaceChildren(...(shown.length ? shown.map(card) : [h('p', { class: 'empty' }, 'Nothing matches these filters.')]));
  }
  draw();

  const select = (label, key, options) => h('label', { class: 'select' }, h('span', { class: 'sr' }, label),
    h('select', { onchange: (e) => { filters[key] = e.target.value; draw(); } },
      options.map(([v, t]) => h('option', { value: v, selected: filters[key] === v }, t))));

  return [header, banner(), upNext(all),
    h('div', { class: 'tools' },
      h('label', { class: 'search' }, icon('search'), h('span', { class: 'sr' }, `Search your ${KINDS[kind].many}`),
        h('input', { type: 'search', placeholder: `Search your ${KINDS[kind].many}`, value: filters.text, oninput: (e) => { filters.text = e.target.value; draw(); } })),
      kind === 'anime' && select('Format', 'format', [['all', 'All formats'], ['series', 'Series'], ['movie', 'Movies']]),
      select('Sort by', 'sort', Object.entries(SORTS).filter(([k]) => !films || k !== 'progress').map(([k, v]) => [k, v[0]]))),
    statusBar, grid].filter(Boolean);
}

function upNext(all) {
  const list = all.flatMap((g) => g.items.filter((i) => i.status === 'watching').map((i) => ({ g, i, next: nextEpisode(i) })))
    .filter((x) => x.next).sort((a, b) => (b.i.lastWatchedAt || '').localeCompare(a.i.lastWatchedAt || '')).slice(0, 12);
  if (!list.length) return null;
  return h('section', { class: 'upnext' }, h('h2', {}, 'Watch next'), h('div', { class: 'row' }, list.map(({ g, i, next }) => {
    const label = i.kind === 'tv' ? `Season ${next.season}` : g.items.length > 1 ? seasonLabels(g.items).get(i.id) : '';
    return h('article', { class: 'next' },
      h('a', { href: link(i.kind, i.id) }, art(i.poster || g.poster, { size: '_c', fallback: g.title }),
        h('div', {}, h('h3', {}, g.title),
          h('p', { class: 'clamp1' }, `Episode ${next.episode}${label ? ` · ${label}` : ''}`),
          next.title && h('p', { class: 'muted clamp1' }, next.title))),
      api.canWrite() && h('button', { class: 'tick', 'aria-label': `Mark ${g.title} episode ${next.episode} watched`, onclick: async () => {
        const list = i.kind === 'tv' ? await api.episodes(i.kind, i.id).catch(() => null) : null;
        if (next.key in (state.items.get(i.key)?.watched || {})) return; // tapped twice
        mark(i, 'watch', [next.key], list);
        toast(`Episode ${next.episode} marked watched.`, { label: 'Undo', run: () => mark(i, 'unwatch', [next.key], list) });
      } }, icon('check')));
  })));
}

/** One segment per season, each filled by how much of it you've seen. */
function seasonBar(items, labels) {
  const text = items.map((i) => `${labels.get(i.id)}: ${watchedCount(i)} of ${i.total || '?'}`).join(', ');
  return h('div', { class: 'segments', role: 'img', 'aria-label': text, title: text }, items.map((i) => h('i', {
    class: i.status, vars: { '--n': Math.max(1, Math.sqrt(i.total || 1)), '--p': pct(isMovie(i) ? Number(i.status === 'completed') : watchedCount(i), isMovie(i) ? 1 : i.total) },
  })));
}

/** Simkl's average rating, drawn on the poster. */
const score = (n) => (n > 0 ? h('span', { class: 'score', title: 'Average rating on Simkl' }, h('span', { class: 'sr' }, 'Simkl rating '), icon('star'), n.toFixed(1)) : null);
const withScore = (box, n) => { const s = score(n); if (s) box.append(s); return box; };

/** Suggestions come without a rating, so look it up once the poster is on screen. */
const waiting = []; let looking = 0;
function lookUp() {
  while (looking < 3 && waiting.length) {
    const { box, kind, id } = waiting.shift();
    looking++;
    api.details(kind, id).then((d) => withScore(box, d.ratings?.simkl?.rating), () => {}).finally(() => { looking--; lookUp(); });
  }
}
const onScreen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { onScreen.unobserve(e.target); waiting.push({ box: e.target, ...e.target.wanted }); }
  lookUp();
}, { rootMargin: '150px' });

function card(g) {
  const series = g.counted.filter((i) => ['tv', 'ona'].includes(i.type));
  const seen = series.filter((i) => i.status === 'completed' || (i.total && watchedCount(i) >= airedCount(i) && airedCount(i) > 0)).length;
  const facts = g.movie ? (g.kind === 'movie' ? String(g.lead.year || '') : 'Movie') : series.length > 1 ? `${seen} of ${series.length} seasons` : `${g.watched} of ${g.total || '?'} episodes`;
  const main = h('a', { class: 'card', href: link(g.kind, entryPoint(g).id) },
    withScore(art(g.poster, { fallback: g.title }), g.items.map((i) => state.scores[i.key]).find(Boolean)),
    h('h3', { class: 'clamp2' }, g.title),
    h('p', { class: 'muted' }, facts, g.rating ? `${facts ? ' · ' : ''}You: ${g.rating}/10` : ''),
    g.movie ? null : seasonBar(g.counted, seasonLabels(g.items)),
    h('div', { class: 'chips' }, chip(g.status, STATUSES[g.status]), g.airing !== 'finished' && chip('air', AIRING[g.airing])));
  const early = g.airing === 'upcoming' || g.lead.year > new Date().getFullYear();
  if (!g.movie || g.status === 'completed' || early || !api.canWrite()) return main;
  return h('div', { class: 'cardbox' }, main, h('button', {
    class: 'tick', title: 'Mark watched today', 'aria-label': `Mark ${g.title} watched today`, onclick: () => finish(g.lead),
  }, icon('check')));
}

/** Marks everything that's left of a title, with an undo that restores the old status. */
function finish(item, { list, when, isNew } = {}) {
  const eps = unwatchedKeys(item, list, { specials: !prefs.ignoreSpecials && !isMovie(item) });
  if (!eps.length) { change({ kind: 'status', key: item.key, to: 'completed' }); return; }
  if (eps.length > 30 && !confirm(`This marks ${eps.length} episodes as watched on Simkl. Continue?`)) return;
  mark(item, 'complete', eps, list, { when, ...(isNew && { item }) });
  toast(isMovie(item) ? `Marked watched${when ? ` on ${date(when)}` : ''}.` : `${plural(eps.length, 'episode')} marked watched.`, isNew ? null : {
    label: 'Undo', run: () => {
      // Unwatching a film on Simkl would delete it from the library, so only move it back.
      if (item.kind !== 'movie') mark(item, 'unwatch', eps, list);
      change({ kind: 'status', key: item.key, to: item.status });
    },
  });
}

/** The season to open first: the one being watched, else the first unfinished, else the latest. */
const entryPoint = (g) => g.counted.find((i) => i.status === 'watching') || g.counted.find((i) => i.status !== 'completed') || g.lead;

/* ---------- One title ---------- */

const picked = new Map(); // remembered broadcast season for long shows
let shown = {}; // what the open page last drew, so a tap redraws in place without a loading flash

export function titleView(kind, id) {
  const key = itemKey(kind, id);
  const root = h('div', { class: 'title' }, h('p', { class: 'empty' }, 'Loading…'));
  const mine = state.items.get(key);
  Promise.allSettled([api.details(kind, id), kind === 'movie' ? [] : api.episodes(kind, id)]).then(([d, e]) => {
    if (e.value) updateTotals(key, e.value);
    const next = { key, detail: d.value, list: e.value, error: d.reason || e.reason };
    if (shown.key === key && shown.detail === next.detail && shown.list === next.list) return;
    shown = next;
    draw(next.detail, next.list, next.error);
  });
  if (shown.key === key) draw(shown.detail, shown.list, shown.error);
  else if (mine) draw(null, null, null);
  return root;

  function draw(detail, list, error) {
    const item = state.items.get(key);
    if (!item && !detail) {
      if (error) root.replaceChildren(backLink(), h('p', { class: 'empty' }, error.message));
      return;
    }
    const base = item || fromCatalog(detail, null, kind);
    const group = item ? groups(kind).find((g) => g.items.some((i) => i.key === key)) : null;
    const labels = group ? seasonLabels(group.items) : new Map();
    const many = group && group.items.length > 1;
    const air = kind === 'movie' ? (Date.parse(detail?.released) > Date.now() ? 'upcoming' : null) : detail?.status ? { tba: 'upcoming', ended: 'finished', airing: 'ongoing' }[detail.status] : item ? airing(item) : null;
    const native = detail && kind === 'anime' && detail.title !== base.title ? detail.title : null;
    const meta = [formatName(base), detail?.year_start_end && kind === 'tv' ? detail.year_start_end : base.year, detail?.studios?.[0]?.name || detail?.director || detail?.network,
      detail?.runtime && `${detail.runtime} min`].filter(Boolean).join(' · ');

    root.replaceChildren(...[
      h('div', { class: 'hero' }, detail?.fanart && art(detail.fanart, { kind: 'fanart', size: '_mobile', cls: 'fanart', eager: true }), backLink()),
      h('header', { class: 'about' },
        art(base.poster, { fallback: base.title, eager: true }),
        h('div', {},
          h('h1', {}, base.title), native && h('p', { class: 'muted' }, native),
          h('p', { class: 'muted' }, meta),
          h('div', { class: 'chips' },
            item && chip(item.status, STATUSES[item.status]), air && chip(air === 'finished' ? '' : 'air', kind === 'movie' ? `Out ${date(detail.released)}` : AIRING[air]),
            item?.rating && chip('', `★ ${item.rating} from me`),
            detail?.ratings?.simkl?.rating && chip('', `★ ${detail.ratings.simkl.rating.toFixed(1)} on Simkl`)))),
      controls(base, item, detail, list),
      detail?.overview && h('details', { class: 'overview' }, h('summary', {}, h('span', { class: 'clamp3' }, detail.overview)),
        detail.genres?.length ? h('p', { class: 'muted' }, detail.genres.join(', ')) : null),
      many && h('section', {}, h('h2', {}, 'Seasons'), h('div', { class: 'seasons' }, group.items.map((i) => seasonCard(i, labels.get(i.id), i.id === id)))),
      !isMovie(base) && episodeSection(base, item, list, error),
      related(kind, detail, group),
      h('p', { class: 'source' }, external(simklUrl(kind, base), {}, 'View on Simkl')),
    ].filter(Boolean));
  }
}

const backLink = () => h('button', { class: 'back', 'aria-label': 'Back', title: 'Back (Esc for library)', onclick: () => (history.length > 1 ? history.back() : (location.hash = `#/${prefs.tab}`)) }, icon('back'));

function seasonCard(i, label, current) {
  const count = watchedCount(i);
  // Switching season replaces the page, so Back still leads out of the show.
  const swap = (e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); location.replace(e.currentTarget.href); } };
  return h('a', { class: `season ${i.status}`, href: link(i.kind, i.id), 'aria-current': current && 'true', onclick: swap },
    art(i.poster, { size: '_c', fallback: label }),
    h('div', {}, h('h3', {}, label),
      h('p', { class: 'muted' }, isMovie(i) ? STATUSES[i.status] : `${count} of ${i.total || '?'} watched`),
      h('div', { class: 'segments' }, h('i', { class: i.status, vars: { '--n': 1, '--p': pct(count, i.total) } }))));
}

function controls(base, item, detail, list) {
  if (!api.canWrite()) return null;
  const setStatus = (to) => change({ kind: 'status', key: base.key, to, ...(!item && { item: fromCatalog(detail, to, base.kind) }) });
  const upcoming = detail?.status === 'tba' || Date.parse(detail?.released) > Date.now() || (item && airing(item) === 'upcoming');
  const film = isMovie(base) && !upcoming && movieDate(base, item, list);
  if (!item) {
    return h('div', { class: 'controls' }, film,
      h('button', { class: film ? '' : 'primary', onclick: () => { setStatus('plantowatch'); toast('Added to your plan-to-watch list.'); } }, icon('plus'), 'Plan to watch'));
  }
  // Simkl has no "watching" or "on hold" for films.
  const options = Object.entries(STATUSES).filter(([k]) => !isMovie(item) || k === item.status || !['watching', 'hold'].includes(k));
  const left = isMovie(item) || !list ? 0 : unwatchedKeys(item, list, { specials: !prefs.ignoreSpecials }).length;
  return h('div', { class: 'controls' },
    h('label', { class: 'select' }, h('span', {}, 'My status'), h('select', { onchange: (e) => {
      const to = e.target.value;
      if (to === 'remove') remove(item);
      else if (to === 'completed') finish(item, { list });
      else setStatus(to);
      const now = state.items.get(item.key);
      if (now) e.target.value = now.status; // stays put if you cancelled
    } }, options.map(([k, v]) => h('option', { value: k, selected: k === item.status }, v)),
    h('option', { value: 'remove' }, 'Remove from library'))),
    left > 0 && h('button', { onclick: () => finish(item, { list }) }, icon('check'), `Mark ${plural(left, 'remaining episode')} watched`),
    film, rating(item));
}

/** Clears a title completely, for example after a wrong tap in another app. */
function remove(item) {
  const seen = watchedCount(item);
  const lost = [seen > 0 && (isMovie(item) ? 'its watch date' : `${plural(seen, 'watched episode')}`), item.rating && `your ${item.rating}/10 rating`].filter(Boolean).join(' and ');
  if (!confirm(`Remove “${item.title}” from your Simkl library?${lost ? ` This also deletes ${lost}.` : ''} It can’t be undone.`)) return;
  change({ kind: 'remove', key: item.key });
  toast('Removed from your library.');
}

/** One tap marks a film as watched today; pick another day first if it was earlier. */
function movieDate(base, item, list) {
  const done = item?.status === 'completed';
  const today = dayValue(Date.now());
  const field = h('input', { type: 'date', max: today, min: '1950-01-01', required: true, value: done ? dayValue(item.lastWatchedAt) : today });
  return h('form', { class: 'watched-on', onsubmit: (e) => {
    e.preventDefault();
    const when = dayToIso(field.value);
    if (!done) { finish(item || base, { list, when, isNew: !item }); return; }
    const eps = Object.keys(item.watched).filter((k) => k[0] !== 's');
    change({ kind: 'date', key: item.key, when, eps });
    toast(`Watch date changed to ${date(when)}.`);
  } }, h('label', {}, h('span', {}, 'Watched on'), field),
  h('button', { class: done ? '' : 'primary' }, done ? 'Save date' : [icon('check'), 'Mark watched']));
}

function rating(item) {
  const rate = (n) => {
    const before = item.rating;
    change({ kind: 'rate', key: item.key, rating: n });
    toast(n ? `Rated ${n} out of 10.` : 'Rating removed.', { label: 'Undo', run: () => change({ kind: 'rate', key: item.key, rating: before }) });
  };
  return h('div', { class: 'rating', role: 'group', 'aria-label': 'My rating' },
    h('span', {}, 'My rating ', h('b', {}, item.rating ? `${item.rating}/10` : 'not rated')),
    h('div', { class: 'stars' }, Array.from({ length: 10 }, (_, i) => i + 1).map((n) => h('button', {
      class: n <= (item.rating || 0) ? 'on' : '', title: n === item.rating ? 'Remove rating' : `${n}/10`,
      'aria-label': `Rate ${n} out of 10`, 'aria-pressed': String(n === item.rating), onclick: () => rate(n === item.rating ? null : n),
    }, icon('star')))));
}

function episodeSection(base, item, list, error) {
  const head = (extra) => h('div', { class: 'section-head' }, h('h2', {}, 'Episodes'), extra);
  if (!list) {
    return h('section', {}, head(), h('p', { class: 'muted' }, error ? `Episode list unavailable. ${error.message}` : 'Loading episodes…'));
  }
  if (!list.length) return h('section', {}, head(), h('p', { class: 'muted' }, 'Simkl has no episode list for this title yet.'));

  const seasons = splitSeasons(list);
  const watched = item?.watched || {};
  const seen = (ep) => epKey(ep) in watched;
  const main = seasons.filter((s) => s.number > 0);
  let chosen = seasons.find((s) => s.number === picked.get(base.key))
    || main.find((s) => s.eps.some((e) => e.aired && !seen(e))) || main.at(-1) || seasons[0];
  const body = h('div', {});
  const act = (kind, eps) => mark(base, kind, eps, list, !item && { item: { ...base, status: 'watching', total: list.filter((e) => epKey(e)[0] !== 's').length } });

  function show(season) {
    const aired = season.eps.filter((e) => e.aired);
    const left = aired.filter((e) => !seen(e));
    body.replaceChildren(...[
      h('div', { class: 'season-line' },
        h('div', { class: 'cells', 'aria-hidden': 'true' }, season.eps.length <= 60
          ? season.eps.map((e) => h('i', { class: seen(e) ? 'on' : e.aired ? '' : 'later' }))
          : h('b', { vars: { '--p': pct(aired.length - left.length, season.eps.length) } })),
        h('p', { class: 'muted' }, `${aired.length - left.length} of ${season.eps.length} watched`,
          season.eps.length > aired.length ? ` · ${season.eps.length - aired.length} not aired yet` : '')),
      api.canWrite() && left.length > 1 && (seasons.length > 1 || !item) && h('button', { class: 'quiet', onclick: () => {
        const keys = left.map((e) => epKey(e));
        act('watch', keys);
        toast(`${plural(keys.length, 'episode')} marked watched.`, { label: 'Undo', run: () => mark(base, 'unwatch', keys, list) });
      } }, `Mark ${season.number ? 'this season’s' : 'these'} ${left.length} episodes watched`),
      h('ol', { class: 'episodes' }, season.eps.map((ep) => row(ep, season))),
    ].filter(Boolean));
  }

  function row(ep, season) {
    const key = epKey(ep); const on = seen(ep);
    const when = typeof watched[key] === 'string' ? date(watched[key]) : '';
    const name = key[0] === 's' ? `Special ${ep.episode}` : `Episode ${ep.episode}`;
    const generic = !ep.title || /^episode \d+$/i.test(ep.title);
    return h('li', { class: on ? 'on' : ep.aired ? '' : 'later' },
      art(ep.img, { kind: 'episodes', size: '_c', cls: 'still', fallback: String(ep.episode) }),
      h('div', { class: 'ep' },
        h('h3', {}, generic ? name : ep.title),
        h('p', { class: 'muted' }, [generic ? null : name, ep.aired ? date(ep.date) : ep.date ? `Airs ${date(ep.date)}` : 'Not aired yet', on && when && `watched ${when}`].filter(Boolean).join(' · ')),
        ep.description && h('details', {}, h('summary', {}, h('span', { class: 'clamp2' }, ep.description)))),
      (ep.aired || on) && h('button', {
        class: 'tick', disabled: !api.canWrite(), 'aria-pressed': String(on), 'aria-label': `${name} watched`,
        onclick: () => {
          if (on) return act('unwatch', [key]);
          const before = season.eps.filter((e) => e.aired && !seen(e) && key[0] !== 's' && epKey(e)[0] !== 's' && e.episode < ep.episode).map((e) => epKey(e));
          act('watch', [key]);
          if (before.length) toast(`${name} marked watched.`, { label: `Also mark ${plural(before.length, 'earlier one')}`, run: () => mark(base, 'watch', before, list) });
          return undefined;
        },
      }, icon('check')));
  }

  show(chosen);
  const pills = seasons.length > 1 && h('div', { class: 'season-pills', role: 'group', 'aria-label': 'Season' }, seasons.map((s) => {
    const done = s.eps.filter(seen).length;
    const label = s.number ? `Season ${s.number}` : 'Specials';
    return h('button', { 'aria-label': `${label}, ${done} of ${s.eps.length} watched`, 'aria-pressed': String(s === chosen), onclick: (e) => {
      picked.set(base.key, s.number); chosen = s; show(s);
      for (const b of pills.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    } }, h('span', {}, label), h('small', {}, `${done}/${s.eps.length}`), h('i', { vars: { '--p': pct(done, s.eps.length) } }));
  }));
  // Bring the open season into view without moving the page itself.
  if (pills) setTimeout(() => { const on = pills.querySelector('[aria-pressed=true]'); if (on) pills.scrollLeft = on.offsetLeft - 60; });
  return h('section', {}, head(), pills, body);
}

function related(kind, detail, group) {
  const have = new Set((group?.items || []).map((i) => i.id));
  const list = (detail?.relations || []).filter((r) => !have.has(r.ids.simkl));
  if (!list.length) return null;
  return h('section', {}, h('h2', {}, 'More from this story'), h('div', { class: 'row posters' }, list.map((r) => {
    const mine = state.items.get(itemKey(kind, r.ids.simkl));
    return poster(kind, r, [r.relation_type && r.relation_type[0].toUpperCase() + r.relation_type.slice(1), r.year].filter(Boolean).join(' · '),
      mine ? chip(mine.status, STATUSES[mine.status]) : chip('', 'Not in your library'));
  })));
}

function poster(kind, r, line, extra) {
  const id = r.ids.simkl || r.ids.simkl_id;
  const box = art(r.poster, { fallback: r.en_title || r.title });
  const known = r.ratings?.simkl?.rating || state.scores[itemKey(kind, id)];
  if (known) withScore(box, known); else { box.wanted = { kind, id }; onScreen.observe(box); }
  return h('a', { class: 'card', href: link(kind, id) }, box, h('h3', { class: 'clamp2' }, r.en_title || r.title),
    h('p', { class: 'muted' }, line), extra && h('div', { class: 'chips' }, extra));
}

/* ---------- Discover ---------- */

const ask = { mood: '', format: 'any' };
const recs = {}; // per kind: {key, found}

export function discoverView() {
  const kind = prefs.discover;
  const items = allItems(kind);
  const recBox = h('div', {}, h('p', { class: 'muted' }, 'Comparing your favourites with what other fans recommend…'));
  const trendBox = h('div', { class: 'row posters' });

  const seeds = pickSeeds(items);
  const key = seeds.map((s) => s.id).join();
  (async () => {
    if (!seeds.length) return recBox.replaceChildren(h('p', { class: 'muted' }, `Watch or rate a few ${KINDS[kind].many} and your picks will appear here.`));
    if (recs[kind]?.key !== key) {
      const found = new Map(); const queue = [...seeds]; let failure;
      await Promise.all([1, 2, 3].map(async () => {
        for (let s; (s = queue.shift());) await api.details(kind, s.id).then((d) => found.set(s.id, d), (e) => { failure = e; });
      }));
      if (!found.size && failure) return recBox.replaceChildren(h('p', { class: 'muted' }, failure.message));
      recs[kind] = { key, found };
    }
    const list = rankRecommendations(seeds, recs[kind].found, allItems(kind), kind);
    return recBox.replaceChildren(list.length ? h('div', { class: 'grid' }, list.map(({ item, because }) => poster(kind, item,
      `Because of ${because.slice(0, 2).join(' and ')}`, chip('', [kind === 'anime' && formatName({ type: item.anime_type }), item.year].filter(Boolean).join(', ')))))
      : h('p', { class: 'muted' }, 'You already track everything fans of your favourites suggest. Try the Claude prompt above.'));
  })();
  api.trending(kind).then((list) => trendBox.replaceChildren(...freshTrending(list, items).map((t) =>
    poster(kind, { ...t, en_title: t.title }, (t.genres || []).slice(0, 2).join(', '), kind === 'anime' && chip('', formatName({ type: t.anime_type }))))),
  (e) => trendBox.replaceChildren(h('p', { class: 'muted' }, e.message)));

  return [h('header', { class: 'top' }, h('h1', {}, 'Discover'),
    h('label', { class: 'select' }, h('span', { class: 'sr' }, 'Show me'), h('select', { 'aria-label': 'Show me', onchange: (e) => setPref('discover', e.target.value) },
      Object.entries(KINDS).map(([k, v]) => h('option', { value: k, selected: k === kind }, v.name))))), banner(), claudeBox(kind),
    h('section', {}, h('h2', {}, 'Picked from your ratings'), recBox),
    h('section', {}, h('h2', {}, 'Trending on Simkl this month'), trendBox)].filter(Boolean);
}

function claudeBox(kind) {
  const text = () => claudePrompt(groups(kind), { ...ask, kind });
  const out = h('textarea', { readonly: true, rows: 10, 'aria-label': 'Prompt for Claude' });
  const refreshText = () => { out.value = text(); };
  refreshText();
  const copy = async () => {
    try { await navigator.clipboard.writeText(text()); toast('Prompt copied. Paste it into Claude.'); } catch {
      preview.open = true; out.focus(); out.select(); toast('Copying was blocked. The prompt is selected, so copy it by hand.');
    }
  };
  const preview = h('details', {}, h('summary', {}, 'See the prompt'), out);
  return h('section', { class: 'panel' }, h('h2', {}, `Ask Claude for ${KINDS[kind].many}`),
    h('p', { class: 'muted' }, 'Builds a prompt from what you finished, rated and dropped.'),
    h('div', { class: 'ask' },
      h('label', {}, 'In the mood for (optional)', h('input', { value: ask.mood, placeholder: 'something short and funny', oninput: (e) => { ask.mood = e.target.value; refreshText(); } })),
      kind === 'anime' && h('label', {}, 'Format', h('select', { onchange: (e) => { ask.format = e.target.value; refreshText(); } },
        [['any', 'Anything'], ['series', 'Series'], ['movie', 'Movies']].map(([v, t]) => h('option', { value: v, selected: ask.format === v }, t))))),
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: copy }, 'Copy prompt'),
      external('https://claude.ai/new', { class: 'button' }, 'Open Claude')), preview);
}

/* ---------- Settings ---------- */

export function settingsView() {
  const items = allItems();
  // A sync finishing must not wipe a half-typed client ID or the sign-in code.
  if (!api.signedIn()) document.getElementById('view').dataset.live = 'self';
  return [h('header', { class: 'top' }, h('h1', {}, 'Settings')), api.signedIn() && banner(),
    h('section', { class: 'panel' }, h('h2', {}, 'Simkl account'),
      db.demo ? [h('p', {}, 'Sample data is on. Changes here are not saved.'), h('button', { class: 'primary', onclick: leaveDemo }, 'Use my account')]
        : api.signedIn() ? [
          h('p', {}, state.syncedAt ? `Last synced ${new Date(state.syncedAt).toLocaleString()}.` : 'Not synced yet.',
            state.outbox.length ? ` ${plural(state.outbox.length, 'change')} waiting to be sent.` : ''),
          !api.canWrite() && h('p', { class: 'error' }, 'This sign-in is read-only, so you can’t mark episodes. Sign out and connect again to fix it.'),
          h('div', { class: 'actions' },
            h('button', { class: 'primary', disabled: state.syncing, onclick: () => sync() }, state.syncing ? 'Syncing…' : 'Sync now'),
            h('button', { disabled: state.syncing, onclick: () => sync({ full: true }) }, 'Download everything again'),
            h('button', { onclick: async () => {
              const waiting = state.outbox.length ? ` ${plural(state.outbox.length, 'unsent change')} will be lost.` : '';
              if (!confirm(`Sign out and remove your library from this device?${waiting} Your Simkl account isn’t affected.`)) return;
              await api.signOut(); await reset(); location.hash = '';
            } }, 'Sign out'))]
          : signIn()),
    items.length ? h('section', { class: 'panel' }, h('h2', {}, 'Your library'),
      Object.entries(KINDS).map(([kind, { name }]) => {
        const mine = items.filter((i) => i.kind === kind);
        const seen = mine.reduce((n, i) => n + watchedCount(i), 0);
        return h('p', {}, h('b', {}, `${name}: `), `${plural(mine.length, 'title')}, ${kind === 'movie' ? `${seen} watched` : `${plural(seen, 'episode')} watched`}.`);
      })) : null,
    h('section', { class: 'panel' }, h('h2', {}, 'Specials'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: prefs.ignoreSpecials, onchange: (e) => setPref('ignoreSpecials', e.target.checked) }), 'Ignore specials and OVAs'),
      h('p', { class: 'muted' }, 'Marking a whole anime as watched skips its specials, and they don’t count towards a show’s status or progress. You can still mark them one by one.')),
    h('section', { class: 'panel' }, h('h2', {}, 'About'),
      h('p', {}, 'Library, artwork and episode data come from ', external('https://simkl.com', {}, 'Simkl'),
        '. Your sign-in and library are stored only on this device.'),
      h('p', {}, 'On a keyboard, press Esc to go back to your library.')),
  ].filter(Boolean);
}
