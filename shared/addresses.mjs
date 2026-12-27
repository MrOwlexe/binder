// Адреси, у яких щоразу інший ідентифікатор: …/players/8f3a91c0 — та сама сторінка, інший гравець.

const PEOPLE = /^(players?|users?|customers?|clients?|accounts?|members?|profiles?)$/i;
const looksLikeId = (part) => part === '*' || (part.length >= 5 && /\d/.test(part) && /^[\w.~%-]+$/.test(part)) || /^\d+$/.test(part);
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Ділить адресу на сталу частину, ідентифікатор і те, що після нього. null — ідентифікатора немає. */
export function changingPart(url) {
  let parsed;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
  const start = parsed.origin.length;
  const tokens = [];
  for (const match of parsed.href.slice(start).matchAll(/([/?#&=])([^/?#&=]*)/g)) {
    tokens.push({ sign: match[1], text: match[2], at: start + match.index + 1 });
  }
  const before = (index) => tokens[index - 1]?.text || '';
  const ids = tokens.map((token, index) => ({ ...token, group: before(index) })).filter((token) => looksLikeId(token.text));
  const chosen = ids.find((token) => token.text === '*')
    || ids.find((token) => token.sign === '/' && PEOPLE.test(token.group))
    || ids.findLast((token) => token.sign === '/')
    || ids.filter((token) => token.sign === '=').sort((left, right) => right.text.length - left.text.length)[0];
  if (!chosen) return null;
  const rest = parsed.href.slice(chosen.at + chosen.text.length);
  return {
    prefix: parsed.href.slice(0, chosen.at),
    id: chosen.text,
    // Параметри після ідентифікатора не важливі, а підсторінка (…/bonuses) важлива.
    suffix: rest.split(chosen.sign === '=' ? /[&#]/ : /[?#]/)[0].replace(/\/$/, ''),
    group: chosen.group,
    people: PEOPLE.test(chosen.group)
  };
}

/** Опис адреси, що змінюється, або null, якщо вкладка звичайна. */
export function changingAddress(item) {
  const part = changingPart(String(item.url || '').trim());
  return part && (item.changing || part.id === '*') ? part : null;
}

/** Ідентифікатор з адреси, якщо вона підходить під зразок, інакше null. */
export function idIn(part, url) {
  const match = new RegExp(`^${escape(part.prefix)}([^/?#&=]+)${escape(part.suffix)}(?=[/?#&]|$)`, 'i').exec(url);
  return match && match[1] !== '*' ? match[1] : null;
}

export const patternText = (part) => `${part.prefix}*${part.suffix}`.replace(/^https?:\/\/(www\.)?/, '');

/** Тег із назви на вкладці: без лічильника непрочитаного «(8)» і не надто довгий. */
export function tagFrom(tab) {
  const part = changingPart(tab.url);
  if (part?.people) return part.group[0].toUpperCase() + part.group.slice(1);
  const title = String(tab.title || '').replace(/^\(\d+\+?\)\s*/, '').replace(/\s+/g, ' ').trim();
  if (!title) return '';
  return title.length > 40 ? `${title.slice(0, 39).trimEnd()}…` : title;
}

/** Нова робоча вкладка з тієї, що відкрита в браузері. */
export const workTabFrom = (tab) => ({ name: tagFrom(tab), url: tab.url, refresh: 0, changing: Boolean(changingPart(tab.url)?.people) });
