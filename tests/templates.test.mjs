import assert from 'node:assert/strict';
import test from 'node:test';
import { manualVariables, renderSnippet, searchSnippets, snippetTitle } from '../shared/templates.mjs';

test('введені значення важливіші за збережені', () => {
  const snippet = { body: 'Hi {{name}}, {{sender}}', defaults: { name: 'Default', sender: 'Support' } };
  assert.deepEqual(renderSnippet(snippet, { name: 'Alex' }), { text: 'Hi Alex, Support', html: '', missing: [] });
});

test('незаповнені поля лишаються видимими', () => {
  const result = renderSnippet({ body: 'Код {{промокод}}' });
  assert.equal(result.text, 'Код {{промокод}}');
  assert.deepEqual(result.missing, ['промокод']);
});

test('дата, час і буфер підставляються самі', () => {
  const now = new Date(2026, 2, 5, 9, 7);
  assert.equal(renderSnippet({ body: '{{дата}} {{Час}} {{буфер}}' }, {}, { now, clipboard: 'x' }).text, '05.03.2026 09:07 x');
  assert.deepEqual(manualVariables('{{дата}} {{ім’я}}'), ['ім’я']);
});

test('значення в HTML екрануються', () => {
  const snippet = { content: { html: '<p><b>{{name}}</b></p>', plainText: '{{name}}' } };
  assert.equal(renderSnippet(snippet, { name: '<i>a</i>\nb' }).html, '<p><b>&lt;i&gt;a&lt;/i&gt;<br>b</b></p>');
});

test('шаблон без назви називається за змістом, а не за привітанням', () => {
  assert.equal(snippetTitle({ body: 'Dear John,\n\nYour bonus is ready.' }), 'Your bonus is ready.');
  assert.equal(snippetTitle({ title: 'Моя назва', body: 'x' }), 'Моя назва');
  assert.equal(snippetTitle({ body: '' }), 'Empty template');
});

test('пошук ставить збіг за кодом першим', () => {
  const snippets = [{ id: 1, trigger: 'zz1', body: 'about wt1' }, { id: 2, trigger: 'wt10', body: '' }, { id: 3, trigger: 'wt1', body: '' }];
  assert.deepEqual(searchSnippets(snippets, 'wt1').map((item) => item.id), [3, 2, 1]);
});
