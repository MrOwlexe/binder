(() => {
  // Після оновлення розширення старий скрипт на сторінці стає недійсним: тоді його замінюємо.
  if (globalThis.__binderBridge?.alive()) return;
  globalThis.__binderBridge?.dispose();

  /** Помилка з готовим англійським текстом і значеннями: перекладає її сам Binder. */
  const failure = (text, values = {}) => Object.assign(new Error(text), { values });
  const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const isTop = window === window.top;

  /** Стабільна назва фрейму: порожня для самої сторінки, адреса — для вбудованих вікон. */
  function frameKey() {
    if (isTop) return '';
    if (/^https?:$/.test(location.protocol)) return location.origin + location.pathname;
    let index = 0;
    while (index < window.parent.length && window.parent[index] !== window) index += 1;
    return `inline:${window.name || index}`;
  }

  // ---------- Опис елементів ----------

  const CLICKABLE = 'button,a[href],[role="button"],[role="link"],[role="menuitem"],[role="option"],[role="tab"],[role="checkbox"],[role="switch"],input[type="button"],input[type="submit"],input[type="checkbox"],input[type="radio"],summary,label';
  const TEXT_INPUT = 'input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="image"]):not([type="reset"]),textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';

  const cleanText = (value) => String(value || '').replace(/\s+/g, ' ').trim();
  const quote = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\a ')}"`;
  // Ідентифікатори на кшталт «ember1234» чи «:r5:» змінюються щоразу, тому їм довіряти не можна.
  const looksGenerated = (value) => /\d{3,}|^:|:r|[0-9a-f]{8}-|^(ember|react|radix|mui|headlessui|gwt|ext-gen)/i.test(value);

  function matchesOnly(selector, element) {
    try {
      const found = document.querySelectorAll(selector);
      return found.length === 1 && found[0] === element;
    } catch {
      return false;
    }
  }

  function ownSelectors(element) {
    const tag = CSS.escape(element.tagName.toLowerCase());
    const selectors = [];
    if (element.id && !looksGenerated(element.id)) selectors.push(`#${CSS.escape(element.id)}`);
    for (const attribute of ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy', 'name', 'aria-label', 'placeholder', 'title']) {
      const value = element.getAttribute(attribute);
      if (value && value.length < 120 && !looksGenerated(value)) selectors.push(`${tag}[${attribute}=${quote(value)}]`);
    }
    return selectors;
  }

  function selectorFor(element) {
    const direct = ownSelectors(element).find((selector) => matchesOnly(selector, element));
    if (direct) return direct;
    const path = [];
    for (let current = element; current && current !== document.documentElement; current = current.parentElement) {
      if (current !== element) {
        const anchor = ownSelectors(current).find((selector) => matchesOnly(selector, current));
        const candidate = anchor && [anchor, ...path].join(' > ');
        if (candidate && matchesOnly(candidate, element)) return candidate;
      }
      const siblings = current.parentElement ? [...current.parentElement.children].filter((item) => item.tagName === current.tagName) : [];
      const tag = CSS.escape(current.tagName.toLowerCase());
      path.unshift(siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(current) + 1})` : tag);
    }
    return path.join(' > ');
  }

  function fieldLabel(element) {
    return cleanText(element.getAttribute('aria-label')
      || element.labels?.[0]?.innerText
      || document.getElementById(element.getAttribute('aria-labelledby') || '')?.innerText
      || element.getAttribute('placeholder')
      || element.getAttribute('name')
      || element.getAttribute('title'));
  }

  function describe(element) {
    const isField = element.matches(TEXT_INPUT);
    const isButton = !isField && element.matches(CLICKABLE);
    const text = isField ? '' : cleanText(element.innerText || element.value || element.getAttribute('aria-label') || element.getAttribute('title'));
    return {
      selector: selectorFor(element),
      // Запасний спосіб знайти кнопку, якщо сайт змінить свою розмітку.
      targetText: isButton && text.length <= 60 ? text : '',
      targetLabel: (isField ? fieldLabel(element) : text).slice(0, 60),
      targetKind: isField ? 'field' : isButton ? 'button' : 'text',
      frame: frameKey()
    };
  }

  // ---------- Пошук елементів ----------

  function isVisible(element) {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  }

  function find(step) {
    if (step.selector) {
      let found;
      try {
        found = [...document.querySelectorAll(step.selector)];
      } catch {
        throw failure('Wrong CSS selector: {selector}', { selector: step.selector });
      }
      const element = found.find(isVisible) || found[0];
      if (element) return element;
    }
    if (step.targetText) {
      const wanted = cleanText(step.targetText).toLowerCase();
      const matches = [...document.querySelectorAll(CLICKABLE)].filter((element) => isVisible(element)
        && cleanText(element.innerText || element.value || element.getAttribute('aria-label')).toLowerCase() === wanted);
      if (matches.length === 1) return matches[0];
    }
    return null;
  }

  const targetName = (step) => step.targetLabel || step.targetText || step.selector;

  async function waitForElement(step, isReady = () => true) {
    const deadline = Date.now() + step.timeout * 1000;
    let element;
    do {
      element = find(step);
      if (element && isReady(element)) return element;
      await sleep(150);
    } while (Date.now() < deadline);
    throw failure(element
      ? '“{target}” is on the page but not active.'
      : '“{target}” was not found on the page. The site may have changed: show the element again.', { target: targetName(step) });
  }

  // ---------- Дії ----------

  function escapeTextAsHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
  }

  // Редактори листів слухають лише «справжнє» введення, тому спершу пробуємо execCommand.
  function fillEditable(element, value, html) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    const markup = html || escapeTextAsHtml(value);
    const inserted = value === '' ? document.execCommand('delete') : document.execCommand('insertHTML', false, markup);
    if (!inserted) {
      element.innerHTML = markup;
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
    }
  }

  function setNativeValue(element, value) {
    const prototype = { INPUT: HTMLInputElement, TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[element.tagName]?.prototype;
    const setter = prototype && Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (!setter) throw failure('This element is not a text field.');
    setter.call(element, value);
  }

  function fill(element, step) {
    element.focus();
    const value = String(step.value ?? '');
    if (element.isContentEditable) {
      fillEditable(element, value, step.html);
      return;
    }
    if (['checkbox', 'radio'].includes(element.type)) {
      if (element.checked !== (value === 'true')) element.click();
      return;
    }
    if (element.tagName === 'SELECT') {
      const wanted = cleanText(value).toLowerCase();
      const option = [...element.options].find((item) => item.value === value)
        || [...element.options].find((item) => cleanText(item.text).toLowerCase() === wanted);
      if (!option) throw failure('The list has no option “{value}”.', { value });
      setNativeValue(element, option.value);
    } else {
      setNativeValue(element, value);
    }
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function click(element) {
    const box = element.getBoundingClientRect();
    const options = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2
    };
    element.dispatchEvent(new PointerEvent('pointerdown', options));
    element.dispatchEvent(new MouseEvent('mousedown', options));
    element.focus?.();
    element.dispatchEvent(new PointerEvent('pointerup', options));
    element.dispatchEvent(new MouseEvent('mouseup', options));
    element.click();
  }

  function pressKey(element, key) {
    const keyCode = { Enter: 13, Tab: 9, Escape: 27 }[key] || 0;
    const options = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true };
    const allowed = element.dispatchEvent(new KeyboardEvent('keydown', options));
    if (allowed && key === 'Enter') {
      const proceed = element.dispatchEvent(new KeyboardEvent('keypress', options));
      if (proceed && element.tagName === 'INPUT') element.form?.requestSubmit();
    }
    element.dispatchEvent(new KeyboardEvent('keyup', options));
  }

  const readText = (element) => String(element.innerText || element.textContent || '').trim();
  const isEnabled = (element) => !element.disabled && element.getAttribute('aria-disabled') !== 'true';

  async function executeStep(step) {
    if (step.type === 'waitFor') {
      const deadline = Date.now() + step.timeout * 1000;
      do {
        const element = find(step);
        const text = element ? readText(element) || String(element.value || '') : '';
        const present = Boolean(element) && isVisible(element) && (!step.expectedText || text.includes(step.expectedText));
        if (present !== Boolean(step.negate)) return { output: text || true };
        await sleep(200);
      } while (Date.now() < deadline);
      const values = { target: targetName(step), text: step.expectedText };
      if (step.expectedText) {
        throw failure(step.negate ? '“{target}” with the text “{text}” does not disappear from the page.' : '“{target}” with the text “{text}” did not appear.', values);
      }
      throw failure(step.negate ? '“{target}” does not disappear from the page.' : '“{target}” did not appear.', values);
    }

    if (step.type === 'pressKey') {
      const element = step.selector ? await waitForElement(step) : document.activeElement || document.body;
      element.focus?.();
      pressKey(element, step.key || 'Enter');
      return { output: true };
    }

    if (step.type === 'readElement') {
      const mode = step.readMode || 'text';
      const read = (element) => {
        if (mode === 'value') return element.value;
        if (mode === 'href') return element.closest('a')?.href;
        if (mode === 'attribute') return element.getAttribute(step.attribute);
        return element.matches('input,textarea,select') ? element.value : readText(element);
      };
      // Сайти часто показують порожній елемент, а текст довантажують пізніше.
      const element = await waitForElement(step, (candidate) => Boolean(read(candidate))).catch((error) => {
        if (find(step)) throw failure('“{target}” on the page is empty.', { target: targetName(step) });
        throw error;
      });
      return { output: read(element) };
    }

    if (step.type === 'click' || step.type === 'fill') {
      const element = await waitForElement(step, isEnabled);
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
      if (step.type === 'click') click(element);
      else fill(element, step);
      return { output: step.type === 'fill' ? step.value : true };
    }
    throw failure('Unknown step: {type}', { type: step.type });
  }

  function selectedText() {
    const active = document.activeElement;
    if (active && active.type !== 'password' && typeof active.selectionStart === 'number' && active.selectionStart !== active.selectionEnd) {
      return active.value.slice(active.selectionStart, active.selectionEnd).trim();
    }
    return String(window.getSelection() || '').trim();
  }

  // ---------- Вибір елемента та запис ----------

  const tell = (type, data = {}) => chrome.runtime.sendMessage({ source: 'binder-page', type, data }).catch(() => null);

  let stopMode = null;
  let overlay = null;

  function createOverlay(text, dotColor) {
    if (!document.documentElement) return null;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div');
    box.style.cssText = `position:fixed;display:none;border:2px solid #fff;outline:2px solid #0b0b0b;background:#0b0b0b1f;box-sizing:border-box;`;
    const badge = document.createElement('div');
    badge.style.cssText = `position:fixed;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:10px 16px;border:1px solid #4a4a4a;background:#0b0b0b;color:#f2f2f2;font:500 14px/1.3 "Segoe UI",system-ui,sans-serif;white-space:nowrap;`;
    const dot = document.createElement('span');
    dot.style.cssText = `width:9px;height:9px;border-radius:50%;background:${dotColor};`;
    badge.append(dot, text);
    if (!isTop) badge.style.display = 'none';
    shadow.append(box, badge);
    document.documentElement.append(host);
    return {
      highlight(element) {
        const rect = element.getBoundingClientRect();
        Object.assign(box.style, { display: 'block', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      },
      remove: () => host.remove()
    };
  }

  function listen(handlers) {
    const entries = Object.entries(handlers);
    for (const [type, handler] of entries) window.addEventListener(type, handler, true);
    return () => {
      for (const [type, handler] of entries) window.removeEventListener(type, handler, true);
    };
  }

  function startPicker(kind, text) {
    overlay = createOverlay(text || 'Binder: click the element you need. Esc to cancel', '#fff');
    const refine = (target) => {
      if (kind === 'button') return target.closest(CLICKABLE) || target;
      if (kind === 'field') {
        return target.closest(TEXT_INPUT) || target.closest('label')?.control || target.querySelector?.(TEXT_INPUT) || target;
      }
      return target;
    };
    const block = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    return listen({
      mousemove: (event) => {
        if (event.target instanceof Element) overlay?.highlight(refine(event.target));
      },
      pointerdown: block,
      mousedown: block,
      pointerup: block,
      mouseup: block,
      click: (event) => {
        block(event);
        if (event.target instanceof Element) tell('picked', describe(refine(event.target)));
      },
      keydown: (event) => {
        if (event.key !== 'Escape') return;
        block(event);
        tell('pick-canceled');
      }
    });
  }

  function startRecorder(text) {
    overlay = createOverlay(text || 'Binder is recording what you do', '#ff5a4f');
    const recorded = new WeakMap();
    const editableStart = new WeakMap();
    const editableRoot = (element) => {
      let root = element.closest?.('[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]');
      while (root?.parentElement?.isContentEditable) root = root.parentElement;
      return root;
    };

    const recordFill = (element) => {
      const editable = editableRoot(element);
      if (editable) {
        const text = readText(editable);
        if (!editableStart.has(editable) || editableStart.get(editable) === text) return;
        editableStart.set(editable, text);
        tell('action', { type: 'fill', value: text, ...describe(editable) });
        return;
      }
      if (!element.matches?.(TEXT_INPUT)) return;
      // Паролі не записуємо ніколи: на цьому місці буде ручний крок.
      if (element.type === 'password') {
        if (element.value && !recorded.has(element)) {
          recorded.set(element, true);
          tell('action', { type: 'manual', targetLabel: fieldLabel(element) });
        }
        return;
      }
      if (recorded.get(element) === element.value) return;
      recorded.set(element, element.value);
      const value = element.tagName === 'SELECT' ? cleanText(element.selectedOptions[0]?.text) : element.value;
      tell('action', { type: 'fill', value, ...describe(element) });
    };

    return listen({
      focusin: (event) => {
        const editable = event.target instanceof Element && editableRoot(event.target);
        if (editable) editableStart.set(editable, readText(editable));
      },
      focusout: (event) => {
        if (event.target instanceof Element && editableRoot(event.target)) recordFill(event.target);
      },
      change: (event) => {
        if (event.target instanceof Element) recordFill(event.target);
      },
      keydown: (event) => {
        if (event.key !== 'Enter' || event.isComposing || !event.isTrusted || event.target?.tagName !== 'INPUT') return;
        recordFill(event.target);
        if (event.target.type !== 'password') tell('action', { type: 'pressKey', key: 'Enter', ...describe(event.target) });
      },
      click: (event) => {
        // Штучні кліки створює сам сайт (наприклад, Enter у формі «натискає» кнопку).
        if (!event.isTrusted || event.detail === 0 || !(event.target instanceof Element)) return;
        if (event.target.closest(TEXT_INPUT) || editableRoot(event.target)) return;
        let element = event.target.closest(CLICKABLE) || event.target;
        if (element.tagName === 'LABEL' && element.control) {
          if (element.control.matches(TEXT_INPUT)) return;
          element = element.control;
        }
        if (element === document.body || element === document.documentElement) return;
        tell('action', { type: 'click', ...describe(element) });
      }
    });
  }

  function setMode(mode) {
    stopMode?.();
    stopMode = null;
    overlay?.remove();
    overlay = null;
    if (mode?.mode === 'pick') stopMode = startPicker(mode.kind, mode.text);
    if (mode?.mode === 'record') stopMode = startRecorder(mode.text);
  }

  // ---------- Зв’язок із розширенням ----------

  const onMessage = (message, _sender, sendResponse) => {
    if (message?.source !== 'binder-bridge') return false;
    if (message.action === 'mode') {
      setMode(message.mode);
      if (isTop) sendResponse({ ok: true });
      return false;
    }
    // Команду виконує лише той фрейм, якому вона призначена.
    if (message.frame !== frameKey()) return false;
    if (message.action === 'ping') {
      sendResponse({ ok: true });
      return false;
    }
    if (message.action !== 'step') return false;
    executeStep(message.step).then(
      (result) => sendResponse({ ok: true, result }),
      (error) => sendResponse({ ok: false, error: error?.message || String(error), values: error?.values || {} })
    );
    return true;
  };

  chrome.runtime.onMessage.addListener(onMessage);
  globalThis.__binderBridge = {
    alive: () => {
      try {
        return Boolean(chrome.runtime?.id);
      } catch {
        return false;
      }
    },
    dispose: () => setMode(null),
    selectedText
  };
  tell('ready').then((mode) => {
    if (mode) setMode(mode);
  });
})();
