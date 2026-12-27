import React, { useEffect, useRef } from 'react';
import { api } from '../lib/api.js';

// Нічний краєвид із крапок: пагорби, зорі та двоє людей, що передають щось одне одному.
// Крапки збираються під час запуску, розступаються перед курсором і хвилюються, коли змінюється розділ.

const CALM = 1000 / 30;
const INTRO = 1.9;
const REACH = 95;

/** Однаковий «випадок» щоразу, щоб краєвид не змінювався під час перемальовування. */
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Гребінь — ламана з гладкими переходами: [x, y] у частках ширини й висоти. near — наскільки пагорб близько.
const HILLS = [
  { points: [[0, 0.5], [0.2, 0.7], [0.45, 0.82], [0.72, 0.62], [0.88, 0.5], [1, 0.58]], light: 0.55, body: 1.5, line: 0.7, near: 0.4 },
  { points: [[0, 0.78], [0.25, 0.86], [0.5, 0.78], [0.66, 0.735], [0.8, 0.8], [1, 0.68]], light: 0.9, body: 2.1, line: 1.3, near: 0.8 },
  { points: [[0, 1.02], [0.18, 0.93], [0.42, 1.03], [0.7, 0.98], [0.86, 0.86], [1, 0.95]], light: 0.75, body: 1.3, line: 0.9, near: 1.3 }
];

function ridge({ points }, x) {
  const index = Math.max(1, points.findIndex(([edge]) => edge >= x));
  const [[x0, y0], [x1, y1]] = [points[index - 1], points[index]];
  const part = (x - x0) / (x1 - x0);
  return y0 + (y1 - y0) * (1 - Math.cos(part * Math.PI)) / 2;
}

/** Силует людини висотою 1: рука тягнеться праворуч. */
function drawPerson(context) {
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const line = (width, ...points) => {
    context.lineWidth = width;
    context.beginPath();
    points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.stroke();
  };
  context.beginPath();
  context.ellipse(0.01, 0.075, 0.058, 0.075, 0, 0, Math.PI * 2);
  context.fill();
  line(0.05, [0, 0.12], [0, 0.2]);
  line(0.17, [0, 0.27], [0, 0.5]);
  line(0.095, [-0.04, 0.5], [-0.055, 0.95]);
  line(0.095, [0.04, 0.5], [0.06, 0.95]);
  line(0.065, [0.05, 0.23], [0.2, 0.27], [0.39, 0.23]);
  line(0.06, [-0.07, 0.24], [-0.13, 0.4], [-0.11, 0.55]);
}

function personDots(height, mirrored, next) {
  const size = Math.ceil(height * 1.2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.translate(size / 2, 0);
  context.scale(mirrored ? -height : height, height);
  drawPerson(context);
  const { data } = context.getImageData(0, 0, size, size);
  const dots = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (data[(y * size + x) * 4 + 3] > 128 && next() < 0.55) dots.push([x - size / 2, y]);
    }
  }
  return dots;
}

function createWorld(width, height) {
  const next = random(7);
  const dots = [];
  // near — зсув за курсором, soft — наскільки охоче крапка розступається, delay — коли з’являється під час запуску.
  const add = (x, y, light, { sway = 0, near = 0.2, soft = 1, delay = 0 } = {}) => dots.push({
    x, y, light, sway, near, soft, phase: next() * Math.PI * 2, delay: delay + next() * 0.25, fromX: (next() - 0.5) * 260, fromY: (next() - 0.75) * 150, dx: 0, dy: 0, vx: 0, vy: 0
  });

  for (let index = 0; index < width / 14; index += 1) add(next() * width, next() * height * 0.6, 0.25 + next() * 0.6);
  // Ліворуч лежить заголовок, тому там краєвид тьмяніший.
  const veil = (x) => 0.45 + 0.55 * Math.min(1, Math.max(0, (x - 0.3) / 0.2));
  for (const hill of HILLS) {
    const look = (x) => ({ sway: 1.2, near: hill.near, delay: 0.1 + x * 0.45 });
    for (let index = 0; index < width * hill.body; index += 1) {
      const x = next();
      // Біля гребеня крапок найбільше, нижче вони рідшають.
      const depth = next() ** 2.4 * 0.34;
      add(x * width, (ridge(hill, x) + depth) * height, veil(x) * hill.light * (1 - depth * 2.4) * (0.3 + next() * 0.6), look(x));
    }
    for (let index = 0; index < width * hill.line; index += 1) {
      const x = next();
      add(x * width, (ridge(hill, x) + next() * next() * 0.03) * height, veil(x) * hill.light * (0.5 + next() * 0.5), look(x));
    }
  }

  const tall = height * 0.56;
  const center = Math.max(0.6, 1 - 420 / width);
  const reach = tall * 0.41;
  const ground = ridge(HILLS[1], center) * height + 4;
  for (const [mirrored, light] of [[false, 0.5], [true, 1]]) {
    const x = center * width + (mirrored ? reach : -reach);
    for (const [dx, dy] of personDots(tall, mirrored, next)) add(x + dx, ground - tall + dy, light * (0.6 + next() * 0.4), { near: 0.8, soft: 0.6, delay: 0.55 });
  }
  // Шлях іскор: від плеча однієї людини до плеча іншої, просто над руками.
  const path = { from: center * width - reach * 0.8, to: center * width + reach * 0.8, y: ground - tall * 0.79 };
  return { dots, path };
}

const easeOut = (part) => 1 - (1 - part) ** 4;

export function Scene({ section }) {
  const ref = useRef(null);
  const wave = useRef(null);

  // Новий розділ — хвиля по краєвиду зліва направо.
  useEffect(() => wave.current?.(), [section]);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas.getContext('2d');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const root = document.documentElement;
    let world = { dots: [], path: null };
    let size = { width: 0, height: 0 };
    let image = null;
    let request = 0;
    let last = 0;
    let introAt = null;
    let introDone = false;
    let waveAt = -10;
    let busyUntil = 0;
    let running = false;
    let nextStar = 6;
    let star = null;
    let flow = 0;
    const pointer = { x: 0, y: 0, vx: 0, vy: 0, inside: false, seen: 0 };
    const lean = { x: 0, y: 0 };

    /** Додає білу крапку з м’якими краями: рух на частку пікселя лишається плавним. */
    const plot = (x, y, side, light) => {
      const { width, height, data } = image;
      const right = x + side;
      const bottom = y + side;
      if (light <= 0 || x < 0 || y < 0 || right >= width || bottom >= height) return;
      for (let row = Math.floor(y); row < bottom; row += 1) {
        const tall = Math.min(row + 1, bottom) - Math.max(row, y);
        for (let column = Math.floor(x); column < right; column += 1) {
          const cover = tall * (Math.min(column + 1, right) - Math.max(column, x));
          const at = (row * width + column) * 4 + 3;
          data[at] += (255 - data[at]) * Math.min(1, cover * light);
        }
      }
    };

    const draw = (seconds, delta) => {
      if (!image) return;
      const ratio = canvas.width / size.width;
      const side = 1.1 * ratio;
      new Uint32Array(image.data.buffer).fill(0x00ffffff);

      const intro = introDone ? null : introAt === null ? -1 : seconds - introAt;
      if (intro !== null && intro > INTRO) {
        introDone = true;
        root.dataset.intro = 'done';
      }
      const front = (seconds - waveAt) * 1500;
      const waving = front < size.width + 300;
      const touched = seconds - pointer.seen < 2.5;
      const ease = Math.min(1, delta * 4);
      lean.x += ((pointer.inside ? pointer.x / size.width - 0.5 : 0) - lean.x) * ease;
      lean.y += ((pointer.inside ? pointer.y / size.height - 0.5 : 0) - lean.y) * ease;

      for (const dot of world.dots) {
        let { x, y } = dot;
        let light = dot.light * (0.82 + 0.18 * Math.sin(seconds * 1.3 + dot.phase));
        y += dot.sway * Math.sin(seconds * 0.6 + x / 70);
        x -= lean.x * dot.near * 12;
        y -= lean.y * dot.near * 5;

        if (waving) {
          const away = (x - front) / 60;
          const lift = Math.exp(-away * away);
          y -= lift * 7;
          light += lift * 0.35 * dot.light;
        }
        if (touched) {
          let pushX = -dot.dx * 62 - dot.vx * 9;
          let pushY = -dot.dy * 62 - dot.vy * 9;
          if (pointer.inside) {
            const fromX = x + dot.dx - pointer.x;
            const fromY = y + dot.dy - pointer.y;
            const distance = Math.hypot(fromX, fromY);
            if (distance < REACH) {
              const force = (1 - distance / REACH) ** 2 * dot.soft;
              pushX += (fromX / (distance || 1)) * force * 850 + pointer.vx * force * 1.6;
              pushY += (fromY / (distance || 1)) * force * 850 + pointer.vy * force * 1.6;
              light += force * 0.55;
            }
          }
          dot.vx += pushX * delta;
          dot.vy += pushY * delta;
          dot.dx += dot.vx * delta;
          dot.dy += dot.vy * delta;
          x += dot.dx;
          y += dot.dy;
        }
        if (!introDone) {
          const part = easeOut(Math.max(0, Math.min(1, (intro - dot.delay) / 1.1)));
          x += dot.fromX * (1 - part);
          y += dot.fromY * (1 - part);
          light *= part;
        }
        plot(x * ratio, y * ratio, side, Math.min(1, light));
      }

      if (introDone && world.path) {
        // Іскри від однієї людини до іншої. Коли працює автоматизація, вони летять швидше.
        const { from, to, y } = world.path;
        flow += delta * (running ? 0.9 : 0.22);
        const count = running ? 9 : 4;
        for (let index = 0; index < count; index += 1) {
          const part = (flow + index / count) % 1;
          const x = from + (to - from) * part - lean.x * 9.6;
          const arc = y - Math.sin(part * Math.PI) * size.height * 0.05 - lean.y * 4;
          for (let tail = 0; tail < 5; tail += 1) {
            plot((x - tail * 1.8) * ratio, arc * ratio, (tail ? 1.3 : 2) * ratio, Math.sin(part * Math.PI) * (1 - tail / 5));
          }
        }
        // Час від часу падає зоря.
        if (seconds > nextStar) {
          star = { at: seconds, x: size.width * (0.45 + Math.random() * 0.4), y: size.height * (0.04 + Math.random() * 0.14) };
          nextStar = seconds + 9 + Math.random() * 9;
        }
        const age = star ? seconds - star.at : 1;
        if (age < 0.9) {
          for (let tail = 0; tail < 34; tail += 1) {
            const way = age * 260 - tail * 1.6;
            if (way > 0) plot((star.x + way) * ratio, (star.y + way * 0.3) * ratio, 1.4 * ratio, (1 - tail / 34) * Math.sin((age / 0.9) * Math.PI));
          }
        }
      }
      context.putImageData(image, 0, 0);
    };

    const tick = (time) => {
      request = requestAnimationFrame(tick);
      const seconds = time / 1000;
      const lively = !introDone || seconds - pointer.seen < 2.5 || seconds < busyUntil || (star && seconds - star.at < 0.9);
      if (time - last < (lively ? 14 : CALM - 2)) return;
      const delta = Math.min(0.034, (time - last) / 1000);
      last = time;
      draw(seconds, delta);
      pointer.vx *= 0.8;
      pointer.vy *= 0.8;
    };

    const finishIntro = () => {
      introDone = true;
      root.dataset.intro = 'done';
      draw(last / 1000, 0);
    };
    // Рух лише в активному вікні: у фоні Binder не має витрачати процесор.
    const update = () => {
      cancelAnimationFrame(request);
      if (still.matches) {
        finishIntro();
        return;
      }
      if (!document.hasFocus()) return;
      if (introAt === null) {
        introAt = performance.now() / 1000;
        introDone = false;
        nextStar = introAt + 5;
        root.dataset.intro = 'play';
      }
      last = performance.now();
      request = requestAnimationFrame(tick);
    };
    // Вікно могло відкритися неактивним: тоді показуємо все одразу.
    const fallback = setTimeout(() => {
      if (introAt === null) finishIntro();
    }, 1500);

    wave.current = () => {
      if (introAt === null || !introDone) return;
      waveAt = performance.now() / 1000 - 0.05;
      busyUntil = waveAt + 1.5;
    };
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      size = { width, height };
      image = context.createImageData(canvas.width, canvas.height);
      world = createWorld(width, height);
      draw(last / 1000, 0);
    });
    // Шапка — ручка вікна, тому рухи мишки над нею бачить лише головний процес.
    const stopPointer = api.onPointer((point) => {
      const now = performance.now() / 1000;
      const inside = Boolean(point) && point.y >= 0 && point.y < size.height + REACH;
      if (inside) {
        const passed = Math.max(0.008, now - pointer.seen);
        const steady = pointer.inside && passed < 0.2;
        const limit = (value) => Math.max(-900, Math.min(900, value));
        pointer.vx = steady ? limit((point.x - pointer.x) / passed) : 0;
        pointer.vy = steady ? limit((point.y - pointer.y) / passed) : 0;
        Object.assign(pointer, point);
        pointer.seen = now;
      }
      pointer.inside = inside;
    });
    const stopRun = api.onRun((run) => {
      running = run?.phase === 'running';
    });

    resize.observe(canvas);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    still.addEventListener('change', update);
    update();
    return () => {
      cancelAnimationFrame(request);
      clearTimeout(fallback);
      resize.disconnect();
      stopPointer();
      stopRun();
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      still.removeEventListener('change', update);
    };
  }, []);

  return <canvas className="scene" ref={ref} aria-hidden="true" />;
}
