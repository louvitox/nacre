/**
 * Mise à jour réelle, avec téléchargement des listes. Le paquet est vieilli artificiellement : des
 * règles manquent, d'autres sont périmées. Nécessite un accès à Internet.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, it } from 'node:test';
import { DIST, copyDist, launch, sleep } from '../tools/chrome.mjs';

let copy;
let chrome;
let ui;
let worker;
const msg = (t, x = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
const MISSING = 40;

before(async () => {
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-up-'));
  copyDist(copy);
  const edit = (f, fn) => { const p = path.join(copy, f); const v = JSON.parse(fs.readFileSync(p, 'utf8')); fs.writeFileSync(p, JSON.stringify(fn(v) ?? v)); };
  edit('rules/easylist.json', (r) => {
    const kept = r.slice(MISSING);
    kept.push({ id: 900001, priority: 100, action: { type: 'block' }, condition: { requestDomains: ['perime.test'] } });
    return kept;
  });
  edit('data/index.json', (i) => { i.lists.easylist.digest = 1; i.lists['ubo-privacy'].digest = 1; i.lists['ubo-privacy'].total *= 9; });
  chrome = await launch({ extension: copy });
  worker = await chrome.worker();
  ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
  for (let i = 0; i < 40; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
}, { timeout: 30000 });
after(async () => { await chrome?.close(); fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 }); });

it('n’applique que l’écart avec le paquet', { timeout: 60000 }, async () => {
  const before = (await msg('diagnose')).dynamicRules;
  const t0 = Date.now();
  // Le message peut durer plus que la patience du protocole : on suit l'avancement.
  await ui.evaluate(`void chrome.runtime.sendMessage({t:'updateLists',ids:['easylist','ubo-privacy']}).then(r=>{window.maj=r})`);
  let r = null;
  for (let i = 0; i < 100 && !r; i++) { await sleep(300); r = await ui.evaluate('window.maj??null'); }
  console.log('résultat', JSON.stringify(r.data), `${Date.now() - t0} ms`);
  assert.equal(r.data.easylist, 'updated');
  const list = (await msg('lists')).find((l) => l.id === 'easylist');
  assert.ok(list.added >= MISSING, `${list.added} règles ajoutées`);
  assert.ok(list.removed >= 1);
  const d = await msg('diagnose');
  console.log({ ajoutées: list.added, retirées: list.removed, dynamiques: d.dynamicRules, moteur: `${d.engine.ms} ms` });
  assert.ok(d.dynamicRules >= before + MISSING);
  assert.equal(d.engine.skipped, 0);
  assert.deepEqual(d.engine.errors, []);
  const off = await worker.evaluate('chrome.declarativeNetRequest.getDisabledRuleIds({rulesetId:"easylist"})');
  assert.ok(off.includes(900001), 'la règle périmée est neutralisée');
});

it('refuse une liste de taille anormale et garde l’ancienne', async () => {
  const l = (await msg('lists')).find((x) => x.id === 'ubo-privacy');
  assert.equal(l.error, 'implausible');
  assert.equal(l.added, 0);
});

it('une seconde vérification ne change rien', { timeout: 40000 }, async () => {
  const ids = (await msg('diagnose')).dynamicRules;
  assert.deepEqual(await msg('updateLists', { ids: ['easylist'] }), { easylist: 'current' });
  assert.equal((await msg('diagnose')).dynamicRules, ids);
});
