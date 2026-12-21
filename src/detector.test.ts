import { describe, expect, it } from 'vitest';
import { detectChanges, type DetectionOptions } from './detector';
import { applySnapshot, createInitialState } from './tracker';
import type { GameRecord, GameSnapshot, MonitorState } from './types';

const options = (overrides: Partial<DetectionOptions> = {}): DetectionOptions => ({
  now: '2026-01-01T00:00:00.000Z',
  minDiscountPercent: 1,
  minPriceIdr: 0,
  maxPriceIdr: 0,
  whitelistKeywords: [],
  missedRunsBeforeEnded: 2,
  isBaseline: false,
  skipEndedDetection: false,
  ...overrides,
});

function game(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    appId: 10,
    name: 'Test Game',
    normalPrice: 200_000,
    currentPrice: 100_000,
    discountPercent: 50,
    currency: 'IDR',
    url: 'https://store.steampowered.com/app/10/?cc=id&l=indonesian',
    imageUrl: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/10/header.jpg',
    ...overrides,
  };
}

function record(snapshot: GameSnapshot, overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    ...snapshot,
    firstSeenAt: '2025-12-01T00:00:00.000Z',
    lastSeenAt: '2025-12-31T00:00:00.000Z',
    missedRuns: 0,
    ...overrides,
  };
}

const previousWith = (snapshot: GameSnapshot, overrides: Partial<GameRecord> = {}) => ({
  [String(snapshot.appId)]: record(snapshot, overrides),
});

describe('detectChanges', () => {
  it('sends no notification on the first run (baseline)', () => {
    const events = detectChanges({}, [game()], options({ isBaseline: true }));
    expect(events).toEqual([]);
  });

  it('detects a new discount', () => {
    const events = detectChanges({}, [game()], options());
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('NEW_DISCOUNT');
    expect(events[0].signature).toContain('NEW_DISCOUNT:10:200000:100000:50');
  });

  it('detects discount increases and decreases', () => {
    const prev = previousWith(game({ discountPercent: 30, currentPrice: 140_000 }));
    const increased = detectChanges(prev, [game()], options());
    expect(increased.map((event) => event.type)).toEqual(['DISCOUNT_INCREASED']);

    const decreased = detectChanges(prev, [game({ discountPercent: 20, currentPrice: 160_000 })], options());
    expect(decreased.map((event) => event.type)).toEqual(['DISCOUNT_DECREASED']);
  });

  it('detects a price change with the same discount', () => {
    const prev = previousWith(game({ normalPrice: 250_000, currentPrice: 125_000 }));
    const events = detectChanges(prev, [game()], options());
    expect(events.map((event) => event.type)).toEqual(['PRICE_CHANGED']);
  });

  it('sends no notification when price and discount are unchanged', () => {
    const prev = previousWith(game());
    expect(detectChanges(prev, [game({ name: 'Updated name' })], options())).toEqual([]);
  });

  it('filters by minimum discount, minimum price, and maximum price', () => {
    expect(detectChanges({}, [game({ discountPercent: 5 })], options({ minDiscountPercent: 10 }))).toEqual([]);
    expect(detectChanges({}, [game()], options({ maxPriceIdr: 90_000 }))).toEqual([]);
    expect(detectChanges({}, [game()], options({ minPriceIdr: 120_000 }))).toEqual([]);
    expect(detectChanges({}, [game()], options({ minDiscountPercent: 50, maxPriceIdr: 100_000 }))).toHaveLength(1);
  });

  it('allows whitelisted games below the minimum discount', () => {
    const discounted = game({ name: 'Hades II', discountPercent: 5, currentPrice: 190_000 });
    expect(detectChanges({}, [discounted], options({ minDiscountPercent: 20 }))).toEqual([]);
    expect(
      detectChanges({}, [discounted], options({ minDiscountPercent: 20, whitelistKeywords: ['hades'] })),
    ).toHaveLength(1);
  });

  it('detects an ended discount after two missed runs', () => {
    const prev = previousWith(game(), { missedRuns: 0 });
    expect(detectChanges(prev, [], options())).toEqual([]);

    const afterFirstMiss = previousWith(game(), { missedRuns: 1 });
    const events = detectChanges(afterFirstMiss, [], options());
    expect(events.map((event) => event.type)).toEqual(['DISCOUNT_ENDED']);
    expect(events[0].game.discountPercent).toBe(0);
    expect(events[0].game.currentPrice).toBe(200_000);
  });

  it('does not send an ended alert when the source looks incomplete', () => {
    const prev = previousWith(game(), { missedRuns: 1 });
    expect(detectChanges(prev, [], options({ skipEndedDetection: true }))).toEqual([]);
  });

  it('treats a returning game as a new discount', () => {
    const prev = previousWith(game(), { missedRuns: 1 });
    expect(detectChanges(prev, [game()], options()).map((event) => event.type)).toEqual(['NEW_DISCOUNT']);
  });
});

describe('applySnapshot (notification deduplication)', () => {
  const trackerOptions = {
    now: '2026-01-01T00:00:00.000Z',
    minDiscountPercent: 1,
    minPriceIdr: 0,
    maxPriceIdr: 0,
    whitelistKeywords: [],
    missedRunsBeforeEnded: 2,
    isBaseline: false,
    skipEndedDetection: false,
    maxHistoryEntries: 500,
  };

  const stateWith = (snapshot: GameSnapshot): MonitorState => ({
    ...createInitialState(),
    initialized: true,
    games: { [String(snapshot.appId)]: record(snapshot) },
  });

  it('does not resend a notification for the same condition', () => {
    const initial = stateWith(game({ discountPercent: 30, currentPrice: 140_000 }));
    const first = applySnapshot(initial, [game()], trackerOptions);
    expect(first.events.map((event) => event.type)).toEqual(['DISCOUNT_INCREASED']);

    const second = applySnapshot(first.state, [game()], trackerOptions);
    expect(second.events).toEqual([]);
    expect(second.state.notifications.history).toHaveLength(1);
  });

  it('resends after a discount ends and starts again', () => {
    const discounted = applySnapshot(createInitialState(), [game()], {
      ...trackerOptions,
      isBaseline: false,
    });
    expect(discounted.events).toHaveLength(1);

    const missing1 = applySnapshot(discounted.state, [], trackerOptions);
    const ended = applySnapshot(missing1.state, [], trackerOptions);
    expect(ended.events.map((event) => event.type)).toEqual(['DISCOUNT_ENDED']);

    const again = applySnapshot(ended.state, [game()], trackerOptions);
    expect(again.events.map((event) => event.type)).toEqual(['NEW_DISCOUNT']);
  });

  it('stores history and limits the number of entries', () => {
    const initial = stateWith(game({ discountPercent: 30, currentPrice: 140_000 }));
    const result = applySnapshot(initial, [game()], { ...trackerOptions, maxHistoryEntries: 1 });
    expect(result.state.notifications.history).toHaveLength(1);
    expect(result.state.notifications.history[0]).toMatchObject({
      appId: 10,
      type: 'DISCOUNT_INCREASED',
      discountPercent: 50,
    });
  });
});
