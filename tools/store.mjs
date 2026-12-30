/**
 * Images de la fiche Chrome Web Store, prises sur la vraie extension.
 * Les compteurs viennent de requêtes réellement bloquées sur une page de démonstration : rien n'est saisi à la main.
 *   node tools/store.mjs [langue…]
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { copyDist, launch, sleep } from './chrome.mjs';

const OUT = 'boutique';
const CAPTIONS = {
  fr: ['Le web, sans le bruit', 'Trois niveaux, chaque module à la carte', 'Page cassée\u00a0? Réglez-la ici', 'Lisez, puis décidez'],
  en: ['The web, without the noise', 'Three levels, every module optional', 'Page looks broken? Fix it here', 'Read first, then decide'],
  de: ['Das Web, ohne den Lärm', 'Drei Stufen, jedes Modul wählbar', 'Seite falsch dargestellt? Hier beheben', 'Erst lesen, dann entscheiden'],
  es: ['La web, sin el ruido', 'Tres niveles, cada módulo a tu gusto', '¿Una página se ve mal? Arréglala aquí', 'Lee primero, decide después'],
  it: ['Il web, senza il rumore', 'Tre livelli, ogni modulo a scelta', 'Una pagina non va? Si risolve qui', 'Prima leggi, poi decidi'],
};
const langs = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CAPTIONS);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-boutique-'));
const FONT = "-apple-system,'SF Pro Display','Segoe UI Variable Display','Segoe UI',system-ui,sans-serif";

const scene = (img, text, dark) => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;width:1280px;height:800px;display:grid;grid-template-columns:600px 1fr;align-items:center;overflow:hidden;background:${dark ? '#0c0c0e' : '#e6eceb'};color:${dark ? '#f4f4f6' : '#131315'}}
h1{margin:0 0 0 88px;font:600 60px/1.08 ${FONT};letter-spacing:-.03em;text-wrap:balance}
img{justify-self:center;width:414px;border-radius:26px;box-shadow:0 0 0 1px ${dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.06)'},0 40px 80px -24px rgba(20,50,50,.38)}</style><h1>${text}</h1><img src="/i/${img}">`;
const tile = (w, h, size, font) => `<!doctype html><html data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/i/kit.css"><style>
body{width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;gap:${Math.round(size * 0.3)}px;background:#e6eceb;overflow:hidden}
.pearl{--size:${size}px}b{font:600 ${font}px/1 ${FONT};letter-spacing:-.035em}</style><span class="pearl" aria-pressed="true"><span class="lit"></span></span><b>Nacre</b>`;
const HOSTS = ['adnxs.com', 'pubmatic.com', 'ads.rubiconproject.com', 'static.hotjar.com', 'sb.scorecardresearch.com', 'cdn.taboola.com', 'static.criteo.net'];

let html = '';
const server = http.createServer((req, res) => {
  const file = req.url.startsWith('/i/') && path.join(tmp, path.basename(req.url));
  if (file && fs.existsSync(file)) { res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : 'image/png'); res.end(fs.readFileSync(file)); return; }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(req.headers.host.startsWith('scene') ? html : `<h1>Demo</h1>${HOSTS.map((h) => `<script src="http://${h}/a.js"></script>`).join('')}`);
});
await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
fs.copyFileSync('src/ui/kit.css', path.join(tmp, 'kit.css'));
const copy = path.join(tmp, 'ext');
copyDist(copy);
const chrome = await launch({ extension: copy, args: [`--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP *:443 127.0.0.1:9`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode'] });
const worker = await chrome.worker();
const base = `chrome-extension://${chrome.extensionId}/ui/`;
const ui = await chrome.page(`${base}options.html`);
const msg = (t, x = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
for (let i = 0; i < 60; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
const site = await chrome.page();
await site.goto('http://example.com/', 1200);
const id = await worker.evaluate("chrome.tabs.query({}).then(t=>t.find(x=>x.url?.includes('example.com')).id)");
const page = await chrome.page();

const compose = async (content, w, h, file) => {
  html = content;
  await page.size(w, h, false, 1);
  await page.goto(`http://scene.test/?${Date.now()}`, 250);
  // Sans transparence : la boutique attend une image pleine.
  await page.screenshot(file, { captureBeyondViewport: false });
};
for (const lang of langs) {
  const dir = path.join(OUT, 'captures', lang);
  fs.mkdirSync(dir, { recursive: true });
  await msg('pref', { key: 'language', value: lang });
  const popup = async (name, action, dark) => {
    await msg('pref', { key: 'theme', value: dark ? 'dark' : 'light' });
    await page.size(360, 600, dark);
    await page.goto(`${base}popup.html?tab=${id}`, 350);
    if (action) { await page.evaluate(action); await sleep(550); }
    // Hors de Chrome, la fenêtre garde sa hauteur minimale : on la cadre sur son contenu.
    await page.evaluate('document.activeElement?.blur(),document.body.style.minHeight=0,document.documentElement.style.overflow="hidden",1');
    await page.size(360, await page.evaluate('Math.ceil(document.querySelector("#app").getBoundingClientRect().height)'), dark);
    await sleep(120);
    await page.screenshot(path.join(tmp, name));
  };
  const views = [[null, false], ['document.querySelector("[data-go=protection]").click()', true], ['document.querySelector("[data-go=tune]").click()', false], ['document.querySelectorAll(".tile")[1].click()', true]];
  for (const [i, [action, dark]] of views.entries()) {
    const name = `${lang}-${i}.png`;
    await popup(name, action, dark);
    await compose(scene(name, CAPTIONS[lang][i], dark), 1280, 800, path.join(dir, `${i + 1}.png`));
  }
  await msg('pref', { key: 'theme', value: 'light' });
  await page.size(1280, 800, false, 1);
  await page.goto('about:blank', 0);
  await page.goto(`${base}options.html#privacy`, 700);
  await page.screenshot(path.join(dir, '5.png'), { captureBeyondViewport: false });
}
fs.mkdirSync(path.join(OUT, 'images'), { recursive: true });
await compose(tile(440, 280, 112, 72), 440, 280, path.join(OUT, 'images/petite-440x280.png'));
await compose(tile(1400, 560, 240, 156), 1400, 560, path.join(OUT, 'images/grande-1400x560.png'));
fs.copyFileSync(path.join(copy, 'icons/on-128.png'), path.join(OUT, 'images/icone-128.png'));
await chrome.close();
server.close();
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });

// Contrôle des formats exigés.
const expect = (f) => (/icone/.test(f) ? '128x128' : /petite/.test(f) ? '440x280' : /grande/.test(f) ? '1400x560' : '1280x800');
let bad = 0;
const files = fs.readdirSync(OUT, { recursive: true }).map(String).filter((f) => f.endsWith('.png'));
for (const f of files) {
  const b = fs.readFileSync(path.join(OUT, f));
  const size = `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
  if (size !== expect(f)) { bad++; console.log(`FORMAT ${f} ${size}`); }
}
console.log(`${files.length} images, ${bad} hors format`);
process.exit(bad ? 1 : 0);
