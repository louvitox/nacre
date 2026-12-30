/**
 * Accès aux données compilées.
 *
 * Chaque liste a jusqu'à cinq parties : `rules`, `cosmetic`, `scriptlets`, `hosts`, `popups`.
 * Elles viennent du paquet, ou d'IndexedDB si une mise à jour plus récente a été acceptée.
 */
import { HostSet } from '../core/hosts.js';

const STORE = 'parts';
const cache = new Map();
let updates = null;

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('nacre', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(r?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    d.close();
  }
}

/** Métadonnées des mises à jour : `{ id: { at, version, … } }`. Ignorées si le paquet a changé depuis. */
export async function getUpdates() {
  if (updates) return updates;
  const { updates: stored = {} } = await chrome.storage.local.get('updates');
  const app = chrome.runtime.getManifest().version;
  updates = Object.fromEntries(Object.entries(stored).filter(([, u]) => u.app === app));
  return updates;
}

async function setUpdates(next) {
  updates = next;
  await chrome.storage.local.set({ updates: next });
}

export async function savePart(id, parts, meta) {
  const all = await getUpdates();
  if (parts) {
    await tx('readwrite', (s) => { for (const [k, v] of Object.entries(parts)) s.put(v, `${id}:${k}`); });
    for (const k of Object.keys(parts)) cache.delete(`${id}:${k}`);
  }
  await setUpdates({ ...all, [id]: { ...all[id], ...meta, app: chrome.runtime.getManifest().version } });
}

export async function clearUpdates() {
  await tx('readwrite', (s) => s.clear());
  cache.clear();
  await setUpdates({});
}

const packaged = async (path) => (await fetch(chrome.runtime.getURL(path))).json();
export const packagedRules = (id) => packaged(`rules/${id}.json`);
export const manifestOfLists = () => load('_', 'index', () => packaged('data/index.json'));

function load(id, part, read) {
  const key = `${id}:${part}`;
  if (!cache.has(key)) {
    const p = read();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return cache.get(key);
}

async function read(id, part) {
  if ((await getUpdates())[id]?.stored) {
    try {
      const v = await tx('readonly', (s) => s.get(`${id}:${part}`));
      if (v) return v;
    } catch { /* base évincée par le navigateur : le paquet prend le relais */ }
  }
  return packaged(`data/${id}.${part}.json`);
}

export const ruleDelta = async (id) => ((await getUpdates())[id]?.stored ? tx('readonly', (s) => s.get(`${id}:delta`)) : null);
export const scriptlets = (id) => load(id, 'scriptlets', () => read(id, 'scriptlets'));

export const hosts = (id) => load(id, 'hosts', async () => {
  const h = await read(id, 'hosts');
  return { exact: new HostSet(Float64Array.from(h.exact)), soft: new HostSet(Float64Array.from(h.soft)) };
});

export const popups = (id) => load(id, 'popups', async () => {
  const p = await read(id, 'popups');
  return { block: new HostSet(Float64Array.from(p.block)), allow: new HostSet(Float64Array.from(p.allow)) };
});

export const cosmetic = (id) => load(id, 'cosmetic', async () => indexCosmetic(await read(id, 'cosmetic')));

/** Prépare un index interrogeable à partir de la forme compacte. */
export function indexCosmetic(c) {
  const keyed = new Map();
  for (const [token, sel] of c.keyed) keyed.has(token) ? keyed.get(token).push(sel) : keyed.set(token, [sel]);
  return {
    simple: new Set(c.simple ? c.simple.split(' ') : []),
    keyed,
    always: c.always,
    sel: c.sel,
    hosts: new Map(Object.entries(c.hosts)),
    not: new Map(Object.entries(c.not)),
    noGeneric: c.noGeneric,
    noSpecific: c.noSpecific,
  };
}
