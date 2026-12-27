import assert from 'node:assert/strict';
import test from 'node:test';
import { TriggerMatcher, triggerKeys, triggerProblem } from '../shared/triggers.mjs';

function matcher(triggers, waitForSpace = false) {
  const result = new TriggerMatcher();
  result.waitForSpace = waitForSpace;
  result.setItems(triggers.map((trigger) => ({ id: trigger, trigger })));
  return result;
}
const type = (target, text) => [...text].map((char) => target.feed(char)).filter(Boolean).map(({ item, erase }) => [item.id, erase]);

test('код спрацьовує на початку, після пробілу й після розділового знака', () => {
  assert.deepEqual(type(matcher(['wt1']), 'wt1'), [['wt1', 3]]);
  assert.deepEqual(type(matcher(['wt1']), 'hello wt1'), [['wt1', 3]]);
  assert.deepEqual(type(matcher(['wt1']), '(wt1'), [['wt1', 3]]);
});

test('код не спрацьовує посеред слова', () => {
  assert.deepEqual(type(matcher(['wt1']), 'swt1'), []);
});

test('код зі знаком на початку спрацьовує будь-де', () => {
  assert.deepEqual(type(matcher([';hi']), 'word;hi'), [[';hi', 3]]);
});

test('Backspace і перехід курсора враховуються', () => {
  const target = matcher(['wt1']);
  type(target, 'wt2');
  target.backspace();
  assert.deepEqual(type(target, '1'), [['wt1', 3]]);
  type(target, 'wt');
  target.reset();
  assert.deepEqual(type(target, '1'), []);
});

test('у режимі «після пробілу» стирається і сам пробіл', () => {
  const target = matcher(['wt1', 'wt10'], true);
  assert.deepEqual(type(target, 'wt10'), []);
  assert.deepEqual(type(target, ' '), [['wt10', 5]]);
});

test('кириличний код відповідає тим самим клавішам', () => {
  assert.equal(triggerKeys('Привіт'), 'ghbdsn');
  assert.deepEqual(type(matcher([';дата']), ';lfnf'), [[';дата', 5]]);
});

test('конфлікти кодів пояснюються', () => {
  const items = [{ id: 'a', trigger: 'w3' }, { id: 'b', trigger: 'long1' }];
  assert.equal(triggerProblem('W3', 'x', items).level, 'error');
  assert.equal(triggerProblem('w30', 'x', items).level, 'warning');
  assert.equal(triggerProblem('long', 'x', items).level, 'warning');
  assert.equal(triggerProblem('w3', 'a', items), null);
  assert.equal(triggerProblem('', 'x', items).level, 'info');
});
