/**
 * Bibliothèque de scriptlets, exécutée dans le contexte de la page (monde MAIN).
 *
 * `runScriptlets` est autonome : aucune référence extérieure. Elle est sérialisée par la fabrication
 * (fichiers par lots d'hôtes) et par `scripting.executeScript` (règles issues d'une mise à jour).
 *
 * @param {string[][]} calls [[nom, ...arguments]]
 */
export function runScriptlets(calls) {
  const W = window;
  const D = document;
  const noop = () => {};
  const token = Math.random().toString(36).slice(2);

  // ---------- Outils ----------
  /** '' = tout ; '/re/f' = expression ; sinon sous-chaîne. */
  const matcher = (text = '') => {
    if (text === '' || text === '*') return () => true;
    const m = text.match(/^\/(.+)\/([a-z]*)$/s);
    if (m) {
      try {
        const re = new RegExp(m[1], m[2].replace(/[gy]/g, ''));
        return (s) => re.test(s);
      } catch { return () => false; }
    }
    return (s) => s.includes(text);
  };
  const negatable = (text = '') => {
    if (!text.startsWith('!')) return matcher(text);
    const f = matcher(text.slice(1));
    return (s) => !f(s);
  };
  const toRegex = (text) => {
    const m = text.match(/^\/(.+)\/([a-z]*)$/s);
    return m ? new RegExp(m[1], m[2]) : new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  };
  const wrap = (obj, name, apply) => {
    const orig = obj?.[name];
    if (typeof orig !== 'function') return;
    obj[name] = new Proxy(orig, { apply });
  };
  const src = (f) => {
    try { return typeof f === 'function' ? Function.prototype.toString.call(f) : String(f); } catch { return ''; }
  };
  const ready = (fn) => (D.readyState === 'loading' ? D.addEventListener('DOMContentLoaded', fn, { once: true }) : fn());
  /** Exécute `fn` maintenant puis à chaque vague de changements du DOM. */
  const onMutations = (fn, opts = {}) => {
    let queued = false;
    const tick = () => { queued = false; fn(); };
    const start = () => {
      fn();
      new MutationObserver(() => {
        if (queued) return;
        queued = true;
        setTimeout(tick, 40);
      }).observe(D.documentElement, { childList: true, subtree: true, ...opts });
    };
    if (D.documentElement) start(); else ready(start);
  };
  let muted = false;
  const abort = () => {
    if (!muted) {
      muted = true;
      W.addEventListener('error', (e) => {
        if (String(e.message).includes(token)) { e.preventDefault(); e.stopImmediatePropagation(); }
      }, true);
    }
    throw new ReferenceError(token);
  };

  /**
   * Pose un accesseur sur `a.b.c`, y compris quand `a` ou `b` n'existe pas encore.
   * `make(valeurInitiale)` renvoie `{get, set}`.
   */
  const trap = (chain, make, owner = W) => {
    const dot = chain.indexOf('.');
    const prop = dot === -1 ? chain : chain.slice(0, dot);
    const rest = dot === -1 ? '' : chain.slice(dot + 1);
    const desc = Object.getOwnPropertyDescriptor(owner, prop);
    if (!rest) {
      if (desc && !desc.configurable) return;
      let value = desc?.get ? undefined : owner[prop];
      const h = make(() => (desc?.get ? desc.get.call(owner) : value), (v) => { if (desc?.set) desc.set.call(owner, v); else value = v; });
      try { Object.defineProperty(owner, prop, { configurable: true, enumerable: true, get: h.get, set: h.set }); } catch { /* propriété figée */ }
      return;
    }
    let current;
    try { current = owner[prop]; } catch { return; }
    if (current !== null && (typeof current === 'object' || typeof current === 'function')) {
      trap(rest, make, current);
    }
    if (desc && !desc.configurable) return;
    // Accesseur du navigateur : l'objet existe déjà. Accesseur d'un scriptlet voisin : on s'empile dessus,
    // sinon seule la première règle visant `a.x`, `a.y`, `a.z` prendrait effet.
    if (desc?.get && src(desc.get).includes('[native code]')) return;
    try {
      Object.defineProperty(owner, prop, {
        configurable: true,
        enumerable: true,
        get: () => (desc?.get ? desc.get.call(owner) : current),
        set(v) {
          if (desc?.get) desc.set?.call(owner, v); else current = v;
          if (v !== null && (typeof v === 'object' || typeof v === 'function')) trap(rest, make, v);
        },
      });
    } catch { /* propriété figée */ }
  };

  const constant = (text) => {
    const known = {
      undefined: undefined, false: false, true: true, null: null, noopFunc: noop, trueFunc: () => true,
      falseFunc: () => false, throwFunc: () => { throw new Error(); }, noopPromiseResolve: () => Promise.resolve(new Response()),
      noopPromiseReject: () => Promise.reject(new Error()), emptyArr: [], '[]': [], emptyObj: {}, '{}': {}, '': '', "''": '',
    };
    if (Object.hasOwn(known, text)) return known[text];
    if (text.startsWith('{') && text.includes('"value"')) { try { return JSON.parse(text).value; } catch { return undefined; } }
    if (text.startsWith('json:')) { try { return JSON.parse(text.slice(5)); } catch { return undefined; } }
    return text !== '' && !Number.isNaN(Number(text)) ? Number(text) : text;
  };

  // ---------- JSON ----------
  /** Supprime `path` dans `obj`. `[]`/`*` = chaque élément, `[-]` = l'élément si la suite existe. */
  const walk = (obj, parts, i, remove) => {
    if (obj === null || typeof obj !== 'object') return false;
    const p = parts[i];
    const last = i === parts.length - 1;
    if (p === '[-]' || p === '{-}') {
      let hit = false;
      const keys = Object.keys(obj).reverse();
      for (const k of keys) {
        if (last || walk(obj[k], parts, i + 1, false)) {
          hit = true;
          if (remove) Array.isArray(obj) ? obj.splice(Number(k), 1) : delete obj[k];
        }
      }
      return hit;
    }
    if (p === '[]' || p === '{}' || p === '*') {
      let hit = false;
      for (const k of Object.keys(obj)) {
        if (last) { hit = true; if (remove) delete obj[k]; } else if (walk(obj[k], parts, i + 1, remove)) hit = true;
      }
      return hit;
    }
    if (!Object.hasOwn(obj, p)) return false;
    if (last) { if (remove) delete obj[p]; return true; }
    return walk(obj[p], parts, i + 1, remove);
  };
  const pruner = (paths = '', needles = '') => {
    const split = (s) => s.split(/\s+/).filter(Boolean).map((x) => x.split('.'));
    const targets = split(paths);
    const required = split(needles);
    return (obj) => {
      if (obj === null || typeof obj !== 'object') return false;
      if (required.length && !required.every((r) => walk(obj, r, 0, false))) return false;
      let hit = false;
      for (const t of targets) if (walk(obj, t, 0, true)) hit = true;
      return hit;
    };
  };

  /**
   * Modifie un objet désigné par un chemin : `.a..b.*[?.c.d*="x"]` suivi de rien (suppression),
   * `=json`, `+=objet` (fusion) ou `=repl({regex, replacement})`. Renvoie null si l'expression est inconnue.
   */
  const jsonEditor = (text) => {
    const word = /\.(\.?)(\*|[\w$-]+)/y;
    const cond = /\[\?(!?)((?:\.\.?(?:\*|[\w$-]+))+)(?:(==|!=|\^=|\*=|\$=|=)("(?:[^"\\]|\\.)*"|\/(?:[^/\\]|\\.)+\/[a-z]*|[\w.]+))?\]/y;
    const read = (s, from = 0) => {
      const steps = [];
      let i = from;
      for (;;) {
        word.lastIndex = cond.lastIndex = i;
        let m = word.exec(s);
        if (m) { steps.push({ deep: m[1] === '.', key: m[2] }); i = word.lastIndex; continue; }
        m = cond.exec(s);
        if (!m) return [steps, i];
        i += m[0].length;
        const [, not, path, op, raw] = m;
        let test = (v) => v !== undefined;
        if (op) {
          const re = raw[0] === '/' ? toRegex(raw) : null;
          const want = re ? null : (() => { try { return JSON.parse(raw); } catch { return raw; } })();
          test = { '==': (v) => v === want, '!=': (v) => v !== want, '=': (v) => typeof v === 'string' && re?.test(v),
            '^=': (v) => String(v).startsWith(want), '$=': (v) => String(v).endsWith(want), '*=': (v) => typeof v === 'string' && v.includes(want) }[op];
        }
        steps.push({ sub: read(path)[0], not: not === '!', test });
      }
    };
    /** Emplacements `[parent, clé]` désignés par les étapes. */
    const find = (spots, steps) => steps.reduce((list, st) => {
      if (st.sub) return list.filter(([o, k]) => find([[o, k]], st.sub).some(([p, q]) => st.test(p[q])) !== st.not);
      const out = [];
      const visit = (v) => {
        if (v === null || typeof v !== 'object') return;
        if (st.key === '*') for (const k of Object.keys(v)) out.push([v, k]);
        else if (Object.hasOwn(v, st.key)) out.push([v, st.key]);
        if (st.deep) for (const x of Object.values(v)) visit(x);
      };
      for (const [o, k] of list) visit(o[k]);
      return out;
    }, spots);

    const [steps, end] = read(text);
    const tail = text.slice(end);
    let change;
    try {
      const repl = tail.match(/^=repl\((.+)\)$/s);
      if (tail === '') change = (o, k) => { if (Array.isArray(o)) o.splice(Number(k), 1); else delete o[k]; };
      else if (repl) {
        const { regex, replacement } = JSON.parse(repl[1]);
        const re = toRegex(regex.startsWith('/') ? regex : `/${regex}/`);
        change = (o, k) => { if (typeof o[k] === 'string') o[k] = o[k].replace(re, replacement); };
      } else if (tail.startsWith('+=')) {
        const add = JSON.parse(tail.slice(2));
        change = (o, k) => { if (o[k] !== null && typeof o[k] === 'object') Object.assign(o[k], add); };
      } else if (tail.startsWith('=')) {
        const v = JSON.parse(tail.slice(1));
        change = (o, k) => { o[k] = v; };
      }
    } catch { return null; }
    if (!steps.length || !change) return null;
    const spots = (obj) => find([[{ r: obj }, 'r']], steps);
    return {
      hits: (obj) => obj !== null && typeof obj === 'object' && spots(obj).length > 0,
      // De la fin vers le début : retirer un élément de tableau ne décale pas les suivants à traiter.
      apply: (obj) => { const s = spots(obj); s.reverse().forEach(([o, k]) => change(o, k)); return s.length > 0; },
    };
  };

  // ---------- Réseau côté page ----------
  /** `url` ou `method:POST url:/x/` → prédicat sur {url, method, …}. */
  const requestMatcher = (text = '') => {
    if (!text || text === '*') return () => true;
    const parts = /(^|\s)(url|method|mode|credentials|body):/.test(text)
      ? text.split(/\s+(?=\w+:)/).map((p) => [p.slice(0, p.indexOf(':')), negatable(p.slice(p.indexOf(':') + 1))])
      : [['url', negatable(text)]];
    return (r) => parts.every(([k, f]) => f(String(r[k] ?? '')));
  };
  const describeFetch = (args) => {
    const [input, init] = args;
    const req = input instanceof Request ? input : null;
    return { url: req ? req.url : String(input), method: init?.method ?? req?.method ?? 'GET', mode: init?.mode, credentials: init?.credentials, body: typeof init?.body === 'string' ? init.body : '' };
  };
  const editFetch = (match, edit) => wrap(W, 'fetch', (target, self, args) => {
    const p = Reflect.apply(target, self, args);
    if (!match(describeFetch(args))) return p;
    return p.then(async (res) => {
      try {
        const before = await res.clone().text();
        const after = edit(before);
        if (after === before) return res;
        const out = new Response(after, { status: res.status, statusText: res.statusText, headers: res.headers });
        for (const k of ['url', 'type', 'ok', 'redirected']) Object.defineProperty(out, k, { value: res[k] });
        return out;
      } catch { return res; }
    });
  });
  const editXhr = (match, edit) => {
    const proto = W.XMLHttpRequest?.prototype;
    if (!proto) return;
    const state = new WeakMap();
    wrap(proto, 'open', (target, self, args) => {
      if (match({ method: args[0], url: String(args[1]) })) state.set(self, {}); else state.delete(self);
      return Reflect.apply(target, self, args);
    });
    for (const key of ['responseText', 'response']) {
      const d = Object.getOwnPropertyDescriptor(proto, key);
      if (!d?.get) continue;
      Object.defineProperty(proto, key, {
        ...d,
        get() {
          const raw = d.get.call(this);
          const s = state.get(this);
          if (!s || this.readyState !== 4) return raw;
          if (key in s) return s[key];
          try {
            if (typeof raw === 'string') s[key] = edit(raw);
            else if (this.responseType === 'json' && raw) s[key] = JSON.parse(edit(JSON.stringify(raw)));
            else s[key] = raw;
          } catch { s[key] = raw; }
          return s[key];
        },
      });
    }
  };
  const jsonEdit = (prune) => (text) => {
    const obj = JSON.parse(text);
    return prune(obj) ? JSON.stringify(obj) : text;
  };
  const named = (args) => {
    const i = args.indexOf('propsToMatch');
    return i === -1 ? '' : args[i + 1] ?? '';
  };
  const fakeBody = (kind) => ({ emptyArr: '[]', emptyObj: '{}', true: '', '': '' }[kind ?? ''] ?? '');

  // ---------- Minuteries ----------
  const timerDefuser = (name) => (needle = '', delay = '') => {
    const f = negatable(needle);
    const neg = delay.startsWith('!');
    const ms = parseInt(neg ? delay.slice(1) : delay, 10);
    wrap(W, name, (target, self, args) => {
      const sameDelay = Number.isNaN(ms) || ((Number(args[1]) || 0) === ms) !== neg;
      if ((needle || delay) && sameDelay && f(src(args[0]))) args[0] = noop;
      return Reflect.apply(target, self, args);
    });
  };
  const timerBooster = (name) => (needle = '', delay = '1000', boost = '0.05') => {
    const f = matcher(needle);
    const ms = delay === '*' ? NaN : parseInt(delay, 10) || 1000;
    const k = Math.min(50, Math.max(0.001, parseFloat(boost) || 0.05));
    wrap(W, name, (target, self, args) => {
      if ((Number.isNaN(ms) || Number(args[1]) === ms) && f(src(args[0]))) args[1] *= k;
      return Reflect.apply(target, self, args);
    });
  };

  // ---------- Stockage ----------
  const stamp = (v) => v.replaceAll('$now$', String(Date.now())).replaceAll('$currentDate$', new Date().toString())
    .replaceAll('$currentISODate$', new Date().toISOString());
  const setCookie = (name, value, path = '/', maxAge = 31536000) => {
    D.cookie = `${name}=${stamp(value)}; path=${path || '/'}; max-age=${maxAge}${location.protocol === 'https:' ? '; secure' : ''}`;
  };
  const hasCookie = (name, value) => D.cookie.split(/;\s*/).some((c) => c === `${name}=${value}`);
  const storage = (area) => (key, value = '') => {
    if (value === '$remove$') W[area].removeItem(key);
    else W[area].setItem(key, value === 'emptyArr' ? '[]' : value === 'emptyObj' ? '{}' : stamp(value));
  };

  // ---------- Table des scriptlets ----------
  const lib = {
    'set'(chain, value = '') {
      const v = constant(value);
      trap(chain, () => ({ get: () => v, set: noop }));
    },
    'aopr'(chain) { trap(chain, () => ({ get: abort, set: noop })); },
    'aopw'(chain) { trap(chain, (read) => ({ get: read, set: abort })); },
    'acs'(chain, needle = '', context = '') {
      const f = matcher(needle);
      const g = matcher(context);
      const own = D.currentScript;
      const check = () => {
        const s = D.currentScript;
        if (s instanceof HTMLScriptElement && s !== own && (!context || g(s.src)) && f(s.textContent)) abort();
      };
      trap(chain, (read, write) => ({ get() { check(); return read(); }, set(v) { check(); write(v); } }));
    },
    'aost'(chain, needle = '') {
      const f = matcher(needle);
      const check = () => { if (f((new Error().stack ?? '').split('\n').slice(2).join('\n'))) abort(); };
      trap(chain, (read, write) => ({ get() { check(); return read(); }, set(v) { check(); write(v); } }));
    },
    'aeld'(type = '', needle = '') {
      const f = matcher(type);
      const g = matcher(needle);
      wrap(EventTarget.prototype, 'addEventListener', (target, self, args) => {
        const h = args[1];
        if (f(String(args[0])) && g(src(typeof h === 'object' && h ? h.handleEvent : h))) return undefined;
        return Reflect.apply(target, self, args);
      });
    },
    'nostif': timerDefuser('setTimeout'),
    'nosiif': timerDefuser('setInterval'),
    'norafif'(needle = '') {
      const f = negatable(needle);
      wrap(W, 'requestAnimationFrame', (t, s, a) => { if (f(src(a[0]))) a[0] = noop; return Reflect.apply(t, s, a); });
    },
    'nano-stb': timerBooster('setTimeout'),
    'nano-sib': timerBooster('setInterval'),
    'nowoif'(pattern = '') {
      const f = negatable(pattern.replace(/^[01]$/, ''));
      wrap(W, 'open', (target, self, args) => (f(String(args[0] ?? '')) ? null : Reflect.apply(target, self, args)));
    },
    'no-fetch-if'(props = '', body = '') {
      const match = requestMatcher(props);
      wrap(W, 'fetch', (target, self, args) => (props && match(describeFetch(args))
        ? Promise.resolve(new Response(fakeBody(body), { status: 200, statusText: 'OK' }))
        : Reflect.apply(target, self, args)));
    },
    'no-xhr-if'(props = '', body = '') {
      const proto = W.XMLHttpRequest?.prototype;
      if (!proto || !props) return;
      const match = requestMatcher(props);
      const hit = new WeakMap();
      wrap(proto, 'open', (target, self, args) => {
        if (match({ method: args[0], url: String(args[1]) })) hit.set(self, String(args[1])); else hit.delete(self);
        return Reflect.apply(target, self, args);
      });
      wrap(proto, 'send', (target, self, args) => {
        if (!hit.has(self)) return Reflect.apply(target, self, args);
        const text = fakeBody(body);
        const values = { readyState: 4, status: 200, statusText: 'OK', responseURL: hit.get(self), responseText: text, response: self.responseType === 'json' ? {} : text };
        for (const [k, v] of Object.entries(values)) Object.defineProperty(self, k, { value: v, configurable: true });
        setTimeout(() => ['readystatechange', 'load', 'loadend'].forEach((e) => self.dispatchEvent(new ProgressEvent(e))), 1);
        return undefined;
      });
    },
    'json-prune'(paths, needles) {
      const prune = pruner(paths, needles);
      wrap(JSON, 'parse', (t, s, a) => { const o = Reflect.apply(t, s, a); try { prune(o); } catch { /* objet figé */ } return o; });
      wrap(Response.prototype, 'json', (t, s, a) => Reflect.apply(t, s, a).then((o) => { try { prune(o); } catch { /* objet figé */ } return o; }));
    },
    'json-prune-fetch-response'(paths, needles, ...rest) { editFetch(requestMatcher(named(rest)), jsonEdit(pruner(paths, needles))); },
    'json-prune-xhr-response'(paths, needles, ...rest) { editXhr(requestMatcher(named(rest)), jsonEdit(pruner(paths, needles))); },
    'json-edit-fetch-response'(path = '', ...rest) { const e = jsonEditor(path); if (e) editFetch(requestMatcher(named(rest)), jsonEdit(e.apply)); },
    'json-edit-xhr-response'(path = '', ...rest) { const e = jsonEditor(path); if (e) editXhr(requestMatcher(named(rest)), jsonEdit(e.apply)); },
    /** Modifie un objet passé en argument, sans toucher à l'original que la page conserve. */
    'trusted-edit-inbound-object'(chain, pos, path = '') {
      const e = jsonEditor(path);
      const at = parseInt(pos, 10);
      const names = chain.split('.');
      const name = names.pop();
      if (!e || Number.isNaN(at)) return;
      wrap(names.reduce((o, k) => o?.[k], W), name, (target, self, args) => {
        try {
          if (e.hits(args[at])) { const copy = structuredClone(args[at]); e.apply(copy); args[at] = copy; }
        } catch { /* objet non copiable : on le laisse tel quel */ }
        return Reflect.apply(target, self, args);
      });
    },
    'trusted-replace-fetch-response'(pattern = '', to = '', props = '') {
      const re = pattern === '*' ? /^.*$/s : toRegex(pattern);
      editFetch(requestMatcher(props), (s) => s.replace(re, to));
    },
    'trusted-replace-xhr-response'(pattern = '', to = '', props = '') {
      const re = pattern === '*' ? /^.*$/s : toRegex(pattern);
      editXhr(requestMatcher(props), (s) => s.replace(re, to));
    },
    'trusted-replace-argument'(chain, pos, value, ...rest) {
      const i = parseInt(pos, 10);
      const cond = rest.indexOf('condition');
      const f = matcher(cond === -1 ? '' : rest[cond + 1]);
      const swap = value.startsWith('repl:/')
        ? (() => { const m = value.match(/^repl:\/(.+)\/(.*)\/([a-z]*)$/s); return m ? (v) => String(v).replace(new RegExp(m[1], m[3]), m[2]) : (v) => v; })()
        : () => constant(value);
      const names = chain.split('.');
      const prop = names.pop();
      const owner = names.reduce((o, k) => o?.[k], W);
      const orig = owner?.[prop];
      if (typeof orig !== 'function' || Number.isNaN(i)) return;
      const edit = (args) => {
        const at = i < 0 ? args.length + i : i;
        let text;
        try { text = typeof args[at] === 'function' ? src(args[at]) : typeof args[at] === 'object' ? JSON.stringify(args[at]) : String(args[at]); } catch { text = ''; }
        if (f(text ?? '')) args[at] = swap(args[at]);
        return args;
      };
      owner[prop] = new Proxy(orig, { apply: (t, s, a) => Reflect.apply(t, s, edit(a)), construct: (t, a, n) => Reflect.construct(t, edit(a), n) });
    },
    /** Une iframe vierge offre à la page des fonctions intactes : on lui donne celles déjà filtrées. */
    'trusted-prevent-dom-bypass'(chain, prop = '') {
      const names = chain.split('.');
      const name = names.pop();
      wrap(names.reduce((o, k) => o?.[k], W), name, (target, self, args) => {
        const nodes = args.filter((a) => a instanceof Element);
        const out = Reflect.apply(target, self, args);
        for (const n of nodes) for (const f of [n, ...n.querySelectorAll('iframe')]) {
          if (!prop || f.localName !== 'iframe') continue;
          try { if (f.contentWindow.location.href === 'about:blank') f.contentWindow[prop] = W[prop]; } catch { /* autre origine */ }
        }
        return out;
      });
    },
    'rmnt'(name, needle = '') { nodeText(name, needle, (n) => { n.textContent = ''; }); },
    'rpnt'(name, pattern, to = '', ...rest) {
      const opt = (k) => { const i = rest.indexOf(k); return i === -1 ? '' : rest[i + 1] ?? ''; };
      const re = toRegex(pattern);
      const excluded = opt('excludes') ? matcher(opt('excludes')) : () => false;
      let left = parseInt(opt('sedCount'), 10) || Infinity;
      nodeText(name, opt('condition') || pattern, (n) => {
        if (left <= 0 || excluded(n.textContent)) return;
        const s = n.textContent.replace(re, to);
        if (s === n.textContent) return;
        left--;
        const tt = W.trustedTypes;
        if (tt && n.nodeName === 'SCRIPT') {
          try { n.textContent = (tt.defaultPolicy ?? tt.createPolicy(token, { createScript: (x) => x })).createScript(s); } catch { /* politique de la page */ }
        } else n.textContent = s;
      });
    },
    'ra'(names, selector, when = '') {
      const list = names.split(/\s*\|\s*/);
      const sel = selector || list.map((a) => `[${CSS.escape(a)}]`).join(',');
      const go = () => D.querySelectorAll(sel).forEach((e) => list.forEach((a) => e.removeAttribute(a)));
      if (when.includes('stay')) onMutations(go, { attributes: true, attributeFilter: list }); else { onMutations(go); }
    },
    'rc'(names, selector) {
      const list = names.split(/\s*\|\s*/);
      const sel = selector || list.map((a) => `.${CSS.escape(a)}`).join(',');
      onMutations(() => D.querySelectorAll(sel).forEach((e) => { if (list.some((c) => e.classList.contains(c))) e.classList.remove(...list); }), { attributes: true, attributeFilter: ['class'] });
    },
    'set-attr'(selector, name, value = '') {
      onMutations(() => D.querySelectorAll(selector).forEach((e) => {
        const v = value.startsWith('[') && value.endsWith(']') ? e.getAttribute(value.slice(1, -1)) ?? '' : value;
        if (/^on|^srcdoc$/i.test(name) || /^\s*javascript:/i.test(v)) return;
        if (e.getAttribute(name) !== v) e.setAttribute(name, v);
      }));
    },
    'set-cookie'(name, value = '', ...rest) {
      if (hasCookie(name, value)) return;
      const path = rest.find((r) => r.startsWith('/') || r === 'none') ?? '/';
      const age = rest.map((r) => (r === '1year' ? 31536000 : r === '1day' ? 86400 : /^\d+$/.test(r) ? Number(r) : 0)).find(Boolean);
      setCookie(name, value, path === 'none' ? '' : path, age);
    },
    'set-local-storage-item': storage('localStorage'),
    'set-session-storage-item': storage('sessionStorage'),
    'remove-cookie'(needle = '') {
      const f = matcher(needle);
      const go = () => D.cookie.split(/;\s*/).forEach((c) => {
        const n = c.split('=')[0];
        if (!n || !f(n)) return;
        const parts = location.hostname.split('.');
        for (let i = 0; i < parts.length - 1; i++) D.cookie = `${n}=; path=/; domain=.${parts.slice(i).join('.')}; max-age=0`;
        D.cookie = `${n}=; path=/; max-age=0`;
      });
      go();
      W.addEventListener('beforeunload', go);
    },
    'trusted-click-element'(selectors, extra = '', delay = '') {
      if (/cookie:|localStorage:/i.test(extra)) {
        const neg = extra.startsWith('!');
        const name = extra.replace(/^!?\w+:/, '').split('=')[0];
        const present = /localStorage/i.test(extra) ? localStorage.getItem(name) !== null : D.cookie.includes(`${name}=`);
        if (present === neg) return;
      }
      const steps = selectors.split(/\s*,\s*(?![^([]*[)\]])/);
      const deadline = Date.now() + 10000;
      const find = (s) => s.split(/\s*>>>\s*/).reduce((root, part) => (root?.shadowRoot ?? root)?.querySelector(part) ?? null, D);
      const next = () => {
        let e = null;
        try { e = find(steps[0]); } catch { return; }
        if (e) { e.click(); steps.shift(); }
        if (steps.length && Date.now() < deadline) setTimeout(next, e ? 120 : 200);
      };
      ready(() => setTimeout(next, parseInt(delay, 10) || 1));
    },
    'noeval'() { W.eval = new Proxy(W.eval, { apply: () => undefined }); },
    'noeval-if'(needle = '') {
      const f = matcher(needle);
      wrap(W, 'eval', (t, s, a) => (f(String(a[0])) ? undefined : Reflect.apply(t, s, a)));
    },
    'nowebrtc'() {
      for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
        if (!W[k]) continue;
        const F = function () {};
        Object.assign(F.prototype, { close: noop, createDataChannel: noop, createOffer: noop, setRemoteDescription: noop, addEventListener: noop });
        W[k] = F;
      }
    },
    'refresh-defuser'() { ready(() => { if (D.querySelector('meta[http-equiv="refresh" i][content]')) W.stop(); }); },
    'disable-newtab-links'() {
      D.addEventListener('click', (e) => { const a = e.target?.closest?.('a[target="_blank"]'); if (a) e.preventDefault(); }, true);
    },
    'href-sanitizer'(selector, source = 'text') {
      onMutations(() => D.querySelectorAll(selector).forEach((a) => {
        let v = '';
        if (source === 'text') v = a.textContent.trim();
        else if (/^\[.+\]$/.test(source)) v = a.getAttribute(source.slice(1, -1)) ?? '';
        else if (source.startsWith('?')) { try { v = new URL(a.href).searchParams.get(source.slice(1)) ?? ''; } catch { v = ''; } }
        if (/^https?:\/\/\S+$/.test(v) && a.getAttribute('href') !== v) a.setAttribute('href', v);
      }));
    },
    'window-close-if'(pattern = '') { if (matcher(pattern)(location.pathname + location.search)) W.close(); },
    'nofab'() {
      const F = function () {};
      Object.assign(F.prototype, { check: noop, clearEvent: noop, emitEvent: noop, setOption: noop, options: { set: noop, get: noop }, on(yes, fn) { if (!yes && typeof fn === 'function') fn(); return this; }, onDetected() { return this; }, onNotDetected(fn) { if (typeof fn === 'function') fn(); return this; } });
      for (const k of ['FuckAdBlock', 'BlockAdBlock']) { try { Object.defineProperty(W, k, { value: F }); } catch { /* déjà défini */ } }
      for (const k of ['fuckAdBlock', 'blockAdBlock']) { try { Object.defineProperty(W, k, { value: new F() }); } catch { /* déjà défini */ } }
    },
    'popads-dummy'() {
      for (const k of ['PopAds', 'popns']) { try { Object.defineProperty(W, k, { value: {}, configurable: false }); } catch { /* déjà défini */ } }
    },
  };

  /** Applique `edit` aux nœuds `name` dont le texte correspond, dès leur insertion. */
  function nodeText(name, needle, edit) {
    const tag = name.toLowerCase();
    const f = matcher(needle);
    const visit = (n) => {
      if (n.nodeName.toLowerCase() === tag && n !== D.currentScript && n.textContent && f(n.textContent)) edit(n);
    };
    const mo = new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) {
        visit(n);
        if (n.nodeType === 1 && n.firstElementChild) n.querySelectorAll(tag.startsWith('#') ? '*' : tag).forEach(visit);
      }
    });
    mo.observe(D, { childList: true, subtree: true });
    if (D.documentElement && !tag.startsWith('#')) D.querySelectorAll(tag).forEach(visit);
    ready(() => setTimeout(() => mo.disconnect(), 5000));
  }

  for (const [name, ...args] of calls) {
    try { lib[name]?.(...args); } catch { /* un scriptlet défaillant n'empêche pas les suivants */ }
  }
}
