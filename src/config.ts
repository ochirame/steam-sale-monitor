import path from 'node:path';

export interface AppConfig {
  webhookUrl: string;
  minDiscountPercent: number;
  minPriceIdr: number;
  maxPriceIdr: number;
  whitelistKeywords: string[];
  pingDiscountPercent: number;
  discordRoleId: string;
  minReviewPercent: number;
  minReviewCount: number;
  minMetacritic: number;
  allowUnrated: boolean;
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
    throw new Error(`Configuration ${key} must be a number.`);
  }
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) {
    throw new Error(`Configuration ${key} must be between ${min} and ${max}.`);
  }
  return rounded;
}

function readList(env: NodeJS.ProcessEnv, key: string): string[] {
  const raw = env[key] ?? '';
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function readBool(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(normalized)) return false;
  throw new Error(`Configuration ${key} must be true or false.`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const minInterval = readInt(env, 'MONITOR_INTERVAL_MINUTES', 30, 1, 1440);
  const maxPerMinute = readInt(env, 'STEAM_MAX_REQUESTS_PER_MINUTE', 80, 1, 600);
  const minIntervalMs = readInt(env, 'STEAM_MIN_REQUEST_INTERVAL_MS', 700, 0, 60_000);

  const config: AppConfig = {
    webhookUrl: (env.DISCORD_WEBHOOK_URL ?? '').trim(),
    minDiscountPercent: readInt(env, 'MIN_DISCOUNT_PERCENT', 1, 0, 100),
    minPriceIdr: readInt(env, 'MIN_PRICE_IDR', 0, 0, 1_000_000_000),
    maxPriceIdr: readInt(env, 'MAX_PRICE_IDR', 0, 0, 1_000_000_000),
    whitelistKeywords: readList(env, 'WHITELIST_KEYWORDS'),
    pingDiscountPercent: readInt(env, 'PING_DISCOUNT_PERCENT', 80, 0, 100),
    discordRoleId: (env.ROLE_ID_DISCOUNT ?? '').trim().replace(/\D/g, ''),
    minReviewPercent: readInt(env, 'MIN_REVIEW_PERCENT', 0, 0, 100),
    minReviewCount: readInt(env, 'MIN_REVIEW_COUNT', 20_000, 0, 1_000_000_000),
    minMetacritic: readInt(env, 'MIN_METACRITIC', 0, 0, 100),
    allowUnrated: readBool(env, 'ALLOW_UNRATED', true),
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

  if (
    config.minPriceIdr > 0 &&
    config.maxPriceIdr > 0 &&
    config.minPriceIdr > config.maxPriceIdr
  ) {
    throw new Error('MIN_PRICE_IDR must not be greater than MAX_PRICE_IDR.');
  }
  return config;
}
