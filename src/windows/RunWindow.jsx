import React, { useEffect, useState } from 'react';
import { t } from '../../shared/i18n.mjs';
import { api } from '../lib/api.js';
import { RUN_STATUS } from '../screens/History.jsx';
import { IconButton } from '../components/ui.jsx';

export function RunWindow() {
  const [run, setRun] = useState(null);
  useEffect(() => {
    api.getState().then((state) => setRun((current) => current || state.run));
    return api.onRun(setRun);
  }, []);
  if (!run) return null;

  const control = (action) => () => api.controlRun(action);
  const { phase } = run;
  const finished = phase === 'completed' || phase === 'canceled';
  const step = run.steps[run.index];
  const total = run.steps.length;

  return (
    <div className={`run-window ${phase}`}>
      <header>
        <strong>{run.name}</strong>
        <span className={`badge ${phase}`}>{t(RUN_STATUS[phase])}</span>
        {finished && <IconButton icon="close" label={t('Close')} onClick={() => api.hideRun()} />}
      </header>
      <progress max={total} value={finished && phase === 'completed' ? total : run.index} aria-label={t('Completed steps')} />
      <div className="run-message">
        {phase === 'failed' && <p className="error-text">{run.error}</p>}
        {phase === 'manual' && <p><b>{run.instruction}</b></p>}
        {phase === 'confirm' && <p>{t('Do this step?')}<br /><b>{step?.name}</b></p>}
        {(phase === 'running' || phase === 'paused') && <p>{t('Step {number} of {total}', { number: Math.min(run.index + 1, total), total })}<br /><b>{step?.name}</b></p>}
        {phase === 'completed' && <p>{t('All steps are done.')}</p>}
        {phase === 'canceled' && <p>{t('The automation was stopped.')}</p>}
      </div>
      {!finished && (
        <footer>
          <button type="button" className="button" onClick={control('cancel')}>{t('Stop')}</button>
          {phase === 'running' && <button type="button" className="button" onClick={control('pause')}>{t('Pause')}</button>}
          {['failed', 'confirm'].includes(phase) && <button type="button" className="button" onClick={control('skip')}>{t('Skip')}</button>}
          {phase === 'failed' && <button type="button" className="button primary" onClick={control('retry')}>{t('Try again')}</button>}
          {['manual', 'paused'].includes(phase) && <button type="button" className="button primary" onClick={control('continue')}>{t('Continue')}</button>}
          {phase === 'confirm' && <button type="button" className="button primary" onClick={control('continue')}>{t('Do it')}</button>}
        </footer>
      )}
    </div>
  );
}
