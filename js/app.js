import { signedIn, setMock } from './api.js';
import { KINDS } from './model.js';
import * as db from './db.js';
import { h, icon } from './dom.js';
import { load, onChange, prefs, setPref, state, sync } from './store.js';
import { clearFilters, discoverView, libraryView, settingsView, titleView, welcomeView } from './views.js';

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const TABS = [...Object.entries(KINDS).map(([kind, { name }]) => [kind, name, kind]), ['discover', 'Discover', 'discover'], ['settings', 'Settings', 'settings']];
const scrolls = new Map();
let current = null;

const route = () => location.hash.replace(/^#\/?/, '');

function render() {
  if (!state.ready) return;
  const path = route();
  const [page, arg] = path.split('/');
  if (page === 'title') { location.replace(`#/anime/${arg}`); return; } // links from the anime-only version
  if (!KINDS[page] && !['discover', 'settings'].includes(page)) { location.replace(`#/${KINDS[prefs.tab] ? prefs.tab : 'anime'}`); return; }
  if (KINDS[page] && prefs.tab !== page) setPref('tab', page);
  // Someone whose session ended keeps their saved library; the banner offers sign-in.
  const welcome = !signedIn() && !state.items.size;
  const key = welcome ? 'welcome' : path;
  const moved = key !== current;
  if (moved && current !== null) scrolls.set(current, scrollY);
  const keep = moved ? scrolls.get(key) || 0 : scrollY;

  if (moved || view.dataset.live !== 'self') {
    delete view.dataset.live;
    const make = welcome ? welcomeView : arg ? () => titleView(page, Number(arg)) : page === 'discover' ? discoverView
      : page === 'settings' ? settingsView : () => libraryView(page);
    current = key;
    const focused = !moved && view.contains(document.activeElement) ? document.activeElement : null;
    const find = focused && (focused.type === 'search' ? 'input[type=search]' : focused.getAttribute('aria-label') && `[aria-label="${CSS.escape(focused.getAttribute('aria-label'))}"]`);
    view.replaceChildren(...[make()].flat());
    if (find) view.querySelector(find)?.focus({ preventScroll: true });
    // Forward navigation starts at the top; library remembers its place.
    scrollTo(0, arg && moved ? 0 : keep);
    if (moved) view.focus({ preventScroll: true });
  }
  tabs.hidden = welcome;
  tabs.replaceChildren(...TABS.map(([to, label, i]) => h('a', {
    href: `#/${to}`, 'aria-current': page === to && 'page',
  }, icon(i), h('span', {}, label))));
}

let queued = false;
onChange(() => {
  if (queued) return;
  queued = true;
  setTimeout(() => { queued = false; render(); }); // not an animation frame: those pause in hidden windows
});
addEventListener('hashchange', render);

// Esc: leave the field you're typing in, then go to the library, then clear its filters.
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.activeElement?.matches('input, textarea, select')) { document.activeElement.blur(); return; }
  if (route() !== prefs.tab) location.hash = `#/${prefs.tab}`;
  else if (clearFilters(prefs.tab)) render();
});

const STALE = 15 * 60e3;
const syncIfStale = () => { if (signedIn() && navigator.onLine && Date.now() - state.syncedAt > STALE) sync(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncIfStale(); });
addEventListener('online', () => { if (signedIn() && (state.outbox.length || state.error)) sync(); });

if (db.demo) setMock((await import('./demo.js')).mock);
await load();
render();
if (signedIn() && (state.outbox.length || Date.now() - state.syncedAt > 2 * 60e3)) sync();
if ('serviceWorker' in navigator && !db.demo) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
