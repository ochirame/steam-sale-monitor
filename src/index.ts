import { loadConfig, type AppConfig } from './config';
import { buildDailySummaryMessage, buildNotificationMessages, type DailySummaryData } from './discord/embed';
import { DiscordWebhook } from './discord/webhook';
import { SteamClient } from './steam/client';
import { Storage } from './storage';
import { applySnapshot } from './tracker';
import type { ChangeEvent, GameSnapshot, MonitorState, SourceResult } from './types';
import { HttpClient } from './utils/http';
import { Logger } from './utils/logger';
import { redactSecrets } from './utils/redact';

function wibDateTime(now: Date): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
  };
}

function isDegraded(previous: MonitorState, current: GameSnapshot[]): boolean {
  if (current.length === 0) return true;
  const active = Object.values(previous.games).filter(
    (game) => game.discountPercent > 0 && game.missedRuns === 0,
  ).length;
  // Penurunan drastis bukan berarti semua diskon berakhir; itu indikasi sumber gagal.
  return active >= 20 && current.length < active * 0.3;
}

function buildSummaryData(
  state: MonitorState,
  games: GameSnapshot[],
  dateWib: string,
  source: string,
  now: Date,
): DailySummaryData {
  const counts: DailySummaryData['counts'] = {
    NEW_DISCOUNT: 0,
    DISCOUNT_INCREASED: 0,
    DISCOUNT_DECREASED: 0,
    PRICE_CHANGED: 0,
    DISCOUNT_ENDED: 0,
  };
  const since = now.getTime() - 24 * 60 * 60 * 1000;
  for (const entry of state.notifications.history) {
    if (Date.parse(entry.at) >= since && entry.type in counts) {
      counts[entry.type as ChangeEvent['type']] += 1;
    }
  }

  const topDeals = [...games]
    .filter((game) => game.discountPercent > 0)
    .sort((a, b) => b.discountPercent - a.discountPercent || a.currentPrice - b.currentPrice)
    .slice(0, 5);

  return {
    dateWib,
    totalTracked: Object.keys(state.games).length,
    totalDiscounted: games.filter((game) => game.discountPercent > 0).length,
    counts,
    topDeals,
    source,
  };
}

function assertWebhookConfigured(config: AppConfig): void {
  if (!config.webhookUrl) {
    throw new Error('DISCORD_WEBHOOK_URL belum diatur. Notifikasi dibatalkan.');
  }
}

export async function runOnce(config: AppConfig, logger: Logger): Promise<void> {
  const storage = new Storage(config, logger);
  const http = new HttpClient({
    timeoutMs: config.requestTimeoutMs,
    maxRetries: config.maxRetries,
    retryBaseMs: config.retryBaseMs,
    minIntervalMs: config.minRequestIntervalMs,
    maxPerMinute: config.maxRequestsPerMinute,
    onRetry: (message) => logger.warn(message),
  });
  const steam = new SteamClient(config, http, logger);
  const webhook = new DiscordWebhook(config, logger);

  const previous = await storage.read();
  const nowDate = new Date();
  const now = nowDate.toISOString();

  const recordFailure = async (reason: string): Promise<void> => {
    const consecutive = (previous.health?.consecutiveFailures ?? 0) + 1;
    const failedState: MonitorState = {
      ...previous,
      health: {
        ...previous.health,
        consecutiveFailures: consecutive,
        lastFailureAt: now,
      },
    };
    await storage.write(failedState);
    logger.error(`Steam gagal dicek (${consecutive}x berturut-turut): ${reason}`);
    if (consecutive === 3 && config.webhookUrl) {
      try {
        await webhook.sendText(
          '⚠️ **Steam gagal dicek 3 siklus berturut-turut.** Cek log GitHub Actions dan koneksi jaringan.',
        );
      } catch (error) {
        logger.error(redactSecrets(error, config.webhookUrl));
      }
    }
  };

  let source: SourceResult;
  try {
    source = await steam.getDiscountedGames();
  } catch (error) {
    await recordFailure(error instanceof Error ? error.message : String(error));
    return;
  }

  const validated = await steam.validateAndEnrich(source.games, previous.cache ?? {}, nowDate);
  const games = steam.filterByQuality(validated.games);

  if (isDegraded(previous, games)) {
    await recordFailure(
      `hasil mencurigakan (${games.length} game vs ${Object.keys(previous.games).length} di state)`,
    );
    return;
  }

  const recovered = (previous.health?.consecutiveFailures ?? 0) >= 3;
  const result = applySnapshot(previous, games, {
    now,
    minDiscountPercent: config.minDiscountPercent,
    minPriceIdr: config.minPriceIdr,
    maxPriceIdr: config.maxPriceIdr,
    whitelistKeywords: config.whitelistKeywords,
    missedRunsBeforeEnded: config.missedRunsBeforeEnded,
    isBaseline: !previous.initialized,
    skipEndedDetection: false,
    maxHistoryEntries: config.maxHistoryEntries,
    cache: validated.cache,
    health: recovered
      ? { consecutiveFailures: 0, lastSuccessAt: now }
      : previous.health ?? { consecutiveFailures: 0 },
  });
  const nextState = result.state;

  if (recovered && config.webhookUrl) {
    try {
      await webhook.sendText('✅ **Steam sudah normal lagi.** Pemantauan diskon kembali berjalan.');
    } catch (error) {
      logger.error(redactSecrets(error, config.webhookUrl));
    }
  }

  const messages = buildNotificationMessages(result.events, config, now);

  const wib = wibDateTime(nowDate);
  let summarySent = false;
  if (
    config.enableDailySummary &&
    wib.hour >= config.dailySummaryHourWib &&
    nextState.dailySummary?.lastDate !== wib.date
  ) {
    const summary = buildSummaryData(
      nextState,
      games,
      wib.date,
      source.source,
      nowDate,
    );
    messages.push(buildDailySummaryMessage(summary, now, config.dailySummaryHourWib));
    nextState.dailySummary = { lastDate: wib.date };
    summarySent = true;
  }

  if (messages.length > 0) {
    assertWebhookConfigured(config);
    await webhook.sendAll(messages);
    logger.info(`Terkirim ${messages.length} pesan ke Discord (${result.events.length} notifikasi${summarySent ? ' + 1 ringkasan harian' : ''}).`);
  } else {
    logger.info('Tidak ada perubahan yang perlu dinotifikasi.');
  }

  if (result.changed || summarySent) {
    if (summarySent) nextState.lastRunAt = now;
    await storage.write(nextState);
    logger.info('state.json diperbarui.');
  }
}

async function main(): Promise<void> {
  let logger: Logger;
  try {
    const config = loadConfig();
    logger = new Logger(config);
    if (process.argv.includes('--loop')) {
      logger.info(`Mode loop aktif: setiap ${config.intervalMinutes} menit.`);
      const tick = async (): Promise<void> => {
        try {
          await runOnce(config, logger);
        } catch (error) {
          logger.error(redactSecrets(error, config.webhookUrl));
        }
        setTimeout(() => void tick(), config.intervalMinutes * 60_000);
      };
      await tick();
      return;
    }
    await runOnce(config, logger);
  } catch (error) {
    const fallback = new Logger({ logLevel: 'info', webhookUrl: '' });
    fallback.error(redactSecrets(error));
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
