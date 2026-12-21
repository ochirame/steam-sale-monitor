export function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
}

/** Whitelist dicocokkan kata kunci (bukan exact match), mis. "hades" cocok dengan "Hades II". */
export function isWhitelisted(name: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const normalized = normalizeText(name);
  return keywords.some((keyword) => {
    const key = normalizeText(keyword).trim();
    return key.length > 0 && normalized.includes(key);
  });
}
