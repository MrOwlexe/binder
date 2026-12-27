import { t } from '../../shared/i18n.mjs';
import { describeStep, stepType } from '../../shared/steps.mjs';
import { uid } from '../components/ui.jsx';

export function createStep(type, patch = {}) {
  const step = {
    id: uid('step'),
    type,
    autoName: true,
    timeout: 15,
    ...(type === 'openPage' && { tabMode: 'existing' }),
    ...(type === 'pressKey' && { key: 'Enter' }),
    ...(type === 'javascript' && { code: `// ${t('Field values: variables["name"]')}\nresult = "";` }),
    ...patch
  };
  return { ...step, name: patch.name || describeStep(step) };
}

const OLD_DEFAULT_NAMES = new Set(['Get selected text', 'Open page', 'Click element', 'Fill field', 'Insert template', 'Read element', 'Copy to clipboard', 'Wait for element', 'Check completed', 'Manual checkpoint', 'Run JavaScript']);

/** Кроки зі старих версій мали однакові стандартні назви: замінюємо їх зрозумілими. */
export function renameOldSteps(automations) {
  const isOld = (step) => !step.autoName && OLD_DEFAULT_NAMES.has(step.name);
  if (!automations.some((automation) => automation.steps.some(isOld))) return automations;
  return automations.map((automation) => ({
    ...automation,
    steps: automation.steps.map((step) => (isOld(step) ? { ...step, autoName: true, name: describeStep(step) } : step))
  }));
}

/** Чого бракує кроку, щоб його можна було виконати. */
export function stepProblem(step, snippets, workTabs) {
  const { target } = stepType(step.type);
  if (step.workTab && !workTabs.some((tab) => tab.id === step.workTab)) return t('This tab is no longer in the Tabs section');
  if (step.type === 'openPage' && !step.url && !step.workTab && !step.tabTag && !step.site) return t('Enter an address');
  if (target && step.type !== 'pressKey' && !step.selector && !step.targetText) return t('Show the element on the page');
  const usesTemplate = step.type === 'insertTemplate' || (step.type === 'copyToClipboard' && step.clipboardSource === 'template');
  if (usesTemplate && !snippets.some((snippet) => snippet.id === step.snippetId)) return t('Choose a template');
  if (step.type === 'readElement' && !step.outputVariable) return t('Say which field to save the text in');
  return null;
}

/** Перетворює записану в браузері дію на крок. */
export function stepFromAction({ type, pageTitle, ...data }) {
  if (type === 'manual') {
    return createStep('manual', { instruction: t('Enter by hand: {field}. Binder does not save passwords.', { field: data.targetLabel || t('password') }) });
  }
  return createStep(type, data);
}

export const createVariable = (name, source, label = name) => ({ id: uid('variable'), name, label, type: 'text', defaultValue: '', options: '', source });

function automation(patch) {
  const now = new Date().toISOString();
  return { id: uid('automation'), name: t('New automation'), description: '', trigger: '', browser: 'any', enabled: true, variables: [], steps: [], createdAt: now, updatedAt: now, ...patch };
}

export const starters = () => [
  {
    title: t('Blank'),
    hint: t('Record what you do in the browser or add steps yourself'),
    create: () => automation({})
  },
  {
    title: t('Email to a customer'),
    hint: t('Take the name and email, open a message and insert a template'),
    create: () => automation({
      name: t('Email to a customer'),
      steps: [
        createStep('readElement', { outputVariable: t('name') }),
        createStep('readElement', { outputVariable: t('email') }),
        createStep('openPage'),
        createStep('click'),
        createStep('fill', { value: `{{${t('email')}}}` }),
        createStep('insertTemplate'),
        createStep('manual', { instruction: t('Check the recipient and the message text') }),
        createStep('click', { dangerous: true })
      ]
    })
  },
  {
    title: t('Look up a copied number'),
    hint: t('Open a record by the number in the clipboard'),
    create: () => automation({
      name: t('Look up a copied number'),
      variables: [createVariable(t('number'), 'clipboard', t('Number'))],
      steps: [createStep('openPage', { url: `https://example.com/{{${t('number')}}}`, tabMode: 'new' })]
    })
  }
];
