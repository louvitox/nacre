/**
 * Filtrage cosmétique : décide quoi masquer pour un document et l'injecte en feuille « utilisateur »,
 * que la page ne peut ni lire ni surcharger.
 */
import { hostKeys, matchesDomain } from '../core/hosts.js';
import { activeLists, siteAllows } from '../core/settings.js';
import { runScriptlets } from '../page/scriptlets.js';
import { cosmetic, scriptlets } from './data.js';
import { userList } from './engine.js';

const HIDE = '{display:none!important}';
const rule = (sel) => sel + HIDE;

async function indexes(s) {
  const lists = await Promise.all(activeLists(s).map((l) => cosmetic(l.id)));
  if (s.userFilters) lists.push((await userList(s)).cosmetic);
  return lists;
}

/** Sélecteurs annulés par les `#@#` pour cet hôte, toutes listes confondues. */
function exceptions(lists, keys) {
  const out = new Set();
  for (const c of lists) for (const k of keys) c.not.get(k)?.forEach((x) => out.add(x));
  return out;
}

const listed = (lists, field, host) => lists.some((c) => c[field].some((d) => matchesDomain(host, d)));

/** Tout ce qui s'applique d'emblée à un document. */
export async function forDocument(s, host, topHost) {
  if (!siteAllows(s, topHost, 'cosmetic')) return null;
  const lists = await indexes(s);
  const keys = hostKeys(host);
  const not = exceptions(lists, keys);
  const css = [];
  const proc = [];
  if (!listed(lists, 'noSpecific', host)) {
    for (const c of lists) {
      for (const k of keys) {
        for (const i of c.hosts.get(k) ?? []) {
          const e = c.sel[i];
          if (typeof e === 'string') { if (!not.has(e)) css.push(rule(e)); }
          else if (e.ops) proc.push(e);
          else if (!not.has(e.css)) css.push(`${e.css}{${e.style}}`);
        }
      }
    }
  }
  const generic = s.options.genericCosmetic && !listed(lists, 'noGeneric', host);
  if (generic) for (const c of lists) for (const sel of c.always) if (!not.has(sel)) css.push(rule(sel));
  return { css: css.join('\n'), proc, generic };
}

/** Règles génériques correspondant aux classes et identifiants réellement présents dans la page. */
export async function forTokens(s, host, tokens) {
  const lists = await indexes(s);
  const not = exceptions(lists, hostKeys(host));
  const out = new Set();
  for (const t of tokens) {
    if (typeof t !== 'string') continue;
    for (const c of lists) {
      if (c.simple.has(t) && !not.has(t)) out.add(rule(t));
      for (const sel of c.keyed.get(t) ?? []) if (!not.has(sel)) out.add(rule(sel));
    }
  }
  return [...out].join('\n');
}

export function inject(tabId, frameId, css) {
  if (!css) return Promise.resolve();
  return chrome.scripting.insertCSS({ target: { tabId, frameIds: [frameId] }, css, origin: 'USER' }).catch(() => {});
}

/**
 * Scriptlets non couverts par les lots du paquet : entités `site.*`, filtres personnels et règles
 * arrivées par mise à jour. Injection dès la validation de la navigation, sans garantie de passer
 * avant le premier script de la page (contrainte de Manifest V3).
 */
export async function injectScriptlets(s, { tabId, frameId, host, topHost }) {
  if (!s.options.scriptlets || !siteAllows(s, topHost, 'scripts')) return;
  const tables = await Promise.all(activeLists(s).map((l) => scriptlets(l.id)));
  if (s.userFilters) tables.push((await userList(s)).scriptlets);
  const calls = [];
  for (const table of tables) {
    const skip = new Set();
    const keys = hostKeys(host);
    for (const k of keys) table[`~${k}`]?.forEach((c) => skip.add(JSON.stringify(c)));
    for (const k of keys) if (Object.hasOwn(table, k)) calls.push(...table[k].filter((c) => !skip.has(JSON.stringify(c))));
  }
  if (!calls.length) return;
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] }, world: 'MAIN', injectImmediately: true, func: runScriptlets, args: [calls],
  }).catch(() => {});
}
