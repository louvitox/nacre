/** Substitut neutre de Google Publisher Tag. Les méthodes se chaînent, aucun emplacement n'est rempli. */
(() => {
  const chain = (extra = {}) => {
    const p = new Proxy({}, { get: (_, k) => (Object.hasOwn(extra, k) ? extra[k] : typeof k === 'symbol' || k === 'then' ? undefined : () => p) });
    return p;
  };
  const lists = { getSlots: () => [], getTargeting: () => [], getTargetingKeys: () => [], getAttributeKeys: () => [], getEventListeners: () => [], getSizes: () => [] };
  const slot = (path = '', id = '') => chain({ ...lists, getAdUnitPath: () => path, getSlotElementId: () => id, getResponseInformation: () => null, getAttribute: () => null });
  const pubads = chain({ ...lists, getAttribute: () => null, isInitialLoadDisabled: () => true, getVersion: () => '' });
  const old = window.googletag?.cmd ?? [];
  const cmd = [];
  cmd.push = (...fns) => { fns.forEach((f) => { try { f(); } catch { /* rappel du site */ } }); return cmd.length; };
  window.googletag = {
    ...window.googletag, cmd, apiReady: true, pubadsReady: true,
    pubads: () => pubads, companionAds: () => chain(), content: () => chain(), sizeMapping: () => chain({ build: () => [] }),
    defineSlot: (path, _, id) => slot(path, id), defineOutOfPageSlot: (path, id) => slot(path, id),
    defineUnit: () => slot(), destroySlots: () => true, enableServices: () => {}, disablePublisherConsole: () => {},
    display: () => {}, getVersion: () => '', setAdIframeTitle: () => {}, setConfig: () => {}, openConsole: () => {},
    enums: { OutOfPageFormat: {} },
  };
  old.forEach((f) => cmd.push(f));
})();
