/**
 * Mode invisible, dans un vrai Chrome, face aux méthodes de détection courantes.
 * Chaque détecteur est joué avec et sans le mode : sans lui, il doit voir Nacre, sinon l'essai ne prouve rien.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { STEALTH } from '../src/core/stealth.js';
import { DIST, copyDist, launch, sleep } from '../tools/chrome.mjs';

/** Classes réellement masquées par EasyList : les appâts célèbres (« adsbox ») y sont déjà exemptés. */
const BAITS = JSON.parse(fs.readFileSync(path.join(DIST, 'data/easylist.cosmetic.json'), 'utf8')).simple.split(' ').filter((s) => /^\.(ad-banner|ad-box|ads-banner|ad-b)/.test(s)).slice(0, 4).map((s) => s.slice(1)).join(' ');

/** Chaque détecteur rend `true` s'il voit un bloqueur. */
const DETECTORS = {
  appatTaille: `const d=document.createElement('div');d.className='${BAITS}';d.innerHTML='&nbsp;';document.body.append(d);await wait(600);
    const v=d.offsetHeight===0||d.clientHeight===0||d.offsetParent===null||d.getBoundingClientRect().height===0||!d.getClientRects().length;d.remove();return v`,
  appatStyle: `const d=document.createElement('div');d.className='${BAITS}';d.textContent='x';document.body.append(d);await wait(600);
    const c=getComputedStyle(d);const v=c.display==='none'||c.getPropertyValue('display')==='none'||c.visibility==='hidden';d.remove();return v`,
  scriptRegie: `return new Promise(r=>{const s=document.createElement('script');s.src='http://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';s.onload=()=>r(!window.adsbygoogle?.loaded);s.onerror=()=>r(true);document.head.append(s)})`,
  scriptAutre: `return new Promise(r=>{const s=document.createElement('script');s.src='http://adnxs.com/seg.js';s.onload=()=>r(false);s.onerror=()=>r(true);document.head.append(s)})`,
  fetchRegie: `try{const r=await fetch('http://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',{mode:'no-cors'});return r.redirected||r.url.startsWith('chrome')}catch{return true}`,
  fetchAutre: `try{await fetch('http://adnxs.com/seg.js',{mode:'no-cors'});return false}catch{return true}`,
  xhr: `return new Promise(r=>{const x=new XMLHttpRequest();x.onload=()=>r(x.status!==200||x.responseURL.startsWith('chrome'));x.onerror=()=>r(true);x.open('GET','http://adnxs.com/x.js');x.send()})`,
  appatLocal: `return new Promise(r=>{const s=document.createElement('script');s.src='/ads/banner_ads.js';s.onload=()=>r(!window.canRunAds);s.onerror=()=>r(true);document.head.append(s)})`,
};
/** Ces contrôles ne cherchent pas Nacre mais des fonctions truquées : ils doivent rester muets dans les deux cas. */
const INTEGRITY = `const native=(f,n)=>Function.prototype.toString.call(f)==='function '+n+'() { [native code] }'&&f.name===n;
  const g=(o,k)=>Object.getOwnPropertyDescriptor(o,k).get;
  return [native(fetch,'fetch'),native(XMLHttpRequest,'XMLHttpRequest'),native(getComputedStyle,'getComputedStyle'),native(Element.prototype.getBoundingClientRect,'getBoundingClientRect'),
    native(g(HTMLElement.prototype,'offsetHeight'),'get offsetHeight'),native(Function.prototype.toString,'toString'),new XMLHttpRequest() instanceof XMLHttpRequest,
    new XMLHttpRequest().constructor===XMLHttpRequest,Object.keys(window).every(k=>!/nacre/i.test(k)),!document.documentElement.outerHTML.includes('chrome-extension')]`;
/** Ce qu'une page normale doit toujours obtenir. */
const NORMAL = `const st=document.createElement('style');st.textContent='.ads-menu{display:none}';document.head.append(st);
  const el=(c,s)=>{const d=document.createElement('div');d.className=c;d.style.cssText=s||'';d.textContent='x';document.body.append(d);return d};
  const a=el('ads-menu'),b=el('adsbox','display:none'),c=el('contenu');await wait(500);
  const missing=await fetch('/absent').then(r=>r.status);const lost=await fetch('http://port-ferme.test:9/x').then(()=>1,e=>e.name);
  const img=await new Promise(r=>{const i=new Image();i.onload=()=>r('load');i.onerror=()=>r('error');i.src='http://port-ferme.test:9/photo.png'});
  const x=await new Promise(r=>{const q=new XMLHttpRequest();q.responseType='json';q.onload=()=>r([q.status,q.response.ok,q.responseURL]);q.open('GET','/data.json');q.send()});
  return JSON.stringify([a.offsetHeight,getComputedStyle(a).display,b.offsetHeight,c.offsetHeight>0,missing,lost,img,x])`;

const WALL = '<p>article</p><div style="position:fixed;inset:0;background:#fff;z-index:999"><h2>Merci de désactiver votre bloqueur de publicité</h2></div>';

let server; let copy; let chrome; let ui; let page; let log = [];
const msg = (t, extra = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...extra })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
const run = (code) => page.evaluate(`(async()=>{const wait=(ms)=>new Promise(r=>setTimeout(r,ms));${code}})()`);
async function verdicts() {
  const out = {};
  for (const [name, code] of Object.entries(DETECTORS)) { await page.goto('http://site.test/', 300); out[name] = await run(code); }
  return out;
}

before(async () => {
  server = http.createServer((req, res) => {
    log.push(req.headers.host);
    const p = req.url.split('?')[0];
    res.setHeader('access-control-allow-origin', '*');
    if (p === '/absent') { res.statusCode = 404; res.end(); }
    else if (p === '/data.json') { res.setHeader('content-type', 'application/json'); res.end('{"ok":true}'); }
    else if (p.endsWith('.js')) { res.setHeader('content-type', 'text/javascript'); res.end('window.canRunAds=true'); }
    else { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(`<!doctype html><title>x</title><body>${p === '/mur' ? WALL : '<p>page</p>'}`); }
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-inv-'));
  copyDist(copy);
  chrome = await launch({ extension: copy, args: [`--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP *:443 127.0.0.1:9`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstModeV2'] });
  await chrome.worker();
  ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
  page = await chrome.page();
  for (let i = 0; i < 60; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
}, { timeout: 60000 });
after(async () => { await chrome?.close(); server?.close(); if (copy) fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 }); });

describe('Mode invisible', { timeout: 100000 }, () => {
  let normal;
  before(async () => { await page.goto('http://site.test/', 300); normal = await run(NORMAL); });
  it('sans le mode, les détecteurs voient bien Nacre', async () => {
    const v = await verdicts();
    console.log('sans :', JSON.stringify(v));
    assert.ok(Object.values(v).filter(Boolean).length >= 6, JSON.stringify(v));
  });
  it('avec le mode, plus aucun ne le voit', async () => {
    await msg('option', { id: 'stealth', on: true });
    await sleep(800);
    assert.deepEqual((await msg('diagnose')).engine.errors, []);
    log = [];
    const v = await verdicts();
    console.log('avec :', JSON.stringify(v));
    assert.deepEqual(Object.entries(v).filter(([, x]) => x), []);
    assert.deepEqual(log.filter((h) => h !== 'site.test' && h !== 'wpad'), [], 'aucune régie contactée pour autant');
  });
  it('Chrome accepte chaque expression du mode', async () => {
    for (const r of STEALTH.filter((x) => x.condition.regexFilter)) {
      const v = await ui.evaluate(`chrome.declarativeNetRequest.isRegexSupported({regex:${JSON.stringify(r.condition.regexFilter)}})`);
      assert.equal(v.isSupported, true, `${r.condition.regexFilter} ${v.reason}`);
    }
  });
  it('les fonctions du navigateur ont l’air intactes', async () => {
    await page.goto('http://site.test/', 300);
    const r = await run(INTEGRITY);
    assert.ok(r.every(Boolean), JSON.stringify(r));
  });
  it('les pages ordinaires obtiennent les mêmes réponses qu’avant', async () => {
    await page.goto('http://site.test/', 300);
    assert.equal(await run(NORMAL), normal);
  });
  it('un mur affiché malgré tout est retiré', async () => {
    await page.goto('http://site.test/mur', 2000);
    assert.equal(await page.evaluate("getComputedStyle(document.querySelector('div')).display"), 'none');
  });
  it('un site ne peut pas trouver l’extension par ses fichiers', async () => {
    await page.goto('http://site.test/', 300);
    for (const f of ['resources/noop.js', 'icons/on-16.png', 'manifest.json']) {
      assert.equal(await run(`return fetch('chrome-extension://${chrome.extensionId}/${f}').then(()=>'trouvé',()=>'rien')`), 'rien', f);
    }
  });
  it('se coupe site par site', async () => {
    await msg('setSite', { host: 'site.test', feature: 'scripts', on: false });
    await sleep(800);
    await page.goto('http://site.test/', 300);
    assert.equal(await run(DETECTORS.scriptAutre), true);
  });
});
