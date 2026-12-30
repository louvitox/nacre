/** Mesures : coût des réglages, réveil du worker, mémoire, surcoût par page. `--court` : réglages seuls. */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { copyDist, launch, sleep } from '../tools/chrome.mjs';

const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-bench-'));
copyDist(copy);
const chrome = await launch({ extension: copy });
const worker = await chrome.worker();
const ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
const msg = (t, x = {}) => ui.evaluate(`(async()=>{const t0=performance.now();const r=await chrome.runtime.sendMessage(${JSON.stringify({ t, ...x })});return [Math.round(performance.now()-t0),r.data]})()`);
for (let i = 0; i < 40; i++) { if ((await msg('diagnose'))[1].engine.at) break; await sleep(250); }

const out = {};
for (const [name, t, x] of [
  ['exception de site', 'setSite', { host: 'a.test', mode: 'off' }], ['exception levée', 'setSite', { host: 'a.test', mode: 'on' }],
  ['couper', 'power', { on: false }], ['rallumer', 'power', { on: true }], ['niveau strict', 'level', { level: 'strict' }], ['niveau équilibré', 'level', { level: 'balanced' }],
]) out[name] = `${(await msg(t, x))[0]} ms`;
console.log('Réglages', out);

if (!process.argv.includes('--court')) {
  // Page ordinaire : 400 blocs, 1 500 classes, avec et sans l'extension.
  const body = Array.from({ length: 400 }, (_, i) => `<div class="c${i} k${i % 90} bloc"><p class="t${i} x${i % 40}">texte ${i}</p><span class="s${i} y${i}" id="i${i}">z</span></div>`).join('');
  const server = http.createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(`<!DOCTYPE html><title>p</title>${body}`); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const page = await chrome.page();
  await page.send('Performance.enable');
  const run = async () => {
    const loads = [];
    const cpu = [];
    for (let i = 0; i < 12; i++) {
      await page.goto(url, 350);
      loads.push(await page.evaluate('performance.getEntriesByType("navigation")[0].loadEventEnd'));
      cpu.push((await page.send('Performance.getMetrics')).metrics.find((x) => x.name === 'ScriptDuration').value * 1000);
    }
    const med = (a) => a.slice(2).sort((x, y) => x - y)[5];
    return { 'chargement (ms)': med(loads).toFixed(1), 'script (ms)': med(cpu).toFixed(1) };
  };
  const withExt = await run();
  await worker.send('HeapProfiler.collectGarbage');
  console.log('Mémoire JS du worker', `${((await worker.send('Runtime.getHeapUsage')).usedSize / 1e6).toFixed(1)} Mo`);
  await chrome.send('Target.closeTarget', { targetId: worker.targetId });
  await sleep(400);
  console.log('Réveil à froid', `${(await msg('site', { tabId: 0 }))[0]} ms`);
  await msg('power', { on: false });
  console.table({ 'avec Nacre': withExt, 'protection coupée': await run() });
  server.close();
}
await chrome.close();
fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 });
process.exit(0);
