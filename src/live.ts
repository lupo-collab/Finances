// Live data from the Net Worth Tracker (browser only): Google sign-in with a read-only scope,
// the Sheets API read, and an encrypted copy of the last read on this device.
// Nothing here logs or sends the figures anywhere: the sheet is read from Google straight into memory.
import { fromB64, toB64 } from './lib/crypto';
import type { Cell, TrackerRaw } from './lib/tracker';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const API = 'https://sheets.googleapis.com/v4/spreadsheets/';
const CLIENT_KEY = 'lf-google-client-id';
const SHEET_KEY = 'lf-tracker-sheet-id';

let token: { value: string; exp: number } | null = null;
let cancelPending: (() => void) | null = null;

/** Stops waiting for the sign-in pop-up (e.g. Google showed an error there and the window was closed). */
export const cancelSignIn = () => cancelPending?.();

const ls = {
  get(k: string) {
    try {
      return localStorage.getItem(k) ?? '';
    } catch {
      return '';
    }
  },
  set(k: string, v: string) {
    try {
      if (v) localStorage.setItem(k, v);
      else localStorage.removeItem(k);
    } catch {
      /* storage blocked: the value lasts for this page only */
    }
  },
};

/** Drops spaces and invisible characters a copy-paste can carry: Google answers invalid_client for any of them. */
export const cleanClientId = (s: string | undefined) => (s ?? '').replace(/[\s\u00ad\u180e\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g, '');
/** The Google OAuth client id (public by design): set on this device, else from the data file. */
export const googleClientId = (fromData?: string) => cleanClientId(ls.get(CLIENT_KEY)) || cleanClientId(fromData);
export const setGoogleClientId = (id: string) => ls.set(CLIENT_KEY, cleanClientId(id));
/** The tracker's spreadsheet id: set on this device, else from the data file. */
export const trackerSheetId = (fromData?: string) => ls.get(SHEET_KEY).trim() || fromData || '';
export const setTrackerSheetId = (id: string) => ls.set(SHEET_KEY, sheetIdFrom(id));

/** Accepts a full Google Sheets link or a bare id. */
export function sheetIdFrom(s: string): string {
  const m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  return (m ? m[1] : s).trim();
}

/** The callback page Google redirects to; it must be registered on the OAuth client exactly. */
export const redirectUri = () => new URL('oauth.html', location.href.split('#')[0]).href;

export class AuthError extends Error {}

/** Opens Google's sign-in in a pop-up and resolves with an access token (read-only Sheets scope). */
export function signIn(clientId: string): Promise<string> {
  if (token && token.exp > Date.now() + 60_000) return Promise.resolve(token.value);
  const state = toB64(crypto.getRandomValues(new Uint8Array(18))).replace(/[^A-Za-z0-9]/g, '');
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state, include_granted_scopes: 'true' }).toString();
  const popup = window.open(u.href, 'lf-google-signin', 'popup,width=480,height=680');
  if (!popup) return Promise.reject(new Error('The Google sign-in window was blocked. Allow pop-ups for this site, then press Refresh again.'));
  return new Promise((resolve, reject) => {
    // Google's pages cut window.opener, so the callback page answers on a same-origin BroadcastChannel
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel('lf-oauth') : null;
    const finish = (fn: () => void) => {
      cancelPending = null;
      window.clearTimeout(timer);
      bc?.close();
      window.removeEventListener('message', onMessage);
      fn();
    };
    const handle = (m: unknown) => {
      const x = m as { type?: string; state?: string; token?: string | null; expiresIn?: number; error?: string | null };
      if (!x || x.type !== 'lf-oauth' || x.state !== state) return;
      if (x.error || !x.token)
        finish(() => reject(new AuthError(x.error === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${x.error ?? 'no token'}).`)));
      else {
        token = { value: x.token, exp: Date.now() + (x.expiresIn || 3600) * 1000 };
        finish(() => resolve(x.token as string));
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin === location.origin) handle(e.data);
    };
    if (bc) bc.onmessage = (e) => handle(e.data);
    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => finish(() => reject(new AuthError('Google sign-in timed out. Press Refresh to try again.'))), 180_000);
    cancelPending = () => finish(() => reject(new AuthError('Google sign-in was cancelled.')));
  });
}

export const signOut = () => {
  token = null;
};

async function getJSON(url: string, tok: string): Promise<unknown> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${tok}` }, cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (r.status === 401) {
    token = null;
    throw new AuthError('Google sign-in expired.');
  }
  if (!r.ok) {
    let why = '';
    try {
      why = ((await r.json()) as { error?: { message?: string } }).error?.message ?? '';
    } catch {
      /* no body */
    }
    if (r.status === 403) throw new Error(`Google refused access to the tracker (403). Sign in with the account that owns it, and check that the Google Sheets API is enabled for the OAuth client's project. ${why}`);
    if (r.status === 404) throw new Error('Tracker not found (404): check the spreadsheet id on the Data page.');
    throw new Error(`Google Sheets error ${r.status}. ${why}`);
  }
  return r.json();
}

/** Reads every tab of the tracker as unformatted values (numbers as numbers, dates as serial days). */
export async function fetchTracker(sheetId: string, tok: string): Promise<TrackerRaw> {
  const id = encodeURIComponent(sheetId);
  const meta = (await getJSON(`${API}${id}?fields=properties.title,sheets.properties.title`, tok)) as {
    properties?: { title?: string };
    sheets?: { properties?: { title?: string } }[];
  };
  const titles = (meta.sheets ?? []).map((s) => s.properties?.title ?? '').filter(Boolean);
  if (!titles.length) throw new Error('The tracker has no tabs.');
  const q = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' });
  for (const t of titles) q.append('ranges', `'${t.replace(/'/g, "''")}'`);
  const vals = (await getJSON(`${API}${id}/values:batchGet?${q.toString()}`, tok)) as { valueRanges?: { values?: Cell[][] }[] };
  const tabs: Record<string, Cell[][]> = {};
  titles.forEach((t, i) => (tabs[t] = vals.valueRanges?.[i]?.values ?? []));
  return { sheetId, title: meta.properties?.title, fetchedAt: new Date().toISOString(), tabs };
}

// ---- Encrypted copy of the last read, so a reload shows it without signing in again ----
const DB = 'lf-live';
const STORE = 'kv';
const ID = 'tracker';
interface Saved {
  salt: string;
  iv: string;
  ct: string;
}

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const q = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      d.close();
      res(q.result);
    };
    t.onerror = t.onabort = () => {
      d.close();
      rej(t.error ?? q.error);
    };
  });
}

/** Encrypts the read with the session key (AES-GCM, fresh IV) and keeps it on this device. */
export async function saveLive(raw: TrackerRaw, key: CryptoKey, salt: string): Promise<boolean> {
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(raw))));
    await tx('readwrite', (s) => s.put({ salt, iv: toB64(iv), ct: toB64(ct) } satisfies Saved, ID));
    return true;
  } catch {
    return false; // e.g. an older remembered key that can only decrypt
  }
}

/** The last read, if it was saved under this data file's key. */
export async function loadLive(key: CryptoKey, salt: string): Promise<TrackerRaw | null> {
  try {
    const s = (await tx('readonly', (st) => st.get(ID))) as Saved | undefined;
    if (!s || s.salt !== salt) return null;
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(s.iv) }, key, fromB64(s.ct));
    return JSON.parse(new TextDecoder().decode(pt)) as TrackerRaw;
  } catch {
    return null;
  }
}

export async function clearLive() {
  try {
    await tx('readwrite', (s) => s.delete(ID));
  } catch {
    /* nothing saved */
  }
}
