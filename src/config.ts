import path from 'node:path';

export interface AppConfig {
  webhookUrl: string;
  minDiscountPercent: number;
  maxPriceIdr: number;
  countryCode: string;
  language: string;
  currency: string;
  intervalMinutes: number;
  missedRunsBeforeEnded: number;
  validateWithAppDetails: boolean;
  appDetailsValidationLimit: number;
  enableDailySummary: boolean;
  dailySummaryHourWib: number;
  requestTimeoutMs: number;
  maxRetries: number;
  retryBaseMs: number;
  minRequestIntervalMs: number;
  maxRequestsPerMinute: number;
  cacheTtlMinutes: number;
  appDetailsCacheTtlMinutes: number;
  stateFilePath: string;
  maxHistoryEntries: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

function readInt(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Konfigurasi ${key} harus berupa angka.`);
  }
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) {
    throw new Error(`Konfigurasi ${key} harus antara ${min} dan ${max}.`);
  }
  return rounded;
}

function readBool(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) return false;
  throw new Error(`Konfigurasi ${key} harus true atau false.`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const minInterval = readInt(env, 'MONITOR_INTERVAL_MINUTES', 30, 1, 1440);
  const maxPerMinute = readInt(env, 'STEAM_MAX_REQUESTS_PER_MINUTE', 80, 1, 600);
  const minIntervalMs = readInt(env, 'STEAM_MIN_REQUEST_INTERVAL_MS', 700, 0, 60_000);

  return {
    webhookUrl: (env.DISCORD_WEBHOOK_URL ?? '').trim(),
    minDiscountPercent: readInt(env, 'MIN_DISCOUNT_PERCENT', 1, 0, 100),
    maxPriceIdr: readInt(env, 'MAX_PRICE_IDR', 0, 0, 1_000_000_000),
    countryCode: (env.STEAM_COUNTRY_CODE ?? 'id').trim().toLowerCase(),
    language: (env.STEAM_LANGUAGE ?? 'indonesian').trim().toLowerCase(),
    currency: (env.STEAM_CURRENCY ?? 'IDR').trim().toUpperCase(),
    intervalMinutes: minInterval,
    missedRunsBeforeEnded: readInt(env, 'MISSED_RUNS_BEFORE_ENDED', 2, 1, 24),
    validateWithAppDetails: readBool(env, 'VALIDATE_WITH_APPDETAILS', true),
    appDetailsValidationLimit: readInt(env, 'APPDETAILS_VALIDATION_LIMIT', 25, 0, 500),
    enableDailySummary: readBool(env, 'ENABLE_DAILY_SUMMARY', true),
    dailySummaryHourWib: readInt(env, 'DAILY_SUMMARY_HOUR_WIB', 9, 0, 23),
    requestTimeoutMs: readInt(env, 'STEAM_REQUEST_TIMEOUT_MS', 15_000, 1_000, 120_000),
    maxRetries: readInt(env, 'STEAM_MAX_RETRIES', 3, 1, 8),
    retryBaseMs: readInt(env, 'STEAM_RETRY_BASE_MS', 500, 50, 30_000),
    minRequestIntervalMs: Math.min(minIntervalMs, Math.floor(60_000 / maxPerMinute)),
    maxRequestsPerMinute: maxPerMinute,
    cacheTtlMinutes: readInt(env, 'STEAM_CACHE_TTL_MINUTES', 10, 0, 1440),
    appDetailsCacheTtlMinutes: readInt(env, 'APPDETAILS_CACHE_TTL_MINUTES', 720, 0, 10080),
    stateFilePath: path.resolve(process.cwd(), (env.STATE_FILE ?? 'state.json').trim()),
    maxHistoryEntries: readInt(env, 'MAX_HISTORY_ENTRIES', 500, 1, 10_000),
    logLevel: (['debug', 'info', 'warn', 'error'].includes((env.LOG_LEVEL ?? 'info').toLowerCase())
      ? (env.LOG_LEVEL ?? 'info').toLowerCase()
      : 'info') as AppConfig['logLevel'],
  };
}
