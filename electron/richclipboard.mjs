import { spawn } from 'node:child_process';
import path from 'node:path';

const START = '<html><body><!--StartFragment-->';
const END = '<!--EndFragment--></body></html>';

/**
 * Формат «HTML Format» для Windows без переносів рядка.
 * Electron сам додає перенос перед текстом і два після, і частина сайтів показує їх порожніми рядками.
 */
export function windowsHtml(html) {
  const pad = (number) => String(number).padStart(10, '0');
  const header = (...offsets) => ['StartHTML', 'EndHTML', 'StartFragment', 'EndFragment']
    .reduce((text, name, index) => `${text}${name}:${pad(offsets[index])}\r\n`, 'Version:0.9\r\n');
  const start = header(0, 0, 0, 0).length;
  const from = start + START.length;
  const to = from + Buffer.byteLength(html);
  return `${header(start, to + END.length, from, to)}${START}${html}${END}`;
}

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$parts = [Console]::In.ReadToEnd().Trim().Split(' ')
$data = New-Object System.Windows.Forms.DataObject
$data.SetData('UnicodeText', $false, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[0])))
$stream = New-Object IO.MemoryStream (,[Convert]::FromBase64String($parts[1]))
$data.SetData('HTML Format', $false, $stream)
[System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 10, 30)
`;

/** Кладе в буфер Windows текст і форматування без зайвих рядків. Повертає false, якщо не вдалося. */
export function writeWindowsClipboard({ text, html }) {
  return new Promise((resolve) => {
    const program = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
    const child = spawn(program, ['-NoProfile', '-NonInteractive', '-Sta', '-EncodedCommand', encoded], {
      windowsHide: true,
      timeout: 5000,
      stdio: ['pipe', 'ignore', 'ignore']
    });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
    child.stdin.on('error', () => resolve(false));
    const base64 = (value) => Buffer.from(value, 'utf8').toString('base64');
    child.stdin.end(`${base64(text.replace(/\r?\n/g, '\r\n'))} ${base64(`${windowsHtml(html)}\0`)}`);
  });
}
