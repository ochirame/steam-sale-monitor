import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import type { ChangeEvent, GameSnapshot } from '../types';
import { buildNotificationMessage, NOTIFICATION_LABELS } from './embed';

const config = loadConfig({ DISCORD_WEBHOOK_URL: '' });
const game: GameSnapshot = {
  appId: 10,
  name: 'Game Uji',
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
  it('membuat embed lengkap dengan harga Rupiah dan tombol Steam', () => {
    const message = buildNotificationMessage(event, config, '2026-01-01T00:00:00.000Z');
    const embed = message.embeds[0];

    expect(embed.title).toBe('Game Uji');
    expect(embed.url).toBe(game.url);
    expect(embed.thumbnail?.url).toBe(game.imageUrl);
    expect(embed.fields?.map((field) => field.name)).toContain('Jenis notifikasi');
    expect(embed.fields?.find((field) => field.name === 'Jenis notifikasi')?.value).toBe(
      NOTIFICATION_LABELS.NEW_DISCOUNT,
    );
    expect(JSON.stringify(embed.fields)).toContain('100.000');
    expect(message.components?.[0].components[0].url).toBe(game.url);
  });

  it('tidak memasukkan thumbnail URL yang tidak berasal dari Steam', () => {
    const message = buildNotificationMessage(
      { ...event, game: { ...game, imageUrl: 'https://evil.example/image.png' } },
      config,
    );
    expect(message.embeds[0].thumbnail).toBeUndefined();
  });
});
