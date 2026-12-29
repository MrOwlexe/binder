import assert from 'node:assert/strict';
import test from 'node:test';
import { hasFormatting, tidySnippet, trimHtml } from '../shared/edges.mjs';
import { renderSnippet } from '../shared/templates.mjs';
import { windowsHtml } from '../electron/richclipboard.mjs';

test('порожні рядки зникають лише з країв', () => {
  const cases = {
    '<br>Hi<br><br>there<br><br>': 'Hi<br><br>there',
    '<p><br></p><p>&nbsp;Hi</p><p><br></p><p>there </p><p><span><br></span></p>': '<p>Hi</p><p><br></p><p>there</p>',
    '<div><div>Hi<br></div><div><br></div></div>': '<div><div>Hi</div></div>',
    '\n<b>Hi</b> you\n': '<b>Hi</b> you',
    '<span>Hi</span><span></span>': '<span>Hi</span>',
    '<ul><li>one</li><li>two</li></ul>': '<ul><li>one</li><li>two</li></ul>',
    '<hr>Hi<hr>': '<hr>Hi<hr>',
    'a &lt; b': 'a &lt; b',
    '<p><br></p>': '',
    '': ''
  };
  for (const [html, expected] of Object.entries(cases)) assert.equal(trimHtml(html), expected, html);
});

test('шаблон зберігається без порожнечі по краях', () => {
  const snippet = { id: '1', body: '\nHi\n\n', content: { plainText: '\nHi\n\n', html: '<br>Hi<br><br>' } };
  assert.deepEqual(tidySnippet(snippet), { id: '1', body: 'Hi', content: { plainText: 'Hi', html: 'Hi' } });
  const clean = { id: '2', body: 'Hi', content: { plainText: 'Hi', html: null } };
  assert.equal(tidySnippet(clean), clean);
});

test('порожнє значення поля не лишає порожнього рядка', () => {
  const snippet = { content: { plainText: 'Hi\n\n{{note}}', html: 'Hi<br><br>{{note}}' } };
  const { text, html } = renderSnippet(snippet, { note: ' ' });
  assert.deepEqual([text, html], ['Hi', 'Hi']);
});

test('форматування — це жирний, списки й посилання, а не обгортки', () => {
  assert.equal(hasFormatting('<div><p><span>Hi</span><br></p></div>'), false);
  assert.equal(hasFormatting('<p><strong>Hi</strong></p>'), true);
  assert.equal(hasFormatting('<ul><li>Hi</li></ul>'), true);
});

test('HTML для буфера Windows не має переносів навколо тексту', () => {
  const data = Buffer.from(windowsHtml('<b>Привіт</b>'));
  const at = (name) => Number(data.toString().match(new RegExp(`${name}:(\\d+)`))[1]);
  assert.equal(data.subarray(at('StartFragment'), at('EndFragment')).toString(), '<b>Привіт</b>');
  assert.equal(data.subarray(at('StartHTML'), at('EndHTML')).toString(), '<html><body><!--StartFragment--><b>Привіт</b><!--EndFragment--></body></html>');
  assert.equal(data.length, at('EndHTML'));
});
