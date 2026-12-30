/** Petits outils d'interface : création d'éléments, textes, contrôles. Tout passe par textContent. */

import { formatLocale, loadTranslator, resolveLanguage } from '../core/i18n.js';

/** Textes et formats de la langue choisie. Réaffectés à chaque changement : les modules voient la nouvelle valeur. */
export let t = (key) => key;
export let lang = '';
export let locale = '';

const preference = async () => (await chrome.storage.local.get('settings')).settings?.language ?? 'auto';
async function useLanguage(pref) {
  const browser = chrome.i18n.getUILanguage();
  const next = resolveLanguage(pref, browser);
  if (next === lang) return;
  t = await loadTranslator(next);
  lang = next;
  locale = formatLocale(next, browser);
  document.documentElement.lang = next;
}
await useLanguage(await preference());

/** Toutes les pages ouvertes de l'extension changent de langue ensemble, sans rechargement. */
export const onLanguage = (redraw) => chrome.storage.onChanged.addListener(async (changes, area) => {
  const { oldValue, newValue } = (area === 'local' && changes.settings) || {};
  if (!newValue || oldValue?.language === newValue.language) return;
  await useLanguage(newValue.language);
  redraw();
});

export const num = (n) => new Intl.NumberFormat(locale).format(n);
export const compact = (n) => (n < 10000 ? num(n) : new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n));
export const date = (ts, opts = { day: 'numeric', month: 'long', year: 'numeric' }) => new Intl.DateTimeFormat(locale, opts).format(ts);
export const clock = (ts) => date(ts, { hour: '2-digit', minute: '2-digit' });

/** Appelle le service worker ; lève une erreur s'il refuse ou ne répond pas. */
export async function call(type, payload = {}) {
  const r = await chrome.runtime.sendMessage({ t: type, ...payload });
  if (!r?.ok) throw new Error(r?.error ?? 'unreachable');
  return r.data;
}

/** h('div.card', {onclick}, enfants…) */
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'role' && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const PATHS = {
  power: 'M12 3.5v8M7.2 6.6a7.2 7.2 0 1 0 9.6 0',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4',
  chevron: 'M9 5l7 7-7 7',
  back: 'M15 5l-7 7 7 7',
  target: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9l6 6M15 9l-6 6',
  tune: 'M5 6h14M8 12h8M10.5 18h3',
  overview: 'M5 19V11M12 19V5M19 19v-6',
  shield: 'M12 3l7 2.6v5.2c0 4.6-2.9 8-7 9.7-4.100-1.700-7-5.100-7-9.700V5.600z',
  list: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  eye: 'M4 4l16 16M9.900 5.700A9.700 9.700 0 0 1 12 5.500c5 0 8.300 4 9.300 6.500a13 13 0 0 1-2.700 3.800M6.300 7.600A13.500 13.500 0 0 0 2.700 12c1 2.500 4.300 6.500 9.300 6.500 1.500 0 2.900-.4 4.100-1M9.900 9.900a3 3 0 0 0 4.200 4.200',
  globe: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM3.500 12h17M12 3.500c2.400 2.300 3.600 5.100 3.600 8.500s-1.200 6.200-3.600 8.500c-2.400-2.300-3.600-5.100-3.600-8.500s1.200-6.200 3.600-8.500z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400',
  code: 'M8.500 7L3.500 12l5 5M15.500 7l5 5-5 5',
  language: 'M3.500 6h10M8.500 4v2M11.300 6c-.9 3.600-3.300 6.200-7 7.700M6 8.700c1.100 2.200 2.900 3.900 5.300 4.900M12.500 20l4.200-10 4.200 10M14 16.500h5.400',
  info: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM12 11.200v5M12 7.900h.01',
  warn: 'M12 4L2.800 19.500h18.400zM12 10v4.500M12 17h.01',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  cross: 'M6 6l12 12M18 6L6 18',
  reload: 'M19.500 12a7.500 7.500 0 1 1-2.200-5.300L19.500 9M19.500 4.500V9H15',
  skip: 'M5 6v12l9-6zM18.5 6v12',
  cookie: 'M12 3.500a8.500 8.500 0 1 0 8.500 8.500 3.800 3.800 0 0 1-4.200-4.200A3.800 3.800 0 0 1 12 3.500zM8.500 10.500h.01M9.500 15.500h.01M14.500 14.500h.01',
  popup: 'M4 6.500a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 9h16M10 12.500l4 4M14 12.500l-4 4',
  copy: 'M9 9h10.500v10.500H9zM15 9V4.500H4.500V15H9',
  undo: 'M8.500 5l-4 4 4 4M4.500 9H14a5.250 5.250 0 0 1 0 10.500h-3',
  help: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM9.700 9.700a2.400 2.400 0 1 1 3.300 2.200c-.7.300-1 .8-1 1.600M12 16.300h.01',
  clock: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17zM12 7.500V12l3 2',
};
export function icon(name, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon ${cls}`);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

let ids = 0;
const uid = () => `n${++ids}`;

/** Interrupteur. `onchange(on)` peut être asynchrone ; un échec le ramène à sa position. */
export function toggle(on, onchange, attrs = {}) {
  const el = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(on), ...attrs });
  el.addEventListener('click', async () => {
    const next = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(next));
    try { if ((await onchange(next)) === false) throw new Error('refused'); } catch { el.setAttribute('aria-checked', String(!next)); }
  });
  return el;
}

export function toggleRow(label, sub, on, onchange, attrs = {}) {
  const id = uid();
  return h('div.row', {},
    h('div.text', {}, h('span.label', { id }, label), sub && h('span.sub', { id: `${id}s` }, sub)),
    toggle(on, onchange, { 'aria-labelledby': id, ...(sub ? { 'aria-describedby': `${id}s` } : {}), ...attrs }));
}

/** Contrôle segmenté : un groupe de boutons radio, flèches du clavier comprises. */
export function segmented(label, options, value, onchange) {
  const thumb = h('span.thumb');
  const el = h('div.seg', { role: 'radiogroup', 'aria-label': label }, thumb);
  el.style.setProperty('--n', options.length);
  const buttons = options.map(([v, text]) => h('button', { type: 'button', role: 'radio', onclick: () => pick(v) }, text));
  el.append(...buttons);
  const paint = (v) => {
    const i = options.findIndex(([o]) => o === v);
    thumb.hidden = i < 0;
    if (i >= 0) el.style.setProperty('--i', i);
    buttons.forEach((b, k) => {
      b.setAttribute('aria-checked', String(k === i));
      b.tabIndex = k === Math.max(i, 0) ? 0 : -1;
    });
  };
  let current = value;
  const pick = (v) => { if (v !== current) { current = v; paint(v); onchange(v); } };
  el.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = (buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length;
    buttons[i].focus();
    pick(options[i][0]);
  });
  paint(value);
  el.set = (v) => { current = v; paint(v); };
  return el;
}

/** Choix unique en liste : boutons radio du navigateur, clavier compris. */
export function choices(name, options, value, onchange) {
  return options.map(([v, label, sub, langTag]) => h('label.row.choice', {},
    h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }),
    h('div.text', {}, h('span.label', { lang: langTag }, label), sub && h('span.sub', {}, sub)), icon('check')));
}

export function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', { role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}

/** Thème : `auto` suit le système. */
export function applyTheme(theme) {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const paint = () => { document.documentElement.dataset.theme = theme === 'auto' ? (dark.matches ? 'dark' : 'light') : theme; };
  applyTheme.off?.();
  dark.addEventListener('change', paint);
  applyTheme.off = () => dark.removeEventListener('change', paint);
  paint();
  try { localStorage.setItem('theme', theme); } catch { /* stockage indisponible */ }
}
/** Premier affichage sans éclair blanc : le dernier thème connu, avant la réponse du worker. */
applyTheme(localStorage.getItem('theme') ?? 'auto');

export const BLOCKED = ['ads', 'trackers', 'threats', 'popups'];
export const total = (d = {}) => BLOCKED.reduce((n, k) => n + (d[k] ?? 0), 0);
export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
