import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { Updater } from '../electron/updater.mjs';

function setup({ available = true, fail = '', enabled = true } = {}) {
  const calls = [];
  const busy = { value: false };
  const autoUpdater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => {
      if (fail === 'check') throw new Error('offline');
      return { isUpdateAvailable: available, updateInfo: { version: '9.0.0' } };
    },
    downloadUpdate: async () => {
      calls.push('download');
      if (fail === 'download') throw new Error('offline');
      autoUpdater.emit('download-progress', { percent: 41.6 });
    },
    quitAndInstall: (...options) => calls.push(['install', ...options])
  });
  return { updater: new Updater({ autoUpdater, enabled, isBusy: () => busy.value }), calls, busy, autoUpdater };
}

test.beforeEach((t) => t.mock.method(console, 'error', () => undefined));

test('знаходить нову версію, але без кнопки нічого не завантажує', async () => {
  const { updater, calls, autoUpdater } = setup();
  await updater.check({ quiet: true });
  assert.equal(updater.state.phase, 'available');
  assert.equal(updater.state.version, '9.0.0');
  assert.equal(autoUpdater.autoDownload, false);
  assert.deepEqual(calls, []);
  await updater.install();
  assert.equal(updater.state.percent, 42);
  assert.deepEqual(calls, ['download', ['install', true, true]]);
});

test('без інтернету розклад мовчить, а кнопка пояснює', async () => {
  const { updater } = setup({ fail: 'check' });
  await updater.check({ quiet: true });
  assert.equal(updater.state.phase, 'idle');
  await updater.check();
  assert.equal(updater.state.phase, 'error');
  assert.match(updater.state.error, /internet/);
});

test('невдале завантаження можна повторити', async () => {
  const { updater } = setup({ fail: 'download' });
  await updater.check();
  await assert.rejects(updater.install(), /download/);
  assert.equal(updater.state.phase, 'available');
});

test('автоматизацію не перериває', async () => {
  const { updater, calls, busy } = setup();
  await updater.check();
  busy.value = true;
  await assert.rejects(updater.install(), /running/);
  assert.deepEqual(calls, []);
});

test('найновіша версія та версія для розробки', async () => {
  const latest = setup({ available: false }).updater;
  await latest.check();
  assert.equal(latest.state.phase, 'latest');
  await assert.rejects(setup({ enabled: false }).updater.check(), /installed/);
});
