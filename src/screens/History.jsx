import React, { useEffect, useState } from 'react';
import { getLanguage, LOCALES, msg, plural, t } from '../../shared/i18n.mjs';
import { matchesQuery } from '../../shared/templates.mjs';
import { api } from '../lib/api.js';
import { Hero } from '../components/Hero.jsx';
import { Icon, useToast } from '../components/ui.jsx';

export const RUN_STATUS = {
  completed: msg('Completed'),
  failed: msg('Failed'),
  canceled: msg('Stopped'),
  running: msg('In progress'),
  paused: msg('Paused'),
  manual: msg('Waiting for a check'),
  confirm: msg('Waiting for permission'),
  'waiting-for-user': msg('Not finished')
};
const STEP_STATUS = { completed: msg('done'), failed: msg('error'), skipped: msg('skipped'), canceled: msg('stopped') };

function Run({ record }) {
  const [open, setOpen] = useState(false);
  const done = record.steps?.filter((step) => step.status === 'completed').length || 0;
  const values = Object.entries(record.variables || record.inputs || {}).filter(([, value]) => value !== '');
  const error = record.steps?.find((step) => step.error)?.error?.replace(/^Error invoking remote method '[^']+': Error: /, '');
  return (
    <li className="run">
      <button type="button" className="run-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`badge ${record.status}`}>{t(RUN_STATUS[record.status] || record.status)}</span>
        <strong>{record.automationName}</strong>
        <span className="muted">{t('{done} of {total}', { done, total: plural(record.steps?.length || 0, 'ofSteps') })}</span>
        <time className="muted" dateTime={record.startedAt}>{new Date(record.startedAt).toLocaleString(LOCALES[getLanguage()], { dateStyle: 'medium', timeStyle: 'short' })}</time>
      </button>
      {error && <p className="error-text">{error}</p>}
      {open && (
        <div className="run-details">
          <ol>{record.steps?.map((step, index) => <li key={step.id || index}>{step.name}{STEP_STATUS[step.status] && <span className="muted"> — {t(STEP_STATUS[step.status])}</span>}</li>)}</ol>
          {values.length > 0 && <dl>{values.map(([name, value]) => <React.Fragment key={name}><dt>{name}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></React.Fragment>)}</dl>}
        </div>
      )}
    </li>
  );
}

export function History() {
  const toast = useToast();
  const [records, setRecords] = useState(null);
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    api.listHistory().then(setRecords).catch(toast);
    return api.onHistory(setRecords);
  }, [toast]);

  if (!records) return null;
  const visible = records.filter((record) => matchesQuery(query, [record.automationName, t(RUN_STATUS[record.status] || ''), JSON.stringify(record.variables)]));
  return (
    <>
      <Hero lit={plural(records.length, 'run')} dim={t('in the log')}>
          <div className="search-box"><Icon name="search" /><input type="search" aria-label={t('Search the history')} placeholder={t('Name or value')} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          {confirming
            ? <button type="button" className="button danger" onBlur={() => setConfirming(false)} onClick={() => api.clearHistory().then(() => { setRecords([]); setConfirming(false); }).catch(toast)}>{t('Really clear?')}</button>
            : <button type="button" className="button" disabled={!records.length} onClick={() => setConfirming(true)}>{t('Clear')}</button>}
      </Hero>
      <div className="page">
      {visible.length
        ? <ul className="runs">{visible.map((record) => <Run record={record} key={record.id} />)}</ul>
        : <p className="empty">{records.length ? t('Nothing found.') : t('Automation runs will appear here: what was done and where something went wrong.')}</p>}
      </div>
    </>
  );
}
