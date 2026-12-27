import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getLanguage, plural, setLanguage, t } from '../shared/i18n.mjs';
import { describeStep, nameSteps } from '../shared/steps.mjs';
import { TRANSLATIONS } from '../shared/translations.mjs';

const root = path.join(import.meta.dirname, '..');
const sources = ['src', 'src/screens', 'src/windows', 'src/components', 'src/lib', 'src/lib/importers', 'shared', 'electron', 'extension']
  .flatMap((directory) => fs.readdirSync(path.join(root, directory)).map((name) => path.join(directory, name)))
  .filter((file) => /\.(jsx?|mjs|cjs)$/.test(file) && !file.endsWith('translations.mjs'));
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join();

test.afterEach(() => setLanguage('en'));

test('кожен текст у коді має переклад', () => {
  const missing = [];
  for (const file of sources) {
    const code = read(file);
    const calls = [...code.matchAll(/\b(?:t|msg)\('((?:[^'\\]|\\.)*)'/g)].map((match) => match[1]);
    // Розширення надсилає англійський текст, а перекладає його Binder.
    const errors = file.startsWith('extension') ? [...code.matchAll(/'([^'\n]*[a-z][^'\n]* [^'\n]*\.)'/g)].map((match) => match[1]) : [];
    for (const text of [...calls, ...errors]) if (!Object.hasOwn(TRANSLATIONS, text)) missing.push(`${file}: ${text}`);
  }
  assert.deepEqual(missing, []);
});

test('у словнику немає зайвих рядків, а підстановки збігаються', () => {
  const code = sources.map(read).join('\n');
  for (const [text, translated] of Object.entries(TRANSLATIONS)) {
    assert.ok(code.includes(`'${text}'`), `не використовується: ${text}`);
    assert.equal(translated.length, 2, text);
    for (const item of translated) assert.equal(placeholders(item), placeholders(text), item);
  }
});

test('у коді не лишилося неперекладених українських текстів', () => {
  const allowed = /CYRILLIC_ROWS|^\s*\[?'[йфяъґ]|'(дата|час|время|буфер)': |\['(uk|en)'/;
  const found = [];
  for (const file of sources) {
    read(file).split('\n').forEach((line, index) => {
      const code = line.replace(/^\s*(\/\/|\/?\*).*$/, '').replace(/\/\*\*.*?\*\/|(^|\s)\/\/ .*$/, '');
      if (/[а-яіїєґ]/i.test(code) && !allowed.test(code)) found.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test('англійська за замовчуванням, невідома мова її не ламає', () => {
  assert.equal(getLanguage(), 'en');
  assert.equal(t('Settings'), 'Settings');
  setLanguage('uk');
  assert.equal(t('Port {port} is used by another program. Close the second copy of Binder and restart the app.', { port: 5 }).startsWith('Порт 5 зайнятий'), true);
  setLanguage('ru');
  assert.equal(t('Settings'), 'Настройки');
  setLanguage('xx');
  assert.equal(getLanguage(), 'en');
});

test('числа узгоджуються зі словами', () => {
  const forms = (language, word) => {
    setLanguage(language);
    return [1, 2, 5, 11, 21, 264].map((count) => plural(count, word));
  };
  assert.deepEqual(forms('en', 'template'), ['1 template', '2 templates', '5 templates', '11 templates', '21 templates', '264 templates']);
  assert.deepEqual(forms('uk', 'template'), ['1 шаблон', '2 шаблони', '5 шаблонів', '11 шаблонів', '21 шаблон', '264 шаблони']);
  assert.deepEqual(forms('ru', 'run'), ['1 запуск', '2 запуска', '5 запусков', '11 запусков', '21 запуск', '264 запуска']);
});

test('автоматичні назви кроків змінюють мову, власні — ні', () => {
  const steps = [{ type: 'click', targetLabel: 'Send', autoName: true, name: 'Натиснути «Send»' }, { type: 'click', name: 'Моя назва' }];
  assert.deepEqual(nameSteps(steps, []).map((step) => step.name), ['Click “Send”', 'Моя назва']);
  setLanguage('ru');
  assert.equal(describeStep(steps[0]), 'Нажать «Send»');
});
