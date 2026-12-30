/** Langues dans un vrai Chrome : détection, repli, changement immédiat, conservation après redémarrage. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { LOCALES } from '../src/locales/index.js';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

const SECTIONS = ['overview', 'protection', 'filters', 'privacy', 'sites', 'general', 'language', 'advanced', 'about'];
const KEYS = new Set(Object.keys(LOCALES.en));
let copy;
let server;
before(async () => {
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-langue-'));
  copyDist(copy);
  server = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<h1 id="titre">Page</h1><script src="http://adnxs.com/a.js"></script>'); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
});
after(() => { server.close(); for (let i = 1; i <= n; i++) fs.rmSync(`${copy}-${i}`, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); });

let n = 0;
const start = async (lang, opts = {}) => {
  // Chrome écrit dans le dossier de l'extension : une copie par navigateur, sauf si le profil est repris.
  const own = opts.profile ? copy : `${copy}-${++n}`;
  if (!opts.profile) copyDist(own);
  const chrome = await launch({ extension: own, lang, args: [`--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP *:443 127.0.0.1:9`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstModeV2'], ...opts });
  const worker = await chrome.worker();
  const base = `chrome-extension://${chrome.extensionId}/ui/`;
  const page = await chrome.page(`${base}options.html`);
  const msg = (t, x = {}) => page.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
  for (let i = 0; i < 60; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
  return { chrome, worker, base, page, msg };
};
const nav = (page) => page.evaluate('[...document.querySelectorAll("#nav a span")].map(e=>e.textContent).join("|")');
const expected = (lang) => ['nOverview', 'nProtection', 'nFilters', 'nPrivacy', 'nSites', 'nGeneral', 'nLanguage', 'nAdvanced', 'nAbout'].map((k) => LOCALES[lang][k]).join('|');
/** Textes propres à une autre langue : trahissent un écran resté dans l'ancienne. */
const strangers = (text, lang) => Object.entries(LOCALES).filter(([l]) => l !== lang).flatMap(([l, all]) => Object.entries(all)
  .filter(([k, v]) => v.length > 14 && !/\$\d/.test(v) && !['appName', 'appDesc', 'nLanguage'].includes(k) && !Object.values(LOCALES[lang]).includes(v) && text.includes(v)).map(([k]) => `${l}.${k}`));

describe('langue du navigateur', { concurrency: 3 }, () => {
  for (const [browser, lang] of [['fr', 'fr'], ['en-GB', 'en'], ['de', 'de'], ['es', 'es'], ['it', 'it'], ['pt-BR', 'en']]) {
    it(`${browser} → ${lang}, sur tous les écrans`, async () => {
      const { chrome, worker, base, page } = await start(browser);
      try {
        const site = await chrome.page('http://journal.test/');
        const id = await worker.evaluate('chrome.tabs.query({}).then(t=>t.find(x=>x.url?.includes("journal.test")).id)');
        const errors = [];
        await page.send('Runtime.enable');
        chrome.on((m) => { if (m.sessionId === page.sessionId && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); });
        const check = async (name) => {
          const [text, nodes, html] = await page.evaluate(`[document.body.innerText,[...document.querySelectorAll('body *')].flatMap(e=>[e.childElementCount?'':e.textContent,e.title,e.ariaLabel,e.placeholder]).filter(Boolean),document.documentElement.lang]`);
          assert.equal(html, lang, name);
          assert.ok(text.length > 40, `${name} vide`);
          assert.deepEqual(nodes.filter((n) => KEYS.has(n) && !Object.values(LOCALES[lang]).includes(n) || /\$\d|undefined/.test(n)), [], name);
          assert.deepEqual(strangers(text, lang), [], name);
          const wide = await page.evaluate('document.getAnimations().forEach(a=>a.finish()),[...document.querySelectorAll("body *")].filter(e=>!e.closest("svg")&&(e.getBoundingClientRect().right>innerWidth+1||(e.matches(".seg button,.btn,.trio span,.tile b,.tile small,h1")&&e.scrollWidth>e.clientWidth+1))).map(e=>e.localName+"."+e.className+":"+e.textContent.slice(0,40)+" "+e.scrollWidth+">"+e.clientWidth)');
          assert.deepEqual(wide, [], `${name} déborde`);
        };
        await page.size(1200, 900, false, 1);
        for (const s of SECTIONS) {
          await page.goto('about:blank', 0);
          await page.goto(`${base}options.html#${s}`, 300);
          await check(s);
        }
        assert.equal(await nav(page), expected(lang));
        await page.size(360, 600, false, 1);
        await page.goto(`${base}popup.html?tab=${id}`, 400);
        await check('fenêtre');
        assert.ok(await page.evaluate('document.documentElement.scrollHeight') <= 600, 'plus haute que la limite de Chrome');
        for (const v of ['protection', 'tune']) {
          await page.goto(`${base}popup.html?tab=${id}`, 300);
          await page.evaluate(`document.querySelector('[data-go=${v}]').click()`);
          await sleep(400);
          await check(v);
          assert.ok(await page.evaluate('document.documentElement.scrollHeight') <= 600, `${v} plus haut que la limite de Chrome`);
        }
        assert.deepEqual(errors, []);
        await site.close();
      } finally { await chrome.close(); }
    });
  }
});

describe('choix manuel', () => {
  it('immédiat sur toutes les pages ouvertes, puis conservé après redémarrage de Chrome', async () => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-profil-'));
    let s = await start('fr', { profile, keep: true });
    const site = await s.chrome.page('http://journal.test/');
    const id = await s.worker.evaluate('chrome.tabs.query({}).then(t=>t.find(x=>x.url?.includes("journal.test")).id)');
    const popup = await s.chrome.page(`${s.base}popup.html?tab=${id}`);
    await sleep(400);
    assert.match(await popup.evaluate('document.body.innerText'), new RegExp(LOCALES.fr.stOn));
    await s.page.goto('about:blank', 0);
    await s.page.goto(`${s.base}options.html#language`, 400);
    assert.equal(await s.page.evaluate('document.querySelectorAll("input[name=language]").length'), 6);
    // Vrai clic sur « Deutsch », comme un utilisateur.
    const [x, y] = await s.page.evaluate('(()=>{const r=document.querySelector("input[value=de]").closest("label").getBoundingClientRect();return [r.x+80,r.y+r.height/2]})()');
    await s.page.click(x, y);
    await sleep(700);
    assert.equal(await nav(s.page), expected('de'));
    assert.match(await popup.evaluate('document.body.innerText'), new RegExp(LOCALES.de.stOn), 'fenêtre déjà ouverte');
    assert.equal(await s.page.evaluate('document.activeElement.value'), 'de', 'le clavier reste sur le choix');
    // Le sélecteur d'éléments, injecté dans la page, suit aussi.
    await s.msg('pickElement', { tabId: id });
    await sleep(300);
    const { root } = await site.send('DOM.getDocument', { depth: -1, pierce: true });
    assert.ok(JSON.stringify(root).includes(LOCALES.de.pickHint));
    await s.chrome.close();

    s = await start('fr', { profile });
    assert.equal((await s.msg('settings')).settings.language, 'de');
    assert.equal(await nav(s.page), expected('de'));
    await s.msg('pref', { key: 'language', value: 'auto' });
    await sleep(500);
    assert.equal(await nav(s.page), expected('fr'));
    await s.chrome.close();
  });
});
