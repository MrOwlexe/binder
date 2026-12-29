import { t } from '../../shared/i18n.mjs';

// У програмі доступний window.binder. У звичайному браузері працює заглушка для перегляду інтерфейсу.

function previewApi() {
  const read = (key, fallback) => JSON.parse(localStorage.getItem(`binder.${key}`) || 'null') ?? fallback;
  const write = (key, value) => localStorage.setItem(`binder.${key}`, JSON.stringify(value));
  const never = () => () => undefined;
  const unavailable = async () => {
    throw new Error(t('This only works in the Binder app.'));
  };
  const stateListeners = new Set();
  const state = () => ({
    settings: {
      language: 'en',
      expanderEnabled: true,
      expandMode: 'instant',
      paletteHotkey: 'Control+Shift+Space',
      menuHotkey: 'Control+Shift+Q',
      restoreClipboard: true,
      launchAtLogin: false,
      closeToTray: true,
      openWorkTabs: false,
      typingSpeed: 40,
      ...read('settings', {})
    },
    version: 'preview',
    platform: 'win32',
    recovered: [],
    needsAccess: false,
    canLaunchAtLogin: true,
    installedBrowsers: ['chrome'],
    bridge: { listening: true, error: null, browsers: [{ id: 'chrome', name: 'Google Chrome', connected: false, outdated: false }] },
    workTabs: {},
    stats: read('stats', {}),
    update: { phase: 'idle', version: '', percent: 0, error: '' },
    run: null
  });
  return {
    getState: async () => state(),
    onState: (callback) => {
      stateListeners.add(callback);
      return () => stateListeners.delete(callback);
    },
    onPointer: (callback) => {
      const listener = (event) => callback({ x: event.clientX, y: event.clientY });
      window.addEventListener('pointermove', listener);
      return () => window.removeEventListener('pointermove', listener);
    },
    listSnippets: async () => read('snippets', []),
    saveSnippets: async (snippets) => write('snippets', snippets),
    onSnippets: never,
    copySnippet: unavailable,
    exportSnippets: unavailable,
    listAutomations: async () => read('automations', []),
    onAutomations: never,
    saveAutomations: async (automations) => write('automations', automations),
    chooseAutomationFiles: unavailable,
    exportAutomation: unavailable,
    listWorkTabs: async () => read('workTabs', []),
    saveWorkTabs: async (tabs) => write('workTabs', tabs),
    openWorkTabs: unavailable,
    locateWorkTabs: async () => undefined,
    goToWorkTab: unavailable,
    listBrowserTabs: unavailable,
    listHistory: async () => read('history', []),
    clearHistory: async () => write('history', []),
    onHistory: never,
    saveSettings: async (patch) => {
      write('settings', { ...read('settings', {}), ...patch });
      stateListeners.forEach((callback) => callback(state()));
    },
    allowAccess: unavailable,
    checkForUpdate: unavailable,
    installUpdate: unavailable,
    openDataFolder: unavailable,
    startPicker: unavailable,
    startRecorder: unavailable,
    stopMode: async () => undefined,
    onPageEvent: never,
    setUpBrowser: async (id) => ({ id: id || 'chrome', running: true }),
    checkBrowser: unavailable,
    copyText: (text) => navigator.clipboard.writeText(text),
    launchAutomation: unavailable,
    controlRun: unavailable,
    hideRun: unavailable,
    onRun: never,
    onPalette: never,
    paletteReady: async () => ({ mode: 'search', snippets: read('snippets', []), automations: read('automations', []) }),
    paletteChoose: unavailable,
    paletteSubmit: unavailable,
    paletteHide: async () => undefined,
    openMain: unavailable
  };
}

export const api = window.binder || previewApi();
