import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, shell, systemPreferences, Tray } from 'electron';
import electronUpdater from 'electron-updater';
import { setLanguage, t } from '../shared/i18n.mjs';
import { countAutomation, countTemplate } from '../shared/stats.mjs';
import { hotkeyLabel, isMac } from '../shared/platform.mjs';
import { nameSteps } from '../shared/steps.mjs';
import { tidySnippet } from '../shared/edges.mjs';
import { manualVariables, renderSnippet, snippetText, snippetTitle } from '../shared/templates.mjs';
import { TriggerMatcher } from '../shared/triggers.mjs';
import { BrowserBridge, BROWSER_NAMES } from './bridge.mjs';
import { chooseBrowser, findBrowser, openBrowsers, openTab } from './browsers.mjs';
import { DEFAULT_SETTINGS } from './defaults.mjs';
import { eraseCharacters, KeyboardWatcher, pasteContent, writeClipboard } from './keyboard.mjs';
import { AutomationRunner } from './runner.mjs';
import { dailyBackup, JsonFile } from './store.mjs';
import { Updater } from './updater.mjs';
import { WorkTabs } from './worktabs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEV_URL = process.argv.includes('--dev') ? 'http://127.0.0.1:5173/' : null;
const START_HIDDEN = process.argv.includes('--hidden');
const HISTORY_LIMIT = 300;
const BACKGROUND = '#0b0b0b';
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

if (process.env.BINDER_USER_DATA) app.setPath('userData', process.env.BINDER_USER_DATA);
const dataDirectory = app.getPath('userData');
const inData = (name) => path.join(dataDirectory, name);

const files = {
  snippets: new JsonFile(inData('snippets.json'), []),
  automations: new JsonFile(inData('automations.json'), []),
  workTabs: new JsonFile(inData('work-tabs.json'), []),
  seenTabs: new JsonFile(inData('work-tabs-seen.json'), {}),
  history: new JsonFile(inData('automation-history.json'), []),
  stats: new JsonFile(inData('stats.json'), {}),
  settings: new JsonFile(inData('settings.json'), {})
};
const settings = () => ({ ...DEFAULT_SETTINGS, ...files.settings.value });

let mainWindow = null;
let paletteWindow = null;
let runWindow = null;
let tray = null;
let quitting = false;
let expanding = false;
let menuWindow = null;
let menuPlace = null;
let hotkeyError = null;
let menuHotkeyError = null;
let keyboardError = null;
let needsAccess = false;
let paletteState = null;

const extensionSource = () => (app.isPackaged ? path.join(process.resourcesPath, 'binder-bridge') : path.join(here, '..', 'extension'));
const extensionDirectory = () => (app.isPackaged ? inData('binder-bridge-extension') : extensionSource());
const installedBrowsers = Object.keys(BROWSER_NAMES).map((id) => ({ id, file: findBrowser(id) })).filter((browser) => browser.file);

const bridge = new BrowserBridge({
  port: Number(process.env.BINDER_BRIDGE_PORT) || undefined,
  // Розширення має власну версію: якщо воно не змінилося, оновлення Binder його не чіпає.
  version: JSON.parse(readFileSync(path.join(extensionSource(), 'manifest.json'), 'utf8')).version
});
const runner = new AutomationRunner({
  bridge,
  getSnippet: (id) => files.snippets.value.find((snippet) => snippet.id === id),
  readClipboard: () => clipboard.readText(),
  writeClipboard
});
const matcher = new TriggerMatcher();
const keyboard = new KeyboardWatcher({
  matcher,
  // У вікнах самого Binder коди не спрацьовують, інакше їх неможливо було б редагувати.
  isPaused: () => expanding || !settings().expanderEnabled || Boolean(BrowserWindow.getFocusedWindow()),
  onMatch: (match) => handleTrigger(match).catch(reportError)
});

function reportError(error) {
  console.error(error);
  if (Notification.isSupported()) new Notification({ title: 'Binder', body: error?.message || String(error), silent: true }).show();
}

// Відкрити пошук і знайти шаблон — приблизно як набрати десять символів.
const SEARCH_EFFORT = 10;

// ---------- Вікна ----------

const workTabs = new WorkTabs({ bridge, list: () => files.workTabs.value || [], isBusy: () => runner.active });

// Переносна копія не має куди встановлювати оновлення.
const updater = new Updater({
  autoUpdater: electronUpdater.autoUpdater,
  enabled: app.isPackaged && (isMac || process.platform === 'win32') && !process.env.PORTABLE_EXECUTABLE_FILE,
  isBusy: () => runner.active,
  // На Mac вікна закриваються ще до виходу: інакше вони лише сховалися б і зупинили оновлення.
  beforeInstall: () => {
    quitting = true;
  }
});

const icon = nativeImage.createFromPath(path.join(here, 'assets', 'icon.png'));

function createWindow(view, options) {
  const window = new BrowserWindow({
    show: false,
    icon,
    autoHideMenuBar: true,
    backgroundColor: BACKGROUND,
    ...options,
    webPreferences: { preload: path.join(here, 'preload.cjs'), backgroundThrottling: false }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  if (DEV_URL) window.loadURL(`${DEV_URL}?view=${view}`);
  else window.loadFile(path.join(here, '..', 'dist', 'index.html'), { query: { view } });
  return window;
}

// Шапка вікна — ручка для перетягування, тому сторінка не бачить над нею мишки.
// Поки вікно активне, повідомляємо їй, де курсор; далеко від шапки мовчимо.
const POINTER_AREA = 300;

function followPointer(window) {
  let timer = null;
  let sent = null;
  const look = () => {
    if (window.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const area = window.getContentBounds();
    const zoom = window.webContents.getZoomFactor();
    const inside = cursor.x >= area.x && cursor.x < area.x + area.width && cursor.y >= area.y && cursor.y < area.y + POINTER_AREA;
    const point = inside ? { x: (cursor.x - area.x) / zoom, y: (cursor.y - area.y) / zoom } : null;
    if (point?.x === sent?.x && point?.y === sent?.y) return;
    sent = point;
    window.webContents.send('pointer', point);
  };
  const stop = () => {
    clearInterval(timer);
    timer = null;
  };
  window.on('focus', () => {
    timer ??= setInterval(look, 16);
  });
  window.on('blur', stop);
  window.on('closed', stop);
}

function openMain({ hidden = false } = {}) {
  if (!mainWindow) {
    mainWindow = createWindow('main', {
      width: 1240,
      height: 820,
      minWidth: 940,
      minHeight: 620,
      title: 'Binder',
      // Кнопки вікна лежать просто на краєвиді, без окремої смуги заголовка.
      ...(process.platform === 'win32' && { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#d6d6d6', height: 36 } }),
      ...(isMac && { titleBarStyle: 'hidden', trafficLightPosition: { x: 24, y: 18 } })
    });
    if (!hidden) mainWindow.once('ready-to-show', () => mainWindow?.show());
    followPointer(mainWindow);
    mainWindow.on('close', (event) => {
      if (quitting || !settings().closeToTray) return;
      event.preventDefault();
      mainWindow.hide();
      if (!settings().trayHintShown) {
        updateSettings({ trayHintShown: true });
        reportInfo(t('Binder keeps working'), t('Codes work without the window too. To quit, use the icon next to the clock.'));
      }
    });
    mainWindow.on('closed', () => {
      mainWindow = null;
      if (!quitting) app.quit();
    });
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function reportInfo(title, body) {
  if (Notification.isSupported()) new Notification({ title, body, silent: true, icon }).show();
}

const MENU_WIDTH = 264;

function createHelperWindows() {
  // На Mac це панелі: вони не роблять Binder активною програмою, тому людина лишається у своїй.
  const shared = { ...(isMac && { type: 'panel', acceptFirstMouse: true }), frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true };
  paletteWindow = createWindow('palette', { ...shared, minimizable: true, width: 640, height: 460, title: 'Binder' });
  paletteWindow.on('blur', () => {
    if (paletteState?.mode === 'search') hidePalette();
  });
  // На Mac видиме вікно з фокусом перехопило б вставлення шаблону в чужу програму.
  runWindow = createWindow('run', { ...shared, focusable: !isMac, width: 360, height: 220, title: 'Binder' });
  // Меню не забирає фокус: браузер лишається активним, коли людина натискає кнопку.
  menuWindow = createWindow('menu', { ...shared, focusable: false, width: MENU_WIDTH, height: MENU_WIDTH, title: 'Binder' });
  menuWindow.on('moved', () => {
    const [x, y] = menuWindow.getPosition();
    // На Mac подія приходить і тоді, коли вікно ставить сам Binder.
    if (menuPlace?.x === x && menuPlace?.y === y) return;
    files.settings.save({ ...files.settings.value, menuPosition: { x, y } }).catch(reportError);
  });
  for (const window of [paletteWindow, runWindow, menuWindow]) {
    window.setAlwaysOnTop(true, 'pop-up-menu');
    if (isMac) window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      window.hide();
    });
  }
}

function broadcast(channel, value) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, value);
  }
}

function appState() {
  return {
    settings: settings(),
    version: app.getVersion(),
    platform: process.platform,
    hotkeyError,
    menuHotkeyError,
    needsAccess,
    keyboardError: keyboardError && t('Could not watch the keyboard: {error}', { error: keyboardError }),
    canLaunchAtLogin: app.isPackaged,
    recovered: Object.entries(files).filter(([, file]) => file.recovered).map(([name]) => name),
    bridge: bridge.status(),
    installedBrowsers: installedBrowsers.map((browser) => browser.id),
    workTabs: workTabs.status(),
    update: updater.state,
    stats: files.stats.value || {},
    run: runner.snapshot()
  };
}
const publishState = () => broadcast('state', appState());

function createTray() {
  // У рядку меню Mac значок має бути одноколірним, а клік по ньому відкриває меню.
  tray = new Tray(path.join(here, 'assets', isMac ? 'trayTemplate.png' : 'tray.png'));
  if (!isMac) tray.on('click', () => openMain());
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const { expanderEnabled, paletteHotkey, menuHotkey } = settings();
  tray.setToolTip(expanderEnabled ? t('Binder: codes are on') : t('Binder: codes are paused'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('Open Binder'), click: () => openMain() },
    { label: t('Quick search ({hotkey})', { hotkey: hotkeyLabel(paletteHotkey, '+') }), click: () => showSearch() },
    { label: t('Automation menu ({hotkey})', { hotkey: hotkeyLabel(menuHotkey, '+') }), click: () => toggleMenu() },
    { type: 'separator' },
    { label: t('Codes are on'), type: 'checkbox', checked: expanderEnabled, click: () => updateSettings({ expanderEnabled: !expanderEnabled }) },
    { type: 'separator' },
    { label: t('Quit'), click: () => app.quit() }
  ]));
}

// ---------- Налаштування ----------

function registerHotkey() {
  globalShortcut.unregisterAll();
  const { paletteHotkey, menuHotkey } = settings();
  const register = (hotkey, action) => {
    try {
      return globalShortcut.register(hotkey, action) ? null : t('Another app already uses this shortcut. Choose a different one.');
    } catch {
      return t('This shortcut cannot be used. Choose a different one.');
    }
  };
  hotkeyError = register(paletteHotkey, () => showSearch());
  menuHotkeyError = menuHotkey === paletteHotkey ? t('Quick search already uses this shortcut. Choose a different one.') : register(menuHotkey, () => toggleMenu());
}

function applySettings() {
  setLanguage(settings().language);
  registerHotkey();
  matcher.waitForSpace = settings().expandMode === 'space';
  matcher.reset();
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: settings().launchAtLogin,
      ...(!isMac && { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] })
    });
  }
  updateTray();
  publishState();
}

async function updateSettings(patch) {
  const allowed = Object.fromEntries(Object.entries(patch || {}).filter(([key]) => key in DEFAULT_SETTINGS));
  await files.settings.save({ ...files.settings.value, ...allowed });
  applySettings();
}

function refreshTriggers() {
  matcher.setItems([
    ...files.automations.value
      .filter((automation) => automation.enabled !== false && automation.trigger)
      .map(({ id, trigger }) => ({ kind: 'automation', id, trigger })),
    ...files.snippets.value
      .filter((snippet) => snippet.trigger && snippetText(snippet))
      .map(({ id, trigger }) => ({ kind: 'snippet', id, trigger }))
  ]);
}

// ---------- Вставлення шаблонів ----------

const findSnippet = (id) => files.snippets.value.find((snippet) => snippet.id === id);
const findAutomation = (id) => files.automations.value.find((automation) => automation.id === id);

/** Лічильник не має заважати роботі: якщо запис не вдався, шаблон усе одно вставлено. */
function saveStats(stats) {
  files.stats.save(stats).catch(console.error);
  publishState();
}

/** typed — скільки символів людина набрала сама: код, пошук або значення полів. */
async function insertSnippet(snippet, values = {}, typed = SEARCH_EFFORT) {
  const content = renderSnippet(snippet, values, { clipboard: clipboard.readText() });
  await whileExpanding(() => pasteContent(content, { restore: settings().restoreClipboard }));
  saveStats(countTemplate(files.stats.value, snippet.id, { length: content.text.length, typed }));
}

async function whileExpanding(task) {
  expanding = true;
  try {
    await task();
  } finally {
    matcher.reset();
    expanding = false;
  }
}

/** Поля без збереженого значення треба запитати в людини. */
function needsAnswers(snippet) {
  return manualVariables(snippetText(snippet)).some((name) => !snippet.defaults?.[name]);
}

async function handleTrigger({ item, erase }) {
  await whileExpanding(async () => {
    eraseCharacters(erase);
    await sleep(20);
  });
  if (item.kind === 'automation') {
    await launchAutomation(findAutomation(item.id));
    return;
  }
  const snippet = findSnippet(item.id);
  if (needsAnswers(snippet)) askForSnippet(snippet, item.trigger.length);
  else await insertSnippet(snippet, {}, item.trigger.length);
}

// ---------- Швидкий пошук і заповнення полів ----------

function showPalette(state) {
  paletteState = state;
  paletteWindow.webContents.send('palette', state);
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const [width, height] = paletteWindow.getSize();
  paletteWindow.setPosition(
    Math.round(workArea.x + (workArea.width - width) / 2),
    Math.round(workArea.y + (workArea.height - height) / 3)
  );
  if (paletteWindow.isMinimized()) paletteWindow.restore();
  paletteWindow.show();
  paletteWindow.focus();
}

function hidePalette() {
  paletteState = null;
  if (!paletteWindow.isVisible()) return;
  // Windows повертає фокус попередній програмі лише після згортання, самого hide() не досить.
  if (process.platform === 'win32' && paletteWindow.isFocused()) paletteWindow.minimize();
  paletteWindow.hide();
}

function showSearch() {
  if (paletteWindow.isVisible()) {
    hidePalette();
    return;
  }
  showPalette({
    mode: 'search',
    snippets: files.snippets.value,
    automations: files.automations.value.map(({ id, name, trigger, description }) => ({ id, name, trigger, description }))
  });
}

function askForSnippet(snippet, typed = SEARCH_EFFORT) {
  showPalette({
    mode: 'fill',
    kind: 'snippet',
    id: snippet.id,
    typed,
    title: snippetTitle(snippet),
    preview: snippetText(snippet),
    fields: manualVariables(snippetText(snippet)).map((name) => ({ name, label: name, type: 'text' })),
    values: { ...snippet.defaults }
  });
}

// ---------- Меню автоматизацій ----------

/** Висота за кількістю кнопок: від квадрата до половини екрана, далі список прокручується. */
function menuHeight(workArea) {
  const count = files.automations.value.filter((automation) => automation.inMenu !== false).length;
  return Math.round(Math.min(Math.max(MENU_WIDTH, 58 + count * 56), workArea.height / 2));
}

function toggleMenu() {
  if (menuWindow.isVisible()) {
    menuWindow.hide();
    return;
  }
  const saved = settings().menuPosition;
  const cursor = screen.getCursorScreenPoint();
  const { workArea } = screen.getDisplayNearestPoint(saved || cursor);
  const height = menuHeight(workArea);
  const { x, y } = saved || { x: cursor.x - MENU_WIDTH / 2, y: cursor.y - 24 };
  const within = (value, start, length, size) => Math.round(Math.min(Math.max(value, start + 8), start + length - size - 8));
  menuPlace = { x: within(x, workArea.x, workArea.width, MENU_WIDTH), y: within(y, workArea.y, workArea.height, height) };
  menuWindow.setBounds({ ...menuPlace, width: MENU_WIDTH, height });
  menuWindow.showInactive();
}

/** Кнопки в меню змінюються одразу разом зі списком автоматизацій. */
function refreshMenu() {
  broadcast('automations', files.automations.value);
  if (!menuWindow.isVisible()) return;
  const bounds = menuWindow.getBounds();
  menuWindow.setBounds({ ...bounds, height: menuHeight(screen.getDisplayMatching(bounds).workArea) });
}

async function launchAutomation(automation) {
  if (!automation) throw new Error(t('Automation not found.'));
  if (runner.active) throw new Error(t('Another automation is still running. Finish or stop it first.'));
  const values = {};
  for (const variable of automation.variables || []) {
    values[variable.name] = variable.type === 'checkbox' ? variable.defaultValue === true || variable.defaultValue === 'true' : variable.defaultValue ?? '';
    if (variable.source === 'clipboard') values[variable.name] = clipboard.readText().trim();
    if (variable.source === 'selection') {
      values[variable.name] = await bridge.selectedText(automation.browser || 'any').catch(() => '') || values[variable.name];
    }
  }
  const fields = (automation.variables || []).filter((variable) => variable.source !== 'step');
  if (!fields.length) {
    startRun(automation, values);
    return;
  }
  showPalette({
    mode: 'fill',
    kind: 'automation',
    id: automation.id,
    title: automation.name,
    fields: fields.map(({ name, label, type, options }) => ({
      name,
      label: label || name,
      type: type || 'text',
      options: String(options || '').split(',').map((option) => option.trim()).filter(Boolean)
    })),
    values
  });
}

/** Дає системі час повернути фокус програмі, у якій працювала людина. */
async function returnFocus() {
  hidePalette();
  await sleep(150);
}

async function choosePaletteItem(kind, id) {
  if (kind === 'automation') {
    await returnFocus();
    await launchAutomation(findAutomation(id));
    return;
  }
  const snippet = findSnippet(id);
  if (!snippet) throw new Error(t('Template not found.'));
  if (needsAnswers(snippet)) {
    askForSnippet(snippet);
    return;
  }
  await returnFocus();
  await insertSnippet(snippet);
}

/** Символи, які людина вписала у поля сама; те, що вже там стояло, не рахується. */
const typedValues = (before, after) => Object.entries(after || {}).reduce((sum, [name, value]) => (value === before?.[name] ? sum : sum + String(value ?? '').length), 0);

async function submitPalette(values) {
  const state = paletteState;
  if (state?.mode !== 'fill') return;
  await returnFocus();
  if (state.kind === 'automation') startRun(findAutomation(state.id), { ...state.values, ...values }, typedValues(state.values, values));
  else await insertSnippet(findSnippet(state.id), values, state.typed + typedValues(state.values, values));
}

// ---------- Виконання автоматизацій ----------

function placeRunWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const [width, height] = runWindow.getSize();
  runWindow.setPosition(workArea.x + workArea.width - width - 16, workArea.y + workArea.height - height - 16);
}

let typedForRun = 0;

function startRun(automation, values, typed = 0) {
  typedForRun = typed;
  clearTimeout(runWindow.hideTimer);
  placeRunWindow();
  runWindow.showInactive();
  // Назви кроків складаються тут, щоб вікно виконання й журнал були поточною мовою.
  runner.start({ ...automation, steps: nameSteps(automation.steps || [], files.snippets.value) }, values).catch(reportError);
}

runner.on('update', (run) => {
  broadcast('run', run);
  if (run.phase === 'completed' || run.phase === 'canceled') {
    clearTimeout(runWindow.hideTimer);
    runWindow.hideTimer = setTimeout(() => runWindow.hide(), run.phase === 'completed' ? 5000 : 1500);
  } else if (!runWindow.isVisible()) {
    runWindow.showInactive();
  }
});
runner.on('record', (record) => {
  const others = files.history.value.filter((item) => item.id !== record.id);
  files.history.save([record, ...others].slice(0, HISTORY_LIMIT)).catch(reportError);
  broadcast('history', files.history.value);
});

runner.on('completed', ({ id, chars, manual, worked }) => {
  saveStats(countAutomation(files.stats.value, id, { chars, manual, worked, typed: typedForRun }));
});

bridge.on('status', publishState);
bridge.on('status', (status) => returnClipboard(status.browsers));
bridge.on('connected', (client) => {
  workTabs.forget(client.clientId);
  if (!settings().openWorkTabs || !workTabs.list().length) return;
  // Браузер спершу сам відновлює вчорашні вкладки: чекаємо, щоб не відкрити їх двічі.
  setTimeout(() => workTabs.arrange({ automatic: true }).catch(console.error), 4000);
});
updater.on('change', publishState);
workTabs.on('change', () => {
  const seen = workTabs.seen();
  if (JSON.stringify(seen) !== JSON.stringify(files.seenTabs.value)) files.seenTabs.save(seen).catch(console.error);
  publishState();
});
let pageEvents = Promise.resolve();
bridge.on('page-event', (event) => {
  if (event.event === 'picked' || event.event === 'pick-canceled') openMain();
  // Черга зберігає порядок дій, навіть коли для нової вкладки треба спершу спитати браузер.
  pageEvents = pageEvents.then(async () => {
    const tag = () => workTabs.idOf(event.clientId, event.data?.tabId);
    if (event.data?.tabId && !tag()) await workTabs.locate().catch(() => undefined);
    broadcast('page-event', { event: event.event, data: { ...event.data, workTab: tag() } });
  });
});

// ---------- Розширення та файли ----------

async function prepareExtension() {
  if (app.isPackaged) await fs.cp(extensionSource(), extensionDirectory(), { recursive: true, force: true });
}

const EXTENSION_PAGES = { chrome: 'chrome://extensions', edge: 'edge://extensions', opera: 'opera://extensions' };

// Адреса сторінки розширень займає буфер лише до з’єднання, потім там знову текст людини.
let lent = null;

function lendClipboard(id) {
  const current = clipboard.readText();
  const text = lent && current === lent.address ? lent.text : current;
  const connected = bridge.status().browsers.some((browser) => browser.id === id && browser.connected);
  lent = { id, text, address: EXTENSION_PAGES[id], connected };
  clipboard.writeText(lent.address);
}

function returnClipboard(browsers) {
  if (!lent) return;
  const connected = browsers.some((browser) => browser.id === lent.id && browser.connected);
  if (connected && !lent.connected) {
    if (clipboard.readText() === lent.address) clipboard.writeText(lent.text);
    lent = null;
  } else {
    lent.connected = connected;
  }
}

/**
 * Готує все для під’єднання: папку розширення, адресу в буфері й вкладку в браузері,
 * який уже відкритий. Без id браузер вибирається сам. Повертає вибраний браузер.
 * Самі сторінку розширень браузери дозволяють відкривати лише людині.
 */
async function setUpBrowser(id) {
  const browser = chooseBrowser(id, await openBrowsers(), installedBrowsers);
  if (!browser) throw new Error(t('Browser not found.'));
  await prepareExtension();
  lendClipboard(browser.id);
  shell.showItemInFolder(extensionDirectory());
  // Браузер має опинитися поверх папки.
  await sleep(900);
  openTab(browser.file);
  return { id: browser.id, running: browser.running };
}

async function checkBrowser(id) {
  const started = Date.now();
  const tabs = await bridge.tabs(id);
  return { tabs: tabs.length, milliseconds: Date.now() - started };
}

// Щоб записані кроки одразу знали, на якій робочій вкладці їх зроблено.
async function watchTabs(start) {
  await workTabs.locate().catch(() => undefined);
  return start();
}

const safeFileName = (name) => String(name || 'binder').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 100);

async function saveFile(title, fileName, content) {
  const result = await dialog.showSaveDialog(mainWindow, {
    title,
    defaultPath: path.join(app.getPath('documents'), safeFileName(fileName)),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, content, 'utf8');
  return result.filePath;
}

function requireList(value) {
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== 'object' || !item.id)) {
    throw new Error(t('The data is damaged, so it was not saved.'));
  }
  return value;
}

const handlers = {
  'state:get': appState,
  'snippets:list': () => files.snippets.value,
  'snippets:save': async (snippets) => {
    await files.snippets.save(requireList(snippets).map(tidySnippet));
    refreshTriggers();
  },
  'snippets:copy': async (id) => {
    const { text, html } = renderSnippet(findSnippet(id), {}, { clipboard: clipboard.readText() });
    await writeClipboard({ text, html });
  },
  'snippets:export': (content) => saveFile(t('Save a template backup'), `binder-templates-${new Date().toISOString().slice(0, 10)}.json`, String(content)),
  'automations:list': () => files.automations.value,
  'automations:save': async (automations) => {
    await files.automations.save(requireList(automations));
    refreshTriggers();
    refreshMenu();
  },
  'automations:choose-files': async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: t('Import automations'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t('Binder automations'), extensions: ['json'] }]
    });
    return Promise.all(result.filePaths.slice(0, 100).map(async (filePath) => {
      const { size } = await fs.stat(filePath);
      if (size > 5 * 1024 * 1024) throw new Error(t('The file {name} is too large (over 5 MB).', { name: path.basename(filePath) }));
      return { name: path.basename(filePath), text: await fs.readFile(filePath, 'utf8') };
    }));
  },
  'automations:export': (fileName, content) => saveFile(t('Export automation'), fileName, String(content)),
  'tabs:list': () => files.workTabs.value,
  'tabs:save': async (tabs) => {
    await files.workTabs.save(requireList(tabs));
    await workTabs.locate().catch(() => undefined);
  },
  'tabs:open-all': () => workTabs.arrange(),
  'tabs:locate': async () => {
    await workTabs.locate();
  },
  'tabs:go': (id) => workTabs.go(id),
  'tabs:browser': () => workTabs.newTabs(),
  'history:list': () => files.history.value,
  'history:clear': async () => {
    await files.history.save([]);
    broadcast('history', []);
  },
  'settings:save': updateSettings,
  'update:check': () => updater.check(),
  'update:install': () => updater.install(),
  'app:allow-access': () => {
    // Виклик із true додає Binder до списку в налаштуваннях Mac.
    systemPreferences.isTrustedAccessibilityClient(true);
    return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  },
  'app:open-data': () => shell.openPath(dataDirectory),
  'app:copy-text': (text) => clipboard.writeText(String(text)),
  'app:open-main': () => {
    hidePalette();
    openMain();
  },
  'browser:pick': (browser, kind) => watchTabs(() => bridge.startMode(browser || 'any', 'pick', kind, t('Binder: click the element you need. Esc to cancel'))),
  'browser:record': (browser) => watchTabs(() => bridge.startMode(browser || 'any', 'record', '', t('Binder is recording what you do'))),
  'browser:stop-mode': () => bridge.stopMode(),
  'browser:setup': setUpBrowser,
  'browser:check': checkBrowser,
  'run:launch': (id) => launchAutomation(findAutomation(id)),
  'run:control': (action) => {
    Promise.resolve(runner.control(action)).catch(reportError);
  },
  'run:hide': () => runWindow.hide(),
  'palette:ready': () => paletteState,
  'palette:choose': choosePaletteItem,
  'palette:submit': submitPalette,
  'palette:hide': hidePalette
};
for (const [channel, handler] of Object.entries(handlers)) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { value: await handler(...args) };
    } catch (error) {
      return { error: error?.message || String(error) };
    }
  });
}

// ---------- Запуск ----------

/** Mac дозволяє стежити за клавіатурою лише після згоди людини: чекаємо на неї й починаємо без перезапуску. */
function startKeyboard() {
  needsAccess = isMac && !systemPreferences.isTrustedAccessibilityClient(false);
  keyboardError = null;
  if (needsAccess) {
    setTimeout(startKeyboard, 2000);
  } else {
    try {
      keyboard.start();
    } catch (error) {
      keyboardError = error.message;
    }
  }
  publishState();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.binder.desktop');
  nativeTheme.themeSource = 'dark';
  // На Mac без меню «Edit» не працювали б ⌘C і ⌘V.
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  app.on('second-instance', () => openMain());
  app.on('activate', () => openMain());
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    keyboard.stop();
    updater.stop();
    workTabs.stop();
    bridge.stop();
  });

  app.whenReady().then(async () => {
    await dailyBackup(dataDirectory, Object.values(files).map((file) => file.filePath)).catch(console.error);
    await Promise.all(Object.values(files).map((file) => file.load()));
    // Шаблони, збережені до 1.9.1, могли мати порожні рядки по краях.
    const tidy = files.snippets.value.map(tidySnippet);
    if (tidy.some((snippet, index) => snippet !== files.snippets.value[index])) await files.snippets.save(tidy).catch(console.error);
    workTabs.restore(files.seenTabs.value);
    refreshTriggers();
    setLanguage(settings().language);

    createTray();
    createHelperWindows();
    applySettings();
    openMain({ hidden: START_HIDDEN || (isMac && app.getLoginItemSettings().wasOpenedAtLogin) });

    startKeyboard();
    await prepareExtension().catch(reportError);
    await bridge.start();
    workTabs.start();
    updater.start();
  }).catch((error) => {
    dialog.showErrorBox(t('Binder could not start'), error.stack || String(error));
    app.exit(1);
  });
}

