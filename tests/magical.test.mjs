import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMagicalImport,
  createMagicalImportPreview,
  MAGICAL_FOLDER_ID
} from '../src/lib/importers/magical.mjs';

function magicalSnippet(overrides = {}) {
  return {
    body: '<p>Hello <strong>{{name}}</strong></p>',
    createdAt: '2026-07-01T10:00:00.000Z',
    id: 'magical-id-1',
    labeledPlaceholders: [{ label: 'name' }],
    lastUsedAt: 123456,
    name: 'Greeting',
    parentId: 'folder-1',
    plainTextBody: 'Hello {{name}}',
    trigger: '//hello',
    type: 'text',
    updatedAt: '2026-07-02T10:00:00.000Z',
    ...overrides
  };
}

test('imports only the top-level snippets object into Binder records', () => {
  const preview = createMagicalImportPreview({
    unrelatedSetting: { shouldBeIgnored: true },
    snippets: {
      'object-key-1': magicalSnippet()
    }
  });

  assert.deepEqual(preview.stats, {
    totalFound: 1,
    validTemplates: 1,
    invalidTemplates: 0,
    duplicates: 0,
    conflicts: 0
  });

  const record = preview.candidates[0].record;
  assert.equal(record.trigger, '//hello');
  assert.equal(record.title, 'Greeting');
  assert.equal(record.content.plainText, 'Hello {{name}}');
  assert.match(record.content.html, /Hello/);
  assert.equal(record.folderId, MAGICAL_FOLDER_ID);
  assert.equal(record.source, 'magical');
  assert.equal(record.externalId, 'magical-id-1');
  assert.deepEqual(record.metadata.placeholders, [{ label: 'name' }]);
  assert.equal(record.metadata.magicalParentId, 'folder-1');
  assert.equal(record.metadata.originalType, 'text');
  assert.equal(record.metadata.lastUsedAt, 123456);
});

test('uses the snippets object key when Magical id is missing', () => {
  const preview = createMagicalImportPreview({
    snippets: {
      'fallback-external-id': magicalSnippet({ id: '' })
    }
  });

  assert.equal(preview.candidates[0].record.externalId, 'fallback-external-id');
});

test('derives plain text and removes executable HTML', () => {
  const preview = createMagicalImportPreview({
    snippets: {
      unsafe: magicalSnippet({
        plainTextBody: '',
        body: '<p onclick="steal()">Safe<br>text</p><script>alert(1)</script>'
      })
    }
  });

  const record = preview.candidates[0].record;
  assert.equal(record.content.plainText, 'Safe\ntext');
  assert.doesNotMatch(record.content.html, /script|onclick|alert/i);
});

test('converts HTML line breaks accidentally stored in plainTextBody', () => {
  const preview = createMagicalImportPreview({
    snippets: {
      htmlPlainText: magicalSnippet({
        body: 'Hello XXX,<br><br>Best Regards,<br>Adam',
        plainTextBody: 'Hello XXX,<br><br>Best Regards,<br>Adam'
      })
    }
  });

  const record = preview.candidates[0].record;
  assert.equal(record.content.plainText, 'Hello XXX,\n\nBest Regards,\nAdam');
  assert.equal(record.content.html, 'Hello XXX,<br><br>Best Regards,<br>Adam');
});

test('prefers formatted body text when Magical plainTextBody has no line breaks', () => {
  const preview = createMagicalImportPreview({
    snippets: {
      collapsedPlainText: magicalSnippet({
        body: "Hello XXX,<br><br>It's Adam, Example Account Manager.<br><br>Best Regards,<br>Adam<br>Example Account Manager",
        plainTextBody: "Hello XXX,It's Adam, Example Account Manager.Best Regards,AdamExample Account Manager"
      })
    }
  });

  assert.equal(
    preview.candidates[0].record.content.plainText,
    "Hello XXX,\n\nIt's Adam, Example Account Manager.\n\nBest Regards,\nAdam\nExample Account Manager"
  );
});

test('rejects valid JSON without a snippets property', () => {
  assert.throws(
    () => createMagicalImportPreview('{"settings":{}}'),
    /no “snippets” section/
  );
  assert.throws(
    () => createMagicalImportPreview('null'),
    /no “snippets” section/
  );
});

test('rejects snippets arrays and invalid JSON clearly', () => {
  assert.throws(
    () => createMagicalImportPreview('{"snippets":[]}'),
    /wrong format/
  );
  assert.throws(
    () => createMagicalImportPreview('{bad json'),
    /not a JSON file/
  );
});

test('skips records with no trigger or no usable body', () => {
  const preview = createMagicalImportPreview({
    snippets: {
      missingTrigger: magicalSnippet({ trigger: '' }),
      missingBody: magicalSnippet({ body: '', plainTextBody: '' }),
      valid: magicalSnippet({ id: 'valid-id', trigger: '//valid' })
    }
  });

  assert.equal(preview.stats.totalFound, 3);
  assert.equal(preview.stats.validTemplates, 1);
  assert.equal(preview.stats.invalidTemplates, 2);
  assert.deepEqual(preview.invalid.map((item) => item.reason), ['No code.', 'No text.']);
});

test('detects external-id duplicates before trigger conflicts', () => {
  const existing = [
    {
      id: 'existing-duplicate',
      source: 'magical',
      externalId: 'magical-id-1',
      trigger: '//old'
    },
    {
      id: 'existing-conflict',
      source: null,
      externalId: null,
      trigger: '//conflict'
    }
  ];
  const preview = createMagicalImportPreview({
    snippets: {
      duplicate: magicalSnippet({ trigger: '//conflict' }),
      conflict: magicalSnippet({ id: 'magical-id-2', trigger: '//conflict' })
    }
  }, existing);

  assert.equal(preview.stats.duplicates, 1);
  assert.equal(preview.stats.conflicts, 1);
  assert.equal(preview.candidates[0].duplicateId, 'existing-duplicate');
  assert.equal(preview.candidates[0].conflictId, null);
  assert.equal(preview.candidates[1].conflictId, 'existing-conflict');
});

test('supports skip, replace and keep-both handling modes', () => {
  const existing = [{
    id: 'existing',
    source: 'magical',
    externalId: 'magical-id-1',
    trigger: '//hello',
    title: 'Old title',
    body: 'Old body'
  }];
  const preview = createMagicalImportPreview({
    snippets: {
      duplicate: magicalSnippet({ name: 'New title' })
    }
  }, existing);

  const skipped = applyMagicalImport(existing, preview, 'skip');
  assert.equal(skipped.templates.length, 1);
  assert.equal(skipped.templates[0].title, 'Old title');
  assert.equal(skipped.summary.skipped, 1);

  const replaced = applyMagicalImport(existing, preview, 'replace');
  assert.equal(replaced.templates.length, 1);
  assert.equal(replaced.templates[0].id, 'existing');
  assert.equal(replaced.templates[0].title, 'New title');
  assert.equal(replaced.summary.replaced, 1);

  const kept = applyMagicalImport(existing, preview, 'keep-both');
  assert.equal(kept.templates.length, 2);
  assert.equal(kept.templates[1].trigger, '//hello-2');
  assert.equal(kept.summary.imported, 1);
  assert.equal(kept.summary.renamed, 1);
});
