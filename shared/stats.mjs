// Скільки разів Binder допоміг і скільки часу це зберегло. Зберігаються лише числа, самі тексти — ніколи.
import { t } from './i18n.mjs';

/** Слів за хвилину. 40 — звичайна швидкість дорослої людини за клавіатурою. */
export const TYPING_SPEEDS = [25, 40, 60, 80];
export const AVERAGE_SPEED = 40;
const CHARS_PER_WORD = 5;

/** Скільки секунд людина витрачає на дію вручну: знайти, навести мишку, натиснути. */
const BY_HAND = { openPage: 5, reloadPage: 2, click: 3, fill: 2, insertTemplate: 2, pressKey: 1, readElement: 5, readSelection: 3, copyToClipboard: 2 };
export const secondsByHand = (type) => BY_HAND[type] || 0;

const charsPerSecond = (speed) => (speed * CHARS_PER_WORD) / 60;
export const typingSeconds = (chars, speed = AVERAGE_SPEED) => chars / charsPerSecond(speed);

/** Дата людини, а не за Гринвічем: «2026-12-29». */
export function dayKey(date = new Date()) {
  const two = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const EMPTY = { templates: 0, automations: 0, chars: 0, seconds: 0 };

function add(stats, kind, id, { chars, seconds }, date) {
  const key = dayKey(date);
  const day = { ...EMPTY, ...stats.days?.[key] };
  const uses = stats[kind] || {};
  return {
    ...stats,
    since: stats.since || key,
    days: { ...stats.days, [key]: { ...day, [kind]: day[kind] + 1, chars: day.chars + chars, seconds: Math.round((day.seconds + seconds) * 10) / 10 } },
    [kind]: { ...uses, [id]: (uses[id] || 0) + 1 }
  };
}

/** Вставлений шаблон: length — увесь текст, typed — скільки символів людина набрала сама (код і поля). */
export function countTemplate(stats, id, { length, typed = 0 }, date) {
  return add(stats, 'templates', id, { chars: Math.max(0, length - typed), seconds: 0 }, date);
}

/** Завершена автоматизація: chars — набраний нею текст, manual — секунди на кліки вручну, worked — скільки працювала вона. */
export function countAutomation(stats, id, { chars, manual, worked, typed = 0 }, date) {
  const text = Math.max(0, chars - typed);
  // Повільний сайт не має забирати час, збережений в іншому місці.
  const spent = Math.min(worked, manual + typingSeconds(text));
  return add(stats, 'automations', id, { chars: text, seconds: manual - spent }, date);
}

export const savedSeconds = (day, speed) => Math.max(0, typingSeconds(day?.chars || 0, speed) + (day?.seconds || 0));

/** Підсумок за останні days днів разом із сьогоднішнім; без days — за весь час. */
export function summarize(stats, { days, speed = AVERAGE_SPEED, today = new Date() } = {}) {
  const from = days ? dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days + 1)) : '';
  const total = { templates: 0, automations: 0, saved: 0 };
  for (const [key, day] of Object.entries(stats?.days || {})) {
    if (key < from) continue;
    total.templates += day.templates;
    total.automations += day.automations;
    total.saved += savedSeconds(day, speed);
  }
  return total;
}

/** Останні count днів для графіка, порожні теж. */
export function lastDays(stats, count, { speed = AVERAGE_SPEED, today = new Date() } = {}) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - count + 1 + index);
    const day = stats?.days?.[dayKey(date)];
    return { date, saved: savedSeconds(day, speed), templates: day?.templates || 0, automations: day?.automations || 0 };
  });
}

/** «2 h 14 min». Менше хвилини показуємо в секундах, щоб перший шаблон уже щось змінив. */
export function duration(seconds) {
  if (seconds < 59.5) return t('{seconds} s', { seconds: Math.round(seconds) });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('{minutes} min', { minutes });
  const rest = minutes % 60;
  return rest ? t('{hours} h {minutes} min', { hours: Math.floor(minutes / 60), minutes: rest }) : t('{hours} h', { hours: minutes / 60 });
}

