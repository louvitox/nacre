/** Substitut neutre de Google Analytics : exécute les rappels attendus par les sites, n'envoie rien. */
(() => {
  const noop = () => {};
  const tracker = new Proxy({}, { get: (_, k) => (k === 'get' ? () => '' : noop) });
  const name = window.GoogleAnalyticsObject || 'ga';
  const queue = window[name]?.q;
  const ga = (...args) => {
    const last = args[args.length - 1];
    const cb = typeof last === 'function' ? last : last?.hitCallback;
    if (typeof cb === 'function') setTimeout(() => { try { cb(tracker); } catch { /* rappel du site */ } }, 1);
  };
  Object.assign(ga, { create: () => tracker, getByName: () => tracker, getAll: () => [tracker], remove: noop, loaded: true, answer: 42 });
  window[name] = ga;
  if (Array.isArray(queue)) queue.forEach((a) => ga(...a));
  window._gaq = { push: (...items) => { items.forEach((i) => { if (typeof i === 'function') i(); }); return 0; } };
  window._gat = { _getTracker: () => tracker, _createTracker: () => tracker, _getTrackerByName: () => tracker, _anonymizeIp: noop };
})();
