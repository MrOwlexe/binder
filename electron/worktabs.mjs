import { EventEmitter } from 'node:events';
import { changingAddress, idIn } from '../shared/addresses.mjs';
import { t } from '../shared/i18n.mjs';
import { BROWSER_NAMES, normalizeUrl, siteOf } from './bridge.mjs';

/** Адреса так, як її бачить браузер, або порожньо, якщо її ще не дописали. */
function addressOf(item) {
  try {
    return normalizeUrl(item.url);
  } catch {
    return '';
  }
}

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const sameTab = (left, right) => left.id === right.id && left.clientId === right.clientId;

/**
 * Робочі вкладки: нумерований список сторінок із тегами. Пам’ятає, яка справжня вкладка
 * браузера відповідає кожному тегу, відкриває їх за порядком і оновлює за розкладом.
 */
export class WorkTabs extends EventEmitter {
  constructor({ bridge, list, seen = {}, isBusy = () => false, now = Date.now }) {
    super();
    Object.assign(this, { bridge, list, isBusy, now });
    this.bound = new Map();
    this.matching = new Map();
    this.restore(seen);
    this.due = new Map();
    this.waiting = new Set();
    this.queue = Promise.resolve();
    bridge.workTabs = this;
  }

  status() {
    return Object.fromEntries(this.list().map((item) => {
      const tab = this.bound.get(item.id);
      const open = Boolean(tab) && !tab.unsure;
      const part = open && changingAddress(item);
      return [item.id, { open, waiting: this.waiting.has(item.id), ...(part && { current: idIn(part, tab.url) }) }];
    }));
  }

  /** Адреси, на яких вкладки бачили востаннє: переживають перезапуск Binder. */
  restore(seen) {
    this.bound = new Map(Object.entries(seen).map(([id, url]) => [id, { url, unsure: true }]));
  }

  seen() {
    return Object.fromEntries([...this.bound].map(([id, tab]) => [id, tab.url]));
  }

  /** Після перезапуску браузера номери вкладок інші, тому далі довіряємо лише адресі. */
  forget(clientId) {
    for (const tab of this.bound.values()) if (tab.clientId === clientId) tab.unsure = true;
  }

  /** Тег вкладки, на якій людина щось показала або записала. */
  idOf(clientId, tabId) {
    const wanted = { clientId, id: tabId };
    return [...this.bound].find(([, tab]) => !tab.unsure && sameTab(tab, wanted))?.[0]
      || [...this.matching].find(([, tabs]) => tabs.some((tab) => sameTab(tab, wanted)))?.[0] || '';
  }

  /**
   * Знаходить вкладки: спершу вже відомі, потім за точною адресою з налаштувань, потім за
   * адресою, де цю вкладку бачили востаннє. Просто «той самий сайт» підходить лише тоді, коли
   * в налаштуваннях сам сайт без сторінки: інакше сплуталися б дві сторінки однієї адмінки.
   * Адреса зі змінним ID підходить до багатьох вкладок: береться та, яку відкривали останньою.
   */
  match(tabs) {
    const all = this.list().map((item) => ({ id: item.id, address: addressOf(item), part: changingAddress(item) })).filter((item) => item.address);
    const items = all.filter((item) => !item.part);
    const found = new Map();
    const free = (tab) => ![...found.values()].some((used) => sameTab(used, tab));
    const known = (item) => this.bound.get(item.id);
    const rules = [
      (item, tab) => known(item) && !known(item).unsure && sameTab(known(item), tab),
      (item, tab) => tab.url === item.address,
      (item, tab) => known(item)?.url === tab.url,
      (item, tab) => new URL(item.address).href === `${new URL(item.address).origin}/` && tab.site === siteOf(item.address)
    ];
    this.matching = new Map(all.filter((item) => item.part).map((item) => [item.id, tabs.filter((tab) => idIn(item.part, tab.url))]));
    for (const rule of rules) {
      for (const item of items) {
        if (found.has(item.id)) continue;
        const tab = tabs.find((candidate) => free(candidate) && rule(item, candidate));
        if (tab) found.set(item.id, tab);
      }
    }
    // Точніший зразок (…/players/*/bonuses) вибирає першим.
    for (const item of all.filter((other) => other.part).sort((left, right) => right.part.suffix.length - left.part.suffix.length)) {
      const tab = this.matching.get(item.id).filter(free).sort((left, right) => (right.lastAccessed || 0) - (left.lastAccessed || 0))[0];
      if (tab) found.set(item.id, tab);
    }
    // Закриту вкладку пам’ятаємо за адресою: браузер може відновити її пізніше.
    const closed = items.filter((item) => !found.has(item.id) && known(item)).map((item) => [item.id, { ...known(item), unsure: true }]);
    this.bound = new Map([...found, ...closed]);
    return found;
  }

  async locate() {
    const found = this.match(await this.bridge.tabs('any'));
    this.emit('change');
    return found;
  }

  /** Відкриває те, чого бракує, і ставить вкладки зліва направо за номерами. */
  arrange(options) {
    const result = this.queue.then(() => this.arrangeNow(options));
    this.queue = result.catch(() => undefined);
    return result;
  }

  async arrangeNow({ automatic = false } = {}) {
    const listed = this.list().filter((item) => item.url);
    if (!listed.length) throw new Error(t('Add at least one tab with an address.'));
    const found = await this.locate();
    // Вкладку зі змінним ID відкриває людина або автоматизація: який саме ID потрібен, Binder не знає.
    const items = listed.filter((item) => !changingAddress(item) || found.has(item.id));
    if (!items.length) throw new Error(t('Open a page with any ID in the browser first.'));
    const urls = items.map((item) => (changingAddress(item) ? found.get(item.id).url : normalizeUrl(item.url)));
    const order = Object.keys(BROWSER_NAMES);
    const clients = this.bridge.usableClients('any').sort((left, right) => order.indexOf(left.browserId) - order.indexOf(right.browserId));
    const count = (client) => [...found.values()].filter((tab) => tab.clientId === client.clientId).length;
    const client = clients.reduce((best, next) => (count(next) > count(best) ? next : best));
    const opened = await this.bridge.request(client, 'tabs:arrange', {
      payload: {
        automatic,
        tabs: items.map((item, index) => {
          const tab = found.get(item.id);
          return { url: urls[index], tabId: tab?.clientId === client.clientId ? tab.id : null };
        })
      },
      timeoutMs: 30000
    });
    if (!opened) return 0;
    opened.forEach((tab, index) => this.bound.set(items[index].id, { ...tab, clientId: client.clientId, site: siteOf(tab.url) }));
    this.emit('change');
    return items.length;
  }

  /**
   * Вкладка зі змінним ID для кроку. На весь запуск лишається та сама вкладка, навіть якщо людина
   * тим часом подивиться на іншого гравця. Нову шукаємо лише після кліку в іншій вкладці, що міг її відкрити.
   */
  async changingTab(item, session, timeout) {
    const pinned = session.changing?.[item.id];
    const clickedAt = session.clickedAt || 0;
    const newer = (tab) => (tab.lastAccessed || 0) >= clickedAt || (session.current && sameTab(tab, session.current));
    const started = this.now();
    for (;;) {
      await this.locate();
      const tabs = (this.matching.get(item.id) || []).toSorted((left, right) => (right.lastAccessed || 0) - (left.lastAccessed || 0));
      const same = pinned && tabs.find((tab) => sameTab(tab, pinned.tab));
      const settled = pinned ? pinned.at >= clickedAt : !clickedAt;
      const waited = this.now() - started;
      const tab = settled ? same || tabs[0] : tabs.find(newer) || (waited >= 5000 ? same || tabs[0] : null);
      if (tab) {
        session.changing = { ...session.changing, [item.id]: { tab, at: clickedAt } };
        this.bound.set(item.id, tab);
        return tab;
      }
      if (settled || waited >= timeout * 1000) {
        throw new Error(t('No open tab matches “{tag}”. Open it in the browser and try the step again.', { tag: item.name || item.url }));
      }
      await sleep(200);
    }
  }

  /** Вкладка для кроку автоматизації. Якщо її закрили, відкриває знову. */
  async tabFor(id, session = {}, timeout = 15) {
    const item = this.list().find((other) => other.id === id);
    if (item && changingAddress(item)) return this.changingTab(item, session, timeout);
    if (!item || !addressOf(item)) {
      throw new Error(t('The tab chosen for this step is no longer in the Tabs section. Choose another one.'));
    }
    if (!(await this.locate()).has(id)) await this.arrange();
    return this.bound.get(id);
  }

  async go(id) {
    const tab = await this.tabFor(id);
    await this.bridge.request(this.bridge.clientFor(tab), 'tabs:activate', { tabId: tab.id });
  }

  /** Відкриті в браузері вкладки зліва направо, яких ще немає у списку. */
  async newTabs() {
    const tabs = (await this.bridge.tabs('any')).filter((tab) => /^https?:/.test(tab.url));
    this.match(tabs);
    this.emit('change');
    return tabs.filter((tab) => !this.idOf(tab.clientId, tab.id)).sort((left, right) => left.order - right.order);
  }

  start() {
    this.timer = setInterval(() => this.tick().catch(() => undefined), 5000);
  }

  stop() {
    clearInterval(this.timer);
  }

  /** Оновлює вкладки, яким настав час. Не заважає автоматизації та тексту, який людина пише. */
  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = this.now();
      const ready = [];
      const scheduled = this.list().filter((item) => addressOf(item) && Number(item.refresh) > 0);
      for (const id of this.due.keys()) if (!scheduled.some((item) => item.id === id)) this.due.delete(id);
      for (const item of scheduled) {
        const interval = Number(item.refresh) * 60000;
        const due = this.due.get(item.id);
        if (!due || due.interval !== interval) this.due.set(item.id, { interval, at: now + interval });
        else if (due.at <= now) ready.push(item);
      }
      if (!ready.length && now - (this.lookedAt || 0) >= 30000 && this.list().length) {
        this.lookedAt = now;
        await this.locate();
      }
      if (!ready.length || this.isBusy()) return;
      const found = await this.locate();
      for (const item of ready) {
        const tab = found.get(item.id);
        const interval = Number(item.refresh) * 60000;
        if (!tab) {
          this.due.set(item.id, { interval, at: now + interval });
          continue;
        }
        if (this.isBusy()) return;
        const { busy } = await this.bridge.request(this.bridge.clientFor(tab), 'tabs:reload', { tabId: tab.id, payload: { polite: true }, timeoutMs: 40000 });
        if (busy) this.waiting.add(item.id);
        else {
          this.waiting.delete(item.id);
          this.due.set(item.id, { interval, at: this.now() + interval });
        }
        this.emit('change');
      }
    } finally {
      this.ticking = false;
    }
  }
}
