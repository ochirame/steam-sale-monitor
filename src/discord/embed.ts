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
  NEW_DISCOUNT: 'New discount',
  DISCOUNT_INCREASED: 'Discount increased',
  DISCOUNT_DECREASED: 'Discount decreased',
  PRICE_CHANGED: 'Price changed',
  DISCOUNT_ENDED: 'Discount ended',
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
    { name: 'Price region', value: region, inline: true },
    { name: 'Original price', value: formatIDR(game.normalPrice), inline: true },
    { name: 'Current price', value: formatIDR(game.currentPrice), inline: true },
    { name: 'Discount percentage', value: `${game.discountPercent}%`, inline: true },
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
    { name: 'Notification type', value: NOTIFICATION_LABELS[event.type], inline: true },
    ...(priceFields(game, regionLabel(config)) ?? []),
  ];

  if (event.previous && event.type !== 'DISCOUNT_ENDED') {
    fields.push({
      name: 'Discount change',
      value: `${event.previous.discountPercent}% → ${game.discountPercent}% | ${formatIDR(event.previous.currentPrice)} → ${formatIDR(game.currentPrice)}`,
      inline: false,
    });
  }
  if (event.type === 'DISCOUNT_ENDED') {
    fields.push({ name: 'Back to original price', value: formatIDR(game.normalPrice), inline: true });
  }

  const reviewText = [
    game.metacriticScore !== undefined ? `Metacritic **${game.metacriticScore}**` : undefined,
    game.reviewPercent !== undefined
      ? `**${game.reviewPercent}% positive** from ${(game.reviewCount ?? 0).toLocaleString('id-ID')} reviews`
      : game.reviewCount
        ? `${game.reviewCount.toLocaleString('id-ID')} Steam reviews`
        : undefined,
  ].filter(Boolean);
  if (reviewText.length > 0) {
    fields.push({ name: 'Quality (Steam)', value: reviewText.join(' • '), inline: false });
  }

  const embed: DiscordEmbed = {
    title: truncate(game.name, 256),
    url: safeSteamUrl(game.url),
    color: COLORS[event.type],
    timestamp,
    fields,
    footer: { text: 'Steam Sale Monitor • Source: official Steam Store' },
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

/** Send at most five embeds per message, with a header on the first message. */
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
    if (offset === 0) message.content = '🎮 **New Steam game discounts!**';
    if (batch.some((event) => shouldPing(event, config))) {
      message.content = `<@&${config.discordRoleId}> ${message.content ?? ''}`.trim();
      message.allowed_mentions = { roles: [config.discordRoleId] };
    }
    messages.push(message);
  }
  return messages;
}

/** Wrapper for a single event, used by tests and single-message callers. */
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
    return `${index + 1}. ${name} — **${game.discountPercent}%** — ${formatIDR(game.currentPrice)} (from ${formatIDR(game.normalPrice)})`;
  });

  const embed: DiscordEmbed = {
    title: `Steam Sale Daily Summary — ${data.dateWib} (WIB)`,
    description:
      lines.length > 0
        ? truncate(lines.join('\n'), 4000)
        : 'No discounts currently match the configured filters.',
    color: 0xf1c40f,
    timestamp,
    fields: [
      { name: 'Discounted games tracked', value: String(data.totalDiscounted), inline: true },
      { name: 'Total games in state', value: String(data.totalTracked), inline: true },
      {
        name: 'Changes in the last 24 hours',
        value: [
          `New discounts: ${data.counts.NEW_DISCOUNT}`,
          `Increased discounts: ${data.counts.DISCOUNT_INCREASED}`,
          `Decreased discounts: ${data.counts.DISCOUNT_DECREASED}`,
          `Price changes: ${data.counts.PRICE_CHANGED}`,
          `Ended discounts: ${data.counts.DISCOUNT_ENDED}`,
        ].join('\n'),
        inline: false,
      },
      { name: 'Source', value: `Steam Store (${data.source})`, inline: true },
      { name: 'Region', value: 'Indonesia (IDR)', inline: true },
    ],
    footer: { text: `Steam Sale Monitor • sent daily at ${String(summaryHour).padStart(2, '0')}.00 WIB` },
  };

  return { username: 'Steam Sale Monitor', embeds: [embed] };
}
