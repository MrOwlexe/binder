import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { changingAddress, changingPart, idIn, patternText, tagFrom, workTabFrom } from '../shared/addresses.mjs';
import { siteOf } from '../electron/bridge.mjs';
import { WorkTabs } from '../electron/worktabs.mjs';

const PLAYER = 'https://admin.example.com/players/8f3a91c0-77ab-4c1e-9d02-1b2c3d4e5f60';

test('ідентифікатор знаходиться у звичних видах адрес', () => {
  const pattern = (url) => patternText(changingPart(url));
  assert.equal(pattern(PLAYER), 'admin.example.com/players/*');
  assert.equal(pattern(`${PLAYER}?tab=info`), 'admin.example.com/players/*');
  assert.equal(pattern(`${PLAYER}/bonuses/`), 'admin.example.com/players/*/bonuses');
  assert.equal(pattern('https://a.com/v2/players/64ab12cd34/orders/998877'), 'a.com/v2/players/*/orders/998877');
  assert.equal(pattern('https://a.com/#/players/64ab12cd34'), 'a.com/#/players/*');
  assert.equal(pattern('https://a.com/player?id=64ab12cd34&x=1'), 'a.com/player?id=*');
  assert.equal(pattern('a.com/players/*'), 'a.com/players/*');
  assert.equal(changingPart('https://a.com/players/list'), null);
  assert.equal(changingPart('щось'), null);
});

test('інший гравець підходить, інша сторінка — ні', () => {
  const part = changingPart(PLAYER);
  assert.equal(idIn(part, 'https://admin.example.com/players/AbC123xyz'), 'AbC123xyz');
  assert.equal(idIn(part, 'https://admin.example.com/players/AbC123xyz/bonuses?x=1'), 'AbC123xyz');
  assert.equal(idIn(part, 'https://admin.example.com/players'), null);
  assert.equal(idIn(part, 'https://other.example.com/players/AbC123xyz'), null);
  const bonuses = changingPart(`${PLAYER}/bonuses`);
  assert.equal(idIn(bonuses, 'https://admin.example.com/players/AbC123xyz'), null);
  assert.equal(idIn(bonuses, 'https://admin.example.com/players/AbC123xyz/bonuses'), 'AbC123xyz');
});

test('тег береться з назви вкладки, а для гравця — зі сталої частини адреси', () => {
  assert.equal(tagFrom({ title: '(8) Inbox - Mail', url: 'https://mail.example/' }), 'Inbox - Mail');
  assert.equal(tagFrom({ title: 'x'.repeat(80), url: 'https://mail.example/' }).length, 40);
  assert.deepEqual(workTabFrom({ title: 'John Smith', url: PLAYER }), { name: 'Players', url: PLAYER, refresh: 0, changing: true });
  // Документ із власним ID — це одна конкретна сторінка, а не зразок.
  assert.equal(workTabFrom({ title: 'Plan', url: 'https://docs.example/document/d/1a2b3c4d5e/edit' }).changing, false);
  assert.equal(changingAddress({ url: PLAYER, changing: false }), null);
});

function setup(tabs) {
  let time = 1000;
  const list = [{ id: 'list', name: 'List', url: 'https://a.com/list' }, { id: 'p', name: 'Player', url: 'https://a.com/players/11111aa', changing: true }];
  const requests = [];
  const client = { clientId: 'c', browserId: 'chrome' };
  const open = tabs.map(([id, url, lastAccessed]) => ({ id, url, lastAccessed, clientId: 'c' }));
  const bridge = Object.assign(new EventEmitter(), {
    tabs: async () => {
      time += 400;
      return open.map((tab, order) => ({ ...tab, order, site: siteOf(tab.url) }));
    },
    usableClients: () => [client],
    clientFor: () => client,
    request: async (_client, action, { payload } = {}) => {
      requests.push({ action, payload });
      return payload.tabs.map((item) => open.find((tab) => tab.id === item.tabId) || { id: 90, url: item.url });
    }
  });
  return { open, requests, tabs: new WorkTabs({ bridge, list: () => list, now: () => time }) };
}

test('береться гравець, якого відкрили останнім, і запуск тримається його', async () => {
  const { tabs, open } = setup([[1, 'https://a.com/list', 50], [2, 'https://a.com/players/22222bb', 40], [3, 'https://a.com/players/33333cc', 60]]);
  const session = {};
  assert.equal((await tabs.tabFor('p', session)).id, 3);
  assert.equal(tabs.status().p.current, '33333cc');
  // Людина глянула на іншого гравця посеред запуску: автоматизація не перескакує.
  open[1].lastAccessed = 99;
  assert.equal((await tabs.tabFor('p', session)).id, 3);
  assert.equal((await tabs.tabFor('p', {})).id, 2);
});

test('після кліку у списку чекає на нову вкладку, а не бере старого гравця', async () => {
  const { tabs, open } = setup([[1, 'https://a.com/list', 500], [2, 'https://a.com/players/22222bb', 40]]);
  const session = { current: { id: 1, clientId: 'c' }, clickedAt: 600 };
  setTimeout(() => open.push({ id: 4, clientId: 'c', url: 'https://a.com/players/44444dd', lastAccessed: 700 }), 250);
  assert.equal((await tabs.tabFor('p', session)).id, 4);
});

test('невідомий гравець не відкривається навмання', async () => {
  const { tabs, requests } = setup([[1, 'https://a.com/list', 50]]);
  await assert.rejects(tabs.tabFor('p', {}), /Player/);
  await tabs.arrange();
  assert.deepEqual(requests[0].payload.tabs, [{ url: 'https://a.com/list', tabId: 1 }]);
});

test('копіюються лише вкладки, яких ще немає у списку', async () => {
  const { tabs } = setup([[1, 'https://a.com/list', 1], [2, 'https://b.com/', 3], [3, 'https://a.com/players/33333cc', 9], [4, 'https://a.com/players/44444dd', 2], [5, 'https://c.com/', 9]]);
  assert.deepEqual((await tabs.newTabs()).map((tab) => tab.id), [2, 5]);
});
