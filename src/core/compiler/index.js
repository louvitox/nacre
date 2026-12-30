/**
 * Compilateur de listes. Utilisé à la fabrication (Node) et lors des mises à jour (service worker) :
 * le même code produit les règles livrées et les règles téléchargées.
 */
import { bandOf } from '../catalog.js';
import { skipsScriptlet } from '../compat.js';
import { buildCosmetic, isCosmetic, parseCosmetic } from './cosmetic.js';
import { buildRules, parseNetwork } from './network.js';
import { canonicalName, isTrusted } from './scriptlet-names.js';

const ENV = new Set(['ext_ublock', 'env_chromium', 'env_mv3', 'cap_user_stylesheet', 'ext_ubol']);

/** Résout `!#if` / `!#else` / `!#endif` et retire commentaires et en-têtes. */
export function preprocess(text) {
  const out = [];
  const stack = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('!#')) {
      const cond = line.match(/^!#if\s+(.*)/);
      if (cond) stack.push(evaluate(cond[1]));
      else if (line.startsWith('!#else')) stack.push(!stack.pop());
      else if (line.startsWith('!#endif')) stack.pop();
      continue;
    }
    if (!line || line.startsWith('!') || line.startsWith('[Adblock') || /^#( |$|-)/.test(line)) continue;
    if (stack.every(Boolean)) out.push(line);
  }
  return out;
}

function evaluate(expr) {
  return expr.split('||').some((or) => or.split('&&').every((t) => {
    const token = t.replace(/[()\s]/g, '');
    return token.startsWith('!') ? !ENV.has(token.slice(1)) : ENV.has(token);
  }));
}

/** Clés des filtres annulés par `$badfilter` : elles valent pour toutes les listes. */
export function collectBadfilters(text) {
  return preprocess(text)
    .filter((l) => l.includes('badfilter') && !isCosmetic(l))
    .map(parseNetwork)
    .filter((f) => f?.badfilter)
    .map((f) => f.key);
}

/**
 * @param {string} text contenu brut
 * @param {{module: string, trusted?: boolean, band?: number, extra?: string, badfilters?: Set<string>, badRegexes?: Set<string>}} opts
 */
export function compileList(text, opts) {
  const isThreat = opts.module === 'threats';
  const network = [];
  const cosmetic = [];
  const scriptlets = [];
  const unsupported = {};
  const count = { network: 0, cosmetic: 0, scriptlets: 0 };
  const drop = (why, n = 1) => { unsupported[why] = (unsupported[why] ?? 0) + n; };

  const lines = preprocess(opts.extra ? `${text}\n${opts.extra}` : text);
  for (const line of lines) {
    if (isCosmetic(line)) {
      const f = parseCosmetic(line);
      if (f.unsupported) drop(f.unsupported);
      else if (f.scriptlet) {
        const [name, ...args] = f.scriptlet;
        if (f.except) {
          scriptlets.push({ hosts: f.yes, not: [], except: true, call: f.scriptlet.length ? [canonicalName(name) ?? name, ...args] : [] });
          continue;
        }
        const canon = canonicalName(name);
        if (!canon) drop(`scriptlet:${name}`);
        else if (isTrusted(name) && !opts.trusted) drop('scriptlet-untrusted');
        else if (!f.yes.length) drop('scriptlet-generic');
        else {
          // Les filtres personnels (bande explicite) restent maîtres à bord.
          const hosts = opts.band ? f.yes : f.yes.filter((h) => !skipsScriptlet(h, canon));
          if (!hosts.length) { drop('compat'); continue; }
          scriptlets.push({ hosts, not: f.no, call: [canon, ...args] });
          count.scriptlets++;
        }
      } else {
        cosmetic.push(f);
        if (!f.except) count.cosmetic++;
      }
      continue;
    }
    const f = parseNetwork(line);
    if (!f) continue;
    if (f.unsupported) drop(f.unsupported);
    else if (!f.badfilter && !opts.badfilters?.has(f.key)) {
      network.push(f);
      count.network++;
    }
  }

  const { rules, dropped } = buildRules(network, { band: opts.band ?? bandOf(opts.module), isThreat, badRegexes: opts.badRegexes });
  for (const [why, n] of Object.entries(dropped)) {
    drop(why, n);
    count.network -= n;
  }

  const exact = new Set();
  const soft = new Set();
  const popups = { block: new Set(), allow: new Set() };
  const hides = [];
  for (const f of network) {
    const host = f.host ?? f.softHost;
    if (!host) continue;
    if (f.hide) hides.push({ hide: f.hide, host });
    else if (f.popup && f.host) (f.allow ? popups.allow : popups.block).add(host);
    if (!f.allow && !f.hide && !f.removeparam && !f.header && !f.popupOnly && !f.from?.length) (f.host ? exact : soft).add(host);
  }

  return {
    rules,
    cosmetic: buildCosmetic(cosmetic, hides),
    scriptlets,
    hosts: { exact: [...exact].sort(), soft: [...soft].filter((h) => !exact.has(h)).sort() },
    popups: { block: [...popups.block].sort(), allow: [...popups.allow].sort() },
    report: { lines: lines.length, ...count, rules: rules.length, unsupported },
  };
}

/** Table hôte → appels, exceptions appliquées. Les entités `x.*` restent sous leur forme jokerisée. */
export function scriptletTable(entries) {
  const banned = new Map();
  for (const e of entries) {
    if (e.except) for (const h of e.hosts.length ? e.hosts : ['*']) banned.set(h, [...(banned.get(h) ?? []), JSON.stringify(e.call)]);
  }
  const isBanned = (h, call) => {
    const all = [...(banned.get(h) ?? []), ...(banned.get('*') ?? [])];
    return all.includes('[]') || all.includes(call);
  };
  const table = {};
  for (const e of entries) {
    if (e.except) continue;
    const call = JSON.stringify(e.call);
    for (const h of e.hosts) {
      if (isBanned(h, call)) continue;
      const row = (Object.hasOwn(table, h) ? table[h] : (table[h] = []));
      if (!row.some((c) => JSON.stringify(c) === call)) row.push(e.call);
    }
    for (const h of e.not) {
      const key = `~${h}`;
      (Object.hasOwn(table, key) ? table[key] : (table[key] = [])).push(e.call);
    }
  }
  return table;
}
