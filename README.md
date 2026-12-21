# Steam Sale Monitor

[![Node.js](https://img.shields.io/badge/node-%3E%3D18.17-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6)](https://www.typescriptlang.org/)
[![Source](https://img.shields.io/badge/source-Steam%20Store-1a9fff)](https://store.steampowered.com/)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A lightweight monitor for **official Steam Store discounts** in Indonesia (IDR, Indonesian locale). It sends notifications directly to a **Discord incoming webhook** through GitHub Actions.

Fork the repository, add a webhook URL, and let it run every 30 minutes. It works well for personal use without giving up maintainability.

## Contents

- [Why this project](#why-this-project)
- [Data sources](#data-sources)
- [Features](#features)
- [How it works](#how-it-works)
- [Fork and use it](#fork-and-use-it)
- [Local development](#local-development)
- [Configuration](#configuration)
- [Reliability and security](#reliability-and-security)
- [Architecture](#architecture)
- [Tests](#tests)
- [Non-goals](#non-goals)
- [Community files](#community-files)
- [AI-assisted development](#ai-assisted-development)
- [Acknowledgements](#acknowledgements)
- [Contributing](#contributing)
- [License](#license)

## Why this project

- **Official data only.** No SteamDB, IsThereAnyDeal, CheapShark, Epic Games, or other aggregators.
- **No notification spam.** Alerts are sent only when a price or discount actually changes and the signature has not been notified before.
- **Fork-friendly.** Credentials stay in GitHub Secrets; `.env.example` contains no real credentials.
- **State-based.** Deduplication and history live in `state.json`, which the workflow commits automatically.
- **Configurable without code changes.** Discount thresholds, price ranges, whitelist, role mentions, and review filters are all environment-driven.

> Steam storefront endpoints are not a stable public API. The client validates responses, applies timeouts and exponential backoff, handles HTTP 429 with `Retry-After`, rate-limits requests, and caches responses.

## Data sources

All requests go to `store.steampowered.com`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/featuredcategories/?cc=id&l=indonesian` | Primary discounted-games list |
| `GET /search/?specials=1&cc=id` | Fallback when the primary endpoint is empty or unavailable |
| `GET /api/appdetails/?appids={APPID}&cc=id&l=indonesian` | Validates `type: game`, plus name, image, Metacritic score, and review count |
| `GET /appreviews/{APPID}?json=1` | Positive review percentage; only called when review filtering is enabled |

## Features

- Collects game name, App ID, image, original price, current price, discount percentage, and official Steam URL.
- Detects new discounts, increased or decreased discounts, price changes, and ended discounts.
- Deduplicates alerts using App ID plus a price/discount signature.
- Stores history in `state.json` and commits state changes through GitHub Actions.
- Filters by minimum discount, minimum and maximum IDR price, review score, review count, and Metacritic score.
- Supports a keyword whitelist: matching games bypass the global discount threshold and trigger a role mention.
- Sends up to five Discord embeds per message with a group header and Steam buttons.
- Sends a daily summary once per day at a configurable hour in WIB (UTC+7).
- Warns when Steam fails for three consecutive runs and notifies when it recovers.
- Validates JSON, skips invalid prices, and cancels a run entirely when the Steam data looks unreliable.

## How it works

1. Read `state.json`.
2. Fetch and validate discounted games from Steam.
3. Validate up to 25 App IDs through `appdetails` (cached for 12 hours).
4. Compare the latest snapshot with the previous state using App ID as the unique key.
5. Send only new events, then write `state.json` if anything changed.

| Event | Trigger |
| --- | --- |
| New discount | App ID is new or has returned to a discounted state |
| Discount increased | Discount percentage went up |
| Discount decreased | Discount percentage went down |
| Price changed | Price changed but the percentage stayed the same |
| Discount ended | Game was absent for two consecutive runs |
| Daily summary | Once per day at the configured WIB hour |
| Health alert | Three consecutive Steam failures, or recovery |

The first run is a **baseline** and does not send notifications for discounts that were already active.

## Fork and use it

### 1. Fork and clone

Click **Fork**, then clone your copy:

```bash
git clone https://github.com/<USER>/steam-sale-monitor.git
cd steam-sale-monitor
npm ci
```

### 2. Reset the state (recommended)

The upstream `state.json` contains a baseline from the original repository. To start with your own baseline, replace it with:

```json
{
  "version": 1,
  "initialized": false,
  "games": {},
  "notifications": {
    "lastNotified": {},
    "history": []
  },
  "dailySummary": {},
  "health": {
    "consecutiveFailures": 0
  },
  "cache": {}
}
```

Then commit it:

```bash
git add state.json
git commit -m "chore: reset state for fork"
git push
```

### 3. Add GitHub Secrets

Go to **Settings → Secrets and variables → Actions → Secrets → New repository secret**.

| Secret | Required | Example | Description |
| --- | --- | --- | --- |
| `DISCORD_WEBHOOK_URL` | Yes | `https://discord.com/api/webhooks/...` | Discord webhook destination |
| `MIN_DISCOUNT_PERCENT` | No | `20` | Minimum discount. Defaults to `1` when empty |
| `MAX_PRICE_IDR` | No | `150000` | Maximum discounted price. `0` means no limit |

### 4. Add repository variables (optional)

Go to **Settings → Secrets and variables → Actions → Variables → New repository variable**.

| Variable | Default | Description |
| --- | --- | --- |
| `MIN_PRICE_IDR` | `0` | Minimum discounted price |
| `WHITELIST_KEYWORDS` | empty | Comma-separated keywords, e.g. `hades,elden ring` |
| `PING_DISCOUNT_PERCENT` | `80` | Mention the role at or above this discount. `0` disables it |
| `ROLE_ID_DISCOUNT` | empty | Discord role ID to mention |
| `MIN_REVIEW_PERCENT` | `0` | Minimum positive review percentage. `0` disables it |
| `MIN_REVIEW_COUNT` | `20000` | Evaluate the review percentage only at or above this review count |
| `MIN_METACRITIC` | `0` | Minimum Metacritic score. `0` disables it |
| `ALLOW_UNRATED` | `true` | Allow games without review data |

Empty variables use the defaults above.

### 5. Enable and run the workflow

1. Open the **Actions** tab and enable workflows if prompted.
2. Under **Settings → Actions → General → Workflow permissions**, select **Read and write permissions** so the state commit can be pushed.
3. Test manually with **Actions → Steam Sale Monitor → Run workflow**.
4. The schedule runs every 30 minutes. GitHub Actions cron uses **UTC** and only runs on the default branch.

The workflow declares `permissions: contents: write` and uses a concurrency group to prevent overlapping runs.

## Local development

Node.js **18.17+** is required; Node.js 20 LTS is recommended.

```bash
npm ci
cp .env.example .env
# Set DISCORD_WEBHOOK_URL in .env
npm run build
npm run monitor
```

Other useful commands:

```bash
npm run dev        # run once from TypeScript
npm run dev:loop   # run every MONITOR_INTERVAL_MINUTES minutes
npm run check      # typecheck + unit tests + build
```

### Creating a Discord webhook

1. In Discord, open **Server Settings → Integrations → Webhooks → New Webhook**.
2. Name it, select a channel, and copy the webhook URL.
3. Store it as the `DISCORD_WEBHOOK_URL` secret on GitHub, or in `.env` for local use.
4. Never commit the webhook URL. The logger redacts it from logs and error messages.

Expected format: `https://discord.com/api/webhooks/<id>/<token>`.

To mention a role, right-click the role in Discord, choose **Copy Role ID**, and set `ROLE_ID_DISCOUNT`.

## Configuration

### Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `STEAM_COUNTRY_CODE` | `id` | Steam region |
| `STEAM_LANGUAGE` | `indonesian` | Steam language |
| `STEAM_CURRENCY` | `IDR` | Accepted currency |
| `MONITOR_INTERVAL_MINUTES` | `30` | Interval for `dev:loop` |
| `MISSED_RUNS_BEFORE_ENDED` | `2` | Runs without an appearance before a discount is considered ended |
| `VALIDATE_WITH_APPDETAILS` | `true` | Validate product type through `appdetails` |
| `APPDETAILS_VALIDATION_LIMIT` | `25` | Maximum `appdetails` validations per run |
| `ENABLE_DAILY_SUMMARY` | `true` | Enable the daily summary |
| `DAILY_SUMMARY_HOUR_WIB` | `9` | Daily summary hour in WIB |
| `STEAM_REQUEST_TIMEOUT_MS` | `15000` | Per-request timeout |
| `STEAM_MAX_RETRIES` | `3` | Maximum attempts |
| `STEAM_RETRY_BASE_MS` | `500` | Initial backoff delay |
| `STEAM_MIN_REQUEST_INTERVAL_MS` | `700` | Minimum gap between requests |
| `STEAM_MAX_REQUESTS_PER_MINUTE` | `80` | Steam request limit per minute |
| `STEAM_CACHE_TTL_MINUTES` | `10` | Storefront cache TTL |
| `APPDETAILS_CACHE_TTL_MINUTES` | `720` | `appdetails` / `appreviews` cache TTL |
| `STATE_FILE` | `state.json` | State file path |
| `MAX_HISTORY_ENTRIES` | `500` | Maximum history entries |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, or `error` |

Filter variables use the same names as in the GitHub tables above.

### Example personal configuration

```env
MIN_DISCOUNT_PERCENT=20
MIN_PRICE_IDR=10000
MAX_PRICE_IDR=1000000
WHITELIST_KEYWORDS=hades,elden ring,stardew
PING_DISCOUNT_PERCENT=75
ROLE_ID_DISCOUNT=123456789012345678
MIN_REVIEW_PERCENT=80
MIN_REVIEW_COUNT=1000
MIN_METACRITIC=70
ALLOW_UNRATED=false
```

This skips discounts below 20%, except for whitelisted titles, requires a discounted price between Rp10,000 and Rp1,000,000, rejects games below 80% positive reviews or a Metacritic score of 70, and mentions the role for discounts of 75% or more.

## Reliability and security

- Webhook URLs are read from the environment and redacted from logs and errors.
- No tokens are stored in the repository. `state.json` contains only public Steam data, history, and cache entries.
- `.env` is ignored by Git; `.env.example` contains placeholders only.
- Steam requests are rate-limited, cached, and retried with backoff and `Retry-After`.
- Invalid prices are discarded rather than treated as zero.
- A run is cancelled without notifications or state changes when all sources fail or the result size drops sharply.
- A missing game is considered "ended" only after two runs, avoiding false alerts during Steam outages.
- `state.json` is written atomically. If it is corrupted, a `.corrupt-*` backup is created and a fresh state is used.

## Architecture

```text
src/
├── config.ts              # Environment parsing and validation
├── types.ts               # Shared types
├── detector.ts            # Pure change-detection functions
├── tracker.ts             # Snapshot application, deduplication, history
├── storage.ts             # Atomic state.json read/write and backups
├── index.ts               # Orchestration, daily summary, health alerts
├── steam/
│   ├── client.ts          # Steam Store endpoint client
│   ├── parser.ts          # JSON validation and specials HTML parser
│   └── validation.ts      # Snapshot and image URL validation
├── discord/
│   ├── embed.ts           # Embed builder, batching, role mentions, IDR formatting
│   └── webhook.ts         # Webhook delivery with retry
└── utils/
    ├── http.ts            # Timeout, backoff, 429 handling, rate limit, cache
    ├── keywords.ts        # Whitelist normalization and matching
    ├── logger.ts          # Logger with secret redaction
    ├── money.ts           # IDR parsing and formatting
    └── redact.ts          # Secret redaction helpers
```

Flow: `SteamClient → validation/filtering → detector → tracker → embed builder → DiscordWebhook → Storage`.

## Tests

```bash
npm test
# or
npm run check
```

Coverage includes discount detection, price and whitelist filters, notification deduplication, Steam JSON/HTML parsing, embed batching, role mentions, and secret redaction.

## Non-goals

This project intentionally stays focused. It does not include:

- a web dashboard,
- Telegram or other notification platforms,
- Epic Games or other stores,
- third-party price aggregators,
- notifications when no valid data has changed.

## Community files

- [CHANGELOG.md](CHANGELOG.md)
- [SECURITY.md](SECURITY.md)
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)

## AI-assisted development

AI-assisted development tools, including OpenCode, were used to support parts of the development and documentation process. All generated or suggested contributions are subject to human review and verification.

## Acknowledgements

- [OpenCode](https://opencode.ai/) — AI-assisted development tool used during implementation and documentation work.
- [Steam](https://store.steampowered.com/) — source platform for the storefront data monitored by this project.
- [Discord](https://discord.com/) — notification platform used through incoming webhooks.
- [Node.js](https://nodejs.org/), [TypeScript](https://www.typescriptlang.org/), and [Vitest](https://vitest.dev/) — development and testing tooling.

These references identify tools and platforms used by the project. They do not imply any official partnership, endorsement, sponsorship, or affiliation.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
