import { validateCatalog } from '../../../src/domain/catalog.ts';
import { isoAtOffset, isoDaysFromT0, makeP4Catalog, type P4ListingSpec } from '../phase-4/catalog.ts';

export const HOUR = 3_600_000;

// F1 Coding with F2's exclusive deadlines. A1 is verified exactly at release.
function free(id: string, daysAgo: number, hoursUntilExpiry?: number): P4ListingSpec {
  return {
    id, providerId: `host-${id}`, mainLimit: `Limit ${id}`,
    supportedVariants: ['standard'],
    offer: {
      verifiedAt: isoDaysFromT0(-daysAgo),
      ...(hoursUntilExpiry ? { expiresAt: isoAtOffset(hoursUntilExpiry * HOUR) } : {}),
    },
  };
}

// Only the isolated Playwright build aliases its catalog loader to this file.
export function f2Catalog() {
  return makeP4Catalog({
    releaseId: 'fixture-phase-5-f2',
    recipes: [{ taskId: 'coding', variants: ['standard', 'max'] }],
    models: [...'ABCDE'].map((id, i) => {
      const variant = id === 'B' ? 'max' : 'standard';
      const listings = id === 'A' ? [free('A1', 0, 1), free('A2', 1, 2)]
        : [free(`${id}1`, i + 1, id === 'E' ? 3 : undefined)];
      listings.push({ id: `${id}-paid`, billingType: 'paid', supportedVariants: [variant] });
      return {
        id, name: `Model ${id}`, supportedVariants: ['standard', 'max'], listings,
        scores: [{ evaluationId: 'eval-coding', value: 50 - i * 10, variant }],
      };
    }),
  });
}

export function loadProductionCatalog() {
  const catalog = f2Catalog();
  const result = validateCatalog(catalog, { production: false });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return { status: 'valid' as const, filePath: 'fixture:phase-5/f2', data: result.data };
}
