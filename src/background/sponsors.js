/**
 * Horaires des passages sponsorisés, fournis par la base publique SponsorBlock.
 *
 * L'identifiant de la vidéo ne quitte jamais l'appareil : seuls les 4 premiers caractères de son
 * empreinte SHA-256 sont envoyés. Le serveur répond pour toutes les vidéos qui les partagent, et le tri se
 * fait ici.
 */
const API = 'https://sponsor.ajay.app/api/skipSegments/';
const KEEP = 60;
const FRESH_MS = 30 * 6e4;
const cache = new Map(); // en mémoire seulement

export async function prefixOf(id) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  return Array.from(new Uint8Array(digest).slice(0, 2), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Garde les passages valides de cette vidéo et réunit ceux qui se chevauchent. */
export function segmentsOf(data, id) {
  const rows = (Array.isArray(data) ? data : []).filter((v) => v?.videoID === id).flatMap((v) => (Array.isArray(v.segments) ? v.segments : []))
    .filter((s) => s?.category === 'sponsor' && s.actionType === 'skip' && s.votes >= -1 && Array.isArray(s.segment) && s.segment.every(Number.isFinite))
    .map((s) => ({ start: Math.max(0, s.segment[0]), end: s.segment[1], duration: Number(s.videoDuration) || 0 }))
    .filter((s) => s.end - s.start >= 1)
    .sort((a, b) => a.start - b.start);
  const out = [];
  for (const s of rows) {
    const last = out.at(-1);
    if (last && s.start <= last.end + 0.5) last.end = Math.max(last.end, s.end);
    else out.push(s);
  }
  return out;
}

export async function sponsorSegments(id) {
  if (!/^[\w-]{11}$/.test(id)) throw new Error('video');
  const known = cache.get(id);
  if (known && Date.now() - known.at < FRESH_MS) return known.list;
  const url = `${API}${await prefixOf(id)}?categories=${encodeURIComponent('["sponsor"]')}&actionTypes=${encodeURIComponent('["skip"]')}`;
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
  if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
  const list = res.status === 404 ? [] : segmentsOf(await res.json(), id);
  cache.set(id, { at: Date.now(), list });
  if (cache.size > KEEP) cache.delete(cache.keys().next().value);
  return list;
}
