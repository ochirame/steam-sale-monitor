import type { AppConfig } from '../config';
import type { CacheEntry, GameSnapshot, QualityInfo, SourceResult } from '../types';
import { HttpClient } from '../utils/http';
import type { Logger } from '../utils/logger';
import { parseFeaturedCategories, parseSearchHtml } from './parser';
import { isSafeSteamImage } from './validation';

type DetailStatus = 'ok' | 'invalid' | 'unavailable';

interface AppDetailsInfo extends QualityInfo {
  status: DetailStatus;
  name?: string;
  imageUrl?: string;
  normalPrice?: number;
  currentPrice?: number;
  discountPercent?: number;
}

interface RawAppDetails {
  [appId: string]:
    | {
        success?: boolean;
        data?: {
          type?: string;
          name?: string;
          header_image?: string;
          is_free?: boolean;
          recommendations?: { total?: number };
          metacritic?: { score?: number };
          price_overview?: {
            currency?: string;
            initial?: number;
            final?: number;
            discount_percent?: number;
          };
        };
      }
    | undefined;
}

function dedupeGames(games: GameSnapshot[]): GameSnapshot[] {
  const byId = new Map<number, GameSnapshot>();
  for (const game of games) if (!byId.has(game.appId)) byId.set(game.appId, game);
  return [...byId.values()];
}

export class SteamClient {
  constructor(
    private readonly config: AppConfig,
    private readonly http: HttpClient,
    private readonly logger: Logger,
  ) {}

  private get steamHeaders(): Record<string, string> {
    return {
      'Accept-Language': `${this.config.language},id;q=0.9`,
      'Cache-Control': 'no-cache',
    };
  }

  /** Primary source: featuredcategories; fallback: the specials search page. */
  async getDiscountedGames(): Promise<SourceResult> {
    const warnings: string[] = [];
    const cacheTtlMs = this.config.cacheTtlMinutes * 60_000;
    const featuredUrl = `https://store.steampowered.com/api/featuredcategories/?cc=${this.config.countryCode}&l=${this.config.language}`;
    const searchUrl = `https://store.steampowered.com/search/?specials=1&cc=${this.config.countryCode}`;

    try {
      const payload = await this.http.requestJson(featuredUrl, {
        headers: this.steamHeaders,
        label: 'Steam featuredcategories',
        cacheTtlMs,
        cacheKey: 'featuredcategories',
      });
      const games = dedupeGames(parseFeaturedCategories(payload, this.config));
      if (games.length > 0) {
        this.logger.info(`Steam featuredcategories: ${games.length} discounted game(s) found.`);
        return { games, source: 'featuredcategories', warnings };
      }
      warnings.push('Steam featuredcategories returned no valid discounted games; trying the search page.');
    } catch (error) {
      warnings.push(`Steam featuredcategories failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    try {
      const html = await this.http.requestText(searchUrl, {
        headers: this.steamHeaders,
        label: 'Steam search specials',
        cacheTtlMs,
        cacheKey: 'search-specials',
      });
      const games = dedupeGames(parseSearchHtml(html, this.config));
      if (games.length > 0) {
        this.logger.info(`Steam search specials: ${games.length} discounted game(s) found (fallback).`);
        return { games, source: 'search', warnings };
      }
      warnings.push('Steam search specials contained no valid discounted games.');
    } catch (error) {
      warnings.push(`Steam search specials failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    for (const warning of warnings) this.logger.warn(warning);
    // Fail intentionally so we do not send "discount ended" alerts during a Steam outage.
    throw new Error('No valid Steam discount data. Run cancelled without notifications.');
  }

  /**
   * Optional appdetails validation to confirm product type = game.
   * Games that cannot be validated because of network issues are kept, while products
   * confirmed not to be games (for example, DLC) are skipped.
   */
  async validateAndEnrich(
    games: GameSnapshot[],
    sharedCache: Record<string, CacheEntry>,
    now: Date,
  ): Promise<{ games: GameSnapshot[]; cache: Record<string, CacheEntry> }> {
    if (!this.config.validateWithAppDetails || this.config.appDetailsValidationLimit === 0) {
      return { games, cache: sharedCache };
    }

    const cache = { ...sharedCache };
    const output: GameSnapshot[] = [];
    const limit = this.config.appDetailsValidationLimit;
    const longTtlMs = this.config.appDetailsCacheTtlMinutes * 60_000;
    const shortTtlMs = Math.min(longTtlMs, 5 * 60_000);

    for (let index = 0; index < games.length; index += 1) {
      const game = games[index];
      if (index >= limit) {
        output.push(game);
        continue;
      }

      const key = `appdetails:${game.appId}`;
      const cached = cache[key];
      let info: AppDetailsInfo;

      if (cached && Date.parse(cached.expiresAt) > now.getTime() && cached.value) {
        info = cached.value as AppDetailsInfo;
      } else {
        info = await this.fetchAppDetails(game.appId);
        const ttl = info.status === 'unavailable' ? shortTtlMs : longTtlMs;
        cache[key] = {
          expiresAt: new Date(now.getTime() + ttl).toISOString(),
          value: info,
        };
      }

      if (info.status === 'invalid') {
        this.logger.debug(`Skipping App ID ${game.appId}: product type is not "game".`);
        continue;
      }
      const enriched = enrichGame(game, info);
      if (
        this.config.minReviewPercent > 0 &&
        (enriched.reviewCount ?? 0) >= this.config.minReviewCount
      ) {
        const percent = await this.fetchReviewPercent(enriched.appId, cache, now);
        if (percent !== undefined) enriched.reviewPercent = percent;
      }
      output.push(enriched);
    }

    return { games: output, cache };
  }

  /** Quality filtering using official Steam data (appdetails + appreviews). */
  filterByQuality(games: GameSnapshot[]): GameSnapshot[] {
    return games.filter((game) => {
      if (
        this.config.minMetacritic > 0 &&
        game.metacriticScore !== undefined &&
        game.metacriticScore < this.config.minMetacritic
      ) {
        this.logger.debug(`Rejected: ${game.name} (Metacritic ${game.metacriticScore})`);
        return false;
      }
      if (game.reviewCount === 0 || game.reviewCount === undefined) {
        return this.config.allowUnrated;
      }
      if (game.reviewCount < this.config.minReviewCount) return true;
      if (
        this.config.minReviewPercent > 0 &&
        game.reviewPercent !== undefined &&
        game.reviewPercent < this.config.minReviewPercent
      ) {
        this.logger.debug(
          `Rejected: ${game.name} (${game.reviewPercent}% positive from ${game.reviewCount} reviews)`,
        );
        return false;
      }
      return true;
    });
  }

  private async fetchReviewPercent(
    appId: number,
    cache: Record<string, CacheEntry>,
    now: Date,
  ): Promise<number | undefined> {
    const key = `appreviews:${appId}`;
    const cached = cache[key];
    if (cached && Date.parse(cached.expiresAt) > now.getTime() && cached.value) {
      return typeof cached.value === 'number' ? cached.value : undefined;
    }

    const url = `https://store.steampowered.com/appreviews/${appId}?json=1&language=all&purchase_type=all&num_per_page=0&cc=${this.config.countryCode}&l=${this.config.language}`;
    let percent: number | undefined;
    try {
      const payload = await this.http.requestJson<{
        success?: number;
        query_summary?: { total_positive?: number; total_reviews?: number };
      }>(url, {
        headers: this.steamHeaders,
        label: `Steam appreviews ${appId}`,
        cacheTtlMs: this.config.cacheTtlMinutes * 60_000,
      });
      const summary = payload?.query_summary;
      const total = summary?.total_reviews ?? 0;
      const positive = summary?.total_positive ?? 0;
      if (payload?.success === 1 && total > 0) {
        percent = Math.round((positive / total) * 100);
      }
    } catch (error) {
      this.logger.debug(
        `appreviews ${appId} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    cache[key] = {
      expiresAt: new Date(now.getTime() + this.config.appDetailsCacheTtlMinutes * 60_000).toISOString(),
      value: percent ?? null,
    };
    return percent;
  }

  private async fetchAppDetails(appId: number): Promise<AppDetailsInfo> {
    const url = `https://store.steampowered.com/api/appdetails/?appids=${appId}&cc=${this.config.countryCode}&l=${this.config.language}`;
    try {
      const payload = await this.http.requestJson<RawAppDetails>(url, {
        headers: this.steamHeaders,
        label: `Steam appdetails ${appId}`,
        cacheTtlMs: this.config.cacheTtlMinutes * 60_000,
      });
      const entry = payload?.[String(appId)];
      if (!entry || entry.success !== true || !entry.data) return { status: 'unavailable' };
      const data = entry.data;
      if (data.type !== 'game' || data.is_free === true) return { status: 'invalid' };

      const overview = data.price_overview;
      const currency = overview?.currency?.toUpperCase();
      const hasPrice =
        currency === this.config.currency.toUpperCase() &&
        typeof overview?.initial === 'number' &&
        typeof overview?.final === 'number' &&
        typeof overview?.discount_percent === 'number' &&
        overview.final > 0 &&
        overview.initial >= overview.final &&
        overview.discount_percent > 0;

      return {
        status: 'ok',
        name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : undefined,
        imageUrl: isSafeSteamImage(data.header_image) ? data.header_image : undefined,
        normalPrice: hasPrice ? overview!.initial : undefined,
        currentPrice: hasPrice ? overview!.final : undefined,
        discountPercent: hasPrice ? overview!.discount_percent : undefined,
        reviewCount: typeof data.recommendations?.total === 'number' ? data.recommendations.total : undefined,
        metacriticScore: typeof data.metacritic?.score === 'number' ? data.metacritic.score : undefined,
      };
    } catch (error) {
      this.logger.debug(
        `appdetails validation ${appId} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { status: 'unavailable' };
    }
  }
}

function enrichGame(game: GameSnapshot, info: AppDetailsInfo): GameSnapshot {
  const enriched: GameSnapshot = { ...game };
  if (info.name) enriched.name = info.name;
  if (info.imageUrl) enriched.imageUrl = info.imageUrl;
  if (info.reviewCount !== undefined) enriched.reviewCount = info.reviewCount;
  if (info.metacriticScore !== undefined) enriched.metacriticScore = info.metacriticScore;

  // Only trust appdetails prices when their scale is consistent with the storefront data.
  if (
    info.normalPrice !== undefined &&
    info.currentPrice !== undefined &&
    info.discountPercent !== undefined &&
    info.normalPrice > 0 &&
    info.currentPrice > 0 &&
    game.normalPrice > 0 &&
    info.normalPrice / game.normalPrice >= 0.5 &&
    info.normalPrice / game.normalPrice <= 2
  ) {
    enriched.normalPrice = info.normalPrice;
    enriched.currentPrice = info.currentPrice;
    enriched.discountPercent = info.discountPercent;
  }
  return enriched;
}
