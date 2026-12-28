import React, { useCallback, useEffect, useState } from 'react';
import { msg, t } from '../shared/i18n.mjs';
import { hotkeyLabel } from '../shared/platform.mjs';
import { api } from './lib/api.js';
import { Automations } from './screens/Automations.jsx';
import { History } from './screens/History.jsx';
import { Scene } from './components/Scene.jsx';
import { Settings } from './screens/Settings.jsx';
import { Tabs } from './screens/Tabs.jsx';
import { Templates } from './screens/Templates.jsx';
import { UpdateButton } from './components/Update.jsx';
import { Icon, Switch, ToastProvider, useAutoSavedList, useToast } from './components/ui.jsx';

const SECTIONS = [
  ['templates', msg('Templates')],
  ['automations', msg('Automations')],
  ['tabs', msg('Tabs')],
  ['history', msg('History')],
  ['settings', msg('Settings')]
];

function Sidebar({ section, onSelect, onOpenBrowser, state }) {
  const { settings, bridge } = state;
  const connected = bridge.browsers.filter((browser) => browser.connected);
  return (
    <nav className="sidebar" aria-label={t('Sections')}>
      <div className="brand">Binder</div>
      {SECTIONS.map(([id, label], index) => (
        <button type="button" key={id} className="nav-item" style={{ '--order': index }} aria-current={section === id ? 'page' : undefined} onClick={() => onSelect(id)}>
          <Icon name={id} />{t(label)}
        </button>
      ))}
      <div className="sidebar-status">
        <UpdateButton update={state.update} />
        <div className="status-line">
          <span>{settings.expanderEnabled ? t('Codes are on') : t('Codes are paused')}</span>
          <Switch label={t('Codes are on')} checked={settings.expanderEnabled} onChange={(expanderEnabled) => api.saveSettings({ expanderEnabled })} />
        </div>
        <button type="button" className="status-line link" onClick={onOpenBrowser}>
          <span className={`dot ${connected.length ? 'on' : ''}`} />
          {connected.length ? connected.map((browser) => browser.name).join(', ') : t('No browser connected')}
        </button>
        <p>{t('Find a template anywhere:')}<br /><b>{hotkeyLabel(settings.paletteHotkey)}</b></p>
        <p>{t('Automation buttons:')}<br /><b>{hotkeyLabel(settings.menuHotkey)}</b></p>
      </div>
    </nav>
  );
}

function Workspace() {
  const toast = useToast();
  const [section, setSection] = useState('templates');
  const [state, setState] = useState(null);
  const snippets = useAutoSavedList(api.listSnippets, api.saveSnippets);
  const automations = useAutoSavedList(api.listAutomations, api.saveAutomations);
  const workTabs = useAutoSavedList(api.listWorkTabs, api.saveWorkTabs);

  useEffect(() => {
    api.getState().then(setState).catch(toast);
    return api.onState(setState);
  }, [toast]);

  const [autoConnect, setAutoConnect] = useState(false);
  const openSettings = useCallback((connectNow = false) => {
    setSection('settings');
    setAutoConnect(connectNow);
    requestAnimationFrame(() => document.getElementById('browser')?.scrollIntoView());
  }, []);

  if (!state || !snippets.items || !automations.items || !workTabs.items) return <div className="loading">{t('Loading…')}</div>;

  return (
    <div className="app">
      <Scene section={section} />
      <Sidebar section={section} onSelect={(id) => { setAutoConnect(false); setSection(id); }} onOpenBrowser={() => openSettings()} state={state} />
      <main>
        {state.needsAccess && (
          <div className="banner">
            <span>{t('Your Mac has to allow Binder to type for you. Turn Binder on in System Settings, Privacy & Security, Accessibility. Codes will start working at once.')}</span>
            <button type="button" className="button small" onClick={() => api.allowAccess().catch(toast)}>{t('Open System Settings')}</button>
          </div>
        )}
        {state.keyboardError && <div className="banner error">{state.keyboardError}</div>}
        {state.recovered.length > 0 && (
          <div className="banner error">
            {t('One of the data files was damaged, so Binder opened a backup copy. Daily backups are in the data folder.')}
            <button type="button" className="button small" onClick={() => api.openDataFolder().catch(toast)}>{t('Open folder')}</button>
          </div>
        )}
        {section === 'templates' && <Templates list={snippets} automations={automations.items} />}
        {section === 'automations' && <Automations list={automations} snippets={snippets.items} workTabs={workTabs.items} state={state} onOpenSettings={() => openSettings(true)} />}
        {section === 'tabs' && <Tabs list={workTabs} state={state} onOpenSettings={() => openSettings(true)} />}
        {section === 'history' && <History />}
        {section === 'settings' && <Settings state={state} snippets={snippets} autoConnect={autoConnect} />}
      </main>
    </div>
  );
}

export function App() {
  return <ToastProvider><Workspace /></ToastProvider>;
}
