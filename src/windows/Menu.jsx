import React, { useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n.mjs';
import { api } from '../lib/api.js';

/** Маленьке вікно з кнопками: кожна запускає свою автоматизацію. Список завжди такий, як у розділі «Автоматизації». */
export function Menu() {
  const [automations, setAutomations] = useState(null);
  const [run, setRun] = useState(null);
  const [error, setError] = useState('');
  const timer = useRef(null);

  useEffect(() => {
    api.listAutomations().then(setAutomations);
    api.getState().then((state) => setRun((current) => current || state.run));
    const stopList = api.onAutomations(setAutomations);
    const stopRun = api.onRun(setRun);
    return () => {
      stopList();
      stopRun();
    };
  }, []);
  if (!automations) return null;

  const busy = Boolean(run) && !['completed', 'canceled'].includes(run.phase);
  const launch = async (id) => {
    clearTimeout(timer.current);
    setError('');
    try {
      await api.launchAutomation(id);
    } catch (problem) {
      setError(problem.message);
      timer.current = setTimeout(() => setError(''), 6000);
    }
  };
  const shown = automations.filter((automation) => automation.inMenu !== false);

  return (
    <div className="menu">
      <header><strong>Binder</strong></header>
      <div className="menu-buttons">
        {shown.map((automation) => {
          const own = run?.automationId === automation.id;
          const active = own && busy;
          return (
            <button type="button" key={automation.id} className={active ? 'active' : own && run.phase === 'completed' ? 'finished' : ''} disabled={busy || !automation.steps.length} title={automation.name} onClick={() => launch(automation.id)}>
              {active && <i style={{ width: `${(run.index / run.steps.length) * 100}%` }} />}
              <span>{automation.name || t('Untitled')}</span>
              {active && <small>{run.phase === 'running' ? `${run.index + 1} / ${run.steps.length}` : t('Waiting for you')}</small>}
            </button>
          );
        })}
        {!shown.length && <p className="empty">{t('No automations here yet. Create one in Binder, and its button will appear.')}</p>}
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
    </div>
  );
}
