/**
 * Validation des expressions régulières par Chrome.
 *
 * Une seule expression refusée empêche l'installation de tout le paquet : rien n'est livré sans avoir
 * été validé. Les verdicts sont mémorisés dans filters/regexes.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './chrome.mjs';

/** @returns {Promise<Set<string>>} expressions à écarter */
export async function rejectedRegexes(wanted, file) {
  const verdicts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const unknown = [...new Set(wanted)].filter((r) => !Object.hasOwn(verdicts, r));
  if (unknown.length) {
    console.log(`Validation de ${unknown.length} expressions par Chrome…`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-re-'));
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'regex', version: '1', permissions: ['declarativeNetRequest'] }));
    fs.writeFileSync(path.join(dir, 'x.html'), '');
    try {
      const chrome = await launch({ extension: dir });
      const page = await chrome.page(`chrome-extension://${chrome.extensionId}/x.html`);
      for (let i = 0; i < unknown.length; i += 100) {
        const part = unknown.slice(i, i + 100);
        const ok = await page.evaluate(`Promise.all(${JSON.stringify(part)}.map(async(regex)=>(await chrome.declarativeNetRequest.isRegexSupported({regex})).isSupported&&(await chrome.declarativeNetRequest.isRegexSupported({regex,isCaseSensitive:true})).isSupported))`);
        part.forEach((r, k) => { verdicts[r] = ok[k]; });
      }
      await chrome.close();
      const used = new Set(wanted);
      fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(verdicts).filter(([r]) => used.has(r)).sort()), null, 1));
    } catch (e) {
      console.warn(`Chrome indisponible (${e.message}) : ${unknown.length} expressions écartées.`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  return new Set(wanted.filter((r) => verdicts[r] !== true));
}
