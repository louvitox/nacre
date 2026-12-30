/** Manifeste Chromium (MV3). Une cible Firefox n'aurait qu'à surcharger `background` et ajouter `browser_specific_settings`. */
import { LISTS } from './core/catalog.js';

const icons = (set) => Object.fromEntries([16, 32, 48, 128].map((n) => [n, `icons/${set}-${n}.png`]));

export const manifest = (version) => ({
  manifest_version: 3,
  name: '__MSG_appName__',
  short_name: 'Nacre',
  description: '__MSG_appDesc__',
  version,
  default_locale: 'en',
  minimum_chrome_version: '128',
  icons: icons('on'),
  action: { default_popup: 'ui/popup.html', default_icon: icons('on'), default_title: 'Nacre' },
  options_ui: { page: 'ui/options.html', open_in_tab: true },
  background: { service_worker: 'background/main.js', type: 'module' },
  permissions: [
    'declarativeNetRequest', // bloquer
    'webRequest', // observer les requêtes refusées, pour des compteurs réels (lecture seule en MV3)
    'webNavigation', // anti-popup et suivi de la page courante
    'scripting', // masquer les éléments
    'storage',
    'alarms', // mises à jour et fins de pause
  ],
  optional_permissions: ['notifications', 'privacy'],
  host_permissions: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'],
  declarative_net_request: {
    rule_resources: [
      { id: 'probe', enabled: true, path: 'rules/probe.json' },
      { id: 'vital', enabled: true, path: 'rules/vital.json' },
      { id: 'stealth', enabled: false, path: 'rules/stealth.json' },
      ...LISTS.map((l) => ({ id: l.id, enabled: l.enabled, path: `rules/${l.id}.json` })),
    ],
  },
  web_accessible_resources: [
    // Adresse changeante : un site ne peut pas repérer Nacre en demandant ces fichiers.
    { resources: ['resources/*'], matches: ['http://*/*', 'https://*/*'], use_dynamic_url: true },
    // Chrome refuse d'y diriger une page dangereuse avec une adresse changeante : elle reste fixe.
    { resources: ['ui/blocked.html'], matches: ['http://*/*', 'https://*/*'] },
  ],
  content_security_policy: {
    extension_pages: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'none'",
  },
  commands: {
    _execute_action: { suggested_key: { default: 'Alt+Shift+N' } },
  },
});
