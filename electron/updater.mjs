import { EventEmitter } from 'node:events';
import { t } from '../shared/i18n.mjs';

const EVERY = 4 * 60 * 60 * 1000;

/**
 * Оновлення з GitHub. Сам Binder лише повідомляє про нову версію,
 * а завантажує й встановлює її тоді, коли людина натисне кнопку.
 */
export class Updater extends EventEmitter {
  constructor({ autoUpdater, enabled, isBusy = () => false, beforeInstall = () => undefined }) {
    super();
    Object.assign(this, { autoUpdater, enabled, isBusy, beforeInstall });
    this.state = { phase: 'idle', version: '', percent: 0, error: '' };
    if (!enabled) return;
    autoUpdater.autoDownload = false;
    autoUpdater.on('download-progress', ({ percent }) => this.set({ percent: Math.round(percent) }));
    // Помилку повертає сам виклик; без слухача вона зупинила б програму.
    autoUpdater.on('error', () => undefined);
  }

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('change');
  }

  start() {
    if (!this.enabled) return;
    const quietly = () => this.check({ quiet: true });
    this.timers = [setTimeout(quietly, 10000), setInterval(quietly, EVERY)];
  }

  stop() {
    this.timers?.forEach((timer) => clearTimeout(timer));
  }

  /** quiet — перевірка за розкладом: без інтернету нічого не показує. */
  async check({ quiet = false } = {}) {
    if (!this.enabled) {
      if (!quiet) throw new Error(t('Updates work only in the installed app.'));
      return;
    }
    if (['checking', 'downloading', 'ready'].includes(this.state.phase)) return;
    const before = this.state;
    if (!quiet) this.set({ phase: 'checking', error: '' });
    try {
      const result = await this.autoUpdater.checkForUpdates();
      if (result?.isUpdateAvailable) this.set({ phase: 'available', version: result.updateInfo.version, error: '' });
      else this.set({ phase: quiet ? 'idle' : 'latest', version: '', error: '' });
    } catch (error) {
      if (quiet) this.set(before);
      else this.set({ phase: 'error', error: t('Could not check for updates. Check the internet connection and try again.') });
      console.error(error);
    }
  }

  /** Завантажує нову версію, закриває Binder, встановлює її та відкриває знову. */
  async install() {
    if (this.isBusy()) throw new Error(t('An automation is running. Update when it finishes.'));
    if (this.state.phase === 'available') {
      this.set({ phase: 'downloading', percent: 0, error: '' });
      try {
        await this.autoUpdater.downloadUpdate();
      } catch (error) {
        console.error(error);
        this.set({ phase: 'available' });
        throw new Error(t('Could not download the update. Check the internet connection and try again.'));
      }
      this.set({ phase: 'ready' });
      // Поки файл завантажувався, могла початися автоматизація: тоді чекаємо на ще одне натискання.
      if (this.isBusy()) return;
    }
    if (this.state.phase !== 'ready') return;
    this.beforeInstall();
    this.autoUpdater.quitAndInstall(true, true);
  }
}
