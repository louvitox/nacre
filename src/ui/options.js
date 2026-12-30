/** Page de réglages. Une fonction par section, affichée selon le fragment d'URL. */
import { LANGUAGES, isAvailable } from '../core/i18n.js';
import { BLOCKED, applyTheme, call, choices, clock, compact, date, dayKey, h, icon, locale, num, onLanguage, segmented, t, toast, toggle, toggleRow, total } from './kit.js';

const nav = document.querySelector('#nav');
const main = document.querySelector('#main');
let state = null; // { settings, level, version }

const SECTIONS = {
  overview: ['nOverview', 'overview', overview],
  protection: ['nProtection', 'shield', protection],
  filters: ['nFilters', 'list', filters],
  privacy: ['nPrivacy', 'eye', privacy],
  sites: ['nSites', 'globe', sites],
  general: ['nGeneral', 'sun', general],
  language: ['nLanguage', 'language', language],
  advanced: ['nAdvanced', 'code', advanced],
  about: ['nAbout', 'info', about],
};

const title = (text, ...extra) => h('div.head', {}, h('h1.title', {}, text), ...extra);
const section = (text) => h('h2.section', {}, text);
const group = (...rows) => h('div.group', {}, ...rows);
const actionRow = (label, sub, button) => h('div.row', {}, h('div.text', {}, h('span.label', {}, label), sub && h('span.sub', {}, sub)), button);
const pearl = () => h('span.pearl', { 'aria-pressed': String(state.settings.enabled) }, h('span.matte'), h('span.lit'));

async function load() {
  state = await call('settings');
  applyTheme(state.settings.theme);
}

let shown = '';
async function render() {
  const id = Object.hasOwn(SECTIONS, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  await load();
  nav.replaceChildren(h('div.brand', {}, pearl(), 'Nacre'),
    ...Object.entries(SECTIONS).map(([key, [label, ic]]) => h('a', { href: `#${key}`, title: t(label), 'aria-current': key === id && 'page' }, icon(ic), h('span', {}, t(label)))));
  const content = await SECTIONS[id][2]();
  document.title = `${t(SECTIONS[id][0])} – Nacre`;
  main.replaceChildren(...content.filter(Boolean));
  if (shown !== id) { scrollTo(0, 0); if (shown) main.focus({ preventScroll: true }); }
  shown = id;
}

/** Confirmation avant une action qui efface quelque chose. */
function confirm(question, detail, action, kind = 'danger') {
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    const dlg = h('dialog', { 'aria-label': question, oncancel: () => done(false) }, h('h2', {}, question), detail && h('p', {}, detail),
      h('div', {}, h('button.btn', { type: 'button', onclick: () => done(false) }, t('cancel')), h(`button.btn.${kind}`, { type: 'button', onclick: () => done(true) }, action)));
    document.body.append(dlg);
    dlg.showModal();
  });
}

const option = (id, label, sub, attrs) => toggleRow(t(label), t(sub), state.settings.options[id], (on) => call('option', { id, on }), attrs);

// ---------- Vue d'ensemble ----------
let range = 'day';

/** Regroupe les compteurs journaliers. Aucune valeur n'est inventée : un jour sans donnée vaut zéro. */
function periods(days, kind) {
  const out = [];
  const now = new Date();
  const count = kind === 'day' ? 14 : 12;
  for (let i = count - 1; i >= 0; i--) {
    let from;
    let to;
    if (kind === 'day') { from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1); }
    else if (kind === 'week') {
      const monday = now.getDate() - ((now.getDay() + 6) % 7);
      from = new Date(now.getFullYear(), now.getMonth(), monday - i * 7);
      to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7);
    } else { from = new Date(now.getFullYear(), now.getMonth() - i, 1); to = new Date(from.getFullYear(), from.getMonth() + 1, 1); }
    const sum = {};
    for (let d = new Date(from); d < to; d.setDate(d.getDate() + 1)) for (const [k, v] of Object.entries(days[dayKey(d)] ?? {})) sum[k] = (sum[k] ?? 0) + v;
    out.push({ from, sum });
  }
  return out;
}

function duration(ms) {
  const s = Math.round(ms / 1000);
  const f = (value, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value);
  if (s < 60) return f(s, 'second');
  if (s < 3600) return f(Math.round(s / 60), 'minute');
  return `${f(Math.floor(s / 3600), 'hour')} ${f(Math.round((s % 3600) / 60), 'minute')}`;
}

async function overview() {
  if (!state.settings.stats) return [title(t('nOverview')), group(h('p.empty', {}, t('statsOff')))];
  const stats = await call('stats');
  const rows = periods(stats.days, range);
  const current = rows.at(-1).sum;
  const max = Math.max(...rows.map((r) => total(r.sum)), 1);
  const short = { day: { day: 'numeric' }, week: { day: 'numeric', month: 'short' }, month: { month: 'short' } }[range];
  const long = { day: { weekday: 'long', day: 'numeric', month: 'long' }, week: { day: 'numeric', month: 'long' }, month: { month: 'long', year: 'numeric' } }[range];
  const some = rows.some((r) => total(r.sum));

  const tipFor = (r) => h('div.tip', {}, h('b', {}, date(r.from, long)), BLOCKED.map((k) => h('div', {}, h('span', {}, t(k)), h('span', {}, num(r.sum[k] ?? 0)))));
  const col = (r) => {
    const n = total(r.sum);
    const el = h('div.col', { tabIndex: 0, role: 'img', 'aria-label': t('labelValue', date(r.from, long), num(n)) }, h('i', { style: `height:${n ? Math.max(1.5, (n / max) * 100) : 0}%` }));
    const on = () => { el.querySelector('.tip') || el.append(tipFor(r)); };
    const off = () => el.querySelector('.tip')?.remove();
    el.addEventListener('mouseenter', on); el.addEventListener('mouseleave', off); el.addEventListener('focus', on); el.addEventListener('blur', off);
    return el;
  };

  const top = stats.domains;
  return [
    title(t('nOverview')),
    h('div.group', { style: 'overflow:visible' }, h('div.board', {},
      h('div.headline', {},
        h('div', {}, h('div.figure.num', {}, num(total(current))), h('p', {}, t({ day: 'thisDay', week: 'thisWeek', month: 'thisMonth' }[range]))),
        segmented(t('period'), [['day', t('perDay')], ['week', t('perWeek')], ['month', t('perMonth')]], range, (v) => { range = v; render(); })),
      some ? [
        h('div.chart', {}, rows.map(col)),
        h('div.axis', { 'aria-hidden': 'true' }, rows.map((r, i) => h('span', {}, range === 'week' && i % 2 ? '' : date(r.from, short)))),
        h('details.data', {}, h('summary', {}, t('tableToggle')), h('table', {},
          h('tr', {}, h('th', {}, t('colPeriod')), BLOCKED.map((k) => h('th', {}, t(k)))),
          rows.toReversed().map((r) => h('tr', {}, h('td', {}, date(r.from, long)), BLOCKED.map((k) => h('td', {}, num(r.sum[k] ?? 0))))))),
      ] : h('p.empty', {}, t('statsEmpty')))),
    h('div.group.kinds', {}, ['ads', 'trackers', 'threats', 'popups', 'links', 'banners'].map((k) => h('div', {}, h('b.num', {}, compact(current[k] ?? 0)), h('span', {}, t(k))))),
    group(h('div.row', {}, icon('clock'), h('div.text', {}, h('span.label', {}, t('savedTitle')),
      h('span.sub', {}, stats.resourceMs ? t('savedHow', num(stats.resourceMs)) : t('savedNone'))),
    stats.resourceMs > 0 && h('span.value.num', { style: 'color:var(--ink);font-weight:600;white-space:nowrap' }, duration(current.savedMs ?? 0)))),
    top.length > 0 && section(t('topTitle')),
    top.length > 0 && h('div.group.rank', {}, top.map((d) => h('div.row', {},
      h('div.text', {}, h('span.label', {}, d.domain)),
      h('div.meter', { 'aria-hidden': 'true' }, h('i', { style: `width:${(d.n / top[0].n) * 100}%` })),
      h('span.value.num', {}, num(d.n))))),
    h('p.note', {}, t('since', date(stats.since))),
  ];
}

// ---------- Protection ----------
async function protection() {
  const { settings: s, level } = state;
  const cap = (x) => x[0].toUpperCase() + x.slice(1);
  const hint = h('p', { 'aria-live': 'polite' }, t(`lv${cap(level)}Sub`));
  const then = (p) => p.then(render);
  const mod = (id) => toggleRow(t(`m${cap(id)}`), t(`m${cap(id)}Sub`), s.modules[id], (on) => then(call('module', { id, on })));
  const o = s.options;
  return [
    title(t('nProtection')),
    group(toggleRow(t('powerRow'), s.enabled ? t('powerRowSub') : s.pausedUntil ? t('stUntil', clock(s.pausedUntil)) : t('stOffHint'), s.enabled, (on) => then(call('power', { on })))),
    section(t('levelTitle')),
    h('div.group.levels', {}, segmented(t('levelTitle'), ['essential', 'balanced', 'strict'].map((l) => [l, t(`lv${cap(l)}`)]), level, (l) => then(call('level', { level: l }))), hint),
    section(t('extrasTitle')),
    group(toggleRow(t('oSponsors'), t('oSponsorsSub'), s.options.sponsors, async (on) => {
      if (on && !(await confirm(t('askSponsors'), `${t('askSponsorsWhy')} ${t('askSponsorsWhat')}`, t('askSponsorsYes'), 'primary'))) return false;
      return call('option', { id: 'sponsors', on });
    }), option('stealth', 'oStealth', 'oStealthSub')),
    section(t('modulesTitle')),
    group(...['ads', 'trackers', 'privacy', 'popups', 'threats', 'cookies', 'annoyances'].map(mod)),
    section(t('refineTitle')),
    group(
      option('genericCosmetic', 'oGenericCosmetic', 'oGenericCosmeticSub'),
      option('scriptlets', 'oScriptlets', 'oScriptletsSub'),
      option('collapse', 'oCollapse', 'oCollapseSub'),
      option('heuristics', 'oHeuristics', 'oHeuristicsSub', { disabled: !s.modules.ads }),
      toggleRow(t('oWallDetect'), t('oWallDetectSub'), o.wallDetect, (on) => then(call('option', { id: 'wallDetect', on })), { disabled: !s.modules.ads }),
      option('wallHide', 'oWallHide', 'oWallHideSub', { disabled: !s.modules.ads || !o.wallDetect }),
      option('popupStrict', 'oPopupStrict', 'oPopupStrictSub', { disabled: !s.modules.popups }),
      option('consentReject', 'oConsentReject', 'oConsentRejectSub', { disabled: !s.modules.cookies }),
      option('suspicious', 'oSuspicious', 'oSuspiciousSub', { disabled: !s.modules.threats })),
  ];
}

// ---------- Listes ----------
const ERRORS = { source: 'errSource', format: 'errFormat', size: 'errSize', implausible: 'errImplausible' };
async function filters() {
  const lists = await call('lists');
  const button = h('button.btn', { type: 'button', onclick: update }, icon('reload'), t('updateNow'));
  async function update() {
    button.disabled = true;
    button.lastChild.textContent = t('updating');
    try {
      const r = Object.values(await call('updateLists'));
      const n = (k) => r.filter((x) => x === k).length;
      toast(t('updatedSummary', n('updated'), n('current'), n('error')));
    } catch { toast(t('errorGeneric')); }
    render();
  }
  const names = { ads: 'mAds', trackers: 'mTrackers', privacy: 'mPrivacy', threats: 'mThreats', cookies: 'mCookies', annoyances: 'mAnnoyances' };
  return [
    title(t('nFilters'), button),
    group(toggleRow(t('autoUpdate'), t('autoUpdateSub'), state.settings.autoUpdate, (on) => call('pref', { key: 'autoUpdate', value: on }))),
    ...Object.entries(names).flatMap(([m, label]) => {
      const off = !state.settings.modules[m];
      return [section(off ? `${t(label)} · ${t('moduleOff')}` : t(label)), group(...lists.filter((l) => l.module === m).map((l) => {
        const id = `list-${l.id}`;
        return h(`div.row${off ? '.dim' : ''}`, {}, h('div.text', {}, h('span.label', { id }, l.name),
          h('span.sub.num', {}, t('listMeta', num(l.filters), date(l.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))),
          l.error && l.active && h('span.sub.err', {}, t('listError', t(ERRORS[l.error] ?? 'errNetwork')))),
        toggle(l.wanted, (on) => call('list', { id: l.id, on }), { 'aria-labelledby': id, disabled: off }));
      }))];
    }),
  ];
}

// ---------- Vie privée ----------
async function privacy() {
  const s = state.settings;
  const disabled = !s.modules.privacy;
  return [
    title(t('nPrivacy')),
    h('h2.section', { style: 'margin-top:0' }, disabled ? `${t('privacyTitle')} · ${t('moduleOff')}` : t('privacyTitle')),
    group(
      option('gpc', 'oGpc', 'oGpcSub', { disabled }),
      option('blockPings', 'oBlockPings', 'oBlockPingsSub', { disabled }),
      option('thirdPartyCookies', 'oCookies3', 'oCookies3Sub', { disabled }),
      toggleRow(t('oWebrtc'), t('oWebrtcSub'), s.options.webrtc, async (on) => {
        if (on && !(await grant('privacy'))) return false;
        return call('option', { id: 'webrtc', on });
      }, { disabled })),
    section(t('dataTitle')),
    group(
      toggleRow(t('statsPref'), t('statsPrefSub'), s.stats, (on) => call('pref', { key: 'stats', value: on })),
      actionRow(t('resetStats'), '', h('button.btn.danger', { type: 'button', onclick: async () => {
        if (!(await confirm(t('resetStatsAsk'), '', t('resetStats')))) return;
        await call('reset', { what: 'stats' });
        toast(t('resetStatsDone'));
      } }, t('resetStats')))),
    h('p.note', {}, t('privacyNote')),
  ];
}

async function grant(permission) {
  const ok = await chrome.permissions.request({ permissions: [permission] }).catch(() => false);
  if (!ok) toast(t('permDenied'));
  return ok;
}

// ---------- Sites ----------
const FEATURES = { cosmetic: 'fCosmetic', scripts: 'fScripts', consent: 'fConsent', popups: 'fPopups' };
async function sites() {
  const entries = Object.entries(state.settings.sites).sort(([a], [b]) => a.localeCompare(b));
  const input = h('input.field', { type: 'text', id: 'site', placeholder: t('siteExample'), autocomplete: 'off', spellcheck: false, 'aria-label': t('siteAddLabel') });
  const msg = h('span.sub.err.msg', { hidden: true, role: 'alert' }, t('siteBad'));
  const form = h('form.row', { style: 'flex-wrap:wrap', onsubmit: async (e) => {
    e.preventDefault();
    try { await call('setSite', { host: input.value, mode: 'off' }); await render(); document.querySelector('#site').focus(); } catch { msg.hidden = false; input.focus(); }
  } }, input, h('button.btn.primary', { type: 'submit' }, t('add')), msg);
  input.addEventListener('input', () => { msg.hidden = true; });

  return [
    title(t('nSites')),
    h('p.note', { style: 'margin:-12px 4px 20px;font-size:14px' }, t('sitesIntro')),
    group(form),
    entries.length ? group(...entries.map(([host, r]) => h('div.row.site-row', {},
      h('div.text', {}, h('span.label', {}, host),
        r.until > 0 && h('span.sub', {}, t(r.auto ? 'stSiteAdsAuto' : 'stUntil', clock(r.until))),
        r.off.length > 0 && h('span.sub', {}, t('siteFeaturesOff', r.off.map((f) => t(FEATURES[f])).join(', ')))),
      segmented(host, [['on', t('siteOn')], ['allow-ads', t('siteAds')], ['off', t('siteOff')]], r.mode, async (mode) => {
        await call('setSite', { host, mode });
        if (mode === 'on' && !r.off.length) toast(t('siteRemoved', host));
        render();
      }),
      h('button.icon-btn', { type: 'button', title: t('remove'), 'aria-label': `${t('remove')} ${host}`, onclick: async () => {
        for (const feature of r.off) await call('setSite', { host, feature, on: true });
        await call('setSite', { host, mode: 'on' });
        toast(t('siteRemoved', host));
        render();
      } }, icon('cross'))))) : group(h('p.empty', {}, t('sitesEmpty'))),
  ];
}

// ---------- Apparence et alertes ----------
async function general() {
  const s = state.settings;
  const notif = (id, label, sub) => toggleRow(t(label), t(sub), s.notifications[id], async (on) => {
    if (on && !(await grant('notifications'))) return false;
    return call('notifications', { id, on });
  });
  return [
    title(t('nGeneral')),
    h('div.group.levels', {}, segmented(t('appearance'), [['auto', t('themeAuto')], ['light', t('themeLight')], ['dark', t('themeDark')]], s.theme, (v) => { applyTheme(v); call('pref', { key: 'theme', value: v }); })),
    group(toggleRow(t('badgePref'), t('badgePrefSub'), s.badge, (on) => call('pref', { key: 'badge', value: on }))),
    section(t('notifTitle')),
    group(notif('threats', 'notifThreats', 'notifThreatsSub'), notif('updates', 'notifUpdates', 'notifUpdatesSub')),
  ];
}

// ---------- Langue ----------
async function language() {
  const browser = chrome.i18n.getUILanguage();
  const name = new Intl.DisplayNames(locale, { type: 'language' }).of(browser);
  const auto = [t('langAutoSub', name), !isAvailable(browser) && t('langAutoMissing')].filter(Boolean).join('. ');
  return [
    title(t('nLanguage')),
    h('div.group', { role: 'radiogroup', 'aria-label': t('nLanguage') }, choices('language',
      [['auto', t('langAuto'), auto], ...Object.entries(LANGUAGES).map(([id, label]) => [id, label, '', id])],
      state.settings.language, (v) => call('pref', { key: 'language', value: v }))),
    h('p.note', {}, t('langNote')),
  ];
}

// ---------- Avancé ----------
async function advanced() {
  const area = h('textarea.code', { id: 'filters', spellcheck: false, value: state.settings.userFilters, 'aria-label': t('userFilters'), placeholder: t('filtersExample') });
  const save = h('button.btn.primary', { type: 'button', disabled: true, onclick: async () => {
    save.disabled = true;
    const r = await call('userFilters', { text: area.value });
    area.value = (await call('settings')).settings.userFilters;
    const bad = Object.values(r.unsupported).reduce((a, b) => a + b, 0);
    toast(t('userSaved', num(r.network + r.cosmetic + r.scriptlets), num(bad)));
  } }, t('save'));
  area.addEventListener('input', () => { save.disabled = false; });

  const diagBox = h('div');
  const run = h('button.btn', { type: 'button', onclick: async () => {
    run.disabled = true;
    run.textContent = t('diagRunning');
    try { diagBox.replaceChildren(...diagnosis(await call('diagnose'))); } catch { toast(t('errorGeneric')); }
    run.disabled = false;
    run.textContent = t('diagRun');
  } }, t('diagRun'));

  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    try {
      await call('import', { data: JSON.parse(await file.files[0].text()) });
      await render();
      toast(t('importDone'));
    } catch { toast(t('importBad')); }
    file.value = '';
  } });
  const exportCfg = async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await call('export'), null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: `nacre-${dayKey(new Date())}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return [
    title(t('nAdvanced')),
    h('h2.section', { style: 'margin-top:0' }, t('userFilters')),
    group(area, h('div.foot', {}, h('span', {}, t('userFiltersSub')), save)),
    section(t('diagTitle')),
    group(actionRow(t('diagTitle'), t('diagSub'), run), diagBox),
    section(t('configTitle')),
    group(
      actionRow(t('exportCfg'), t('exportSub'), h('button.btn', { type: 'button', onclick: exportCfg }, t('exportCfg'))),
      actionRow(t('importCfg'), t('importSub'), h('button.btn', { type: 'button', onclick: () => file.click() }, t('importCfg'))),
      actionRow(t('resetCfg'), t('resetSub'), h('button.btn.danger', { type: 'button', onclick: async () => {
        if (!(await confirm(t('resetAsk'), t('resetSub'), t('resetCfg')))) return;
        await call('reset', { what: 'settings' });
        await render();
        toast(t('resetDone'));
      } }, t('resetCfg'))), file),
  ];
}

function diagnosis(d) {
  const line = (ok, text, sub) => h(`div.row.${ok ? 'ok' : 'bad'}`, {}, icon(ok ? 'check' : 'warn'), h('div.text', {}, h('span.label.num', {}, text), sub && h('span.sub', {}, sub)));
  return [
    d.enabled ? line(d.probe, t('dProbe')) : line(!d.probe, t('dProbeOff')),
    line(d.access, t('dAccess'), !d.access && t('dAccessFix')),
    line(!d.missing.length, t('dLists'), d.missing.length > 0 && t('dMissing', d.missing.join(', '))),
    line(true, t('dRules', num(d.staticRules), num(d.dynamicRules)), t('dRoom', num(d.available))),
    line(!d.engine.errors.length, t('dScripts', num(d.scripts)), d.engine.errors.join(' ; ')),
    d.engine.at > 0 && line(true, t('dEngine', num(d.engine.ms))),
    d.engine.skipped > 0 && line(false, t('dSkipped', num(d.engine.skipped))),
    ...d.listErrors.map((e) => line(false, e.name, t('listError', t(ERRORS[e.error] ?? 'errNetwork')))),
    h('div.foot', {}, h('span', {}, `Nacre ${d.version} · ${d.browser} ${d.chrome}`),
      h('button.btn', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(JSON.stringify(d, null, 2)); toast(t('copied')); } }, t('copyReport'))),
  ].filter(Boolean);
}

// ---------- À propos ----------
async function about() {
  const lists = await call('lists');
  return [
    title(t('nAbout')),
    h('div.group.about', {}, pearl(), h('div', {}, h('h2', {}, 'Nacre'), h('p', {}, t('aboutLead')), h('p.num', {}, t('version', state.version)))),
    section(t('aboutLimits')),
    group(...['aboutLimit1', 'aboutLimit2', 'aboutLimit3', 'aboutLimit4'].map((k) => h('div.row', {}, h('div.text', {}, t(k))))),
    section(t('aboutLists')),
    group(...lists.map((l) => h('div.row', {}, h('div.text', {}, h('a', { href: l.home, target: '_blank', rel: 'noreferrer' }, l.name)), h('span.value', {}, l.license)))),
    h('p.note', {}, t('aboutListsSub')),
    h('p.note', {}, h('a', { href: 'https://sponsor.ajay.app', target: '_blank', rel: 'noreferrer', style: 'color:inherit' }, t('aboutSponsors'))),
  ];
}

addEventListener('hashchange', render);
onLanguage(async () => {
  const choosing = document.activeElement?.name === 'language';
  await render();
  if (choosing) document.querySelector('input[name="language"]:checked')?.focus();
});
render().catch(() => main.replaceChildren(h('p.empty', {}, t('errorGeneric'))));
