/** Textes utilisés hors de l'interface : notifications et sélecteur d'éléments. */
import { loadTranslator, resolveLanguage } from '../core/i18n.js';
import { settings } from './store.js';

let cached = { lang: '', t: null };

export async function text() {
  const lang = resolveLanguage((await settings()).language, chrome.i18n.getUILanguage());
  if (cached.lang !== lang) cached = { lang, t: await loadTranslator(lang) };
  return cached.t;
}
