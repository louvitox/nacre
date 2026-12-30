/**
 * Parcours réel sur YouTube : accueil, actualisation, recherche, vidéo, vidéo suivante, commentaires.
 *   node tests/youtube.mjs <dossier> [profil…]
 * `pubs` : publicités permises sur le site. `garde` : flux vidéo coupé, pour vérifier que Nacre s'efface.
 * `maj` : après une vraie mise à jour des listes chez leurs éditeurs.
 * Profils : sans, leger, equilibre, strict, ou « -module » pour couper un module (ex. -cookies).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

const [out = 'youtube', ...given] = process.argv.slice(2);
const PROFILES = given.length ? given : ['sans', 'equilibre', 'strict'];
const LEVELS = { leger: 'essential', equilibre: 'balanced', strict: 'strict' };
fs.mkdirSync(out, { recursive: true });

const STATE = `(()=>{
  const q=(s)=>document.querySelector(s), v=q('video.html5-main-video')??q('video'), pl=q('.html5-video-player');
  const mid=document.elementFromPoint(innerWidth/2,innerHeight/2);
  const seen=(e)=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
  const dialogs=[...document.querySelectorAll('tp-yt-paper-dialog,ytd-consent-bump-v2-lightbox,ytd-enforcement-message-view-model,tp-yt-iron-overlay-backdrop')].filter(seen).map(e=>e.localName);
  return {page:location.pathname+location.search.slice(0,16),texte:document.body?.innerText.length??0,
    vignettes:[...document.querySelectorAll('ytd-rich-item-renderer,yt-lockup-view-model,ytd-video-renderer,ytd-compact-video-renderer')].filter(seen).length,
    comm:document.querySelectorAll('ytd-comment-thread-renderer').length,
    temps:v?+v.currentTime.toFixed(1):null,duree:v?Math.round(v.duration||0):null,pub:!!pl?.classList.contains('ad-showing'),
    erreur:seen(q('.ytp-error'))?q('.ytp-error').innerText.slice(0,60):'',
    dialogues:dialogs.join(' '),defil:getComputedStyle(document.body).overflow+'/'+getComputedStyle(document.documentElement).overflow,centre:mid?.localName??''}})()`;

async function run(profile) {
  const ext = profile !== 'sans';
  let copy;
  if (ext) { copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-yt-')); copyDist(copy); }
  const chrome = await launch({ extension: copy, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  const rows = {};
  let ui;
  const errors = [];
  try {
    if (ext) {
      await chrome.worker();
      ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
      const msg = (t, x = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data})`);
      for (let i = 0; i < 40; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
      if (LEVELS[profile]) await msg('level', { level: LEVELS[profile] });
      else if (profile === 'maj') {
        await ui.evaluate("chrome.runtime.sendMessage({t:'updateLists'}).then(r=>{globalThis.fini=r}),1");
        let r;
        for (let i = 0; i < 80 && !r; i++) { await sleep(500); r = await ui.evaluate('globalThis.fini'); }
        rows['mise à jour'] = [r, (await msg('diagnose')).listErrors];
      } else if (profile === 'pubs') await msg('setSite', { host: 'youtube.com', mode: 'allow-ads' });
      else if (profile.startsWith('-')) await msg('module', { id: profile.slice(1), on: false });
    }
    const page = await chrome.page();
    if (profile === 'garde') {
      await page.size(1280, 900, false, 1);
      await page.send('Network.enable');
      await page.send('Network.setBlockedURLs', { urls: ['*googlevideo.com/videoplayback*'] });
      await page.goto('https://www.youtube.com/watch?v=9bZkp7q19f0', 3000);
      rows['flux coupé'] = await page.evaluate(STATE);
      const rule = () => ui.evaluate("chrome.runtime.sendMessage({t:'settings'}).then(r=>r.data.settings.sites)");
      for (let i = 0; i < 30 && !(await rule())['youtube.com']; i++) await sleep(1000);
      rows['exception posée'] = await rule();
      await page.send('Network.setBlockedURLs', { urls: [] });
      await sleep(1500);
      await page.goto('https://www.youtube.com/watch?v=9bZkp7q19f0', 6000);
      const at = Date.now();
      const time = () => page.evaluate("document.querySelector('video.html5-main-video')?.currentTime??0");
      while (!(await time()) && Date.now() - at < 15000) await sleep(250);
      rows['flux rétabli'] = { ...await page.evaluate(STATE), demarre: (await time()) > 0 ? `<=${6000 + Date.now() - at} ms` : 'NON' };
      await page.screenshot(path.join(out, 'garde.png'));
      await chrome.close();
      return { rows, errors };
    }
    await page.size(1280, 900, false, 1);
    await page.send('Runtime.enable');
    await page.send('Network.enable');
    const urls = new Map();
    chrome.on((m) => {
      if (m.sessionId !== page.sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') errors.push(`exception ${(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).split('\n').slice(0, 2).join(' ').slice(0, 170)}`);
      if (m.method === 'Network.requestWillBeSent') urls.set(m.params.requestId, m.params.request.url);
      if (m.method === 'Network.loadingFailed' && m.params.blockedReason) errors.push(`bloqué ${urls.get(m.params.requestId)?.slice(0, 110)}`);
    });
    const step = async (name, wait = 0) => {
      await sleep(wait);
      // Une vidéo doit démarrer : on note en combien de temps, 15 s au plus.
      let start = null;
      if (/video/.test(name)) for (let i = 0; i < 60; i++) { if (await page.evaluate("(document.querySelector('video.html5-main-video')?.currentTime??0)>0").catch(() => false)) { start = wait + i * 250; break; } await sleep(250); }
      // Fenêtre des cookies restée ouverte (sans Nacre, ou module coupé) : on refuse, comme le ferait un visiteur.
      if (/accueil/.test(name)) { const d = await page.evaluate("(()=>{const b=[...document.querySelectorAll('ytd-consent-bump-v2-lightbox button')].find(e=>e.getClientRects().length&&/refuser/i.test(e.innerText));if(!b)return null;b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()"); if (d) { await page.click(...d); errors.push('fenêtre des cookies refusée à la main'); await sleep(2500); } }
      rows[name] = await page.evaluate(STATE).catch((e) => ({ page: e.message.slice(0, 50) }));
      if (/video/.test(name)) rows[name].demarre = start === null ? 'NON' : `<=${start} ms`;
      await page.screenshot(path.join(out, `${profile}-${name.replace(/\W+/g, '')}.png`)).catch(() => {});
    };
    await page.goto('https://www.youtube.com/', 2500); await step('1 accueil');
    await page.goto('https://www.youtube.com/', 2500); await step('2 actualisation');
    await page.goto('https://www.youtube.com/results?search_query=documentaire+ocean', 2500); await step('3 recherche');
    // Vrai clic, donc navigation interne de YouTube et non un chargement de page.
    const hit = await page.evaluate(`(()=>{const a=[...document.querySelectorAll('ytd-video-renderer a#thumbnail[href*="watch"],yt-lockup-view-model a[href*="watch"]')].find(e=>{const r=e.getBoundingClientRect();return r.width>100&&r.top>60&&r.bottom<innerHeight});if(!a)return null;const r=a.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`).catch(() => null);
    if (hit) await page.click(...hit);
    await step('4 video par clic', 1500);
    await step('5 lecture', 3000);
    const next = await page.evaluate(`(()=>{const a=[...document.querySelectorAll('#related a[href*="watch"]')].find(e=>{const r=e.getBoundingClientRect();return r.width>100&&r.top>60&&r.top<innerHeight-40});if(!a)return null;const r=a.getBoundingClientRect();return [r.x+r.width/2,r.y+20]})()`).catch(() => null);
    if (next) await page.click(...next);
    await step('6 video suivante', 1500);
    await page.evaluate('scrollTo(0,700)').catch(() => {});
    await step('7 commentaires', 4000);
    await page.goto('https://www.youtube.com/watch?v=9bZkp7q19f0', 500); await step('8 video directe');
    await page.goto('https://www.youtube.com/watch?v=9bZkp7q19f0', 500); await step('9 video actualisee');
  } catch (e) { errors.push(`parcours ${e.message}`); }
  await chrome.close();
  if (copy) fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
  return { rows, errors };
}

const results = await Promise.all(PROFILES.map(async (p) => [p, await run(p)]));
for (const [p, r] of results) {
  console.log(`\n=== ${p}`);
  for (const [k, v] of Object.entries(r.rows)) console.log(k.padEnd(20), JSON.stringify(v));
  const counts = {};
  for (const e of r.errors) counts[e] = (counts[e] ?? 0) + 1;
  console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([e, n]) => `  ${n}× ${e}`).join('\n'));
}
process.exit(0);
