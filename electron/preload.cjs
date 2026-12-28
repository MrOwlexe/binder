const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => async (...args) => {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (result.error) throw new Error(result.error);
  return result.value;
};
const on = (channel) => (callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('binder', {
  getState: call('state:get'),
  onState: on('state'),
  onPointer: on('pointer'),

  listSnippets: call('snippets:list'),
  saveSnippets: call('snippets:save'),
  onSnippets: on('snippets'),
  copySnippet: call('snippets:copy'),
  exportSnippets: call('snippets:export'),

  listAutomations: call('automations:list'),
  onAutomations: on('automations'),
  saveAutomations: call('automations:save'),
  chooseAutomationFiles: call('automations:choose-files'),
  exportAutomation: call('automations:export'),

  listWorkTabs: call('tabs:list'),
  saveWorkTabs: call('tabs:save'),
  openWorkTabs: call('tabs:open-all'),
  locateWorkTabs: call('tabs:locate'),
  goToWorkTab: call('tabs:go'),
  listBrowserTabs: call('tabs:browser'),

  listHistory: call('history:list'),
  clearHistory: call('history:clear'),
  onHistory: on('history'),

  checkForUpdate: call('update:check'),
  installUpdate: call('update:install'),
  saveSettings: call('settings:save'),
  allowAccess: call('app:allow-access'),
  openDataFolder: call('app:open-data'),

  startPicker: call('browser:pick'),
  startRecorder: call('browser:record'),
  stopMode: call('browser:stop-mode'),
  onPageEvent: on('page-event'),
  setUpBrowser: call('browser:setup'),
  checkBrowser: call('browser:check'),
  copyText: call('app:copy-text'),

  launchAutomation: call('run:launch'),
  controlRun: call('run:control'),
  hideRun: call('run:hide'),
  onRun: on('run'),

  onPalette: on('palette'),
  paletteReady: call('palette:ready'),
  paletteChoose: call('palette:choose'),
  paletteSubmit: call('palette:submit'),
  paletteHide: call('palette:hide'),
  openMain: call('app:open-main')
});
