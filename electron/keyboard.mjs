import { clipboard } from 'electron';
import uiohook from 'uiohook-napi';
import { hasFormatting } from '../shared/edges.mjs';
import { isMac } from '../shared/platform.mjs';
import { writeWindowsClipboard } from './richclipboard.mjs';

const { uIOhook, UiohookKey } = uiohook;
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const PLAIN = new Map();
const SHIFTED = new Map();
const add = (name, plain, shifted = plain) => {
  PLAIN.set(UiohookKey[name], plain);
  SHIFTED.set(UiohookKey[name], shifted);
};
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') add(letter, letter.toLowerCase());
[...'1234567890'].forEach((digit, index) => add(digit, digit, '!@#$%^&*()'[index]));
for (let digit = 0; digit <= 9; digit += 1) add(`Numpad${digit}`, String(digit));
add('Semicolon', ';', ':');
add('Equal', '=', '+');
add('Comma', ',', '<');
add('Minus', '-', '_');
add('Period', '.', '>');
add('Slash', '/', '?');
add('Backquote', '`', '~');
add('BracketLeft', '[', '{');
add('BracketRight', ']', '}');
add('Backslash', '\\', '|');
add('Quote', "'", '"');
add('Space', ' ');
add('NumpadAdd', '+');
add('NumpadSubtract', '-');
add('NumpadMultiply', '*');
add('NumpadDivide', '/');
add('NumpadDecimal', '.');

const MODIFIERS = new Set(['Shift', 'ShiftRight', 'Ctrl', 'CtrlRight', 'Alt', 'AltRight', 'Meta', 'MetaRight', 'CapsLock', 'NumLock', 'ScrollLock']
  .map((name) => UiohookKey[name]));

/** Слухає клавіатуру і повідомляє про кожен символ. */
export class KeyboardWatcher {
  constructor({ matcher, isPaused, onMatch }) {
    Object.assign(this, { matcher, isPaused, onMatch });
    this.running = false;
  }

  start() {
    if (this.running) return;
    // Спершу запуск: без дозволу системи він кидає помилку, і слухачі не мають подвоюватися.
    uIOhook.start();
    this.running = true;
    uIOhook.on('keydown', (event) => this.handleKey(event));
    // Клік переносить курсор, тому набраний раніше текст уже не рахується.
    uIOhook.on('mousedown', () => this.matcher.reset());
  }

  handleKey(event) {
    if (this.isPaused()) {
      this.matcher.reset();
      return;
    }
    if (MODIFIERS.has(event.keycode)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      this.matcher.reset();
      return;
    }
    if (event.keycode === UiohookKey.Backspace) {
      this.matcher.backspace();
      return;
    }
    const char = (event.shiftKey ? SHIFTED : PLAIN).get(event.keycode);
    if (!char) {
      this.matcher.reset();
      return;
    }
    const match = this.matcher.feed(char);
    if (match) this.onMatch(match);
  }

  stop() {
    if (this.running) uIOhook.stop();
    this.running = false;
  }
}

export function eraseCharacters(count) {
  for (let index = 0; index < count; index += 1) uIOhook.keyTap(UiohookKey.Backspace);
}

/** HTML потрібен лише там, де є справжнє форматування: простий текст вставляється точніше. */
export async function writeClipboard({ text = '', html = '' }) {
  if (!hasFormatting(html)) {
    clipboard.writeText(text);
    return;
  }
  if (process.platform === 'win32' && await writeWindowsClipboard({ text, html })) return;
  clipboard.write({ text, html });
}

function snapshotClipboard() {
  const formats = clipboard.availableFormats();
  const has = (type) => formats.some((format) => format.includes(type));
  const saved = {};
  if (has('text/plain')) saved.text = clipboard.readText();
  if (has('text/html')) saved.html = clipboard.readHTML();
  if (has('text/rtf')) saved.rtf = clipboard.readRTF();
  if (has('image/')) saved.image = clipboard.readImage();
  return saved;
}

function restoreClipboard(saved) {
  if (saved.image?.isEmpty?.()) delete saved.image;
  if (Object.keys(saved).length) clipboard.write(saved);
  else clipboard.clear();
}

let pasteQueue = Promise.resolve();

/** Вставляє вміст у активну програму через Ctrl+V (⌘V на Mac) і повертає людині її буфер обміну. */
export function pasteContent(content, { restore = true } = {}) {
  const task = async () => {
    const saved = restore ? snapshotClipboard() : null;
    await writeClipboard(content);
    await sleep(60);
    uIOhook.keyTap(UiohookKey.V, [isMac ? UiohookKey.Meta : UiohookKey.Ctrl]);
    // Програми читають буфер із затримкою; якщо повернути його зарано, вставиться старий текст.
    await sleep(700);
    // Якщо людина встигла скопіювати щось нове, її буфер не чіпаємо.
    const normalize = (text) => text.replace(/\r\n/g, '\n');
    if (saved && normalize(clipboard.readText()) === normalize(content.text)) restoreClipboard(saved);
  };
  pasteQueue = pasteQueue.then(task, task);
  return pasteQueue;
}
