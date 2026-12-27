import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { BrowserBridge, normalizeUrl } from '../electron/bridge.mjs';

const TABS = [
  { id: 1, url: 'https://admin.example/a', active: true, lastAccessed: 5 },
  { id: 2, url: 'https://mail.example/', active: false, lastAccessed: 9 }
];

async function setup(t, { protocol = 2, version = '1.0.0', answer = () => true } = {}) {
  const bridge = new BrowserBridge({ port: 20000 + Math.floor(Math.random() * 5000), version: '1.0.0' });
  await bridge.start();
  assert.equal(bridge.error, null);
  const requests = [];
  const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}`, { origin: 'chrome-extension://test' });
  socket.on('message', (data) => {
    const request = JSON.parse(String(data));
    requests.push(request);
    const result = request.action === 'tabs:list' ? TABS : answer(request);
    socket.send(JSON.stringify({ type: 'response', requestId: request.requestId, ok: true, result }));
  });
  await once(socket, 'open');
  const connected = once(bridge, 'status');
  socket.send(JSON.stringify({ type: 'hello', clientId: 'c', browserId: 'chrome', protocol, version }));
  await connected;
  t.after(() => bridge.stop());
  return { bridge, requests, session: { current: null, sites: {}, tags: {} } };
}

test('крок виконується у вкладці свого сайту', async (t) => {
  const { bridge, requests, session } = await setup(t);
  await bridge.runStep('any', { type: 'click', selector: '#a', site: 'mail.example' }, session);
  assert.deepEqual(requests.filter((request) => request.action !== 'tabs:list').map((request) => [request.action, request.tabId]), [['tabs:activate', 2], ['page:step', 2]]);
});

test('без сайту крок іде в активну вкладку, далі — у поточну', async (t) => {
  const { bridge, requests, session } = await setup(t);
  await bridge.runStep('any', { type: 'click', selector: '#a', tabTag: 'old-tag' }, session);
  await bridge.runStep('any', { type: 'click', selector: '#b' }, session);
  assert.deepEqual(requests.filter((request) => request.action === 'page:step').map((request) => request.tabId), [1, 1]);
  await assert.rejects(bridge.runStep('any', { type: 'click', site: 'none.example' }, session), /none\.example/);
});

test('вже відкритий сайт не відкривається вдруге', async (t) => {
  const { bridge, requests, session } = await setup(t, { answer: () => ({ id: 3, url: 'https://new.example/' }) });
  await bridge.runStep('any', { type: 'openPage', url: 'mail.example', tabMode: 'existing' }, session);
  assert.ok(!requests.some((request) => request.action === 'tabs:open'));
  await bridge.runStep('any', { type: 'openPage', url: 'new.example', tabMode: 'existing' }, session);
  assert.equal(requests.at(-1).payload.url, 'https://new.example/');
  assert.equal(session.current.id, 3);
});

test('нове розширення іншої версії перезавантажується, старе просить оновити', async (t) => {
  const fresh = await setup(t, { version: '0.9.9' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(fresh.requests[0].action, 'bridge:reload');
  const old = await setup(t, { protocol: null, version: '0.7.0' });
  assert.equal(old.bridge.status().browsers[0].outdated, true);
  assert.throws(() => old.bridge.usableClients('any'), /old version/);
});

test('сторонні сайти не можуть під’єднатися, а зайнятий порт не ламає запуск', async (t) => {
  const { bridge } = await setup(t);
  const intruder = new WebSocket(`ws://127.0.0.1:${bridge.port}`, { origin: 'https://evil.example' });
  const [error] = await once(intruder, 'error');
  assert.match(error.message, /401/);
  const second = new BrowserBridge({ port: bridge.port });
  await second.start();
  assert.match(second.status().error, /used by another/);
});

test('адреси перевіряються', () => {
  assert.equal(normalizeUrl('example.com/a'), 'https://example.com/a');
  assert.throws(() => normalizeUrl('file:///c:/x'), /http/);
  assert.throws(() => normalizeUrl(''), /no page address/);
});

test('стара копія розширення з іншої папки помічається, але далі працює', async (t) => {
  const { bridge } = await setup(t, { version: '0.9.9' });
  assert.equal(bridge.status().browsers[0].stale, false);
  const again = new WebSocket(`ws://127.0.0.1:${bridge.port}`, { origin: 'chrome-extension://test' });
  await once(again, 'open');
  const connected = once(bridge, 'status');
  again.send(JSON.stringify({ type: 'hello', clientId: 'c', browserId: 'chrome', protocol: 2, version: '0.9.9' }));
  await connected;
  assert.equal(bridge.status().browsers[0].stale, true);
  assert.equal(bridge.status().browsers[0].connected, true);
});
