import { EventEmitter } from 'node:events';
import { WebSocketServer } from 'ws';
import { t } from '../shared/i18n.mjs';

export const BRIDGE_PROTOCOL = 2;
export const BROWSER_NAMES = { chrome: 'Google Chrome', edge: 'Microsoft Edge', opera: 'Opera' };

const nameOf = (browserId) => BROWSER_NAMES[browserId] || t('Browser');

export function siteOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

export function normalizeUrl(value) {
  const text = String(value || '').trim();
  if (!text) throw new Error(t('The step has no page address.'));
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(t('Wrong page address: {url}', { url: text }));
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(t('Only http and https addresses can be opened.'));
  return parsed.href;
}

/**
 * Локальний міст до розширення Binder Bridge.
 * Події: "status" (змінився стан), "connected" (з’явився браузер), "page-event" (вибрано елемент або записано дію).
 */
export class BrowserBridge extends EventEmitter {
  /** version — версія розширення, що йде разом із Binder. */
  constructor({ port = 17373, version = '' } = {}) {
    super();
    this.port = port;
    this.version = version;
    this.server = null;
    this.error = null;
    this.clients = new Map();
    this.pending = new Map();
    this.reloaded = new Set();
    this.requestNumber = 0;
  }

  /** Не кидає помилку: Binder має працювати і без браузера. */
  async start() {
    try {
      await new Promise((resolve, reject) => {
        const server = new WebSocketServer({
          host: '127.0.0.1',
          port: this.port,
          maxPayload: 16 * 1024 * 1024,
          verifyClient: ({ origin }) => typeof origin === 'string' && origin.startsWith('chrome-extension://')
        });
        server.once('error', reject);
        server.once('listening', () => {
          server.off('error', reject);
          server.on('error', () => undefined);
          server.on('connection', (socket) => this.attach(socket));
          this.server = server;
          resolve();
        });
      });
      this.error = null;
    } catch (error) {
      this.error = error;
    }
    this.emit('status', this.status());
    return this.status();
  }

  attach(socket) {
    socket.on('message', (data) => {
      let message;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      if (message && typeof message === 'object') this.handle(socket, message);
    });
    socket.on('close', () => this.detach(socket));
    socket.on('error', () => socket.terminate());
  }

  handle(socket, message) {
    if (message.type === 'hello') {
      const clientId = String(message.clientId || '');
      if (!BROWSER_NAMES[message.browserId] || !clientId) {
        socket.close(1008, 'Invalid identity');
        return;
      }
      const previous = this.clients.get(clientId);
      const client = {
        clientId,
        browserId: message.browserId,
        version: String(message.version || ''),
        protocol: Number(message.protocol || 1),
        socket,
        lastSeen: Date.now(),
        // Уже перезавантажувалося, а версія стара: його встановлено з іншої папки.
        stale: Boolean(this.version) && this.reloaded.has(clientId) && String(message.version || '') !== this.version
      };
      this.clients.set(clientId, client);
      socket.clientId = clientId;
      if (previous && previous.socket !== socket) previous.socket.close();
      // Нові версії розширення вміють оновлюватися самі.
      if (client.protocol >= 2 && this.version && client.version !== this.version && !this.reloaded.has(clientId)) {
        this.reloaded.add(clientId);
        this.request(client, 'bridge:reload').catch(() => undefined);
      }
      this.emit('status', this.status());
      if (client.protocol >= BRIDGE_PROTOCOL) this.emit('connected', client);
      return;
    }

    const client = this.clients.get(socket.clientId);
    if (!client || client.socket !== socket) return;
    client.lastSeen = Date.now();

    if (message.type === 'event') {
      this.emit('page-event', { ...message, browserId: client.browserId, clientId: client.clientId });
    } else if (message.type === 'response') {
      const pending = this.pending.get(message.requestId);
      if (!pending || pending.clientId !== client.clientId) return;
      this.settle(message.requestId);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error ? t(String(message.error), message.values || {}) : t('The browser could not do this.')));
    }
  }

  settle(requestId) {
    clearTimeout(this.pending.get(requestId)?.timer);
    this.pending.delete(requestId);
  }

  detach(socket) {
    const client = this.clients.get(socket.clientId);
    if (!client || client.socket !== socket) return;
    this.clients.delete(client.clientId);
    for (const [requestId, pending] of this.pending) {
      if (pending.clientId !== client.clientId) continue;
      this.settle(requestId);
      pending.reject(new Error(t('{browser} disconnected from Binder.', { browser: nameOf(client.browserId) })));
    }
    this.emit('status', this.status());
  }

  errorText() {
    if (this.error?.code !== 'EADDRINUSE') return this.error?.message || null;
    return t('Port {port} is used by another program. Close the second copy of Binder and restart the app.', { port: this.port });
  }

  status() {
    const clients = [...this.clients.values()];
    return {
      listening: Boolean(this.server),
      error: this.errorText(),
      browsers: Object.entries(BROWSER_NAMES).map(([id, name]) => {
        const own = clients.filter((client) => client.browserId === id);
        return {
          id,
          name,
          connected: own.some((client) => client.protocol >= BRIDGE_PROTOCOL),
          outdated: own.length > 0 && own.every((client) => client.protocol < BRIDGE_PROTOCOL),
          stale: own.some((client) => client.stale),
          version: own[0]?.version || ''
        };
      })
    };
  }

  /** Під’єднані браузери: спершу вибраний для автоматизації, далі найактивніші. */
  usableClients(browserId = 'any') {
    const all = [...this.clients.values()];
    const usable = all
      .filter((client) => client.protocol >= BRIDGE_PROTOCOL && (browserId === 'any' || client.browserId === browserId))
      .sort((left, right) => right.lastSeen - left.lastSeen);
    if (usable.length) return usable;
    if (all.some((client) => client.protocol < BRIDGE_PROTOCOL)) {
      throw new Error(t('The browser is running an old version of Binder Bridge. Open the extensions page and press ⟳ next to Binder Bridge.'));
    }
    const target = browserId === 'any' ? t('Browser') : nameOf(browserId);
    throw new Error(t('{browser} is not connected to Binder. Open the browser or install the Binder Bridge extension.', { browser: target }));
  }

  request(client, action, { tabId = null, payload = {}, timeoutMs = 10000 } = {}) {
    this.requestNumber += 1;
    const requestId = `${Date.now()}-${this.requestNumber}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(t('The browser did not answer in time. Check that the right page is open.')));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer, clientId: client.clientId });
      client.socket.send(JSON.stringify({ type: 'request', requestId, action, tabId, payload }));
    });
  }

  /** Усі вкладки, від найновішої за часом використання. */
  async tabs(browserId) {
    const lists = await Promise.all(this.usableClients(browserId).map(async (client) => {
      const tabs = await this.request(client, 'tabs:list');
      return tabs.map((tab, order) => ({ ...tab, order, clientId: client.clientId, site: siteOf(tab.url) }));
    }));
    return lists.flat().sort((left, right) => (right.lastAccessed || 0) - (left.lastAccessed || 0));
  }

  clientFor(tab) {
    const client = this.clients.get(tab.clientId);
    if (!client) throw new Error(t('The browser disconnected from Binder.'));
    return client;
  }

  /**
   * Знаходить вкладку для кроку. session живе протягом одного запуску й
   * пам’ятає поточну вкладку, вкладки сайтів і давні позначки.
   */
  async findTab(browserId, step, session) {
    if (step.workTab) return this.workTabs.tabFor(step.workTab, session, step.timeout);
    const tabs = await this.tabs(browserId);
    const alive = (tab) => tab && tabs.find((item) => item.id === tab.id && item.clientId === tab.clientId);
    if (step.site) {
      const onSite = tabs.filter((tab) => tab.site === step.site);
      const known = alive(session.sites[step.site]) || alive(session.current);
      const tab = onSite.find((item) => item === known) || onSite[0];
      if (!tab) throw new Error(t('No tab with “{site}” was found. Open this site in the browser and try the step again.', { site: step.site }));
      return tab;
    }
    const tab = alive(session.tags[step.tabTag]) || alive(session.current) || tabs.find((item) => item.active) || tabs[0];
    if (!tab) throw new Error(t('No sites are open in the browser.'));
    return tab;
  }

  async useTab(tab, session, step) {
    const current = session.current;
    if (!current || current.id !== tab.id || current.clientId !== tab.clientId) {
      await this.request(this.clientFor(tab), 'tabs:activate', { tabId: tab.id });
    }
    session.current = tab;
    if (step.site) session.sites[step.site] = tab;
    if (step.tabTag) session.tags[step.tabTag] = tab;
  }

  async openPage(browserId, step, session) {
    if (step.workTab) {
      const tab = await this.workTabs.tabFor(step.workTab, session, step.timeout);
      if (!step.url) {
        await this.useTab(tab, session, {});
        return { output: tab.url };
      }
      session.current = tab;
      return this.openPage(browserId, { ...step, workTab: '', tabMode: 'reuse', tabTag: '' }, session);
    }
    const mode = step.tabMode === 'replace' ? 'reuse' : step.tabMode || 'existing';
    if (mode === 'existing') {
      const site = step.url ? siteOf(normalizeUrl(step.url)) : step.site;
      if (!site && !session.tags[step.tabTag]) throw new Error(t('The step has no page address.'));
      try {
        const tab = await this.findTab(browserId, { site, tabTag: step.tabTag }, session);
        await this.useTab(tab, session, step);
        return { output: tab.url };
      } catch (error) {
        if (!step.url) throw error;
      }
    }
    const url = normalizeUrl(step.url);
    const target = mode === 'reuse' ? session.tags[step.tabTag] || session.current : null;
    const client = target ? this.clientFor(target) : this.usableClients(browserId)[0];
    const opened = await this.request(client, 'tabs:open', {
      payload: { url, tabId: target?.id || null },
      timeoutMs: 40000
    });
    session.current = { ...opened, clientId: client.clientId, site: siteOf(opened.url) };
    if (step.tabTag) session.tags[step.tabTag] = session.current;
    return { output: opened.url };
  }

  async selectedText(browserId) {
    const active = (await this.tabs(browserId)).filter((tab) => tab.active);
    for (const tab of active) {
      const value = await this.request(this.clientFor(tab), 'page:selection', { tabId: tab.id }).catch(() => '');
      if (value) return value;
    }
    return '';
  }

  async runStep(browserId, step, session) {
    if (step.type === 'openPage') return this.openPage(browserId, step, session);
    if (step.type === 'readSelection') {
      const value = await this.selectedText(browserId);
      if (!value) throw new Error(t('No text is selected on the page. Select it and try the step again.'));
      return { output: value };
    }
    const tab = await this.findTab(browserId, step, session);
    await this.useTab(tab, session, step.workTab ? {} : step);
    if (step.type === 'reloadPage') {
      await this.request(this.clientFor(tab), 'tabs:reload', { tabId: tab.id, timeoutMs: 40000 });
      return { output: true };
    }
    // Клік або Enter може відкрити нову вкладку: наступний крок має шукати вже її.
    if (['click', 'pressKey'].includes(step.type)) session.clickedAt = Date.now();
    const timeout = Math.min(300, Math.max(1, Number(step.timeout) || 15));
    return this.request(this.clientFor(tab), 'page:step', {
      tabId: tab.id,
      payload: { step: { ...step, timeout } },
      // Розширення саме звітує про помилку; запас потрібен на завантаження сторінки.
      timeoutMs: (timeout + 25) * 1000
    });
  }

  /** Вмикає вибір елемента ("pick") або запис дій ("record") у всіх під’єднаних браузерах. */
  async startMode(browserId, mode, kind = '', text = '') {
    const clients = this.usableClients(browserId);
    await Promise.all(clients.map((client, index) => this.request(client, 'mode:start', {
      payload: { mode, kind, text, focus: index === 0 }
    })));
  }

  async stopMode() {
    await Promise.allSettled([...this.clients.values()]
      .filter((client) => client.protocol >= BRIDGE_PROTOCOL)
      .map((client) => this.request(client, 'mode:stop')));
  }

  async stop() {
    for (const [requestId, pending] of this.pending) {
      this.settle(requestId);
      pending.reject(new Error(t('Binder is closing.')));
    }
    for (const client of this.clients.values()) client.socket.terminate();
    this.clients.clear();
    const server = this.server;
    this.server = null;
    if (server) await new Promise((resolve) => server.close(resolve));
  }
}
