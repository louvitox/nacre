/** Dessine les icônes PNG à partir d'un SVG, avec Chrome pour moteur de rendu. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './chrome.mjs';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'icons');
fs.mkdirSync(OUT, { recursive: true });

/** Une perle dans son écrin sombre ; éteinte, elle devient un simple anneau gris. */
const svg = (on) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="100%" height="100%">
<defs>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d3233"/><stop offset="1" stop-color="#101213"/></linearGradient>
<radialGradient id="p" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#eceeed"/><stop offset="1" stop-color="#b4c0c1"/></radialGradient>
<radialGradient id="t" cx=".76" cy=".8" r=".55"><stop offset="0" stop-color="#7fd0c8" stop-opacity=".75"/><stop offset="1" stop-color="#7fd0c8" stop-opacity="0"/></radialGradient>
<radialGradient id="r" cx=".2" cy=".74" r=".5"><stop offset="0" stop-color="#eed3d1" stop-opacity=".8"/><stop offset="1" stop-color="#eed3d1" stop-opacity="0"/></radialGradient>
<radialGradient id="h" cx=".35" cy=".27" r=".28"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>
${on ? `<rect x="6" y="6" width="116" height="116" rx="30" fill="url(#b)"/>
<circle cx="64" cy="64" r="37" fill="url(#p)"/><circle cx="64" cy="64" r="37" fill="url(#t)"/><circle cx="64" cy="64" r="37" fill="url(#r)"/><circle cx="64" cy="64" r="37" fill="url(#h)"/>`
    : `<rect x="6" y="6" width="116" height="116" rx="30" fill="#8b8b90"/><circle cx="64" cy="64" r="31" fill="none" stroke="#fff" stroke-width="11"/>`}
</svg>`;

const browser = await launch();
const page = await browser.page();
for (const [set, on] of [['on', true], ['off', false]]) {
  for (const n of set === 'on' ? [16, 32, 48, 128] : [16, 32, 48]) {
    await page.goto(`data:text/html,${encodeURIComponent(`<style>html,body{margin:0;background:transparent}</style><div style="width:${n}px;height:${n}px">${svg(on)}</div>`)}`, 50);
    await page.size(n, n, false, 1);
    await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await page.screenshot(path.join(OUT, `${set}-${n}.png`), { clip: { x: 0, y: 0, width: n, height: n, scale: 1 } });
  }
}
await browser.close();
console.log(`Icônes écrites dans ${OUT}`);
