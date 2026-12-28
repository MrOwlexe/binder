// Спільне для головного процесу й вікон: у вікнах немає process, там систему називає браузер.
export const isMac = globalThis.process?.platform === 'darwin' || /^Mac/.test(globalThis.navigator?.platform || '');

/** «Ctrl+V» на Mac — це «⌘V». Стосується звичних команд, а не комбінацій, які вибирає людина. */
export const keys = (text) => (isMac ? text.replaceAll('Ctrl+', '⌘') : text);

/** Назва комбінації так, як вона підписана на клавіатурі. */
export function hotkeyLabel(accelerator, separator = ' + ') {
  const names = isMac ? { Control: 'Ctrl', Super: 'Cmd', Alt: 'Option' } : { Control: 'Ctrl', Super: 'Win' };
  return String(accelerator || '').split('+').map((key) => names[key] || key).join(separator);
}
