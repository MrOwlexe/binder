import { t } from '../../shared/i18n.mjs';
import { extractVariables, snippetText } from '../../shared/templates.mjs';
import { triggerKeys } from '../../shared/triggers.mjs';
import { plainTextFromHtml, sanitizeMagicalHtml } from './importers/magical.mjs';

export const TEMPLATES_FORMAT = 'binder-templates';

export function serializeTemplates(snippets) {
  return JSON.stringify({ format: TEMPLATES_FORMAT, version: 1, exportedAt: new Date().toISOString(), snippets }, null, 2);
}

/** Повертає шаблони з файлу Binder або null, якщо це файл іншої програми. */
export function parseTemplatesFile(data) {
  const list = Array.isArray(data) ? data : data?.format === TEMPLATES_FORMAT ? data.snippets : null;
  if (!Array.isArray(list)) return null;
  return list.filter((item) => item && typeof item === 'object' && snippetText(item)).map((item) => {
    const html = item.content?.html ? sanitizeMagicalHtml(item.content.html) : null;
    const text = html ? plainTextFromHtml(html) : snippetText(item);
    return {
      ...item,
      id: String(item.id || `snippet-${crypto.randomUUID()}`),
      trigger: String(item.trigger || '').trim(),
      title: item.title ? String(item.title) : null,
      category: String(item.category || t('Imported')),
      tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
      defaults: item.defaults && typeof item.defaults === 'object' ? item.defaults : {},
      body: text,
      content: { ...item.content, html, plainText: text },
      variables: extractVariables(text)
    };
  });
}

export function mergeTemplates(existing, incoming, mode) {
  const templates = [...existing];
  const summary = { imported: 0, replaced: 0, skipped: 0 };
  const sameTrigger = (left, right) => Boolean(triggerKeys(left)) && triggerKeys(left) === triggerKeys(right);
  for (const snippet of incoming) {
    const index = templates.findIndex((item) => item.id === snippet.id || sameTrigger(item.trigger, snippet.trigger));
    if (index < 0) {
      templates.push(snippet);
      summary.imported += 1;
    } else if (mode === 'replace') {
      templates[index] = { ...snippet, id: templates[index].id };
      summary.replaced += 1;
    } else if (mode === 'keep-both') {
      let suffix = 2;
      while (templates.some((item) => sameTrigger(item.trigger, `${snippet.trigger}-${suffix}`))) suffix += 1;
      templates.push({ ...snippet, id: `snippet-${crypto.randomUUID()}`, trigger: snippet.trigger && `${snippet.trigger}-${suffix}` });
      summary.imported += 1;
    } else {
      summary.skipped += 1;
    }
  }
  return { templates, summary };
}
