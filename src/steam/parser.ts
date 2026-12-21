import type { GameSnapshot } from '../types';
import { decodeHtmlEntities, parsePriceIdr, stripTags } from '../utils/money';
import { isValidSnapshot, isSafeSteamImage } from './validation';

export interface FeaturedCategoriesPayload {
  specials?: {
    items?: Array<{
      id?: unknown;
      name?: unknown;
      currency?: unknown;
      original_price?: unknown;
      final_price?: unknown;
      discount_percent?: unknown;
      large_image?: unknown;
      small_image?: unknown;
    }>;
  };
}

export function buildSteamAppUrl(appId: number, countryCode: string, language: string): string {
  return `https://store.steampowered.com/app/${appId}/?cc=${countryCode}&l=${language}`;
}

/**
 * Storefront endpoints are not a stable API: validate every field before use.
 * Items without a valid IDR price are discarded, not treated as zero.
 */
export function parseFeaturedCategories(
  payload: unknown,
  config: { countryCode: string; language: string; currency: string },
): GameSnapshot[] {
  if (!payload || typeof payload !== 'object') return [];
  const items = (payload as FeaturedCategoriesPayload).specials?.items;
  if (!Array.isArray(items)) return [];

  const games: GameSnapshot[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const appId = Number(item.id);
    const name = typeof item.name === 'string' ? decodeHtmlEntities(item.name).trim() : '';
    const currency = typeof item.currency === 'string' ? item.currency.toUpperCase() : '';
    const normalPrice = parsePriceIdr(item.original_price);
    const currentPrice = parsePriceIdr(item.final_price);
    const discountPercent = Number(item.discount_percent);
    const image = typeof item.large_image === 'string' ? item.large_image : item.small_image;

    if (!Number.isSafeInteger(appId) || appId <= 0) continue;
    if (!name) continue;
    if (!currency || currency !== config.currency.toUpperCase()) continue;
    if (normalPrice === null || currentPrice === null || discountPercent <= 0) continue;

    const game: GameSnapshot = {
      appId,
      name,
      normalPrice,
      currentPrice,
      discountPercent,
      currency: config.currency.toUpperCase(),
      url: buildSteamAppUrl(appId, config.countryCode, config.language),
      imageUrl: typeof image === 'string' && isSafeSteamImage(image) ? image : undefined,
    };
    if (isValidSnapshot(game, config.currency)) games.push(game);
  }
  return games;
}

/** Lightweight parser for the /search/?specials=1 HTML page (no third-party library). */
export function parseSearchHtml(
  html: string,
  config: { countryCode: string; language: string; currency: string },
): GameSnapshot[] {
  if (typeof html !== 'string' || html.length === 0) return [];
  const rows =
    html.match(/<a\b[^>]*class="[^"]*search_result_row[^"]*"[^>]*>[\s\S]*?<\/a>/gi) ?? [];
  const games: GameSnapshot[] = [];

  for (const row of rows) {
    if (/\bdata-ds-bundleid\b/i.test(row)) continue;
    const appIdMatch = row.match(/\bdata-ds-appid="([^"]+)"/i);
    if (!appIdMatch) continue;
    const ids = appIdMatch[1].split(',').map((id) => Number(id.trim()));
    if (ids.length !== 1 || !Number.isSafeInteger(ids[0]) || ids[0] <= 0) continue;
    const appId = ids[0];

    const titleMatch = row.match(/<span[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const name = titleMatch ? stripTags(titleMatch[1]) : '';
    if (!name) continue;

    const discountBlock = row.match(
      /<div[^>]*class="[^"]*search_discount[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    );
    const discountMatch = discountBlock?.[1].match(/-(\d{1,3})\s*%/);
    const discountPercent = discountMatch ? Number(discountMatch[1]) : 0;
    if (discountPercent <= 0) continue;

    const priceBlock = row.match(
      /<div[^>]*class="[^"]*search_price[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    );
    const priceHtml = priceBlock?.[1] ?? '';
    const strike = priceHtml.match(/<strike[^>]*>([\s\S]*?)<\/strike>/i);
    const normalPrice = parsePriceIdr(strike ? stripTags(strike[1]) : stripTags(priceHtml));
    const currentPrice = parsePriceIdr(
      strike ? stripTags(priceHtml.replace(strike[0], ' ')) : stripTags(priceHtml),
    );
    if (normalPrice === null || currentPrice === null) continue;

    const imageMatch = row.match(/<img[^>]*\bsrc="([^"]+)"/i);
    const imageUrl = imageMatch ? decodeHtmlEntities(imageMatch[1]) : undefined;

    const game: GameSnapshot = {
      appId,
      name,
      normalPrice,
      currentPrice,
      discountPercent,
      currency: config.currency.toUpperCase(),
      url: buildSteamAppUrl(appId, config.countryCode, config.language),
      imageUrl: isSafeSteamImage(imageUrl) ? imageUrl : undefined,
    };
    if (isValidSnapshot(game, config.currency)) games.push(game);
  }
  return games;
}
