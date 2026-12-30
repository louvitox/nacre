/** Noms et alias des scriptlets pris en charge par `page/scriptlets.js`. */
const NAMES = {
  'set': ['set-constant', 'trusted-set-constant', 'trusted-set'],
  'aopr': ['abort-on-property-read'],
  'aopw': ['abort-on-property-write'],
  'acs': ['acis', 'abort-current-script', 'abort-current-inline-script'],
  'aost': ['abort-on-stack-trace'],
  'aeld': ['addEventListener-defuser', 'prevent-addEventListener'],
  'nostif': ['no-setTimeout-if', 'prevent-setTimeout'],
  'nosiif': ['no-setInterval-if', 'prevent-setInterval'],
  'norafif': ['no-requestAnimationFrame-if', 'prevent-requestAnimationFrame'],
  'nano-stb': ['nano-setTimeout-booster', 'adjust-setTimeout'],
  'nano-sib': ['nano-setInterval-booster', 'adjust-setInterval'],
  'nowoif': ['no-window-open-if', 'prevent-window-open', 'window.open-defuser'],
  'no-fetch-if': ['prevent-fetch', 'trusted-prevent-fetch'],
  'no-xhr-if': ['prevent-xhr', 'trusted-prevent-xhr'],
  'json-prune': [],
  'json-prune-fetch-response': [],
  'json-prune-xhr-response': [],
  'json-edit-fetch-response': [],
  'json-edit-xhr-response': [],
  'trusted-edit-inbound-object': [],
  'rmnt': ['remove-node-text'],
  'rpnt': ['replace-node-text', 'trusted-rpnt', 'trusted-replace-node-text'],
  'ra': ['remove-attr'],
  'rc': ['remove-class'],
  'set-attr': ['trusted-set-attr'],
  'set-cookie': ['set-cookie-reload', 'trusted-set-cookie', 'trusted-set-cookie-reload'],
  'set-local-storage-item': ['trusted-set-local-storage-item'],
  'set-session-storage-item': ['trusted-set-session-storage-item'],
  'remove-cookie': ['cookie-remover'],
  'trusted-click-element': [],
  'noeval': ['silent-noeval'],
  'noeval-if': ['prevent-eval-if'],
  'nowebrtc': [],
  'refresh-defuser': ['prevent-refresh'],
  'disable-newtab-links': [],
  'href-sanitizer': [],
  'trusted-replace-argument': [],
  'trusted-replace-fetch-response': ['trusted-rpfr'],
  'trusted-replace-xhr-response': [],
  'trusted-prevent-dom-bypass': [],
  'window-close-if': ['close-window'],
  'popads-dummy': ['popads.net'],
  'nofab': ['fuckadblock.js-3.2.0', 'nobab'],
};

const canon = new Map(Object.entries(NAMES).flatMap(([k, a]) => [k, ...a].map((n) => [n, k])));

export const canonicalName = (name) => canon.get(String(name).trim().replace(/\.js$/, ''));
export const isTrusted = (name) => String(name).startsWith('trusted-');
/** Modifient le texte de scripts en ligne : acceptés dans le paquet relu, jamais depuis une mise à jour. */
export const PACKAGED_ONLY = new Set(['rpnt', 'trusted-replace-argument', 'trusted-edit-inbound-object']);
