import { describe, expect, it } from 'vitest';
import { redactSecrets } from './redact';

describe('redactSecrets', () => {
  it('menghapus URL webhook persis dan pola webhook Discord', () => {
    const url = 'https://discord.com/api/webhooks/123456789000000000/abcDEF-_xyz';
    const message = `Gagal request ke ${url} dan https://discordapp.com/api/webhooks/999/token123`;
    const safe = redactSecrets(message, url);

    expect(safe).not.toContain('abcDEF-_xyz');
    expect(safe).not.toContain('token123');
    expect(safe).toContain('[DISCORD_WEBHOOK_REDACTED]');
  });
});
