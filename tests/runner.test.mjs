import assert from 'node:assert/strict';
import test from 'node:test';
import { AutomationRunner, runScript } from '../electron/runner.mjs';

function setup(runStep = async () => ({ output: true }), snippet = { body: 'Hi {{name}}' }) {
  const calls = [];
  const records = [];
  const runner = new AutomationRunner({
    bridge: {
      runStep: (browser, step) => {
        calls.push(step);
        return runStep(step);
      }
    },
    getSnippet: () => snippet,
    readClipboard: () => '',
    writeClipboard: () => undefined
  });
  runner.on('record', (record) => records.push(record));
  const start = (steps, inputs) => runner.start({ id: 'a', name: 'Тест', steps }, inputs);
  return { runner, calls, records, start };
}

test('прочитане значення потрапляє в наступні кроки', async () => {
  const { runner, calls, records, start } = setup(async (step) => ({ output: step.type === 'readElement' ? 'Alex' : true }));
  await start([
    { type: 'readElement', selector: '#a', outputVariable: 'name' },
    { type: 'insertTemplate', selector: '#b', snippetId: 's' }
  ]);
  assert.equal(runner.snapshot().phase, 'completed');
  assert.equal(calls[1].value, 'Hi Alex');
  assert.equal(records.at(-1).status, 'completed');
});

test('ручна перевірка й дозвіл зупиняють виконання', async () => {
  const { runner, calls, start } = setup();
  await start([{ type: 'manual' }, { type: 'click', selector: '#a', dangerous: true }]);
  assert.equal(runner.snapshot().phase, 'manual');
  await runner.control('continue');
  assert.equal(runner.snapshot().phase, 'confirm');
  assert.equal(calls.length, 0);
  await runner.control('continue');
  assert.equal(runner.snapshot().phase, 'completed');
  assert.equal(calls.length, 1);
});

test('помилковий крок можна повторити або пропустити', async () => {
  let broken = true;
  const { runner, start } = setup(async () => {
    if (broken) throw new Error('немає');
    return { output: true };
  });
  await start([{ type: 'click', selector: '#a' }]);
  assert.equal(runner.snapshot().error, 'немає');
  broken = false;
  await runner.control('retry');
  assert.equal(runner.snapshot().phase, 'completed');
});

test('після зупинки наступні кроки не виконуються', async () => {
  let release;
  const { runner, calls, start } = setup(() => new Promise((resolve) => {
    release = resolve;
  }));
  const finished = start([{ type: 'click', selector: '#a' }, { type: 'click', selector: '#b' }]);
  await new Promise((resolve) => setImmediate(resolve));
  runner.control('cancel');
  release({ output: true });
  await finished;
  assert.equal(calls.length, 1);
  assert.equal(runner.snapshot().phase, 'canceled');
});

test('пауза посеред кроку й продовження не дублюють крок', async () => {
  let release;
  const { runner, calls, start } = setup(() => new Promise((resolve) => {
    release = resolve;
  }));
  const finished = start([{ type: 'click', selector: '#a' }]);
  await new Promise((resolve) => setImmediate(resolve));
  runner.control('pause');
  runner.control('continue');
  release({ output: true });
  await finished;
  assert.equal(calls.length, 1);
  assert.equal(runner.snapshot().phase, 'completed');
});

test('незаповнені поля шаблону зупиняють крок', async () => {
  const { runner, calls, start } = setup();
  await start([{ type: 'insertTemplate', selector: '#a', snippetId: 's' }]);
  assert.match(runner.snapshot().error, /name/);
  assert.equal(calls.length, 0);
});

test('код кроку працює зі значеннями, але не має доступу до системи', () => {
  assert.deepEqual(runScript('variables.a += 1; result = variables.a;', { a: 1 }), { output: 2, variables: { a: 2 } });
  assert.throws(() => runScript('result = variables.constructor.constructor("return process")()', {}));
  assert.throws(() => runScript('result = typeof process === "undefined" ? missing : 1', {}));
  assert.throws(() => runScript('while (true) {}', {}, 0.1), /timed out/);
});
