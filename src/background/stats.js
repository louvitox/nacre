/**
 * Statistiques. Uniquement des compteurs journaliers et des domaines *bloqués* ; jamais les sites visités.
 */
export const CATEGORIES = ['ads', 'trackers', 'threats', 'popups', 'links', 'banners'];
const KEEP_DAYS = 400;
const KEEP_DOMAINS = 150;
/** Chrome ouvre au plus 6 connexions par hôte : une ressource évitée ne libère qu'une fraction de sa durée. */
const PARALLEL = 6;

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

let state = null;
let loading = null;
let timer = 0;

const empty = () => ({ since: Date.now(), days: {}, domains: {}, resourceMs: 0, samples: 0 });

async function ready() {
  if (state) return state;
  loading ??= chrome.storage.local.get('stats').then(({ stats }) => { state = stats ?? empty(); });
  await loading;
  return state;
}

function save() {
  if (timer) return;
  timer = setTimeout(async () => {
    timer = 0;
    const cut = dayKey(new Date(Date.now() - KEEP_DAYS * 864e5));
    for (const d of Object.keys(state.days)) if (d < cut) delete state.days[d];
    const top = Object.entries(state.domains);
    if (top.length > KEEP_DOMAINS * 2) state.domains = Object.fromEntries(top.sort((a, b) => b[1][1] - a[1][1]).slice(0, KEEP_DOMAINS));
    await chrome.storage.local.set({ stats: state });
  }, 700);
}

export async function record(category, domain) {
  const s = await ready();
  const day = (s.days[dayKey()] ??= {});
  day[category] = (day[category] ?? 0) + 1;
  if (s.resourceMs && (category === 'ads' || category === 'trackers')) day.savedMs = Math.round((day.savedMs ?? 0) + s.resourceMs / PARALLEL);
  if (domain) {
    const row = (s.domains[domain] ??= [category, 0]);
    row[1]++;
  }
  save();
}

/** Durée médiane d'une ressource tierce, mesurée sur les pages réellement chargées (moyenne glissante). */
export async function sample(ms) {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 20000) return;
  const s = await ready();
  s.samples = Math.min(s.samples + 1, 200);
  s.resourceMs += (ms - s.resourceMs) / Math.min(s.samples, 50);
  save();
}

export async function readStats() {
  const s = await ready();
  const domains = Object.entries(s.domains).sort((a, b) => b[1][1] - a[1][1]).slice(0, 8).map(([domain, [category, n]]) => ({ domain, category, n }));
  return { since: s.since, days: s.days, domains, resourceMs: Math.round(s.resourceMs) };
}

export async function resetStats() {
  await ready();
  state = empty();
  await chrome.storage.local.set({ stats: state });
}
