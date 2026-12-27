// Коди порівнюються за фізичними клавішами, тому працюють у будь-якій розкладці.

import { t } from './i18n.mjs';

const CYRILLIC_ROWS = [
  ['йцукенгшщзхї', "qwertyuiop[]"],
  ['фівапролджє', "asdfghjkl;'"],
  ['ячсмитьбю', 'zxcvbnm,.'],
  ['ъыэё', "]s'`"],
  ['ґ', '\\']
];

const TO_KEY = Object.fromEntries(CYRILLIC_ROWS.flatMap(([from, to]) => [...from].map((char, index) => [char, to[index]])));

export function triggerKeys(trigger) {
  return [...String(trigger || '').trim().toLowerCase()].map((char) => TO_KEY[char] || char).join('');
}

const isWordChar = (char) => Boolean(char) && /[\p{L}\p{N}]/u.test(char);

/** Стежить за набраними символами й знаходить код, що щойно завершився. */
export class TriggerMatcher {
  constructor() {
    this.buffer = '';
    this.items = [];
    this.waitForSpace = false;
  }

  setItems(items) {
    this.items = items
      .map((item) => ({ ...item, keys: triggerKeys(item.trigger), needsBoundary: isWordChar(String(item.trigger || '').trim()[0]) }))
      .filter((item) => item.keys)
      .sort((left, right) => right.keys.length - left.keys.length);
  }

  reset() {
    this.buffer = '';
  }

  backspace() {
    this.buffer = this.buffer.slice(0, -1);
  }

  /** Повертає { item, erase }, де erase — скільки символів стерти перед вставленням. */
  feed(char) {
    this.buffer = `${this.buffer}${char.toLowerCase()}`.slice(-100);
    let typed = this.buffer;
    if (this.waitForSpace) {
      if (char !== ' ') return null;
      typed = typed.slice(0, -1);
    }
    const item = this.items.find(({ keys, needsBoundary }) => typed.endsWith(keys)
      && !(needsBoundary && isWordChar(typed[typed.length - keys.length - 1])));
    if (!item) return null;
    this.reset();
    return { item, erase: item.keys.length + (this.waitForSpace ? 1 : 0) };
  }
}

/** Пояснює, чому код не спрацює або заважатиме іншим. */
export function triggerProblem(trigger, ownId, items) {
  const keys = triggerKeys(trigger);
  if (!keys) return { level: 'info', text: t('Without a code, this template can only be found with quick search.') };
  if (/\s/.test(keys)) return { level: 'error', text: t('A code cannot contain spaces.') };
  const others = items.filter((item) => item.id !== ownId && triggerKeys(item.trigger));
  const same = others.find((item) => triggerKeys(item.trigger) === keys);
  if (same) return { level: 'error', text: t('The code “{code}” is already taken. Choose another one.', { code: same.trigger }) };
  const shorter = others.find((item) => keys.startsWith(triggerKeys(item.trigger)));
  if (shorter) return { level: 'warning', text: t('The shorter code “{code}” will fire first. Change one of them.', { code: shorter.trigger }) };
  const longer = others.find((item) => triggerKeys(item.trigger).startsWith(keys));
  if (longer) return { level: 'warning', text: t('This code will fire before you finish typing “{code}”.', { code: longer.trigger }) };
  if (keys.length < 2) return { level: 'warning', text: t('A one-character code will fire by accident.') };
  return null;
}
