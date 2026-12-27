import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LOCATIONS = {
  chrome: ['Google/Chrome/Application/chrome.exe'],
  edge: ['Microsoft/Edge/Application/msedge.exe'],
  opera: ['Programs/Opera/opera.exe', 'Programs/Opera/launcher.exe', 'Opera/opera.exe', 'Opera/launcher.exe']
};
// Порядок важливий: якщо відкрито кілька браузерів, першим беремо Chrome.
const PROCESSES = { chrome: 'chrome', edge: 'msedge', opera: 'opera' };

/** Шлях до встановленого браузера або null. */
export function findBrowser(id, { env = process.env, exists = fs.existsSync } = {}) {
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  return roots.flatMap((root) => (LOCATIONS[id] || []).map((file) => path.join(root, file))).find((file) => exists(file)) || null;
}

/** Розбирає рядки «chrome|C:\…\chrome.exe» у [{ id, file }] без повторів. */
export function parseOpenBrowsers(output) {
  const lines = String(output || '').split(/\r?\n/).map((line) => line.trim().split('|'));
  return Object.entries(PROCESSES).flatMap(([id, name]) => {
    const line = lines.find(([process, file]) => process.toLowerCase() === name && file);
    return line ? [{ id, file: line[1] }] : [];
  });
}

/** Браузери, вікна яких зараз відкриті. Фонові процеси без вікна не рахуються. */
export function openBrowsers() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const script = `Get-Process ${Object.values(PROCESSES).join(',')} -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.Name + '|' + $_.Path }`;
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 8000 }, (_error, stdout) => resolve(parseOpenBrowsers(stdout)));
  });
}

/** Який браузер під’єднувати: названий людиною, вже відкритий або перший установлений. */
export function chooseBrowser(id, open, installed) {
  const running = id ? open.find((browser) => browser.id === id) : open[0];
  if (running) return { ...running, running: true };
  const other = installed.find((browser) => !id || browser.id === id);
  return other ? { ...other, running: false } : null;
}

/** Відкриває вкладку у вікні, яке вже є. Якщо браузер закритий, він запуститься. */
export function openTab(file) {
  const child = spawn(file, ['about:blank'], { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
}
