/**
 * Modèle des paramètres : valeurs par défaut, niveaux de protection, validation des imports.
 * Fonctions pures, utilisées par le service worker, l'interface et les tests.
 */
import { LISTS, MODULES, listById } from './catalog.js';
import { matchesDomain, toHostname } from './hosts.js';
import { LANGUAGES } from './i18n.js';

export const SITE_MODES = ['on', 'allow-ads', 'off'];
export const SITE_FEATURES = ['cosmetic', 'scripts', 'consent', 'popups'];

const OPTION_DEFAULTS = {
  genericCosmetic: true, // masquage générique (.ad-banner…)
  scriptlets: true, // neutralisation des scripts publicitaires et anti-bloqueur
  collapse: true, // referme l'espace laissé par une publicité bloquée
  heuristics: false, // détection locale des encarts absents des listes
  wallDetect: true, // repère les murs « désactivez votre bloqueur »
  wallHide: false, // et les masque
  gpc: true, // signal Global Privacy Control
  blockPings: true, // balises de suivi tierces (ping, sendBeacon)
  thirdPartyCookies: false, // retire les cookies des requêtes tierces
  webrtc: false, // masque l'adresse IP locale (permission facultative)
  popupStrict: false, // bloque aussi les fenêtres ouvertes par un clic détourné
  consentReject: true, // refuse les cookies quand la bannière le permet
  suspicious: true, // signale les adresses trompeuses
  sponsors: false, // saute les sponsors sur YouTube (interroge SponsorBlock, donc sur demande)
  stealth: false, // mode invisible
};

/** Choix personnels : aucun niveau ne les modifie. */
const NEUTRAL = ['webrtc', 'sponsors', 'stealth'];

const allModules = (on) => Object.fromEntries(MODULES.map((m) => [m, on]));

/** Chaque niveau fixe l'ensemble des modules et des options : pas d'effet caché. */
export const LEVELS = {
  essential: {
    modules: { ...allModules(false), ads: true, trackers: true, threats: true },
    options: { ...OPTION_DEFAULTS, genericCosmetic: false, scriptlets: false, wallDetect: false },
  },
  balanced: { modules: allModules(true), options: { ...OPTION_DEFAULTS } },
  strict: {
    modules: allModules(true),
    options: { ...OPTION_DEFAULTS, heuristics: true, wallHide: true, thirdPartyCookies: true, popupStrict: true },
  },
};

export const defaults = () => ({
  version: 1,
  enabled: true,
  pausedUntil: 0,
  modules: { ...LEVELS.balanced.modules },
  options: { ...LEVELS.balanced.options },
  lists: {}, // écarts par rapport au catalogue
  sites: {}, // { hôte: { mode, until, off: [] } }
  userFilters: '',
  autoUpdate: true,
  stats: true,
  badge: true,
  theme: 'auto',
  language: 'auto', // 'auto' suit le navigateur
  notifications: { threats: false, updates: false },
});

/** Niveau correspondant exactement aux réglages actuels, sinon « custom ». Les options NEUTRAL ne comptent pas. */
export function levelOf(s) {
  for (const [name, l] of Object.entries(LEVELS)) {
    const sameModules = MODULES.every((m) => s.modules[m] === l.modules[m]);
    const sameOptions = Object.keys(OPTION_DEFAULTS).every((o) => NEUTRAL.includes(o) || s.options[o] === l.options[o]);
    if (sameModules && sameOptions) return name;
  }
  return 'custom';
}

export const withLevel = (s, level) => ({
  ...s,
  modules: { ...LEVELS[level].modules },
  options: { ...LEVELS[level].options, ...Object.fromEntries(NEUTRAL.map((o) => [o, s.options[o]])) },
});

export const listWanted = (s, list) => s.lists[list.id] ?? list.enabled;
export const activeLists = (s) => (s.enabled ? LISTS.filter((l) => s.modules[l.module] && listWanted(s, l)) : []);

/** Exception applicable à un hôte (la plus précise), expirations comprises. */
export function siteRule(s, host, now = Date.now()) {
  let best = null;
  for (const [domain, rule] of Object.entries(s.sites)) {
    if (rule.until && rule.until <= now) continue;
    if (matchesDomain(host, domain) && (!best || domain.length > best.domain.length)) best = { domain, ...rule };
  }
  return best ?? { domain: '', mode: 'on', until: 0, off: [] };
}

/** Une fonction est-elle active sur ce site ? */
export function siteAllows(s, host, feature) {
  const r = siteRule(s, host);
  if (!s.enabled || r.mode === 'off') return false;
  if (r.mode === 'allow-ads' && feature !== 'consent') return false;
  return !r.off.includes(feature);
}

export function dropExpired(s, now = Date.now()) {
  // Une pause expirée s'efface, mais les fonctions coupées à la main sur ce site le restent.
  const sites = Object.fromEntries(Object.entries(s.sites)
    .map(([h, r]) => [h, r.until && r.until <= now ? { mode: 'on', until: 0, off: r.off ?? [] } : r])
    .filter(([, r]) => r.mode !== 'on' || r.off.length));
  const resumed = !s.enabled && s.pausedUntil && s.pausedUntil <= now;
  return { ...s, sites, enabled: resumed || s.enabled, pausedUntil: resumed ? 0 : s.pausedUntil };
}

export function nextExpiry(s) {
  const times = Object.values(s.sites).map((r) => r.until).concat(s.enabled ? 0 : s.pausedUntil).filter(Boolean);
  return times.length ? Math.min(...times) : 0;
}

/**
 * Reconstruit des paramètres valides à partir d'une source quelconque (fichier importé, ancienne version).
 * Seules les clés connues et bien typées survivent.
 */
export function sanitize(input) {
  const out = defaults();
  if (!input || typeof input !== 'object') return out;
  const bool = (v, d) => (typeof v === 'boolean' ? v : d);
  const time = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  out.enabled = bool(input.enabled, true);
  out.pausedUntil = time(input.pausedUntil);
  for (const m of MODULES) out.modules[m] = bool(input.modules?.[m], out.modules[m]);
  for (const o of Object.keys(OPTION_DEFAULTS)) out.options[o] = bool(input.options?.[o], out.options[o]);
  for (const [id, on] of Object.entries(input.lists ?? {})) if (listById(id) && typeof on === 'boolean') out.lists[id] = on;
  for (const [host, r] of Object.entries(input.sites ?? {}).slice(0, 5000)) {
    const h = toHostname(host);
    if (!h || !r || typeof r !== 'object') continue;
    const off = Array.isArray(r.off) ? r.off.filter((f) => SITE_FEATURES.includes(f)) : [];
    const mode = SITE_MODES.includes(r.mode) ? r.mode : 'on';
    if (mode !== 'on' || off.length) out.sites[h] = { mode, until: time(r.until), off, ...(r.auto === true && { auto: true }) };
  }
  if (typeof input.userFilters === 'string') out.userFilters = input.userFilters.slice(0, 500000);
  for (const k of ['autoUpdate', 'stats', 'badge']) out[k] = bool(input[k], out[k]);
  if (['auto', 'light', 'dark'].includes(input.theme)) out.theme = input.theme;
  if (Object.hasOwn(LANGUAGES, input.language)) out.language = input.language;
  for (const k of ['threats', 'updates']) out.notifications[k] = bool(input.notifications?.[k], false);
  return out;
}
