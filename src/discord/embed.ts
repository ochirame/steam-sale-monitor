import type { AppConfig } from '../config';
import type { ChangeEvent, GameSnapshot } from '../types';
import { formatIDR } from '../utils/money';
import { isSafeSteamImage } from '../steam/validation';
import { isWhitelisted } from '../utils/keywords';

export interface DiscordEmbed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  timestamp?: string;
  thumbnail?: { url: string };
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  footer?: { text: string };
}

export interface DiscordMessage {
  username: string;
  content?: string;
  allowed_mentions?: { roles: string[] };
  embeds: DiscordEmbed[];
  components?: Array<{
    type: 1;
    components: Array<{ type: 2; style: 5; label: string; url: string }>;
  }>;
}

const EMBEDS_PER_MESSAGE = 5;

export const NOTIFICATION_LABELS: Record<ChangeEvent['type'], string> = {
  NEW_DISCOUNT: 'Diskon baru',
  DISCOUNT_INCREASED: 'Diskon meningkat',
  DISCOUNT_DECREASED: 'Diskon menurun',
  PRICE_CHANGED: 'Harga berubah',
  DISCOUNT_ENDED: 'Diskon berakhir',
};

const COLORS: Record<ChangeEvent['type'], number> = {
  NEW_DISCOUNT: 0x1abc9c,
  DISCOUNT_INCREASED: 0xe67e22,
  DISCOUNT_DECREASED: 0x3498db,
  PRICE_CHANGED: 0x9b59b6,
  DISCOUNT_ENDED: 0x95a5a6,
};

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 3)}...`;
}

function safeSteamUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.hostname === 'store.steampowered.com') return url;
  } catch {
    return undefined;
  }
  return undefined;
}

function regionLabel(config: AppConfig): string {
  return config.countryCode === 'id' ? `Indonesia (${config.currency})` : `${config.countryCode.toUpperCase()} (${config.currency})`;
}

function priceFields(game: GameSnapshot, region: string): DiscordEmbed['fields'] {
  return [
    { name: 'Regional harga', value: region, inline: true },
    { name: 'Harga normal', value: formatIDR(game.normalPrice), inline: true },
    { name: 'Harga sekarang', value: formatIDR(game.currentPrice), inline: true },
    { name: 'Persentase diskon', value: `${game.discountPercent}%`, inline: true },
    { name: 'App ID', value: String(game.appId), inline: true },
  ];
}

function buildNotificationEmbed(
  event: ChangeEvent,
  config: AppConfig,
  timestamp: string,
): DiscordEmbed {
  const game = event.game;
  const fields: NonNullable<DiscordEmbed['fields']> = [
    { name: 'Jenis notifikasi', value: NOTIFICATION_LABELS[event.type], inline: true },
    ...(priceFields(game, regionLabel(config)) ?? []),
  ];

  if (event.previous && event.type !== 'DISCOUNT_ENDED') {
    fields.push({
      name: 'Perubahan diskon',
      value: `${event.previous.discountPercent}% → ${game.discountPercent}% | ${formatIDR(event.previous.currentPrice)} → ${formatIDR(game.currentPrice)}`,
      inline: false,
    });
  }
  if (event.type === 'DISCOUNT_ENDED') {
    fields.push({ name: 'Kembali ke harga normal', value: formatIDR(game.normalPrice), inline: true });
  }

  const reviewText = [
    game.metacriticScore !== undefined ? `Metacritic **${game.metacriticScore}**` : undefined,
    game.reviewPercent !== undefined
      ? `**${game.reviewPercent}% positif** dari ${(game.reviewCount ?? 0).toLocaleString('id-ID')} ulasan`
      : game.reviewCount
        ? `${game.reviewCount.toLocaleString('id-ID')} ulasan Steam`
        : undefined,
  ].filter(Boolean);
  if (reviewText.length > 0) {
    fields.push({ name: 'Kualitas (Steam)', value: reviewText.join(' • '), inline: false });
  }

  const embed: DiscordEmbed = {
    title: truncate(game.name, 256),
    url: safeSteamUrl(game.url),
    color: COLORS[event.type],
    timestamp,
    fields,
    footer: { text: 'Steam Sale Monitor • Sumber: Steam Store resmi' },
  };
  if (isSafeSteamImage(game.imageUrl)) embed.thumbnail = { url: game.imageUrl };
  return embed;
}

function shouldPing(event: ChangeEvent, config: AppConfig): boolean {
  if (!config.discordRoleId) return false;
  return (
    isWhitelisted(event.game.name, config.whitelistKeywords) ||
    (config.pingDiscountPercent > 0 && event.game.discountPercent >= config.pingDiscountPercent)
  );
}

/** Kirim maksimal 5 embed per pesan, dengan header di pesan pertama. */
export function buildNotificationMessages(
  events: ChangeEvent[],
  config: AppConfig,
  timestamp = new Date().toISOString(),
): DiscordMessage[] {
  const messages: DiscordMessage[] = [];
  for (let offset = 0; offset < events.length; offset += EMBEDS_PER_MESSAGE) {
    const batch = events.slice(offset, offset + EMBEDS_PER_MESSAGE);
    const links = batch
      .map((event) => safeSteamUrl(event.game.url))
      .filter((url): url is string => Boolean(url));

    const message: DiscordMessage = {
      username: 'Steam Sale Monitor',
      embeds: batch.map((event) => buildNotificationEmbed(event, config, timestamp)),
    };
    if (links.length > 0) {
      message.components = [
        {
          type: 1,
          components: links.map((url, index) => ({
            type: 2,
            style: 5,
            label: `Game ${index + 1}`,
            url,
          })),
        },
      ];
    }
    if (offset === 0) message.content = '🎮 **Diskon game Steam baru!**';
    if (batch.some((event) => shouldPing(event, config))) {
      message.content = `<@&${config.discordRoleId}> ${message.content ?? ''}`.trim();
      message.allowed_mentions = { roles: [config.discordRoleId] };
    }
    messages.push(message);
  }
  return messages;
}

/** Pembungkus untuk satu event (dipakai test/kebutuhan single message). */
export function buildNotificationMessage(
  event: ChangeEvent,
  config: AppConfig,
  timestamp = new Date().toISOString(),
): DiscordMessage {
  return buildNotificationMessages([event], config, timestamp)[0];
}

export interface DailySummaryData {
  dateWib: string;
  totalTracked: number;
  totalDiscounted: number;
  counts: Record<ChangeEvent['type'], number>;
  topDeals: GameSnapshot[];
  source: string;
}

export function buildDailySummaryMessage(
  data: DailySummaryData,
  timestamp = new Date().toISOString(),
  summaryHour = 9,
): DiscordMessage {
  const lines = data.topDeals.slice(0, 5).map((game, index) => {
    const url = safeSteamUrl(game.url);
    const name = url ? `[${truncate(game.name, 80)}](${url})` : truncate(game.name, 80);
    return `${index + 1}. ${name} — **${game.discountPercent}%** — ${formatIDR(game.currentPrice)} (dari ${formatIDR(game.normalPrice)})`;
  });

  const embed: DiscordEmbed = {
    title: `Ringkasan harian Steam Sale — ${data.dateWib} (WIB)`,
    description:
      lines.length > 0
        ? truncate(lines.join('\n'), 4000)
        : 'Tidak ada diskon yang memenuhi filter saat ini.',
    color: 0xf1c40f,
    timestamp,
    fields: [
      { name: 'Game diskon dipantau', value: String(data.totalDiscounted), inline: true },
      { name: 'Total game di state', value: String(data.totalTracked), inline: true },
      {
        name: 'Perubahan 24 jam terakhir',
        value: [
          `Diskon baru: ${data.counts.NEW_DISCOUNT}`,
          `Diskon meningkat: ${data.counts.DISCOUNT_INCREASED}`,
          `Diskon menurun: ${data.counts.DISCOUNT_DECREASED}`,
          `Harga berubah: ${data.counts.PRICE_CHANGED}`,
          `Diskon berakhir: ${data.counts.DISCOUNT_ENDED}`,
        ].join('\n'),
        inline: false,
      },
      { name: 'Sumber', value: `Steam Store (${data.source})`, inline: true },
      { name: 'Regional', value: 'Indonesia (IDR)', inline: true },
    ],
    footer: { text: `Steam Sale Monitor • dikirim sekali sehari pukul ${String(summaryHour).padStart(2, '0')}.00 WIB` },
  };

  return { username: 'Steam Sale Monitor', embeds: [embed] };
}
