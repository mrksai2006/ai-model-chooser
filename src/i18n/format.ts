const numberFormatter = new Intl.NumberFormat('en');

/** Display a verified numeric value, or an em dash when the value is unknown. */
export function formatUnknownNumber(value: number | null): string {
  return value === null ? '—' : numberFormatter.format(value);
}

/** Display the explicit training policy vocabulary used by listings. */
export function formatTrainingPolicy(value: 'yes' | 'no' | 'unknown'): string {
  if (value === 'yes') return 'Yes';
  if (value === 'no') return 'No';
  return 'Unknown';
}
