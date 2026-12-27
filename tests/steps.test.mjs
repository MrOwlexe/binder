import assert from 'node:assert/strict';
import test from 'node:test';
import { retarget } from '../shared/steps.mjs';

const target = { selector: '#new', targetText: '', targetLabel: 'New', frame: '', site: 'a.com' };

test('новий елемент отримують усі кроки, що показували на старий', () => {
  const steps = [
    { id: '1', type: 'click', selector: '#old' },
    { id: '2', type: 'fill', selector: '#old', frame: '', value: 'x' },
    { id: '3', type: 'click', selector: '#other' },
    { id: '4', type: 'click', selector: '#old', frame: 'https://b.com/' }
  ];
  const next = retarget(steps, '1', target);
  assert.deepEqual(next.map((step) => step.selector), ['#new', '#new', '#other', '#old']);
  assert.equal(next[1].value, 'x');
});

test('порожні кроки не заповнюються разом', () => {
  const next = retarget([{ id: '1', type: 'click' }, { id: '2', type: 'click' }], '1', target);
  assert.deepEqual(next.map((step) => step.selector), ['#new', undefined]);
});
