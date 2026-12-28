import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chooseBrowser, findBrowser, parseMacBrowsers, parseOpenBrowsers } from '../electron/browsers.mjs';

test('браузер знаходиться в будь-якому зі звичних місць', () => {
  const env = { ProgramFiles: 'C:/PF', 'ProgramFiles(x86)': 'C:/PF86', LOCALAPPDATA: 'C:/Local' };
  const edge = path.join('C:/PF86', 'Microsoft/Edge/Application/msedge.exe');
  assert.equal(findBrowser('edge', { env, platform: 'win32', exists: (file) => file === edge }), edge);
  assert.equal(findBrowser('chrome', { env, platform: 'win32', exists: () => false }), null);
  assert.equal(findBrowser('safari', { env, platform: 'win32', exists: () => true }), null);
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

test('на Mac браузер — це програма в Applications', () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const own = '/Users/a/Applications/Opera.app/Contents/MacOS/Opera';
  const mac = (exists) => ({ platform: 'darwin', env: { HOME: '/Users/a' }, exists: (file) => file === exists });
  assert.equal(findBrowser('chrome', mac(chrome)), chrome);
  assert.equal(findBrowser('opera', mac(own)), own);
  assert.equal(findBrowser('edge', mac(chrome)), null);
  const helper = '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper';
  assert.deepEqual(parseMacBrowsers([helper, '/sbin/launchd'].join('\n')), []);
  assert.deepEqual(parseMacBrowsers([helper, chrome].join('\n')), [{ id: 'chrome', file: chrome }]);
});
