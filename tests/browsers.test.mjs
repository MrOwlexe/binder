import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chooseBrowser, findBrowser, parseOpenBrowsers } from '../electron/browsers.mjs';

test('браузер знаходиться в будь-якому зі звичних місць', () => {
  const env = { ProgramFiles: 'C:/PF', 'ProgramFiles(x86)': 'C:/PF86', LOCALAPPDATA: 'C:/Local' };
  const edge = path.join('C:/PF86', 'Microsoft/Edge/Application/msedge.exe');
  assert.equal(findBrowser('edge', { env, exists: (file) => file === edge }), edge);
  assert.equal(findBrowser('chrome', { env, exists: () => false }), null);
  assert.equal(findBrowser('safari', { env, exists: () => true }), null);
});

test('береться вже відкритий браузер, спершу Chrome', () => {
  const open = parseOpenBrowsers('msedge|C:\\E\\msedge.exe\r\nchrome|C:\\C\\chrome.exe\r\nchrome|C:\\C\\chrome.exe\r\n');
  assert.deepEqual(open.map((browser) => browser.id), ['chrome', 'edge']);
  const installed = [{ id: 'chrome', file: 'c' }, { id: 'edge', file: 'e' }];
  assert.deepEqual(chooseBrowser(undefined, open, installed), { id: 'chrome', file: 'C:\\C\\chrome.exe', running: true });
  assert.equal(chooseBrowser('edge', open, installed).file, 'C:\\E\\msedge.exe');
  // Відкрито лише Edge: Chrome не запускаємо.
  assert.equal(chooseBrowser(undefined, open.slice(1), installed).id, 'edge');
  assert.deepEqual(chooseBrowser(undefined, parseOpenBrowsers(''), installed), { id: 'chrome', file: 'c', running: false });
  assert.equal(chooseBrowser(undefined, [], []), null);
});
