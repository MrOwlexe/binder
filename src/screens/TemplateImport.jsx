import React, { useRef, useState } from 'react';
import { msg, plural, t } from '../../shared/i18n.mjs';
import { snippetTitle } from '../../shared/templates.mjs';
import { api } from '../lib/api.js';
import { applyMagicalImport, createMagicalImportPreview } from '../lib/importers/magical.mjs';
import { mergeTemplates, parseTemplatesFile } from '../lib/templatesTransfer.mjs';
import { Keycap, Modal, useToast } from '../components/ui.jsx';

const EXPORT_SCRIPT = `chrome.storage.local.get(null, (data) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  link.download = "magical-storage.json";
  link.click();
});`;

const MODES = [
  ['skip', msg('Skip'), msg('Keep existing ones unchanged')],
  ['replace', msg('Replace'), msg('Take the version from the file')],
  ['keep-both', msg('Keep both'), msg('The new one gets a different code')]
];

export function ConflictModes({ mode, setMode }) {
  return (
    <fieldset className="choice-group">
      <legend>{t('What to do with the ones you already have?')}</legend>
      {MODES.map(([value, label, hint]) => (
        <label key={value}>
          <input type="radio" name="conflict-mode" checked={mode === value} onChange={() => setMode(value)} />
          <span><strong>{t(label)}</strong><small>{t(hint)}</small></span>
        </label>
      ))}
    </fieldset>
  );
}

export function TemplateImport({ snippets, onClose, onImport }) {
  const toast = useToast();
  const input = useRef(null);
  const [preview, setPreview] = useState(null);
  const [mode, setMode] = useState('skip');

  async function readFile(event) {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text().catch(() => ''));
      const own = parseTemplatesFile(data);
      if (own) {
        const ids = new Set(snippets.map((snippet) => snippet.id));
        const triggers = new Set(snippets.map((snippet) => snippet.trigger).filter(Boolean));
        setPreview({
          samples: own,
          invalid: 0,
          existing: own.filter((snippet) => ids.has(snippet.id) || triggers.has(snippet.trigger)).length
        });
        return;
      }
      const magical = createMagicalImportPreview(data, snippets);
      setPreview({
        samples: magical.candidates.map((candidate) => candidate.record),
        invalid: magical.stats.invalidTemplates,
        existing: magical.stats.duplicates + magical.stats.conflicts,
        magical
      });
    } catch (error) {
      toast(error instanceof SyntaxError ? new Error(t('This is not a JSON file, or it is damaged.')) : error);
    }
  }

  function confirm() {
    const { templates, summary } = preview.magical
      ? applyMagicalImport(snippets, preview.magical, mode)
      : mergeTemplates(snippets, preview.samples, mode);
    onImport(templates, t('Added: {imported}, replaced: {replaced}, skipped: {skipped}', summary));
  }

  const chooser = <input ref={input} type="file" accept=".json,application/json" hidden onChange={readFile} />;

  if (preview) {
    return (
      <Modal
        title={t('Check the import')}
        onClose={onClose}
        footer={<>
          <button type="button" className="button" onClick={() => setPreview(null)}>{t('Back')}</button>
          <button type="button" className="button primary" onClick={confirm} disabled={!preview.samples.length}>{t('Import now')}</button>
        </>}
      >
        <p>
          {t('The file has {count}', { count: plural(preview.samples.length, 'template') })}
          {preview.existing > 0 && t(', already in your list: {count}', { count: preview.existing })}
          {preview.invalid > 0 && t('. Without a code or text: {count}, these will be skipped', { count: preview.invalid })}.
        </p>
        <ul className="import-samples">
          {preview.samples.slice(0, 6).map((snippet) => <li key={snippet.id}><Keycap>{snippet.trigger || '—'}</Keycap>{snippetTitle(snippet)}</li>)}
        </ul>
        {preview.existing > 0 && <ConflictModes mode={mode} setMode={setMode} />}
      </Modal>
    );
  }

  return (
    <Modal
      title={t('Import templates')}
      onClose={onClose}
      footer={<>
        <button type="button" className="button" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className="button primary" onClick={() => input.current.click()}>{t('Choose file')}</button>
      </>}
    >
      {chooser}
      <p>{t('A template backup from Binder or a file from Magical will work.')}</p>
      <details>
        <summary>{t('How to get the file from Magical')}</summary>
        <ol>
          <li>{t('Open Magical from the Chrome toolbar, right-click inside its window and choose “Inspect”.')}</li>
          <li>{t('Go to the Console tab. If Chrome does not let you paste, type this first:')} <code>allow pasting</code></li>
          <li>{t('Paste the script and press Enter. This file will be downloaded:')} <code>magical-storage.json</code></li>
        </ol>
        <pre>{EXPORT_SCRIPT}</pre>
        <button type="button" className="button small" onClick={() => api.copyText(EXPORT_SCRIPT).then(() => toast(t('Script copied'))).catch(toast)}>{t('Copy script')}</button>
      </details>
    </Modal>
  );
}
