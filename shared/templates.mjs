// Спільна логіка шаблонів: використовується і головним процесом, і інтерфейсом.

import { trimHtml, trimText } from './edges.mjs';
import { t } from './i18n.mjs';

const VARIABLE = /{{\s*([^{}]+?)\s*}}/g;

/** Поля, які Binder заповнює сам, без запитання. */
export const AUTO_VARIABLES = {
  date: 'date',
  time: 'time',
  clipboard: 'clipboard',
  'дата': 'date',
  'час': 'time',
  'время': 'time',
  'буфер': 'clipboard'
};

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function textToHtml(value) {
  return escapeHtml(value ?? '').replace(/\r?\n/g, '<br>');
}

export function extractVariables(text) {
  return [...new Set([...String(text || '').matchAll(VARIABLE)].map((match) => match[1].trim()))];
}

/** Поля шаблону, які має заповнити людина. */
export function manualVariables(text) {
  return extractVariables(text).filter((name) => !AUTO_VARIABLES[name.toLowerCase()]);
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== '';
}

/** Підставляє {{поля}}. Невідомі поля лишаються видимими, щоб їх було легко помітити. */
export function interpolate(value, variables = {}, transform = String) {
  if (typeof value !== 'string') return value;
  return value.replace(VARIABLE, (_match, key) => {
    const name = key.trim();
    const found = Object.hasOwn(variables, name) ? variables[name] : undefined;
    return found === undefined || found === null ? `{{${name}}}` : transform(found);
  });
}

function autoValues(names, { now = new Date(), clipboard = '' } = {}) {
  const pad = (number) => String(number).padStart(2, '0');
  const values = {
    date: `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    clipboard
  };
  return Object.fromEntries(names
    .filter((name) => AUTO_VARIABLES[name.toLowerCase()])
    .map((name) => [name, values[AUTO_VARIABLES[name.toLowerCase()]]]));
}

export function snippetText(snippet) {
  return String(snippet?.content?.plainText || snippet?.body || '');
}

/** Готує шаблон до вставлення: завжди звичайний текст, а HTML — лише якщо є форматування. */
export function renderSnippet(snippet, values = {}, auto = {}) {
  if (!snippet) throw new Error(t('Template not found. Choose another one in the step settings.'));
  const source = snippetText(snippet);
  const names = extractVariables(source);
  const merged = { ...autoValues(names, auto) };
  for (const name of names) {
    const value = hasValue(values[name]) ? values[name] : snippet.defaults?.[name];
    if (hasValue(value)) merged[name] = value;
  }
  return {
    text: trimText(interpolate(source, merged)),
    html: snippet.content?.html ? trimHtml(interpolate(snippet.content.html, merged, textToHtml)) : '',
    missing: names.filter((name) => !Object.hasOwn(merged, name))
  };
}

/** Назва для списку: власна назва або перший змістовний рядок тексту. */
export function snippetTitle(snippet) {
  if (snippet?.title?.trim()) return snippet.title.trim();
  const lines = snippetText(snippet).split('\n').map((line) => line.trim()).filter(Boolean);
  // Привітання («Dear John,») нічого не каже про зміст, тому беремо наступний рядок.
  const meaningful = lines.find((line, index) => !(index < lines.length - 1 && line.length < 40 && /[,!]$/.test(line)));
  return (meaningful || lines[0] || t('Empty template')).slice(0, 90);
}

export function matchesQuery(query, fields) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = fields.filter(Boolean).join('\n').toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** Пошук: спершу збіги за кодом, потім за назвою, потім за текстом. */
export function searchSnippets(snippets, query) {
  const needle = String(query || '').trim().toLowerCase();
  const byTrigger = (a, b) => String(a.trigger || '').localeCompare(String(b.trigger || ''), undefined, { numeric: true });
  if (!needle) return [...snippets].sort(byTrigger);
  const rank = (snippet) => {
    const trigger = String(snippet.trigger || '').toLowerCase();
    if (trigger === needle) return 0;
    if (trigger.startsWith(needle)) return 1;
    if (snippetTitle(snippet).toLowerCase().includes(needle)) return 2;
    return 3;
  };
  return snippets
    .filter((snippet) => matchesQuery(needle, [snippet.trigger, snippet.title, snippet.category, snippetText(snippet), ...(snippet.tags || [])]))
    .sort((a, b) => rank(a) - rank(b) || byTrigger(a, b));
}
