/**
 * Langues. `chrome.i18n` suit toujours le navigateur et n'accepte aucun choix : l'extension charge donc
 * elle-même les textes de `_locales/`, produits à partir de `src/locales/`.
 *
 * Ajouter une langue : créer `src/locales/<code>.js`, puis l'ajouter ici. La fabrication refuse une
 * langue incomplète.
 */
export const LANGUAGES = { fr: 'Français', en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano' };
export const FALLBACK = 'en';

const base = (tag) => String(tag ?? '').toLowerCase().split(/[-_]/)[0];
export const isAvailable = (tag) => Object.hasOwn(LANGUAGES, base(tag));

/** Langue à employer : choix manuel, sinon navigateur, sinon anglais. */
export function resolveLanguage(preference, browser) {
  if (Object.hasOwn(LANGUAGES, preference)) return preference;
  return isAvailable(browser) ? base(browser) : FALLBACK;
}

/** Format des nombres et des dates : garde la variante régionale (de-CH, en-GB…) si la langue est la même. */
export const formatLocale = (lang, browser) => (base(browser) === lang ? browser : lang);

/** @returns {{(key: string, ...subs: any[]): string, count: Function}} */
export function translator(messages, lang) {
  const plural = new Intl.PluralRules(lang);
  const t = (key, ...subs) => {
    const text = messages[key]?.message;
    return text === undefined ? key : text.replace(/\$(\d)/g, (_, i) => String(subs[i - 1] ?? ''));
  };
  /** Accord en nombre : `cleOne` si la langue le demande, sinon `cle`. `shown` = nombre déjà mis en forme. */
  t.count = (key, n, shown = n) => t(plural.select(n) === 'one' && messages[`${key}One`] ? `${key}One` : key, shown);
  return t;
}

export async function loadTranslator(lang) {
  const res = await fetch(chrome.runtime.getURL(`_locales/${lang}/messages.json`));
  return translator(await res.json(), lang);
}
