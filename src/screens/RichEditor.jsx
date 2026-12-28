import React, { useEffect, useRef } from 'react';
import { msg, t } from '../../shared/i18n.mjs';
import { keys } from '../../shared/platform.mjs';
import { textToHtml } from '../../shared/templates.mjs';
import { plainTextFromHtml, sanitizeMagicalHtml } from '../lib/importers/magical.mjs';
import { IconButton } from '../components/ui.jsx';

const INSERTS = [
  [msg('name'), msg('A field Binder will ask for')],
  [msg('date'), msg('Today’s date')],
  [msg('time'), msg('Current time')],
  [msg('clipboard'), msg('Copied text')]
];

/** Текст шаблону з простим форматуванням. Для нового шаблону передайте інший key. */
export function RichEditor({ html, text, onChange }) {
  const ref = useRef(null);

  useEffect(() => {
    ref.current.innerHTML = html ? sanitizeMagicalHtml(html) || '' : textToHtml(text);
    document.execCommand('defaultParagraphSeparator', false, 'div');
  }, []);

  const emit = () => {
    const nextHtml = sanitizeMagicalHtml(ref.current.innerHTML);
    onChange({ html: nextHtml, plainText: plainTextFromHtml(nextHtml || '') });
  };
  const run = (command, value) => {
    ref.current.focus();
    document.execCommand(command, false, value);
    emit();
  };
  const paste = (event) => {
    event.preventDefault();
    const pastedHtml = sanitizeMagicalHtml(event.clipboardData.getData('text/html'));
    const markup = pastedHtml || textToHtml(event.clipboardData.getData('text/plain'));
    if (markup) document.execCommand('insertHTML', false, markup);
  };
  // Кнопки не мають забирати курсор із тексту.
  const keepFocus = (event) => event.preventDefault();

  return (
    <div className="rich-editor">
      <div className="editor-toolbar" onMouseDown={keepFocus}>
        <button type="button" className="icon-button" title={keys(t('Bold (Ctrl+B)'))} aria-label={t('Bold')} onClick={() => run('bold')}><b>B</b></button>
        <button type="button" className="icon-button" title={keys(t('Italic (Ctrl+I)'))} aria-label={t('Italic')} onClick={() => run('italic')}><i>I</i></button>
        <IconButton icon="list" label={t('List')} onClick={() => run('insertUnorderedList')} />
        <span className="toolbar-gap">{t('Insert:')}</span>
        {INSERTS.map(([name, hint]) => (
          <button type="button" className="insert-chip" key={name} title={t(hint)} onClick={() => run('insertText', `{{${t(name)}}}`)}>{t(name)}</button>
        ))}
      </div>
      <div ref={ref} className="editor-surface" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t('Template text')} onInput={emit} onPaste={paste} />
    </div>
  );
}
