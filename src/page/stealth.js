/**
 * Mode invisible, exécuté dans la page avant ses propres scripts.
 *
 * Les détecteurs de bloqueurs procèdent de trois façons : mesurer une fausse publicité, appeler une
 * adresse publicitaire connue, chercher des fonctions modifiées. Ici, rien n'est débloqué : la page reçoit
 * seulement la réponse qu'elle aurait eue sans bloqueur.
 */
(() => {
  const W = window;
  const { apply, construct } = Reflect;
  const define = Object.defineProperty;
  const descriptor = Object.getOwnPropertyDescriptor;

  // ---------- Fonctions modifiées ----------
  /** Un Proxy se trahit par un `toString` sans nom. Vaut aussi pour les correctifs des listes. */
  const wrap = (obj, name, handler) => {
    const d = descriptor(obj, name);
    if (typeof d?.value !== 'function') return;
    define(obj, name, { ...d, value: new Proxy(d.value, { apply: handler }) });
  };
  const wrapGetter = (obj, name, handler) => {
    const d = descriptor(obj, name);
    if (!d?.get || !d.configurable) return;
    define(obj, name, { ...d, get: new Proxy(d.get, { apply: handler }) });
  };
  wrap(Function.prototype, 'toString', (target, self, args) => {
    const text = apply(target, self, args);
    if (text !== 'function () { [native code] }') return text;
    const name = descriptor(self, 'name')?.value;
    return typeof name === 'string' && !name.startsWith('bound ') ? `function ${name}() { [native code] }` : text;
  });

  // ---------- Fausses publicités ----------
  const BAIT = /(^|[\s_-])(ads?|ad-?(box|banner|block|unit|slot|zone|space|content|container|wrapper|frame|text|tester|placement|placeholder|sense|s?box)s?|adsbygoogle|advert\w*|banner[_-]?ads?|text[_-]?ads?|pub_\d+x\d+\w*|doubleclick|sponsor\w*|publicite)([\s_-]|\d|$)/i;
  const nativeStyle = W.getComputedStyle;
  const named = (el) => BAIT.test(`${el.id} ${typeof el.className === 'string' ? el.className : ''}`);
  /** Sélecteurs que la page masque elle-même (feuilles lisibles), relevés une fois par feuille. */
  const sheets = new WeakMap();
  const pageHides = (el) => {
    for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      let known = sheets.get(sheet);
      if (known?.n !== rules.length) {
        const list = [];
        const walk = (rows) => { for (const r of rows) { if (r.style?.display === 'none' && r.selectorText) list.push(r.selectorText); if (r.cssRules?.length) walk(r.cssRules); } };
        walk(rules);
        known = { n: rules.length, list };
        sheets.set(sheet, known);
      }
      if (known.list.some((s) => { try { return el.matches(s); } catch { return false; } })) return true;
    }
    return false;
  };
  /** L'élément est-il masqué parce qu'il ressemble à une publicité, et non par la page elle-même ? */
  const hiddenBait = (el) => {
    if (!(el instanceof HTMLElement) || !el.isConnected) return false;
    for (let n = el, i = 0; n instanceof HTMLElement && i < 4; n = n.parentElement, i++) {
      if (apply(nativeStyle, W, [n]).display !== 'none') continue;
      const own = n.style.getPropertyValue('display') === 'none' && !n.style.getPropertyPriority('display');
      return !own && !n.hidden && named(n) && !pageHides(n);
    }
    return false;
  };
  const size = (el) => {
    const cs = apply(nativeStyle, W, [el]);
    const px = (v, d) => (/^[\d.]+px$/.test(v) && parseFloat(v) >= 1 ? parseFloat(v) : d);
    return { width: px(cs.width, 300), height: px(cs.height, 18) };
  };

  // La mesure réelle passe d'abord : seules les tailles nulles demandent une vérification.
  for (const [proto, name, side] of [
    [HTMLElement.prototype, 'offsetHeight', 'height'], [HTMLElement.prototype, 'offsetWidth', 'width'],
    [Element.prototype, 'clientHeight', 'height'], [Element.prototype, 'clientWidth', 'width'],
    [Element.prototype, 'scrollHeight', 'height'], [Element.prototype, 'scrollWidth', 'width'],
  ]) {
    wrapGetter(proto, name, (target, self, args) => {
      const v = apply(target, self, args);
      return v === 0 && hiddenBait(self) ? Math.round(size(self)[side]) : v;
    });
  }
  wrapGetter(HTMLElement.prototype, 'offsetParent', (target, self, args) => apply(target, self, args) ?? (hiddenBait(self) ? document.body : null));
  const rect = (el) => { const s = size(el); return new DOMRect(0, 0, s.width, s.height); };
  wrap(Element.prototype, 'getBoundingClientRect', (target, self, args) => {
    const r = apply(target, self, args);
    return !r.width && !r.height && hiddenBait(self) ? rect(self) : r;
  });
  wrap(Element.prototype, 'getClientRects', (target, self, args) => {
    const r = apply(target, self, args);
    return !r.length && hiddenBait(self) ? [rect(self)] : r;
  });
  if (Element.prototype.checkVisibility) wrap(Element.prototype, 'checkVisibility', (target, self, args) => apply(target, self, args) || hiddenBait(self));
  wrap(W, 'getComputedStyle', (target, self, args) => {
    const cs = apply(target, self, args);
    if (args[1] || cs.display !== 'none' || !hiddenBait(args[0])) return cs;
    const fake = { display: 'block', visibility: 'visible', opacity: '1' };
    return new Proxy(cs, {
      get(t, k) {
        if (Object.hasOwn(fake, k)) return fake[k];
        if (k === 'getPropertyValue') return (p) => fake[p] ?? t.getPropertyValue(p);
        const v = Reflect.get(t, k, t);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  });

  // ---------- Requêtes d'essai ----------
  const HOSTS = new Set(['googlesyndication.com', 'doubleclick.net', 'googleadservices.com', 'googletagservices.com', 'adservice.google.com',
    'adnxs.com', 'amazon-adsystem.com', 'criteo.com', 'criteo.net', 'taboola.com', 'outbrain.com', 'pubmatic.com', 'rubiconproject.com',
    'openx.net', 'casalemedia.com', 'adform.net', 'smartadserver.com', 'teads.tv', 'media.net', 'moatads.com', 'ads-twitter.com', 'yieldmo.com',
    'propellerads.com', 'popads.net', 'exoclick.com', 'juicyads.com', 'adsterra.com', 'adcolony.com', 'carbonads.com', 'carbonads.net', 'buysellads.com',
    'advertising.com', 'adtago.s3.amazonaws.com', 'adroll.com', '2mdn.net', 'sharethrough.com', 'indexww.com', '3lift.com', 'bidswitch.net']);
  const FILE = /\/(ads?|adv|advert(s|isement|isements|ising)?|ad[_-]?(banner|block|sense|frame|script|loader|provider)s?|(google[_-]?)?adsense|ad-min|wp-banners|dfp|adsbygoogle|show_?ads?|banner_?ads?|prebid(-ads)?|pop_?(ads|under))\.(js|gif|png|jpe?g|html?)$/i;
  const isAd = (url) => {
    let u;
    try { u = new URL(url, document.baseURI); } catch { return false; }
    for (let h = u.hostname; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) if (HOSTS.has(h)) return true;
    return FILE.test(u.pathname);
  };
  const values = (obj, props) => { for (const [k, value] of Object.entries(props)) define(obj, k, { value, configurable: true }); };

  // Script ou image refusé : la page reçoit « chargé » au lieu de « erreur ».
  W.addEventListener('error', (e) => {
    const el = e.target;
    if (!e.isTrusted || !(el instanceof HTMLScriptElement || el instanceof HTMLImageElement || el instanceof HTMLLinkElement)) return;
    if (!isAd(el.src || el.href)) return;
    e.stopImmediatePropagation();
    el.dispatchEvent(new Event('load'));
  }, true);

  wrap(W, 'fetch', (target, self, args) => {
    const p = apply(target, self, args);
    let url = '';
    let mode = '';
    try {
      const r = args[0] instanceof Request ? args[0] : null;
      url = new URL(r ? r.url : String(args[0]), document.baseURI).href;
      mode = args[1]?.mode ?? r?.mode ?? '';
    } catch { return p; }
    return p.then((res) => {
      if (res.url.startsWith('chrome-extension:')) values(res, { url, redirected: false });
      return res;
    }, (error) => {
      if (error?.name === 'AbortError' || !isAd(url)) throw error;
      const res = new Response('', { status: 200, statusText: 'OK' });
      values(res, mode === 'no-cors' ? { type: 'opaque', status: 0, ok: false, statusText: '' } : { type: 'cors', url });
      return res;
    });
  });

  const X = W.XMLHttpRequest;
  const urls = new WeakMap();
  wrap(X.prototype, 'open', (target, self, args) => {
    try { urls.set(self, new URL(String(args[1]), document.baseURI).href); } catch { urls.delete(self); }
    return apply(target, self, args);
  });
  wrapGetter(X.prototype, 'responseURL', (target, self, args) => {
    const v = apply(target, self, args);
    return v.startsWith('chrome-extension:') ? urls.get(self) ?? '' : v;
  });
  const failed = (x) => x.readyState === 4 && x.status === 0 && isAd(urls.get(x) ?? '');
  // Posés dès la construction, donc avant tout écouteur de la page.
  const Fake = new Proxy(X, {
    construct(target, args, self) {
      const x = construct(target, args, self);
      const faked = new WeakSet();
      x.addEventListener('readystatechange', () => {
        if (!failed(x)) return;
        faked.add(x);
        const text = x.responseType === '' || x.responseType === 'text';
        values(x, { status: 200, statusText: 'OK', responseURL: urls.get(x), response: text ? '' : null, ...(text && { responseText: '' }) });
      });
      x.addEventListener('error', (e) => {
        if (!faked.has(x)) return;
        e.stopImmediatePropagation();
        x.dispatchEvent(new ProgressEvent('load'));
      });
      return x;
    },
  });
  define(X.prototype, 'constructor', { value: Fake, writable: true, configurable: true });
  define(W, 'XMLHttpRequest', { ...descriptor(W, 'XMLHttpRequest'), value: Fake });
})();
