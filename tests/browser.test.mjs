/**
 * Essais de bout en bout dans un vrai Chrome, avec le paquet `dist/`.
 *
 * Tous les noms de domaine sont dirigés vers un serveur local : les domaines publicitaires et
 * dangereux des listes sont utilisés pour de vrai, sans jamais être contactés. Le journal du serveur
 * fait foi : une requête bloquée n'y apparaît pas.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DIST, copyDist, launch, sleep } from '../tools/chrome.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = (id) => fs.readFileSync(path.join(ROOT, 'filters/cache', `${id}.txt`), 'utf8').split('\n');
const THREAT = cache('urlhaus').map((l) => l.match(/^\|\|([a-z][a-z0-9.-]+\.[a-z]+)\^/)?.[1]).find(Boolean);
const POPUP = cache('easylist').map((l) => l.match(/^\|\|([a-z0-9-]+\.com)\^\$popup/)?.[1]).find(Boolean);
const TOKEN = JSON.parse(fs.readFileSync(path.join(DIST, 'data/easylist.cosmetic.json'), 'utf8')).simple.split(' ').find((s) => s.startsWith('.ad-b'));
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

let log = [];
const seen = (host) => log.filter((r) => r.host === host);
const PAGES = {
  '/': `<title>Journal</title><h1>Article</h1>
    <script src="http://adnxs.com/seg.js"></script><script src="http://static.criteo.net/js/ld/ld.js"></script>
    <script src="http://static.hotjar.com/c/hotjar-1.js"></script><script src="http://cdn.site-ami.test/app.js"></script>
    <img id="adimg" src="http://ads.pubmatic.com/x.gif" width="300" height="250"><div class="${TOKEN.slice(1)}" id="bloc">pub</div>
    <p id="texte">contenu</p>`,
  '/perso': '<div class="perso-a">1</div><div class="carte"><b>Sponsorisé</b></div><div class="carte"><b>Vrai article</b></div><script>setTimeout(()=>{window.reponse={titre:1,pubs:[1],places:[2],cases:[3]}},300)</script>',
  '/mur': '<p>article</p><div style="position:fixed;inset:0;background:#fff;z-index:999"><h2>Merci de désactiver votre bloqueur de publicité</h2></div>',
  '/cookies': `<div id="onetrust-banner-sdk">Cookies <button id="onetrust-accept-btn-handler" onclick="document.title='accepte'">ok</button>
    <button id="onetrust-reject-all-handler" onclick="document.title='refuse';this.parentNode.remove()">non</button></div>`,
  '/popup': `<button id="b" style="position:fixed;inset:0;width:100%" onclick="window.open('http://${POPUP}/x')">Lire</button>`,
  '/fond': '<div id="b" style="position:fixed;inset:0" onclick="window.open(\'http://inconnu-regie.test/x\')">fond</div>',
  '/encart': '<div class="sponsor-slot"><iframe id="f" src="http://regie-inconnue.test/serve/ads/1" width="300" height="250" style="border:0"></iframe></div>',
};

let server;
let copy;
let chrome;
let worker;
let ui;
let page;
const msg = (t, extra = {}) => ui.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ t, ...extra })}).then(r=>{if(!r.ok)throw new Error(r.error);return r.data??null})`);
const tabOf = (target) => worker.evaluate(`chrome.tabs.query({}).then(ts=>ts.find(t=>t.url?.startsWith(${JSON.stringify(target)}))?.id??0)`);
const visible = (sel) => page.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).display!=='none'`);

before(async () => {
  server = http.createServer((req, res) => {
    const host = req.headers.host.replace(/:\d+$/, '');
    log.push({ host, url: req.url, headers: req.headers });
    const p = req.url.split('?')[0];
    const html = PAGES[p];
    res.setHeader('cache-control', 'no-store');
    if (html && !/adnxs|criteo/.test(host)) { res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('set-cookie', 'a=1'); res.end(html); }
    else if (p.endsWith('.js')) { res.setHeader('content-type', 'text/javascript'); res.end('window.charge=(window.charge||0)+1'); }
    else if (p.endsWith('.gif')) { res.setHeader('content-type', 'image/gif'); res.end(GIF); }
    else { res.setHeader('content-type', 'text/html'); res.end('<p>page</p>'); }
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  // Copie jetable : Chrome range ses index dans le dossier de l'extension.
  copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nacre-dist-'));
  copyDist(copy);
  chrome = await launch({
    extension: copy,
    args: [`--host-resolver-rules=MAP *:80 127.0.0.1:${server.address().port}, MAP *:443 127.0.0.1:9`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstModeV2'],
  });
  worker = await chrome.worker();
  ui = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/options.html`);
  page = await chrome.page();
  // Laisse l'installation se terminer (moteur appliqué, langue détectée).
  for (let i = 0; i < 60; i++) { if ((await msg('diagnose')).engine.at) break; await sleep(250); }
}, { timeout: 60000 });

after(async () => { await chrome?.close(); server?.close(); if (copy) fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 }); });

/** PARTIE=1 ou 2 : exécute une moitié des essais, pour les lancer en parallèle. */
const part = (n) => (!process.env.PARTIE || process.env.PARTIE === String(n) ? describe : describe.skip);

part(1)('Nacre dans Chrome : protection', { timeout: 90000 }, () => {
  it('est opérationnelle dès l’installation', async () => {
    const d = await msg('diagnose');
    console.log(JSON.stringify(d));
    assert.equal(d.probe, true, 'requête d’essai bloquée');
    assert.equal(d.access, true);
    assert.deepEqual(d.missing, []);
    assert.deepEqual(d.engine.errors, []);
    assert.ok(d.staticRules > 30000);
    const lists = await msg('lists');
    assert.equal(lists.find((l) => l.id === 'liste-fr').active, true, 'liste française activée par la langue');
    assert.equal(lists.find((l) => l.id === 'easylist-de').active, false);
  });

  it('réappliquer les réglages ne change rien', async () => {
    const before = await worker.evaluate('chrome.declarativeNetRequest.getDynamicRules().then(r=>JSON.stringify(r.map(x=>x.id)))');
    await msg('option', { id: 'collapse', on: false });
    await msg('option', { id: 'collapse', on: true });
    assert.equal(await worker.evaluate('chrome.declarativeNetRequest.getDynamicRules().then(r=>JSON.stringify(r.map(x=>x.id)))'), before);
  });

  it('bloque publicités et traqueurs, laisse passer le reste', async () => {
    log = [];
    await page.goto('http://journal.test/', 1200);
    assert.equal(seen('adnxs.com').length + seen('static.criteo.net').length + seen('static.hotjar.com').length + seen('ads.pubmatic.com').length, 0);
    assert.equal(seen('cdn.site-ami.test').length, 1);
    assert.equal(await page.evaluate('window.charge'), 1);
  });

  it('masque les encarts et referme les espaces vides', async () => {
    assert.equal(await visible('#bloc'), false);
    assert.equal(await visible('#adimg'), false);
    assert.equal(await visible('#texte'), true);
  });

  it('compte exactement ce qui a été bloqué', async () => {
    const v = await msg('site', { tabId: await tabOf('http://journal.test/') });
    // Criteo est un traqueur selon EasyPrivacy : 2 publicités et 2 traqueurs.
    assert.deepEqual({ ads: v.counts.ads, trackers: v.counts.trackers }, { ads: 2, trackers: 2 });
    assert.equal(v.tab.site, 'journal.test');
    assert.ok(v.items.some((i) => i.domain === 'static.hotjar.com' && i.category === 'trackers'));
    const day = Object.values((await msg('stats')).days)[0];
    assert.equal(day.ads, 2);
    assert.equal(day.trackers, 2);
  });

  it('chaque écran s’affiche sans texte manquant ni erreur', async () => {
    const errors = [];
    const p = await chrome.page();
    await p.send('Runtime.enable');
    const off = chrome.on((m) => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); });
    const check = async (name) => {
      const text = await p.evaluate('document.body.innerText');
      assert.ok(text.length > 60, `${name} est vide`);
      assert.ok(!/\[object|undefined|NaN|\$\d/.test(text), `${name} : ${text}`);
    };
    const base = `chrome-extension://${chrome.extensionId}/ui/`;
    const id = await tabOf('http://journal.test/');
    await p.goto(`${base}popup.html?tab=${id}`, 300);
    await check('popup');
    await p.evaluate('document.querySelector(".trio button").click()');
    await sleep(500);
    await check('détail');
    assert.match(await p.evaluate('document.body.innerText'), /static\.hotjar\.com/);
    await p.goto(`${base}popup.html?tab=${id}`, 300);
    for (const v of ['protection', 'tune']) {
      await p.goto(`${base}popup.html?tab=${id}`, 300);
      await p.evaluate(`document.querySelector('[data-go=${v}]').click()`);
      await sleep(500);
      await check(v);
    }
    for (const s of ['overview', 'protection', 'filters', 'privacy', 'sites', 'general', 'advanced', 'about']) {
      await p.goto('about:blank', 0);
      await p.goto(`${base}options.html#${s}`, 250);
      await check(s);
    }
    off();
    await p.close();
    assert.deepEqual(errors, []);
  });

  it('nettoie les liens et envoie le signal GPC', async () => {
    log = [];
    await page.goto('http://boutique.test/x?id=7&utm_source=mail&fbclid=abc');
    const [r] = seen('boutique.test');
    assert.equal(r.url, '/x?id=7');
    assert.equal(r.headers['sec-gpc'], '1');
    assert.equal(await page.evaluate('navigator.globalPrivacyControl'), true);
    const day = Object.values((await msg('stats')).days)[0];
    assert.equal(day.links, 1);
  });

  it('arrête une page dangereuse, puis respecte « continuer »', async () => {
    log = [];
    await page.goto(`http://${THREAT}/setup`, 900);
    assert.equal(seen(THREAT).length, 0, 'le site n’a pas été contacté');
    assert.match(await page.evaluate('location.href'), /ui\/blocked\.html\?c=threat$/);
    assert.ok((await page.evaluate('document.querySelector("p").textContent')).includes(THREAT));
    await page.evaluate('document.querySelectorAll("button")[1].click()');
    await sleep(1200);
    assert.equal(await page.evaluate('location.hostname'), THREAT);
  });

  it('la page d’avertissement ne donne accès à aucun réglage', async () => {
    const p = await chrome.page(`chrome-extension://${chrome.extensionId}/ui/blocked.html`);
    await sleep(400);
    const r = await p.evaluate('chrome.runtime.sendMessage({t:"power",on:false})');
    assert.equal(r.ok, false);
    await p.close();
  });

  it('ferme les fenêtres publicitaires', async () => {
    log = [];
    await page.goto('http://film.test/popup');
    await page.click(300, 300);
    await sleep(1500);
    assert.equal(await tabOf(`http://${POPUP}`), 0);
    const v = await msg('site', { tabId: await tabOf('http://film.test/') });
    assert.equal(v.counts.popups, 1);
  });

  it('refuse les cookies sans jamais accepter', async () => {
    await page.goto('http://mairie.test/cookies', 2000);
    assert.equal(await page.evaluate('document.title'), 'refuse');
    assert.equal((await msg('site', { tabId: await tabOf('http://mairie.test/') })).notes.consent, 'OneTrust');
  });

  it('signale un mur anti-bloqueur, le masque en niveau strict', async () => {
    await page.goto('http://presse.test/mur', 2000);
    assert.equal((await msg('site', { tabId: await tabOf('http://presse.test/') })).notes.wall, 'seen');
    assert.equal(await visible('div'), true);
    await msg('level', { level: 'strict' });
    await page.goto('http://presse.test/mur', 2000);
    assert.equal(await visible('div'), false);
  });

  it('niveau strict : détection locale, garde anti-popup, cookies tiers', async () => {
    await page.goto('http://blog.test/encart', 1500);
    assert.equal(await visible('#f'), false);
    await page.goto('http://film.test/fond');
    await page.click(300, 300);
    await sleep(800);
    assert.equal(await tabOf('http://inconnu-regie.test'), 0);
    log = [];
    await page.goto('http://tiers.test/');
    await page.goto('http://journal2.test/');
    await page.evaluate('fetch("http://tiers.test/api",{credentials:"include",mode:"no-cors"}).then(()=>1,()=>0)');
    assert.equal(seen('tiers.test').at(-1).url, '/api');
    assert.equal(seen('tiers.test').at(-1).headers.cookie, undefined);
    await msg('level', { level: 'balanced' });
  });

});

part(2)('Nacre dans Chrome : réglages', { timeout: 90000 }, () => {
  it('exceptions de site : pubs permises, puis tout coupé', async () => {
    await msg('setSite', { host: 'journal.test', mode: 'allow-ads' });
    log = [];
    await page.goto('http://journal.test/', 900);
    assert.equal(seen('adnxs.com').length, 1, 'publicité autorisée');
    assert.equal(seen('static.hotjar.com').length, 0, 'traqueur toujours bloqué');
    assert.equal(await visible('#bloc'), true);
    await msg('setSite', { host: 'journal.test', mode: 'off' });
    log = [];
    await page.goto('http://www.journal.test/', 900);
    assert.equal(seen('static.hotjar.com').length, 1, 'tout est autorisé, sous-domaine compris');
    log = [];
    await page.goto('http://autre.test/', 900);
    assert.equal(seen('adnxs.com').length, 0, 'les autres sites restent protégés');
    await msg('setSite', { host: 'journal.test', mode: 'on' });
    log = [];
    await page.goto('http://journal.test/', 900);
    assert.equal(seen('adnxs.com').length, 0, 'protection rétablie');
  });

  it('filtres personnels : réseau, masquage, texte et scriptlet', async () => {
    const r = await msg('userFilters', { text: '||cdn.site-ami.test^\nperso.test##.perso-a\nperso.test##.carte:has-text(Sponsorisé)\nperso.test##+js(set, nacreTest, true)\nperso.test##+js(set, reponse.pubs, undefined)\nperso.test##+js(set, reponse.places, undefined)\nperso.test##+js(set, reponse.cases, undefined)\nmauvais.test##+js(inexistant)' });
    assert.equal(r.unsupported['scriptlet:inexistant'], 1);
    log = [];
    await page.goto('http://perso.test/perso', 900);
    assert.equal(await visible('.perso-a'), false);
    assert.equal(await visible('.carte'), false);
    assert.equal(await visible('.carte:nth-of-type(3)'), true);
    assert.equal(await page.evaluate('window.nacreTest'), true);
    // Plusieurs règles sur le même objet : toutes doivent tenir (cas du lecteur YouTube).
    assert.equal(await page.evaluate('JSON.stringify(window.reponse)'), '{"titre":1}');
    await page.goto('http://journal.test/', 600);
    assert.equal(seen('cdn.site-ami.test').length, 0);
    await msg('userFilters', { text: '' });
  });

  it('« masquer un élément » : désigner, masquer, retrouver masqué, annuler', async () => {
    // L'interface est dans une racine fermée : on la retrouve comme le ferait un utilisateur, par sa position.
    const press = async (cls) => {
      const { root } = await page.send('DOM.getDocument', { depth: -1, pierce: true });
      const walk = (n) => [n, ...(n.children ?? []).flatMap(walk), ...(n.shadowRoots ?? []).flatMap(walk)];
      const node = walk(root).find((n) => n.localName === 'button' && n.attributes?.join(' ') === `class ${cls}`);
      const { model } = await page.send('DOM.getBoxModel', { nodeId: node.nodeId });
      await page.click((model.content[0] + model.content[2]) / 2, (model.content[1] + model.content[5]) / 2);
      await sleep(400);
    };
    const start = async () => {
      await page.goto('http://choix.test/perso', 500);
      await msg('pickElement', { tabId: await tabOf('http://choix.test/') });
      const [x, y] = await page.evaluate('(()=>{const r=document.querySelector(".perso-a").getBoundingClientRect();return [r.x+20,r.y+r.height/2]})()');
      await page.click(x, y);
      await press('go');
      assert.equal(await visible('.perso-a'), false);
    };
    await start();
    assert.equal((await msg('settings')).settings.userFilters, 'choix.test##div.perso-a');
    await page.goto('http://choix.test/perso', 700);
    assert.equal(await visible('.perso-a'), false);
    assert.equal(await visible('.carte'), true);
    await msg('userFilters', { text: '' });
    await start();
    await press('go');
    assert.equal(await visible('.perso-a'), true);
    assert.equal((await msg('settings')).settings.userFilters, '');
  });

  it('scriptlets du paquet : actifs avant le premier script de la page', async () => {
    const lots = fs.readdirSync(path.join(DIST, 'page/lots')).filter((f) => f.startsWith('ubo-ads'));
    let host;
    let prop;
    for (const f of lots) {
      const src = fs.readFileSync(path.join(DIST, 'page/lots', f), 'utf8');
      const calls = JSON.parse(src.match(/const C=(\[.*?\]),H=\{/s)[1]);
      const hosts = JSON.parse(src.match(/,H=(\{.*?\}),N=/s)[1]);
      const i = calls.findIndex((c) => c[0] === 'set' && /^[a-z]\w+$/i.test(c[1]) && c[2] === 'true');
      const e = Object.entries(hosts).find(([h, ids]) => ids.includes(i) && !/\.(app|dev|page)$/.test(h));
      if (i >= 0 && e) { host = e[0]; prop = calls[i][1]; break; }
    }
    PAGES['/lot'] = `<script>window.premier=window[${JSON.stringify(prop)}]</script>`;
    await page.goto(`http://${host}/lot`);
    assert.equal(await page.evaluate('window.premier'), true, `${host} ${prop}`);
  });

  it('pause générale et reprise', async () => {
    await msg('power', { on: false });
    log = [];
    await page.goto('http://journal.test/', 700);
    assert.equal(seen('adnxs.com').length, 1);
    assert.equal(await visible('#bloc'), true);
    await msg('power', { on: true });
    log = [];
    await page.goto('http://journal.test/', 700);
    assert.equal(seen('adnxs.com').length, 0);
  });

  it('couper un module n’affecte pas les autres', async () => {
    await msg('module', { id: 'trackers', on: false });
    log = [];
    await page.goto('http://journal.test/', 700);
    assert.equal(seen('static.hotjar.com').length, 1);
    assert.equal(seen('adnxs.com').length, 0);
    await msg('module', { id: 'trackers', on: true });
  });

  it('sauvegarde, réinitialisation et restauration', async () => {
    await msg('setSite', { host: 'garde.test', mode: 'off' });
    const data = await msg('export');
    await msg('reset', { what: 'settings' });
    assert.deepEqual((await msg('settings')).settings.sites, {});
    await msg('import', { data });
    assert.equal((await msg('settings')).settings.sites['garde.test'].mode, 'off');
    await assert.rejects(msg('import', { data: { app: 'autre' } }));
    await msg('reset', { what: 'settings' });
  });

  it('survit à l’endormissement du service worker', async () => {
    const id = await tabOf('http://journal.test/');
    const before = (await msg('site', { tabId: id })).counts;
    await sleep(500);
    await chrome.send('Target.closeTarget', { targetId: worker.targetId });
    await sleep(500);
    assert.deepEqual((await msg('site', { tabId: id })).counts, before);
    worker = await chrome.worker();
    log = [];
    await page.goto('http://journal.test/', 1200);
    assert.equal(seen('adnxs.com').length, 0);
    assert.equal(await visible('#bloc'), false);
  });
});
