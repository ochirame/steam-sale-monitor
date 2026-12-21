# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- English documentation, community files, issue templates, and a pull request template.
- English inline comments, logs, error messages, and Discord notification text.
- Transparent acknowledgement of AI-assisted development and an AI contribution policy.

## [1.0.0] - 2026-12-21

### Added

- Steam Store monitoring for Indonesia using IDR and the Indonesian locale.
- Discord incoming webhook notifications with rich embeds, Steam thumbnails, and store buttons.
- Detection of new discounts, increased or decreased discounts, price changes, and ended discounts.
- Deduplication and notification history persisted in `state.json`.
- GitHub Actions workflow with a 30-minute schedule, manual dispatch, and automatic state commits.
- Minimum discount and maximum price filters.
- Minimum price, keyword whitelist, role mention, and review quality filters using official Steam data.
- Up to five embeds per message with a group header.
- Consecutive failure alerts after three failed Steam checks and a recovery notice.
- Daily summary at a configurable hour in WIB (UTC+7).
- Request timeouts, exponential backoff, HTTP 429 handling, rate limiting, caching, and JSON validation.

[Unreleased]: https://github.com/ochirame/steam-sale-monitor/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/ochirame/steam-sale-monitor/releases/tag/v1.0.0
