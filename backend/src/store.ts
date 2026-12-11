/** Tiny persistent JSON store (one file per collection) — zero-config, fully offline. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class JsonStore {
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  read<T>(name: string, fallback: T): T {
    const file = join(this.dir, `${name}.json`);
    if (!existsSync(file)) return fallback;
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as T;
    } catch {
      return fallback; // corrupt file → start fresh rather than crash
    }
  }
  /** Atomic write: temp file + rename, so a crash never leaves half a JSON file. */
  write<T>(name: string, value: T) {
    const file = join(this.dir, `${name}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify(value));
    renameSync(`${file}.tmp`, file);
  }
}
