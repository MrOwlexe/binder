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
  // Слів за хвилину: з такою швидкістю порівнюємо в статистиці.
  typingSpeed: 40,
  trayHintShown: false
};
