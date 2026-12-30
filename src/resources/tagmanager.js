/** Substitut neutre de Google Tag Manager : honore `eventCallback`, dont dépendent certains boutons. */
(() => {
  const dl = (window.dataLayer = window.dataLayer || []);
  const run = (item) => {
    const cb = item?.eventCallback ?? item?.[2]?.event_callback;
    if (typeof cb === 'function') setTimeout(() => { try { cb(); } catch { /* rappel du site */ } }, 1);
  };
  dl.forEach(run);
  const push = Array.prototype.push;
  dl.push = (...items) => { items.forEach(run); return push.apply(dl, items); };
  window.ga ??= () => {};
  // Le mode anti-scintillement masque la page jusqu'à l'arrivée du conteneur.
  dl.hide?.end?.();
})();
