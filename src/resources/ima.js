/**
 * Substitut neutre de Google IMA (publicités vidéo).
 * Il annonce une erreur « aucune publicité », cas que les lecteurs gèrent en lançant directement la vidéo.
 */
(() => {
  const noop = () => {};
  class Bus {
    constructor() { this.handlers = new Map(); }
    addEventListener(types, fn, _, scope) {
      for (const t of [types].flat()) this.handlers.set(t, [...(this.handlers.get(t) ?? []), fn.bind?.(scope ?? this) ?? fn]);
    }
    removeEventListener(types) { for (const t of [types].flat()) this.handlers.delete(t); }
    emit(type, event) { for (const fn of this.handlers.get(type) ?? []) { try { fn(event); } catch { /* lecteur du site */ } } }
  }
  const constants = (names) => Object.fromEntries(names.map((n) => [n, n.toLowerCase()]));
  class AdError { getErrorCode() { return 1009; } getVastErrorCode() { return 303; } getMessage() { return 'No ads'; } getType() { return 'adLoadError'; } getInnerError() { return null; } toString() { return 'No ads'; } }
  class AdErrorEvent { constructor(ctx) { this.ctx = ctx; this.type = 'adError'; } getError() { return new AdError(); } getUserRequestContext() { return this.ctx ?? {}; } }
  AdErrorEvent.Type = { AD_ERROR: 'adError' };
  class AdDisplayContainer { initialize() {} destroy() {} }
  class AdsLoader extends Bus {
    constructor() { super(); this.settings = new ImaSdkSettings(); }
    getSettings() { return this.settings; }
    requestAds(_, ctx) { setTimeout(() => this.emit(AdErrorEvent.Type.AD_ERROR, new AdErrorEvent(ctx)), 1); }
    contentComplete() {}
    destroy() {}
  }
  class ImaSdkSettings { constructor() { return new Proxy(this, { get: (t, k) => t[k] ?? (/^get/.test(String(k)) ? () => '' : noop), set: () => true }); } }
  ImaSdkSettings.VpaidMode = { DISABLED: 0, ENABLED: 1, INSECURE: 2 };
  class AdsManagerLoadedEvent {}
  AdsManagerLoadedEvent.Type = { ADS_MANAGER_LOADED: 'adsManagerLoaded' };
  class AdEvent {}
  AdEvent.Type = constants(['AD_BREAK_READY', 'AD_BUFFERING', 'AD_CAN_PLAY', 'AD_METADATA', 'AD_PROGRESS', 'ALL_ADS_COMPLETED', 'CLICK', 'COMPLETE', 'CONTENT_PAUSE_REQUESTED', 'CONTENT_RESUME_REQUESTED', 'DURATION_CHANGE', 'FIRST_QUARTILE', 'IMPRESSION', 'INTERACTION', 'LINEAR_CHANGED', 'LOADED', 'LOG', 'MIDPOINT', 'PAUSED', 'RESUMED', 'SKIPPABLE_STATE_CHANGED', 'SKIPPED', 'STARTED', 'THIRD_QUARTILE', 'USER_CLOSE', 'VIDEO_CLICKED', 'VIDEO_ICON_CLICKED', 'VOLUME_CHANGED', 'VOLUME_MUTED']);
  window.google = window.google ?? {};
  window.google.ima = {
    AdDisplayContainer, AdError, AdErrorEvent, AdEvent, AdsLoader, AdsManagerLoadedEvent, ImaSdkSettings, VERSION: '3.0.0',
    AdsRequest: class { setAdWillAutoPlay() {} setAdWillPlayMuted() {} setContinuousPlayback() {} },
    AdsRenderingSettings: class {}, UiElements: { AD_ATTRIBUTION: 'adAttribution', COUNTDOWN: 'countdown' },
    ViewMode: { FULLSCREEN: 'fullscreen', NORMAL: 'normal' }, settings: new ImaSdkSettings(),
    OmidAccessMode: { DOMAIN: 'domain', FULL: 'full', LIMITED: 'limited' },
  };
})();
