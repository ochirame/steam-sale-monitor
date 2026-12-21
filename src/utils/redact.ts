const DISCORD_WEBHOOK_PATTERN = /https?:\/\/(?:[a-z0-9-]+\.)?discord(?:app)?\.com\/api\/webhooks\/[^\s"'<>]+/gi;

/** Pastikan URL webhook/token tidak pernah masuk ke log atau pesan error. */
export function redactSecrets(input: unknown, webhookUrl?: string): string {
  let text = input instanceof Error ? `${input.name}: ${input.message}` : String(input);

  if (webhookUrl) {
    text = text.split(webhookUrl).join('[DISCORD_WEBHOOK_REDACTED]');
  }
  text = text.replace(DISCORD_WEBHOOK_PATTERN, '[DISCORD_WEBHOOK_REDACTED]');
  return text;
}
