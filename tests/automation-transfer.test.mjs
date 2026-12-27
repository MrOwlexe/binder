import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyAutomationImport,
  automationFileName,
  createAutomationImportPreview,
  serializeAutomation
} from '../src/lib/automationTransfer.mjs';

function sampleAutomation(overrides = {}) {
  return {
    id: 'automation-source-1',
    name: 'Give bonus',
    description: 'Admin and helpdesk workflow',
    trigger: ';;bonus',
    browser: 'chrome',
    enabled: true,
    variables: [
      {
        id: 'variable-1',
        name: 'playerId',
        label: 'Player ID',
        type: 'text',
        source: 'clipboard',
        defaultValue: ''
      }
    ],
    steps: [
      {
        id: 'step-1',
        type: 'fill',
        name: 'Fill player ID',
        selector: '#player',
        value: '{{playerId}}'
      },
      {
        id: 'step-2',
        type: 'javascript',
        name: 'Prepare comment',
        code: 'result = variables.playerId;'
      }
    ],
    createdAt: '2026-07-25T10:00:00.000Z',
    updatedAt: '2026-07-25T10:00:00.000Z',
    ...overrides
  };
}

test('exports one portable readable automation file without transfer metadata', () => {
  const automation = sampleAutomation({
    transfer: { sourceId: 'original-source', importedAt: '2026-07-25T11:00:00.000Z' }
  });
  const json = serializeAutomation(automation, '2026-07-25T12:00:00.000Z');
  const exported = JSON.parse(json);

  assert.equal(exported.format, 'binder-automation');
  assert.equal(exported.version, 1);
  assert.equal(exported.sourceId, 'original-source');
  assert.equal(exported.automation.id, 'original-source');
  assert.equal(exported.automation.transfer, undefined);
  assert.equal(exported.automation.steps[1].code, 'result = variables.playerId;');
  assert.equal(automationFileName(automation), 'Give bonus.binder-automation.json');
});

test('previews valid, invalid, duplicate and trigger-conflict files', () => {
  const validText = serializeAutomation(sampleAutomation());
  const conflictText = serializeAutomation(sampleAutomation({
    id: 'automation-source-2',
    name: 'Second workflow'
  }));
  const existing = [
    sampleAutomation(),
    sampleAutomation({ id: 'local-other', trigger: ';;other' })
  ];
  const preview = createAutomationImportPreview([
    { name: 'duplicate.json', text: validText },
    { name: 'conflict.json', text: conflictText },
    { name: 'bad.json', text: '{"format":"wrong"}' }
  ], existing);

  assert.deepEqual(preview.stats, {
    totalFound: 3,
    validAutomations: 2,
    invalidAutomations: 1,
    duplicates: 1,
    conflicts: 1
  });
  assert.equal(preview.candidates[0].containsJavaScript, true);
});

test('supports skip, replace and keep-both automation imports', () => {
  const existing = [sampleAutomation()];
  const preview = createAutomationImportPreview([
    { name: 'bonus.json', text: serializeAutomation(sampleAutomation({ name: 'Updated bonus' })) }
  ], existing);

  const skipped = applyAutomationImport(existing, preview, 'skip');
  assert.equal(skipped.skipped, 1);
  assert.equal(skipped.automations[0].name, 'Give bonus');

  const replaced = applyAutomationImport(existing, preview, 'replace');
  assert.equal(replaced.replaced, 1);
  assert.equal(replaced.automations[0].name, 'Updated bonus');
  assert.equal(replaced.automations[0].id, 'automation-source-1');

  const kept = applyAutomationImport(existing, preview, 'keep-both');
  assert.equal(kept.imported, 1);
  assert.equal(kept.automations.length, 2);
  assert.equal(kept.automations[0].trigger, ';;bonus-imported-2');
});

test('rejects unsupported step code shapes and duplicate variable names', () => {
  const badStep = sampleAutomation({
    steps: [{ id: 'x', type: 'shell', name: 'Run shell' }]
  });
  const duplicateVariables = sampleAutomation({
    variables: [
      { id: '1', name: 'amount' },
      { id: '2', name: 'amount' }
    ]
  });
  const preview = createAutomationImportPreview([
    { name: 'bad-step.json', text: serializeAutomation(badStep) },
    { name: 'duplicate-vars.json', text: serializeAutomation(duplicateVariables) }
  ]);

  assert.equal(preview.stats.validAutomations, 0);
  assert.equal(preview.stats.invalidAutomations, 2);
});
