/**
 * Niveau strict : refuse les fenêtres qu'une page ouvre en détournant un clic.
 * Un clic sur un lien, un bouton ou un champ exprime une intention ; un clic sur le fond de la page ou
 * sur un calque invisible, non.
 */
(() => {
  const INTENT = 'a[href],button,input,select,textarea,label,summary,video,[role="button"],[role="link"],[role="menuitem"],[onclick]';
  let last = { at: 0, intent: false };
  addEventListener('pointerdown', (e) => {
    const el = e.composedPath()[0];
    const hit = el instanceof Element ? el.closest(INTENT) : null;
    // Un « bouton » qui couvre l'essentiel de l'écran est un piège, pas une commande.
    const r = hit?.getBoundingClientRect();
    const huge = r && hit.localName !== 'video' && r.width * r.height > innerWidth * innerHeight * 0.6;
    last = { at: performance.now(), intent: Boolean(hit) && !huge };
  }, true);

  const site = (h) => h.split('.').slice(-2).join('.');
  const orig = window.open;
  window.open = new Proxy(orig, {
    apply(target, self, args) {
      let url = null;
      try { url = new URL(String(args[0] ?? ''), location.href); } catch { /* adresse invalide */ }
      const foreign = url && /^https?:$/.test(url.protocol) && site(url.hostname) !== site(location.hostname);
      const hijacked = performance.now() - last.at < 1500 && !last.intent;
      if (foreign && hijacked) {
        document.dispatchEvent(new CustomEvent('nacre-popup', { detail: url.href }));
        return null;
      }
      return Reflect.apply(target, self, args);
    },
  });
})();
