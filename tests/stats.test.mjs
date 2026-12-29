import assert from 'node:assert/strict';
import test from 'node:test';
import { setLanguage } from '../shared/i18n.mjs';
import { countAutomation, countTemplate, dayKey, duration, lastDays, summarize } from '../shared/stats.mjs';

const today = new Date(2026, 11, 29, 15);
const ago = (days) => new Date(2026, 11, 29 - days, 23, 50);

test.afterEach(() => setLanguage('en'));

test('200 символів — це хвилина середньої людини, код віднімається', () => {
  const stats = countTemplate({}, 'a', { length: 204, typed: 4 }, today);
  assert.equal(summarize(stats, { today }).saved, 60);
  assert.equal(summarize(stats, { today, speed: 80 }).saved, 30);
  // Код довший за шаблон: час не стає від’ємним.
  assert.equal(summarize(countTemplate({}, 'b', { length: 2, typed: 6 }, today), { today }).saved, 0);
});

test('автоматизація рахує кліки й текст мінус власну роботу', () => {
  const stats = countAutomation({}, 'a', { chars: 220, typed: 20, manual: 20, worked: 5 }, today);
  assert.equal(summarize(stats, { today }).saved, 75);
  const slow = countAutomation(stats, 'a', { chars: 0, manual: 3, worked: 500 }, today);
  assert.equal(summarize(slow, { today }).saved, 75, 'повільний сайт не з’їдає збереженого');
  assert.equal(slow.automations.a, 2);
});

test('періоди рахуються за днями людини', () => {
  let stats = {};
  for (const days of [0, 6, 7, 40]) stats = countTemplate(stats, 'a', { length: 200 }, ago(days));
  const count = (days) => summarize(stats, { days, today }).templates;
  assert.deepEqual([count(1), count(7), count(30), count(0)], [1, 2, 3, 4]);
  assert.equal(stats.since, '2026-12-29');
  assert.equal(dayKey(ago(0)), '2026-12-29');
  const days = lastDays(stats, 14, { today });
  assert.equal(days.length, 14);
  assert.deepEqual(days.map((day) => day.templates), [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1]);
});

test('у статистиці немає текстів', () => {
  const stats = countAutomation(countTemplate({}, 'id-1', { length: 50 }, today), 'id-2', { chars: 5, manual: 3, worked: 1 }, today);
  assert.match(JSON.stringify(stats), /^[\w\s{}":,.-]*$/);
});

test('тривалість читається мовою програми', () => {
  assert.deepEqual([12, 59.6, 600, 3600, 8040].map(duration), ['12 s', '1 min', '10 min', '1 h', '2 h 14 min']);
  setLanguage('uk');
  assert.equal(duration(8040), '2 год 14 хв');
});
