// Публікує нову версію: npm run release -- patch "What changed"
// Інсталятор для Windows збирається тут, для Mac — на GitHub. Реліз відкривається, коли готові обидва.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const [level = 'patch', ...words] = process.argv.slice(2);
const notes = words.join(' ').trim();

function run(command, args, { quiet = false } = {}) {
  // npm і npx у Windows — це .cmd: їх запускає сам Node, без командного рядка.
  return execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' })?.trim();
}
const node = (script, ...args) => run(process.execPath, [path.join(root, 'node_modules', script), ...args]);
const fail = (text) => {
  console.error(text);
  process.exit(1);
};

if (!['patch', 'minor', 'major', 'current'].includes(level)) fail('Use patch, minor, major or current.');
if (!notes) fail('Say what changed: npm run release -- patch "What changed"');
try {
  run('gh', ['auth', 'status'], { quiet: true });
} catch {
  fail('Sign in to GitHub first: gh auth login');
}
if (run('git', ['branch', '--show-current'], { quiet: true }) !== 'main') fail('Switch to the main branch first.');

const tests = fs.readdirSync(path.join(root, 'tests')).filter((name) => name.endsWith('.test.mjs')).map((name) => path.join('tests', name));
run(process.execPath, ['--test', '--test-reporter=dot', ...tests]);

// Нова версія записується в обидва файли ще до збірки: інсталятор бере її звідти.
const files = ['package.json', 'package-lock.json'].map((name) => path.join(root, name));
const before = files.map((file) => fs.readFileSync(file, 'utf8'));
const old = JSON.parse(before[0]).version.split('.').map(Number);
const next = { major: [old[0] + 1, 0, 0], minor: [old[0], old[1] + 1, 0], patch: [old[0], old[1], old[2] + 1], current: old }[level].join('.');
const [manifest, lock] = before.map((text) => JSON.parse(text));
manifest.version = next;
lock.version = next;
lock.packages[''].version = next;
[manifest, lock].forEach((value, index) => fs.writeFileSync(files[index], `${JSON.stringify(value, null, 2)}\n`));

try {
  node('vite/bin/vite.js', 'build');
  fs.rmSync(path.join(root, 'release'), { recursive: true, force: true });
  node('electron-builder/cli.js', '--win', '--publish', 'never');
} catch (error) {
  files.forEach((file, index) => fs.writeFileSync(file, before[index]));
  fail(`The build failed, nothing was published. ${error.message}`);
}

const setup = `Binder-Setup-${next}.exe`;
const assets = [setup, `${setup}.blockmap`, 'latest.yml'].map((name) => path.join(root, 'release', name));
for (const file of assets) if (!fs.existsSync(file)) fail(`Missing ${file}`);

run('git', ['add', '--all']);
if (run('git', ['diff', '--cached', '--name-only'], { quiet: true })) run('git', ['commit', '--quiet', '-m', `Binder ${next}: ${notes}`]);
run('git', ['push', '--quiet', '--set-upstream', 'origin', 'main']);
const commit = run('git', ['rev-parse', 'HEAD'], { quiet: true });
const tag = `v${next}`;
// Чернетку бачить лише власник: програми не дізнаються про версію, доки немає всіх файлів.
run('gh', ['release', 'create', tag, ...assets, '--draft', '--target', commit, '--title', `Binder ${next}`, '--notes', notes]);

console.log('Building for Mac on GitHub, this takes about ten minutes…');
const runs = () => JSON.parse(run('gh', ['run', 'list', '--workflow', 'mac.yml', '--commit', commit, '--json', 'databaseId,displayTitle'], { quiet: true }));
const known = new Set(runs().map((item) => item.databaseId));
run('gh', ['workflow', 'run', 'mac.yml', '--ref', 'main', '-f', `release=${tag}`]);
let build = null;
for (let attempt = 0; !build && attempt < 30; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  build = runs().find((item) => !known.has(item.databaseId) && item.displayTitle.endsWith(tag));
}
if (!build) fail(`The Mac build did not start. The draft ${tag} is waiting on GitHub.`);
try {
  run('gh', ['run', 'watch', String(build.databaseId), '--exit-status', '--interval', '15'], { quiet: true });
} catch {
  fail(`The Mac build failed, so ${tag} stays a hidden draft. See: gh run view ${build.databaseId} --log-failed`);
}
const names = JSON.parse(run('gh', ['release', 'view', tag, '--json', 'assets'], { quiet: true })).assets.map((asset) => asset.name);
const missing = [setup, 'latest.yml', `Binder-Mac-${next}.dmg`, `Binder-Mac-${next}.zip`, 'latest-mac.yml'].filter((name) => !names.includes(name));
if (missing.length) fail(`The draft ${tag} has no ${missing.join(', ')}.`);
run('gh', ['release', 'edit', tag, '--draft=false', '--latest']);
console.log(`Binder ${next} is published for Windows and Mac.`);
