import type { ChangeEvent, GameRecord, GameSnapshot } from './types';
import { isWhitelisted } from './utils/keywords';

export interface DetectionOptions {
  now: string;
  minDiscountPercent: number;
  minPriceIdr: number;
  maxPriceIdr: number;
  whitelistKeywords: string[];
  missedRunsBeforeEnded: number;
  /** Run pertama (state kosong) hanya membuat baseline, tidak mengirim notifikasi. */
  isBaseline: boolean;
  /** Saat data Steam mencurigakan, jangan kirim notifikasi diskon berakhir. */
  skipEndedDetection: boolean;
}

export function qualifiesForNotification(
  game: GameSnapshot,
  options: Pick<
    DetectionOptions,
    'minDiscountPercent' | 'minPriceIdr' | 'maxPriceIdr' | 'whitelistKeywords'
  >,
): boolean {
  // Game yang masuk whitelist boleh lolos walau diskonnya di bawah minimum global.
  const minDiscount = isWhitelisted(game.name, options.whitelistKeywords)
    ? 0
    : options.minDiscountPercent;
  if (game.discountPercent < minDiscount) return false;
  if (options.minPriceIdr > 0 && game.currentPrice < options.minPriceIdr) return false;
  if (options.maxPriceIdr > 0 && game.currentPrice > options.maxPriceIdr) return false;
  return true;
}

export function eventSignature(type: ChangeEvent['type'], game: GameSnapshot): string {
  return [
    type,
    game.appId,
    game.normalPrice,
    game.currentPrice,
    game.discountPercent,
  ].join(':');
}

function endedSnapshot(previous: GameSnapshot): GameSnapshot {
  return { ...previous, currentPrice: previous.normalPrice, discountPercent: 0 };
}

/** Membandingkan snapshot terbaru dengan state sebelumnya berdasarkan App ID. */
export function detectChanges(
  previousGames: Record<string, GameRecord>,
  currentGames: GameSnapshot[],
  options: DetectionOptions,
): ChangeEvent[] {
  const events: ChangeEvent[] = [];
  const currentById = new Map<number, GameSnapshot>();
  for (const game of currentGames) currentById.set(game.appId, game);

  for (const game of currentGames) {
    const key = String(game.appId);
    const previous = previousGames[key];

    if (!previous) {
      if (!options.isBaseline && qualifiesForNotification(game, options)) {
        events.push({ appId: game.appId, type: 'NEW_DISCOUNT', game, signature: eventSignature('NEW_DISCOUNT', game) });
      }
      continue;
    }

    if (previous.missedRuns > 0 && qualifiesForNotification(game, options)) {
      // Game hilang beberapa run lalu muncul lagi: perlakukan sebagai diskon baru.
      events.push({ appId: game.appId, type: 'NEW_DISCOUNT', game, signature: eventSignature('NEW_DISCOUNT', game) });
      continue;
    }

    const prev: GameSnapshot = {
      appId: previous.appId,
      name: previous.name,
      imageUrl: previous.imageUrl,
      normalPrice: previous.normalPrice,
      currentPrice: previous.currentPrice,
      discountPercent: previous.discountPercent,
      currency: previous.currency,
      url: previous.url,
    };

    let type: ChangeEvent['type'] | null = null;
    if (previous.discountPercent === 0 && game.discountPercent > 0) type = 'NEW_DISCOUNT';
    else if (previous.discountPercent > 0 && game.discountPercent === 0) type = 'DISCOUNT_ENDED';
    else if (game.discountPercent > previous.discountPercent) type = 'DISCOUNT_INCREASED';
    else if (game.discountPercent < previous.discountPercent) type = 'DISCOUNT_DECREASED';
    else if (
      game.normalPrice !== previous.normalPrice ||
      game.currentPrice !== previous.currentPrice
    ) {
      type = 'PRICE_CHANGED';
    }

    if (!type) continue;
    const snapshotForEvent = type === 'DISCOUNT_ENDED' ? endedSnapshot(prev) : game;
    if (!qualifiesForNotification(snapshotForEvent, options)) continue;

    events.push({
      appId: game.appId,
      type,
      game: snapshotForEvent,
      previous: prev,
      signature: eventSignature(type, snapshotForEvent),
    });
  }

  for (const previous of Object.values(previousGames)) {
    if (currentById.has(previous.appId)) continue;
    const missedRuns = (previous.missedRuns ?? 0) + 1;
    if (
      !options.skipEndedDetection &&
      missedRuns >= options.missedRunsBeforeEnded &&
      previous.discountPercent > 0 &&
      qualifiesForNotification(previous, options)
    ) {
      const game = endedSnapshot(previous);
      events.push({
        appId: previous.appId,
        type: 'DISCOUNT_ENDED',
        game,
        previous: previous,
        signature: eventSignature('DISCOUNT_ENDED', game),
      });
    }
  }

  return events;
}
