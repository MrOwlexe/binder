import { DEFAULT_LANGUAGE } from '../shared/i18n.mjs';

export const DEFAULT_SETTINGS = {
  language: DEFAULT_LANGUAGE,
  expanderEnabled: true,
  // "instant" — одразу після останнього символу коду, "space" — після пробілу.
  expandMode: 'instant',
  paletteHotkey: 'Control+Shift+Space',
  menuHotkey: 'Control+Shift+Q',
  // Куди людина перетягнула меню автоматизацій; null — біля курсора.
  menuPosition: null,
  restoreClipboard: true,
  launchAtLogin: false,
  closeToTray: true,
  openWorkTabs: false,
  trayHintShown: false
};

const example = (id, trigger, title, body) => ({ id, trigger, title, category: 'Examples', tags: [], defaults: {}, body, variables: [] });

export const DEFAULT_SNIPPETS = [
  example('example-hello', ';hello', 'Greeting', 'Hello {{name}},\n\nThank you for getting in touch. I will check everything and get back to you.'),
  example('example-thanks', ';thanks', 'Thank you', 'Thank you for your patience! If you have any questions, just reply to this message.'),
  example('example-date', ';date', 'Today’s date', '{{date}}')
];
