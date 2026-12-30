/**
 * « Masquer un élément » : l'utilisateur désigne un élément, l'élargit ou le resserre, puis valide.
 * L'interface vit dans une racine fantôme fermée pour ne pas être affectée par la page.
 */
(() => {
  if (globalThis.__nacrePicker) return globalThis.__nacrePicker();
  /** Textes déposés par le service worker, dans la langue choisie. */
  const t = (k, n = '') => (globalThis.__nacreText?.[k] ?? k).replace('$1', n);
  const host = document.createElement('nacre-picker');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    *{box-sizing:border-box;font:500 13px/1.35 -apple-system,"SF Pro Text","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
    .frame{position:fixed;border-radius:8px;box-shadow:0 0 0 2px #0f7f7a,0 0 0 9999px rgba(0,0,0,.32);transition:all .14s cubic-bezier(.2,.8,.2,1)}
    .bar{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:8px;border-radius:20px;pointer-events:auto;
      color:#f5f5f7;background:rgba(28,28,30,.86);backdrop-filter:blur(28px) saturate(1.6);box-shadow:inset 0 .5px 0 rgba(255,255,255,.22),0 16px 44px rgba(0,0,0,.4)}
    .hint{padding:0 10px;white-space:nowrap}
    button{border:0;border-radius:13px;height:34px;padding:0 14px;color:inherit;background:rgba(255,255,255,.12);cursor:pointer}
    button:hover{background:rgba(255,255,255,.2)} button:disabled{opacity:.35;cursor:default}
    button:focus-visible{outline:2px solid #5ad1c8;outline-offset:2px}
    .go{background:#f5f5f7;color:#1c1c1e}.go:hover{background:#fff}
  </style><div class="frame" hidden></div><div class="bar" role="dialog"><span class="hint" aria-live="polite"></span>
  <button class="up"></button><button class="down"></button><button class="go"></button><button class="no"></button></div>`;
  const $ = (s) => root.querySelector(s);
  const labels = () => { for (const [cls, key] of [['up', 'pickWider'], ['down', 'pickNarrower'], ['go', 'pickHide'], ['no', 'cancel']]) $(`.${cls}`).textContent = t(key); };

  let target = null;
  let locked = false;
  let trail = [];

  const draw = () => {
    const f = $('.frame');
    f.hidden = !target;
    if (target) {
      const r = target.getBoundingClientRect();
      Object.assign(f.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    }
    const n = locked ? document.querySelectorAll(selectorOf(target)).length : 0;
    $('.hint').textContent = !locked ? t('pickHint') : n > 1 ? t('pickMany', n) : t('pickOne');
    $('.up').disabled = !locked || !widen(target);
    $('.down').disabled = !trail.length;
    $('.go').disabled = !locked;
  };
  const widen = (el) => (el?.parentElement && ![document.body, document.documentElement].includes(el.parentElement) ? el.parentElement : null);

  /** Sélecteur stable : identifiant ou classes lisibles, sinon position dans le parent. */
  function selectorOf(el) {
    const good = (s) => s && s.length < 40 && !/\d{4,}|^[a-z0-9]{8,}$|[A-Z].*\d.*[A-Z]|active|hover|open/.test(s);
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 5; e = e.parentElement) {
      if (good(e.id)) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
      const classes = [...e.classList].filter(good).slice(0, 3);
      let s = e.localName + classes.map((c) => `.${CSS.escape(c)}`).join('');
      if (!classes.length && e.parentElement) s += `:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`;
      parts.unshift(s);
      if (classes.length && document.querySelectorAll(parts.join(' > ')).length <= 3) break;
    }
    return parts.join(' > ');
  }

  const over = (e) => { if (!locked && e.target !== host) { target = e.target; draw(); } };
  const click = (e) => {
    if (e.target === host) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    target = e.target;
    trail = [];
    locked = true;
    draw();
  };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  const swallow = (e) => { if (e.target !== host) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const events = [['mousemove', over], ['click', click], ['keydown', key], ['mousedown', swallow], ['mouseup', swallow], ['pointerdown', swallow]];

  function close() {
    events.forEach(([n, f]) => window.removeEventListener(n, f, true));
    window.removeEventListener('scroll', draw, true);
    host.remove();
  }
  function open() {
    labels();
    target = null;
    locked = false;
    trail = [];
    events.forEach(([n, f]) => window.addEventListener(n, f, true));
    window.addEventListener('scroll', draw, true);
    document.documentElement.append(host);
    draw();
  }

  $('.up').onclick = () => { const p = widen(target); if (p) { trail.push(target); target = p; draw(); } };
  $('.down').onclick = () => { target = trail.pop() ?? target; draw(); };
  $('.no').onclick = close;
  $('.go').onclick = async () => {
    const selector = selectorOf(target);
    const els = [...document.querySelectorAll(selector)];
    const before = els.map((el) => el.style.cssText);
    await chrome.runtime.sendMessage({ t: 'pick', selector });
    els.forEach((el) => { el.style.cssText += ';display:none!important'; });
    locked = false;
    target = null;
    $('.frame').hidden = true;
    $('.hint').textContent = t('pickDone');
    $('.up').hidden = $('.down').hidden = true;
    $('.go').textContent = t('undo');
    $('.go').disabled = false;
    const oldGo = $('.go').onclick;
    events.forEach(([n, f]) => window.removeEventListener(n, f, true));
    const reset = () => { close(); $('.up').hidden = $('.down').hidden = false; $('.go').textContent = t('pickHide'); $('.go').onclick = oldGo; $('.no').textContent = t('cancel'); $('.no').onclick = close; };
    $('.no').textContent = t('close');
    const auto = setTimeout(reset, 6000);
    $('.no').onclick = () => { clearTimeout(auto); reset(); };
    $('.go').onclick = async () => {
      clearTimeout(auto);
      await chrome.runtime.sendMessage({ t: 'unpick', selector });
      els.forEach((el, i) => { el.style.cssText = before[i]; });
      reset();
    };
  };

  globalThis.__nacrePicker = open;
  return open();
})();
