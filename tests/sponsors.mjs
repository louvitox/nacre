/**
 * Saut des sponsors, sur le vrai YouTube et la vraie base SponsorBlock.
 *   node tests/sponsors.mjs <dossier>
 * Vérifie : le saut, l'annulation, le compteur, la navigation interne, et ce qui est envoyé.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { segmentsOf } from '../src/background/sponsors.js';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

const out = process.argv[2] ?? 'sponsors';
fs.mkdirSync(out, { recursive: true });

/**
 * Vidéos publiques ayant un sponsor net, prises dans la base elle-même. Il doit finir avant 45 s : au-delà
 * de la première minute, YouTube ne livre pas la suite à un navigateur piloté (constaté aussi sans Nacre).
 */
async function candidates(n) {
  const found = [];
  for (const prefix of ['a1b2', '0f3c', '7d21', 'c0de', '1234', 'beef', '9a4e', '55aa', '3e8d', 'f00d']) {
    const data = await fetch(`https://sponsor.ajay.app/api/skipSegments/${prefix}?categories=%5B%22sponsor%22%5D`).then((r) => r.json(), () => []);
    for (const v of data) {
      const [s] = segmentsOf(data, v.videoID);
      const best = Math.max(...v.segments.map((x) => x.votes));
      if (!s || best < 1 || s.start < 6 || s.end > 45 || s.end - s.start < 6 || !s.duration || s.duration < s.end + 60) continue;
      const ok = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${v.videoID}`).then((r) => r.ok, () => false);
      if (ok) found.push({ id: v.videoID, ...s });
      if (found.length >= n) return found;
    }
  }
  return found;
}

const list = await candidates(3);
console.log('vidéos', JSON.stringify(list));
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-sp-'));
copyDist(copy);
const chrome = await launch({ extension: copy, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const worker = await chrome.worker();
const ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
const msg = (t, x = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
for (let i = 0; i < 40; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
const sent = [];
await worker.send('Network.enable');
chrome.on((m) => { if (m.method === 'Network.requestWillBeSent' && /ajay\.app/.test(m.params.request.url)) sent.push({ url: m.params.request.url, cookie: Boolean(m.params.request.headers.Cookie), referer: m.params.request.headers.Referer ?? '' }); });
const page = await chrome.page();
await page.size(1280, 900, false, 1);
const time = () => page.evaluate("document.querySelector('#movie_player video')?.currentTime??0");
const seek = (t) => page.evaluate(`document.querySelector('#movie_player video').currentTime=${t}`);
const playing = async () => { for (let i = 0; i < 60; i++) { if (await time().catch(() => 0) > 0 && !(await page.evaluate("!!document.querySelector('.ad-showing')"))) return true; await sleep(250); } return false; };
/** Se place 3 s avant le passage et attend d'être de l'autre côté. */
async function crosses(s) {
  await seek(s.start - 3);
  for (let i = 0; i < 48; i++) { await sleep(250); const t = await time(); if (t >= s.end - 1) return `sauté à ${t.toFixed(1)} s (${s.start.toFixed(1)}→${s.end.toFixed(1)}) après ${(i + 1) * 0.25} s`; }
  return `non sauté, à ${(await time()).toFixed(1)} s`;
}
const v = (s) => `https://www.youtube.com/watch?v=${s.id}`;

if (list[0]) {
  await page.goto(v(list[0]), 1000);
  console.log('option coupée :', await playing(), await crosses(list[0]), '| requêtes SponsorBlock', sent.length);
  await msg('option', { id: 'sponsors', on: true });
  await sleep(500);
  for (const [i, s] of list.entries()) {
    await page.goto(v(s), 1000);
    const started = await playing();
    await sleep(1500);
    console.log(`${s.id} : lecture ${started} | ${await crosses(s)}`);
    if (i) continue;
    await page.screenshot(path.join(out, 'saut.png'));
    // Le bouton est dans une racine fermée : on le vise par sa position.
    const { root } = await page.send('DOM.getDocument', { depth: -1, pierce: true });
    const walk = (n) => [n, ...(n.children ?? []).flatMap(walk), ...(n.shadowRoots ?? []).flatMap(walk)];
    const nodes = walk(root);
    const button = nodes.filter((n) => n.shadowRoots?.[0]?.shadowRootType === 'closed').flatMap(walk).find((n) => n.localName === 'button');
    if (button) {
      const { model } = await page.send('DOM.getBoxModel', { nodeId: button.nodeId });
      await page.click((model.content[0] + model.content[2]) / 2, (model.content[1] + model.content[5]) / 2);
      await sleep(2500);
      const t = await time();
      console.log(`annuler : revenu à ${t.toFixed(1)} s, ${t >= s.start - 1 && t < s.end - 1 ? 'reste dans le passage' : 'ÉCHEC'}`);
    } else console.log('annuler : BOUTON ABSENT');
    const id = await worker.evaluate("chrome.tabs.query({}).then(t=>t.find(x=>x.url?.includes('youtube.com/watch')).id)");
    console.log('compteur', (await msg('site', { tabId: id })).notes.sponsor);
  }
  console.log('envoyé', JSON.stringify(sent));
  console.log('exceptions de site', JSON.stringify((await msg('settings')).settings.sites));
}
await chrome.close();
fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
process.exit(0);
