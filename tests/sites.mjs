/**
 * Passage sur de vrais sites, avec puis sans Nacre : requêtes, octets, chargement, erreurs, captures.
 *   node tests/sites.mjs <dossier> [url…]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

const [out = 'sites', ...given] = process.argv.slice(2);
const SITES = given.length ? given : [
  'https://www.lemonde.fr/', 'https://www.lefigaro.fr/', 'https://www.20minutes.fr/', 'https://www.jeuxvideo.com/',
  'https://www.theguardian.com/international', 'https://www.allocine.fr/', 'https://fr.wikipedia.org/wiki/Nacre', 'https://github.com/uBlockOrigin/uAssets',
];
fs.mkdirSync(out, { recursive: true });
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-web-'));
copyDist(copy);

async function visit(chrome, url, tag) {
  const page = await chrome.page();
  await page.size(1280, 900, false, 1);
  await page.send('Network.enable');
  await page.send('Runtime.enable');
  let bytes = 0;
  let requests = 0;
  const errors = [];
  const off = chrome.on((m) => {
    if (m.sessionId !== page.sessionId) return;
    if (m.method === 'Network.loadingFinished') { bytes += m.params.encodedDataLength; requests++; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails.text);
  });
  await page.goto(url, 4500);
  const name = `${new URL(url).hostname}-${tag}`;
  await page.screenshot(path.join(out, `${name}.png`)).catch(() => {});
  const info = await page.evaluate('({load:Math.round(performance.getEntriesByType("navigation")[0]?.loadEventEnd??0),text:document.body.innerText.length})').catch(() => ({}));
  off();
  await page.close();
  return { requests, mo: +(bytes / 1e6).toFixed(1), load: info.load, texte: info.text, erreurs: errors.length, detail: errors.slice(0, 3) };
}

const pass = async (tag, extension) => {
  const chrome = await launch({ extension });
  if (extension) { await chrome.worker(); await sleep(2500); }
  const results = {};
  // Trois pages à la fois : assez pour aller vite, assez peu pour ne pas fausser les mesures.
  for (let i = 0; i < SITES.length; i += 3) {
    await Promise.all(SITES.slice(i, i + 3).map(async (u) => { results[u] = await visit(chrome, u, tag).catch((e) => ({ erreur: e.message })); }));
  }
  await chrome.close();
  return results;
};
const withExt = await pass('avec', copy);
const without = await pass('sans');
console.table(Object.fromEntries(SITES.map((u) => [new URL(u).hostname, {
  'req. sans': without[u].requests, 'req. avec': withExt[u].requests, 'Mo sans': without[u].mo, 'Mo avec': withExt[u].mo,
  'load sans': without[u].load, 'load avec': withExt[u].load, 'texte sans': without[u].texte, 'texte avec': withExt[u].texte, 'err sans': without[u].erreurs, 'err avec': withExt[u].erreurs,
}])));
for (const u of SITES) if (withExt[u].detail?.length) console.log(u, withExt[u].detail);
fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
process.exit(0);
