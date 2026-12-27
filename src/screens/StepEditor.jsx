import React from 'react';
import { t } from '../../shared/i18n.mjs';
import { stepName, stepType } from '../../shared/steps.mjs';
import { searchSnippets, snippetTitle } from '../../shared/templates.mjs';
import { Field, Icon } from '../components/ui.jsx';

function TemplateSelect({ step, snippets, onChange }) {
  return (
    <>
      <Field label={t('Template')}>
        <select value={step.snippetId || ''} onChange={(event) => onChange({ snippetId: event.target.value })}>
          <option value="">{t('Choose a template')}</option>
          {searchSnippets(snippets, '').map((snippet) => <option value={snippet.id} key={snippet.id}>{[snippet.trigger, snippetTitle(snippet)].filter(Boolean).join(' · ')}</option>)}
        </select>
      </Field>
      <label className="check"><input type="checkbox" checked={step.useFormatting !== false} onChange={(event) => onChange({ useFormatting: event.target.checked })} />{t('Keep formatting')}</label>
    </>
  );
}

/** Поле, у яке можна підставити значення з попередніх кроків. */
function ValueField({ label, value, names, onChange, placeholder }) {
  return (
    <div className="value-field">
      <Field label={label}><input value={value || ''} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></Field>
      {names.length > 0 && (
        <div className="chip-row">
          {t('Add a value:')}
          {names.map((name) => <button type="button" className="insert-chip" key={name} onClick={() => onChange(`${value || ''}{{${name}}}`)}>{name}</button>)}
        </div>
      )}
    </div>
  );
}

function Target({ step, optional, picking, onPick, onCancelPick, disabled }) {
  const chosen = step.selector || step.targetText;
  return (
    <div className="target">
      <div>
        <span className="field-label">{t('Element on the page')}</span>
        {chosen
          ? <strong className={step.targetLabel ? '' : 'mono'}>{step.targetLabel || step.targetText || step.selector}</strong>
          : <span className="muted">{optional ? t('Where the cursor is now') : t('Not chosen yet')}</span>}
        {chosen && step.site && <span className="muted"> {t('on {site}', { site: step.site })}</span>}
      </div>
      {picking
        ? <button type="button" className="button" onClick={onCancelPick}>{t('Stop choosing')}</button>
        : <button type="button" className={chosen ? 'button' : 'button primary'} onClick={onPick} disabled={disabled} title={disabled ? t('Connect a browser first') : undefined}><Icon name="target" />{chosen ? t('Choose another') : t('Show on the page')}</button>}
    </div>
  );
}

/** «2 · Пошта»: номер і тег робочої вкладки. */
export function workTabLabel(workTabs, id) {
  const index = workTabs.findIndex((tab) => tab.id === id);
  if (index < 0) return '';
  return `${index + 1} · ${workTabs[index].name || workTabs[index].url}`;
}

export function StepEditor({ step, names, snippets, workTabs, connected, picking, onChange, onPick, onCancelPick }) {
  const { target } = stepType(step.type);
  const set = (key) => (value) => onChange({ [key]: value });
  const input = (key) => ({ value: step[key] ?? '', onChange: (event) => onChange({ [key]: event.target.value }) });

  const inTab = target || ['openPage', 'reloadPage'].includes(step.type);

  return (
    <div className="step-editor">
      {inTab && (workTabs.length > 0 || step.workTab) && (
        <Field label={t('In which tab')}>
          <select value={step.workTab || ''} onChange={(event) => set('workTab')(event.target.value)}>
            <option value="">{step.site ? t('The tab with {site}', { site: step.site }) : t('The automation’s current tab')}</option>
            {workTabs.map((tab) => <option value={tab.id} key={tab.id}>{workTabLabel(workTabs, tab.id)}</option>)}
          </select>
        </Field>
      )}
      {target && <Target step={step} optional={step.type === 'pressKey'} picking={picking} onPick={onPick} onCancelPick={onCancelPick} disabled={!connected} />}

      {step.type === 'openPage' && (
        <>
          <ValueField label={step.workTab ? t('Address (optional)') : t('Address')} value={step.url} names={names} onChange={set('url')} placeholder="https://mail.google.com" />
          {!step.workTab && <Field label={t('How to open')}>
            <select {...input('tabMode')}>
              <option value="existing">{t('Go to this site’s tab, or open one if there is none')}</option>
              <option value="new">{t('Always open a new tab')}</option>
              <option value="reuse">{t('Open in the automation’s current tab')}</option>
            </select>
          </Field>}
        </>
      )}
      {step.type === 'fill' && <ValueField label={t('What to type')} value={step.value} names={names} onChange={set('value')} />}
      {step.type === 'insertTemplate' && <TemplateSelect step={step} snippets={snippets} onChange={onChange} />}
      {step.type === 'pressKey' && (
        <Field label={t('Key')}><select {...input('key')}><option>Enter</option><option>Tab</option><option value="Escape">Esc</option></select></Field>
      )}
      {(step.type === 'readElement' || step.type === 'readSelection' || step.type === 'javascript') && (
        <Field label={t('Save to field')} hint={step.outputVariable ? t('In later steps and templates, write {field}', { field: `{{${step.outputVariable}}}` }) : t('A name, for example: customer')}>
          <input {...input('outputVariable')} />
        </Field>
      )}
      {['waitFor', 'check'].includes(step.type) && (
        <Field label={t('What should happen')}>
          <select value={step.negate ? 'gone' : 'shown'} onChange={(event) => onChange({ negate: event.target.value === 'gone' })}>
            <option value="shown">{t('The element appeared')}</option>
            <option value="gone">{t('The element disappeared')}</option>
          </select>
        </Field>
      )}
      {['waitFor', 'check'].includes(step.type) && <ValueField label={t('With text (optional)')} value={step.expectedText} names={names} onChange={set('expectedText')} />}
      {step.type === 'manual' && <Field label={t('What to check')}><textarea rows="2" {...input('instruction')} placeholder={t('Check the recipient and the message text')} /></Field>}
      {step.type === 'copyToClipboard' && (
        <>
          <Field label={t('What to copy')}>
            <select value={step.clipboardSource || 'text'} onChange={(event) => onChange({ clipboardSource: event.target.value })}>
              <option value="text">{t('Text')}</option>
              <option value="template">{t('Template')}</option>
            </select>
          </Field>
          {step.clipboardSource === 'template'
            ? <TemplateSelect step={step} snippets={snippets} onChange={onChange} />
            : <ValueField label={t('Text')} value={step.value} names={names} onChange={set('value')} />}
        </>
      )}
      {step.type === 'javascript' && <Field label={t('Code')} hint={t('Put the result in the variable named result')}><textarea className="mono" rows="6" spellCheck="false" {...input('code')} /></Field>}

      {step.type !== 'manual' && (
        <label className="check"><input type="checkbox" checked={Boolean(step.dangerous)} onChange={(event) => onChange({ dangerous: event.target.checked })} />{t('Ask me before this step')}</label>
      )}

      <details>
        <summary>{t('More options')}</summary>
        <div className="field-grid">
          <Field label={t('Step name')}>
            <input value={step.autoName ? '' : step.name || ''} placeholder={stepName({ ...step, autoName: true }, snippets)} onChange={(event) => onChange(event.target.value ? { name: event.target.value, autoName: false } : { autoName: true })} />
          </Field>
          {target && <Field label={t('Wait for the element, seconds')}><input type="number" min="1" max="300" value={step.timeout ?? 15} onChange={(event) => onChange({ timeout: Number(event.target.value) })} /></Field>}
          {['click', 'pressKey'].includes(step.type) && <Field label={t('How many times to repeat')}><input type="number" min="1" max="100" value={step.repeat ?? 1} onChange={(event) => onChange({ repeat: Number(event.target.value) })} /></Field>}
          {step.type === 'readElement' && (
            <Field label={t('What exactly to take')}>
              <select value={step.readMode || 'text'} onChange={(event) => onChange({ readMode: event.target.value })}>
                <option value="text">{t('Visible text')}</option>
                <option value="value">{t('Field value')}</option>
                <option value="href">{t('Link address')}</option>
                <option value="attribute">{t('HTML attribute')}</option>
              </select>
            </Field>
          )}
          {step.type === 'readElement' && step.readMode === 'attribute' && <Field label={t('Attribute name')}><input {...input('attribute')} /></Field>}
          {target && <Field label={t('CSS selector')}><input className="mono" spellCheck="false" {...input('selector')} /></Field>}
          {target && !step.workTab && <Field label={t('Site')} hint={t('Empty means the current tab')}><input {...input('site')} placeholder="mail.google.com" /></Field>}
        </div>
      </details>
    </div>
  );
}
