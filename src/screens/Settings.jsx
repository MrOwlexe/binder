import React, { useEffect, useState } from 'react';
import { LANGUAGES, t } from '../../shared/i18n.mjs';
import { hotkeyLabel, keys } from '../../shared/platform.mjs';
import { api } from '../lib/api.js';
import { Hero } from '../components/Hero.jsx';
import { serializeTemplates } from '../lib/templatesTransfer.mjs';
import { UpdateCheck } from '../components/Update.jsx';
import { Switch, useToast } from '../components/ui.jsx';

function Row({ title, hint, children, error }) {
  return (
    <div className="setting">
      <div><strong>{title}</strong>{hint && <p>{hint}</p>}{error && <p className="error-text">{error}</p>}</div>
      {children}
    </div>
  );
}

const NAMED_KEYS = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };

/** Комбінація читається за фізичною клавішею, тому розкладка не має значення. */
function acceleratorFrom(event) {
  const modifiers = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  const { code, key } = event;
  const main = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : /^F\d+$/.test(code) ? code : NAMED_KEYS[key];
  const isFunctionKey = /^F\d+$/.test(code);
  if (!main || (!isFunctionKey && !modifiers.some((modifier) => modifier !== 'Shift'))) return null;
  return [...modifiers, main].join('+');
}

function HotkeyInput({ value, onChange }) {
  const [listening, setListening] = useState(false);
  return (
    <button
      type="button"
      className="button hotkey"
      onClick={() => setListening(true)}
      onBlur={() => setListening(false)}
      onKeyDown={(event) => {
        if (!listening) return;
        event.preventDefault();
        if (event.key === 'Escape') {
          setListening(false);
          return;
        }
        const accelerator = acceleratorFrom(event);
        if (!accelerator) return;
        setListening(false);
        onChange(accelerator);
      }}
    >
      {listening ? t('Press a key combination…') : hotkeyLabel(value)}
    </button>
  );
}

/** Покрокове під’єднання: Binder готує все сам і чекає, доки розширення відгукнеться. */
function ConnectGuide({ browser, running, onRestart, onClose }) {
  if (browser.connected && !browser.stale) {
    return (
      <div className="guide done" role="status">
        <p><b>{t('{browser} is connected. Everything is ready.', { browser: browser.name })}</b></p>
        <button type="button" className="button small" onClick={onClose}>{t('Close')}</button>
      </div>
    );
  }
  return (
    <div className="guide">
      <ol>
        <li>
          {running ? t('Binder opened a new tab in your {browser}.', { browser: browser.name }) : t('Binder started {browser}.', { browser: browser.name })}{' '}
          {t('Press {keys} there. The address is already copied.', { keys: keys(browser.id === 'chrome' ? 'Ctrl+V, Enter' : 'Ctrl+L, Ctrl+V, Enter') })}
        </li>
        <li>{t('Turn on “Developer mode” and leave it on. Without it the browser switches the extension off.')}</li>
        <li>{browser.stale || browser.outdated
          ? t('Remove the old Binder Bridge, then drag the highlighted folder onto the page.')
          : t('Drag the highlighted folder onto the page.')} <code>binder-bridge-extension</code></li>
      </ol>
      <div className="guide-foot">
        <span className="waiting" role="status"><span className="dot" />{t('Waiting for the browser…')}</span>
        <button type="button" className="button small" onClick={onRestart}>{t('Open it again')}</button>
        <button type="button" className="button small" onClick={onClose}>{t('Cancel')}</button>
      </div>
    </div>
  );
}

function BrowserSetup({ bridge, installed, autoConnect }) {
  const toast = useToast();
  const [connecting, setConnecting] = useState(null);
  const [checking, setChecking] = useState(null);
  const [searching, setSearching] = useState(false);
  /** Без id Binder сам знаходить браузер, який уже відкритий. */
  const connect = async (id) => {
    setSearching(true);
    try {
      setConnecting(await api.setUpBrowser(id));
    } catch (error) {
      toast(error);
    }
    setSearching(false);
  };
  useEffect(() => {
    if (autoConnect) connect();
  }, [autoConnect]);
  const check = async (browser) => {
    setChecking(browser.id);
    try {
      const { tabs, milliseconds } = await api.checkBrowser(browser.id);
      toast(t('{browser} works: it answered in {milliseconds} ms, open sites: {tabs}', { browser: browser.name, milliseconds, tabs }));
    } catch (error) {
      toast(error);
    }
    setChecking(null);
  };
  const shown = bridge.browsers.filter((browser) => installed.includes(browser.id) || browser.connected || browser.outdated);
  const statusOf = (browser) => {
    if (browser.outdated || browser.stale) return t('extension needs an update');
    return browser.connected ? t('connected') : t('not connected');
  };
  return (
    <section className="block" id="browser">
      <h2>{t('Browser')}</h2>
      {bridge.error && <p className="banner error">{bridge.error}</p>}
      {!shown.length && <p className="muted">{t('Chrome, Edge or Opera was not found on this computer.')}</p>}
      {!connecting && shown.length > 0 && !shown.some((browser) => browser.connected) && (
        <div className="connect-main">
          <button type="button" className="button primary" disabled={searching} onClick={() => connect()}>{searching ? t('Looking for your browser…') : t('Connect my browser')}</button>
          <span className="muted">{t('Binder will use the browser that is already open.')}</span>
        </div>
      )}
      <ul className="browsers">
        {shown.map((browser) => (
          <li key={browser.id}>
            <div className="browser-row">
              <span className={`dot ${browser.connected ? 'on' : ''}`} />{browser.name}
              <span className="muted">{statusOf(browser)}</span>
              {browser.connected && !browser.stale
                ? <button type="button" className="button small" disabled={checking === browser.id} onClick={() => check(browser)}>{t('Check')}</button>
                : connecting?.id !== browser.id && <button type="button" className="button small" disabled={searching} onClick={() => connect(browser.id)}>{browser.outdated || browser.stale ? t('Update') : t('Connect')}</button>}
            </div>
            {connecting?.id === browser.id && <ConnectGuide browser={browser} running={connecting.running} onRestart={() => connect(browser.id)} onClose={() => setConnecting(null)} />}
          </li>
        ))}
      </ul>
      <p className="muted">{t('You connect a browser once. After that the extension updates itself together with Binder.')} {t('The extension only talks to Binder on this computer and sends nothing to the internet.')}</p>
    </section>
  );
}

export function Settings({ state, snippets, autoConnect }) {
  const toast = useToast();
  const { settings } = state;
  const save = (patch) => api.saveSettings(patch).catch(toast);
  const exportAll = () => api.exportSnippets(serializeTemplates(snippets.items)).then((file) => file && toast(t('Backup saved'))).catch(toast);

  return (
    <>
      <Hero lit={t('Settings')} dim={t('the way you like it')} />
      <div className="page">
      <section className="block">
        <Row title={t('Language')} hint={t('Changes the app right away. Your templates stay as they are.')}>
          <div className="segments" role="group" aria-label={t('Language')}>
            {LANGUAGES.map(([code, name]) => (
              <button type="button" key={code} lang={code} aria-pressed={settings.language === code} onClick={() => save({ language: code })}>{name}</button>
            ))}
          </div>
        </Row>
      </section>
      <section className="block">
        <h2>{t('Inserting templates')}</h2>
        <Row title={t('Codes are on')} hint={t('A typed code is replaced with the template text in any app.')}>
          <Switch label={t('Codes are on')} checked={settings.expanderEnabled} onChange={(expanderEnabled) => save({ expanderEnabled })} />
        </Row>
        <Row title={t('When a code fires')} hint={t('If a code sometimes fires by accident, choose “After a space”.')}>
          <select aria-label={t('When a code fires')} value={settings.expandMode} onChange={(event) => save({ expandMode: event.target.value })}>
            <option value="instant">{t('Right away')}</option>
            <option value="space">{t('After a space')}</option>
          </select>
        </Row>
        <Row title={t('Quick search')} hint={t('Opens template search on top of any app. Click to change the shortcut.')} error={state.hotkeyError}>
          <HotkeyInput value={settings.paletteHotkey} onChange={(paletteHotkey) => save({ paletteHotkey })} />
        </Row>
        <Row title={t('Automation menu')} hint={t('A small window with a button for each automation. The same shortcut closes it. F1 to F12 also work on their own.')} error={state.menuHotkeyError}>
          <HotkeyInput value={settings.menuHotkey} onChange={(menuHotkey) => save({ menuHotkey })} />
        </Row>
        <Row title={t('Restore the clipboard')} hint={t('After a template is inserted, the clipboard again holds what you had copied.')}>
          <Switch label={t('Restore the clipboard')} checked={settings.restoreClipboard} onChange={(restoreClipboard) => save({ restoreClipboard })} />
        </Row>
      </section>
      <BrowserSetup bridge={state.bridge} installed={state.installedBrowsers} autoConnect={autoConnect} />
      <section className="block">
        <h2>{t('App')}</h2>
        <Row title={t('Version {version}', { version: state.version })} hint={state.update.phase === 'latest' ? t('This is the latest version.') : t('Binder downloads updates from GitHub. Your templates and automations stay as they are.')} error={state.update.error}>
          <UpdateCheck update={state.update} />
        </Row>
        <Row title={t('Start with the computer')} hint={state.canLaunchAtLogin ? t('Binder will open minimized next to the clock.') : t('Available in the installed app.')}>
          <Switch label={t('Start with the computer')} checked={settings.launchAtLogin} onChange={(launchAtLogin) => save({ launchAtLogin })} />
        </Row>
        <Row title={t('Keep working after the window is closed')} hint={t('Codes will keep firing. To quit, use the icon next to the clock.')}>
          <Switch label={t('Keep working after the window is closed')} checked={settings.closeToTray} onChange={(closeToTray) => save({ closeToTray })} />
        </Row>
        <Row title={t('Template backup')} hint={t('Binder makes a backup every day and keeps the last 14.')}>
          <div className="actions">
            <button type="button" className="button" onClick={exportAll}>{t('Save to file')}</button>
            <button type="button" className="button" onClick={() => api.openDataFolder().catch(toast)}>{t('Data folder')}</button>
          </div>
        </Row>
      </section>
      </div>
    </>
  );
}
