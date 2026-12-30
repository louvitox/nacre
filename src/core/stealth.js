/**
 * Règles réseau du mode invisible (jeu de règles `stealth`, actif seulement avec ce mode).
 *
 * Priorité juste au-dessus des publicités : les exceptions des listes, les réglages par site, les traqueurs
 * et les sites dangereux gardent le dernier mot.
 */
import { YOUTUBE } from './compat.js';
import { PRIORITY } from './catalog.js';

const priority = PRIORITY.stealth;
/** Régie remplacée par un script neutre : ses variables existent, aucune publicité ne se charge. */
const neutral = (urlFilter, file) => ({
  priority,
  action: { type: 'redirect', redirect: { extensionPath: `/resources/${file}` } },
  condition: { urlFilter, resourceTypes: ['script', 'xmlhttprequest'], excludedInitiatorDomains: YOUTUBE },
});

/** Noms d'appâts, en plusieurs règles : Chrome ignore sans prévenir une expression trop lourde. */
const BAIT_FILES = [
  'ads?|adv|adverts?|advertis(ement|ing)s?',
  '(google[_-]?)?adsense|adsbygoogle|dfp|wp-banners|ads-?prebid|prebid-ads',
  'ad[_-]?(banner|block|frame|min)s?|show_?ads?|banner_?ads?',
];
const local = (names) => ({
  priority,
  action: { type: 'allow' },
  condition: {
    domainType: 'firstParty',
    regexFilter: `/(${names})\\.(js|gif|png|jpg)(\\?|$)`,
    resourceTypes: ['script', 'image', 'xmlhttprequest'],
    excludedInitiatorDomains: YOUTUBE,
  },
});

export const STEALTH = [
  neutral('||pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'adsbygoogle.js'),
  neutral('||securepubads.g.doubleclick.net/tag/js/gpt.js', 'gpt.js'),
  neutral('||googletagservices.com/tag/js/gpt.js', 'gpt.js'),
  neutral('||amazon-adsystem.com/aax2/apstag.js', 'apstag.js'),
  // Appât hébergé par le site lui-même : le script pose souvent une variable que la page vérifie ensuite.
  ...BAIT_FILES.map(local),
  // Service de détection vendu aux sites. Son appât n'affiche rien, mais la page vérifie qu'il s'est exécuté.
  { priority, action: { type: 'allow' }, condition: { requestDomains: ['adblockanalytics.com'], resourceTypes: ['script', 'image'] } },
];
