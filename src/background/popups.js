/**
 * Anti-popup. Chrome bloque déjà les fenêtres ouvertes sans clic ; ce module ferme celles qui
 * profitent d'un clic pour mener vers un domaine publicitaire ou dangereux.
 */
import { hostOf, siteOf } from '../core/hosts.js';
import { activeLists, siteAllows } from '../core/settings.js';
import { hosts, popups } from './data.js';
import { settings } from './store.js';
import { blocked } from './tabs.js';

/** Onglets récemment ouverts par une page : une régie redirige souvent avant d'arriver à destination. */
const watched = new Map();
const WATCH_MS = 6000;

export async function isPopupHost(s, host) {
  const lists = activeLists(s);
  for (const l of lists) if ((await popups(l.id)).allow.has(host)) return false;
  for (const l of lists) {
    if ((await popups(l.id)).block.has(host)) return true;
    if ((l.module === 'ads' || l.module === 'threats') && (await hosts(l.id)).exact.has(host)) return true;
  }
  return false;
}

async function check(tabId, url) {
  const w = watched.get(tabId);
  const host = hostOf(url);
  if (!w || !/^https?:/.test(url) || !host || siteOf(host) === siteOf(w.from)) return;
  const s = await settings();
  if (!s.modules.popups || !siteAllows(s, w.from, 'popups') || !(await isPopupHost(s, host))) return;
  // Création et navigation arrivent presque ensemble : seule la première des deux ferme et compte.
  if (!watched.delete(tabId)) return;
  await chrome.tabs.remove(tabId).catch(() => {});
  await blocked({ url, type: 'popup', tabId: w.source }, 'popups', { incognito: w.incognito });
}

export async function onCreatedTarget({ sourceTabId, tabId, url }) {
  const source = await chrome.tabs.get(sourceTabId).catch(() => null);
  const from = hostOf(source?.url ?? '');
  if (!from) return;
  watched.set(tabId, { source: sourceTabId, from, incognito: source.incognito });
  setTimeout(() => watched.delete(tabId), WATCH_MS);
  await check(tabId, url);
}

export const onNavigate = ({ tabId, frameId, url }) => (frameId === 0 && watched.has(tabId) ? check(tabId, url) : undefined);
