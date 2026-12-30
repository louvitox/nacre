/** Toutes les traductions, chargées à la fabrication et par les tests. La liste des langues est dans core/i18n.js. */
import { FALLBACK, LANGUAGES } from '../core/i18n.js';

export const LOCALES = Object.fromEntries(await Promise.all(Object.keys(LANGUAGES).map(async (l) => [l, (await import(`./${l}.js`)).default])));

/** Écarts avec la langue de référence : textes absents, en trop, vides, ou variables différentes. */
export function problems(locales = LOCALES) {
  const vars = (s) => [...new Set(s.match(/\$\d/g) ?? [])].sort().join();
  const ref = locales[FALLBACK];
  const out = [];
  for (const [lang, texts] of Object.entries(locales)) {
    for (const k of Object.keys(ref)) {
      if (!texts[k]?.trim()) out.push(`${lang}.${k} : texte manquant`);
      else if (vars(texts[k]) !== vars(ref[k])) out.push(`${lang}.${k} : variables différentes`);
    }
    for (const k of Object.keys(texts)) if (!Object.hasOwn(ref, k)) out.push(`${lang}.${k} : clé inconnue`);
  }
  return out;
}
