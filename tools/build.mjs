/**
 * Fabrication de l'extension. Aucun paquet npm : Node seul suffit.
 *
 *   node tools/build.mjs            compile à partir des listes en cache
 *   node tools/build.mjs --fetch    télécharge d'abord les listes
 *   node tools/build.mjs --zip      produit aussi l'archive à publier
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LISTS, listById } from '../src/core/catalog.js';
import { collectBadfilters, compileList, scriptletTable } from '../src/core/compiler/index.js';
import { VITAL } from '../src/core/compat.js';
import { hash53 } from '../src/core/hosts.js';
import { STEALTH } from '../src/core/stealth.js';
import { LOCALES, problems } from '../src/locales/index.js';
import { manifest } from '../src/manifest.js';
import { runScriptlets } from '../src/page/scriptlets.js';
import { rejectedRegexes } from './regexes.mjs';
import { zipDirectory } from './zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.resolve(process.env.NACRE_DIST ?? path.join(ROOT, 'dist'));
const CACHE = path.join(ROOT, 'filters', 'cache');
const args = new Set(process.argv.slice(2));
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const write = (file, data) => {
  const p = path.join(DIST, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
};

if (args.has('--fetch') || !fs.existsSync(CACHE)) {
  fs.mkdirSync(CACHE, { recursive: true });
  await Promise.all(LISTS.map(async (l) => {
    const res = await fetch(l.url);
    if (!res.ok) throw new Error(`${l.id}: HTTP ${res.status}`);
    fs.writeFileSync(path.join(CACHE, `${l.id}.txt`), await res.text());
  }));
  fs.writeFileSync(path.join(CACHE, 'fetched.json'), JSON.stringify({ at: Date.now() }));
}

const gaps = problems();
if (gaps.length) throw new Error(`Traductions incomplètes :\n${gaps.join('\n')}`);

// Chrome verrouille `_metadata`, qu'il crée lui-même dans une extension chargée depuis ce dossier.
fs.mkdirSync(DIST, { recursive: true });
for (const f of fs.readdirSync(DIST)) if (f !== '_metadata') fs.rmSync(path.join(DIST, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
fs.cpSync(path.join(ROOT, 'src'), DIST, {
  recursive: true,
  filter: (p) => !/([\\/]src[\\/]locales|manifest\.js)$/.test(p),
});

// ---------- Listes ----------
const texts = Object.fromEntries(LISTS.map((l) => [l.id, fs.readFileSync(path.join(CACHE, `${l.id}.txt`), 'utf8')]));
const badfilters = new Set(LISTS.flatMap((l) => collectBadfilters(texts[l.id])));
const compileOne = (l, badRegexes) => compileList(texts[l.id], { module: l.module, trusted: l.trusted, extra: l.extra, badfilters, badRegexes });
const regexes = LISTS.flatMap((l) => compileOne(l).rules.map((r) => r.condition.regexFilter).filter(Boolean));
const badRegexes = await rejectedRegexes(regexes, path.join(ROOT, 'filters', 'regexes.json'));
const index = { builtAt: JSON.parse(fs.readFileSync(path.join(CACHE, 'fetched.json'), 'utf8')).at, badfilters: [...badfilters], lists: {} };
const LOT_BYTES = 48000;
const engineSource = runScriptlets.toString();
const report = [];

for (const list of LISTS) {
  const c = compileOne(list, badRegexes);
  write(`rules/${list.id}.json`, c.rules.map((r, i) => ({ id: i + 1, ...r })));
  write(`data/${list.id}.cosmetic.json`, c.cosmetic);
  const hashes = (a) => a.map(hash53).sort((x, y) => x - y);
  write(`data/${list.id}.hosts.json`, { exact: hashes(c.hosts.exact), soft: hashes(c.hosts.soft) });
  write(`data/${list.id}.popups.json`, { block: hashes(c.popups.block), allow: hashes(c.popups.allow) });

  // Scriptlets : lots par hôtes, chargés seulement sur les sites concernés ; entités laissées au worker.
  const table = scriptletTable(c.scriptlets);
  const dynamic = {};
  const negative = {};
  const fixed = [];
  for (const [host, calls] of Object.entries(table)) {
    if (host.startsWith('~')) { dynamic[host] = calls; negative[host] = calls; }
    else if (host.endsWith('.*')) dynamic[host] = calls;
    else fixed.push([host, calls]);
  }
  write(`data/${list.id}.scriptlets.json`, dynamic);
  // Les hôtes aux appels identiques sont rangés côte à côte pour partager leurs arguments.
  fixed.sort((a, b) => (JSON.stringify(a[1]) < JSON.stringify(b[1]) ? -1 : 1));
  const shards = [];
  let lot = [];
  let size = 0;
  const flush = () => {
    if (!lot.length) return;
    write(`page/lots/${list.id}-${shards.length}.js`, lotSource(lot, negative));
    const hosts = lot.map(([h]) => h);
    const own = new Set(hosts);
    shards.push(hosts.filter((h) => !parents(h).some((p) => own.has(p))).map((h) => (/^[\d.]+$/.test(h) ? `*://${h}/*` : `*://*.${h}/*`)));
    lot = [];
    size = 0;
  };
  for (const row of fixed) {
    lot.push(row);
    size += JSON.stringify(row).length;
    if (size > LOT_BYTES) flush();
  }
  flush();

  const { network, cosmetic, scriptlets, rules, unsupported } = c.report;
  index.lists[list.id] = {
    digest: hash53(texts[list.id]), total: network + cosmetic + scriptlets, rules,
    unsupported: Object.values(unsupported).reduce((a, b) => a + b, 0),
    shards, calls: fixed.flatMap(([h, calls]) => calls.map((x) => hash53(h + JSON.stringify(x)))),
  };
  report.push({ list: list.id, ...c.report, regex: c.rules.filter((r) => r.condition.regexFilter).length, lots: shards.length });
}
write('data/index.json', index);
write('rules/stealth.json', STEALTH.map((r, i) => ({ id: i + 1, ...r })));
write('rules/vital.json', VITAL.map((r, i) => ({ id: i + 1, ...r })));
write('rules/probe.json', [{ id: 1, priority: 1, action: { type: 'block' }, condition: { requestDomains: ['probe.nacre.invalid'] } }]);

function parents(host) {
  const out = [];
  for (let h = host; h.includes('.');) { h = h.slice(h.indexOf('.') + 1); out.push(h); }
  return out;
}

/** Un lot = table d'appels dédupliquée + bibliothèque. Seuls les appels de l'hôte courant s'exécutent. */
function lotSource(rows, negative) {
  const calls = [];
  const ids = new Map();
  const id = (c) => {
    const k = JSON.stringify(c);
    if (!ids.has(k)) ids.set(k, calls.push(c) - 1);
    return ids.get(k);
  };
  const hosts = Object.fromEntries(rows.map(([h, cs]) => [h, cs.map(id)]));
  const not = {};
  for (const [h, cs] of Object.entries(negative)) {
    const known = cs.map((c) => ids.get(JSON.stringify(c))).filter((i) => i !== undefined);
    if (known.length) not[h.slice(1)] = known;
  }
  return `(()=>{const C=${JSON.stringify(calls)},H=${JSON.stringify(hosts)},N=${JSON.stringify(not)};
const on=new Set(),off=new Set();for(let h=location.hostname;h;h=h.includes('.')?h.slice(h.indexOf('.')+1):''){
if(Object.hasOwn(H,h))H[h].forEach(i=>on.add(i));if(Object.hasOwn(N,h))N[h].forEach(i=>off.add(i));}
const run=[...on].filter(i=>!off.has(i)).map(i=>C[i]);if(run.length)(${engineSource})(run);})();\n`;
}

// ---------- Manifeste, langues, notices ----------
write('manifest.json', JSON.stringify(manifest(version), null, 2));
for (const [lang, texts] of Object.entries(LOCALES)) {
  write(`_locales/${lang}/messages.json`, Object.fromEntries(Object.entries(texts).map(([k, message]) => [k, { message }])));
}
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(DIST, 'LICENSE'));
write('THIRD_PARTY.md', `# Listes de filtres\n\nCompilées dans ce paquet, chacune sous sa licence.\n\n| Liste | Licence | Source |\n|---|---|---|\n${LISTS.map((l) => `| ${l.name} | ${l.license} | ${l.home} |`).join('\n')}\n\n# Données consultées en ligne\n\nHoraires des sponsors, seulement si la fonction est activée : SponsorBlock (https://sponsor.ajay.app), CC BY-NC-SA 4.0.\n`);

// ---------- Bilan ----------
const dirSize = (d) => fs.readdirSync(d, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).reduce((n, e) => n + fs.statSync(path.join(e.parentPath, e.name)).size, 0);
fs.writeFileSync(path.join(ROOT, 'filters', 'report.json'), JSON.stringify(report, null, 2));
console.table(report.map(({ unsupported, ...r }) => ({ ...r, unsupported: Object.values(unsupported).reduce((a, b) => a + b, 0) })));
const enabled = report.filter((r) => listById(r.list).enabled);
console.log(`Règles statiques actives par défaut : ${enabled.reduce((n, r) => n + r.rules, 0)} | regex : ${enabled.reduce((n, r) => n + r.regex, 0)} | paquet : ${(dirSize(DIST) / 1e6).toFixed(1)} Mo`);

if (args.has('--zip')) {
  const out = path.join(ROOT, 'release', `nacre-${version}.zip`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zipDirectory(DIST));
  console.log(`Archive : ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} Mo)`);
}
