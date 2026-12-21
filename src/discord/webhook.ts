import type { AppConfig } from '../config';
import type { DiscordMessage } from './embed';
import { sleep } from '../utils/http';
import type { Logger } from '../utils/logger';
import { redactSecrets } from '../utils/redact';

const WEBHOOK_PATTERN =
  /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/i;

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

/** Sends messages directly to the Discord incoming webhook. The URL is never logged. */
export class DiscordWebhook {
  constructor(
    private readonly config: AppConfig,
    private readonly logger: Logger,
  ) {}

  private assertUrl(): void {
    if (!WEBHOOK_PATTERN.test(this.config.webhookUrl)) {
      throw new Error('DISCORD_WEBHOOK_URL is not configured or is invalid.');
    }
  }

  async send(message: DiscordMessage): Promise<void> {
    this.assertUrl();

    for (let attempt = 1; attempt <= this.config.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(this.config.requestTimeoutMs, 15_000));
      try {
        const response = await fetch(this.config.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(message),
          signal: controller.signal,
        });

        if (response.ok) return;

        const retriable = response.status === 429 || response.status >= 500;
        if (!retriable || attempt === this.config.maxRetries) {
          throw new Error(`Discord webhook rejected the message (HTTP ${response.status}).`);
        }
        const backoff = this.config.retryBaseMs * 2 ** (attempt - 1);
        const delay = Math.min(60_000, parseRetryAfter(response.headers.get('retry-after')) ?? backoff);
        this.logger.warn(`Discord rate limit or server error (HTTP ${response.status}), retrying in ${delay} ms.`);
        await sleep(delay);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('Discord webhook rejected the message')) {
          throw error;
        }
        const timeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
        if (attempt === this.config.maxRetries) {
          throw new Error(
            `Failed to send Discord notification (${timeout ? 'timeout' : redactSecrets(error, this.config.webhookUrl)}).`,
          );
        }
        const delay = this.config.retryBaseMs * 2 ** (attempt - 1);
        this.logger.warn(`Failed to reach Discord (${timeout ? 'timeout' : 'network'}), retrying in ${delay} ms.`);
        await sleep(delay);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  async sendAll(messages: DiscordMessage[]): Promise<void> {
    for (let index = 0; index < messages.length; index += 1) {
      await this.send(messages[index]);
      if (index < messages.length - 1) await sleep(300);
    }
  }

  /** Plain-text message for Steam outage and recovery alerts. */
  async sendText(content: string): Promise<void> {
    await this.send({ username: 'Steam Sale Monitor', content, embeds: [] });
  }
}
