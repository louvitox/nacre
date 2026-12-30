/** Écran affiché à la place d'une page dangereuse. L'adresse vient du service worker, jamais de l'URL. */
import { call, h, icon, onLanguage, t } from './kit.js';

onLanguage(() => location.reload());

const main = document.querySelector('main');
const page = await call('threat').catch(() => null);

if (!page) {
  main.replaceChildren(h('h1', {}, t('warnGone')));
} else {
  const host = new URL(page.url).hostname;
  const kind = page.threat ? 'Threat' : 'Ad';
  const back = () => { if (history.length > 1) history.back(); else window.close(); };
  document.title = t(`warn${kind}Title`);
  main.replaceChildren(
    h('div.sign', {}, icon('warn')),
    h('h1', {}, t(`warn${kind}Title`)),
    h('p', {}, t(`warn${kind}Body`, host)),
    h('div.acts', {},
      h('button.btn.primary', { type: 'button', autofocus: true, onclick: back }, t('warnBack')),
      h('button.btn', { type: 'button', onclick: () => call('proceed') }, t('warnGo'))),
    h('small', {}, t('warnSession')));
}
