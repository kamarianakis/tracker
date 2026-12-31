import { CONFIG } from './config.js';
import * as db from './db.js';

const API = 'https://api.simkl.com';
const SCOPE = 'media:read media:write';
const AUTH_KEY = 'simkl-auth';
const DEVICE_KEY = 'simkl-device';
const DAY = 86400e3;

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

let mock = null;
export const setMock = (fn) => { mock = fn; };

export const clientId = () => CONFIG.clientId || localStorage.getItem('simkl-client-id') || '';
export const setClientId = (id) => localStorage.setItem('simkl-client-id', id.trim());

const readAuth = () => JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
export const signedIn = () => db.demo || !!readAuth();
export const canWrite = () => db.demo || (readAuth()?.scope || '').includes('media:write');

function saveAuth(t) {
  const prev = readAuth();
  localStorage.setItem(AUTH_KEY, JSON.stringify({
    access: t.access_token,
    refresh: t.refresh_token || prev?.refresh,
    scope: t.scope || prev?.scope || '',
    expires: Date.now() + (t.expires_in || 604800) * 1000,
  }));
}

function url(base, path, params = {}) {
  const u = new URL(base + path);
  for (const [k, v] of Object.entries({
    ...params, client_id: clientId(), 'app-name': CONFIG.appName, 'app-version': CONFIG.appVersion,
  })) u.searchParams.set(k, v);
  return u;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(u, init, tries = 3) {
  for (let i = 0; ; i++) {
    let res;
    try { res = await fetch(u, init); } catch { throw new ApiError('Can’t reach Simkl. Check your connection.', 0, 'offline'); }
    if (res.ok) return res.status === 204 ? null : res.json();
    const retryAfter = Number(res.headers.get('Retry-After')) || 0;
    if ([429, 500, 502, 503].includes(res.status) && i < tries - 1 && retryAfter <= 10) {
      await wait(Math.max(retryAfter * 1000, 1000 * 2 ** i));
      continue;
    }
    const body = await res.json().catch(() => ({}));
    const message = res.status === 429 ? 'Simkl’s request limit was reached. Try again later.'
      : body.message || body.error_description || body.error || `Simkl returned an error (${res.status}).`;
    throw new ApiError(message, res.status, body.error);
  }
}

const form = (path, fields) => request(API + path, {
  method: 'POST', body: new URLSearchParams({ client_id: clientId(), ...fields }),
}, 1);

/* ---------- Sign-in: OAuth device flow. No redirect, so it also works inside
   an iPhone home-screen app, where redirect logins get lost. ---------- */

export function pendingDevice() {
  const d = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null');
  return d && d.deadline > Date.now() ? d : null;
}

export async function startDevice() {
  const d = await form('/oauth2/device', { scope: SCOPE });
  const device = { ...d, interval: d.interval || 5, deadline: Date.now() + (d.expires_in || 900) * 1000 };
  localStorage.setItem(DEVICE_KEY, JSON.stringify(device));
  return device;
}

export const cancelDevice = () => localStorage.removeItem(DEVICE_KEY);

/** Polls until approved. Resolves true when signed in, false when cancelled or expired. */
export async function pollDevice(device, signal) {
  let interval = device.interval;
  while (Date.now() < device.deadline) {
    await wait(interval * 1000);
    if (signal.aborted) return false;
    try {
      saveAuth(await form('/oauth2/token', {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: device.device_code,
      }));
      cancelDevice();
      return true;
    } catch (e) {
      if (e.code === 'slow_down') interval += 5;
      else if (e.code === 'expired_token') break;
      // iOS drops requests while the app is in the background: keep polling.
      else if (e.code !== 'authorization_pending' && e.status !== 0 && e.status < 500) { cancelDevice(); throw e; }
    }
  }
  cancelDevice();
  return false;
}

async function refresh(staleToken) {
  const work = async () => {
    const auth = readAuth();
    if (!auth) throw new ApiError('Sign in to Simkl again.', 401, 'signed_out');
    // Another tab may already have refreshed. Refreshing twice would cancel its token.
    if (auth.access !== staleToken) return auth.access;
    try {
      const t = await form('/oauth2/token', { grant_type: 'refresh_token', refresh_token: auth.refresh });
      saveAuth(t);
      return t.access_token;
    } catch (e) {
      if (e.status === 400 || e.status === 401) {
        localStorage.removeItem(AUTH_KEY);
        throw new ApiError('Your Simkl session ended. Sign in again.', 401, 'signed_out');
      }
      throw e;
    }
  };
  return navigator.locks ? navigator.locks.request('simkl-refresh', work) : work();
}

export async function signOut() {
  const auth = readAuth();
  localStorage.removeItem(AUTH_KEY);
  cancelDevice();
  if (auth) await form('/oauth2/revoke', { token: auth.refresh }).catch(() => {});
}

/** Calls that read or change the user's own data. */
export async function authed(path, { params, body } = {}) {
  if (mock) return mock(path, { params, body });
  const auth = readAuth();
  if (!auth) throw new ApiError('Sign in to Simkl again.', 401, 'signed_out');
  let token = auth.expires - Date.now() < DAY ? await refresh(auth.access) : auth.access;
  const send = () => request(url(API, path, params), {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  try { return await send(); } catch (e) {
    if (e.status !== 401) throw e;
    token = await refresh(token);
    return send();
  }
}

/* ---------- Public catalog, cached on the device. No user token is sent:
   Simkl serves these from its CDN and asks apps to leave it off. ---------- */

const inflight = new Map();
async function cached(key, ttl, load) {
  const hit = await db.get(key).catch(() => null);
  if (hit && Date.now() - hit.at < ttl(hit.data)) return hit.data;
  if (!inflight.has(key)) {
    inflight.set(key, load().then(async (data) => {
      await db.set(key, { at: Date.now(), data }).catch(() => {});
      return data;
    }).finally(() => inflight.delete(key)));
  }
  try { return await inflight.get(key); } catch (e) {
    if (hit) return hit.data;
    throw e;
  }
}

const catalog = (path) => mock ? mock(path, {}) : request(url(API, path));

const PATHS = { anime: '/anime', tv: '/tv', movie: '/movies' };
const settled = (d) => d?.status === 'ended' || (d?.type === 'movie' && Date.parse(d.released) < Date.now());

export const details = (kind, id) => cached(`detail:${kind}:${id}`, (d) => settled(d) ? 7 * DAY : DAY / 2,
  async () => {
    const d = await catalog(`${PATHS[kind]}/${id}`);
    if (!d?.ids) throw new ApiError('Simkl has no details for this title.', 404);
    return d;
  });

export const episodes = (kind, id) => cached(`episodes:${kind}:${id}`,
  (list) => list?.length && list.every((e) => e.aired) ? 3 * DAY : DAY / 4,
  async () => {
    const list = await catalog(`${PATHS[kind]}/episodes/${id}`);
    if (!Array.isArray(list)) return [];
    // Anime is numbered straight through; a season here would only confuse the episode keys.
    return kind === 'anime' ? list.map((e) => (e.type === 'special' || e.season === 0 ? e : { ...e, season: undefined })) : list;
  });

export const trending = (kind) => cached(`trending:${kind}`, () => DAY / 2, () => mock
  ? mock(`/trending/${kind}`, {})
  : request(url('https://data.simkl.in', `/discover/trending${PATHS[kind]}/month_100.json`)));
