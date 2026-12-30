/** Fenêtre de la barre d'outils : chaque commande est pressée par un vrai clic, et son effet vérifié dans les réglages. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

let server; let copy; let chrome; let ui; let pop; let id; let site;
const msg = (t, x = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
const settings = async () => (await msg('settings')).settings;
const open = async (view, tab = id) => {
  await pop.goto(`chrome-extension://${chrome.extensionId}/ui/popup.html?tab=${tab}`, 350);
  if (view) await press(`[data-go=${view}]`);
};
async function press(sel, n = 0) {
  const p = await pop.evaluate(`(()=>{document.getAnimations().forEach(a=>a.finish());const e=document.querySelectorAll(${JSON.stringify(sel)})[${n}];if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  assert.ok(p, `absent : ${sel} ${n}`);
  await pop.click(...p);
  await sleep(450);
}
const pill = () => pop.evaluate("!document.querySelector('.pill').hidden");

before(async () => {
  server = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<div class="cible">x</div><p>page</p><script src="http://adnxs.com/a.js"></script>'); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-pop-'));
  copyDist(copy);
  chrome = await launch({ extension: copy, lang: 'fr', args: [`--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP *:443 127.0.0.1:9`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstModeV2'] });
  const worker = await chrome.worker();
  ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
  for (let i = 0; i < 60; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
  site = await chrome.page('http://www.journal.test/');
  await sleep(800);
  id = await worker.evaluate('chrome.tabs.query({}).then(t=>t.find(x=>x.url?.includes("journal.test")).id)');
  pop = await chrome.page();
  await pop.size(360, 600, false, 1);
}, { timeout: 60000 });
after(async () => { await chrome?.close(); server?.close(); if (copy) fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 }); });
beforeEach(() => msg('reset', { what: 'settings' }));

describe('Fenêtre', { timeout: 100000 }, () => {
  it('les quatre commandes rapides agissent et reviennent', async () => {
    const read = async () => { const s = await settings(); return [s.options.stealth, s.options.sponsors, s.modules.cookies, s.modules.popups]; };
    await open();
    assert.equal(await pill(), false);
    const start = await read();
    for (let i = 0; i < 4; i++) {
      await press('.tile', i);
      if (i === 1) {
        assert.deepEqual(await read(), start, 'rien n’est activé avant l’accord');
        await press('[data-act=refuse]');
        assert.deepEqual(await read(), start);
        await press('.tile', i);
        assert.match(await pop.evaluate('document.body.innerText'), /adresse IP/);
        await press('[data-act=agree]');
      }
      const now = await read();
      assert.deepEqual(now, start.map((v, k) => (k === i ? !v : v)), `commande ${i}`);
      assert.equal(await pop.evaluate(`document.querySelectorAll('.tile')[${i}].getAttribute('aria-checked')`), String(now[i]));
      if (i === 2) assert.match(await pop.evaluate("document.querySelector('[data-go=protection]').innerText"), /Personnalisé/);
      await press('.tile', i);
      assert.deepEqual(await read(), start);
    }
    assert.equal(await pill(), true, 'propose de recharger');
  });
  it('protection : niveau, chaque module, mise à jour des listes', async () => {
    await open('protection');
    await press('.seg button', 2);
    assert.equal((await msg('settings')).level, 'strict');
    await press('.seg button', 1);
    const names = Object.keys((await settings()).modules);
    assert.equal(await pop.evaluate("document.querySelectorAll('.switch').length"), names.length);
    for (const [i, name] of names.entries()) { await press('.switch', i); assert.equal((await settings()).modules[name], false, name); }
    assert.equal(await pop.evaluate("[...document.querySelectorAll('.switch')].indexOf(document.activeElement)"), names.length - 1, 'le clavier garde sa place');
    // Réseau coupé dans cet essai : l'échec doit être dit, et le bouton rendu.
    await press('.group .btn');
    for (let i = 0; i < 40 && !(await pop.evaluate("document.querySelector('.toast')?.innerText")); i++) await sleep(250);
    assert.match(await pop.evaluate("document.querySelector('.toast').innerText"), /Listes à jour|injoignables/);
    assert.equal(await pop.evaluate("document.querySelector('.group .btn').disabled"), false);
  });
  it('aide : fonctions, éléments réaffichés, remise à zéro', async () => {
    await msg('userFilters', { text: 'journal.test##.cible\nautre.test##.x\njournal.test##+js(set, a, true)' });
    await open('tune');
    for (const [i, f] of ['cosmetic', 'scripts', 'consent', 'popups'].entries()) { await press('.switch', i); assert.ok((await settings()).sites['journal.test'].off.includes(f), f); }
    await press('[data-act=show]');
    assert.equal((await settings()).userFilters, 'autre.test##.x\njournal.test##+js(set, a, true)', 'les autres filtres restent');
    assert.equal(await pop.evaluate("document.querySelectorAll('[data-act=show]').length"), 0);
    await press('[data-act=reset]');
    assert.deepEqual((await settings()).sites, {});
    assert.equal(await pop.evaluate("document.querySelectorAll('[data-act=reset]').length"), 0, 'plus rien à remettre à zéro');
  });
  it('aide : pause et rapport', async () => {
    await open('tune');
    await chrome.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite'] }).catch(() => {});
    await press('[data-act=report]');
    assert.equal(await pop.evaluate("document.querySelector('.toast')?.innerText"), 'Rapport copié');
    const text = await pop.evaluate('navigator.clipboard.readText()').catch(() => '');
    if (text) { assert.match(text, process.env.CHROME_PATH?.includes('msedge') ? /Microsoft Edge \d+/ : /Google Chrome \d+/); assert.match(text, /site: www\.journal\.test/); assert.match(text, /adnxs\.com \(ads\)/); }
    await press('.seg button', 0);
    const r = (await settings()).sites['journal.test'];
    assert.equal(r.mode, 'off');
    assert.ok(r.until > Date.now());
  });
  it('perle, durée de pause et site', async () => {
    await open();
    await press('.site .seg button', 1);
    assert.equal((await settings()).sites['journal.test'].mode, 'allow-ads');
    await press('.site .seg button', 0);
    assert.deepEqual((await settings()).sites, {});
    await press('.pearl');
    await sleep(400);
    assert.equal((await settings()).enabled, false);
    assert.equal(await pop.evaluate("document.querySelectorAll('.tile').length"), 0);
    await press('.site .seg button', 2);
    assert.ok((await settings()).pausedUntil > Date.now() + 50 * 6e4);
    await press('.pearl');
    await sleep(400);
    assert.equal((await settings()).enabled, true);
  });
  it('hors d’un site : rien de cassé, rien d’inutile', async () => {
    await open(null, 999999);
    assert.equal(await pop.evaluate("document.querySelectorAll('.tile').length"), 4);
    assert.equal(await pop.evaluate("document.querySelectorAll('[data-go=pick],[data-go=tune],.trio').length"), 0);
    await press('.tile', 0);
    assert.equal(await pill(), false, 'aucun onglet à recharger');
  });
  it('les réglages demandent le même accord', async () => {
    await pop.goto(`chrome-extension://${chrome.extensionId}/ui/options.html#protection`, 500);
    const flip = "[...document.querySelectorAll('.row')].find(r=>/sponsors/i.test(r.innerText)).querySelector('.switch').click()";
    await pop.evaluate(flip);
    await sleep(400);
    assert.equal((await settings()).options.sponsors, false);
    await press('dialog button', 0);
    assert.equal((await settings()).options.sponsors, false);
    await pop.evaluate(flip);
    await sleep(400);
    await press('dialog button', 1);
    assert.equal((await settings()).options.sponsors, true);
  });
  it('« Recharger » recharge bien l’onglet', async () => {
    await site.evaluate('window.avant=1');
    await open();
    await press('.tile', 0);
    await press('.pill').catch(() => {});
    await sleep(800);
    assert.equal(await site.evaluate('window.avant??0'), 0);
  });
});
