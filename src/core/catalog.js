/**
 * Catalogue des listes de filtres et des modules.
 *
 * - `module`  : module auquel la liste est rattachée. Module coupé = liste coupée.
 * - `enabled` : état par défaut.
 * - `lang`    : activée automatiquement à l'installation si le navigateur utilise cette langue.
 * - `trusted` : autorise les scriptlets « trusted-* » (listes uBlock Origin uniquement).
 * - `floor`   : nombre minimal de filtres attendu. En dessous, une mise à jour est refusée.
 *
 * - `extra`   : filtres maison ajoutés à la liste, soumis aux mêmes exceptions.
 *
 * Les URL doivent appartenir à ALLOWED_HOSTS : le gestionnaire de mises à jour refuse tout autre hôte.
 */

export const ALLOWED_HOSTS = [
  'ublockorigin.github.io',
  'easylist.to',
  'easylist-downloads.adblockplus.org',
  'raw.githubusercontent.com',
  'malware-filter.gitlab.io',
  'pgl.yoyo.org',
];

const UBO = 'https://ublockorigin.github.io/uAssets/';

export const LISTS = [
  { id: 'easylist', module: 'ads', name: 'EasyList', url: UBO + 'thirdparties/easylist.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: true, floor: 40000 },
  { id: 'ubo-ads', module: 'ads', name: 'uBlock filters – Ads', url: UBO + 'filters/filters.min.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 8000 },
  { id: 'ubo-quick', module: 'ads', name: 'uBlock filters – Quick fixes', url: UBO + 'filters/quick-fixes.min.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 20 },
  { id: 'ubo-unbreak', module: 'ads', name: 'uBlock filters – Unbreak', url: UBO + 'filters/unbreak.min.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 800 },
  { id: 'peter-lowe', module: 'ads', name: 'Peter Lowe’s list', url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=1&mimetype=plaintext', home: 'https://pgl.yoyo.org/adservers/', license: 'McRae GPL', enabled: false, floor: 1500 },
  { id: 'liste-fr', module: 'ads', name: 'Liste FR', lang: 'fr', url: 'https://raw.githubusercontent.com/easylist/listefr/master/liste_fr.txt', home: 'https://github.com/easylist/listefr', license: 'CC BY-SA 3.0', enabled: false, floor: 5000 },
  { id: 'easylist-de', module: 'ads', name: 'EasyList Germany', lang: 'de', url: 'https://easylist.to/easylistgermany/easylistgermany.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: false, floor: 2000 },
  { id: 'easylist-es', module: 'ads', name: 'EasyList Spanish', lang: 'es', url: 'https://easylist-downloads.adblockplus.org/easylistspanish.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: false, floor: 800 },
  { id: 'easylist-it', module: 'ads', name: 'EasyList Italy', lang: 'it', url: 'https://easylist-downloads.adblockplus.org/easylistitaly.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: false, floor: 1200 },

  { id: 'easyprivacy', module: 'trackers', name: 'EasyPrivacy', url: UBO + 'thirdparties/easyprivacy.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: true, floor: 25000 },
  { id: 'ubo-privacy', module: 'trackers', name: 'uBlock filters – Privacy', url: UBO + 'filters/privacy.min.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 500 },

  { id: 'url-params', module: 'privacy', name: 'AdGuard URL Tracking', url: 'https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/17.txt', home: 'https://github.com/AdguardTeam/AdGuardFilters', license: 'GPL-3.0', enabled: true, floor: 800, extra: '$removeparam=/^utm_/' },

  { id: 'ubo-badware', module: 'threats', name: 'uBlock filters – Badware risks', url: UBO + 'filters/badware.min.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 1500 },
  { id: 'urlhaus', module: 'threats', name: 'Online Malicious URL (URLhaus)', url: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-agh-online.txt', home: 'https://gitlab.com/malware-filter/urlhaus-filter', license: 'MIT / CC0', enabled: true, floor: 200 },
  { id: 'phishing', module: 'threats', name: 'Phishing URL Blocklist', url: 'https://malware-filter.gitlab.io/malware-filter/phishing-filter.txt', home: 'https://gitlab.com/malware-filter/phishing-filter', license: 'MIT / CC0', enabled: true, floor: 3000 },

  { id: 'cookies', module: 'cookies', name: 'EasyList Cookie', url: UBO + 'thirdparties/easylist-cookies.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: true, trusted: true, floor: 10000 },
  { id: 'ubo-cookies', module: 'cookies', name: 'uBlock filters – Cookie notices', url: UBO + 'filters/annoyances-cookies.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 500 },

  { id: 'newsletters', module: 'annoyances', name: 'EasyList – Newsletters', url: UBO + 'thirdparties/easylist-newsletters.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: true, floor: 1500 },
  { id: 'web-push', module: 'annoyances', name: 'EasyList – Notifications', url: UBO + 'thirdparties/easylist-notifications.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: true, floor: 500 },
  { id: 'annoyances', module: 'annoyances', name: 'EasyList – Other annoyances', url: UBO + 'thirdparties/easylist-annoyances.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: true, floor: 1200 },
  { id: 'ubo-annoyances', module: 'annoyances', name: 'uBlock filters – Annoyances', url: UBO + 'filters/annoyances-others.txt', home: 'https://github.com/uBlockOrigin/uAssets', license: 'GPL-3.0', enabled: true, trusted: true, floor: 1000 },
  { id: 'social', module: 'annoyances', name: 'EasyList – Social widgets', url: UBO + 'thirdparties/easylist-social.txt', home: 'https://easylist.to', license: 'GPL-3.0 / CC BY-SA 3.0', enabled: false, floor: 4000 },
];

export const listById = (id) => LISTS.find((l) => l.id === id);

export const MODULES = ['ads', 'trackers', 'privacy', 'popups', 'threats', 'cookies', 'annoyances'];

/**
 * Priorités declarativeNetRequest. Une règle « allow » de priorité P neutralise tout blocage de
 * priorité ≤ P : l'ordre des bandes décide donc de ce qu'une exception de site peut lever.
 */
export const PRIORITY = {
  header: 40, // en-têtes de confidentialité
  params: 50, // nettoyage d'URL
  ads: 100, // publicités, cookies, nuisances
  stealth: 120, // mode invisible : remplacements neutres à la place d'un refus
  siteAllowsAds: 150, // « autoriser les pubs » : les traqueurs restent bloqués
  trackers: 200,
  listAllow: 300, // exceptions @@ des listes
  important: 400,
  vital: 450, // requêtes indispensables au fonctionnement d'un site (core/compat.js)
  sitePaused: 500, // site en liste blanche : les menaces restent bloquées
  threats: 600,
  threatAllow: 700,
  userBlock: 800,
  userAllow: 830,
  bypass: 900, // « continuer quand même » sur la page d'avertissement
};

export const bandOf = (module) =>
  module === 'trackers' ? PRIORITY.trackers : module === 'threats' ? PRIORITY.threats : PRIORITY.ads;
