import { describe, expect, it } from 'vitest';

import { isCurrent } from '../../src/domain/expiry';

// Eval-first contract for Phase 4 (EV4-03, EV4-16): the half-open eligibility interval
// verifiedAt <= now < validUntil, with an ineligible result at the exact cutoff.
describe('domain/expiry isCurrent', () => {
  const verifiedAtMs = 1_000_000;
  const validUntilMs = 2_000_000;

  it('accepts verifiedAt and rejects validUntil at the exact boundaries', () => {
    expect(isCurrent(verifiedAtMs, validUntilMs, verifiedAtMs - 1)).toBe(false);
    expect(isCurrent(verifiedAtMs, validUntilMs, verifiedAtMs)).toBe(true);
    expect(isCurrent(verifiedAtMs, validUntilMs, verifiedAtMs + 1)).toBe(true);
    expect(isCurrent(verifiedAtMs, validUntilMs, validUntilMs - 1)).toBe(true);
    expect(isCurrent(verifiedAtMs, validUntilMs, validUntilMs)).toBe(false);
    expect(isCurrent(verifiedAtMs, validUntilMs, validUntilMs + 1)).toBe(false);
  });

  it('treats empty and inverted intervals as not current', () => {
    expect(isCurrent(1_000_000, 1_000_000, 1_000_000)).toBe(false);
    expect(isCurrent(2_000_000, 1_000_000, 1_500_000)).toBe(false);
  });
});
