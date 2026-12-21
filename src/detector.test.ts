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
    name: 'Game Uji',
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
  it('tidak mengirim notifikasi pada run pertama (baseline)', () => {
    const events = detectChanges({}, [game()], options({ isBaseline: true }));
    expect(events).toEqual([]);
  });

  it('mendeteksi diskon baru', () => {
    const events = detectChanges({}, [game()], options());
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('NEW_DISCOUNT');
    expect(events[0].signature).toContain('NEW_DISCOUNT:10:200000:100000:50');
  });

  it('mendeteksi kenaikan dan penurunan persentase diskon', () => {
    const prev = previousWith(game({ discountPercent: 30, currentPrice: 140_000 }));
    const increased = detectChanges(prev, [game()], options());
    expect(increased.map((event) => event.type)).toEqual(['DISCOUNT_INCREASED']);

    const decreased = detectChanges(prev, [game({ discountPercent: 20, currentPrice: 160_000 })], options());
    expect(decreased.map((event) => event.type)).toEqual(['DISCOUNT_DECREASED']);
  });

  it('mendeteksi perubahan harga walau persentase sama', () => {
    const prev = previousWith(game({ normalPrice: 250_000, currentPrice: 125_000 }));
    const events = detectChanges(prev, [game()], options());
    expect(events.map((event) => event.type)).toEqual(['PRICE_CHANGED']);
  });

  it('tidak mengirim notifikasi bila harga dan diskon identik', () => {
    const prev = previousWith(game());
    expect(detectChanges(prev, [game({ name: 'Nama baru saja' })], options())).toEqual([]);
  });

  it('memfilter diskon minimum, harga minimum, dan harga maksimum', () => {
    expect(detectChanges({}, [game({ discountPercent: 5 })], options({ minDiscountPercent: 10 }))).toEqual([]);
    expect(detectChanges({}, [game()], options({ maxPriceIdr: 90_000 }))).toEqual([]);
    expect(detectChanges({}, [game()], options({ minPriceIdr: 120_000 }))).toEqual([]);
    expect(detectChanges({}, [game()], options({ minDiscountPercent: 50, maxPriceIdr: 100_000 }))).toHaveLength(1);
  });

  it('mengizinkan game whitelist lolos walau diskon di bawah minimum', () => {
    const discounted = game({ name: 'Hades II', discountPercent: 5, currentPrice: 190_000 });
    expect(detectChanges({}, [discounted], options({ minDiscountPercent: 20 }))).toEqual([]);
    expect(
      detectChanges({}, [discounted], options({ minDiscountPercent: 20, whitelistKeywords: ['hades'] })),
    ).toHaveLength(1);
  });

  it('mendeteksi diskon berakhir setelah dua kali tidak muncul', () => {
    const prev = previousWith(game(), { missedRuns: 0 });
    expect(detectChanges(prev, [], options())).toEqual([]);

    const afterFirstMiss = previousWith(game(), { missedRuns: 1 });
    const events = detectChanges(afterFirstMiss, [], options());
    expect(events.map((event) => event.type)).toEqual(['DISCOUNT_ENDED']);
    expect(events[0].game.discountPercent).toBe(0);
    expect(events[0].game.currentPrice).toBe(200_000);
  });

  it('tidak mengirim notifikasi berakhir saat sumber sedang kurang lengkap', () => {
    const prev = previousWith(game(), { missedRuns: 1 });
    expect(detectChanges(prev, [], options({ skipEndedDetection: true }))).toEqual([]);
  });

  it('menganggap game muncul kembali sebagai diskon baru', () => {
    const prev = previousWith(game(), { missedRuns: 1 });
    expect(detectChanges(prev, [game()], options()).map((event) => event.type)).toEqual(['NEW_DISCOUNT']);
  });
});

describe('applySnapshot (dedup notifikasi)', () => {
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

  it('tidak mengirim ulang notifikasi untuk kondisi yang sama', () => {
    const initial = stateWith(game({ discountPercent: 30, currentPrice: 140_000 }));
    const first = applySnapshot(initial, [game()], trackerOptions);
    expect(first.events.map((event) => event.type)).toEqual(['DISCOUNT_INCREASED']);

    const second = applySnapshot(first.state, [game()], trackerOptions);
    expect(second.events).toEqual([]);
    expect(second.state.notifications.history).toHaveLength(1);
  });

  it('mengirim ulang setelah diskon berakhir lalu dimulai lagi', () => {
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

  it('menyimpan riwayat dan membatasi jumlah entri', () => {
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
