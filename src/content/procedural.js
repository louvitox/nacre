/**
 * Filtres procéduraux : ce que CSS ne sait pas exprimer (texte, remontée, XPath…).
 * Injecté uniquement dans les documents concernés par au moins une règle.
 */
globalThis.__nacreProcedural ??= (rules) => {
  const matcher = (text) => {
    const m = text.match(/^\/(.+)\/([a-z]*)$/s);
    if (m) { try { const re = new RegExp(m[1], m[2]); return (s) => re.test(s); } catch { return () => false; } }
    const plain = text.replace(/^(["'])(.*)\1$/s, '$2');
    return (s) => s.includes(plain);
  };
  const cssProp = (arg, pseudo) => {
    const i = arg.indexOf(':');
    const name = arg.slice(0, i).trim();
    const raw = arg.slice(i + 1).trim();
    const f = /^\/.+\/[a-z]*$/.test(raw) ? matcher(raw) : (v) => v === raw;
    return (el) => f(getComputedStyle(el, pseudo).getPropertyValue(name));
  };
  const attr = (arg) => {
    const [, name = '', , value] = arg.match(/^"?([^"=]+)"?(=(.*))?$/s) ?? [];
    const n = matcher(name.trim());
    const v = value === undefined ? () => true : matcher(value.trim().replace(/^"|"$/g, ''));
    const exact = !name.startsWith('/');
    return (el) => [...el.attributes].some((a) => (exact ? a.name === name.trim() : n(a.name)) && v(a.value));
  };

  /** Compile `[[op, arg], …]` en fonction (nœuds) → nœuds. */
  const compile = (ops) => ops.map(([op, arg], i) => {
    const keep = (test) => (els) => els.filter(test);
    switch (op) {
      case 'css': {
        // En tête : recherche dans le document. Ensuite : suite du sélecteur, relative à chaque nœud.
        if (i === 0) return () => [...document.querySelectorAll(arg)];
        if (/^[\s>+~]/.test(arg)) return (els) => els.flatMap((el) => [...el.querySelectorAll(`:scope${/^\s*[>+~]/.test(arg) ? arg : ` ${arg}`}`)]);
        return keep((el) => el.matches(arg.startsWith('*') ? arg : `*${arg}`));
      }
      case 'has-text': case 'contains': { const f = matcher(arg); return keep((el) => f(el.textContent)); }
      case 'upward': {
        const n = Number(arg);
        return (els) => els.map((el) => {
          if (!Number.isInteger(n)) return el.parentElement?.closest(arg);
          let e = el;
          for (let k = 0; k < n && e; k++) e = e.parentElement;
          return e;
        }).filter((e) => e && e !== document.documentElement && e !== document.body);
      }
      case 'xpath': return (els) => (i === 0 ? [document] : els).flatMap((el) => {
        const r = document.evaluate(arg, el, null, XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE, null);
        return Array.from({ length: r.snapshotLength }, (_, k) => r.snapshotItem(k)).filter((n) => n.nodeType === 1);
      });
      case 'matches-css': return keep(cssProp(arg, null));
      case 'matches-css-before': return keep(cssProp(arg, '::before'));
      case 'matches-css-after': return keep(cssProp(arg, '::after'));
      case 'matches-attr': return keep(attr(arg));
      case 'min-text-length': return keep((el) => el.textContent.length >= Number(arg));
      case 'matches-path': { const neg = arg.startsWith('!'); const f = matcher(neg ? arg.slice(1) : arg); return (els) => (f(location.pathname + location.search) !== neg ? (i === 0 ? [document.documentElement] : els) : []); }
      case 'matches-media': return (els) => (matchMedia(arg).matches ? els : []);
      case 'others': return (els) => {
        const near = new Set(els.flatMap((el) => { const up = []; for (let e = el; e; e = e.parentElement) up.push(e); return up; }));
        const inside = (n) => els.some((el) => el.contains(n));
        return els.length ? [...document.body.querySelectorAll('*')].filter((n) => !near.has(n) && !inside(n) && near.has(n.parentElement)) : [];
      };
      case 'has': case 'not': {
        const inner = arg[0]?.[0] === 'css' ? arg : [['css', '*'], ...arg];
        const [first, ...rest] = compile(inner);
        const test = (el) => {
          let els = op === 'has' ? first().filter((n) => n !== el && el.contains(n)) : first().filter((n) => n === el);
          for (const f of rest) els = f(els);
          return op === 'has' ? els.length > 0 : els.includes(el);
        };
        return keep((el) => test(el) === (op === 'has'));
      }
      default: throw new Error(op);
    }
  });

  const act = (el, action) => {
    const [name, arg] = action ?? ['hide'];
    if (name === 'remove') el.remove();
    else if (name === 'remove-attr') { const f = matcher(arg); [...el.attributes].filter((a) => (arg.startsWith('/') ? f(a.name) : a.name === arg.replace(/"/g, ''))).forEach((a) => el.removeAttribute(a.name)); }
    else if (name === 'remove-class') { const f = matcher(arg); [...el.classList].filter((c) => (arg.startsWith('/') ? f(c) : c === arg)).forEach((c) => el.classList.remove(c)); }
    else {
      const css = name === 'style' ? arg : 'display:none!important';
      if (!el.style.cssText.includes(css)) el.style.cssText += `;${css}`;
    }
  };

  const compiled = [];
  for (const r of rules) { try { compiled.push({ steps: compile(r.ops), action: r.action, cost: 0 }); } catch { /* règle invalide */ } }

  const run = () => {
    for (const r of compiled) {
      if (r.dead) continue;
      const t0 = performance.now();
      try {
        let els = [];
        for (const f of r.steps) { els = f(els); if (!els.length) break; }
        for (const el of new Set(els)) act(el, r.action);
      } catch { r.dead = true; }
      // Une règle trop coûteuse sur cette page est abandonnée plutôt que de la ralentir.
      r.cost += performance.now() - t0;
      if (r.cost > 400) r.dead = true;
    }
  };
  let timer = 0;
  const later = () => { timer ||= setTimeout(() => { timer = 0; run(); }, 80); };
  run();
  new MutationObserver(later).observe(document, { childList: true, subtree: true });
};
