/**
 * Mise à jour des listes entre deux versions de l'extension.
 *
 * Une liste téléchargée n'est qu'une donnée : elle est compilée ici, comparée aux règles du paquet, et
 * seul l'écart est appliqué. Elle peut choisir parmi des actions prévues, jamais apporter de code.
 */
import { ALLOWED_HOSTS, LISTS, listById } from '../core/catalog.js';
import { PACKAGED_ONLY } from '../core/compiler/scriptlet-names.js';
import { collectBadfilters, compileList, scriptletTable } from '../core/compiler/index.js';
import { ruleKey } from '../core/compiler/network.js';
import { hash53 } from '../core/hosts.js';
import { activeLists } from '../core/settings.js';
import { getUpdates, manifestOfLists, packagedRules, savePart } from './data.js';
import { applyEngine } from './engine.js';
import { settings } from './store.js';

export const UPDATE_EVERY_MS = 24 * 36e5;
const MAX_BYTES = 12e6;
const TIMEOUT_MS = 45000;

let running = null;
export const isUpdating = () => Boolean(running);

/** @param {{ids?: string[], force?: boolean}} [opts] */
export function updateLists(opts = {}) {
  running ??= run(opts).finally(() => { running = null; });
  return running;
}

async function run({ ids, force = false }) {
  const s = await settings();
  const now = Date.now();
  const meta = await getUpdates();
  const index = await manifestOfLists();
  const due = (ids ? ids.map(listById).filter(Boolean) : activeLists(s))
    .filter((l) => force || now - Math.max(meta[l.id]?.checked ?? 0, index.builtAt) > UPDATE_EVERY_MS);
  const results = {};
  let changed = false;
  for (const l of due) {
    try {
      const r = await updateOne(l, index);
      results[l.id] = r;
      changed ||= r === 'updated';
      await savePart(l.id, null, { checked: now, error: '' });
    } catch (e) {
      results[l.id] = 'error';
      await savePart(l.id, null, { checked: now, error: e.message });
    }
  }
  if (changed) await applyEngine(await settings());
  return results;
}

async function download(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.includes(u.hostname)) throw new Error('source');
  const res = await fetch(url, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!ALLOWED_HOSTS.includes(new URL(res.url).hostname)) throw new Error('source');
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('size');
  if (/^\s*</.test(text)) throw new Error('format');
  return text;
}

/** Refuse une liste tronquée, vidée ou anormalement gonflée par rapport à la dernière version acceptée. */
export function plausible(count, reference, floor) {
  return count >= floor && (!reference || (count > reference * 0.5 && count < reference * 2.5));
}

async function updateOne(list, index) {
  const text = await download(list.url);
  const digest = hash53(text);
  const meta = (await getUpdates())[list.id];
  const base = index.lists[list.id];
  if (digest === (meta?.stored ? meta.digest : base.digest)) return 'current';

  const badfilters = new Set([...index.badfilters, ...collectBadfilters(text)]);
  const c = compileList(text, { module: list.module, trusted: list.trusted, extra: list.extra, badfilters });
  const total = c.report.network + c.report.cosmetic + c.report.scriptlets;
  if (!plausible(total, meta?.total ?? base.total, list.floor)) throw new Error('implausible');

  const shipped = new Map((await packagedRules(list.id)).map((r) => [ruleKey(r), r.id]));
  const add = [];
  for (const r of c.rules) {
    const key = ruleKey(r);
    if (shipped.delete(key)) continue;
    const regex = r.condition.regexFilter;
    if (regex && !(await chrome.declarativeNetRequest.isRegexSupported({ regex })).isSupported) continue;
    add.push(r);
  }

  // Les scriptlets déjà présents dans un lot du paquet n'ont pas à être injectés une seconde fois.
  const table = scriptletTable(c.scriptlets.filter((e) => e.except || !PACKAGED_ONLY.has(e.call[0])));
  const known = new Set(base.calls);
  const delta = {};
  for (const [host, calls] of Object.entries(table)) {
    const fresh = calls.filter((call) => host.startsWith('~') || host.endsWith('.*') || !known.has(hash53(host + JSON.stringify(call))));
    if (fresh.length) delta[host] = fresh;
  }

  const hashes = (a) => a.map(hash53).sort((x, y) => x - y);
  await savePart(list.id, {
    delta: { add, disable: [...shipped.values()] },
    cosmetic: c.cosmetic,
    scriptlets: delta,
    hosts: { exact: hashes(c.hosts.exact), soft: hashes(c.hosts.soft) },
    popups: { block: hashes(c.popups.block), allow: hashes(c.popups.allow) },
  }, { stored: true, at: Date.now(), digest, total, rules: c.rules.length, added: add.length, removed: shipped.size });
  return 'updated';
}

export async function listStatus() {
  const s = await settings();
  const active = new Set(activeLists(s).map((l) => l.id));
  const meta = await getUpdates();
  const index = await manifestOfLists();
  return LISTS.map((l) => {
    const b = index.lists[l.id];
    const m = meta[l.id] ?? {};
    return {
      id: l.id, module: l.module, name: l.name, home: l.home, license: l.license,
      wanted: s.lists[l.id] ?? l.enabled, active: active.has(l.id),
      filters: m.total ?? b.total, rules: m.rules ?? b.rules, unsupported: b.unsupported,
      at: m.at ?? index.builtAt, checked: m.checked ?? 0, error: m.error ?? '', added: m.added ?? 0, removed: m.removed ?? 0,
    };
  });
}
