/**
 * Moteur de blocage.
 *
 * `applyEngine` calcule l'état voulu à partir des paramètres, le compare à l'état réel du navigateur
 * et n'applique que l'écart. Il n'y a pas d'autre chemin : relancer la fonction répare tout décalage.
 */
import { PRIORITY, bandOf } from '../core/catalog.js';
import { ALL_TYPES, isSafeRule, ruleKey } from '../core/compiler/network.js';
import { YOUTUBE } from '../core/compat.js';
import { compileList, scriptletTable } from '../core/compiler/index.js';
import { activeLists, siteAllows } from '../core/settings.js';
import { indexCosmetic, manifestOfLists, ruleDelta } from './data.js';

const dnr = chrome.declarativeNetRequest;
const MAX_USER_RULES = 5000;

let queue = Promise.resolve();
let lastReport = { at: 0, ms: 0, errors: [] };
export const engineReport = () => lastReport;

/** Les applications sont sérialisées : deux réglages changés coup sur coup ne se croisent pas. */
export function applyEngine(settings) {
  const run = async () => {
    const t0 = performance.now();
    const errors = [];
    const step = async (name, fn) => {
      try { return await fn(); } catch (e) { errors.push(`${name}: ${e.message}`); return undefined; }
    };
    const lists = activeLists(settings);
    await step('rulesets', () => syncRulesets(lists, settings));
    const dynamic = await step('dynamic', () => syncDynamic(settings, lists));
    await step('scripts', () => syncScripts(settings, lists));
    await step('webrtc', () => syncWebRtc(settings));
    lastReport = { at: Date.now(), ms: Math.round(performance.now() - t0), errors, ...dynamic };
    if (errors.length) console.warn('[Nacre]', errors);
    return lastReport;
  };
  queue = queue.then(run, run);
  return queue;
}

async function syncRulesets(lists, { enabled, modules, options }) {
  const wanted = new Set(lists.map((l) => l.id));
  if (enabled) wanted.add('probe').add('vital'); // règle témoin du diagnostic, requêtes indispensables
  if (enabled && modules.ads && options.stealth) wanted.add('stealth');
  const actual = new Set(await dnr.getEnabledRulesets());
  const enableRulesetIds = [...wanted].filter((id) => !actual.has(id));
  const disableRulesetIds = [...actual].filter((id) => !wanted.has(id));
  if (enableRulesetIds.length || disableRulesetIds.length) await dnr.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
}

/** Exceptions de sites. Une seule règle par mode, tous les domaines réunis. */
export function siteRules(settings) {
  const byMode = { 'allow-ads': [], off: [] };
  for (const [host, r] of Object.entries(settings.sites)) byMode[r.mode]?.push(host);
  const rule = (hosts, priority) => ({
    priority,
    action: { type: 'allowAllRequests' },
    condition: { requestDomains: hosts.sort(), resourceTypes: ['main_frame'] },
  });
  const out = [];
  if (byMode['allow-ads'].length) out.push(rule(byMode['allow-ads'], PRIORITY.siteAllowsAds));
  if (byMode.off.length) out.push(rule(byMode.off, PRIORITY.sitePaused));
  return out;
}

export function privacyRules({ modules, options }) {
  if (!modules.privacy) return [];
  const out = [];
  if (options.gpc) {
    out.push({
      priority: PRIORITY.header,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }] },
      condition: { resourceTypes: ALL_TYPES },
    });
  }
  if (options.blockPings) {
    out.push({ priority: PRIORITY.trackers, action: { type: 'block' }, condition: { domainType: 'thirdParty', resourceTypes: ['ping'] } });
  }
  if (options.thirdPartyCookies) {
    out.push({
      priority: PRIORITY.header,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'cookie', operation: 'remove' }],
        responseHeaders: [{ header: 'set-cookie', operation: 'remove' }],
      },
      condition: { domainType: 'thirdParty', excludedResourceTypes: ['main_frame'] },
    });
  }
  return out;
}

/** Filtres personnels, compilés une fois par contenu. */
let user = { text: null, compiled: null };
export async function userList(settings) {
  if (user.text === settings.userFilters) return user.compiled;
  const c = compileList(settings.userFilters, { module: 'ads', band: PRIORITY.userBlock });
  const rules = [];
  for (const r of c.rules.slice(0, MAX_USER_RULES)) {
    const regex = r.condition.regexFilter;
    if (regex && !(await dnr.isRegexSupported({ regex, isCaseSensitive: Boolean(r.condition.isUrlFilterCaseSensitive) })).isSupported) {
      c.report.unsupported['regex-re2'] = (c.report.unsupported['regex-re2'] ?? 0) + 1;
    } else rules.push(r);
  }
  user = { text: settings.userFilters, compiled: { rules, report: c.report, cosmetic: indexCosmetic(c.cosmetic), scriptlets: scriptletTable(c.scriptlets) } };
  return user.compiled;
}

async function syncDynamic(settings, lists) {
  const desired = [];
  const disabled = new Map();
  let skipped = 0;
  if (settings.enabled) {
    desired.push(...siteRules(settings), ...privacyRules(settings), ...(await userList(settings)).rules);
    let safeLeft = (dnr.MAX_NUMBER_OF_DYNAMIC_RULES ?? 30000) - desired.length;
    let unsafeLeft = (dnr.MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES ?? 5000) - desired.filter(isUnsafe).length;
    let disableLeft = dnr.MAX_NUMBER_OF_DISABLED_STATIC_RULES ?? 5000;
    // Les menaces d'abord : si un quota venait à manquer, ce ne serait pas à leurs dépens.
    for (const l of [...lists].sort((a, b) => bandOf(b.module) - bandOf(a.module))) {
      const delta = await ruleDelta(l.id);
      if (!delta) continue;
      const drop = delta.disable.slice(0, disableLeft);
      disableLeft -= drop.length;
      disabled.set(l.id, drop);
      skipped += delta.disable.length - drop.length;
      for (const r of delta.add) {
        const unsafe = isUnsafe(r);
        if (!isSafeRule(r) || safeLeft <= 0 || (unsafe && unsafeLeft <= 0)) { skipped++; continue; }
        safeLeft--;
        if (unsafe) unsafeLeft--;
        desired.push(r);
      }
    }
  }

  const existing = await dnr.getDynamicRules();
  const have = new Map(existing.map((r) => [canonical(r), r.id]));
  const keep = new Set();
  const fresh = [];
  for (const r of desired) {
    const id = have.get(canonical(r));
    if (id === undefined) fresh.push(r); else keep.add(id);
  }
  const removeRuleIds = existing.map((r) => r.id).filter((id) => !keep.has(id));
  let next = 1;
  const addRules = fresh.map((r) => {
    while (keep.has(next)) next++;
    return { id: next++, ...r };
  });
  if (removeRuleIds.length || addRules.length) await dnr.updateDynamicRules({ removeRuleIds, addRules });

  for (const l of lists) {
    const want = new Set(disabled.get(l.id) ?? []);
    const now = new Set(await dnr.getDisabledRuleIds({ rulesetId: l.id }));
    const disableRuleIds = [...want].filter((id) => !now.has(id));
    const enableRuleIds = [...now].filter((id) => !want.has(id));
    if (disableRuleIds.length || enableRuleIds.length) await dnr.updateStaticRules({ rulesetId: l.id, disableRuleIds, enableRuleIds });
  }
  return { dynamicRules: desired.length, skipped };
}

const isUnsafe = (r) => !['block', 'allow', 'allowAllRequests', 'upgradeScheme'].includes(r.action.type);

/** Clé insensible à l'ordre des propriétés : Chrome renvoie les règles réordonnées. */
function canonical(r) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  return ruleKey(sort({ priority: r.priority, action: r.action, condition: r.condition }));
}

const WEB = ['http://*/*', 'https://*/*'];
/** Une adresse IP ou `localhost` n'accepte pas le joker de sous-domaine. */
const patterns = (host) => (/^[\d.]+$/.test(host) || host === 'localhost' ? [`*://${host}/*`] : [`*://*.${host}/*`]);

async function syncScripts(settings, lists) {
  const wanted = [];
  if (settings.enabled) {
    const { modules, options, sites } = settings;
    // Un site exclu n'exécute aucun code de l'extension : coût nul, compatibilité totale.
    const without = (feature) => Object.keys(sites).filter((h) => !siteAllows(settings, h, feature)).flatMap(patterns);
    const base = { allFrames: true, persistAcrossSessions: true };
    const off = Object.entries(sites).filter(([, r]) => r.mode === 'off').flatMap(([h]) => patterns(h));
    const add = (s) => wanted.push({ ...base, ...s, ...(s.excludeMatches?.length ? {} : { excludeMatches: undefined }) });

    add({ id: 'content', js: ['content/content.js'], matches: WEB, runAt: 'document_start', excludeMatches: off });
    if (options.stealth) {
      // YouTube a son propre dispositif, réglé au plus juste : on n'y ajoute rien.
      add({ id: 'stealth', js: ['page/stealth.js'], matches: WEB, runAt: 'document_start', world: 'MAIN', matchOriginAsFallback: true, excludeMatches: [...without('scripts'), ...YOUTUBE.flatMap(patterns)] });
    }
    if (options.sponsors) {
      add({ id: 'sponsors', js: ['content/sponsors.js'], matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.youtube-nocookie.com/*'], runAt: 'document_idle', excludeMatches: off });
    }
    if (modules.cookies && options.consentReject) {
      add({ id: 'consent', js: ['content/consent.js'], matches: WEB, runAt: 'document_idle', excludeMatches: without('consent') });
    }
    if (modules.privacy && options.gpc) {
      add({ id: 'gpc', js: ['page/gpc.js'], matches: WEB, runAt: 'document_start', world: 'MAIN', excludeMatches: off });
    }
    if (modules.popups && options.popupStrict) {
      add({ id: 'popup-guard', js: ['page/popup-guard.js'], matches: WEB, runAt: 'document_start', world: 'MAIN', excludeMatches: without('popups') });
    }
    if (options.scriptlets) {
      add({ id: 'youtube', js: ['content/youtube.js'], matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*'], allFrames: false, runAt: 'document_idle', excludeMatches: without('scripts') });
      const index = await manifestOfLists();
      const excludeMatches = without('scripts');
      for (const l of lists) {
        (index.lists[l.id]?.shards ?? []).forEach((matches, i) => add({
          id: `s-${l.id}-${i}`, js: [`page/lots/${l.id}-${i}.js`], matches, runAt: 'document_start', world: 'MAIN', excludeMatches,
          // Écrire ces ~30 000 motifs sur disque prend près de 2 s à chaque réglage : ils sont réenregistrés au démarrage.
          persistAcrossSessions: false,
        }));
      }
    }
  }

  const actual = await chrome.scripting.getRegisteredContentScripts();
  const sig = (s) => JSON.stringify([s.js, s.matches?.length, [...(s.excludeMatches ?? [])].sort(), s.runAt, s.world ?? 'ISOLATED']);
  const have = new Map(actual.map((s) => [s.id, sig(s)]));
  const want = new Map(wanted.map((s) => [s.id, sig(s)]));
  const ids = [...have].filter(([id, s]) => want.get(id) !== s).map(([id]) => id);
  if (ids.length) await chrome.scripting.unregisterContentScripts({ ids });
  const scripts = wanted.filter((s) => have.get(s.id) !== want.get(s.id));
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}

async function syncWebRtc({ enabled, modules, options }) {
  if (!(await chrome.permissions.contains({ permissions: ['privacy'] })) || !chrome.privacy) return;
  const target = chrome.privacy.network.webRTCIPHandlingPolicy;
  if (enabled && modules.privacy && options.webrtc) await target.set({ value: 'default_public_interface_only' });
  else await target.clear({});
}
