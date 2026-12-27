import React, { useEffect, useMemo, useRef, useState } from 'react';
import { plural, t } from '../../shared/i18n.mjs';
import { extractVariables, manualVariables, searchSnippets, snippetText, snippetTitle } from '../../shared/templates.mjs';
import { triggerProblem } from '../../shared/triggers.mjs';
import { api } from '../lib/api.js';
import { Hero } from '../components/Hero.jsx';
import { RichEditor } from './RichEditor.jsx';
import { TemplateImport } from './TemplateImport.jsx';
import { Field, Icon, IconButton, Keycap, SaveStatus, uid, useToast } from '../components/ui.jsx';

const ALL = '';

/** Другий рядок у списку: продовження тексту без того, що вже є в назві. */
function excerpt(snippet) {
  const text = snippetText(snippet).replace(/\s+/g, ' ');
  const title = snippetTitle(snippet).replace(/\s+/g, ' ');
  const start = text.indexOf(title);
  // Довга назва в списку обрізається, тому тоді показуємо текст від початку.
  return (start < 0 || title.length > 45 ? text : text.slice(start + title.length)).trim().slice(0, 120);
}

function TemplateEditor({ snippet, folders, others, status, onChange, onDelete, onDuplicate }) {
  const toast = useToast();
  const text = snippetText(snippet);
  const fields = manualVariables(text);

  const changeText = ({ html, plainText }) => onChange({
    body: plainText,
    content: { ...snippet.content, html, plainText },
    variables: extractVariables(plainText)
  });
  const copy = () => api.copySnippet(snippet.id).then(() => toast(t('Text copied'))).catch(toast);

  return (
    <section className="editor" aria-label={t('Edit template')}>
      <header className="editor-head">
        <SaveStatus status={status} />
        <div className="actions">
          <button type="button" className="button" onClick={copy} disabled={!text}><Icon name="copy" />{t('Copy')}</button>
          <IconButton icon="duplicate" label={t('Duplicate template')} onClick={onDuplicate} />
          <IconButton icon="trash" label={t('Delete template')} onClick={onDelete} />
        </div>
      </header>
      <div className="editor-row">
        <Field label={t('Code')} hint={t('Type it in any app')} problem={triggerProblem(snippet.trigger, snippet.id, others)}>
          <input className="mono" value={snippet.trigger || ''} onChange={(event) => onChange({ trigger: event.target.value.trim() })} spellCheck="false" />
        </Field>
        <Field label={t('Name')}>
          <input value={snippet.title || ''} placeholder={snippetTitle(snippet)} onChange={(event) => onChange({ title: event.target.value || null })} />
        </Field>
        <Field label={t('Folder')}>
          <input list="folders" value={snippet.category || ''} onChange={(event) => onChange({ category: event.target.value })} />
          <datalist id="folders">{folders.map((folder) => <option value={folder} key={folder} />)}</datalist>
        </Field>
      </div>
      <RichEditor key={snippet.id} html={snippet.content?.html} text={text} onChange={changeText} />
      {fields.length > 0 && (
        <div className="template-fields">
          <h3>{t('Template fields')}</h3>
          <p>{t('Binder asks for empty fields before inserting. If you type a value here, it will be filled in automatically.')}</p>
          <div className="field-grid">
            {fields.map((name) => (
              <Field label={name} key={name}>
                <input value={snippet.defaults?.[name] || ''} placeholder={t('Ask every time')} onChange={(event) => onChange({ defaults: { ...snippet.defaults, [name]: event.target.value } })} />
              </Field>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function Templates({ list, automations }) {
  const toast = useToast();
  const { items: snippets, update, status } = list;
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState(ALL);
  const [importing, setImporting] = useState(false);
  const [selectedId, setSelectedId] = useState(() => searchSnippets(snippets, '')[0]?.id);
  const listRef = useRef(null);

  const folders = useMemo(() => [...new Set(snippets.map((snippet) => snippet.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [snippets]);
  const visible = useMemo(
    () => searchSnippets(folder ? snippets.filter((snippet) => snippet.category === folder) : snippets, query),
    [snippets, folder, query]
  );
  const selected = snippets.find((snippet) => snippet.id === selectedId);
  const withTriggers = useMemo(() => [...snippets, ...automations], [snippets, automations]);

  useEffect(() => {
    if (folder && !folders.includes(folder)) setFolder(ALL);
  }, [folder, folders]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const add = (snippet) => {
    update((items) => [snippet, ...items]);
    setQuery('');
    setSelectedId(snippet.id);
  };
  const create = () => add({ id: uid('snippet'), trigger: '', title: null, category: folder || t('My templates'), tags: [], defaults: {}, body: '', variables: [] });
  const duplicate = () => add({ ...structuredClone(selected), id: uid('snippet'), trigger: '', title: t('{title} (copy)', { title: snippetTitle(selected) }), source: undefined, externalId: undefined });
  const remove = () => {
    const position = visible.findIndex((snippet) => snippet.id === selected.id);
    const removed = selected;
    update((items) => items.filter((item) => item.id !== removed.id));
    setSelectedId((visible[position + 1] || visible[position - 1])?.id);
    toast(t('Template deleted'), {
      label: t('Undo'),
      run: () => {
        update((items) => [removed, ...items]);
        setSelectedId(removed.id);
      }
    });
  };

  return (
    <>
    <Hero lit={plural(snippets.length, 'template')} dim={t('within reach')}>
      <button type="button" className="button" onClick={() => setImporting(true)}>{t('Import')}</button>
      <button type="button" className="button primary" onClick={create}><Icon name="plus" />{t('New template')}</button>
    </Hero>
    <div className="split">
      <section className="list-pane" aria-label={t('Template list')}>
        <div className="list-tools">
          <div className="search-box">
            <Icon name="search" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('Code or text')} aria-label={t('Search templates')} />
          </div>
        </div>
        <div className="list-tools secondary">
          <select value={folder} onChange={(event) => setFolder(event.target.value)} aria-label={t('Folder')}>
            <option value={ALL}>{t('All folders')}</option>
            {folders.map((name) => <option key={name}>{name}</option>)}
          </select>
          <span>{visible.length}</span>
        </div>
        <div className="list" ref={listRef}>
          {visible.map((snippet) => (
            <button type="button" className="list-item" key={snippet.id} aria-current={snippet.id === selectedId} onClick={() => setSelectedId(snippet.id)}>
              <Keycap>{snippet.trigger || '—'}</Keycap>
              <span className="list-copy">
                <strong>{snippetTitle(snippet)}</strong>
                <span>{excerpt(snippet)}</span>
              </span>
            </button>
          ))}
          {!visible.length && (
            <div className="empty">
              {snippets.length ? <p>{t('Nothing found. Try another word or choose “All folders”.')}</p> : <p>{t('Your templates will be here. Create the first one or import them from Magical.')}</p>}
            </div>
          )}
        </div>
      </section>
      {selected ? (
        <TemplateEditor
          snippet={selected}
          folders={folders}
          others={withTriggers}
          status={status}
          onChange={(patch) => update((items) => items.map((item) => (item.id === selected.id ? { ...item, ...patch } : item)))}
          onDelete={remove}
          onDuplicate={duplicate}
        />
      ) : <section className="editor empty"><p>{t('Choose a template from the list or create a new one.')}</p></section>}
      {importing && (
        <TemplateImport
          snippets={snippets}
          onClose={() => setImporting(false)}
          onImport={(next, message) => {
            update(next);
            setImporting(false);
            toast(message);
          }}
        />
      )}
    </div>
    </>
  );
}
