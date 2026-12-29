// Порожнеча на початку й у кінці шаблону. Без DOM, бо потрібна і головному процесу.

const TOKENS = /<!--[\s\S]*?-->|<[^>]+>|[^<]+|</g;
const BLANK_START = /^(?:\s|&nbsp;|&#160;|&#xa0;|\u200b)+/i;
const BLANK_END = /(?:\s|&nbsp;|&#160;|&#xa0;|\u200b)+$/i;
// Лише ці теги — обгортка. Таблиці, лінії та картинки видно і без тексту.
const WRAPPER = /^<\/?(?:a|b|blockquote|code|del|div|em|h[1-6]|i|ins|li|ol|p|pre|s|span|strike|strong|sub|sup|u|ul)\b/i;
const FORMATTING = /<(?:a|b|blockquote|code|del|em|h[1-6]|hr|i|img|ins|ol|pre|s|strike|strong|sub|sup|table|u|ul)\b/i;
const tagName = (tag) => tag.match(/^<\/?([a-z0-9]+)/i)?.[1].toLowerCase();

/** Прибирає пари тегів, усередині яких нічого не лишилося. */
function dropEmptyPairs(tags) {
  const kept = [];
  for (const tag of tags) {
    const last = kept.at(-1);
    if (tag.startsWith('</') && last && !last.startsWith('</') && tagName(last) === tagName(tag)) kept.pop();
    else kept.push(tag);
  }
  return kept;
}

function trimSide(tokens, blank, fromEnd) {
  const rest = [...tokens];
  const tags = [];
  while (rest.length) {
    const token = fromEnd ? rest.pop() : rest.shift();
    if (/^<br\b/i.test(token) || token.startsWith('<!--')) continue;
    if (WRAPPER.test(token)) {
      tags.push(token);
      continue;
    }
    const text = token.startsWith('<') ? token : token.replace(blank, '');
    if (!text) continue;
    if (fromEnd) rest.push(text);
    else rest.unshift(text);
    break;
  }
  return fromEnd ? [...rest, ...dropEmptyPairs(tags.reverse())] : [...dropEmptyPairs(tags), ...rest];
}

export function trimText(value) {
  return String(value ?? '').replace(/^[\s\u200b]+|[\s\u200b]+$/g, '');
}

/** Прибирає порожні рядки й пробіли з країв HTML. Порожні рядки всередині лишаються. */
export function trimHtml(value) {
  if (!value) return '';
  const tokens = String(value).match(TOKENS) || [];
  return trimSide(trimSide(tokens, BLANK_START, false), BLANK_END, true).join('');
}

/** Чи є в HTML щось, чого не передасть звичайний текст: жирний, список, посилання. */
export const hasFormatting = (html) => FORMATTING.test(html || '');

/** Шаблон без порожнечі по краях. Якщо прибирати нічого, повертає той самий об’єкт. */
export function tidySnippet(snippet) {
  const next = { ...snippet };
  let changed = false;
  const set = (target, key, trim) => {
    if (typeof target[key] !== 'string' || !target[key]) return;
    const value = trim(target[key]);
    if (value !== target[key]) changed = true;
    target[key] = value;
  };
  set(next, 'body', trimText);
  if (next.content) {
    next.content = { ...next.content };
    set(next.content, 'plainText', trimText);
    set(next.content, 'html', trimHtml);
  }
  return changed ? next : snippet;
}
