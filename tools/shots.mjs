/**
 * Captures de l'interface dans tous ses états, pour relecture visuelle.
 * Les compteurs sont remplis avec des données d'essai, dans un profil jetable.
 *   node tools/shots.mjs <dossier> [langue du navigateur]
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { copyDist, launch, sleep } from './chrome.mjs';

const out = process.argv[2] ?? 'captures';
fs.mkdirSync(out, { recursive: true });
const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(`<h1>Journal</h1>${['adnxs.com', 'pubmatic.com', 'ads.rubiconproject.com', 'static.hotjar.com', 'sb.scorecardresearch.com', 'cdn.taboola.com', 'static.criteo.net'].map((h) => `<script src="http://${h}/a.js"></script><script src="http://${h}/b.js"></script>`).join('')}`); });
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-shots-'));
copyDist(copy);
const chrome = await launch({ extension: copy, lang: process.argv[3] ?? 'fr', args: [`--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP *:443 127.0.0.1:9`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode'] });
const worker = await chrome.worker();
await sleep(1500);
// Données d'essai déposées avant toute lecture par le worker.
await worker.evaluate(`(()=>{const days={};for(let i=0;i<200;i++){const d=new Date();d.setDate(d.getDate()-i);const k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');const w=[0,6].includes(d.getDay())?.5:1;const b=Math.round((520+Math.sin(i*1.7)*190)*w);days[k]={ads:b,trackers:Math.round(b*.72),popups:i%4,threats:i%17===0?1:0,links:Math.round(b*.05),banners:3+i%5,savedMs:b*34}}
return chrome.storage.local.set({stats:{since:Date.now()-200*864e5,days,domains:{'doubleclick.net':['ads',9214],'google-analytics.com':['trackers',6120],'criteo.net':['trackers',3377],'taboola.com':['ads',2950],'hotjar.com':['trackers',1408],'pubmatic.com':['ads',1190]},resourceMs:118,samples:60}})})()`);
const site = await chrome.page();
await site.goto('http://www.journal.test/', 1200);
const id = await worker.evaluate('chrome.tabs.query({}).then(t=>t.find(x=>x.url?.includes("journal.test")).id)');
const base = `chrome-extension://${chrome.extensionId}/ui/`;
const page = await chrome.page();
const msg = (t, x = {}) => page.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })})`);

const popup = async (name, dark, action) => {
  await page.size(360, 600, dark);
  await page.goto(`${base}popup.html?tab=${id}`, 500);
  if (action) { await page.evaluate(action); await sleep(700); }
  const height = await page.evaluate('Math.max(470, document.querySelector("#app").scrollHeight)');
  await page.size(360, height, dark);
  await sleep(150);
  await page.screenshot(path.join(out, `popup-${name}.png`));
  return height;
};
const options = async (name, hash, dark, w = 1280, h = 860, action) => {
  await page.size(w, h, dark, 1);
  await page.goto('about:blank', 0);
  await page.goto(`${base}options.html#${hash}`, 600);
  if (action) { await page.evaluate(action); await sleep(900); }
  await page.screenshot(path.join(out, `options-${name}.png`), { captureBeyondViewport: false });
};

const heights = { clair: await popup('clair', false), sombre: await popup('sombre', true) };
heights.detail = await popup('detail', false, 'document.querySelector(".trio button").click()');
heights.ajuster = await popup('ajuster', true, 'document.querySelector("[data-go=tune]").click()');
heights.protection = await popup('protection', false, 'document.querySelector("[data-go=protection]").click()');
heights.coupe = await popup('coupe', false, 'document.querySelector(".pearl").click()');
await msg('power', { on: true });
console.log('Hauteurs du popup', heights);
await options('apercu-clair', 'overview', false);
await options('apercu-sombre', 'overview', true);
await options('protection', 'protection', false, 1280, 1500);
await options('filtres', 'filters', true, 1280, 1300);
await options('confidentialite', 'privacy', false);
await msg('setSite', { host: 'journal.test', mode: 'allow-ads' });
await msg('setSite', { host: 'exemple.fr', mode: 'off', minutes: 60 });
await options('sites', 'sites', false);
await options('langue', 'language', false);
await options('avance', 'advanced', true, 1280, 1100, 'document.querySelector("#main .btn:not(.primary)").click()');
await options('apropos', 'about', false);
await options('etroit', 'overview', false, 420, 900);
const threat = fs.readFileSync('filters/cache/urlhaus.txt', 'utf8').match(/^\|\|([a-z][a-z0-9.-]+\.[a-z]+)\^/m)[1];
await page.size(1280, 760, false, 1);
await page.goto(`http://${threat}/`, 900);
await page.screenshot(path.join(out, 'avertissement.png'));
await chrome.close();
server.close();
fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
process.exit(0);
