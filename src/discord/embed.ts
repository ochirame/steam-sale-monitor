import type { AppConfig } from '../config';
import type { ChangeEvent, GameSnapshot } from '../types';
import { formatIDR } from '../utils/money';
import { isSafeSteamImage } from '../steam/validation';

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
  embeds: DiscordEmbed[];
  components?: Array<{
    type: 1;
    components: Array<{ type: 2; style: 5; label: string; url: string }>;
  }>;
}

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

export function buildNotificationMessage(
  event: ChangeEvent,
  config: AppConfig,
  timestamp = new Date().toISOString(),
): DiscordMessage {
  const link = safeSteamUrl(event.game.url);
  const fields: NonNullable<DiscordEmbed['fields']> = [
    { name: 'Jenis notifikasi', value: NOTIFICATION_LABELS[event.type], inline: true },
    ...(priceFields(event.game, regionLabel(config)) ?? []),
  ];

  if (event.previous && event.type !== 'DISCOUNT_ENDED') {
    const oldDiscount = `${event.previous.discountPercent}%`;
    const newDiscount = `${event.game.discountPercent}%`;
    fields.push({
      name: 'Perubahan diskon',
      value: `${oldDiscount} → ${newDiscount} | ${formatIDR(event.previous.currentPrice)} → ${formatIDR(event.game.currentPrice)}`,
      inline: false,
    });
  }
  if (event.type === 'DISCOUNT_ENDED') {
    fields.push({
      name: 'Kembali ke harga normal',
      value: formatIDR(event.game.normalPrice),
      inline: true,
    });
  }

  const embed: DiscordEmbed = {
    title: truncate(event.game.name, 256),
    url: link,
    color: COLORS[event.type],
    timestamp,
    fields,
    footer: { text: 'Steam Sale Monitor • Sumber: Steam Store resmi' },
  };
  if (isSafeSteamImage(event.game.imageUrl)) embed.thumbnail = { url: event.game.imageUrl };

  const message: DiscordMessage = {
    username: 'Steam Sale Monitor',
    embeds: [embed],
  };
  if (link) {
    message.components = [
      {
        type: 1,
        components: [{ type: 2, style: 5, label: 'Lihat di Steam', url: link }],
      },
    ];
  }
  return message;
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
