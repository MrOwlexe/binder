import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { t } from '../../shared/i18n.mjs';

const PATHS = {
  templates: 'M5 4h14v16H5zM9 9h6M9 13h6',
  automations: 'M13 3 5 14h6l-1 7 8-11h-6z',
  tabs: 'M3 19V6h7l2 3h9v10zM3 9h9',
  history: 'M12 7v5l3 2M12 21a9 9 0 1 0-9-9M3 7v5h5',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  duplicate: 'M8 8h12v12H8zM16 4H4v12M14 11v6M11 14h6',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  play: 'M7 4v16l13-8z',
  record: 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  check: 'M5 12l5 5 9-10',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  chevron: 'M9 5l7 7-7 7'
};

export function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconButton({ icon, label, ...props }) {
  return <button type="button" className="icon-button" title={label} aria-label={label} {...props}><Icon name={icon} /></button>;
}

/** Код шаблону у вигляді клавіші. */
export function Keycap({ children }) {
  return <kbd className="keycap">{children}</kbd>;
}

export function Switch({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

export function Field({ label, hint, problem, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {problem && <span className={`field-note ${problem.level}`}>{problem.text}</span>}
      {!problem && hint && <span className="field-note">{hint}</span>}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'modal wide' : 'modal'} onCancel={(event) => { event.preventDefault(); onClose(); }} aria-label={title}>
      <header><h2>{title}</h2><IconButton icon="close" label={t('Close')} onClick={onClose} /></header>
      <div className="modal-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}

const ToastContext = createContext(() => undefined);
export const useToast = () => useContext(ToastContext);

/** toast("текст"), toast(error) або toast("текст", { label, run }) з кнопкою скасування. */
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((message, action) => {
    const isError = message instanceof Error;
    clearTimeout(timer.current);
    setToast({ text: isError ? message.message : message, isError, action });
    timer.current = setTimeout(() => setToast(null), isError || action ? 8000 : 3000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast ${toast.isError ? 'error' : ''}`} role="status">
          <span>{toast.text}</span>
          {toast.action && <button type="button" onClick={() => { toast.action.run(); setToast(null); }}>{toast.action.label}</button>}
          <IconButton icon="close" label={t('Close message')} onClick={() => setToast(null)} />
        </div>
      )}
    </ToastContext.Provider>
  );
}

export const uid = (prefix) => `${prefix}-${crypto.randomUUID()}`;
export const hotkeyLabel = (accelerator) => String(accelerator || '').replace('Control', 'Ctrl').replace('Super', 'Win').split('+').join(' + ');

/**
 * Список, що зберігається сам: зміни пишуться через пів секунди після останньої,
 * а перед закриттям вікна — одразу.
 */
export function useAutoSavedList(load, save) {
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [status, setStatus] = useState('saved');
  const pending = useRef(null);
  const timer = useRef(null);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    try {
      await save(next);
      if (!pending.current) setStatus('saved');
    } catch (error) {
      setStatus('error');
      toast(new Error(t('Could not save changes: {error}', { error: error.message })));
    }
  }, [save, toast]);

  useEffect(() => {
    load().then(setItems).catch(toast);
    window.addEventListener('beforeunload', flush);
    window.addEventListener('blur', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('blur', flush);
      flush();
    };
  }, [load, flush, toast]);

  const update = useCallback((change) => {
    setItems((current) => {
      const next = typeof change === 'function' ? change(current) : change;
      pending.current = next;
      return next;
    });
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }, [flush]);

  return { items, update, status, flush };
}

export function SaveStatus({ status }) {
  const text = { saved: t('Saved'), saving: t('Saving…'), error: t('Not saved') }[status];
  return <span className={`save-status ${status}`} role="status">{status === 'saved' && <Icon name="check" size={14} />}{text}</span>;
}
