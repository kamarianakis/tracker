/** h('button', {class, onclick}, ...children). Text is always inserted as text, never as HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false));
  return el;
}

const PATHS = {
  anime: 'M4 5h4v14H4zM10 5h4v14h-4zM16.5 5.6l3.6-.9 2.4 13.5-3.6.9z',
  tv: 'M4 8h16v11H4zM8 3.5L12 8l4-4.5',
  movie: 'M4 5h16v14H4zM8.5 5v14M15.5 5v14M4 9.7h4.5M4 14.3h4.5M15.5 9.7H20M15.5 14.3H20',
  discover: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  back: 'M15 5l-7 7 7 7', check: 'M5 12.5l4.5 4.5L19 7.5', sync: 'M20 11a8 8 0 0 0-14.3-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4L20 15M20 20v-5h-5',
  plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', PATHS[name]); svg.append(p);
  return svg;
}

const IMG = 'https://wsrv.nl/?url=https://simkl.in';
/** An image with a readable stand-in for titles or episodes that have no artwork. */
export function art(path, { kind = 'posters', size = '_m', fallback = '', cls = '', eager = false } = {}) {
  const box = h('div', { class: `art ${cls}` });
  const stand = () => {
    if (kind === 'fanart') { box.remove(); return; }
    box.querySelector('img')?.remove(); // leave the rating badge in place
    box.prepend(h('span', { class: 'art-text', 'aria-hidden': 'true' }, fallback));
  };
  if (!path) stand();
  else {
    box.append(h('img', {
      src: `${IMG}/${kind}/${path}${size}.webp&q=90`, alt: '', crossorigin: 'anonymous', decoding: 'async',
      loading: eager ? 'eager' : 'lazy', onerror: stand,
    }));
  }
  return box;
}

let timer;
export function toast(message, action) {
  const el = document.getElementById('toast');
  clearTimeout(timer);
  const close = () => el.replaceChildren();
  el.replaceChildren(h('div', { class: 'toast' }, h('span', {}, message),
    action && h('button', { onclick: () => { close(); action.run(); } }, action.label)));
  timer = setTimeout(close, action ? 7000 : 3500);
}

export const date = (iso) => {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
/** "2026-12-31" in local time, the format date fields use. Simkl stores 1970 for "a long time ago". */
export function dayValue(iso) {
  const d = new Date(iso);
  return iso && d.getFullYear() > 1970 ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
}
/** Today means right now; any other day is saved as midday, so time zones can't shift it. */
export const dayToIso = (day) => (day === dayValue(Date.now()) ? new Date() : new Date(`${day}T12:00:00`)).toISOString();

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
