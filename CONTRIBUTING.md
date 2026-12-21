# Contributing

Thanks for helping improve Steam Sale Monitor. The project is intentionally small: **official Steam Store data → Discord webhook**, with no third-party price aggregators.

## Before you start

```bash
npm ci
npm run check
```

`npm run check` runs the typecheck, unit tests, and build. All three must pass before a pull request can be reviewed.

## Project rules

- Do not add third-party price sources such as SteamDB, IsThereAnyDeal, CheapShark, Epic Games, or similar services.
- Do not add other notification platforms such as Telegram, email, or a web dashboard.
- Never commit webhook URLs, tokens, or other credentials. Use GitHub Secrets or environment variables.
- Add or update unit tests in `src/**/*.test.ts` when notification behavior changes.
- When adding an environment variable, update:
  - `.env.example`,
  - `src/config.ts`,
  - the configuration tables in `README.md`,
  - the `env:` block in `.github/workflows/steam-sale-monitor.yml` if Actions needs the value.
- Keep comments and documentation in clear English.

## AI-Assisted Contributions

Contributors may use AI development tools, including OpenCode, to assist with their contributions.

If you use AI assistance:

- Review and understand every AI-generated change before submitting it.
- Remain responsible for the correctness and security of your submission.
- Test AI-generated code before submitting it; run `npm run check` at minimum.
- Do not submit unverified AI-generated changes.
- Do not expose API keys, credentials, private information, or secrets to AI tools.
- Ensure that your submission complies with this project's [MIT license](LICENSE).

AI tools are treated as assistants, not as authors or maintainers. An AI tool must never be listed as a human contributor.

## Pull request process

1. Fork the repository.
2. Create a focused branch, for example `fix/ended-discount-detection`.
3. Make your change and add tests.
4. Run `npm run check`.
5. Open a pull request describing the problem, the solution, and how you tested it.

## Reporting bugs

Include:

- your Node.js version,
- the incorrect event or notification,
- relevant log output with secrets removed,
- the Steam App ID, if a specific game is involved.

Never include a raw webhook URL in a report.

## Code of conduct

By participating, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
