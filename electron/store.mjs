import fs from 'node:fs/promises';
import path from 'node:path';

/** JSON-файл із безпечним записом: дані не губляться, навіть якщо комп’ютер вимкнеться посеред збереження. */
export class JsonFile {
  constructor(filePath, fallback) {
    this.filePath = filePath;
    this.fallback = fallback;
    this.queue = Promise.resolve();
    this.value = undefined;
    this.recovered = false;
  }

  async load() {
    for (const candidate of [this.filePath, `${this.filePath}.bak`]) {
      let text;
      try {
        text = await fs.readFile(candidate, 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      try {
        const value = JSON.parse(text);
        if (Array.isArray(value) !== Array.isArray(this.fallback)) throw new Error('unexpected shape');
        this.value = value;
        return value;
      } catch {
        // Пошкоджений файл відкладаємо вбік, а не затираємо.
        this.recovered = true;
        await fs.copyFile(candidate, `${candidate}.broken-${Date.now()}`);
      }
    }
    this.value = structuredClone(this.fallback);
    return this.value;
  }

  save(value) {
    this.value = value;
    const text = JSON.stringify(value, null, 2);
    const write = async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.tmp`;
      await fs.writeFile(temporary, text, 'utf8');
      await fs.copyFile(this.filePath, `${this.filePath}.bak`).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
      await fs.rename(temporary, this.filePath);
    };
    const result = this.queue.then(write);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

/** Раз на день копіює файли в папку backups і зберігає останні 14 копій. */
export async function dailyBackup(directory, files, { keep = 14, today = new Date().toISOString().slice(0, 10) } = {}) {
  const root = path.join(directory, 'backups');
  const target = path.join(root, today);
  try {
    await fs.access(target);
    return;
  } catch {
    await fs.mkdir(target, { recursive: true });
  }
  for (const file of files) {
    await fs.copyFile(file, path.join(target, path.basename(file))).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
  const days = (await fs.readdir(root)).filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort();
  for (const day of days.slice(0, -keep)) await fs.rm(path.join(root, day), { recursive: true, force: true });
}
