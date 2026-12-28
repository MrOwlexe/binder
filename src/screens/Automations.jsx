import React, { useEffect, useMemo, useRef, useState } from 'react';
import { msg, plural, t } from '../../shared/i18n.mjs';
import { keys } from '../../shared/platform.mjs';
import { nameSteps, retarget, STEP_TYPES, stepName } from '../../shared/steps.mjs';
import { manualVariables, snippetText } from '../../shared/templates.mjs';
import { triggerProblem } from '../../shared/triggers.mjs';
import { api } from '../lib/api.js';
import { applyAutomationImport, automationFileName, createAutomationImportPreview, serializeAutomation } from '../lib/automationTransfer.mjs';
import { Hero } from '../components/Hero.jsx';
import { StepEditor, workTabLabel } from './StepEditor.jsx';
import { createStep, createVariable, renameOldSteps, starters, stepFromAction, stepProblem } from '../lib/steps.js';
import { ConflictModes } from './TemplateImport.jsx';
import { Field, Icon, IconButton, Keycap, Modal, SaveStatus, Switch, useToast } from '../components/ui.jsx';

function StarterPicker({ onChoose, onClose }) {
  return (
    <Modal title={t('New automation')} onClose={onClose}>
      <div className="option-list">
        {starters().map((starter) => (
          <button type="button" key={starter.title} onClick={() => onChoose(starter.create())}>
            <strong>{starter.title}</strong><span>{starter.hint}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function StepPicker({ onChoose, onClose }) {
  return (
    <Modal title={t('Add step')} onClose={onClose} wide>
      <div className="option-list columns">
        {Object.entries(STEP_TYPES).map(([type, { label, hint }]) => (
          <button type="button" key={type} onClick={() => onChoose(type)}><strong>{t(label)}</strong><span>{keys(t(hint))}</span></button>
        ))}
      </div>
    </Modal>
  );
}

function ImportDialog({ preview, onClose, onConfirm }) {
  const [mode, setMode] = useState('skip');
  const existing = preview.stats.duplicates + preview.stats.conflicts;
  return (
    <Modal
      title={t('Check the import')}
      onClose={onClose}
      footer={<>
        <button type="button" className="button" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className="button primary" disabled={!preview.candidates.length} onClick={() => onConfirm(mode)}>{t('Import now')}</button>
      </>}
    >
      <ul className="import-samples">
        {preview.candidates.map((candidate) => <li key={candidate.fileName}>{candidate.automation.name}<span className="muted">{plural(candidate.automation.steps.length, 'step')}</span></li>)}
        {preview.invalid.map((item) => <li key={item.fileName} className="error-text">{item.fileName}: {item.reason}</li>)}
      </ul>
      {preview.candidates.some((candidate) => candidate.containsJavaScript) && <p className="banner">{t('The file contains steps with code. Import it only if you trust the author.')}</p>}
      {existing > 0 && <ConflictModes mode={mode} setMode={setMode} />}
    </Modal>
  );
}

const SOURCES = [
  ['manual', msg('I will type it')],
  ['clipboard', msg('From copied text')],
  ['selection', msg('From text selected on the page')]
];

/** Що Binder запитує перед запуском. */
function Inputs({ variables, onChange }) {
  const shown = variables.filter((variable) => variable.source !== 'step');
  const patch = (id, change) => onChange(variables.map((variable) => (variable.id === id ? { ...variable, ...change } : variable)));
  return (
    <section className="block">
      <div className="block-head">
        <h3>{t('Ask before running')}</h3>
        <button type="button" className="text-button" onClick={() => onChange([...variables, createVariable(t('field {number}', { number: variables.length + 1 }), 'manual')])}>{t('Add field')}</button>
      </div>
      {!shown.length && <p className="muted">{t('Nothing. The automation starts right away.')}</p>}
      {shown.map((variable) => (
        <div className="input-row" key={variable.id}>
          <input
            aria-label={t('Field name')}
            value={variable.name}
            onChange={(event) => {
              const name = event.target.value.replace(/[{}]/g, '');
              patch(variable.id, { name, ...(variable.label === variable.name && { label: name }) });
            }}
          />
          <select aria-label={t('Where the value comes from')} value={variable.source || 'manual'} onChange={(event) => patch(variable.id, { source: event.target.value })}>
            {SOURCES.map(([value, label]) => <option value={value} key={value}>{t(label)}</option>)}
          </select>
          <select aria-label={t('Field type')} value={variable.type} onChange={(event) => patch(variable.id, { type: event.target.value })}>
            <option value="text">{t('Text')}</option>
            <option value="number">{t('Numeric')}</option>
            <option value="date">{t('Date')}</option>
            <option value="select">{t('Choice from a list')}</option>
            <option value="checkbox">{t('Yes / no')}</option>
          </select>
          {variable.type === 'select'
            ? <input aria-label={t('Options')} value={variable.options || ''} placeholder={t('Options, separated by commas')} onChange={(event) => patch(variable.id, { options: event.target.value })} />
            : <input aria-label={t('Initial value')} value={String(variable.defaultValue ?? '')} placeholder={t('Initial value')} onChange={(event) => patch(variable.id, { defaultValue: event.target.value })} />}
          <IconButton icon="trash" label={t('Delete field')} onClick={() => onChange(variables.filter((item) => item.id !== variable.id))} />
        </div>
      ))}
    </section>
  );
}

function BrowserNotice({ bridge, onOpenSettings }) {
  if (bridge.browsers.some((browser) => browser.connected)) return null;
  const outdated = bridge.browsers.find((browser) => browser.outdated);
  return (
    <div className="banner">
      <span>{outdated
        ? t('{browser} is running an old version of the extension. Update it to run automations.', { browser: outdated.name })
        : t('Connect a browser to record and run automations. You only do this once.')}</span>
      <button type="button" className="button small" onClick={onOpenSettings}>{outdated ? t('How to update') : t('Connect')}</button>
    </div>
  );
}

function AutomationEditor({ automation, others, snippets, workTabs, status, state, running, onChange, onDelete, onLaunch, onOpenSettings }) {
  const toast = useToast();
  const [openStep, setOpenStep] = useState(null);
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState(null);
  const connected = state.bridge.browsers.some((browser) => browser.connected && (automation.browser === 'any' || browser.id === automation.browser));
  const recording = mode?.type === 'record';

  const changeSteps = (change) => onChange((current) => ({ steps: nameSteps(change(current.steps), snippets) }));
  const patchStep = (id, patch) => changeSteps((steps) => steps.map((step) => (step.id === id ? { ...step, ...patch } : step)));

  const names = useMemo(() => [...new Set([
    ...automation.variables.map((variable) => variable.name),
    ...automation.steps.map((step) => step.outputVariable)
  ].filter(Boolean))], [automation]);

  // Обробник подій зі сторінки має бачити свіжі функції, але підписуватися один раз.
  const onPageEvent = useRef(null);
  onPageEvent.current = ({ event, data }) => {
    if (event === 'action' && mode?.type === 'record') {
      changeSteps((steps) => {
        const next = stepFromAction(data);
        const last = steps.at(-1);
        // Виправлений текст у тому самому полі — це один крок, а не два.
        const sameField = last && next.type === 'fill' && last.type === 'fill' && last.selector === next.selector && last.site === next.site && last.frame === next.frame;
        return sameField ? [...steps.slice(0, -1), { ...last, value: next.value }] : [...steps, next];
      });
    }
    if (event === 'picked' && mode?.type === 'pick') {
      const { selector, targetText, targetLabel, frame, site, workTab = '' } = data;
      changeSteps((steps) => retarget(steps, mode.stepId, { selector, targetText, targetLabel, frame, site, workTab }));
      setMode(null);
    }
    if (event === 'pick-canceled') setMode(null);
  };
  useEffect(() => api.onPageEvent((event) => onPageEvent.current(event)), []);
  useEffect(() => () => {
    api.stopMode().catch(() => undefined);
  }, []);

  const start = (next, action) => {
    setMode(next);
    action.catch((error) => {
      setMode(null);
      toast(error);
    });
  };
  const stop = () => {
    setMode(null);
    api.stopMode().catch(toast);
  };
  const addStep = (type) => {
    const step = createStep(type);
    changeSteps((steps) => [...steps, step]);
    setOpenStep(step.id);
    setAdding(false);
  };
  const move = (index, offset) => changeSteps((steps) => {
    const next = [...steps];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    return next;
  });
  const removeStep = (step, index) => {
    changeSteps((steps) => steps.filter((item) => item.id !== step.id));
    toast(t('Step deleted'), { label: t('Undo'), run: () => changeSteps((steps) => [...steps.slice(0, index), step, ...steps.slice(index)]) });
  };

  const incomplete = automation.steps.some((step) => stepProblem(step, snippets, workTabs));
  const missingFields = [...new Set(automation.steps
    .map((step) => snippets.find((snippet) => snippet.id === step.snippetId))
    .filter(Boolean)
    .flatMap((snippet) => manualVariables(snippetText(snippet)).filter((name) => !snippet.defaults?.[name] && !names.includes(name))))];

  return (
    <section className="editor" aria-label={t('Edit automation')}>
      <header className="editor-head">
        <SaveStatus status={status} />
        <div className="actions">
          <button type="button" className="button" onClick={() => api.exportAutomation(automationFileName(automation), serializeAutomation(automation)).then((file) => file && toast(t('File saved'))).catch(toast)}>{t('Export')}</button>
          <IconButton icon="trash" label={t('Delete automation')} onClick={onDelete} />
          <button type="button" className="button primary" onClick={onLaunch} disabled={running || !automation.steps.length || incomplete} title={incomplete ? t('Fill in the marked steps first') : undefined}><Icon name="play" />{running ? t('Running…') : t('Run')}</button>
        </div>
      </header>
      <BrowserNotice bridge={state.bridge} onOpenSettings={onOpenSettings} />
      <div className="editor-row even">
        <Field label={t('Name')}><input value={automation.name} onChange={(event) => onChange({ name: event.target.value })} /></Field>
        <Field label={t('Code to run it')} problem={automation.trigger ? triggerProblem(automation.trigger, automation.id, others) : null} hint={t('Optional')}>
          <input className="mono" spellCheck="false" value={automation.trigger || ''} onChange={(event) => onChange({ trigger: event.target.value.trim() })} />
        </Field>
        <Field label={t('Browser')}>
          <select value={automation.browser || 'any'} onChange={(event) => onChange({ browser: event.target.value })}>
            <option value="any">{t('Any connected')}</option>
            {state.bridge.browsers.map((browser) => <option value={browser.id} key={browser.id}>{browser.name}</option>)}
          </select>
        </Field>
      </div>
      <div className="switch-line">
        <Switch label={t('Run by code')} checked={automation.enabled !== false} onChange={(enabled) => onChange({ enabled })} />
        {t('Run when I type the code')}
      </div>
      <div className="switch-line">
        <Switch label={t('Show a button in the automation menu')} checked={automation.inMenu !== false} onChange={(inMenu) => onChange({ inMenu })} />
        {t('Show a button in the automation menu')}
      </div>

      <Inputs variables={automation.variables} onChange={(variables) => onChange({ variables })} />

      <section className="block">
        <div className="block-head">
          <h3>{t('Steps')}</h3>
          <div className="actions">
            {recording
              ? <button type="button" className="button danger" onClick={stop}><Icon name="record" />{t('Stop recording')}</button>
              : <button type="button" className="button" disabled={!connected} title={connected ? undefined : t('Connect a browser first')} onClick={() => start({ type: 'record' }, api.startRecorder(automation.browser))}><Icon name="record" />{t('Record actions')}</button>}
            <button type="button" className="button" onClick={() => setAdding(true)} disabled={recording}><Icon name="plus" />{t('Add step')}</button>
          </div>
        </div>
        {recording && <p className="banner error">{t('Recording. Do everything in the browser as usual, and the steps will appear here.')}</p>}
        {missingFields.length > 0 && <p className="banner">{t('The template has fields this automation does not: {fields}. Add them to the questions asked before running, or save text from a page into them.', { fields: missingFields.join(', ') })}</p>}
        {!automation.steps.length && !recording && <p className="empty">{t('Press “Record actions” and do everything in the browser once. Binder will remember the steps.')}</p>}
        <ol className="steps">
          {automation.steps.map((step, index) => {
            const problem = stepProblem(step, snippets, workTabs);
            const place = step.workTab ? workTabLabel(workTabs, step.workTab) : step.site;
            const open = openStep === step.id;
            return (
              <li key={step.id} className={open ? 'step open' : 'step'}>
                <div className="step-head">
                  <button type="button" className="step-title" aria-expanded={open} onClick={() => setOpenStep(open ? null : step.id)}>
                    <span className="step-number">{index + 1}</span>
                    <span className="step-copy">
                      <strong>{stepName(step, snippets)}</strong>
                      {problem ? <span className="field-note warning">{problem}</span> : place && <span className="muted">{place}</span>}
                    </span>
                  </button>
                  <IconButton icon="up" label={t('Move up')} disabled={index === 0} onClick={() => move(index, -1)} />
                  <IconButton icon="down" label={t('Move down')} disabled={index === automation.steps.length - 1} onClick={() => move(index, 1)} />
                  <IconButton icon="trash" label={t('Delete step')} onClick={() => removeStep(step, index)} />
                </div>
                {open && (
                  <StepEditor
                    step={step}
                    names={names}
                    snippets={snippets}
                    workTabs={workTabs}
                    connected={connected}
                    picking={mode?.type === 'pick' && mode.stepId === step.id}
                    onChange={(patch) => patchStep(step.id, patch)}
                    onPick={() => start({ type: 'pick', stepId: step.id }, api.startPicker(automation.browser, STEP_TYPES[step.type]?.target || 'any'))}
                    onCancelPick={stop}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </section>
      {adding && <StepPicker onChoose={addStep} onClose={() => setAdding(false)} />}
    </section>
  );
}

export function Automations({ list, snippets, workTabs, state, onOpenSettings }) {
  const toast = useToast();
  const { items, update, status, flush } = list;
  const [selectedId, setSelectedId] = useState(items[0]?.id);
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(null);
  const [run, setRun] = useState(state.run);
  const selected = items.find((automation) => automation.id === selectedId);
  const running = Boolean(run) && !['completed', 'canceled'].includes(run.phase);
  const withTriggers = useMemo(() => [...items, ...snippets], [items, snippets]);

  useEffect(() => api.onRun(setRun), []);
  useEffect(() => {
    const renamed = renameOldSteps(items);
    if (renamed !== items) update(renamed);
  }, []);

  const change = (patch) => update((current) => current.map((item) => (item.id === selectedId
    ? { ...item, ...(typeof patch === 'function' ? patch(item) : patch), updatedAt: new Date().toISOString() }
    : item)));
  const remove = () => {
    const removed = selected;
    const rest = items.filter((item) => item.id !== removed.id);
    update(rest);
    setSelectedId(rest[0]?.id);
    toast(t('Automation deleted'), {
      label: t('Undo'),
      run: () => {
        update((current) => [removed, ...current]);
        setSelectedId(removed.id);
      }
    });
  };
  const launch = async () => {
    try {
      await flush();
      await api.launchAutomation(selected.id);
    } catch (error) {
      toast(error);
    }
  };
  const chooseFiles = async () => {
    try {
      const files = await api.chooseAutomationFiles();
      if (files.length) setPreview(createAutomationImportPreview(files, items));
    } catch (error) {
      toast(error);
    }
  };

  return (
    <>
    <Hero lit={plural(items.length, 'automation')} dim={t('instead of routine')}>
      <button type="button" className="button" onClick={chooseFiles}>{t('Import')}</button>
      <button type="button" className="button primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('New automation')}</button>
    </Hero>
    <div className="split">
      <section className="list-pane narrow" aria-label={t('Automation list')}>
        <div className="list">
          {items.map((automation) => (
            <button type="button" className="list-item" key={automation.id} aria-current={automation.id === selectedId} onClick={() => setSelectedId(automation.id)}>
              <span className="list-copy">
                <strong>{automation.name || t('Untitled')}</strong>
                <span>{plural(automation.steps.length, 'step')}</span>
              </span>
              {automation.trigger && <Keycap>{automation.trigger}</Keycap>}
            </button>
          ))}
          {!items.length && <p className="empty">{t('An automation repeats what you do in the browser: opens pages, fills in fields, inserts templates.')}</p>}
        </div>
      </section>
      {selected ? (
        <AutomationEditor
          key={selected.id}
          automation={selected}
          others={withTriggers}
          snippets={snippets}
          workTabs={workTabs}
          status={status}
          state={state}
          running={running}
          onChange={change}
          onDelete={remove}
          onLaunch={launch}
          onOpenSettings={onOpenSettings}
        />
      ) : <section className="editor empty"><p>{t('Create an automation to record what you do.')}</p></section>}
      {creating && (
        <StarterPicker
          onClose={() => setCreating(false)}
          onChoose={(automation) => {
            update((current) => [automation, ...current]);
            setSelectedId(automation.id);
            setCreating(false);
          }}
        />
      )}
      {preview && (
        <ImportDialog
          preview={preview}
          onClose={() => setPreview(null)}
          onConfirm={(mode) => {
            const result = applyAutomationImport(items, preview, mode);
            update(result.automations);
            if (result.importedIds[0]) setSelectedId(result.importedIds[0]);
            setPreview(null);
            toast(t('Added: {imported}, replaced: {replaced}, skipped: {skipped}', result));
          }}
        />
      )}
    </div>
    </>
  );
}
