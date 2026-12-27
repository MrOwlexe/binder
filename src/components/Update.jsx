import React from 'react';
import { t } from '../../shared/i18n.mjs';
import { api } from '../lib/api.js';
import { useToast } from './ui.jsx';

/** Кнопка, що веде від «є нова версія» до встановлення. Нічого не показує, коли оновлювати нема чого. */
export function UpdateButton({ update, className = 'button primary' }) {
  const toast = useToast();
  if (!['available', 'downloading', 'ready'].includes(update.phase)) return null;
  const downloading = update.phase === 'downloading';
  const text = {
    available: t('Update to {version}', { version: update.version }),
    downloading: t('Downloading… {percent}%', { percent: update.percent }),
    ready: t('Restart and update')
  }[update.phase];
  return <button type="button" className={className} disabled={downloading} onClick={() => api.installUpdate().catch(toast)}>{text}</button>;
}

export function UpdateCheck({ update }) {
  const toast = useToast();
  const button = <UpdateButton update={update} className="button primary" />;
  if (['available', 'downloading', 'ready'].includes(update.phase)) return button;
  const checking = update.phase === 'checking';
  return <button type="button" className="button" disabled={checking} onClick={() => api.checkForUpdate().catch(toast)}>{checking ? t('Checking…') : t('Check for updates')}</button>;
}
