/**
 * API interne. Deux publics séparés : les scripts de contenu (accès réduit, rattaché à leur onglet)
 * et les pages de l'extension (accès complet).
 */
import { MODULES, PRIORITY } from '../core/catalog.js';
import { YOUTUBE } from '../core/compat.js';
import { hostOf, matchesDomain, siteOf, toHostname } from '../core/hosts.js';
import { LEVELS, SITE_FEATURES, SITE_MODES, activeLists, defaults, levelOf, sanitize, siteAllows, siteRule, withLevel } from '../core/settings.js';
import { forDocument, forTokens, inject } from './cosmetics.js';
import { engineReport, userList } from './engine.js';
import { text } from './i18n.js';
import { sponsorSegments } from './sponsors.js';
import { readStats, record, resetStats, sample } from './stats.js';
import { settings, updateSettings } from './store.js';
import { blocked, note, tabState } from './tabs.js';
import { isUpdating, listStatus, updateLists } from './updater.js';

const isWeb = (url) => /^https?:/.test(url ?? '');

// ---------- Depuis les pages web ----------
const fromPage = {
  async hello(_, sender) {
    const s = await settings();
    const host = hostOf(sender.url);
    const topHost = hostOf(sender.tab.url ?? '') || host;
    if (!s.enabled || siteRule(s, topHost).mode === 'off') return null;
    const doc = await forDocument(s, host, topHost);
    if (doc?.css) await inject(sender.tab.id, sender.frameId, doc.css);
    if (doc?.proc.length) {
      await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId] }, files: ['content/procedural.js'], injectImmediately: true }).catch(() => {});
    }
    const cosmetic = Boolean(doc);
    return {
      generic: Boolean(doc?.generic),
      proc: doc?.proc ?? [],
      wall: cosmetic && s.modules.ads && s.options.wallDetect ? (s.options.wallHide || s.options.stealth ? 'hide' : 'report') : '',
      heuristics: cosmetic && s.modules.ads && s.options.heuristics,
      metrics: s.stats && sender.frameId === 0,
    };
  },

  async tokens({ list }, sender) {
    if (!Array.isArray(list) || list.length > 4000) return null;
    const s = await settings();
    if (!s.enabled) return null;
    const css = await forTokens(s, hostOf(sender.url), list);
    await inject(sender.tab.id, sender.frameId, css);
    return css.length > 0;
  },

  async metrics({ load, resource }, sender) {
    const s = await settings();
    if (Number.isFinite(load)) await note(sender.tab.id, { load: Math.round(load) });
    if (s.stats && Number.isFinite(resource)) await sample(resource);
  },

  async wall({ hidden }, sender) { await note(sender.tab.id, { wall: hidden ? 'hidden' : 'seen' }); },

  async consent({ cmp }, sender) {
    await note(sender.tab.id, { consent: String(cmp).slice(0, 40) });
    if ((await settings()).stats) await record('banners');
  },

  async popup({ url }, sender) {
    if (isWeb(url)) await blocked({ url, type: 'popup', tabId: sender.tab.id }, 'popups', { incognito: sender.tab.incognito });
  },

  async found({ url }, sender) {
    if (isWeb(url)) await note(sender.tab.id, { heuristic: hostOf(url) });
  },

  /** Lecture refusée ou bloquée sur YouTube : les publicités passent 24 h plutôt que de rendre le site inutilisable. */
  async playbackBroken(_, sender) {
    const host = hostOf(sender.url);
    const s = await settings();
    if (!YOUTUBE.some((d) => matchesDomain(host, d)) || !siteAllows(s, host, 'scripts')) return;
    const { domain, off } = siteRule(s, host);
    await updateSettings((x) => { x.sites[domain || siteOf(host)] = { mode: 'allow-ads', until: Date.now() + 24 * 36e5, off, auto: true }; return x; });
    await chrome.tabs.reload(sender.tab.id);
  },

  /** Passages sponsorisés d'une vidéo, avec les textes du message affiché dans le lecteur. */
  async segments({ id }, sender) {
    const s = await settings();
    const host = hostOf(sender.url);
    if (!s.enabled || !s.options.sponsors || !YOUTUBE.some((d) => matchesDomain(host, d))) return null;
    const [list, t] = await Promise.all([sponsorSegments(String(id)), text()]);
    return { list, labels: { skipped: t('sponsorSkipped', '$1'), undo: t('sponsorBack') } };
  },
  async sponsorSkipped(_, sender) {
    const { sponsor = 0 } = (await tabState(sender.tab.id)).notes;
    await note(sender.tab.id, { sponsor: sponsor + 1 });
  },

  /** Sélecteur choisi dans la page avec l'outil « masquer un élément ». */
  async pick({ selector }, sender) {
    if (typeof selector !== 'string' || selector.length > 1000 || /[\n\r{}]/.test(selector)) throw new Error('selector');
    const host = hostOf(sender.url).replace(/^www\./, '');
    await updateSettings((s) => ({ ...s, userFilters: `${s.userFilters.trimEnd()}\n${host}##${selector}`.trimStart() }));
  },
  async unpick({ selector }, sender) {
    const line = `${hostOf(sender.url).replace(/^www\./, '')}##${selector}`;
    await updateSettings((s) => ({ ...s, userFilters: s.userFilters.split('\n').filter((l) => l !== line).join('\n') }));
  },
};

// ---------- Depuis l'interface ----------
/** Filtre posé avec « masquer un élément » (ou à la main) pour cet hôte précis. */
const hiddenHere = (line, host) => line.startsWith(`${host.replace(/^www\./, '')}##`) && !line.includes('##+js(');

async function siteView(tabId) {
  const s = await settings();
  const tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
  const t = tab ? await tabState(tab.id) : { counts: {}, items: {}, notes: {} };
  const blockedUrl = t.notes.page?.url;
  const web = isWeb(tab?.url);
  const host = web ? hostOf(tab.url) : '';
  return {
    settings: { enabled: s.enabled, pausedUntil: s.pausedUntil, theme: s.theme, stats: s.stats, sponsors: s.options.sponsors, stealth: s.options.stealth, modules: s.modules },
    level: levelOf(s),
    browser: Object.values(browser()).join(' '),
    hidden: host ? s.userFilters.split('\n').filter((l) => hiddenHere(l, host)).length : 0,
    tab: { id: tab?.id, web, host, site: host && siteOf(host), page: web ? null : blockedUrl ?? null },
    rule: host ? siteRule(s, host) : null,
    counts: t.counts,
    items: Object.entries(t.items).map(([domain, i]) => ({ domain, ...i })).sort((a, b) => b.n - a.n),
    notes: t.notes,
    stats: await readStats(),
  };
}

const fromUi = {
  site: ({ tabId }) => siteView(tabId),
  settings: async () => {
    const s = await settings();
    return { settings: s, level: levelOf(s), version: chrome.runtime.getManifest().version };
  },
  stats: readStats,
  lists: listStatus,

  async power({ on, minutes }) {
    await updateSettings((s) => ({ ...s, enabled: Boolean(on), pausedUntil: !on && minutes ? Date.now() + minutes * 6e4 : 0 }));
  },
  async level({ level }) {
    if (!Object.hasOwn(LEVELS, level)) throw new Error('level');
    await updateSettings((s) => withLevel(s, level));
  },
  async module({ id, on }) {
    if (!MODULES.includes(id)) throw new Error('module');
    await updateSettings((s) => { s.modules[id] = Boolean(on); return s; });
  },
  async option({ id, on }) { await updateSettings((s) => { s.options[id] = Boolean(on); return s; }); },
  async list({ id, on }) { await updateSettings((s) => { s.lists[id] = Boolean(on); return s; }); },
  async pref({ key, value }) {
    if (!['autoUpdate', 'stats', 'badge', 'theme', 'language'].includes(key)) throw new Error('pref');
    await updateSettings((s) => ({ ...s, [key]: value }));
  },
  async notifications({ id, on }) { await updateSettings((s) => { s.notifications[id] = Boolean(on); return s; }); },

  async setSite({ host, mode, minutes, feature, on }) {
    const h = toHostname(host);
    if (!h) throw new Error('host');
    await updateSettings((s) => {
      const cur = s.sites[h] ?? { mode: 'on', until: 0, off: [] };
      if (SITE_MODES.includes(mode)) {
        cur.mode = mode;
        delete cur.auto; // choix de l'utilisateur, plus du garde-fou
        cur.until = mode !== 'on' && minutes ? Date.now() + minutes * 6e4 : 0;
        // Revenir à « protégé » doit aussi lever une exception posée sur un domaine parent.
        if (mode === 'on') for (const d of Object.keys(s.sites)) if (d !== h && h.endsWith(`.${d}`)) delete s.sites[d];
      }
      if (SITE_FEATURES.includes(feature)) cur.off = on ? cur.off.filter((f) => f !== feature) : [...new Set([...cur.off, feature])];
      s.sites[h] = cur;
      return s;
    });
  },

  /** Le site suit de nouveau les réglages généraux ; les filtres personnels ont leur propre commande. */
  async resetSite({ host }) {
    await updateSettings((s) => { for (const d of Object.keys(s.sites)) if (matchesDomain(host, d)) delete s.sites[d]; return s; });
  },
  async showHidden({ host }) {
    await updateSettings((s) => ({ ...s, userFilters: s.userFilters.split('\n').filter((l) => !hiddenHere(l, host)).join('\n') }));
  },

  async userFilters({ text }) {
    const s = await updateSettings((x) => ({ ...x, userFilters: String(text) }));
    return (await userList(s)).report;
  },
  updateLists: ({ ids }) => updateLists({ ids, force: true }),
  updating: async () => isUpdating(),

  async pickElement({ tabId }) {
    const t = await text();
    const keys = ['pickHint', 'pickOne', 'pickMany', 'pickWider', 'pickNarrower', 'pickHide', 'pickDone', 'cancel', 'close', 'undo'];
    await chrome.scripting.executeScript({ target: { tabId }, func: (x) => { globalThis.__nacreText = x; }, args: [Object.fromEntries(keys.map((k) => [k, t(k, '$1')]))] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content/picker.js'] });
  },

  export: async () => ({ app: 'nacre', exportedAt: new Date().toISOString(), settings: await settings() }),
  async import({ data }) {
    if (data?.app !== 'nacre' || typeof data.settings !== 'object') throw new Error('format');
    await updateSettings(() => sanitize(data.settings));
  },
  async reset({ what }) {
    if (what === 'stats') await resetStats();
    else await updateSettings(() => defaults());
  },
  diagnose,
};

/** Page d'avertissement : accessible depuis le web, donc limitée à deux actions sur son propre onglet. */
const fromWarning = {
  async threat(_, sender) {
    const { page } = (await tabState(sender.tab.id)).notes;
    return page ?? null;
  },
  async proceed(_, sender) {
    const { page } = (await tabState(sender.tab.id)).notes;
    if (!page) throw new Error('page');
    const host = hostOf(page.url);
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const id = Math.max(0, ...rules.map((r) => r.id)) + 1;
    await chrome.declarativeNetRequest.updateSessionRules({
      addRules: [{ id, priority: PRIORITY.bypass, action: { type: 'allowAllRequests' }, condition: { requestDomains: [host], resourceTypes: ['main_frame'] } }],
    });
    await chrome.tabs.update(sender.tab.id, { url: page.url });
  },
};

/** L'ordre des marques change à chaque version : « Chromium » n'est retenu qu'à défaut d'un nom plus précis. */
function browser() {
  const names = (navigator.userAgentData?.brands ?? []).map((b) => b.brand).filter((b) => !/not/i.test(b));
  return { browser: names.find((b) => b !== 'Chromium') ?? names[0] ?? '', chrome: /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? '' };
}

/** Contrôle réel : état du navigateur comparé à l'état voulu, puis une requête d'essai. */
async function diagnose() {
  const s = await settings();
  const dnr = chrome.declarativeNetRequest;
  const wanted = activeLists(s).map((l) => l.id);
  const enabled = await dnr.getEnabledRulesets();
  const missing = wanted.filter((id) => !enabled.includes(id));
  const lists = await listStatus();
  const staticRules = lists.filter((l) => enabled.includes(l.id)).reduce((n, l) => n + l.rules, 0);
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  const access = await chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] });
  const probe = await probeBlocking();
  return {
    enabled: s.enabled, access, probe, missing, staticRules,
    available: await dnr.getAvailableStaticRuleCount(),
    dynamicRules: (await dnr.getDynamicRules()).length,
    scripts: scripts.length,
    engine: engineReport(),
    listErrors: lists.filter((l) => l.active && l.error).map((l) => ({ name: l.name, error: l.error })),
    ...browser(),
    version: chrome.runtime.getManifest().version,
  };
}

/** `.invalid` n'existe pas : seul le motif du refus distingue « bloqué par Nacre » de « introuvable ». */
function probeBlocking() {
  return new Promise((resolve) => {
    const url = `https://probe.nacre.invalid/${Date.now()}`;
    const done = (v) => { chrome.webRequest.onErrorOccurred.removeListener(on); resolve(v); };
    const on = (d) => { if (d.url === url) done(d.error === 'net::ERR_BLOCKED_BY_CLIENT'); };
    chrome.webRequest.onErrorOccurred.addListener(on, { urls: ['https://probe.nacre.invalid/*'] });
    fetch(url).catch(() => {});
    setTimeout(() => done(false), 3000);
  });
}

export async function handleMessage(msg, sender) {
  const origin = chrome.runtime.getURL('');
  if (sender.url?.startsWith(`${origin}ui/blocked.html`)) {
    if (sender.frameId !== 0 || !Object.hasOwn(fromWarning, msg.t)) throw new Error('forbidden');
    return fromWarning[msg.t](msg, sender);
  }
  if (sender.url?.startsWith(origin)) {
    if (!Object.hasOwn(fromUi, msg.t)) throw new Error('unknown');
    return fromUi[msg.t](msg, sender);
  }
  if (!sender.tab || !Object.hasOwn(fromPage, msg.t)) throw new Error('forbidden');
  return fromPage[msg.t](msg, sender);
}
