/**
 * Script de contenu principal. Volontairement petit : il observe la page et délègue au service worker.
 * Il ne contient aucune règle ; les feuilles de style sont injectées par le navigateur.
 */
(() => {
  if (globalThis.__nacre) return;
  globalThis.__nacre = true;

  const send = (msg) => chrome.runtime.sendMessage(msg).then((r) => r?.data, () => null);
  const HIDE = 'display:none!important';
  const hide = (el) => { el.style.cssText += `;${HIDE}`; };
  const whenReady = (fn) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn, { once: true }) : fn());

  // ---------- Masquage générique ----------
  /** Relève les classes et identifiants nouveaux, une seule fois chacun. */
  function survey() {
    const seen = new Set();
    let batch = [];
    let roots = [];
    let timer = 0;
    let quiet = 0;

    const token = (t) => { if (t.length > 1 && t.length < 80 && !seen.has(t)) { seen.add(t); batch.push(t); } };
    const read = (el) => {
      if (el.id) token(`#${el.id}`);
      for (const c of el.classList) token(`.${c}`);
    };
    const flush = () => {
      timer = 0;
      for (const root of roots) {
        if (!root.isConnected) continue;
        read(root);
        if (root.firstElementChild) root.querySelectorAll('[id],[class]').forEach(read);
      }
      roots = [];
      while (batch.length) send({ t: 'tokens', list: batch.splice(0, 3000) }).then((hit) => { quiet = hit ? 0 : quiet + 1; });
    };
    // Une page qui change sans cesse sans jamais rien révéler est relevée de moins en moins souvent.
    const schedule = () => { timer ||= setTimeout(flush, Math.min(60 + quiet * 40, 1000)); };

    const start = () => {
      roots.push(document.documentElement);
      flush();
      new MutationObserver((records) => {
        for (const r of records) {
          if (r.type === 'attributes') read(r.target);
          else for (const n of r.addedNodes) if (n.nodeType === 1) roots.push(n);
        }
        if (roots.length || batch.length) schedule();
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
    };
    if (document.documentElement) start(); else whenReady(start);
  }

  // ---------- Espaces laissés vides ----------
  function collapse(urls) {
    const set = new Set(urls);
    for (const el of document.querySelectorAll('img[src],iframe[src]')) {
      if (!set.has(el.src)) continue;
      hide(el);
      const box = el.parentElement;
      if (box && box !== document.body && box.childElementCount === 1 && !box.textContent.trim()) hide(box);
    }
  }
  chrome.runtime.onMessage.addListener((m) => { if (m?.t === 'collapse') collapse(m.urls); });

  // ---------- Murs anti-bloqueur ----------
  const WALL = /(d[ée]sactive[rz]?|disable|turn off|deaktivier|desactiv|disattiv|whitelist|allow ads|autorise[rz]?).{0,60}(ad ?-?block|bloqueur|werbeblocker|bloqueador|publicit)|(ad ?-?block(er)?|bloqueur de pub\w*).{0,40}(d[ée]tect|detected|enabled|activ[ée])/i;
  function findWall(mode) {
    const w = innerWidth;
    const h = innerHeight;
    for (const [x, y] of [[0.5, 0.5], [0.5, 0.25], [0.5, 0.75], [0.5, 0.92]]) {
      let el = document.elementFromPoint(w * x, h * y);
      while (el && el !== document.body && el !== document.documentElement) {
        const cs = getComputedStyle(el);
        if ((cs.position === 'fixed' || (cs.position === 'absolute' && Number(cs.zIndex) > 100)) && el.innerText?.length < 3000 && WALL.test(el.innerText)) {
          if (mode === 'hide') {
            hide(el);
            document.querySelectorAll('body *').forEach((n) => {
              const c = getComputedStyle(n);
              if (c.position === 'fixed' && n.offsetWidth >= w * 0.95 && n.offsetHeight >= h * 0.95 && !n.innerText?.trim()) hide(n);
            });
            for (const n of [document.documentElement, document.body]) n.style.cssText += ';overflow:auto!important;position:static!important';
          }
          send({ t: 'wall', hidden: mode === 'hide' });
          return true;
        }
        el = el.parentElement;
      }
    }
    return false;
  }

  // ---------- Détection locale d'encarts ----------
  const SIZES = new Set(['728x90', '300x250', '336x280', '160x600', '300x600', '120x600', '970x250', '970x90', '320x50', '320x100', '468x60', '250x250', '300x1050']);
  const AD_URL = /[/._?&=-](ads?|adserver|adframe|adunit|banner|sponsor|creative|zoneid|affiliate|promo(tion)?s?)[/._?&=-]/i;
  const AD_NAME = /(^|[\s_-])(ads?|advert(isement)?|sponsor(ed)?|banner|dfp|gpt|pub(licite)?)([\s_-]|\d|$)/i;
  /** Deux indices indépendants au minimum, dont le format publicitaire standard. */
  const checked = new WeakSet();
  function findAds() {
    for (const el of document.querySelectorAll('iframe,a[target="_blank"] > img')) {
      if (checked.has(el)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      checked.add(el);
      if (!SIZES.has(`${Math.round(r.width)}x${Math.round(r.height)}`)) continue;
      const url = el.localName === 'iframe' ? el.src : el.parentElement.href;
      let foreign = false;
      try { foreign = new URL(url).hostname.split('.').slice(-2).join('.') !== location.hostname.split('.').slice(-2).join('.'); } catch { continue; }
      const names = [el, el.parentElement, el.parentElement?.parentElement].map((n) => `${n?.id} ${n?.className} ${n?.title ?? ''}`).join(' ');
      if (foreign && (AD_URL.test(url) || AD_NAME.test(names))) {
        hide(el);
        send({ t: 'found', url });
      }
    }
  }

  // Signal du garde anti-popup (niveau strict). Plafonné : la page pourrait imiter l'événement.
  let popups = 0;
  document.addEventListener('nacre-popup', (e) => { if (++popups <= 20) send({ t: 'popup', url: String(e.detail) }); });

  // ---------- Mesures ----------
  function measure() {
    const nav = performance.getEntriesByType('navigation')[0];
    const site = location.hostname.split('.').slice(-2).join('.');
    const times = performance.getEntriesByType('resource')
      .filter((r) => r.duration > 0 && /script|img|iframe|xmlhttprequest|fetch/.test(r.initiatorType) && !new URL(r.name, location.href).hostname.endsWith(site))
      .map((r) => r.duration).sort((a, b) => a - b);
    send({ t: 'metrics', load: nav?.loadEventEnd, resource: times.length > 2 ? times[times.length >> 1] : undefined });
  }

  send({ t: 'hello' }).then((cfg) => {
    if (!cfg) return;
    if (cfg.generic) survey();
    if (cfg.proc.length) globalThis.__nacreProcedural?.(cfg.proc);
    whenReady(() => {
      if (cfg.wall && window === top) {
        let tries = 0;
        const look = () => { if (!findWall(cfg.wall) && ++tries < 4) setTimeout(look, 1500 * tries); };
        setTimeout(look, 1200);
      }
      if (cfg.heuristics) [600, 2500, 6000].forEach((ms) => setTimeout(findAds, ms));
    });
    if (cfg.metrics) {
      const go = () => setTimeout(measure, 800);
      if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
    }
  });
})();
