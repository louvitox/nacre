/**
 * Filtres réseau : syntaxe Adblock Plus / uBlock Origin → règles declarativeNetRequest.
 *
 * Deux étapes : `parseNetwork` lit une ligne, `buildRules` fusionne et convertit l'ensemble.
 * Ce qui n'est pas exprimable en DNR est rejeté avec un motif, jamais ignoré en silence.
 */
import { hash53, suffixes, toHostname } from '../hosts.js';
import { PRIORITY } from '../catalog.js';
import { REDIRECTS } from './redirects.js';

const TYPES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', css: 'stylesheet',
  xmlhttprequest: 'xmlhttprequest', xhr: 'xmlhttprequest', subdocument: 'sub_frame', frame: 'sub_frame',
  document: 'main_frame', doc: 'main_frame', font: 'font', media: 'media', object: 'object',
  ping: 'ping', beacon: 'ping', websocket: 'websocket', other: 'other',
};

export const ALL_TYPES = [
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
  'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'other',
];

/** Extensions testées pour une entité `exemple.*` : DNR ne connaît pas ce joker. */
const ENTITY_TLDS = [
  'com', 'net', 'org', 'fr', 'de', 'es', 'it', 'co.uk', 'nl', 'be', 'ch', 'at', 'pl', 'pt', 'com.br', 'ca',
  'com.au', 'in', 'co.in', 'jp', 'co.jp', 'ru', 'se', 'cz', 'eu', 'us', 'io', 'tv', 'cc', 'to', 'me', 'co',
  'info', 'xyz', 'biz', 'site', 'online', 'club', 'pro', 'app', 'lol', 'sbs', 'ws', 'nz', 'live', 'vip',
];

const HOST_RE = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*\.[a-z0-9-]+$/i;
const OPTION_HEAD = /^~?[a-z0-9_-]+(=|,|$)/i;

const reject = (reason) => ({ unsupported: reason });

/** Sépare motif et options. Le `$` d'une expression régulière n'introduit pas d'options. */
function splitOptions(line) {
  if (line.startsWith('/')) {
    const end = line.lastIndexOf('/$');
    if (end > 0) return [line.slice(0, end + 1), line.slice(end + 2)];
    if (line.length > 2 && line.endsWith('/')) return [line, ''];
  }
  for (let i = line.indexOf('$'); i !== -1; i = line.indexOf('$', i + 1)) {
    if (OPTION_HEAD.test(line.slice(i + 1))) return [line.slice(0, i), line.slice(i + 1)];
  }
  return [line, ''];
}

/** Coupe sur les virgules, hors virgules échappées et hors valeurs `/regex/`. */
function splitList(text) {
  const out = [];
  let cur = '';
  let inRegex = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      cur += c + (text[++i] ?? '');
    } else if (c === '/' && !inRegex && /=~?$/.test(cur)) {
      inRegex = true;
      cur += c;
    } else if (c === '/' && inRegex && (i + 1 === text.length || /[,i|]/.test(text[i + 1]))) {
      inRegex = false;
      cur += c;
    } else if (c === ',' && !inRegex) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Liste d'hôtes `a.com|~b.com|c.*` → inclus / exclus, entités développées. */
export function parseDomains(value) {
  const yes = [];
  const no = [];
  let dropped = 0;
  for (let d of value.split('|')) {
    d = d.trim().toLowerCase();
    if (!d) continue;
    const target = d.startsWith('~') ? no : yes;
    if (d.startsWith('~')) d = d.slice(1);
    if (d.startsWith('/') || d.includes('>>')) {
      dropped++;
      continue;
    }
    if (d.endsWith('.*')) {
      const base = d.slice(0, -2);
      for (const tld of ENTITY_TLDS) target.push(`${base}.${tld}`);
      continue;
    }
    const h = toHostname(d) || (/^[a-z]{2,}$/.test(d) ? d : '');
    if (h) target.push(h);
    else dropped++;
  }
  return { yes, no, dropped };
}

/** Analyse une ligne réseau. Renvoie un filtre, `{unsupported}` ou null si la ligne est vide. */
export function parseNetwork(rawLine) {
  let line = rawLine.trim();
  if (!line) return null;

  // Format « hosts » et listes de domaines nus.
  const hostsLine = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+(\S+)/);
  if (hostsLine) line = `||${hostsLine[1]}^`;
  else if (HOST_RE.test(line)) line = `||${line}^`;

  const f = { raw: line, allow: false, types: new Set(), notTypes: new Set() };
  if (line.startsWith('@@')) {
    f.allow = true;
    line = line.slice(2);
  }
  let [pattern, optText] = splitOptions(line);
  const kept = [];

  for (const opt of splitList(optText)) {
    const eq = opt.indexOf('=');
    const neg = opt.startsWith('~');
    const name = (eq === -1 ? opt : opt.slice(0, eq)).replace(/^~/, '').toLowerCase();
    const value = eq === -1 ? '' : opt.slice(eq + 1);
    if (/^_+$/.test(name)) continue;
    if (name !== 'badfilter') kept.push(opt.toLowerCase());
    if (TYPES[name]) {
      (neg ? f.notTypes : f.types).add(TYPES[name]);
      continue;
    }
    switch (name) {
      case 'all':
        ALL_TYPES.forEach((t) => f.types.add(t));
        f.popup = true;
        break;
      case 'third-party': case '3p': case 'strict3p':
        f.party = neg ? 'firstParty' : 'thirdParty';
        break;
      case 'first-party': case '1p': case 'strict1p':
        f.party = neg ? 'thirdParty' : 'firstParty';
        break;
      case 'domain': case 'from': {
        const d = parseDomains(value);
        if (d.dropped && !d.yes.length && !d.no.length) return reject('domain-regex');
        f.from = d.yes;
        f.notFrom = d.no;
        break;
      }
      case 'to': {
        const d = parseDomains(value);
        if (d.dropped && !d.yes.length && !d.no.length) return reject('domain-regex');
        f.to = d.yes;
        f.notTo = d.no;
        break;
      }
      case 'denyallow':
        f.notTo = [...(f.notTo ?? []), ...parseDomains(value).yes];
        break;
      case 'method':
        f.methods = value.toLowerCase().split('|').filter((m) => m && !m.startsWith('~'));
        break;
      case 'important': f.important = true; break;
      case 'match-case': f.matchCase = true; break;
      case 'badfilter': f.badfilter = true; break;
      case 'popup': case 'popunder': f.popup = true; f.popupOnly = true; break;
      case 'generichide': case 'ghide': f.hide = 'generic'; break;
      case 'specifichide': case 'shide': f.hide = 'specific'; break;
      case 'elemhide': case 'ehide': f.hide = 'all'; break;
      case 'redirect': case 'redirect-rule': case 'rewrite':
        f.redirect = value.replace(/^abp-resource:/, '').replace(/:-?\d+$/, '') || '*';
        f.redirectOnly = name === 'redirect-rule';
        break;
      case 'removeparam': case 'queryprune':
        f.removeparam = value || '*';
        break;
      case 'csp': f.header = ['content-security-policy', value]; break;
      case 'permissions': f.header = ['permissions-policy', value.replaceAll('|', ', ')]; break;
      case 'inline-script': f.header = ['content-security-policy', "script-src 'self' 'unsafe-eval' * blob: data:"]; break;
      case 'inline-font': f.header = ['content-security-policy', 'font-src *']; break;
      case 'empty': f.redirect = 'empty'; break;
      case 'mp4': f.redirect = 'noopmp4-1s'; break;
      case 'reason': break;
      default:
        return reject(TYPES[name] ? name : `option:${name}`);
    }
  }

  if (f.popupOnly && f.types.size) f.popupOnly = false;
  f.key = (f.allow ? '@@' : '') + pattern.toLowerCase() + '$' + kept.sort().join(',');
  if (f.badfilter) return f;

  // Motif.
  if (pattern.length > 2 && pattern.startsWith('/') && pattern.endsWith('/')) {
    f.regex = pattern.slice(1, -1);
    // RE2 : ni assertions avant/arrière, ni références arrière.
    if (/\(\?[=!<]|\\[1-9]/.test(f.regex)) return reject('regex-lookaround');
    if (/[^\x20-\x7e]/.test(f.regex)) return reject('non-ascii');
  } else {
    const dom = pattern.match(/^\|\|([^/^*|:?]+)\^?\|?$/);
    if (dom && (pattern.includes('^') || pattern.endsWith('|')) && toHostname(dom[1])) {
      f.host = toHostname(dom[1]);
    } else {
      pattern = pattern.replace(/^\*+/, '').replace(/\*+$/, '').replace(/^\|\|\*+/, '');
      if (/[^\x21-\x7e]/.test(pattern)) return reject('non-ascii');
      if (/^(\|\|?|https?:\/\/|\|https?:\/\/|\^)?$/.test(pattern) && !pattern.startsWith('|http')) pattern = '';
      f.pattern = pattern;
      const soft = pattern.match(/^\|\|([a-z0-9.-]+\.[a-z0-9-]+)[/^?:]/i);
      if (soft) f.softHost = soft[1].toLowerCase();
    }
  }
  // Un `domain=` entièrement composé d'expressions non gérées élargirait le filtre : refusé.
  const constrained = f.host || f.pattern || f.regex || f.from?.length || f.to?.length;
  if (!constrained && !f.removeparam) return reject('too-broad');
  return f;
}

function condition(f) {
  const c = {};
  if (f.regex) c.regexFilter = f.regex;
  else if (f.pattern) c.urlFilter = f.pattern;
  if (f.matchCase) c.isUrlFilterCaseSensitive = true;
  if (f.party) c.domainType = f.party;
  if (f.from?.length) c.initiatorDomains = uniq(f.from);
  if (f.notFrom?.length) c.excludedInitiatorDomains = uniq(f.notFrom);
  if (f.to?.length) c.requestDomains = uniq(f.to);
  if (f.notTo?.length) c.excludedRequestDomains = uniq(f.notTo);
  if (f.methods?.length) c.requestMethods = f.methods;
  if (f.host) {
    if (c.requestDomains) c.urlFilter = `||${f.host}^`;
    else c.requestDomains = [f.host];
  }
  return c;
}

const uniq = (a) => [...new Set(a)].sort();

function withTypes(c, types, notTypes) {
  const out = { ...c };
  if (types?.length) out.resourceTypes = [...types].sort();
  else if (notTypes?.length) out.excludedResourceTypes = uniq([...notTypes, 'main_frame']);
  return out;
}

/** Un filtre analysé → zéro, une ou deux ébauches `{priority, action, condition}`. */
function draft(f, band, isThreat) {
  const base = condition(f);
  const important = f.important && !isThreat ? PRIORITY.important - PRIORITY.ads : 0;

  if (f.allow) {
    if (f.redirect || f.header || f.removeparam) return [];
    const p = band === PRIORITY.userBlock ? PRIORITY.userAllow
      : isThreat ? PRIORITY.threatAllow
      : f.important ? PRIORITY.important + 10 : PRIORITY.listAllow;
    if (f.types.has('main_frame')) {
      return [{ priority: p, action: { type: 'allowAllRequests' }, condition: withTypes(base, ['main_frame', 'sub_frame']) }];
    }
    return [{ priority: p, action: { type: 'allow' }, condition: withTypes(base, [...f.types], [...f.notTypes]) }];
  }

  if (f.header) {
    const [header, value] = f.header;
    if (!value || /[\r\n]|report-uri|report-to/i.test(value)) return [];
    return [{
      priority: PRIORITY.header,
      action: { type: 'modifyHeaders', responseHeaders: [{ header, operation: 'append', value }] },
      condition: withTypes(base, ['main_frame', 'sub_frame']),
    }];
  }

  const out = [];
  const types = [...f.types];
  const file = f.redirect && REDIRECTS[f.redirect];
  if (file) {
    out.push({
      priority: band + 10 + important,
      action: { type: 'redirect', redirect: { extensionPath: `/resources/${file}` } },
      condition: withTypes(base, types.filter((t) => t !== 'main_frame'), [...f.notTypes]),
    });
    if (f.redirectOnly) return out;
  }

  // Une page entière n'est jamais bloquée sèchement : elle mène à l'écran d'avertissement.
  const wantsPage = f.types.has('main_frame') || (isThreat && !types.length && !f.notTypes.size);
  if (wantsPage) {
    out.push({
      priority: band + 20 + important,
      action: { type: 'redirect', redirect: { extensionPath: `/ui/blocked.html?c=${isThreat ? 'threat' : 'ad'}` } },
      condition: withTypes(base, ['main_frame']),
    });
  }
  // Une adresse précise signalée comme dangereuse est une page : la règle de navigation suffit.
  if (isThreat && f.pattern && wantsPage && f.types.size === ALL_TYPES.length) return out;
  const rest = types.filter((t) => t !== 'main_frame');
  if (rest.length || !types.length) {
    const everything = rest.length === ALL_TYPES.length - 1;
    out.push({ priority: band + important, action: { type: 'block' }, condition: withTypes(base, everything ? [] : rest, [...f.notTypes]) });
  }
  return out;
}

const BUCKET = 250;

/**
 * Regroupe les domaines partageant les mêmes conditions dans un nombre borné de règles.
 * La répartition par empreinte est stable : quand une liste évolue, seuls les seaux touchés changent,
 * ce qui garde les mises à jour différentielles petites.
 */
function mergeHosts(drafts) {
  const groups = new Map();
  const rest = [];
  for (const d of drafts) {
    const { requestDomains, ...cond } = d.condition;
    if (requestDomains?.length && !cond.urlFilter && !cond.regexFilter) {
      const key = JSON.stringify([d.priority, d.action, cond]);
      const g = groups.get(key) ?? groups.set(key, { ...d, condition: cond, hosts: new Set() }).get(key);
      requestDomains.forEach((h) => g.hosts.add(h));
    } else rest.push(d);
  }
  for (const g of groups.values()) {
    const hosts = [...g.hosts].filter((h) => !suffixes(h).slice(1).some((p) => g.hosts.has(p)));
    const n = hosts.length <= BUCKET ? 1 : 2 ** Math.ceil(Math.log2(hosts.length / BUCKET));
    const buckets = Array.from({ length: n }, () => []);
    for (const h of hosts) buckets[hash53(h) % n].push(h);
    for (const b of buckets) {
      if (b.length) rest.push({ priority: g.priority, action: g.action, condition: { ...g.condition, requestDomains: b.sort() } });
    }
  }
  return rest;
}

/** Fusionne les règles identiques ne différant que par le site d'origine. */
function mergeInitiators(drafts) {
  const groups = new Map();
  const rest = [];
  for (const d of drafts) {
    const { initiatorDomains, ...cond } = d.condition;
    if (!initiatorDomains || cond.excludedInitiatorDomains) {
      rest.push(d);
      continue;
    }
    const key = JSON.stringify([d.priority, d.action, cond]);
    const g = groups.get(key) ?? groups.set(key, { ...d, condition: cond, from: new Set() }).get(key);
    initiatorDomains.forEach((h) => g.from.add(h));
  }
  for (const g of groups.values()) {
    rest.push({ priority: g.priority, action: g.action, condition: { ...g.condition, initiatorDomains: [...g.from].sort() } });
  }
  return rest;
}

/** DNR n'accepte que des noms exacts : les préfixes courants des listes sont développés. */
const PARAM_PREFIXES = {
  utm_: ['source', 'medium', 'campaign', 'term', 'content', 'id', 'name', 'cid', 'reader', 'referrer', 'social', 'social-type', 'source_platform',
    'creative', 'creative_format', 'marketing_tactic', 'viz_id', 'pubreferrer', 'swu', 'brand', 'place', 'userid', 'channel', 'affiliate', 'geo', 'emcid', 'partner', 'campaign_id', 'adgroup', 'ad', 'keyword', 'klaviyo_id'],
};
const paramNames = (name) => {
  const m = name.match(/^\/\^?\(?\??:?([a-z]+_)\)?\/i?$/);
  return m && PARAM_PREFIXES[m[1]]?.map((s) => m[1] + s);
};

/** Paramètres d'URL : une règle par portée, tous les noms réunis. */
function paramRules(filters) {
  const excluded = new Set();
  const groups = new Map();
  let unsupported = 0;
  for (const f of filters) {
    if (f.allow) {
      if (f.host) excluded.add(f.host);
      else if (f.softHost) excluded.add(f.softHost);
      (f.to ?? []).forEach((h) => excluded.add(h));
      continue;
    }
    const names = /^[\w.\-[\]]+$/.test(f.removeparam) ? [f.removeparam] : paramNames(f.removeparam);
    if (!names) {
      unsupported++;
      continue;
    }
    const cond = withTypes(condition(f), f.types.size ? [...f.types] : ['main_frame', 'sub_frame', 'xmlhttprequest']);
    const key = JSON.stringify(cond);
    const g = groups.get(key) ?? groups.set(key, { cond, names: new Set() }).get(key);
    names.forEach((n) => g.names.add(n));
  }
  const rules = [...groups.values()].map(({ cond, names }) => {
    const broad = !cond.requestDomains && !cond.urlFilter && !cond.regexFilter;
    const condition = broad && excluded.size
      ? { ...cond, excludedRequestDomains: uniq([...(cond.excludedRequestDomains ?? []), ...excluded]) }
      : cond;
    return {
      priority: broad ? PRIORITY.params : PRIORITY.params + 1,
      action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: [...names].sort() } } } },
      condition,
    };
  });
  return { rules, unsupported };
}

/** Convertit et fusionne les filtres d'une liste. Le résultat est trié : même entrée, même sortie. */
export function buildRules(filters, { band, isThreat, badRegexes }) {
  const drafts = [];
  const params = [];
  const dropped = {};
  const drop = (why) => { dropped[why] = (dropped[why] ?? 0) + 1; };
  for (const f of filters) {
    if (f.hide || f.popupOnly) continue;
    if (f.regex && badRegexes?.has(f.regex)) drop('regex-re2');
    else if (f.removeparam) params.push(f);
    // Substitut inconnu : le blocage simple reste possible, sauf si le filtre ne servait qu'à rediriger.
    else if (f.redirectOnly && !f.allow && !REDIRECTS[f.redirect]) drop(`redirect:${f.redirect}`);
    else if (f.redirectOnly && !f.allow && !f.host && !f.pattern?.startsWith('||')) drop('redirect-rule');
    else drafts.push(...draft(f, band, isThreat));
  }
  const p = paramRules(params);
  if (p.unsupported) dropped['removeparam-regex'] = p.unsupported;
  const seen = new Map();
  for (const r of [...mergeInitiators(mergeHosts(drafts)), ...p.rules]) {
    if (isSafeRule(r)) seen.set(ruleKey(r), r);
    else drop('unsafe');
  }
  const rules = [...seen.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, r]) => r);
  return { rules, dropped };
}

/** Identité d'une règle, indépendante de son numéro : sert aux mises à jour différentielles. */
export const ruleKey = ({ priority, action, condition }) => JSON.stringify([priority, action, condition]);

/**
 * Dernier garde-fou avant d'accepter une règle, y compris téléchargée : aucune redirection vers
 * l'extérieur, aucune règle sans condition, aucun en-tête hors de la liste attendue.
 */
export function isSafeRule(r) {
  const c = r.condition;
  const scoped = c.urlFilter || c.regexFilter || c.requestDomains?.length || c.initiatorDomains?.length;
  const { type, redirect, responseHeaders, requestHeaders } = r.action;
  if (type === 'redirect') {
    if (redirect.url || redirect.regexSubstitution) return false;
    if (redirect.extensionPath) return Boolean(scoped) && /^\/(resources|ui)\/[\w.-]+(\?c=\w+)?$/.test(redirect.extensionPath);
    const keys = Object.keys(redirect.transform ?? {});
    return keys.length === 1 && keys[0] === 'queryTransform' && !redirect.transform.queryTransform.addOrReplaceParams;
  }
  if (type === 'modifyHeaders') {
    return Boolean(scoped) && !requestHeaders &&
      responseHeaders.every((h) => h.operation === 'append' && /^(content-security-policy|permissions-policy)$/.test(h.header));
  }
  return Boolean(scoped) && ['block', 'allow', 'allowAllRequests'].includes(type);
}
