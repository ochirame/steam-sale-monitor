# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| `main` | Yes |
| Earlier snapshots | No |

Security fixes are applied to the default branch first. Forks are responsible for applying updates to their own copies.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's **Security → Report a vulnerability** flow on this repository. Include the affected file or component, steps to reproduce, and the potential impact.

Do not open a public issue for a security vulnerability, and do not include:

- Discord webhook URLs or tokens,
- GitHub tokens,
- private server or account information,
- real credentials used with an AI tool.

The maintainer will review the report and follow up through the private advisory thread.

## Scope and expectations

This project reads data only from official Steam Store endpoints and sends notifications through a Discord incoming webhook. It does not store account credentials. `state.json` contains public Steam data, notification history, and cache entries; it should never contain secrets.

Webhook URLs are read from `DISCORD_WEBHOOK_URL` and redacted from logs and error messages. Keep the webhook URL in GitHub Secrets or a local `.env` file, never in source control.

If a webhook URL is exposed, revoke it in Discord and create a replacement immediately.
