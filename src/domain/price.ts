export const CANONICAL_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

/** Compare validated decimal amounts without rounding or treating trailing zeros as significant. */
export function compareDecimals(a: string, b: string): number {
  const [aWhole, aFraction = ''] = a.split('.');
  const [bWhole, bFraction = ''] = b.split('.');
  if (aWhole.length !== bWhole.length) return aWhole.length - bWhole.length;
  if (aWhole !== bWhole) return aWhole < bWhole ? -1 : 1;
  const width = Math.max(aFraction.length, bFraction.length);
  const aTail = aFraction.padEnd(width, '0');
  const bTail = bFraction.padEnd(width, '0');
  if (aTail === bTail) return 0;
  return aTail < bTail ? -1 : 1;
}

/**
 * Convert a documented per-token decimal price to a per-million decimal price.
 * String arithmetic is used so no binary floating-point rounding is introduced.
 */
export function perTokenToPerMillion(value: string): string {
  if (typeof value !== 'string' || !CANONICAL_DECIMAL.test(value)) {
    throw new TypeError('Price must be a non-negative canonical decimal string');
  }

  const [whole, fraction = ''] = value.split('.');
  const digits = `${whole}${fraction}`;
  const decimalIndex = whole.length + 6;

  let resultWhole: string;
  let resultFraction: string;

  if (decimalIndex >= digits.length) {
    resultWhole = digits + '0'.repeat(decimalIndex - digits.length);
    resultFraction = '';
  } else {
    resultWhole = digits.slice(0, decimalIndex);
    resultFraction = digits.slice(decimalIndex);
  }

  resultWhole = resultWhole.replace(/^0+(?=\d)/, '');
  resultFraction = resultFraction.replace(/0+$/, '');

  return resultFraction.length > 0 ? `${resultWhole}.${resultFraction}` : resultWhole;
}
