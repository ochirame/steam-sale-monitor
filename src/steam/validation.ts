import type { GameSnapshot } from '../types';

export function isValidSnapshot(game: GameSnapshot, expectedCurrency = 'IDR'): boolean {
  if (!Number.isSafeInteger(game.appId) || game.appId <= 0) return false;
  if (typeof game.name !== 'string' || game.name.trim().length === 0) return false;
  if (typeof game.currency !== 'string' || game.currency.toUpperCase() !== expectedCurrency) {
    return false;
  }
  if (!Number.isFinite(game.normalPrice) || !Number.isFinite(game.currentPrice)) return false;
  if (game.normalPrice <= 0 || game.currentPrice <= 0) return false;
  if (game.currentPrice > game.normalPrice) return false;
  if (!Number.isFinite(game.discountPercent)) return false;
  if (game.discountPercent < 0 || game.discountPercent > 100) return false;
  if (game.discountPercent > 0 && game.currentPrice >= game.normalPrice) return false;
  if (!/^https:\/\/store\.steampowered\.com\/app\/\d+\//.test(game.url)) return false;
  return true;
}

export function isSafeSteamImage(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('steamstatic.com') ||
        parsed.hostname.endsWith('steamcdn-a.akamaihd.net') ||
        parsed.hostname.endsWith('steampowered.com'))
    );
  } catch {
    return false;
  }
}
