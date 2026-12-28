// Не дає опублікувати зайве: у програмі мають бути лише її власні папки.
// Викликається після кожної збірки, і для Windows, і для Mac.
import fs from 'node:fs';
import path from 'node:path';
import { listPackage } from '@electron/asar';

const ALLOWED = new Set(['dist', 'electron', 'shared', 'node_modules', 'package.json']);
const RESOURCES = new Set(['app.asar', 'app.asar.unpacked', 'app-update.yml', 'binder-bridge', 'elevate.exe', 'icon.icns']);

/** Зайві файли в готовій програмі. */
export function unexpectedFiles(resources) {
  const inside = listPackage(path.join(resources, 'app.asar')).map((file) => file.replaceAll('\\', '/').split('/')[1]).filter(Boolean);
  const beside = fs.readdirSync(resources).filter((name) => !name.endsWith('.lproj'));
  return [...new Set([...inside.filter((name) => !ALLOWED.has(name)), ...beside.filter((name) => !RESOURCES.has(name))])];
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const extra = unexpectedFiles(process.argv[2]);
  if (extra.length) {
    console.error(`The app contains files that must not be published: ${extra.join(', ')}`);
    process.exit(1);
  }
  console.log('The app contains only its own files.');
}
