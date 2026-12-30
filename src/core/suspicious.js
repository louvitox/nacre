/**
 * Détection locale d'adresses trompeuses. Elle signale, elle ne bloque pas : une heuristique peut se
 * tromper, et l'utilisateur doit garder la main.
 */
import { isIPv4, siteOf } from './hosts.js';

/** Marques souvent imitées → domaines légitimes. */
const BRANDS = {
  google: ['google.com', 'google.fr', 'withgoogle.com', 'google.dev'], paypal: ['paypal.com', 'paypal.me', 'paypalobjects.com'],
  apple: ['apple.com', 'icloud.com'], icloud: ['icloud.com'], amazon: ['amazon.com', 'amazon.fr', 'amazonaws.com', 'amazon.dev'],
  microsoft: ['microsoft.com', 'microsoftonline.com'], netflix: ['netflix.com'], facebook: ['facebook.com'], instagram: ['instagram.com'],
  whatsapp: ['whatsapp.com', 'whatsapp.net'], telegram: ['telegram.org'], steamcommunity: ['steamcommunity.com'], steampowered: ['steampowered.com'],
  binance: ['binance.com'], coinbase: ['coinbase.com'], metamask: ['metamask.io'], ameli: ['ameli.fr'], impots: ['impots.gouv.fr'],
  laposte: ['laposte.fr', 'laposte.net'], chronopost: ['chronopost.fr'], leboncoin: ['leboncoin.fr'], boursorama: ['boursorama.com'],
  creditagricole: ['credit-agricole.fr'], bnpparibas: ['bnpparibas', 'mabanque.bnpparibas', 'bnpparibas.com'], discord: ['discord.com', 'discord.gg'],
};
/** Noms trop courants pour être recherchés au milieu d'une adresse. */
const EXACT_ONLY = new Set(['apple', 'ameli', 'impots', 'discord', 'amazon', 'telegram']);
const LURES = /(login|signin|secure|verif|account|compte|support|update|wallet|bonus|gift|colis|livraison|remboursement|paiement)/;
const LOOKALIKE = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' };

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/** @returns {{reason: 'homograph'|'lookalike'|'impersonation'|'ip', brand?: string} | null} */
export function inspectHost(host) {
  if (isIPv4(host)) return /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host) ? null : { reason: 'ip' };
  const site = siteOf(host);
  const name = site.split('.')[0];
  if (Object.values(BRANDS).some((ok) => ok.includes(site))) return null;
  // Une marque présente dans plusieurs pays (google.de, amazon.co.jp) reste elle-même.
  if (Object.hasOwn(BRANDS, name)) return null;

  const plain = name.replace(/[0134578]/g, (d) => LOOKALIKE[d]).replace(/rn/g, 'm').replace(/vv/g, 'w');
  for (const brand of Object.keys(BRANDS)) {
    if (plain !== name && plain === brand) return { reason: 'lookalike', brand };
    if (brand.length >= 7 && name.length >= 7 && distance(name, brand) === 1) return { reason: 'lookalike', brand };
    const parts = host.split(/[.-]/);
    if (parts.includes(brand) && (LURES.test(host) || host.split('.').slice(0, -2).includes(brand)) && !EXACT_ONLY.has(brand)) {
      return { reason: 'impersonation', brand };
    }
    if (EXACT_ONLY.has(brand) && parts.includes(brand) && LURES.test(host)) return { reason: 'impersonation', brand };
  }
  // Un nom international n'est suspect que s'il peut se confondre avec des lettres latines.
  if (name.startsWith('xn--') && /^xn--[a-z]{3,}-[a-z0-9]{3,6}$/.test(name)) {
    const ascii = name.slice(4, name.lastIndexOf('-'));
    if (Object.keys(BRANDS).some((b) => b.length - ascii.length >= 1 && b.length - ascii.length <= 2 && subsequence(ascii, b))) return { reason: 'homograph' };
  }
  return null;
}

function subsequence(a, b) {
  let i = 0;
  for (const c of b) if (c === a[i]) i++;
  return i === a.length;
}
