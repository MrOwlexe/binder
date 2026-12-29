import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import { t } from '../shared/i18n.mjs';
import { secondsByHand } from '../shared/stats.mjs';
import { interpolate, renderSnippet } from '../shared/templates.mjs';

export const ACTIVE_PHASES = ['running', 'paused', 'manual', 'confirm', 'failed'];

/** Виконує код кроку окремо від Binder: усередину потрапляють лише дані у вигляді JSON. */
export function runScript(code, variables, timeoutSeconds = 1) {
  const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  const source = `(() => { "use strict";
    const variables = JSON.parse(${JSON.stringify(JSON.stringify(variables))});
    let result = null;
    ${code || ''}
    ;return JSON.stringify({ output: result === undefined ? null : result, variables });
  })()`;
  const json = new vm.Script(source, { filename: 'binder-step.js' })
    .runInContext(context, { timeout: Math.min(5000, Math.max(100, Number(timeoutSeconds) * 1000 || 1000)) });
  return JSON.parse(String(json));
}

/**
 * Виконує автоматизацію крок за кроком. Живе в головному процесі, тому запуск
 * не переривається, коли людина переходить між розділами або закриває вікно.
 */
export class AutomationRunner extends EventEmitter {
  constructor({ bridge, getSnippet, readClipboard, writeClipboard }) {
    super();
    Object.assign(this, { bridge, getSnippet, readClipboard, writeClipboard });
    this.run = null;
  }

  get active() {
    return Boolean(this.run && ACTIVE_PHASES.includes(this.run.phase));
  }

  snapshot() {
    if (!this.run) return null;
    const { id, automation, phase, index, error, statuses, startedAt } = this.run;
    const step = automation.steps[index];
    return {
      id,
      automationId: automation.id,
      name: automation.name,
      phase,
      index,
      error,
      startedAt,
      instruction: step?.instruction || step?.name || '',
      steps: automation.steps.map((item, position) => ({ id: item.id, name: item.name, status: statuses[position] }))
    };
  }

  record() {
    const { id, automation, inputs, values, startedAt, finishedAt, phase, error, index, statuses } = this.run;
    return {
      id,
      automationId: automation.id,
      automationName: automation.name,
      trigger: automation.trigger,
      startedAt,
      finishedAt,
      status: phase,
      inputs,
      variables: values,
      steps: automation.steps.map((step, position) => ({
        id: step.id,
        name: step.name,
        type: step.type,
        status: statuses[position],
        error: position === index ? error : null
      }))
    };
  }

  setPhase(phase, error = null) {
    this.run.phase = phase;
    this.run.error = error;
    if (!ACTIVE_PHASES.includes(phase)) this.run.finishedAt = new Date().toISOString();
    this.emit('update', this.snapshot());
    if (phase !== 'running') this.emit('record', this.record());
    if (phase === 'completed') this.emit('completed', { id: this.run.automation.id, ...this.run.effort });
  }

  start(automation, inputs = {}) {
    if (this.active) throw new Error(t('Another automation is still running. Finish or stop it first.'));
    if (!automation.steps?.length) throw new Error(t('The automation has no steps yet.'));
    this.run = {
      id: `run-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      automation: structuredClone(automation),
      inputs: { ...inputs },
      values: { ...inputs },
      statuses: automation.steps.map(() => 'pending'),
      // Для статистики: скільки зроблено за людину і скільки часу на це пішло.
      effort: { chars: 0, manual: 0, worked: 0 },
      session: { current: null, sites: {}, tags: {} },
      approved: new Set(),
      index: 0,
      startedAt: new Date().toISOString(),
      finishedAt: null
    };
    return this.loop();
  }

  async loop() {
    const run = this.run;
    const { automation, statuses } = run;
    this.setPhase('running');

    while (run.index < automation.steps.length) {
      if (run.phase !== 'running') return;
      const step = automation.steps[run.index];

      if (step.type === 'manual') {
        statuses[run.index] = 'waiting';
        this.setPhase('manual');
        return;
      }
      if (step.dangerous && !run.approved.has(run.index)) {
        statuses[run.index] = 'waiting';
        this.setPhase('confirm');
        return;
      }

      statuses[run.index] = 'running';
      this.emit('update', this.snapshot());
      try {
        const started = Date.now();
        const result = await this.executeWithRetries(step, run);
        run.effort.worked += (Date.now() - started) / 1000;
        run.effort.manual += secondsByHand(step.type) * Math.max(1, Number(step.repeat) || 1);
        run.effort.chars += String(result?.typed || '').length;
        if (run.phase === 'canceled') return;
        if (result?.variables) Object.assign(run.values, result.variables);
        if (step.outputVariable) run.values[step.outputVariable] = result?.output ?? '';
        statuses[run.index] = 'completed';
        run.index += 1;
      } catch (error) {
        if (run.phase === 'canceled') return;
        statuses[run.index] = 'failed';
        this.setPhase('failed', error.message || String(error));
        return;
      }
    }
    if (run.phase === 'running') this.setPhase('completed');
    // Пауза, натиснута під час останнього кроку, вже нічого не зупиняє.
    else if (run.phase === 'paused') this.setPhase('completed');
  }

  async executeWithRetries(step, run) {
    let result;
    const repeat = Math.min(100, Math.max(1, Number(step.repeat) || 1));
    for (let iteration = 0; iteration < repeat; iteration += 1) {
      for (let attempt = Math.max(0, Number(step.retries) || 0); ; attempt -= 1) {
        if (run.phase === 'canceled') return result;
        try {
          result = await this.execute(step, run);
          break;
        } catch (error) {
          if (attempt <= 0) throw error;
        }
      }
    }
    return result;
  }

  async execute(step, run) {
    const { values, session, automation } = run;
    const fill = (value) => interpolate(value || '', values);
    const browser = automation.browser || 'any';

    if (step.type === 'javascript') return runScript(step.code, values, step.timeout);

    if (step.type === 'readSelection' && step.outputVariable && values[step.outputVariable]) {
      return { output: values[step.outputVariable] };
    }

    if (step.type === 'copyToClipboard') {
      const content = step.clipboardSource === 'template' ? this.template(step, values) : { text: fill(step.value), html: '' };
      await this.writeClipboard(content);
      return { output: content.text, typed: content.text };
    }

    const prepared = {
      ...step,
      selector: fill(step.selector),
      targetText: fill(step.targetText),
      value: fill(step.value),
      url: fill(step.url),
      expectedText: fill(step.expectedText),
      attribute: fill(step.attribute)
    };
    if (step.type === 'insertTemplate') {
      const content = this.template(step, values);
      Object.assign(prepared, { type: 'fill', value: content.text, html: content.html });
    }
    if (step.type === 'check') prepared.type = 'waitFor';

    const needsElement = ['click', 'fill', 'readElement', 'waitFor'].includes(prepared.type);
    if (needsElement && !prepared.selector && !prepared.targetText) {
      throw new Error(t('No page element is set. Open the step and press “Show on the page”.'));
    }
    const result = await this.bridge.runStep(browser, prepared, session);
    return prepared.type === 'fill' ? { ...result, typed: prepared.value } : result;
  }

  template(step, values) {
    const rendered = renderSnippet(this.getSnippet(step.snippetId), values, { clipboard: this.readClipboard() });
    if (rendered.missing.length) {
      throw new Error(t('These template fields are empty: {fields}.', { fields: rendered.missing.join(', ') }));
    }
    return { text: rendered.text, html: step.useFormatting === false ? '' : rendered.html };
  }

  /** Кнопки в панелі запуску. */
  control(action) {
    const run = this.run;
    if (!run || !this.active) return undefined;
    if (action === 'cancel') {
      if (['running', 'waiting', 'failed'].includes(run.statuses[run.index]) && run.statuses[run.index] !== 'failed') {
        run.statuses[run.index] = 'canceled';
      }
      this.setPhase('canceled', run.error);
      return undefined;
    }
    if (action === 'pause' && run.phase === 'running') {
      this.setPhase('paused');
      return undefined;
    }
    if (action === 'continue' && run.phase === 'manual') {
      run.statuses[run.index] = 'completed';
      run.index += 1;
      return this.loop();
    }
    if (action === 'continue' && run.phase === 'confirm') {
      run.approved.add(run.index);
      return this.loop();
    }
    if (action === 'continue' && run.phase === 'paused') {
      // Поточний крок міг ще не завершитися: тоді наявний цикл просто піде далі.
      if (run.statuses[run.index] === 'running') {
        this.setPhase('running');
        return undefined;
      }
      return this.loop();
    }
    if (action === 'retry' && run.phase === 'failed') return this.loop();
    if (action === 'skip' && ['failed', 'confirm', 'manual'].includes(run.phase)) {
      run.statuses[run.index] = 'skipped';
      run.index += 1;
      return this.loop();
    }
    return undefined;
  }
}
