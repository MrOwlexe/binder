// Підписує готову програму для Mac власним ключем. Підпис завжди той самий,
// тому Mac пам’ятає дозвіл на друк після оновлень, а оновлення приймає лише від Binder.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const UNIVERSAL = 4;

module.exports = async ({ electronPlatformName, arch, appOutDir, packager }) => {
  // Окремі половини для Intel та Apple Silicon ще склеюються: підписуємо лише результат.
  if (electronPlatformName !== 'darwin' || arch !== UNIVERSAL) return;
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  const identity = process.env.MAC_SIGN_IDENTITY;
  if (!identity) throw new Error('MAC_SIGN_IDENTITY is not set, the app would stay unsigned.');
  execFileSync('codesign', ['--force', '--deep', '--timestamp=none', '--sign', identity, app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' });
};
