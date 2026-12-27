import { t } from '../../shared/i18n.mjs';

export const AUTOMATION_FILE_FORMAT = 'binder-automation';
export const AUTOMATION_FILE_VERSION = 1;

const SUPPORTED_BROWSERS = new Set(['any', 'chrome', 'edge', 'opera']);
const SUPPORTED_STEPS = new Set([
  'readSelection',
  'openPage',
  'reloadPage',
  'click',
  'fill',
  'insertTemplate',
  'pressKey',
  'readElement',
  'copyToClipboard',
  'waitFor',
  'check',
  'manual',
  'javascript'
]);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function transferId(prefix) {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function triggerKey(trigger) {
  return String(trigger || '').trim().toLowerCase();
}

function normalizeVariable(variable, index) {
  if (!isObject(variable)) throw new Error(t('Field {number} has the wrong format.', { number: index + 1 }));
  const name = String(variable.name || '').trim();
  if (!name) throw new Error(t('Field {number} has no name.', { number: index + 1 }));
  return {
    ...clone(variable),
    id: String(variable.id || transferId('variable')),
    name,
    label: String(variable.label || name),
    type: String(variable.type || 'text'),
    source: String(variable.source || 'manual')
  };
}

function normalizeStep(step, index) {
  if (!isObject(step)) throw new Error(t('Step {number} has the wrong format.', { number: index + 1 }));
  const type = String(step.type || '');
  if (!SUPPORTED_STEPS.has(type)) throw new Error(t('Step {number} has an unknown type “{type}”.', { number: index + 1, type: type || '—' }));
  return {
    ...clone(step),
    id: String(step.id || transferId('step')),
    type,
    name: String(step.name || type)
  };
}

function normalizeAutomationPackage(input) {
  if (!isObject(input)) throw new Error(t('The file has the wrong format.'));
  if (input.format !== AUTOMATION_FILE_FORMAT) throw new Error(t('This is not a Binder automation file.'));
  if (input.version !== AUTOMATION_FILE_VERSION) throw new Error(t('The file was made by an unknown Binder version ({version}).', { version: input.version ?? '—' }));
  if (!isObject(input.automation)) throw new Error(t('The file contains no automation.'));

  const source = input.automation;
  const sourceId = String(input.sourceId || source.id || '').trim();
  const name = String(source.name || '').trim();
  const trigger = String(source.trigger || '').trim();
  const browser = String(source.browser || 'chrome');

  if (!sourceId) throw new Error(t('The file has no automation identifier.'));
  if (!name) throw new Error(t('The automation has no name.'));
  if (!SUPPORTED_BROWSERS.has(browser)) throw new Error(t('Unknown browser “{browser}”.', { browser }));
  if (!Array.isArray(source.variables)) throw new Error(t('The automation fields have the wrong format.'));
  if (!Array.isArray(source.steps)) throw new Error(t('The automation steps have the wrong format.'));

  const variables = source.variables.map(normalizeVariable);
  const variableNames = variables.map((variable) => variable.name);
  if (new Set(variableNames).size !== variableNames.length) throw new Error(t('The automation has duplicate field names.'));

  return {
    sourceId,
    exportedAt: typeof input.exportedAt === 'string' ? input.exportedAt : null,
    automation: {
      ...clone(source),
      id: sourceId,
      name,
      trigger,
      browser,
      enabled: source.enabled !== false,
      variables,
      steps: source.steps.map(normalizeStep)
    }
  };
}

function existingSourceId(automation) {
  return String(automation.transfer?.sourceId || automation.id || '');
}

function findDuplicate(automations, sourceId) {
  return automations.find((automation) => existingSourceId(automation) === sourceId) || null;
}

function findConflict(automations, trigger, excludedId = null) {
  const key = triggerKey(trigger);
  if (!key) return null;
  return automations.find((automation) => automation.id !== excludedId && triggerKey(automation.trigger) === key) || null;
}

function uniqueTrigger(trigger, automations) {
  if (!findConflict(automations, trigger)) return trigger;
  let suffix = 2;
  while (findConflict(automations, `${trigger}-imported-${suffix}`)) suffix += 1;
  return `${trigger}-imported-${suffix}`;
}

function importedAutomation(candidate, { id = transferId('automation'), trigger = candidate.automation.trigger } = {}) {
  return {
    ...clone(candidate.automation),
    id,
    trigger,
    variables: candidate.automation.variables.map((variable) => ({
      ...clone(variable),
      id: transferId('variable')
    })),
    steps: candidate.automation.steps.map((step) => ({
      ...clone(step),
      id: transferId('step')
    })),
    transfer: {
      sourceId: candidate.sourceId,
      formatVersion: AUTOMATION_FILE_VERSION,
      exportedAt: candidate.exportedAt,
      importedAt: new Date().toISOString()
    },
    updatedAt: new Date().toISOString()
  };
}

export function automationFileName(automation) {
  const safeName = String(automation.name || 'automation')
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 80) || 'automation';
  return `${safeName}.binder-automation.json`;
}

export function serializeAutomation(automation, exportedAt = new Date().toISOString()) {
  if (!isObject(automation)) throw new Error(t('Choose an automation to export.'));
  const sourceId = existingSourceId(automation);
  const portableAutomation = clone(automation);
  portableAutomation.id = sourceId;
  delete portableAutomation.transfer;

  return JSON.stringify({
    format: AUTOMATION_FILE_FORMAT,
    version: AUTOMATION_FILE_VERSION,
    exportedAt,
    sourceId,
    automation: portableAutomation
  }, null, 2);
}

export function createAutomationImportPreview(files, existingAutomations = []) {
  if (!Array.isArray(files)) throw new Error(t('No file was chosen.'));
  const candidates = [];
  const invalid = [];
  const virtualAutomations = [...existingAutomations];

  for (const file of files) {
    const fileName = String(file?.name || 'automation file');
    try {
      let parsed;
      try {
        parsed = JSON.parse(String(file?.text || ''));
      } catch {
        throw new Error(t('The file is damaged.'));
      }
      const candidate = normalizeAutomationPackage(parsed);
      const duplicate = findDuplicate(virtualAutomations, candidate.sourceId);
      const conflict = duplicate ? null : findConflict(virtualAutomations, candidate.automation.trigger);
      const previewCandidate = {
        ...candidate,
        fileName,
        duplicateId: duplicate?.id || null,
        conflictId: conflict?.id || null,
        containsJavaScript: candidate.automation.steps.some((step) => step.type === 'javascript')
      };
      candidates.push(previewCandidate);
      virtualAutomations.push({
        id: `preview-${candidate.sourceId}`,
        trigger: candidate.automation.trigger,
        transfer: { sourceId: candidate.sourceId }
      });
    } catch (error) {
      invalid.push({
        fileName,
        reason: error instanceof Error ? error.message : t('The file is not valid.')
      });
    }
  }

  return {
    candidates,
    invalid,
    stats: {
      totalFound: files.length,
      validAutomations: candidates.length,
      invalidAutomations: invalid.length,
      duplicates: candidates.filter((candidate) => candidate.duplicateId).length,
      conflicts: candidates.filter((candidate) => candidate.conflictId).length
    }
  };
}

export function applyAutomationImport(existingAutomations, preview, mode = 'skip') {
  if (!['skip', 'replace', 'keep-both'].includes(mode)) throw new Error(`Unsupported import mode: ${mode}.`);
  const automations = existingAutomations.map((automation) => clone(automation));
  const importedIds = [];
  let imported = 0;
  let replaced = 0;
  let skipped = 0;

  for (const candidate of preview.candidates) {
    const duplicate = findDuplicate(automations, candidate.sourceId);
    const conflict = duplicate ? null : findConflict(automations, candidate.automation.trigger);
    const target = duplicate || conflict;

    if (target && mode === 'skip') {
      skipped += 1;
      continue;
    }

    if (target && mode === 'replace') {
      const replacement = importedAutomation(candidate, { id: target.id, trigger: candidate.automation.trigger });
      const index = automations.findIndex((automation) => automation.id === target.id);
      automations[index] = replacement;
      importedIds.push(replacement.id);
      replaced += 1;
      continue;
    }

    const trigger = mode === 'keep-both'
      ? uniqueTrigger(candidate.automation.trigger, automations)
      : candidate.automation.trigger;
    const nextAutomation = importedAutomation(candidate, { trigger });
    automations.unshift(nextAutomation);
    importedIds.push(nextAutomation.id);
    imported += 1;
  }

  return {
    automations,
    importedIds,
    imported,
    replaced,
    skipped,
    invalid: preview.invalid.length
  };
}
