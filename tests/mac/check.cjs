// Перевірка зібраної програми на справжньому Mac: підпис, коди, меню, браузер та оновлення.
const { execFileSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { _electron } = require('playwright');

const root = path.join(__dirname, '..', '..');
const release = path.join(root, 'release');
const shots = path.join(__dirname, 'shots');
const built = path.join(release, 'mac-universal', 'Binder.app');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'binder-'));
fs.mkdirSync(shots, { recursive: true });

let fails = 0;
const ok = (name, passed, note = '') => {
  if (!passed) fails += 1;
  console.log(passed ? 'ok  ' : 'FAIL', name, note);
};
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const run = (file, ...args) => execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }).trim();
const attempt = (action) => {
  try {
    return action();
  } catch (error) {
    return `error: ${String(error.stderr || error.message).trim().slice(0, 300)}`;
  }
};
const script = (...lines) => run('osascript', ...lines.flatMap((line) => ['-e', line]));
const until = async (check, limit = 15000) => {
  const end = Date.now() + limit;
  for (;;) {
    const value = await check();
    if (value || Date.now() > end) return value;
    await sleep(250);
  }
};

function start(app, data, port) {
  return _electron.launch({ executablePath: path.join(app, 'Contents/MacOS/Binder'), env: { ...process.env, BINDER_USER_DATA: data, BINDER_BRIDGE_PORT: String(port) } });
}
async function view(app, name) {
  const page = await until(() => app.windows().find((window) => window.url().includes(`view=${name}`)));
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => ok('page error', false, error.message));
  return page;
}
const windowOf = (app, name) => app.evaluate(({ BrowserWindow }, wanted) => {
  const window = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().includes(`view=${wanted}`));
  return { visible: window.isVisible(), focused: window.isFocused(), bounds: window.getBounds() };
}, name);

async function checkProgram() {
  const data = path.join(work, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'snippets.json'), JSON.stringify([{ id: 's', trigger: 'qzx1', title: 'Check', category: '', tags: [], defaults: {}, body: 'Hello from Binder', variables: [] }]));
  const code = (id, name) => ({ id, name, trigger: '', browser: 'any', enabled: true, description: '', variables: [], steps: [{ id: 'x', type: 'javascript', autoName: true, name: 'x', timeout: 1, code: 'result = 1' }] });
  fs.writeFileSync(path.join(data, 'automations.json'), JSON.stringify([code('one', 'First'), code('two', 'Second')]));

  const app = await start(built, data, 17401);
  try {
    const main = await view(app, 'main');
    const state = () => main.evaluate(() => window.binder.getState());
    await sleep(4000);
    await main.screenshot({ path: path.join(shots, 'main.png') });
    attempt(() => run('screencapture', '-x', path.join(shots, 'screen.png')));
    const first = await state();
    console.log('     access needed:', first.needsAccess, '| keyboard:', first.keyboardError, '| shortcuts:', first.hotkeyError, first.menuHotkeyError);
    ok('starts and shows the main window', first.platform === 'darwin' && await main.isVisible('.brand'));
    ok('keyboard is watched', !first.needsAccess && !first.keyboardError);
    ok('shortcuts are free', !first.hotkeyError && !first.menuHotkeyError);

    // Код у справжній чужій програмі.
    script('tell application "TextEdit" to activate', 'tell application "TextEdit" to make new document');
    await sleep(3000);
    await app.evaluate(({ clipboard }) => clipboard.writeText('my own text'));
    script('tell application "System Events" to keystroke "qzx1"');
    const typed = await until(() => {
      const text = attempt(() => script('tell application "TextEdit" to get text of document 1'));
      return text.includes('Hello') && text;
    }, 8000);
    ok('a code turns into the template in TextEdit', typed === 'Hello from Binder', JSON.stringify(typed || attempt(() => script('tell application "TextEdit" to get text of document 1'))));
    ok('the clipboard comes back', Boolean(await until(() => app.evaluate(({ clipboard }) => clipboard.readText() === 'my own text'), 4000)));

    // Меню автоматизацій: комбінація, справжній клік, активна програма не змінюється.
    const shortcut = () => script('tell application "System Events" to keystroke "q" using {control down, shift down}');
    shortcut();
    ok('the shortcut opens the menu', Boolean(await until(async () => (await windowOf(app, 'menu')).visible, 5000)));
    const front = () => attempt(() => script('tell application "System Events" to get name of first application process whose frontmost is true'));
    ok('the other app stays active', front() === 'TextEdit', front());
    const { bounds } = await windowOf(app, 'menu');
    await (await view(app, 'menu')).screenshot({ path: path.join(shots, 'menu.png') });
    attempt(() => run('screencapture', '-x', path.join(shots, 'menu-screen.png')));
    const click = attempt(() => run('swift', path.join(__dirname, 'click.swift'), String(bounds.x + bounds.width / 2), String(bounds.y + 90)));
    ok('a real click runs the automation', Boolean(await until(async () => (await state()).run?.automationId === 'one', 6000)), click);
    shortcut();
    ok('the same shortcut closes the menu', Boolean(await until(async () => !(await windowOf(app, 'menu')).visible, 5000)));

    // Швидкий пошук отримує фокус, а потім повертає його.
    script('tell application "System Events" to key code 49 using {control down, shift down}');
    ok('quick search opens with focus', Boolean(await until(async () => (await windowOf(app, 'palette')).focused, 5000)));
    script('tell application "System Events" to keystroke "check"', 'delay 0.5', 'tell application "System Events" to key code 36');
    const twice = await until(() => {
      const text = attempt(() => script('tell application "TextEdit" to get text of document 1'));
      return text.split('Hello from Binder').length === 3 && text;
    }, 8000);
    ok('quick search inserts into the previous app', Boolean(twice), attempt(() => script('tell application "TextEdit" to get text of document 1')));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().includes('view=main')).focus());
    await main.click('.nav-item >> nth=4');
    await sleep(800);
    await main.screenshot({ path: path.join(shots, 'settings.png') });
  } finally {
    attempt(() => run('pkill', '-x', 'TextEdit'));
    await app.close();
  }
}

async function checkBrowser() {
  const { findBrowser, openBrowsers, openTab } = await import(pathToFileURL(path.join(root, 'electron/browsers.mjs')));
  const chrome = findBrowser('chrome');
  ok('finds Chrome', Boolean(chrome), chrome);
  if (!chrome) return;
  const profile = path.join(work, 'chrome');
  spawn(chrome, ['--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
  ok('sees that Chrome is open', Boolean(await until(async () => (await openBrowsers()).some((browser) => browser.id === 'chrome'))));
  // Другий запуск має лише додати вкладку. Звичайний профіль тут порожній, тож відкриваємо й перевіряємо його.
  attempt(() => run('pkill', '-x', 'Google Chrome'));
  await sleep(2000);
  spawn(chrome, ['--no-first-run', '--no-default-browser-check', 'about:blank'], { detached: true, stdio: 'ignore' }).unref();
  await sleep(6000);
  const count = () => attempt(() => script('tell application "Google Chrome" to get {count of windows, count of tabs of window 1}'));
  const before = count();
  openTab(chrome);
  await sleep(4000);
  const after = count();
  const [windows, tabs] = before.split(',').map(Number);
  ok('opens a new tab in the same window', after === `${windows}, ${tabs + 1}`, `${before} -> ${after}`);
  attempt(() => run('pkill', '-x', 'Google Chrome'));
}

/** Справжнє оновлення: програма завантажує свій .zip з локального сервера, замінює себе й відкривається знову. */
async function checkUpdate() {
  const place = path.join(work, 'Applications');
  fs.mkdirSync(place);
  const installed = path.join(place, 'Binder.app');
  run('ditto', built, installed);
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const zip = path.join(release, `Binder-Mac-${version}.zip`);
  const sha512 = crypto.createHash('sha512').update(fs.readFileSync(zip)).digest('base64');
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/latest-mac.yml')) {
      response.end(`version: 9.9.9\nfiles:\n  - url: Binder.zip\n    sha512: ${sha512}\n    size: ${fs.statSync(zip).size}\npath: Binder.zip\nsha512: ${sha512}\nreleaseDate: '2026-12-28T00:00:00.000Z'\n`);
    } else if (request.url === '/Binder.zip') {
      response.setHeader('content-length', fs.statSync(zip).size);
      fs.createReadStream(zip).pipe(response);
    } else {
      response.statusCode = 404;
      response.end();
    }
  }).listen(17556);
  const data = path.join(work, 'update-data');
  fs.mkdirSync(data);
  const app = await start(installed, data, 17402);
  const inode = fs.statSync(installed).ino;
  const pid = app.process().pid;
  const messages = [];
  app.process().stderr.on('data', (chunk) => messages.push(String(chunk)));
  try {
    const main = await view(app, 'main');
    await app.evaluate(({ app: electronApp }) => {
      const { createRequire } = process.getBuiltinModule('node:module');
      createRequire(`${electronApp.getAppPath()}/package.json`)('electron-updater').autoUpdater.setFeedURL({ provider: 'generic', url: 'http://localhost:17556' });
    });
    await main.evaluate(() => window.binder.checkForUpdate());
    await main.waitForSelector('.sidebar-status >> text=Update to 9.9.9');
    await main.screenshot({ path: path.join(shots, 'update.png') });
    await main.click('.sidebar-status >> text=Update to 9.9.9');
    const replaced = await until(() => {
      try {
        return fs.statSync(installed).ino !== inode;
      } catch {
        return false;
      }
    }, 90000);
    ok('the update replaces the app', Boolean(replaced), replaced ? '' : messages.join('').slice(-800));
    const again = await until(() => attempt(() => run('pgrep', '-f', path.join(installed, 'Contents/MacOS/Binder'))).split('\n').find((line) => /^\d+$/.test(line) && Number(line) !== pid), 20000);
    ok('Binder opens again by itself', Boolean(again), again || '');
    ok('the new copy is signed the same way', !attempt(() => run('codesign', '--verify', '--deep', '--strict', installed)).startsWith('error'));
  } finally {
    await Promise.race([app.close().catch(() => undefined), sleep(5000)]);
    attempt(() => run('pkill', '-f', installed));
    server.close();
  }
}

(async () => {
  ok('works on Intel and Apple Silicon', run('lipo', '-archs', path.join(built, 'Contents/MacOS/Binder')).split(' ').sort().join() === 'arm64,x86_64');
  const requirement = attempt(() => run('codesign', '-d', '-r-', built));
  ok('the signature does not depend on the version', /certificate leaf/.test(requirement), requirement);
  for (const [name, check] of [['program', checkProgram], ['browser', checkBrowser], ['update', checkUpdate]]) {
    console.log(`--- ${name}`);
    try {
      await check();
    } catch (error) {
      ok(`${name} check finished`, false, String(error.message).slice(0, 600));
    }
  }
  console.log(fails ? `${fails} failed` : 'all good');
  process.exit(fails ? 1 : 0);
})();
