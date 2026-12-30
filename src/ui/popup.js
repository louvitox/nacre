/** Fenêtre de l'extension : état, exception du site courant, détail des blocages. */
import { applyTheme, call, clock, compact, date, dayKey, h, icon, num, onLanguage, segmented, t, toast, toggleRow, total } from './kit.js';

const app = document.querySelector('#app');
let tabId = 0;
let data = null;
let view = 'home';
/** Un changement de site ne prend effet qu'au rechargement : on le propose, sans l'imposer. */
let stale = false;

const show = (node, motion) => {
  node.classList.add('view');
  if (motion) node.classList.add(motion);
  app.replaceChildren(node);
};

async function refresh() {
  data = await call('site', { tabId });
  applyTheme(data.settings.theme);
}

async function go(next, motion) {
  view = next;
  const place = motion ? 0 : [...app.querySelectorAll('button')].indexOf(document.activeElement);
  await refresh();
  show(VIEWS[next](), motion);
  // Même place après un changement : le clavier ne repart pas du début.
  if (place >= 0) app.querySelectorAll('button')[place]?.focus({ preventScroll: true });
}

const redraw = () => go(view);

// ---------- Accueil ----------
function status() {
  const { settings: s, rule, tab, counts } = data;
  if (!s.enabled) return [t('stOff'), s.pausedUntil ? t('stUntil', clock(s.pausedUntil)) : t('stOffHint')];
  if (!tab.web) return [t('stOn'), t('stNoSite')];
  const until = rule.until ? t('stUntil', clock(rule.until)) : '';
  if (rule.mode === 'off') return [t('stSiteOff'), until || t('stSiteOffHint')];
  if (rule.mode === 'allow-ads') return [t('stSiteAds'), rule.auto ? t('stSiteAdsAuto', clock(rule.until)) : until || t('stSiteAdsHint')];
  const n = total(counts);
  return [t('stOn'), n === 0 ? t('stClean') : t.count('stBlocked', n, num(n))];
}

function home() {
  const { settings: s, tab, rule, counts } = data;
  const [title, sub] = status();
  const on = s.enabled && rule?.mode !== 'off';

  const pearl = h('button.pearl', {
    type: 'button', 'aria-pressed': String(on), 'aria-label': t(s.enabled ? 'powerOff' : 'powerOn'), title: t(s.enabled ? 'powerOff' : 'powerOn'),
    onclick: async () => {
      pearl.setAttribute('aria-pressed', String(!s.enabled));
      await call('power', { on: !s.enabled });
      stale = tab.web;
      setTimeout(redraw, 260);
    },
  }, h('span.matte'), h('span.lit'), icon('power'));

  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return total(data.stats.days[dayKey(d)]); });
  const max = Math.max(...week, 1);

  const web = tab.web && s.enabled;
  return h('div', {},
    h('header.top', {},
      h('div.host', { title: tab.host }, tab.site || 'Nacre'),
      reloadPill(),
      h('button.icon-btn', { type: 'button', 'aria-label': t('settings'), title: t('settings'), onclick: () => openOptions('') }, icon('gear'))),

    h('section.hero', {}, pearl, h('div', {}, h('h1', { 'aria-live': 'polite' }, title), h('p.num', {}, sub))),
    !s.enabled && h('section.site', {}, segmented(t('offDuration'), [[0, t('offForever')], [15, t('off15')], [60, t('off60')]],
      s.pausedUntil ? (s.pausedUntil - Date.now() > 15 * 6e4 ? 60 : 15) : 0,
      async (minutes) => { await call('power', { on: false, minutes }); redraw(); })),

    web && h('section.site', {}, segmented(t('siteControl'),
      [['on', t('siteOn')], ['allow-ads', t('siteAds')], ['off', t('siteOff')]], rule.mode,
      async (mode) => { await call('setSite', { host: rule.domain && mode !== 'on' ? rule.domain : tab.site, mode }); stale = true; redraw(); })),

    notices(),

    tab.web && h(`section.group.trio${s.stats ? '.four' : ''}`, {}, ['ads', 'trackers', 'threats'].map((k) => {
      const n = (counts[k] ?? 0) + (k === 'ads' ? counts.popups ?? 0 : 0);
      return h(`button${k === 'threats' && n ? '.alert' : ''}`, { type: 'button', onclick: () => go('details', 'push') },
        h('b.num', {}, compact(n)), h('span', {}, t(k)));
    }), s.stats && h('button.today', { type: 'button', title: t('today'), onclick: () => openOptions('overview') }, h('b.num', {}, compact(week[6])), h('span', {}, t('todayShort')))),

    s.enabled && h('h2.heading', {}, t('everywhere')),
    s.enabled && h('section.tiles', {},
      tile('eye', 'qStealth', 'oStealthSub', s.stealth, (on) => call('option', { id: 'stealth', on })),
      tile('skip', 'qSponsors', 'oSponsorsSub', s.sponsors, (on) => (on ? go('sponsors', 'push') : call('option', { id: 'sponsors', on })), true),
      tile('cookie', 'qCookies', 'mCookiesSub', s.modules.cookies, (on) => call('module', { id: 'cookies', on })),
      tile('popup', 'qPopups', 'mPopupsSub', s.modules.popups, (on) => call('module', { id: 'popups', on }))),

    h('section.group', {},
      !tab.web && s.stats && h('button.row', { type: 'button', onclick: () => openOptions('overview') },
        h('div.text', {}, h('span.label', {}, t('today')), h('span.sub.num.big', { style: 'color:var(--ink)' }, num(week[6]))),
        h('div.week', { 'aria-hidden': 'true' }, week.map((n) => h('i', { style: `height:${Math.max(3, Math.round((n / max) * 26))}px` }))),
        icon('chevron', 'chev')),
      s.enabled && h('button.row', { type: 'button', 'data-go': 'protection', onclick: () => go('protection', 'push') }, icon('shield'), h('div.text', {}, t('nProtection')), h('span.value', {}, levelName()), icon('chevron', 'chev')),
      web && h('button.row', { type: 'button', 'data-go': 'pick', onclick: pick }, icon('target'), h('div.text', {}, t('pickElement')), icon('chevron', 'chev')),
      web && h('button.row', { type: 'button', 'data-go': 'tune', onclick: () => go('tune', 'push') }, icon('help'), h('div.text', {}, t('helpSite')), icon('chevron', 'chev'))));
}

const levelName = () => t(`lv${data.level[0].toUpperCase()}${data.level.slice(1)}`);

/** Dans l'en-tête, donc toujours visible et sans décaler le reste. */
const reloadPill = () => h('button.btn.primary.pill', { type: 'button', hidden: !(stale && data.tab.web), title: t('reload'), onclick: reload }, t('reloadShort'));
function changed() {
  stale = true;
  const pill = app.querySelector('.pill');
  if (pill) pill.hidden = !data.tab.web;
}

/** Commande rapide : un appui, effet partout. L'état est écrit, pas seulement coloré. */
function tile(ic, label, hint, on, action, asks) {
  const state = h('small', {}, t(on ? 'stateOn' : 'stateOff'));
  const paint = (v) => { el.setAttribute('aria-checked', String(v)); state.textContent = t(v ? 'stateOn' : 'stateOff'); };
  const el = h('button.tile', { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': t(label), title: t(hint),
    onclick: async () => {
      const next = el.getAttribute('aria-checked') !== 'true';
      if (next && asks) { await action(next); return; }
      paint(next);
      try { await action(next); changed(); await refresh(); const v = app.querySelector('[data-go=protection] .value'); if (v) v.textContent = levelName(); } catch { paint(!next); toast(t('errorGeneric')); }
    } }, h('i', {}, icon(ic)), h('span', {}, h('b', {}, t(label)), state));
  return el;
}

/** Ce que Nacre a remarqué sur la page, seulement s'il y a quelque chose à dire. */
function notices() {
  const n = data.notes;
  const out = [];
  const add = (ic, text, warn, ...more) => out.push(h(`div.notice${warn ? '.warn' : ''}`, {}, icon(ic), h('div', { style: 'flex:1' }, text, ...more)));
  if (!data.tab.web || !data.settings.enabled) return null;
  if (n.suspicious) {
    add('warn', n.suspicious.reason === 'ip' ? t('noteIp') : n.suspicious.reason === 'homograph' ? t('noteHomo') : t('noteLook', n.suspicious.brand), true);
  }
  if (n.wall === 'hidden') add('info', t('noteWallHidden'));
  else if (n.wall) {
    add('info', t('noteWall'), false, !data.settings.stealth && h('button.btn', { type: 'button', style: 'display:block;margin-top:8px', onclick: async () => { await call('option', { id: 'stealth', on: true }); await reload(); } }, t('stealthOn')));
  }
  if (n.sponsor) add('check', t('noteSponsor', n.sponsor));
  if (n.consent) add('check', t('noteConsent', n.consent));
  if (n.heuristic) add('check', t('noteHeur', n.heuristic));
  return out.length ? h('section.notes', { style: 'margin-bottom:10px' }, out) : null;
}

const subHeader = (title) => h('header.top.sub', {},
  h('button.icon-btn', { type: 'button', 'aria-label': t('back'), title: t('back'), onclick: () => go('home', 'pop') }, icon('back')),
  h('h1.host', {}, title), reloadPill());

// ---------- Détail ----------
function details() {
  const { items, notes, counts } = data;
  const kinds = ['threats', 'ads', 'trackers', 'popups'].filter((k) => items.some((i) => i.category === k));
  return h('div', {}, subHeader(t('detailsTitle')),
    items.length
      ? h('div.domains', {}, kinds.map((k) => [
        h('h2.heading', { style: k === kinds[0] ? 'margin-top:0' : '' }, `${t(k)} · ${num(counts[k] ?? 0)}`),
        h('div.group', {}, items.filter((i) => i.category === k).map((i) => h('div.row', {},
          h('div.text', {}, h('span.label', { title: i.domain }, i.domain)), h('span.value.num', {}, num(i.n))))),
      ]))
      : h('p.empty', {}, t('detailsEmpty')),
    notes.load && h('p.heading', { style: 'text-align:center' }, t('noteLoad', notes.load < 1000 ? `${num(notes.load)} ms` : `${num(Math.round(notes.load / 100) / 10)} s`)));
}

// ---------- Accord pour SponsorBlock ----------
/** Rien ne part vers ce service tant que l'utilisateur n'a pas lu ce qui est envoyé et accepté. */
const sponsors = () => h('div', {}, subHeader(t('askSponsors')),
  h('div.group.ask', {}, h('p', {}, t('askSponsorsWhy')), h('p', {}, t('askSponsorsWhat'))),
  h('button.btn.primary.wide', { type: 'button', 'data-act': 'agree', onclick: async () => { await call('option', { id: 'sponsors', on: true }); stale = true; go('home', 'pop'); } }, t('askSponsorsYes')),
  h('button.btn.wide', { type: 'button', 'data-act': 'refuse', onclick: () => go('home', 'pop') }, t('cancel')));

// ---------- Protection ----------
function protection() {
  const { settings: s, level } = data;
  const cap = (x) => x[0].toUpperCase() + x.slice(1);
  const hint = h('p.intro', { style: 'margin:9px 4px 12px', 'aria-live': 'polite' }, t(`lv${cap(level)}Sub`));
  const age = h('span.sub', {});
  const button = h('button.btn', { type: 'button', onclick: async () => {
    button.disabled = true;
    button.textContent = t('updating');
    try { toast(t(Object.values(await call('updateLists')).includes('error') ? 'updateFailed' : 'updateDone')); } catch { toast(t('updateFailed')); }
    button.disabled = false;
    button.textContent = t('updateNow');
    showAge();
  } }, t('updateNow'));
  const showAge = async () => {
    const at = Math.max(0, ...(await call('lists')).filter((l) => l.active).map((l) => l.checked));
    age.textContent = at ? t('listsAge', date(at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) : t('listsNever');
  };
  showAge().catch(() => {});
  return h('div', {}, subHeader(t('nProtection')),
    segmented(t('levelTitle'), ['essential', 'balanced', 'strict'].map((l) => [l, t(`lv${cap(l)}`)]), level, async (l) => { await call('level', { level: l }); stale = true; redraw(); }),
    hint,
    h('div.group.dense', {}, Object.keys(s.modules).map((id) => toggleRow(t(`m${cap(id)}`), '', s.modules[id], async (on) => { await call('module', { id, on }); stale = true; redraw(); }))),
    h('div.group', {}, h('div.row', {}, h('div.text', {}, h('span.label', {}, t('listsRow')), age), button)));
}

// ---------- Un problème sur ce site ----------
function tune() {
  const { rule, tab, hidden } = data;
  const host = rule.domain || tab.site;
  const feature = (id, label) => toggleRow(t(label), '', !rule.off.includes(id), async (on) => {
    await call('setSite', { host, feature: id, on });
    stale = true;
    redraw();
  });
  return h('div', {}, subHeader(host),
    h('p.intro', {}, t('tuneIntro')),
    h('div.group.dense', {}, feature('cosmetic', 'fCosmetic'), feature('scripts', 'fScripts'), feature('consent', 'fConsent'), feature('popups', 'fPopups')),
    h('h2.heading', {}, t('pauseSite')),
    segmented(t('pauseSite'), [[15, t('off15')], [60, t('off60')], [0, t('offForever')]], rule.mode === 'off' && !rule.until ? 0 : null, async (minutes) => {
      await call('setSite', { host, mode: 'off', minutes });
      stale = true;
      go('home', 'pop');
    }),
    h('div.group', { style: 'margin-top:14px' },
      hidden > 0 && h('div.row', {}, h('div.text', {}, t('hiddenByYou', num(hidden))),
        h('button.btn', { type: 'button', 'data-act': 'show', onclick: async () => { await call('showHidden', { host: tab.host }); stale = true; redraw(); } }, t('showAgain'))),
      rule.domain && h('button.row', { type: 'button', 'data-act': 'reset', onclick: async () => { await call('resetSite', { host: tab.host }); stale = true; redraw(); } },
        icon('undo'), h('div.text', {}, h('span.label', {}, t('resetSite')), h('span.sub', {}, t('resetSiteSub')))),
      h('button.row', { type: 'button', 'data-act': 'report', onclick: copyReport }, icon('copy'), h('div.text', {}, h('span.label', {}, t('copySite')), h('span.sub', {}, t('copySiteSub'))))));
}

/** Rapport lisible, laissé dans le presse-papiers : à l'utilisateur de décider à qui l'envoyer. */
async function copyReport() {
  const { settings: s, rule, tab, items, notes, level } = data;
  const lines = [
    `Nacre ${chrome.runtime.getManifest().version} · ${data.browser}`,
    `site: ${tab.host}`,
    `level: ${level} · mode: ${rule.mode}${rule.off.length ? ` · off: ${rule.off.join(', ')}` : ''}`,
    `stealth: ${s.stealth} · sponsors: ${s.sponsors}`,
    `wall: ${notes.wall ?? '-'} · consent: ${notes.consent ?? '-'}`,
    'blocked:', ...items.map((i) => `  ${i.n} × ${i.domain} (${i.category})`),
  ];
  try { await navigator.clipboard.writeText(lines.join('\n')); toast(t('copied')); } catch { toast(t('errorGeneric')); }
}

const VIEWS = { home, details, protection, sponsors, tune };

// ---------- Actions ----------
function openOptions(section) {
  chrome.tabs.create({ url: chrome.runtime.getURL(`ui/options.html${section ? `#${section}` : ''}`) });
  window.close();
}
async function reload() {
  await chrome.tabs.reload(tabId);
  window.close();
}
async function pick() {
  try {
    await call('pickElement', { tabId });
    window.close();
  } catch { toast(t('errorGeneric')); }
}

// ---------- Démarrage ----------
try {
  const wanted = Number(new URLSearchParams(location.search).get('tab'));
  const [tab] = wanted ? [{ id: wanted }] : await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? 0;
  await go('home');
  onLanguage(redraw);
  // Les compteurs suivent la page tant que la fenêtre est ouverte.
  let last = JSON.stringify([data.counts, data.notes]);
  setInterval(async () => {
    if (['tune', 'protection', 'sponsors'].includes(view) || document.hidden) return;
    const next = await call('site', { tabId }).catch(() => null);
    if (!next || JSON.stringify([next.counts, next.notes]) === last) return;
    last = JSON.stringify([next.counts, next.notes]);
    const scroll = app.querySelector('.domains')?.scrollTop;
    data = next;
    const focused = [...app.querySelectorAll('button')].indexOf(document.activeElement);
    show(VIEWS[view]());
    if (focused >= 0) app.querySelectorAll('button')[focused]?.focus({ preventScroll: true });
    if (scroll) app.querySelector('.domains').scrollTop = scroll;
  }, 1000);
} catch {
  show(h('div', {}, h('p.empty', {}, t('errorGeneric'))));
}
