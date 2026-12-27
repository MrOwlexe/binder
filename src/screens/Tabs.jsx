import React, { useEffect, useState } from 'react';
import { changingAddress, changingPart, patternText, workTabFrom } from '../../shared/addresses.mjs';
import { plural, t } from '../../shared/i18n.mjs';
import { api } from '../lib/api.js';
import { Hero } from '../components/Hero.jsx';
import { Icon, IconButton, Modal, SaveStatus, Switch, uid, useToast } from '../components/ui.jsx';

const INTERVALS = [0.5, 1, 2, 5, 10, 15, 30, 60];

const siteName = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};

function OpenTabPicker({ tabs, onChoose, onClose }) {
  return (
    <Modal title={t('Which tab to add?')} onClose={onClose} wide>
      {!tabs.length && <p className="muted">{t('No sites are open in the browser.')}</p>}
      <div className="option-list">
        {tabs.map((tab) => (
          <button type="button" key={`${tab.clientId}-${tab.id}`} onClick={() => onChoose(tab)}><strong>{tab.title || tab.url}</strong><span>{siteName(tab.url)}</span></button>
        ))}
      </div>
    </Modal>
  );
}

function place(live, changing) {
  if (live.open) return t('Open in the browser. Go to it');
  return changing ? t('Not open. Open any page like this in the browser') : t('Not open. Open it');
}

export function Tabs({ list, state, onOpenSettings }) {
  const toast = useToast();
  const { items, update, status, flush } = list;
  const [choices, setChoices] = useState(null);
  const [opening, setOpening] = useState(false);
  const connected = state.bridge.browsers.some((browser) => browser.connected);
  const filled = items.some((item) => item.url.trim());

  useEffect(() => {
    if (connected) api.locateWorkTabs().catch(() => undefined);
  }, [connected]);

  const patch = (id, change) => update((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)));
  const add = (item = {}) => update((current) => [...current, { id: uid('tab'), name: '', url: '', refresh: 0, ...item }]);
  const move = (index, offset) => update((current) => {
    const next = [...current];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    return next;
  });
  const remove = (item, index) => {
    update((current) => current.filter((other) => other.id !== item.id));
    toast(t('Tab removed from the list'), { label: t('Undo'), run: () => update((current) => [...current.slice(0, index), item, ...current.slice(index)]) });
  };
  const copyOpen = async () => {
    try {
      await flush();
      // Кілька відкритих гравців — це один і той самий тег.
      const patterns = new Set();
      const added = (await api.listBrowserTabs())
        .map((tab) => ({ id: uid('tab'), ...workTabFrom(tab) }))
        .filter((item) => {
          const part = changingAddress(item);
          const key = part && patternText(part);
          if (!key) return true;
          if (patterns.has(key)) return false;
          patterns.add(key);
          return true;
        });
      if (!added.length) {
        toast(t('All open tabs are already in the list.'));
        return;
      }
      const ids = new Set(added.map((item) => item.id));
      update((current) => [...current, ...added]);
      toast(t('Added: {tabs}', { tabs: plural(added.length, 'tab') }), { label: t('Undo'), run: () => update((current) => current.filter((item) => !ids.has(item.id))) });
    } catch (error) {
      toast(error);
    }
  };
  const openAll = async () => {
    setOpening(true);
    try {
      await flush();
      await api.openWorkTabs();
      toast(t('The tabs are open and in order.'));
    } catch (error) {
      toast(error);
    } finally {
      setOpening(false);
    }
  };
  const go = async (id) => {
    try {
      await flush();
      await api.goToWorkTab(id);
    } catch (error) {
      toast(error);
    }
  };

  return (
    <>
      <Hero lit={plural(items.length, 'tab')} dim={t('in their places')}>
        <button type="button" className="button" disabled={!connected} title={connected ? undefined : t('Connect a browser first')} onClick={copyOpen}><Icon name="copy" />{t('Copy my open tabs')}</button>
        <button type="button" className="button primary" disabled={!connected || !filled || opening} title={connected ? undefined : t('Connect a browser first')} onClick={openAll}><Icon name="play" />{opening ? t('Opening…') : t('Open all in order')}</button>
      </Hero>
      <div className="page">
        {!connected && (
          <div className="banner">
            <span>{t('Connect a browser so that Binder can open and refresh tabs.')}</span>
            <button type="button" className="button small" onClick={onOpenSettings}>{t('Connect')}</button>
          </div>
        )}
        <section className="block wide-block">
          <div className="block-head">
            <p className="muted">{t('Number 1 is the leftmost tab in the browser. Use the tag to choose the tab in automation steps.')}</p>
            <SaveStatus status={status} />
          </div>
          <ol className="work-tabs">
            {items.map((item, index) => {
              const live = state.workTabs?.[item.id] || {};
              const part = changingPart(item.url);
              const changing = changingAddress(item);
              return (
                <li key={item.id}>
                  <span className="step-number">{index + 1}</span>
                  <input aria-label={t('Tag')} value={item.name} placeholder={siteName(item.url) || t('Tag')} onChange={(event) => patch(item.id, { name: event.target.value })} />
                  <input aria-label={t('Address')} value={item.url} placeholder="https://mail.google.com" spellCheck="false" onChange={(event) => patch(item.id, { url: event.target.value })} onBlur={(event) => patch(item.id, { url: event.target.value.trim() })} />
                  <select aria-label={t('Refresh')} value={item.refresh || 0} onChange={(event) => patch(item.id, { refresh: Number(event.target.value) })}>
                    <option value={0}>{t('Do not refresh')}</option>
                    {INTERVALS.map((minutes) => <option value={minutes} key={minutes}>{minutes < 1 ? t('Every 30 seconds') : t('Every {minutes} min', { minutes })}</option>)}
                  </select>
                  <span className="actions">
                    <button type="button" className="icon-button" disabled={!connected || !item.url.trim()} title={place(live, changing)} aria-label={place(live, changing)} onClick={() => go(item.id)}><span className={`dot ${live.open && connected ? 'on' : ''}`} /></button>
                    <IconButton icon="up" label={t('Move up')} disabled={index === 0} onClick={() => move(index, -1)} />
                    <IconButton icon="down" label={t('Move down')} disabled={index === items.length - 1} onClick={() => move(index, 1)} />
                    <IconButton icon="trash" label={t('Remove from the list')} onClick={() => remove(item, index)} />
                  </span>
                  {part && (
                    <label className="check changing">
                      <input type="checkbox" checked={Boolean(changing)} disabled={part.id === '*'} onChange={(event) => patch(item.id, { changing: event.target.checked })} />
                      <span>{t('The ID here is different every time')}</span>
                      {changing && <code>{patternText(changing)}</code>}
                      {changing && live.current && connected && <span className="muted">{t('now: {id}', { id: live.current })}</span>}
                    </label>
                  )}
                  {live.waiting && <span className="field-note warning">{t('Waits with the refresh: there is text you have not finished on the page.')}</span>}
                </li>
              );
            })}
          </ol>
          {!items.length && <p className="empty">{t('Add the tabs you always need at work. Binder will open them in this order and refresh the ones you choose.')}</p>}
          <div className="actions">
            <button type="button" className="button" disabled={!connected} title={connected ? undefined : t('Connect a browser first')} onClick={() => api.listBrowserTabs().then(setChoices).catch(toast)}><Icon name="plus" />{t('Add an open tab')}</button>
            <button type="button" className="button" onClick={() => add()}><Icon name="plus" />{t('Add an address')}</button>
          </div>
        </section>
        <div className="switch-line">
          <Switch label={t('Open these tabs when the browser starts')} checked={state.settings.openWorkTabs} onChange={(openWorkTabs) => api.saveSettings({ openWorkTabs }).catch(toast)} />
          {t('Open these tabs when the browser starts')}
        </div>
      </div>
      {choices && <OpenTabPicker tabs={choices} onClose={() => setChoices(null)} onChoose={(tab) => { add(workTabFrom(tab)); setChoices(null); }} />}
    </>
  );
}
