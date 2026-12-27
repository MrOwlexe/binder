const BRIDGE_URL = 'ws://127.0.0.1:17373';
const PROTOCOL = 2;
const MODE_KEY = 'binderMode';

let socket = null;
let reconnectTimer = null;
let heartbeatTimer = null;

/** Помилка з готовим англійським текстом і значеннями: перекладає її сам Binder. */
function failure(text, values = {}) {
  return Object.assign(new Error(text), { values });
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function browserId() {
  if (/\bOPR\//.test(navigator.userAgent)) return 'opera';
  if (/\bEdg\//.test(navigator.userAgent)) return 'edge';
  return 'chrome';
}

async function clientId() {
  const { binderBridgeClientId } = await chrome.storage.local.get('binderBridgeClientId');
  if (binderBridgeClientId) return binderBridgeClientId;
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ binderBridgeClientId: id });
  return id;
}

function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

// ---------- Вкладки ----------

const isWebPage = (url) => /^(https?|file):/.test(url || '');
// Нова вкладка ще порожня, але вже відомо, куди вона прямує.
const addressOf = (tab) => (isWebPage(tab.pendingUrl) ? tab.pendingUrl : tab.url || tab.pendingUrl || '');

function describeTab(tab) {
  return {
    id: tab.id,
    title: tab.title || '',
    url: addressOf(tab),
    active: Boolean(tab.active),
    lastAccessed: tab.lastAccessed || 0
  };
}

async function listTabs() {
  return (await chrome.tabs.query({})).filter((tab) => isWebPage(addressOf(tab))).map(describeTab);
}

async function activateTab(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  return true;
}

/** Чекає, доки сторінка завантажиться. Деякі сайти вантажаться вічно, тому час обмежено. */
async function waitUntilLoaded(tabId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let tab = await chrome.tabs.get(tabId);
  while (tab.status !== 'complete' && Date.now() < deadline) {
    await sleep(150);
    tab = await chrome.tabs.get(tabId);
  }
  return tab;
}

async function openTab({ url, tabId }) {
  let tab = null;
  if (tabId) tab = await chrome.tabs.update(tabId, { url, active: true }).catch(() => null);
  if (!tab) tab = await chrome.tabs.create({ url, active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  await sleep(200);
  const loaded = await waitUntilLoaded(tab.id, 30000);
  if (isWebPage(loaded.url)) await waitForPage(tab.id, '', Date.now() + 3000);
  return describeTab(loaded);
}

/** Ставить вкладки зліва направо в заданому порядку, відсутні відкриває. Нічого не перемикає. */
async function arrangeTabs({ tabs, automatic }) {
  const alive = await Promise.all(tabs.map(({ tabId }) => (tabId ? chrome.tabs.get(tabId).catch(() => null) : null)));
  let windowId = alive.find(Boolean)?.windowId;
  if (!windowId) {
    const windows = (await chrome.windows.getAll({ windowTypes: ['normal'] })).filter((window) => !window.incognito);
    windowId = (windows.find((window) => window.focused) || windows[0])?.id;
  }
  if (!windowId) {
    // Браузер працює у фоні без вікон: сам по собі Binder вікно не відкриває.
    if (automatic) return null;
    windowId = (await chrome.windows.create({ focused: true })).id;
  }
  // Закріплені вкладки завжди стоять першими, їх не рухаємо.
  let index = (await chrome.tabs.query({ windowId, pinned: true })).length;
  const result = [];
  for (const [position, { url }] of tabs.entries()) {
    let tab = alive[position];
    if (!tab) tab = await chrome.tabs.create({ windowId, url, index, active: false });
    else if (!tab.pinned) tab = await chrome.tabs.move(tab.id, { windowId, index });
    if (!tab.pinned) index += 1;
    // Нова вкладка ще не має адреси, тому повертаємо ту, що відкривається.
    result.push({ ...describeTab(tab), url: addressOf(tab) || url });
  }
  return result;
}

/** Чи є на сторінці текст, який людина почала писати. Виконується на самій сторінці. */
function hasUnfinishedText() {
  const element = document.activeElement;
  if (!element) return false;
  const text = element.isContentEditable ? element.innerText : element.value;
  if (!String(text || '').trim()) return false;
  if (element.isContentEditable || element.tagName === 'TEXTAREA') return true;
  return element.tagName === 'INPUT' && !['button', 'submit', 'checkbox', 'radio'].includes(element.type) && document.hasFocus();
}

/** polite — оновлення за розкладом: чекає, доки людина допише. */
async function reloadTab(tabId, { polite } = {}) {
  if (polite) {
    const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: hasUnfinishedText }).catch(() => []);
    if (frames.some((frame) => frame.result)) return { busy: true };
  }
  await chrome.tabs.reload(tabId);
  await sleep(200);
  await waitUntilLoaded(tabId, 30000);
  return { busy: false };
}

// ---------- Команди для сторінки ----------

function protectedPageMessage(url) {
  if (!isWebPage(url)) return 'Binder does not work on the browser’s own pages. Open a regular site.';
  if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons|addons\.opera\.com)/.test(url)) {
    return 'The extension store does not allow automation. Open another site.';
  }
  return '';
}

async function inject(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const message = protectedPageMessage(tab.url || tab.pendingUrl);
  if (message) throw new Error(message);
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content-script.js'] });
  } catch (error) {
    if (/error page/i.test(error.message)) throw new Error('The page did not load. Check the address and the internet connection.');
    throw new Error('The browser does not let Binder work with this page. Reload it or open another site.');
  }
}

const toPage = (tabId, message) => chrome.tabs.sendMessage(tabId, { source: 'binder-bridge', ...message });

/** Чекає, доки в потрібному фреймі відповідатиме скрипт Binder. */
async function waitForPage(tabId, frame, deadline) {
  let lastError = null;
  let attempt = 0;
  do {
    const answer = await toPage(tabId, { action: 'ping', frame }).catch(() => null);
    if (answer?.ok) return;
    if (attempt % 4 === 0) {
      lastError = await inject(tabId).then(() => null, (error) => error);
    }
    attempt += 1;
    await sleep(150);
  } while (Date.now() < deadline);
  throw lastError || new Error('The page is not responding. Reload it and try the step again.');
}

/**
 * Виконує дію рівно один раз. Перевірка зв’язку відділена від самої дії,
 * тому клік, що відкриває нову сторінку, ніколи не повториться.
 */
async function runPageStep(tabId, step) {
  const deadline = Date.now() + step.timeout * 1000;
  await waitUntilLoaded(tabId, 15000);
  for (;;) {
    await waitForPage(tabId, step.frame || '', Math.max(deadline, Date.now() + 2000));
    const remaining = Math.max(1, (deadline - Date.now()) / 1000);
    let answer;
    let lost = null;
    try {
      answer = await toPage(tabId, { action: 'step', frame: step.frame || '', step: { ...step, timeout: remaining } });
    } catch (error) {
      lost = error;
    }
    if (answer) {
      if (!answer.ok) throw failure(answer.error, answer.values);
      if (['click', 'pressKey'].includes(step.type)) {
        await sleep(200);
        await waitUntilLoaded(tabId, 15000).catch(() => undefined);
      }
      return answer.result;
    }
    // Відповідь зникла, бо сторінка змінилася: клік уже спрацював, а читання треба повторити.
    if (['click', 'pressKey'].includes(step.type)) {
      await waitUntilLoaded(tabId, 15000).catch(() => undefined);
      return { output: true };
    }
    if (Date.now() >= deadline) throw lost || new Error('The page changed while the step was running.');
    await sleep(200);
  }
}

async function selection(tabId) {
  await waitForPage(tabId, '', Date.now() + 1500);
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => globalThis.__binderBridge?.selectedText() || ''
  });
  return results.map((item) => item.result).find(Boolean) || '';
}

// ---------- Вибір елемента та запис дій ----------

async function currentMode() {
  return (await chrome.storage.session.get(MODE_KEY))[MODE_KEY] || null;
}

async function sendModeTo(tabId, mode) {
  const answer = await toPage(tabId, { action: 'mode', mode }).catch(() => null);
  // Щойно вставлений скрипт сам запитає про активний режим.
  if (!answer && mode) await inject(tabId).catch(() => undefined);
}

async function setMode(mode) {
  if (mode) await chrome.storage.session.set({ [MODE_KEY]: mode });
  else await chrome.storage.session.remove(MODE_KEY);
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.filter((tab) => isWebPage(tab.url)).map((tab) => sendModeTo(tab.id, mode)));
}

async function startMode({ mode, kind, text, focus }) {
  await setMode({ mode, kind, text });
  if (!focus) return true;
  const tabs = (await listTabs()).filter((tab) => tab.active).sort((a, b) => b.lastAccessed - a.lastAccessed);
  if (tabs[0]) await activateTab(tabs[0].id);
  return true;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.source !== 'binder-page' || !sender.tab) return false;
  (async () => {
    const mode = await currentMode();
    if (message.type === 'ready') {
      sendResponse(mode);
      return;
    }
    sendResponse(true);
    if (!mode) return;
    if (mode.mode === 'pick') await setMode(null);
    let site = '';
    try {
      site = new URL(sender.tab.url).host;
    } catch {
      // Сторінка без адреси.
    }
    send({ type: 'event', event: message.type, data: { ...message.data, tabId: sender.tab.id, site, pageTitle: sender.tab.title || '' } });
  })();
  return true;
});

// ---------- Зв’язок із Binder ----------

async function handleRequest({ requestId, action, tabId, payload }) {
  try {
    let result = true;
    if (action === 'tabs:list') result = await listTabs();
    else if (action === 'tabs:open') result = await openTab(payload);
    else if (action === 'tabs:activate') result = await activateTab(tabId);
    else if (action === 'tabs:arrange') result = await arrangeTabs(payload);
    else if (action === 'tabs:reload') result = await reloadTab(tabId, payload);
    else if (action === 'page:selection') result = await selection(tabId);
    else if (action === 'page:step') result = await runPageStep(tabId, payload.step);
    else if (action === 'mode:start') result = await startMode(payload);
    else if (action === 'mode:stop') await setMode(null);
    else if (action === 'bridge:reload') setTimeout(() => chrome.runtime.reload(), 100);
    else throw failure('Unknown command: {name}', { name: action });
    send({ type: 'response', requestId, ok: true, result });
  } catch (error) {
    send({ type: 'response', requestId, ok: false, error: error?.message || String(error), values: error?.values || {} });
  }
}

function showConnection(connected) {
  chrome.action.setBadgeText({ text: connected ? '' : '!' });
  chrome.action.setBadgeBackgroundColor({ color: '#6b6b6b' });
  chrome.action.setTitle({ title: connected ? 'Binder Bridge: connected' : 'Binder Bridge: start the Binder app' });
}

async function connect() {
  clearTimeout(reconnectTimer);
  if (socket && socket.readyState <= WebSocket.OPEN) return;
  const current = new WebSocket(BRIDGE_URL);
  socket = current;

  current.addEventListener('open', async () => {
    send({
      type: 'hello',
      clientId: await clientId(),
      browserId: browserId(),
      version: chrome.runtime.getManifest().version,
      protocol: PROTOCOL
    });
    showConnection(true);
    clearInterval(heartbeatTimer);
    // Повідомлення кожні 20 секунд не дають браузеру приспати розширення.
    heartbeatTimer = setInterval(() => send({ type: 'heartbeat' }), 20000);
  });
  current.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.type === 'request') handleRequest(message);
  });
  current.addEventListener('close', () => {
    if (socket !== current) return;
    socket = null;
    clearInterval(heartbeatTimer);
    showConnection(false);
    setMode(null);
    reconnectTimer = setTimeout(connect, 2000);
  });
}

// Якщо Binder був закритий, браузер присипляє розширення. Будильник знову шукає Binder.
chrome.alarms.create('binder-reconnect', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.action.onClicked.addListener(connect);
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  connect();
  const mode = await currentMode();
  if (mode) sendModeTo(tabId, mode);
});

connect();
