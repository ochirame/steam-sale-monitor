/** Parse a whole Rupiah value from a Steam price string, e.g. "Rp&nbsp;199.000". */
export function parsePriceIdr(input: unknown): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.round(input) : null;
  }
  if (typeof input !== 'string') return null;

  const decoded = decodeHtmlEntities(input)
    .replace(/[\u00a0\u202f]/g, ' ')
    .trim();
  if (/^(free|gratis|gratis dimainkan|free to play)$/i.test(decoded)) return 0;

  const match = decoded.match(/Rp\.?\s*([\d.,]+)/i) ?? decoded.match(/([\d.,]+)/);
  if (!match) return null;

  // Steam uses a dot as the thousands separator for IDR.
  const normalized = match[1].replace(/\./g, '').replace(/,/g, '');
  if (!/^\d+$/.test(normalized)) return null;

  const value = Number(normalized);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function formatIDR(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    semicolon: ';',
  };

  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, entity: string) => {
    if (/^#x/i.test(entity)) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (/^#\d+$/.test(entity)) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return named[entity.toLowerCase()] ?? whole;
  });
}

export function stripTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
