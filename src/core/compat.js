/**
 * Compatibilité : ce que les listes n'ont pas le droit de casser.
 *
 * Deux protections, valables pour le paquet comme pour les mises à jour :
 * - `SKIP`  : scriptlets écartés sur un site, parce qu'ils le cassent ou contredisent une promesse de Nacre ;
 * - `VITAL` : requêtes sans lesquelles un site ne fonctionne plus. Elles priment sur toutes les listes,
 *   mais pas sur les filtres personnels ni sur le blocage des sites dangereux.
 */
import { PRIORITY } from './catalog.js';
import { matchesDomain } from './hosts.js';

export const YOUTUBE = ['youtube.com', 'youtube-nocookie.com', 'youtubekids.com'];

const SKIP = [
  {
    hosts: YOUTUBE,
    names: new Set([
      // Attention : `rpnt`, `rmnt`, `nano-stb` et `trusted-edit-inbound-object` forment un tout. Sans eux,
      // YouTube impose 5 à 14 s d'attente par vidéo ; une partie seulement laisse le lecteur sur un écran noir.
      // Certaines de ces règles cliquent « tout accepter ». Le refus est fait par content/consent.js.
      'trusted-click-element',
    ]),
  },
];

export const skipsScriptlet = (host, name) => SKIP.some((s) => s.names.has(name) && s.hosts.some((d) => matchesDomain(host, d)));

const allow = (condition) => ({ priority: PRIORITY.vital, action: { type: 'allow' }, condition });

export const VITAL = [
  // Flux vidéo. Une liste filtrait leur date d'expiration : à partir du 15 janvier 2027, tout aurait été bloqué.
  allow({ requestDomains: ['googlevideo.com'], initiatorDomains: YOUTUBE, urlFilter: '/videoplayback', resourceTypes: ['xmlhttprequest', 'media', 'other'] }),
  // Interface de programmation du site. `player/ad_break` et `log_event` restent soumis aux listes.
  allow({
    requestDomains: YOUTUBE,
    regexFilter: '/youtubei/v1/(player\\?|next|browse|search|guide|get_watch|reel|att/|like|comment|share|subscription|playlist|notification|account|live_chat|get_transcript|updated_metadata|feedback|flag)',
    resourceTypes: ['xmlhttprequest', 'other'],
  }),
  // Lecteur, interface et contrôle de connexion.
  allow({ requestDomains: YOUTUBE, regexFilter: '^https://[^/]+/(s/|generate_204)', resourceTypes: ['script', 'stylesheet', 'font', 'image', 'xmlhttprequest'] }),
  // Attestation du lecteur, vignettes, avatars, renouvellement de session.
  allow({
    requestDomains: ['jnn-pa.googleapis.com', 'ytimg.com', 'ggpht.com', 'accounts.google.com', 'accounts.youtube.com'],
    initiatorDomains: YOUTUBE,
    resourceTypes: ['script', 'stylesheet', 'font', 'image', 'xmlhttprequest', 'sub_frame'],
  }),
];
