import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { dailyBackup, JsonFile } from '../electron/store.mjs';

const directory = () => fs.mkdtemp(path.join(os.tmpdir(), 'binder-store-'));

test('пошкоджений файл замінюється запасною копією, а не стирається', async () => {
  const file = path.join(await directory(), 'snippets.json');
  const store = new JsonFile(file, []);
  await store.save([{ id: 1 }]);
  await store.save([{ id: 2 }]);
  await fs.writeFile(file, '[{"id":');

  const next = new JsonFile(file, []);
  assert.deepEqual(await next.load(), [{ id: 1 }]);
  assert.equal(next.recovered, true);
  assert.ok((await fs.readdir(path.dirname(file))).some((name) => name.includes('.broken-')));
});

test('одночасні збереження завершуються останнім станом', async () => {
  const file = path.join(await directory(), 'a.json');
  const store = new JsonFile(file, []);
  await Promise.all([1, 2, 3, 4].map((id) => store.save([{ id }])));
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), [{ id: 4 }]);
});

test('щоденні копії старіші за межу видаляються', async () => {
  const root = await directory();
  const file = path.join(root, 'a.json');
  await fs.writeFile(file, '[]');
  for (const today of ['2026-01-01', '2026-01-02', '2026-01-03']) await dailyBackup(root, [file], { keep: 2, today });
  assert.deepEqual(await fs.readdir(path.join(root, 'backups')), ['2026-01-02', '2026-01-03']);
});
