import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import type { ChangeEvent, GameSnapshot } from '../types';
import { buildNotificationMessage, buildNotificationMessages, NOTIFICATION_LABELS } from './embed';

const config = loadConfig({ DISCORD_WEBHOOK_URL: '' });
const game: GameSnapshot = {
  appId: 10,
  name: 'Test Game',
  normalPrice: 200_000,
  currentPrice: 100_000,
  discountPercent: 50,
  currency: 'IDR',
  url: 'https://store.steampowered.com/app/10/?cc=id&l=indonesian',
  imageUrl: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/10/header.jpg',
};
const event: ChangeEvent = {
  appId: 10,
  type: 'NEW_DISCOUNT',
  game,
  signature: 'x',
};

describe('buildNotificationMessage', () => {
  it('builds a complete embed with Rupiah prices and a Steam button', () => {
    const message = buildNotificationMessage(event, config, '2026-01-01T00:00:00.000Z');
    const embed = message.embeds[0];

    expect(embed.title).toBe('Test Game');
    expect(embed.url).toBe(game.url);
    expect(embed.thumbnail?.url).toBe(game.imageUrl);
    expect(embed.fields?.map((field) => field.name)).toContain('Notification type');
    expect(embed.fields?.find((field) => field.name === 'Notification type')?.value).toBe(
      NOTIFICATION_LABELS.NEW_DISCOUNT,
    );
    expect(JSON.stringify(embed.fields)).toContain('100.000');
    expect(message.components?.[0].components[0].url).toBe(game.url);
  });

  it('does not include a thumbnail URL outside Steam', () => {
    const message = buildNotificationMessage(
      { ...event, game: { ...game, imageUrl: 'https://evil.example/image.png' } },
      config,
    );
    expect(message.embeds[0].thumbnail).toBeUndefined();
  });

  it('groups at most five embeds per message and pings the role for large discounts', () => {
    const pingConfig = loadConfig({
      DISCORD_WEBHOOK_URL: '',
      ROLE_ID_DISCOUNT: '123456789',
      PING_DISCOUNT_PERCENT: '80',
      WHITELIST_KEYWORDS: 'hades',
    });
    const events: ChangeEvent[] = Array.from({ length: 6 }, (_, index) => ({
      ...event,
      appId: 100 + index,
      game: { ...game, appId: 100 + index, name: `Game ${index}`, discountPercent: 50 + index * 8 },
    }));

    const messages = buildNotificationMessages(events, pingConfig);
    expect(messages).toHaveLength(2);
    expect(messages[0].embeds).toHaveLength(5);
    expect(messages[1].embeds).toHaveLength(1);
    expect(messages[0].content).toContain('<@&123456789>');
    expect(messages[0].content).toContain('New Steam game discounts');
    expect(messages[0].allowed_mentions).toEqual({ roles: ['123456789'] });
    expect(messages[1].content).toContain('<@&123456789>');
    expect(messages[1].content).not.toContain('New Steam game discounts');
    expect(messages[0].components?.[0].components).toHaveLength(5);
  });
});
