export interface HttpClientOptions {
  timeoutMs: number;
  maxRetries: number;
  retryBaseMs: number;
  minIntervalMs: number;
  maxPerMinute: number;
  onRetry?: (message: string) => void;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  cacheTtlMs?: number;
  cacheKey?: string;
  label?: string;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function isRetriableStatus(status: number): boolean {
  return status === 429 || status === 408 || status >= 500;
}

/** HTTP client dengan timeout, retry exponential backoff, rate limit, dan cache in-memory. */
export class HttpClient {
  private chain: Promise<void> = Promise.resolve();
  private requestTimes: number[] = [];
  private lastRequestAt = 0;
  private readonly cache = new Map<string, { expiresAt: number; text: string }>();

  constructor(private readonly options: HttpClientOptions) {}

  /** Antre slot request agar tidak membanjiri Steam. */
  private async acquireSlot(): Promise<void> {
    const slot = this.chain.then(async () => {
      let now = Date.now();
      this.requestTimes = this.requestTimes.filter((t) => t > now - 60_000);

      if (this.requestTimes.length >= this.options.maxPerMinute) {
        const wait = 60_000 - (now - this.requestTimes[0]) + 25;
        await sleep(Math.max(1, wait));
        now = Date.now();
        this.requestTimes = this.requestTimes.filter((t) => t > now - 60_000);
      }

      const sinceLast = now - this.lastRequestAt;
      if (this.lastRequestAt > 0 && sinceLast < this.options.minIntervalMs) {
        await sleep(this.options.minIntervalMs - sinceLast);
      }

      const at = Date.now();
      this.lastRequestAt = at;
      this.requestTimes.push(at);
    });

    this.chain = slot.catch(() => undefined);
    await slot;
  }

  async requestText(url: string, options: RequestOptions = {}): Promise<string> {
    const ttl = options.cacheTtlMs ?? 0;
    const key = options.cacheKey ?? url;
    if (ttl > 0) {
      const hit = this.cache.get(key);
      if (hit && hit.expiresAt > Date.now()) return hit.text;
      if (hit) this.cache.delete(key);
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= this.options.maxRetries; attempt += 1) {
      let retryDelayMs = 0;
      await this.acquireSlot();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.options.timeoutMs);

      try {
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 SteamSaleMonitor/1.0',
            Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
            ...options.headers,
          },
          signal: controller.signal,
        });

        if (!response.ok) {
          const error = new HttpError(
            response.status,
            `${options.label ?? 'Request'} gagal dengan HTTP ${response.status}`,
          );
          if (!isRetriableStatus(response.status) || attempt === this.options.maxRetries) {
            throw error;
          }
          const backoff = this.options.retryBaseMs * 2 ** (attempt - 1);
          const jitter = Math.floor(Math.random() * Math.min(250, backoff));
          retryDelayMs = Math.min(
            60_000,
            parseRetryAfter(response.headers.get('retry-after')) ?? backoff + jitter,
          );
          this.options.onRetry?.(
            `${options.label ?? 'Request'} HTTP ${response.status}, retry ${attempt}/${this.options.maxRetries} dalam ${retryDelayMs} ms`,
          );
          lastError = error;
        } else {
          const text = await response.text();
          if (ttl > 0) this.cache.set(key, { expiresAt: Date.now() + ttl, text });
          return text;
        }
      } catch (error) {
        const timeout =
          error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
        const retriable = timeout || !(error instanceof HttpError);
        if (!retriable || attempt === this.options.maxRetries) {
          throw error instanceof Error ? error : new Error(String(error));
        }
        const backoff = this.options.retryBaseMs * 2 ** (attempt - 1);
        const jitter = Math.floor(Math.random() * Math.min(250, backoff));
        retryDelayMs = Math.min(60_000, backoff + jitter);
        this.options.onRetry?.(
          `${options.label ?? 'Request'} error (${timeout ? 'timeout' : 'network'}), retry ${attempt}/${this.options.maxRetries} dalam ${retryDelayMs} ms`,
        );
        lastError = error;
      } finally {
        clearTimeout(timer);
      }

      await sleep(retryDelayMs > 0 ? retryDelayMs : this.options.retryBaseMs);
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Request gagal setelah beberapa kali percobaan.');
  }

  async requestJson<T>(url: string, options: RequestOptions = {}): Promise<T> {
    const text = await this.requestText(url, options);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`Respons ${options.label ?? 'server'} bukan JSON yang valid.`);
    }
  }
}
