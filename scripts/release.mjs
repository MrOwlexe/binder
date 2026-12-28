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
  run(process.execPath, ['scripts/check-contents.mjs', 'release/win-unpacked/resources']);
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

// Вільного Mac у GitHub інколи доводиться чекати, тому просимо кілька видів одразу й лишаємо той, що почав першим.
const RUNNERS = ['macos-15', 'macos-15-intel', 'macos-26'];
const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const runs = () => JSON.parse(run('gh', ['run', 'list', '--workflow', 'mac.yml', '--limit', '30', '--json', 'databaseId,displayTitle,status,conclusion'], { quiet: true }))
  .filter((item) => item.displayTitle.endsWith(` ${tag}`));
const quietly = (args) => {
  try {
    return run('gh', args, { quiet: true });
  } catch {
    return '';
  }
};

async function buildForMac() {
  for (let round = 1; round <= 4; round += 1) {
    const known = new Set(runs().map((item) => item.databaseId));
    for (const runner of RUNNERS) run('gh', ['workflow', 'run', 'mac.yml', '--ref', 'main', '-f', `release=${tag}`, '-f', `runner=${runner}`], { quiet: true });
    let winner = null;
    // GitHub сам скасовує запит, якщо за 15 хвилин не знайшов Mac.
    for (let attempt = 0; !winner && attempt < 70; attempt += 1) {
      await pause(15);
      const own = runs().filter((item) => !known.has(item.databaseId));
      winner = own.find((item) => item.status === 'in_progress' || (item.status === 'completed' && item.conclusion !== 'cancelled'));
      if (own.length === RUNNERS.length && own.every((item) => item.conclusion === 'cancelled')) break;
    }
    for (const item of runs()) if (!known.has(item.databaseId) && item.databaseId !== winner?.databaseId && item.status !== 'completed') quietly(['run', 'cancel', String(item.databaseId)]);
    if (winner) {
      console.log(`Building: ${winner.displayTitle}`);
      quietly(['run', 'watch', String(winner.databaseId), '--interval', '15']);
      return JSON.parse(run('gh', ['run', 'view', String(winner.databaseId), '--json', 'databaseId,conclusion'], { quiet: true }));
    }
    console.log(`No free Mac on GitHub, trying again (${round})…`);
  }
  return null;
}

console.log('Building for Mac on GitHub, this takes ten minutes or longer…');
const build = await buildForMac();
if (build?.conclusion !== 'success') {
  fail(`The Mac version is not ready, so ${tag} stays a hidden draft. ${build ? `See: gh run view ${build.databaseId} --log-failed` : 'GitHub had no free Mac.'}`);
}
const names = JSON.parse(run('gh', ['release', 'view', tag, '--json', 'assets'], { quiet: true })).assets.map((asset) => asset.name);
const missing = [setup, 'latest.yml', `Binder-Mac-${next}.dmg`, `Binder-Mac-${next}.zip`, 'latest-mac.yml'].filter((name) => !names.includes(name));
if (missing.length) fail(`The draft ${tag} has no ${missing.join(', ')}.`);
run('gh', ['release', 'edit', tag, '--draft=false', '--latest']);
console.log(`Binder ${next} is published for Windows and Mac.`);
