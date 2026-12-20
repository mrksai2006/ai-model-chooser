export const DAY_MS = 86_400_000;

/** Editorial review limits from architecture §7.2. */
export const REVIEW_LIMITS_DAYS = {
  freeOffer: 14,
  tokenPrice: 30,
  selfHostAndLicense: 90,
} as const;

/** Half-open eligibility interval: verifiedAt <= now < validUntil. */
export function isCurrent(verifiedAtMs: number, validUntilMs: number, nowMs: number): boolean {
  return verifiedAtMs <= nowMs && nowMs < validUntilMs;
}

export function isCurrentOffer(
  offer: { readonly verifiedAt: string; readonly validUntil: string | null },
  nowMs: number,
): boolean {
  return offer.validUntil !== null &&
    isCurrent(Date.parse(offer.verifiedAt), Date.parse(offer.validUntil), nowMs);
}
