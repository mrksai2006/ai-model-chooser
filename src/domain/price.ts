export const CANONICAL_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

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
