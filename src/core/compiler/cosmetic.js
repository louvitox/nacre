/**
 * Filtres cosmétiques (`##`, `#@#`, `#?#`) et scriptlets (`##+js(...)`).
 */
import { toHostname } from '../hosts.js';

const SEPARATOR = /#@?[?$%^]?#/;
/** Opérateurs que CSS ne sait pas exprimer : évalués par `content/procedural.js`. */
const PROC_OPS = [
  'has-text', 'upward', 'xpath', 'matches-css', 'matches-css-before', 'matches-css-after', 'matches-attr',
  'min-text-length', 'matches-path', 'matches-media', 'others',
];
const ALIASES = { '-abp-contains': 'has-text', contains: 'has-text', '-abp-has': 'has', if: 'has', 'nth-ancestor': 'upward' };
const ACTIONS = ['style', 'remove', 'remove-attr', 'remove-class'];
const UNSUPPORTED = /:(-abp-properties|matches-prop|shadow|watch-attr|semantics)\(/;
const PROC_RE = new RegExp(`:(${PROC_OPS.join('|')})\\(`);
const ACTION_RE = new RegExp(`:(${ACTIONS.join('|')})\\(((?:[^()]|\\([^()]*\\))*)\\)$`);

export const isCosmetic = (line) => SEPARATOR.test(line);

/** Position de la parenthèse fermante correspondant à celle ouverte en `open`. */
function closing(text, open) {
  let depth = 0;
  let quote = '';
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (quote) { if (c === quote) quote = ''; }
    else if ((c === '"' || c === "'") && text.indexOf(c, i + 1) !== -1) quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/**
 * Sélecteur procédural → `{ css, ops: [[opérateur, argument]] }`.
 * Les arguments de `has` / `not` contenant un opérateur procédural sont eux-mêmes analysés.
 */
export function parseProcedural(selector) {
  const ops = [];
  let css = '';
  let i = 0;
  while (i < selector.length) {
    const c = selector[i];
    if (c === '\\') { css += c + (selector[i + 1] ?? ''); i += 2; continue; }
    if (c === '[') {
      const end = selector.indexOf(']', i);
      if (end === -1) return null;
      css += selector.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    const m = c === ':' && selector.slice(i).match(/^:([a-z-]+)\(/);
    if (!m) { css += c; i++; continue; }
    const open = i + m[0].length - 1;
    const end = closing(selector, open);
    if (end === -1) return null;
    const arg = selector.slice(open + 1, end);
    const name = m[1];
    if (PROC_OPS.includes(name)) {
      if (css) { ops.push(['css', css]); css = ''; }
      ops.push([name, arg]);
    } else if ((name === 'has' || name === 'not') && PROC_RE.test(arg)) {
      const inner = parseProcedural(arg);
      if (!inner) return null;
      if (css) { ops.push(['css', css]); css = ''; }
      ops.push([name, inner]);
    } else {
      css += selector.slice(i, end + 1);
    }
    i = end + 1;
  }
  if (css) ops.push(['css', css]);
  return ops;
}

/** Une déclaration de style téléchargée ne doit pouvoir ni charger de ressource, ni sortir de sa règle. */
const safeStyle = (s) => !/url\(|image-set|@|[{}\\<]|\/\*|expression\(/i.test(s);

function parseSelector(text) {
  let sel = text.trim();
  if (!sel || UNSUPPORTED.test(sel) || sel.startsWith('^')) return null;
  sel = sel.replace(/:(-abp-contains|contains|-abp-has|if|nth-ancestor)\(/g, (_, n) => `:${ALIASES[n]}(`);
  let action = null;
  const act = sel.match(ACTION_RE);
  if (act) {
    action = [act[1], act[2]];
    sel = sel.slice(0, act.index);
    if (act[1] === 'style' && !safeStyle(act[2])) return null;
  }
  if (!sel || /[{}]/.test(sel) || sel.includes('/*')) return null;
  const procedural = PROC_RE.test(sel);
  if (!procedural && (!action || action[0] === 'style')) {
    return { css: sel, style: action?.[1] ?? '' };
  }
  const ops = parseProcedural(sel);
  return ops ? { proc: { ops, action } } : null;
}

/** `a.com,~b.com,c.*` → inclus / exclus, entités conservées. Null si rien n'est exploitable. */
function parseHosts(text) {
  const yes = [];
  const no = [];
  for (let h of text.split(',')) {
    h = h.trim().toLowerCase();
    if (!h || h === '*') continue;
    const neg = h.startsWith('~');
    if (neg) h = h.slice(1);
    if (h.startsWith('/') || h.includes('>>')) continue;
    const name = h.endsWith('.*') ? h : toHostname(h);
    if (name) (neg ? no : yes).push(name);
  }
  if (!yes.length && !no.length && text.replace(/[*,\s]/g, '')) return null;
  return { yes, no };
}

/** Arguments d'un scriptlet : séparés par des virgules, guillemets et échappements gérés. */
export function parseArgs(text) {
  const out = [];
  let i = 0;
  while (i <= text.length) {
    while (text[i] === ' ') i++;
    const q = text[i];
    let cur = '';
    if (q === "'" || q === '"' || q === '`') {
      const m = text.slice(i + 1).match(new RegExp(`${q}\\s*(,|$)`));
      if (m) {
        cur = text.slice(i + 1, i + 1 + m.index).replaceAll(`\\${q}`, q);
        i += 1 + m.index + m[0].length;
        out.push(cur);
        if (m[1] === '') break;
        continue;
      }
    }
    while (i < text.length && text[i] !== ',') {
      if (text[i] === '\\' && text[i + 1] === ',') { cur += ','; i += 2; } else cur += text[i++];
    }
    out.push(cur.trim());
    if (i++ >= text.length) break;
  }
  return out;
}

export function parseCosmetic(line) {
  const m = line.match(SEPARATOR);
  const body = line.slice(m.index + m[0].length);
  const hosts = parseHosts(line.slice(0, m.index));
  if (!hosts) return { unsupported: 'host-regex' };
  const except = m[0].includes('@');
  if (/[$%^]/.test(m[0])) return { unsupported: 'snippet' };
  if (body.startsWith('+js(')) {
    const end = body.lastIndexOf(')');
    const args = end === 4 ? [] : parseArgs(body.slice(4, end));
    return { ...hosts, except, scriptlet: args };
  }
  if (body.startsWith('^')) return { unsupported: 'html-filter' };
  const sel = parseSelector(body);
  return sel ? { ...hosts, except, ...sel } : { unsupported: 'selector' };
}

/** Premier identifiant de classe ou d'id d'un sélecteur, utilisé comme clé d'index. */
export function leadToken(sel) {
  if (sel.includes(',') && !/^[^,]*\([^)]*,[^)]*\)[^,]*$/.test(sel)) return '';
  const m = sel.match(/^[a-z0-9-]*([.#][a-zA-Z_-][\w-]*)/i);
  return m && sel[m[0].length] !== '\\' ? m[1] : '';
}

/**
 * Index compact des filtres cosmétiques d'une liste.
 *
 * - `simple`   : jetons `.classe` / `#id` masqués tels quels
 * - `keyed`    : [jeton, sélecteur] pour les sélecteurs génériques complexes
 * - `always`   : sélecteurs génériques sans jeton exploitable
 * - `sel`      : table des sélecteurs spécifiques ; `hosts[h]` y renvoie par indice
 * - `not[h]`   : sélecteurs annulés sur h (`#@#`)
 */
export function buildCosmetic(filters, hides) {
  const simple = new Set();
  const keyed = [];
  const always = [];
  const sel = [];
  const selIndex = new Map();
  const hosts = {};
  const not = {};
  const globalNot = new Set();

  const ref = (entry) => {
    const key = JSON.stringify(entry);
    if (!selIndex.has(key)) selIndex.set(key, sel.push(entry) - 1);
    return selIndex.get(key);
  };
  const entryOf = (f) => (f.proc ? f.proc : f.style ? { css: f.css, style: f.style } : f.css);
  const push = (map, h, v) => (Object.hasOwn(map, h) ? map[h].push(v) : (map[h] = [v]));

  for (const f of filters) if (f.except && !f.yes.length) globalNot.add(f.css);
  for (const f of filters) {
    if (f.except) {
      if (f.css) for (const h of f.yes) push(not, h, f.css);
      continue;
    }
    if (f.css && globalNot.has(f.css)) continue;
    if (f.yes.length) {
      const id = ref(entryOf(f));
      for (const h of f.yes) push(hosts, h, id);
    } else if (f.proc) {
      continue; // un filtre procédural générique coûterait sur toutes les pages
    } else if (f.style) {
      continue;
    } else if (/^[.#][a-zA-Z_-][\w-]*$/.test(f.css)) {
      simple.add(f.css);
    } else {
      const token = leadToken(f.css);
      if (token) keyed.push([token, f.css]);
      else always.push(f.css);
    }
    if (f.css) for (const h of f.no) push(not, h, f.css);
  }
  const noGeneric = [];
  const noSpecific = [];
  for (const { hide, host } of hides) {
    if (hide !== 'specific') noGeneric.push(host);
    if (hide !== 'generic') noSpecific.push(host);
  }
  return { simple: [...simple].join(' '), keyed, always, sel, hosts, not, noGeneric, noSpecific };
}
