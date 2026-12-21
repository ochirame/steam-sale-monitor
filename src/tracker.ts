import { detectChanges, type DetectionOptions } from './detector';
import type { CacheEntry, ChangeEvent, GameRecord, GameSnapshot, MonitorState } from './types';

export interface TrackerOptions extends DetectionOptions {
  maxHistoryEntries: number;
  cache?: Record<string, CacheEntry>;
  health?: MonitorState['health'];
  extraChanged?: boolean;
}

export interface ApplyResult {
  state: MonitorState;
  events: ChangeEvent[];
  changed: boolean;
}

export function createInitialState(): MonitorState {
  return {
    version: 1,
    initialized: false,
    games: {},
    notifications: { lastNotified: {}, history: [] },
    dailySummary: {},
    health: { consecutiveFailures: 0 },
    cache: {},
  };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function snapshotKey(game: GameSnapshot): string {
  return JSON.stringify({
    appId: game.appId,
    name: game.name,
    imageUrl: game.imageUrl,
    normalPrice: game.normalPrice,
    currentPrice: game.currentPrice,
    discountPercent: game.discountPercent,
    currency: game.currency,
    url: game.url,
  });
}

/** Metadata kualitas sengaja tidak ikut disimpan supaya state tidak berubah tiap run. */
function stripQuality(game: GameSnapshot): GameSnapshot {
  const { reviewPercent: _p, reviewCount: _c, metacriticScore: _m, ...rest } = game;
  void _p;
  void _c;
  void _m;
  return rest;
}

function asRecord(game: GameSnapshot, previous: GameRecord | undefined, now: string): GameRecord {
  const base = stripQuality(game);
  if (previous && previous.missedRuns === 0 && snapshotKey(previous) === snapshotKey(base)) {
    return previous;
  }
  return {
    ...base,
    firstSeenAt: previous?.firstSeenAt ?? now,
    lastSeenAt: now,
    missedRuns: 0,
  };
}

/** Terapkan snapshot baru ke state, deduplikasi notifikasi, dan simpan riwayat. */
export function applySnapshot(
  previous: MonitorState,
  currentGames: GameSnapshot[],
  options: TrackerOptions,
): ApplyResult {
  const now = options.now;
  const nextGames: Record<string, GameRecord> = {};
  const currentIds = new Set<number>();

  for (const game of currentGames) {
    currentIds.add(game.appId);
    nextGames[String(game.appId)] = asRecord(game, previous.games[String(game.appId)], now);
  }

  for (const [key, record] of Object.entries(previous.games)) {
    if (currentIds.has(record.appId)) continue;
    const missedRuns = (record.missedRuns ?? 0) + 1;
    // Jangan simpan game selamanya jika sudah lama tidak muncul di Steam.
    if (missedRuns <= 100) nextGames[key] = { ...record, missedRuns };
  }

  const events = detectChanges(previous.games, currentGames, options);
  const lastNotified = { ...previous.notifications.lastNotified };
  const uniqueEvents: ChangeEvent[] = [];
  for (const event of events) {
    const key = String(event.appId);
    if (lastNotified[key] === event.signature) continue;
    lastNotified[key] = event.signature;
    uniqueEvents.push(event);
  }

  const history = [
    ...previous.notifications.history,
    ...uniqueEvents.map((event) => ({
      at: now,
      appId: event.appId,
      name: event.game.name,
      type: event.type,
      normalPrice: event.game.normalPrice,
      currentPrice: event.game.currentPrice,
      discountPercent: event.game.discountPercent,
    })),
  ].slice(-options.maxHistoryEntries);

  const nextState: MonitorState = {
    version: 1,
    initialized: true,
    games: nextGames,
    notifications: { lastNotified, history },
    dailySummary: previous.dailySummary ?? {},
    health: options.health ?? previous.health,
    cache: options.cache ?? previous.cache ?? {},
  };

  const changed =
    !previous.initialized ||
    uniqueEvents.length > 0 ||
    !sameJson(previous.games, nextGames) ||
    !sameJson(previous.notifications.lastNotified, lastNotified) ||
    !sameJson(previous.health, nextState.health) ||
    !sameJson(previous.cache, nextState.cache) ||
    options.extraChanged === true;

  if (changed) nextState.lastRunAt = now;
  else nextState.lastRunAt = previous.lastRunAt;

  return { state: nextState, events: uniqueEvents, changed };
}
