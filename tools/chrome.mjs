/**
 * Pilote Chrome par le protocole DevTools, sans dépendance. Sert aux tests et à la génération d'icônes.
 * Profil jetable : le profil de l'utilisateur n'est jamais touché.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
];

/** Paquet à essayer. `NACRE_DIST` permet de fabriquer et de tester ailleurs, sans toucher à l'extension installée. */
export const DIST = path.resolve(process.env.NACRE_DIST ?? new URL('../dist', import.meta.url).pathname.replace(/^\/(?=\w:)/, ''));
export const copyDist = (to) => fs.cpSync(DIST, to, { recursive: true, filter: (p) => path.basename(p) !== '_metadata' });

export const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function launch({ extension, args = [], lang = 'fr', profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-')), keep = false } = {}) {
  // Un navigateur demandé mais absent est une erreur : se rabattre sur un autre fausserait les essais.
  const exe = process.env.CHROME_PATH ?? CANDIDATES.find((p) => fs.existsSync(p));
  if (exe && !fs.existsSync(exe)) throw new Error(`CHROME_PATH introuvable : ${exe}`);
  if (!exe) throw new Error('Chrome introuvable : définissez CHROME_PATH');
  const proc = spawn(exe, [
    '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', `--lang=${lang}`, `--accept-lang=${lang}`,
    `--user-data-dir=${profile}`, '--window-size=1280,900', ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

  let seq = 0;
  let buffer = '';
  const waiting = new Map();
  const listeners = new Set();
  proc.stdio[4].setEncoding('utf8');
  proc.stdio[4].on('data', (chunk) => {
    buffer += chunk;
    for (let i = buffer.indexOf('\0'); i !== -1; i = buffer.indexOf('\0')) {
      const msg = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      if (msg.id) {
        const w = waiting.get(msg.id);
        waiting.delete(msg.id);
        if (msg.error) w?.reject(new Error(`${w.method}: ${msg.error.message}`)); else w?.resolve(msg.result);
      } else for (const fn of listeners) fn(msg);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject, method });
    setTimeout(() => { if (waiting.delete(id)) reject(new Error(`${method} : sans réponse après 15 s`)); }, 15000).unref();
    proc.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });

  const attach = async (targetId) => {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const evaluate = async (expression) => {
      const r = await s('Runtime.evaluate', { expression: typeof expression === 'function' ? `(${expression})()` : expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    return {
      targetId, sessionId, send: s, evaluate,
      async goto(url, wait = 600) {
        await s('Page.enable');
        const loaded = new Promise((r) => {
          const fn = (m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { listeners.delete(fn); r(); } };
          listeners.add(fn);
          setTimeout(() => { listeners.delete(fn); r(); }, 15000);
        });
        await s('Page.navigate', { url });
        await loaded;
        await sleep(wait);
      },
      async size(width, height, dark = false, scale = 2) {
        await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
        await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      },
      async screenshot(file, opts = {}) {
        const { data } = await s('Page.captureScreenshot', { format: 'png', ...opts });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      async click(x, y) {
        for (const type of ['mousePressed', 'mouseReleased']) await s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      },
      close: () => send('Target.closeTarget', { targetId }),
    };
  };

  const browser = {
    send,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    targets: async () => (await send('Target.getTargets')).targetInfos,
    async page(url = 'about:blank') {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const p = await attach(targetId);
      if (url !== 'about:blank') await p.goto(url, 200);
      return p;
    },
    attach,
    async worker() {
      for (let i = 0; i < 50; i++) {
        const w = (await browser.targets()).find((x) => x.type === 'service_worker' && x.url.includes(browser.extensionId));
        if (w) return attach(w.targetId);
        await sleep(200);
      }
      throw new Error('service worker absent');
    },
    async close() {
      await send('Browser.close').catch(() => {});
      await sleep(600);
      if (keep) return void (await sleep(900)); // profil réutilisé : laisser Chrome finir d'écrire
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* fichier encore verrouillé */ }
    },
  };
  if (extension) {
    try {
      browser.extensionId = (await send('Extensions.loadUnpacked', { path: path.resolve(extension) })).id;
    } catch (e) {
      await browser.close();
      throw e;
    }
  }
  return browser;
}
