export type NotificationType =
  | 'NEW_DISCOUNT'
  | 'DISCOUNT_INCREASED'
  | 'DISCOUNT_DECREASED'
  | 'PRICE_CHANGED'
  | 'DISCOUNT_ENDED'
  | 'DAILY_SUMMARY';

/** Data harga/diskon satu game hasil pembacaan Steam Store. */
export interface GameSnapshot {
  appId: number;
  name: string;
  imageUrl?: string;
  normalPrice: number;
  currentPrice: number;
  discountPercent: number;
  currency: string;
  url: string;
  /** Metadata kualitas (tidak disimpan di state, hanya dipakai filter/embed). */
  reviewPercent?: number;
  reviewCount?: number;
  metacriticScore?: number;
}

export interface QualityInfo {
  reviewPercent?: number;
  reviewCount?: number;
  metacriticScore?: number;
}

/** Data game yang disimpan di state.json. */
export interface GameRecord extends GameSnapshot {
  firstSeenAt: string;
  lastSeenAt: string;
  missedRuns: number;
}

export interface PriceHistoryEntry {
  at: string;
  appId: number;
  name: string;
  type: NotificationType;
  normalPrice: number;
  currentPrice: number;
  discountPercent: number;
}

export interface CacheEntry {
  expiresAt: string;
  value: unknown;
}

export interface MonitorState {
  version: 1;
  initialized: boolean;
  lastRunAt?: string;
  games: Record<string, GameRecord>;
  notifications: {
    /** Signature terakhir yang sudah dinotifikasi per App ID (dedup). */
    lastNotified: Record<string, string>;
    history: PriceHistoryEntry[];
  };
  dailySummary?: {
    /** Tanggal WIB (YYYY-MM-DD) summaries terakhir dikirim. */
    lastDate?: string;
  };
  health?: {
    consecutiveFailures: number;
    lastFailureAt?: string;
    lastSuccessAt?: string;
  };
  cache?: Record<string, CacheEntry>;
}

export interface ChangeEvent {
  appId: number;
  type: Exclude<NotificationType, 'DAILY_SUMMARY'>;
  game: GameSnapshot;
  previous?: GameSnapshot;
  signature: string;
}

export interface SourceResult {
  games: GameSnapshot[];
  source: 'featuredcategories' | 'search';
  warnings: string[];
}
