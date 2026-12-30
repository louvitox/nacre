/**
 * Point d'entrée du service worker : branche les événements du navigateur sur les modules.
 * Les écouteurs sont posés de façon synchrone, condition pour que Chrome réveille le worker.
 */
import { LISTS } from '../core/catalog.js';
import { hostOf } from '../core/hosts.js';
import { nextExpiry, siteAllows } from '../core/settings.js';
import { inspectHost } from '../core/suspicious.js';
import { injectScriptlets } from './cosmetics.js';
import { clearUpdates } from './data.js';
import { applyEngine } from './engine.js';
import { text } from './i18n.js';
import { handleMessage } from './messages.js';
import { onCreatedTarget, onNavigate } from './popups.js';
import { record } from './stats.js';
import { onSettings, settings, updateSettings } from './store.js';
import { blocked, classify, closeTab, note, openPage } from './tabs.js';
import { updateLists } from './updater.js';

const URLS = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };

// ---------- Cycle de vie ----------
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    // Seule « configuration » à l'installation : activer la liste de la langue du navigateur.
    const langs = await chrome.i18n.getAcceptLanguages();
    await updateSettings((s) => {
      for (const l of LISTS) if (l.lang && langs.some((x) => x.toLowerCase().startsWith(l.lang))) s.lists[l.id] = true;
      return s;
    });
  }
  if (reason === 'update') await clearUpdates();
  await boot();
  await protectOpenTabs();
});
chrome.runtime.onStartup.addListener(boot);

/** Extension réactivée à la main : aucun événement ne le signale, mais la mémoire de session a disparu. */
chrome.storage.session.get('booted').then(({ booted }) => { if (!booted) boot(); });

async function boot() {
  await chrome.storage.session.set({ booted: true });
  const s = await updateSettings((x) => x);
  await chrome.alarms.create('lists', { periodInMinutes: 360, delayInMinutes: 5 });
  await armExpiry(s);
  await applyEngine(s);
  paint(s);
}

/** Les pages déjà ouvertes profitent du masquage sans rechargement. */
async function protectOpenTabs() {
  const s = await settings();
  for (const t of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
    if (!t.discarded && siteAllows(s, hostOf(t.url), 'cosmetic')) {
      chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['content/content.js'] }).catch(() => {});
    }
  }
}

const armExpiry = async (s) => {
  const at = nextExpiry(s);
  if (at) await chrome.alarms.create('expiry', { when: at });
  else await chrome.alarms.clear('expiry');
};

chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name === 'expiry') return void (await updateSettings((s) => s));
  const s = await settings();
  if (name !== 'lists' || !s.autoUpdate || !s.enabled) return undefined;
  const results = Object.entries(await updateLists());
  const failed = results.filter(([, r]) => r === 'error').length;
  if (failed && s.notifications.updates) await notify('update', 'notifUpdateTitle', (t) => t.count('notifUpdateBody', failed));
  return undefined;
});

/** L'icône s'estompe quand la protection est coupée. */
function paint(s) {
  const set = s.enabled ? 'on' : 'off';
  chrome.action.setIcon({ path: Object.fromEntries([16, 32, 48].map((n) => [n, `/icons/${set}-${n}.png`])) });
  chrome.action.setBadgeBackgroundColor({ color: '#3a3a3c' });
  chrome.action.setBadgeTextColor({ color: '#ffffff' });
}

onSettings(async (s) => {
  await armExpiry(s);
  paint(s);
  await applyEngine(s);
  if (!s.badge || !s.enabled) for (const t of await chrome.tabs.query({})) chrome.action.setBadgeText({ tabId: t.id, text: '' }).catch(() => {});
});

async function notify(id, titleKey, body) {
  const t = await text();
  chrome.notifications?.create(id, { type: 'basic', iconUrl: '/icons/on-128.png', title: t(titleKey), message: body(t) });
}

// ---------- Navigation ----------
chrome.webNavigation.onCommitted.addListener(async (d) => {
  onNavigate(d);
  if (!/^https?:/.test(d.url)) {
    if (d.frameId === 0 && !d.url.startsWith(chrome.runtime.getURL('ui/blocked'))) await openPage(d.tabId, '');
    return;
  }
  const s = await settings();
  const host = hostOf(d.url);
  let topHost = host;
  if (d.frameId === 0) {
    openPage(d.tabId, host).then(() => {
      const found = s.enabled && s.modules.threats && s.options.suspicious ? inspectHost(host) : null;
      if (found) note(d.tabId, { suspicious: found });
    });
  } else {
    const top = await chrome.webNavigation.getFrame({ tabId: d.tabId, frameId: 0 }).catch(() => null);
    topHost = hostOf(top?.url ?? '') || host;
  }
  if (s.enabled) await injectScriptlets(s, { tabId: d.tabId, frameId: d.frameId, host, topHost });
}, { url: [{ schemes: ['http', 'https', 'chrome-extension'] }] });

chrome.webNavigation.onCreatedNavigationTarget.addListener(onCreatedTarget);
chrome.webNavigation.onBeforeNavigate.addListener(onNavigate);
chrome.tabs.onRemoved.addListener(closeTab);

// ---------- Observation des blocages ----------
const isIncognito = async (tabId) => tabId >= 0 && Boolean((await chrome.tabs.get(tabId).catch(() => null))?.incognito);

/** Le navigateur signale chaque requête refusée : c'est la seule source des compteurs. */
chrome.webRequest.onErrorOccurred.addListener(async (d) => {
  if (d.error !== 'net::ERR_BLOCKED_BY_CLIENT' || hostOf(d.url).endsWith('.invalid')) return;
  const s = await settings();
  if (!s.enabled) return;
  await blocked(d, await classify(d.url, d.type, s), { incognito: await isIncognito(d.tabId) });
  if (s.options.collapse && d.tabId >= 0 && (d.type === 'image' || d.type === 'sub_frame')) collapse(d);
}, URLS);

chrome.webRequest.onBeforeRedirect.addListener(async (d) => {
  if (d.redirectUrl.startsWith('chrome-extension://')) {
    const s = await settings();
    const category = await classify(d.url, d.type, s);
    if (d.redirectUrl.includes('/ui/blocked.html')) {
      const threat = d.redirectUrl.includes('c=threat');
      await note(d.tabId, { page: { url: d.url, threat } });
      await blocked(d, threat ? 'threats' : 'ads', { incognito: await isIncognito(d.tabId) });
      if (threat && s.notifications.threats) await notify('threat', 'notifThreatTitle', (t) => t('notifThreatBody', hostOf(d.url)));
    } else await blocked(d, category, { incognito: await isIncognito(d.tabId) });
    return;
  }
  // Paramètres de suivi retirés : redirection interne vers la même page, avec moins de paramètres.
  if (!/internal/i.test(d.statusLine ?? '') || d.url.length <= d.redirectUrl.length) return;
  if (d.url.split('?')[0] === d.redirectUrl.split('?')[0] && (await settings()).stats) await record('links');
}, URLS);

const pending = new Map();
function collapse(d) {
  const frameId = d.type === 'sub_frame' ? d.parentFrameId : d.frameId;
  const key = `${d.tabId}:${frameId}`;
  if (pending.has(key)) return void pending.get(key).push(d.url);
  pending.set(key, [d.url]);
  setTimeout(() => {
    const urls = pending.get(key);
    pending.delete(key);
    chrome.tabs.sendMessage(d.tabId, { t: 'collapse', urls }, { frameId }).catch(() => {});
  }, 120);
}

// ---------- Messages ----------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  handleMessage(msg, sender).then((data) => reply({ ok: true, data }), (e) => reply({ ok: false, error: e.message }));
  return true;
});
