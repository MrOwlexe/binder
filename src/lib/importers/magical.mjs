import { t } from '../../../shared/i18n.mjs';

export const MAGICAL_FOLDER_ID = 'imported-from-magical';
export const MAGICAL_FOLDER_NAME = 'Imported from Magical';

const ALLOWED_TAGS = new Set([
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'del',
  'div',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'ins',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strike',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul'
]);

const BLOCKED_TAGS = new Set([
  'base',
  'button',
  'embed',
  'form',
  'iframe',
  'input',
  'link',
  'math',
  'meta',
  'noscript',
  'object',
  'script',
  'select',
  'style',
  'svg',
  'template',
  'textarea'
]);

const BLOCK_TAGS = new Set([
  'blockquote',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ol',
  'p',
  'pre',
  'table',
  'tr',
  'ul'
]);

function asNullableString(value) {
  return typeof value === 'string' && value.trim() ? value : null;
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `magical-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isSafeUrl(value) {
  const normalized = value.trim().replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, '');
  if (!normalized) return false;
  if (normalized.startsWith('#')) return true;
  if (normalized.startsWith('/') && !normalized.startsWith('//')) return true;
  if (normalized.startsWith('./') || normalized.startsWith('../')) return true;
  if (/^(https?:|mailto:|tel:)/i.test(normalized)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(normalized) && !normalized.startsWith('//');
}

function sanitizeElement(sourceNode, targetDocument) {
  if (sourceNode.nodeType === 3) return targetDocument.createTextNode(sourceNode.nodeValue || '');
  if (sourceNode.nodeType !== 1) return null;

  const tagName = sourceNode.tagName.toLowerCase();
  if (BLOCKED_TAGS.has(tagName)) return null;

  if (!ALLOWED_TAGS.has(tagName)) {
    const fragment = targetDocument.createDocumentFragment();
    for (const child of sourceNode.childNodes) {
      const sanitizedChild = sanitizeElement(child, targetDocument);
      if (sanitizedChild) fragment.appendChild(sanitizedChild);
    }
    return fragment;
  }

  const element = targetDocument.createElement(tagName);
  if (tagName === 'a') {
    const href = sourceNode.getAttribute('href');
    if (href && isSafeUrl(href)) element.setAttribute('href', href);

    const title = sourceNode.getAttribute('title');
    if (title) element.setAttribute('title', title);

    if (sourceNode.getAttribute('target') === '_blank') {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    }
  }

  for (const child of sourceNode.childNodes) {
    const sanitizedChild = sanitizeElement(child, targetDocument);
    if (sanitizedChild) element.appendChild(sanitizedChild);
  }

  return element;
}

function fallbackPlainText(html) {
  return String(html)
    .replace(/<(script|style|noscript|template|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr|ul|ol)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeMagicalHtml(value) {
  if (typeof value !== 'string' || !value.trim()) return null;

  if (typeof DOMParser === 'undefined') {
    const plainText = fallbackPlainText(value);
    return plainText ? escapeHtml(plainText).replace(/\n/g, '<br>') : null;
  }

  const parsed = new DOMParser().parseFromString(value, 'text/html');
  const output = parsed.createElement('div');
  for (const child of parsed.body.childNodes) {
    const sanitizedChild = sanitizeElement(child, parsed);
    if (sanitizedChild) output.appendChild(sanitizedChild);
  }

  const html = output.innerHTML.trim();
  return html || null;
}

export function plainTextFromHtml(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  if (typeof DOMParser === 'undefined') return fallbackPlainText(value);

  const parsed = new DOMParser().parseFromString(value, 'text/html');
  for (const element of parsed.body.querySelectorAll('script, style, noscript, template, svg, math')) {
    element.remove();
  }
  for (const lineBreak of parsed.body.querySelectorAll('br')) {
    lineBreak.replaceWith(parsed.createTextNode('\n'));
  }
  for (const block of parsed.body.querySelectorAll([...BLOCK_TAGS].join(','))) {
    block.appendChild(parsed.createTextNode('\n'));
  }

  return (parsed.body.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseInput(input) {
  if (typeof input !== 'string') {
    if (input && typeof input === 'object') return input;
    throw new Error(t('A JSON file exported from Magical is required.'));
  }

  try {
    return JSON.parse(input);
  } catch {
    throw new Error(t('This is not a JSON file, or it is damaged.'));
  }
}

function requireSnippets(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.prototype.hasOwnProperty.call(input, 'snippets')) {
    throw new Error(t('The file has no “snippets” section. It does not look like a Magical export.'));
  }
  if (!input.snippets || typeof input.snippets !== 'object' || Array.isArray(input.snippets)) {
    throw new Error(t('The “snippets” section of the file has the wrong format.'));
  }
  return input.snippets;
}

function createRecord(sourceKey, snippet) {
  const trigger = typeof snippet?.trigger === 'string' ? snippet.trigger.trim() : '';
  const sanitizedHtml = sanitizeMagicalHtml(snippet?.body);
  const rawPlainText = typeof snippet?.plainTextBody === 'string' ? snippet.plainTextBody.trim() : '';
  const suppliedPlainText = /<br\b|<\/(?:p|div|li|h[1-6]|blockquote|pre|tr|ul|ol)\s*>/i.test(rawPlainText)
    ? plainTextFromHtml(rawPlainText)
    : rawPlainText;
  const formattedBodyText = plainTextFromHtml(sanitizedHtml || snippet?.body || '');
  const plainText = formattedBodyText || suppliedPlainText;

  if (!trigger) return { error: t('No code.') };
  if (!plainText.trim()) return { error: t('No text.') };

  const externalId = asNullableString(snippet?.id) || sourceKey;
  const placeholders = Array.isArray(snippet?.labeledPlaceholders) ? snippet.labeledPlaceholders : [];

  return {
    record: {
      id: makeId(),
      trigger,
      title: typeof snippet?.name === 'string' && snippet.name.trim() ? snippet.name.trim() : null,
      content: {
        plainText,
        html: sanitizedHtml
      },
      folderId: MAGICAL_FOLDER_ID,
      source: 'magical',
      externalId,
      metadata: {
        magicalParentId: asNullableString(snippet?.parentId),
        originalType: asNullableString(snippet?.type),
        createdAt: asNullableString(snippet?.createdAt),
        updatedAt: asNullableString(snippet?.updatedAt),
        lastUsedAt: typeof snippet?.lastUsedAt === 'number' && Number.isFinite(snippet.lastUsedAt) ? snippet.lastUsedAt : null,
        placeholders
      }
    }
  };
}

function findExternalDuplicate(items, record) {
  return items.find((item) => item?.source === record.source && item?.externalId === record.externalId);
}

function findTriggerConflict(items, record) {
  return items.find((item) => String(item?.trigger || '').trim() === record.trigger);
}

export function createMagicalImportPreview(input, existingTemplates = []) {
  const parsedInput = parseInput(input);
  const snippets = requireSnippets(parsedInput);
  const entries = Object.entries(snippets);
  const candidates = [];
  const invalid = [];
  const seenValid = [];

  for (const [sourceKey, snippet] of entries) {
    const converted = createRecord(sourceKey, snippet);
    if (converted.error) {
      invalid.push({ sourceKey, reason: converted.error });
      continue;
    }

    const record = converted.record;
    const duplicate = findExternalDuplicate([...existingTemplates, ...seenValid], record);
    const conflict = duplicate ? null : findTriggerConflict([...existingTemplates, ...seenValid], record);
    candidates.push({
      sourceKey,
      record,
      duplicateId: duplicate?.id || null,
      conflictId: conflict?.id || null
    });
    seenValid.push(record);
  }

  return {
    candidates,
    invalid,
    stats: {
      totalFound: entries.length,
      validTemplates: candidates.length,
      invalidTemplates: invalid.length,
      duplicates: candidates.filter((candidate) => candidate.duplicateId).length,
      conflicts: candidates.filter((candidate) => candidate.conflictId).length
    }
  };
}

function uniqueTrigger(trigger, templates) {
  const usedTriggers = new Set(templates.map((item) => String(item?.trigger || '').trim()));
  if (!usedTriggers.has(trigger)) return trigger;

  let suffix = 2;
  while (usedTriggers.has(`${trigger}-${suffix}`)) suffix += 1;
  return `${trigger}-${suffix}`;
}

function binderCompatibleRecord(record) {
  return {
    ...record,
    category: MAGICAL_FOLDER_NAME,
    tags: ['magical', 'imported'],
    defaults: {},
    variables: [],
    body: record.content.plainText
  };
}

export function applyMagicalImport(existingTemplates, preview, mode = 'skip') {
  if (!['skip', 'replace', 'keep-both'].includes(mode)) {
    throw new Error(`Unsupported duplicate mode: ${mode}`);
  }

  const templates = [...existingTemplates];
  let imported = 0;
  let replaced = 0;
  let skipped = 0;
  let renamed = 0;
  const importedIds = [];

  for (const candidate of preview.candidates) {
    const record = candidate.record;
    const duplicate = findExternalDuplicate(templates, record);
    const conflict = duplicate ? null : findTriggerConflict(templates, record);

    if ((duplicate || conflict) && mode === 'skip') {
      skipped += 1;
      continue;
    }

    if ((duplicate || conflict) && mode === 'replace') {
      const match = duplicate || conflict;
      const index = templates.indexOf(match);
      const replacement = binderCompatibleRecord({ ...record, id: match.id });
      templates[index] = replacement;
      importedIds.push(replacement.id);
      replaced += 1;
      continue;
    }

    let nextRecord = record;
    if ((duplicate || conflict) && mode === 'keep-both') {
      const nextTrigger = uniqueTrigger(record.trigger, templates);
      nextRecord = { ...record, id: makeId(), trigger: nextTrigger };
      if (nextTrigger !== record.trigger) renamed += 1;
    }

    const compatibleRecord = binderCompatibleRecord(nextRecord);
    templates.push(compatibleRecord);
    importedIds.push(compatibleRecord.id);
    imported += 1;
  }

  return {
    templates,
    importedIds,
    summary: {
      imported,
      replaced,
      skipped,
      renamed
    }
  };
}
