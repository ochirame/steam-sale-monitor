import type { AppConfig } from '../config';
import { redactSecrets } from './redact';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;

export class Logger {
  private readonly threshold: number;

  constructor(
    private readonly config: Pick<AppConfig, 'logLevel' | 'webhookUrl'>,
  ) {
    this.threshold = LEVELS[config.logLevel];
  }

  private log(level: keyof typeof LEVELS, message: unknown): void {
    if (LEVELS[level] < this.threshold) return;
    const safe = redactSecrets(message, this.config.webhookUrl);
    const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${safe}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  debug(message: unknown): void {
    this.log('debug', message);
  }

  info(message: unknown): void {
    this.log('info', message);
  }

  warn(message: unknown): void {
    this.log('warn', message);
  }

  error(message: unknown): void {
    this.log('error', message);
  }
}
