// Мова програми. Спільна для головного процесу й вікон; без перекладу лишається англійський текст.
import { COUNTED, TRANSLATIONS } from './translations.mjs';

export const LANGUAGES = [['en', 'English'], ['uk', 'Українська'], ['ru', 'Русский']];
export const DEFAULT_LANGUAGE = 'en';
export const LOCALES = { en: 'en-GB', uk: 'uk-UA', ru: 'ru-RU' };

let language = DEFAULT_LANGUAGE;
const listeners = new Set();

export const getLanguage = () => language;

export function setLanguage(next) {
  const known = LANGUAGES.some(([code]) => code === next) ? next : DEFAULT_LANGUAGE;
  if (known === language) return;
  language = known;
  listeners.forEach((listener) => listener());
}

export function onLanguage(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Позначає текст для перекладу там, де мова ще невідома: переклад робить t() під час показу. */
export const msg = (text) => text;

/** Перекладає текст і підставляє значення замість {назв}. */
export function t(text, values = {}) {
  const index = { uk: 0, ru: 1 }[language];
  const translated = TRANSLATIONS[text]?.[index] ?? text;
  return translated.replace(/\{(\w+)\}/g, (match, name) => (Object.hasOwn(values, name) ? String(values[name]) : match));
}

/** plural(5, 'template') → «5 templates», «5 шаблонів», «5 шаблонов». */
export function plural(count, word) {
  const forms = COUNTED[word][language];
  return `${count} ${forms[new Intl.PluralRules(language).select(count)] || forms.other || forms.many}`;
}

export const quoted = (text) => (language === 'en' ? `“${text}”` : `«${text}»`);
