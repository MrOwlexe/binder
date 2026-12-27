import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../shared/i18n.mjs';
import { interpolate, matchesQuery, searchSnippets, snippetText, snippetTitle } from '../../shared/templates.mjs';
import { api } from '../lib/api.js';
import { Icon, Keycap } from '../components/ui.jsx';

const LIMIT = 60;

function Search({ snippets, automations, onError }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef(null);
  const results = useMemo(() => [
    ...automations
      .filter((automation) => query.trim() && matchesQuery(query, [automation.name, automation.trigger, automation.description]))
      .map((automation) => ({ kind: 'automation', id: automation.id, trigger: automation.trigger, title: automation.name, text: t('Run automation') })),
    ...searchSnippets(snippets, query)
      .map((snippet) => ({ kind: 'snippet', id: snippet.id, trigger: snippet.trigger, title: snippetTitle(snippet), text: snippetText(snippet) }))
  ].slice(0, LIMIT), [snippets, automations, query]);
  const current = results[index];

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const choose = (item) => item && api.paletteChoose(item.kind, item.id).catch(onError);
  const onKeyDown = (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && results.length) {
      event.preventDefault();
      setIndex((index + step + results.length) % results.length);
    }
    if (event.key === 'Enter') choose(current);
  };

  return (
    <>
      <div className="palette-search">
        <Icon name="search" size={20} />
        <input autoFocus value={query} placeholder={t('Code, name or words from the text')} aria-label={t('Search')} role="combobox" aria-expanded="true" aria-controls="palette-results" onChange={(event) => { setQuery(event.target.value); setIndex(0); }} onKeyDown={onKeyDown} />
      </div>
      <div className="palette-body">
        <div className="palette-results" id="palette-results" role="listbox" ref={listRef}>
          {results.map((item, position) => (
            <div key={item.id} role="option" className="palette-item" aria-selected={position === index} onMouseMove={() => setIndex(position)} onClick={() => choose(item)}>
              <Keycap>{item.trigger || (item.kind === 'automation' ? '▶' : '—')}</Keycap><span>{item.title}</span>
            </div>
          ))}
          {!results.length && <p className="empty">{t('Nothing found')}</p>}
        </div>
        {current && <pre className="palette-preview">{current.text}</pre>}
      </div>
      <footer className="palette-foot"><span><b>↑ ↓</b> {t('choose')}</span><span><b>Enter</b> {current?.kind === 'automation' ? t('run') : t('insert')}</span><span><b>Esc</b> {t('close')}</span></footer>
    </>
  );
}

function Fill({ state, onError }) {
  const [values, setValues] = useState(state.values);
  const set = (name, value) => setValues((current) => ({ ...current, [name]: value }));
  const isAutomation = state.kind === 'automation';
  return (
    <form className="palette-fill" onSubmit={(event) => { event.preventDefault(); api.paletteSubmit(values).catch(onError); }}>
      <h1>{state.title}</h1>
      <div className="palette-fields">
        {state.fields.map((field, index) => (
          <label className="field" key={field.name}>
            <span className="field-label">{field.label}</span>
            {field.type === 'select' && (
              <select autoFocus={index === 0} value={values[field.name] ?? ''} onChange={(event) => set(field.name, event.target.value)}>
                <option value="">{t('Choose')}</option>
                {field.options.map((option) => <option key={option}>{option}</option>)}
              </select>
            )}
            {field.type === 'checkbox' && <input type="checkbox" autoFocus={index === 0} checked={Boolean(values[field.name])} onChange={(event) => set(field.name, event.target.checked)} />}
            {!['select', 'checkbox'].includes(field.type) && <input autoFocus={index === 0} type={field.type} value={values[field.name] ?? ''} onChange={(event) => set(field.name, event.target.value)} />}
          </label>
        ))}
      </div>
      {state.preview && <pre className="palette-preview">{interpolate(state.preview, Object.fromEntries(Object.entries(values).filter(([, value]) => value)))}</pre>}
      <footer className="palette-foot">
        <span><b>Esc</b> {t('cancel')}</span>
        <button type="submit" className="button primary">{isAutomation ? t('Run') : t('Insert')}</button>
      </footer>
    </form>
  );
}

export function Palette() {
  const [session, setSession] = useState({ key: 0, state: null });
  const [error, setError] = useState('');

  useEffect(() => {
    // Новий key щоразу дає чистий пошук і правильний фокус.
    const open = (state) => {
      setError('');
      setSession((current) => ({ key: current.key + 1, state }));
    };
    api.paletteReady().then((state) => state && open(state));
    const onKeyDown = (event) => {
      if (event.key === 'Escape') api.paletteHide();
    };
    window.addEventListener('keydown', onKeyDown);
    const unsubscribe = api.onPalette(open);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe();
    };
  }, []);

  const { key, state } = session;
  if (!state) return null;
  const onError = (failure) => setError(failure.message);
  return (
    <div className="palette">
      {error && <p className="banner error">{error}</p>}
      {state.mode === 'search'
        ? <Search key={key} snippets={state.snippets} automations={state.automations} onError={onError} />
        : <Fill key={key} state={state} onError={onError} />}
    </div>
  );
}
