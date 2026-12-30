/**
 * Mode invisible face à de vrais détecteurs : bibliothèques publiques et sites de démonstration.
 *   node tests/detectors.mjs <dossier> [sans|nacre|invisible…]
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

const [out = 'detecteurs', ...given] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
/** Bibliothèques telles que les sites les intègrent. Chaque code rend vrai si un bloqueur est vu. */
const LIBS = {
  fuckadblock: ['https://cdn.jsdelivr.net/npm/fuckadblock@3.2.1/fuckadblock.js', "new Promise(r=>{const f=new FuckAdBlock({checkOnLoad:false,resetOnEnd:true});f.on(true,()=>r(true));f.on(false,()=>r(false));f.check()})"],
  'just-detect-adblock': ['https://cdn.jsdelivr.net/npm/just-detect-adblock@1.1.0/+esm', "import('https://cdn.jsdelivr.net/npm/just-detect-adblock@1.1.0/+esm').then(async m=>{const a=m.detectAnyAdblocker??m.default?.detectAnyAdblocker;return a?await a():'?'})"],
  'detect-adblock': ['https://cdn.jsdelivr.net/npm/adblock-detect@1.0.5/dist/index.js', "import('https://cdn.jsdelivr.net/npm/adblock-detect@1.0.5/+esm').then(m=>new Promise(r=>(m.adblockDetect??m.default?.adblockDetect??m.default)(r)))"],
};
const SITES = {
  detectadblock: 'https://www.detectadblock.com/',
  blockadblock: 'https://blockadblock.com/',
  'adblock-tester': 'https://adblock-tester.com/',
  canyoublockit: 'https://canyoublockit.com/extreme-test/',
};
// Servie par la page elle-même : les listes bloquent le fichier d'origine, un site intègre donc sa propre copie.
const fab = await fetch(LIBS.fuckadblock[0]).then((r) => r.text());
LIBS.fuckadblock[0] = '/outils.js';
const server = http.createServer((q, r) => {
  if (q.url === '/outils.js') { r.setHeader('content-type', 'text/javascript'); r.end(fab); return; }
  r.setHeader('content-type', 'text/html');
  r.end('<!doctype html><title>x</title><body><p>page');
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });

async function run(profile) {
  const rows = {};
  let copy;
  if (profile !== 'sans') { copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-dt-')); copyDist(copy); }
  const chrome = await launch({ extension: copy });
  if (copy) {
    await chrome.worker();
    const ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
    const msg = (t, x = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>r.data??null)`);
    for (let i = 0; i < 40; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
    if (profile === 'invisible') { await msg('option', { id: 'stealth', on: true }); await sleep(800); }
  }
  await Promise.all([
    (async () => {
      const page = await chrome.page();
      for (const [name, [src, code]] of Object.entries(LIBS)) {
        await page.goto(`http://127.0.0.1:${server.address().port}/`, 300);
        rows[name] = await page.evaluate(`(async()=>{${code.startsWith('import') ? '' : `await new Promise((r,j)=>{const s=document.createElement('script');s.src='${src}';s.onload=r;s.onerror=()=>j(new Error('chargement'));document.head.append(s)});`}
          return Promise.race([${code},new Promise(r=>setTimeout(()=>r('sans réponse'),6000))])})().catch(e=>'erreur '+e.message)`).catch((e) => e.message);
      }
    })(),
    ...Object.entries(SITES).map(async ([name, url]) => {
      const page = await chrome.page();
      await page.size(1280, 900, false, 1);
      await page.goto(url, 7000).catch(() => {});
      rows[name] = await page.evaluate("document.title+' | '+document.body.innerText.replace(/\\s+/g,' ').slice(0,420)").catch((e) => e.message);
      await page.screenshot(path.join(out, `${profile}-${name}.png`)).catch(() => {});
    }),
  ]);
  await chrome.close();
  if (copy) fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
  return rows;
}
const profiles = given.length ? given : ['sans', 'nacre', 'invisible'];
const all = await Promise.all(profiles.map(run));
for (const k of [...Object.keys(LIBS), ...Object.keys(SITES)]) { console.log(`\n# ${k}`); profiles.forEach((p, i) => console.log(`  ${p.padEnd(10)}`, all[i][k])); }
process.exit(0);
