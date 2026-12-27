import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { siteOf } from '../electron/bridge.mjs';
import { WorkTabs } from '../electron/worktabs.mjs';

const LIST = [
  { id: 'a', name: 'Admin', url: 'admin.example/users', refresh: 1 },
  { id: 'm', name: 'Mail', url: 'https://mail.example/', refresh: 0 },
  { id: 'b', name: 'Admin 2', url: 'https://admin.example/bonus' }
];

function setup(urls, { list = LIST, busy = () => false } = {}) {
  let next = 100;
  let time = 0;
  const open = urls.map((url, index) => ({ id: index + 1, clientId: 'c', url }));
  const requests = [];
  const answers = { reload: { busy: false } };
  const client = { clientId: 'c', browserId: 'chrome' };
  const bridge = Object.assign(new EventEmitter(), {
    tabs: async () => open.map((tab) => ({ ...tab, site: siteOf(tab.url) })),
    usableClients: () => [client],
    clientFor: () => client,
    request: async (_client, action, { tabId, payload } = {}) => {
      requests.push({ action, tabId, payload });
      if (action === 'tabs:reload') return answers.reload;
      if (action !== 'tabs:arrange') return true;
      return payload.tabs.map((item) => {
        const known = open.find((tab) => tab.id === item.tabId);
        if (known) return known;
        next += 1;
        open.push({ id: next, clientId: 'c', url: item.url });
        return { id: next, url: item.url };
      });
    }
  });
  const tabs = new WorkTabs({ bridge, list: () => list, isBusy: () => busy(), now: () => time });
  return { tabs, open, requests, answers, wait: (ms) => { time += ms; return tabs.tick(); } };
}

test('дві вкладки одного сайту не плутаються', async () => {
  const { tabs } = setup(['https://admin.example/bonus', 'https://admin.example/other', 'https://admin.example/users']);
  const found = await tabs.locate();
  assert.deepEqual([...found].map(([id, tab]) => [id, tab.id]).sort(), [['a', 3], ['b', 1]]);
});

test('чужа сторінка того самого сайту не стає робочою вкладкою', async () => {
  const { tabs } = setup(['https://admin.example/other', 'https://mail.example/inbox/5']);
  const found = await tabs.locate();
  assert.deepEqual([...found.keys()], ['m']);
});

test('порядок відповідає номерам, бракує лише відсутніх', async () => {
  const { tabs, requests } = setup(['https://mail.example/inbox']);
  await tabs.arrange();
  assert.deepEqual(requests[0].payload.tabs, [
    { url: 'https://admin.example/users', tabId: null },
    { url: 'https://mail.example/', tabId: 1 },
    { url: 'https://admin.example/bonus', tabId: null }
  ]);
  await tabs.arrange();
  assert.ok(requests[1].payload.tabs.every((tab) => tab.tabId));
  assert.equal(tabs.status().a.open, true);
});

test('вкладка лишається своєю, навіть коли перейшла на інший сайт', async () => {
  const { tabs, open } = setup(['https://mail.example/']);
  await tabs.locate();
  open[0].url = 'https://login.example/';
  assert.equal((await tabs.locate()).get('m')?.id, 1);
  assert.equal(tabs.idOf('c', 1), 'm');
  // Після перезапуску вкладка впізнається за останньою адресою, а чужа з тим самим номером — ні.
  tabs.forget('c');
  open[0].id = 77;
  open.push({ id: 1, clientId: 'c', url: 'https://x.example/' });
  assert.equal((await tabs.locate()).get('m')?.id, 77);
  tabs.forget('c');
  open.splice(0, 1);
  assert.equal((await tabs.locate()).has('m'), false);
  assert.equal(tabs.status().m.open, false);
});

test('закрита вкладка відкривається знову для кроку, невідома — ні', async () => {
  const { tabs } = setup([]);
  assert.ok((await tabs.tabFor('m')).id);
  await assert.rejects(tabs.tabFor('zzz'), /no longer/);
});

test('оновлюється лише вибрана вкладка й лише за розкладом', async () => {
  let busy = false;
  const { requests, answers, tabs, wait } = setup(['https://admin.example/users', 'https://mail.example/'], { busy: () => busy });
  const reloads = () => requests.filter((request) => request.action === 'tabs:reload').map((request) => request.tabId);
  await wait(0);
  await wait(59000);
  assert.deepEqual(reloads(), []);
  busy = true;
  await wait(1000);
  assert.deepEqual(reloads(), [], 'автоматизація не переривається');
  busy = false;
  await wait(1000);
  assert.deepEqual(reloads(), [1]);
  await wait(30000);
  assert.deepEqual(reloads(), [1]);
  answers.reload = { busy: true };
  await wait(30000);
  assert.equal(tabs.status().a.waiting, true);
  answers.reload = { busy: false };
  await wait(5000);
  assert.deepEqual(reloads(), [1, 1, 1]);
  assert.equal(tabs.status().a.waiting, false);
});

test('недописана адреса не заважає іншим вкладкам', async () => {
  const { tabs } = setup(['https://mail.example/'], { list: [{ id: 'x', name: '', url: '' }, LIST[1]] });
  assert.equal((await tabs.locate()).get('m').id, 1);
});
