import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config';
import { createInitialState } from './tracker';
import type { CacheEntry, MonitorState } from './types';
import type { Logger } from './utils/logger';

function isValidState(value: unknown): value is MonitorState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<MonitorState>;
  return (
    state.version === 1 &&
    typeof state.initialized === 'boolean' &&
    !!state.games &&
    typeof state.games === 'object' &&
    !!state.notifications &&
    typeof state.notifications === 'object' &&
    Array.isArray(state.notifications.history) &&
    !!state.notifications.lastNotified &&
    typeof state.notifications.lastNotified === 'object'
  );
}

export class Storage {
  constructor(
    private readonly config: AppConfig,
    private readonly logger: Logger,
  ) {}

  async read(): Promise<MonitorState> {
    let text: string;
    try {
      text = await fs.readFile(this.config.stateFilePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return createInitialState();
      throw error;
    }

    try {
      const parsed: unknown = JSON.parse(text);
      if (!isValidState(parsed)) throw new Error('Struktur state.json tidak dikenali.');

      // Bersihkan entri cache yang sudah kedaluwarsa.
      const cache: Record<string, CacheEntry> = {};
      for (const [key, entry] of Object.entries(parsed.cache ?? {})) {
        if (entry && typeof entry.expiresAt === 'string' && Date.parse(entry.expiresAt) > Date.now()) {
          cache[key] = entry;
        }
      }
      return {
        ...createInitialState(),
        ...parsed,
        cache,
        dailySummary: parsed.dailySummary ?? {},
      };
    } catch (error) {
      const backup = `${this.config.stateFilePath}.corrupt-${Date.now()}`;
      await fs.writeFile(backup, text, 'utf8');
      this.logger.error(`state.json rusak, cadangan dibuat di ${path.basename(backup)}. Mulai state kosong.`);
      return createInitialState();
    }
  }

  async write(state: MonitorState): Promise<void> {
    const target = this.config.stateFilePath;
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temp = `${target}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    try {
      await fs.rename(temp, target);
    } catch {
      // Beberapa sistem file menolak rename menimpa file yang sudah ada.
      await fs.copyFile(temp, target);
      await fs.rm(temp, { force: true });
    }
  }
}
