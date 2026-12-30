/**
 * Outils sur les noms d'hôtes, partagés par le compilateur, le service worker et l'interface.
 * Aucune dépendance au navigateur : ce fichier s'exécute aussi dans Node.
 */

/** Empreinte 53 bits (cyrb53). Assez large pour éviter les collisions entre ~100 000 domaines. */
export function hash53(str) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

/** Ensemble d'hôtes compact : empreintes triées, recherche dichotomique, 8 octets par hôte. */
export class HostSet {
  /** @param {Float64Array} sorted */
  constructor(sorted) {
    this.data = sorted;
  }

  static from(hosts) {
    return new HostSet(Float64Array.from(new Set([...hosts].map(hash53))).sort());
  }

  hasExact(host) {
    const x = hash53(host);
    let lo = 0;
    let hi = this.data.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const v = this.data[mid];
      if (v === x) return true;
      if (v < x) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }

  /** Vrai si l'hôte ou l'un de ses domaines parents est présent. */
  has(host) {
    return suffixes(host).some((h) => this.hasExact(h));
  }
}

export const isIPv4 = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h);

/** `a.b.example.com` → [`a.b.example.com`, `b.example.com`, `example.com`]. */
export function suffixes(host) {
  if (isIPv4(host) || host.startsWith('[')) return [host];
  const out = [];
  let h = host;
  while (h.includes('.')) {
    out.push(h);
    h = h.slice(h.indexOf('.') + 1);
  }
  return out.length ? out : [host];
}

/** Clés sous lesquelles un filtre peut cibler cet hôte, entités `exemple.*` comprises. */
export function hostKeys(host) {
  const keys = [];
  for (const s of suffixes(host)) {
    keys.push(s);
    const labels = s.split('.');
    if (labels.length > 1) keys.push(labels.slice(0, -1).join('.') + '.*');
    if (labels.length > 2) keys.push(labels.slice(0, -2).join('.') + '.*');
  }
  return [...new Set(keys)];
}

export const matchesDomain = (host, domain) => host === domain || host.endsWith('.' + domain);

const SECOND_LEVEL = /^(co|com|org|net|gov|edu|ac|or|ne|go|gouv|asso|nom)\.[a-z]{2}$/;
const SHARED_HOSTS = new Set([
  'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'web.app',
  'firebaseapp.com', 'herokuapp.com', 'blogspot.com', 'wordpress.com', 'tumblr.com', 'myshopify.com',
  'azurewebsites.net', 'cloudfront.net', 'onrender.com', 'fly.dev', 'r2.dev',
]);

/**
 * Domaine « de site » (approximation du domaine enregistrable).
 * La liste officielle des suffixes pèse ~250 Ko ; ces règles couvrent les cas courants, et une erreur
 * n'a pour effet que d'élargir ou de réduire la portée d'une exception choisie par l'utilisateur.
 */
export function siteOf(host) {
  const parts = suffixes(host);
  if (parts.length < 2) return parts[0];
  const last2 = parts[parts.length - 1];
  if (SECOND_LEVEL.test(last2) || SHARED_HOSTS.has(last2)) return parts[parts.length - 2];
  return last2;
}

export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Normalise une saisie utilisateur ou un filtre en nom d'hôte ASCII, ou renvoie ''. */
export function toHostname(input) {
  const raw = String(input).trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '');
  if (!raw || /[\s*,|^$]/.test(raw)) return '';
  try {
    const h = new URL('http://' + raw).hostname;
    return h.includes('.') || h === 'localhost' ? h : '';
  } catch {
    return '';
  }
}
