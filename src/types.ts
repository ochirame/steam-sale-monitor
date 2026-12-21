export type NotificationType =
  | 'NEW_DISCOUNT'
  | 'DISCOUNT_INCREASED'
  | 'DISCOUNT_DECREASED'
  | 'PRICE_CHANGED'
  | 'DISCOUNT_ENDED'
  | 'DAILY_SUMMARY';

/** Price and discount data for one game read from the Steam Store. */
export interface GameSnapshot {
  appId: number;
  name: string;
  imageUrl?: string;
  normalPrice: number;
  currentPrice: number;
  discountPercent: number;
  currency: string;
  url: string;
  /** Quality metadata; used for filtering and embeds, not persisted in state. */
  reviewPercent?: number;
  reviewCount?: number;
  metacriticScore?: number;
}

export interface QualityInfo {
  reviewPercent?: number;
  reviewCount?: number;
  metacriticScore?: number;
}

/** Game data persisted in state.json. */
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
    /** Last notified signature per App ID, used for deduplication. */
    lastNotified: Record<string, string>;
    history: PriceHistoryEntry[];
  };
  dailySummary?: {
    /** WIB date (YYYY-MM-DD) of the last daily summary. */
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
