/**
 * État par onglet : ce qui a été bloqué sur la page en cours. Gardé dans storage.session, donc effacé
 * à la fermeture du navigateur, et conservé quand Chrome endort le service worker.
 */
import { hostOf, siteOf } from '../core/hosts.js';
import { activeLists } from '../core/settings.js';
import { hosts } from './data.js';
import { record } from './stats.js';
import { settings } from './store.js';

const MAX_ITEMS = 120;
let tabs = null;
let loading = null;
let timer = 0;

async function ready() {
  if (tabs) return tabs;
  loading ??= chrome.storage.session.get('tabs').then((r) => { tabs = r.tabs ?? {}; });
  await loading;
  return tabs;
}

function save() {
  timer ||= setTimeout(() => { timer = 0; chrome.storage.session.set({ tabs }); }, 250);
}

const blank = (host = '') => ({ host, counts: {}, items: {}, notes: {} });

export async function openPage(tabId, host) {
  await ready();
  tabs[tabId] = blank(host);
  save();
  badge(tabId);
}

export async function closeTab(tabId) {
  await ready();
  delete tabs[tabId];
  save();
}

export async function tabState(tabId) {
  await ready();
  return tabs[tabId] ?? blank();
}

export async function note(tabId, patch) {
  await ready();
  const t = (tabs[tabId] ??= blank());
  t.notes = { ...t.notes, ...patch };
  save();
}

/**
 * Catégorie d'une requête refusée. Le navigateur n'indique pas quelle règle a agi : on retrouve la
 * liste par le domaine, puis, à défaut, par la nature de la requête.
 */
export async function classify(url, type, s) {
  const host = hostOf(url);
  const lists = activeLists(s);
  const inModule = async (module, field) => {
    for (const l of lists) if (l.module === module && (await hosts(l.id))[field].has(host)) return true;
    return false;
  };
  for (const [module, field] of [['threats', 'exact'], ['ads', 'exact'], ['trackers', 'exact'], ['trackers', 'soft'], ['ads', 'soft']]) {
    if (await inModule(module, field)) return module;
  }
  return type === 'ping' || /track|analytic|telemetr|metric|pixel|beacon|collect|stat[s_./-]|\blog/i.test(url) ? 'trackers' : 'ads';
}

export async function blocked({ url, type, tabId }, category, { incognito = false } = {}) {
  await ready();
  const s = await settings();
  const domain = siteOf(hostOf(url));
  if (s.stats) await record(category, incognito ? '' : domain);
  if (tabId < 0) return;
  const t = (tabs[tabId] ??= blank());
  t.counts[category] = (t.counts[category] ?? 0) + 1;
  const full = hostOf(url);
  if (t.items[full]) t.items[full].n++;
  else if (Object.keys(t.items).length < MAX_ITEMS) t.items[full] = { category, type, n: 1 };
  save();
  badge(tabId);
}

const badgeTimers = new Map();
export function badge(tabId) {
  if (badgeTimers.has(tabId)) return;
  badgeTimers.set(tabId, setTimeout(async () => {
    badgeTimers.delete(tabId);
    const s = await settings();
    const c = tabs[tabId]?.counts ?? {};
    const n = (c.ads ?? 0) + (c.trackers ?? 0) + (c.threats ?? 0) + (c.popups ?? 0);
    const text = !s.badge || !s.enabled || !n ? '' : n > 999 ? '999+' : String(n);
    chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  }, 200));
}
