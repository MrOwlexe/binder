/**
 * Маленькі вікна не беруть фокус, і в них система не завжди перетворює натискання мишки на «click».
 * Якщо кнопку натиснули й відпустили, а «click» не прийшов, створюємо його самі.
 */
export function ensureClicks(target = window) {
  let pressed = null;
  let timer = null;
  const buttonOf = (event) => (event.button === 0 ? event.target.closest?.('button') : null);
  target.addEventListener('pointerdown', (event) => {
    pressed = buttonOf(event);
  }, true);
  target.addEventListener('pointerup', (event) => {
    const button = buttonOf(event);
    if (button && button === pressed) timer = setTimeout(() => button.click(), 60);
    pressed = null;
  }, true);
  target.addEventListener('click', () => clearTimeout(timer), true);
}
