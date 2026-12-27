// Види кроків та їхні назви: потрібні і редактору, і вікну виконання.
import { msg, quoted, t } from './i18n.mjs';
import { snippetTitle } from './templates.mjs';

/** target — який елемент вибирають на сторінці. Тексти перекладають під час показу. */
export const STEP_TYPES = {
  openPage: { label: msg('Open page'), hint: msg('Go to a site or a tab that is already open') },
  reloadPage: { label: msg('Refresh the page'), hint: msg('Load the latest data in a tab') },
  click: { label: msg('Click'), hint: msg('A button, a link or a menu item'), target: 'button' },
  fill: { label: msg('Fill in a field'), hint: msg('Type text or a value from a field'), target: 'field' },
  insertTemplate: { label: msg('Insert template'), hint: msg('Ready text from the Templates section'), target: 'field' },
  pressKey: { label: msg('Press a key'), hint: msg('Enter, Tab or Esc'), target: 'field' },
  readElement: { label: msg('Take text from the page'), hint: msg('Remember it for the next steps'), target: 'any' },
  waitFor: { label: msg('Wait until it appears'), hint: msg('When an element shows up on the page'), target: 'any' },
  manual: { label: msg('Stop for a check'), hint: msg('Continues after you confirm') },
  copyToClipboard: { label: msg('Copy to clipboard'), hint: msg('To paste it later with Ctrl+V') },
  readSelection: { label: msg('Take selected text'), hint: msg('What you have selected on the page') },
  javascript: { label: msg('Run code'), hint: msg('JavaScript for processing values') }
};
// Давній вид кроку, який робить те саме, що й waitFor.
export const stepType = (type) => STEP_TYPES[type === 'check' ? 'waitFor' : type] || { label: type };

function short(value, max = 40) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return quoted(text.length > max ? `${text.slice(0, max - 1)}…` : text);
}

/** Назва кроку мовою програми. */
export function describeStep(step, snippetName) {
  const target = step.targetLabel ? short(step.targetLabel) : '';
  switch (step.type) {
    case 'openPage': {
      const site = step.url?.replace(/^https?:\/\//, '').replace(/\/$/, '');
      return site ? t('Open {site}', { site: site.length > 45 ? `${site.slice(0, 44)}…` : site }) : t('Open page');
    }
    case 'click': return target ? t('Click {target}', { target }) : t('Click');
    case 'fill': return `${target ? t('Fill in {target}', { target }) : t('Fill in a field')}${step.value ? `: ${short(step.value, 30)}` : ''}`;
    case 'insertTemplate': return snippetName ? t('Insert template {name}', { name: short(snippetName) }) : t('Insert template');
    case 'pressKey': return t('Press {key}', { key: step.key || 'Enter' });
    case 'readElement': {
      const text = target ? t('Take text {target}', { target }) : t('Take text');
      return step.outputVariable ? t('{step} into field {field}', { step: text, field: short(step.outputVariable) }) : text;
    }
    case 'check':
    case 'waitFor':
      if (step.negate) return target ? t('Wait until {target} disappears', { target }) : t('Wait until it disappears');
      return target ? t('Wait for {target}', { target }) : t('Wait until it appears');
    case 'manual': return step.instruction ? t('Check: {what}', { what: short(step.instruction) }) : t('Stop for a check');
    default: return t(stepType(step.type).label);
  }
}

/** Власна назва кроку або складена автоматично: вона завжди мовою програми. */
export function stepName(step, snippets) {
  if (!step.autoName && step.name) return step.name;
  const snippet = step.snippetId && snippets.find((item) => item.id === step.snippetId);
  return describeStep(step, snippet && snippetTitle(snippet));
}

export const nameSteps = (steps, snippets) => steps.map((step) => ({ ...step, name: stepName(step, snippets) }));

/**
 * Дає кроку новий елемент сторінки. Інші кроки, що показували на той самий старий
 * елемент, отримують його теж: інакше вони й далі шукали б те, чого вже немає.
 */
export function retarget(steps, id, target) {
  const old = steps.find((step) => step.id === id);
  const same = (step) => Boolean(old?.selector || old?.targetText)
    && ['selector', 'targetText', 'frame', 'site'].every((key) => (step[key] || '') === (old[key] || ''));
  return steps.map((step) => (step.id === id || same(step) ? { ...step, ...target } : step));
}
