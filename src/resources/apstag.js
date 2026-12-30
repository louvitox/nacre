/** Substitut neutre d'Amazon Publisher Services : répond « aucune enchère » pour ne pas bloquer la page. */
(() => {
  const old = window.apstag?._Q ?? [];
  const api = { init() {}, setDisplayBids() {}, targetingKeys: () => [], renderImp() {}, fetchBids(_, cb) { if (typeof cb === 'function') setTimeout(() => cb([]), 1); } };
  window.apstag = api;
  old.forEach(([m, a]) => { if (m === 'f') api.fetchBids(...a); });
})();
