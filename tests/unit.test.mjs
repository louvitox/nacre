import assert from 'node:assert/strict';
import { prefixOf, segmentsOf } from '../src/background/sponsors.js';
import { STEALTH } from '../src/core/stealth.js';
import fs from 'node:fs';
import vm from 'node:vm';
import { describe, it } from 'node:test';
import { ALLOWED_HOSTS, LISTS, PRIORITY } from '../src/core/catalog.js';
import { parseArgs, parseCosmetic } from '../src/core/compiler/cosmetic.js';
import { collectBadfilters, compileList, preprocess, scriptletTable } from '../src/core/compiler/index.js';
import { isSafeRule, parseNetwork } from '../src/core/compiler/network.js';
import { HostSet, hostKeys, siteOf, suffixes, toHostname } from '../src/core/hosts.js';
import { YOUTUBE, skipsScriptlet } from '../src/core/compat.js';
import { LANGUAGES, formatLocale, resolveLanguage, translator } from '../src/core/i18n.js';
import { LOCALES, problems } from '../src/locales/index.js';
import { activeLists, defaults, dropExpired, levelOf, sanitize, siteAllows, siteRule, withLevel } from '../src/core/settings.js';
import { runScriptlets } from '../src/page/scriptlets.js';
import { inspectHost } from '../src/core/suspicious.js';

const compile = (text, opts = {}) => compileList(text, { module: 'ads', ...opts });
const rules = (text, opts) => compile(text, opts).rules;

describe('hôtes', () => {
  it('décompose les domaines', () => {
    assert.deepEqual(suffixes('a.b.example.com'), ['a.b.example.com', 'b.example.com', 'example.com']);
    assert.deepEqual(suffixes('1.2.3.4'), ['1.2.3.4']);
    assert.ok(hostKeys('www.google.co.uk').includes('google.*'));
  });
  it('retrouve le site', () => {
    assert.equal(siteOf('www.lemonde.fr'), 'lemonde.fr');
    assert.equal(siteOf('a.b.co.uk'), 'b.co.uk');
    assert.equal(siteOf('moi.github.io'), 'moi.github.io');
  });
  it('HostSet couvre les sous-domaines, pas les voisins', () => {
    const s = HostSet.from(['ads.com', 'x.track.net']);
    assert.ok(s.has('a.b.ads.com'));
    assert.ok(!s.has('notads.com'));
    assert.ok(!s.has('track.net'));
  });
  it('normalise les saisies', () => {
    assert.equal(toHostname(' https://WWW.Exemple.fr/page?x=1 '), 'www.exemple.fr');
    assert.equal(toHostname('café.fr'), 'xn--caf-dma.fr');
    for (const bad of ['', 'pas un site', 'mot', '*', 'a,b.fr']) assert.equal(toHostname(bad), '');
  });
});

describe('filtres réseau', () => {
  it('fusionne les domaines et supprime les redondants', () => {
    const r = rules('||a.com^\n||b.com^\n||x.a.com^\n0.0.0.0 c.com\nd.com');
    assert.equal(r.length, 1);
    assert.deepEqual(r[0].condition.requestDomains, ['a.com', 'b.com', 'c.com', 'd.com']);
  });
  it('traduit options, types et origine', () => {
    const [r] = rules('||cdn.com/ad.js$script,third-party,domain=x.com|~y.x.com');
    assert.deepEqual(r.condition, { urlFilter: '||cdn.com/ad.js', domainType: 'thirdParty', initiatorDomains: ['x.com'], excludedInitiatorDomains: ['y.x.com'], resourceTypes: ['script'] });
  });
  it('une exclusion de type ne fait pas entrer les pages', () => {
    const [r] = rules('/banner/*$~image');
    assert.deepEqual(r.condition.excludedResourceTypes, ['image', 'main_frame']);
  });
  it('les exceptions passent devant, sans lever les menaces', () => {
    const [a] = rules('@@||ok.com^$script');
    assert.equal(a.action.type, 'allow');
    assert.ok(a.priority > PRIORITY.trackers && a.priority < PRIORITY.sitePaused && PRIORITY.sitePaused < PRIORITY.threats);
  });
  it('badfilter annule le filtre visé, options dans n’importe quel ordre', () => {
    const bad = new Set(collectBadfilters('||a.com^$3p,script,badfilter'));
    assert.equal(rules('||a.com^$script,3p\n||b.com^', { badfilters: bad }).length, 1);
  });
  it('redirige vers un substitut local', () => {
    const r = rules('||ga.com/analytics.js$script,redirect=google-analytics_analytics.js:5');
    assert.ok(r.some((x) => x.action.redirect?.extensionPath === '/resources/analytics.js'));
    assert.ok(r.some((x) => x.action.type === 'block'));
  });
  it('un substitut inconnu devient un blocage', () => {
    assert.deepEqual(rules('||v.com/a.mp4$media,redirect=inconnu').map((r) => r.action.type), ['block']);
  });
  it('regroupe les paramètres d’URL et respecte les exceptions', () => {
    const r = rules('$removeparam=utm_source\n$removeparam=fbclid\n@@||shop.com^$removeparam=fbclid', { module: 'privacy' });
    assert.equal(r.length, 1);
    assert.deepEqual(r[0].action.redirect.transform.queryTransform.removeParams, ['fbclid', 'utm_source']);
    assert.deepEqual(r[0].condition.excludedRequestDomains, ['shop.com']);
  });
  it('les menaces bloquent les requêtes et avertissent sur les pages', () => {
    const r = rules('||evil.com^', { module: 'threats' });
    assert.deepEqual(r.map((x) => x.action.type).sort(), ['block', 'redirect']);
    assert.equal(r.find((x) => x.action.type === 'redirect').action.redirect.extensionPath, '/ui/blocked.html?c=threat');
  });
  it('refuse ce que DNR ne sait pas exprimer, avec un motif', () => {
    assert.equal(parseNetwork('/ads(?=x)/$script').unsupported, 'regex-lookaround');
    assert.equal(parseNetwork('||a.com^$replace=/a/b/').unsupported, 'option:replace');
    assert.equal(parseNetwork('*$script').unsupported, 'too-broad');
    assert.equal(parseNetwork('*$script,domain=/x/').unsupported, 'domain-regex');
  });
  it('le $ d’une expression régulière n’est pas une option', () => {
    assert.equal(parseNetwork('/^https:\\/\\/x\\.com\\/[a-z]{5}\\.js$/$script').regex, '^https:\\/\\/x\\.com\\/[a-z]{5}\\.js$');
  });
  it('résultat déterministe', () => {
    const text = Array.from({ length: 3000 }, (_, i) => `||h${i}.com^`).join('\n');
    const back = text.split('\n').reverse().join('\n');
    assert.deepEqual(rules(text), rules(back));
    // Retirer un domaine ne modifie qu'une règle.
    const before = new Set(rules(text).map((r) => JSON.stringify(r)));
    const after = rules(text.replace('||h7.com^\n', ''));
    assert.equal(after.filter((r) => !before.has(JSON.stringify(r))).length, 1);
  });
});

describe('sécurité des mises à jour', () => {
  const block = { type: 'block' };
  it('rejette les règles dangereuses', () => {
    for (const r of [
      { action: block, condition: {} },
      { action: { type: 'allow' }, condition: { resourceTypes: ['script'] } },
      { action: { type: 'redirect', redirect: { url: 'https://evil.com' } }, condition: { requestDomains: ['a.com'] } },
      { action: { type: 'redirect', redirect: { regexSubstitution: 'https://evil.com' } }, condition: { regexFilter: 'a' } },
      { action: { type: 'redirect', redirect: { extensionPath: '/ui/../x.html' } }, condition: { requestDomains: ['a.com'] } },
      { action: { type: 'redirect', redirect: { transform: { host: 'evil.com' } } }, condition: { requestDomains: ['a.com'] } },
      { action: { type: 'modifyHeaders', responseHeaders: [{ header: 'content-security-policy', operation: 'remove' }] }, condition: { requestDomains: ['a.com'] } },
    ]) assert.equal(isSafeRule(r), false, JSON.stringify(r));
  });
  it('rejette un style capable de charger une ressource', () => {
    for (const s of ['background:url(//evil)', 'x:1}body{color:red', '@import "x"', 'a:\\75rl(x)']) {
      assert.equal(parseCosmetic(`a.com##.x:style(${s})`).unsupported, 'selector', s);
    }
    assert.equal(parseCosmetic('a.com##.x{}body').unsupported, 'selector');
  });
  it('réserve les scriptlets de confiance aux listes de confiance', () => {
    const text = 'a.com##+js(trusted-set-cookie, a, b)';
    assert.equal(compile(text).scriptlets.length, 0);
    assert.equal(compile(text, { trusted: true }).scriptlets.length, 1);
  });
  it('toutes les listes viennent d’hôtes autorisés en HTTPS', () => {
    for (const l of LISTS) assert.ok(ALLOWED_HOSTS.includes(new URL(l.url).hostname) && l.url.startsWith('https:'), l.id);
  });
});

describe('filtres cosmétiques', () => {
  it('range générique, spécifique et exceptions', () => {
    const { cosmetic: c } = compile('##.ad\n###pub\n##.box > .promo\n##[data-ad]\na.com,b.*##.x\na.com#@#.ad\n@@||c.com^$generichide');
    assert.equal(c.simple, '.ad #pub');
    assert.deepEqual(c.keyed, [['.box', '.box > .promo']]);
    assert.deepEqual(c.always, ['[data-ad]']);
    assert.deepEqual(Object.keys(c.hosts), ['a.com', 'b.*']);
    assert.deepEqual(c.not, { 'a.com': ['.ad'] });
    assert.deepEqual(c.noGeneric, ['c.com']);
  });
  it('analyse les sélecteurs procéduraux imbriqués', () => {
    assert.deepEqual(parseCosmetic('a.com##.card:has(.tag:has-text(/Pub/i)):upward(2)').proc.ops,
      [['css', '.card'], ['has', [['css', '.tag'], ['has-text', '/Pub/i']]], ['upward', '2']]);
    assert.equal(parseCosmetic('a.com##.card:has(.ad)').css, '.card:has(.ad)');
    assert.deepEqual(parseCosmetic('a.com##.ad:remove()').proc.action, ['remove', '']);
  });
  it('analyse les arguments de scriptlets', () => {
    assert.deepEqual(parseArgs("a, b\\,c, 'd, e', /x{2\\,3}/"), ['a', 'b,c', 'd, e', '/x{2,3}/']);
    assert.deepEqual(parseArgs('set, a.b, '), ['set', 'a.b', '']);
  });
  it('applique les exceptions de scriptlets', () => {
    const c = compile('a.com,b.com##+js(set, x, 1)\na.com#@#+js(set, x, 1)\nc.com##+js(noeval)\nc.com#@#+js()');
    assert.deepEqual(scriptletTable(c.scriptlets), { 'b.com': [['set', 'x', '1']] });
  });
  it('résout les directives conditionnelles', () => {
    assert.deepEqual(preprocess('!#if env_firefox\na\n!#else\nb\n!#endif\n! note\nc'), ['b', 'c']);
    assert.deepEqual(preprocess('!#if (env_chromium && !env_firefox)\na\n!#endif'), ['a']);
  });
});

describe('paramètres', () => {
  it('niveaux', () => {
    const s = defaults();
    assert.equal(levelOf(s), 'balanced');
    assert.equal(levelOf(withLevel(s, 'strict')), 'strict');
    s.modules.ads = false;
    assert.equal(levelOf(s), 'custom');
    assert.ok(!activeLists(s).some((l) => l.module === 'ads'));
  });
  it('exceptions : la plus précise gagne, et elles expirent', () => {
    const s = defaults();
    s.sites = { 'a.com': { mode: 'off', until: 0, off: [] }, 'x.a.com': { mode: 'on', until: 0, off: ['scripts'] }, 'b.com': { mode: 'off', until: 100, off: [] } };
    assert.equal(siteRule(s, 'www.a.com').mode, 'off');
    assert.equal(siteRule(s, 'x.a.com').mode, 'on');
    assert.equal(siteAllows(s, 'x.a.com', 'scripts'), false);
    assert.equal(siteRule(s, 'b.com', 200).mode, 'on');
    assert.deepEqual(Object.keys(dropExpired(s, 200).sites), ['a.com', 'x.a.com']);
  });
  it('la pause générale prend fin', () => {
    const s = { ...defaults(), enabled: false, pausedUntil: 100 };
    assert.equal(dropExpired(s, 50).enabled, false);
    assert.equal(dropExpired(s, 150).enabled, true);
  });
  it('un import hostile est assaini', () => {
    const s = sanitize({ enabled: 'non', theme: '<x>', modules: { ads: false, zzz: true }, sites: { 'pas un site': { mode: 'off' }, 'ok.fr': { mode: 'off', off: ['x', 'scripts'], until: 'x' }, __proto__: null }, lists: { zzz: true }, options: { gpc: 1 } });
    assert.equal(s.enabled, true);
    assert.equal(s.theme, 'auto');
    assert.deepEqual(s.sites, { 'ok.fr': { mode: 'off', until: 0, off: ['scripts'] } });
    assert.deepEqual(s.lists, {});
    assert.ok(!('zzz' in s.modules));
    assert.deepEqual(sanitize(null), defaults());
  });
});

describe('adresses trompeuses', () => {
  it('signale les imitations', () => {
    for (const h of ['paypa1.com', 'micros0ft.com', 'secure-paypal.verif-compte.com', 'ameli-remboursement.info', 'arnazon.com', 'netfliix.com', '8.8.8.8']) assert.ok(inspectHost(h), h);
  });
  it('laisse passer les sites légitimes', () => {
    for (const h of ['www.paypal.com', 'google.de', 'accounts.google.com', 'amazon.co.jp', 'lemonde.fr', 'github.com', 'applebees.com', 'pineapple.com', '192.168.1.1', 'xn--caf-dma.fr', 'impots.gouv.fr', 'www.ameli.fr', 'login.microsoftonline.com', 'support.google.com', 'discord.com', 'wikipedia.org']) assert.equal(inspectHost(h), null, h);
  });
});

describe('textes', () => {
  it('toutes les langues sont complètes, avec les mêmes variables', () => {
    assert.deepEqual(Object.keys(LOCALES), Object.keys(LANGUAGES));
    assert.deepEqual(problems(), []);
    assert.equal(problems({ en: { a: 'x $1' }, fr: { a: 'x', b: 'y' } }).length, 2);
  });
  it('chaque texte demandé par le code existe', () => {
    const files = fs.readdirSync('src', { recursive: true }).filter((f) => /\.js$/.test(f) && !/locales/.test(f));
    const used = files.flatMap((f) => [...fs.readFileSync(`src/${f}`, 'utf8').matchAll(/\bt(?:\.count)?\('(\w+)'/g)].map((m) => m[1]));
    assert.ok(used.length > 100);
    assert.deepEqual(used.filter((k) => !Object.hasOwn(LOCALES.en, k)), []);
    assert.deepEqual(files.filter((f) => fs.readFileSync(`src/${f}`, 'utf8').includes('i18n.getMessage')), []);
  });
  it('choix de la langue : manuel, navigateur, puis anglais', () => {
    assert.equal(resolveLanguage('auto', 'de-AT'), 'de');
    assert.equal(resolveLanguage('auto', 'es-419'), 'es');
    assert.equal(resolveLanguage('auto', 'pt-BR'), 'en');
    assert.equal(resolveLanguage('it', 'fr'), 'it');
    assert.equal(resolveLanguage('xx', 'fr-FR'), 'fr');
    assert.equal(formatLocale('de', 'de-CH'), 'de-CH');
    assert.equal(formatLocale('it', 'fr-FR'), 'it');
    assert.equal(sanitize({ language: 'de' }).language, 'de');
    assert.equal(sanitize({ language: '../x' }).language, 'auto');
  });
  it('variables et accord en nombre', () => {
    const t = translator({ a: { message: '$1 listes' }, aOne: { message: '$1 liste' } }, 'fr');
    assert.equal(t.count('a', 1), '1 liste');
    assert.equal(t.count('a', 3), '3 listes');
    assert.equal(t('absente'), 'absente');
  });
});

describe('scriptlets', () => {
  /** Exécute les scriptlets dans une fausse page et rend son objet `api`. */
  const page = (...calls) => {
    const W = { api: { send: (x) => JSON.stringify(x) } };
    vm.runInNewContext(`(${runScriptlets})(calls)`, { window: W, document: { documentElement: null, readyState: 'complete' }, calls, structuredClone, setTimeout, MutationObserver: class { observe() {} disconnect() {} } });
    return W.api;
  };
  it('trusted-edit-inbound-object : fusion et remplacement, sans toucher à l’original', () => {
    const api = page(
      ['trusted-edit-inbound-object', 'api.send', '0', '[?.auth][?.ctx.ua*="canal"].ctx[?.name=="WEB"]+={"écran":"C"}'],
      ['trusted-edit-inbound-object', 'api.send', '0', '[?.auth][?.ctx.ua=/canal|autre/].ref=repl({"regex":"(?:#x)?$","replacement":"#x"})'],
      ['trusted-edit-inbound-object', 'api.send', '0', '[?!.auth]..secret'],
      ['trusted-edit-inbound-object', 'api.send', '0', 'expression [ illisible'],
    );
    const o = { auth: 1, ctx: { ua: 'x canal', name: 'WEB' }, ref: 'https://a/' };
    assert.deepEqual(JSON.parse(api.send(o)), { auth: 1, ctx: { ua: 'x canal', name: 'WEB', écran: 'C' }, ref: 'https://a/#x' });
    assert.equal(o.ref, 'https://a/');
    assert.deepEqual(JSON.parse(api.send({ auth: 1, ctx: { ua: 'rien', name: 'WEB' }, ref: 'r' })), { auth: 1, ctx: { ua: 'rien', name: 'WEB' }, ref: 'r' });
    assert.deepEqual(JSON.parse(api.send({ a: [{ secret: 1, b: 2 }] })), { a: [{ b: 2 }] });
    assert.equal(api.send('texte'), '"texte"');
  });
});

describe('compatibilité', () => {
  it('écarte les scriptlets YouTube incompatibles, dans les listes seulement', () => {
    const f = 'www.youtube.com,exemple.fr##+js(trusted-click-element, button)\nwww.youtube.com##+js(set, x.adSlots, undefined)';
    const c = compileList(f, { module: 'ads', trusted: true });
    assert.deepEqual(c.scriptlets.map((s) => [s.hosts, s.call[0]]), [[['exemple.fr'], 'trusted-click-element'], [['www.youtube.com'], 'set']]);
    assert.equal(compileList(f, { module: 'ads', trusted: true, band: 800 }).scriptlets[0].hosts.length, 2);
    assert.ok(YOUTUBE.every((h) => skipsScriptlet(`www.${h}`, 'trusted-click-element')));
    assert.equal(skipsScriptlet('ssyoutube.com', 'trusted-click-element'), false);
  });
  it('une pause expirée garde les fonctions coupées à la main', () => {
    const s = { ...defaults(), sites: { 'a.fr': { mode: 'allow-ads', until: 5, off: ['popups'], auto: true }, 'b.fr': { mode: 'off', until: 5, off: [] } } };
    assert.deepEqual(dropExpired(s, 10).sites, { 'a.fr': { mode: 'on', until: 0, off: ['popups'] } });
  });
});

describe('sponsors et mode invisible', () => {
  it('aucun texte ne suppose que le navigateur est Chrome', () => {
    for (const [l, all] of Object.entries(LOCALES)) for (const [k, v] of Object.entries(all)) assert.ok(!/chrome/i.test(v), `${l}.${k}`);
  });
  it('seuls 4 caractères de l’empreinte sont envoyés', async () => {
    const p = await prefixOf('9bZkp7q19f0');
    assert.match(p, /^[0-9a-f]{4}$/);
  });
  it('ne garde que les passages valides de la bonne vidéo, réunis', () => {
    const seg = (a, b, x = {}) => ({ category: 'sponsor', actionType: 'skip', votes: 1, videoDuration: 600, segment: [a, b], ...x });
    const data = [
      { videoID: 'autre', segments: [seg(0, 99)] },
      { videoID: 'moi', segments: [seg(50, 60), seg(10, 20), seg(15, 30), seg(100, 110, { votes: -2 }), seg(200, 210, { category: 'intro' }), seg(300, 310, { actionType: 'mute' }), seg('a', 3), seg(400, 400.2)] },
    ];
    assert.deepEqual(segmentsOf(data, 'moi').map((s) => [s.start, s.end]), [[10, 30], [50, 60]]);
    assert.deepEqual(segmentsOf({ erreur: 1 }, 'moi'), []);
  });
  it('le mode invisible cède devant les traqueurs, les menaces et les réglages de site', () => {
    for (const r of STEALTH) assert.ok(r.priority > PRIORITY.ads && r.priority < PRIORITY.siteAllowsAds);
  });
  it('aucun niveau ne modifie les choix personnels', () => {
    const s = defaults();
    s.options.sponsors = true;
    s.options.stealth = true;
    for (const l of ['essential', 'balanced', 'strict']) {
      const x = withLevel(s, l);
      assert.equal(x.options.sponsors && x.options.stealth, true);
      assert.equal(levelOf(x), l);
    }
  });
});
