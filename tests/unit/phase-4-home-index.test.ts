import { describe, expect, it } from 'vitest';

import { buildHomeIndex, type HomeIndex } from '../../src/build/home-index';
import { validateCatalog } from '../../src/domain/catalog';
import {
  isoAtOffset,
  isoDaysFromT0,
  makeP4Catalog,
  P4_EVALUATED_AT,
  P4_T0,
  type P4CatalogSpec,
} from '../fixtures/phase-4/catalog';

// Eval-first contract for Phase 4 (EV4-01..04, EV4-10, EV4-11, EV4-16..19, EV4-21..29):
// buildHomeIndex(catalog) serializes the architecture HomeIndex contract using Release.asOf.
const TASKS = ['writing-resume', 'coding', 'reasoning-study', 'chat', 'vision'] as const;
type ViewAccess = 'free' | 'open' | 'paid';
const VIEW_ACCESSES: readonly ViewAccess[] = ['free', 'open', 'paid'];

function buildIndex(spec: P4CatalogSpec): HomeIndex {
  const catalog = makeP4Catalog(spec);
  const validation = validateCatalog(catalog, { production: false });
  if (!validation.ok) {
    throw new Error(`invalid Phase 4 fixture: ${JSON.stringify(validation.issues, null, 2)}`);
  }
  return buildHomeIndex(validation.data);
}

function viewModelIds(index: HomeIndex, taskId: string, access: ViewAccess): string[] {
  return index.views[taskId][access].map((entry) => entry.modelId);
}

function entryFor(
  index: HomeIndex,
  taskId: string,
  access: ViewAccess,
  modelId: string,
): HomeIndex['views'][string][ViewAccess][number] {
  const entry = index.views[taskId][access].find((candidate) => candidate.modelId === modelId);
  if (!entry) throw new Error(`missing ${modelId} in ${taskId}/${access}`);
  return entry;
}

function reasonFor(
  index: HomeIndex,
  entry: HomeIndex['views'][string][ViewAccess][number],
): HomeIndex['reasons'][string] {
  const reason = index.reasons[entry.whyId];
  if (!reason) throw new Error(`missing reason ${entry.whyId}`);
  return reason;
}

function excludedCount(
  index: HomeIndex,
  taskId: string,
  access: ViewAccess,
  reason: string,
): number {
  return index.exclusions[taskId][access][reason] ?? 0;
}

function totalExcluded(index: HomeIndex, taskId: string, access: ViewAccess): number {
  return Object.values(index.exclusions[taskId][access]).reduce((sum, count) => sum + count, 0);
}

function expectClose(actual: number | null, expected: number): void {
  if (actual === null) throw new Error('expected a numeric position');
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9);
}

describe('Phase 4 HomeIndex eligibility and views', () => {
  it('generates all 15 task/view lists and leaves a task without a recipe empty (EV4-09, EV4-18)', () => {
    const index = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-a',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-a-free' }],
        },
      ],
    });

    expect(index.releaseId).toBe('release-2026-01-05');
    expect(index.asOf).toBe(P4_T0);
    expect(index.methodologyVersion).toBe('1.0.0');

    for (const taskId of TASKS) {
      expect(Object.keys(index.views[taskId]).sort()).toEqual(['free', 'open', 'paid']);
      for (const access of VIEW_ACCESSES) {
        expect(Array.isArray(index.views[taskId][access])).toBe(true);
        expect(index.exclusions[taskId][access]).toBeDefined();
        if (taskId !== 'coding') {
          expect(index.views[taskId][access]).toEqual([]);
        }
      }
    }

    expect(viewModelIds(index, 'coding', 'free')).toEqual(['model-a']);
  });

  it('keeps one fixed reference group across views and excludes stale or mismatched routes (EV4-10)', () => {
    const index = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-a',
          scores: [{ evaluationId: 'eval-coding', value: 90 }],
          listings: [
            { id: 'listing-a-free', billingType: 'free' },
            { id: 'listing-a-paid', billingType: 'paid', accessMethod: 'api' },
          ],
        },
        {
          id: 'model-b',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-b-free', billingType: 'free' }],
        },
        {
          id: 'model-c',
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [{ id: 'listing-c-paid', billingType: 'paid', accessMethod: 'api' }],
        },
        {
          id: 'model-d',
          scores: [{ evaluationId: 'eval-coding', value: 60 }],
          listings: [
            {
              id: 'listing-d-free',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-2),
                expiresAt: isoDaysFromT0(-1),
              },
            },
          ],
        },
        {
          id: 'model-e',
          scores: [{ evaluationId: 'eval-coding', value: 50 }],
          listings: [{ id: 'listing-e-free', billingType: 'free' }],
        },
      ],
    });

    // Free: A, B, E. The reference group is A/B/C/E (N=4); C is paid-only and D has no
    // current route in any view, so neither can change the remaining positions.
    expect(viewModelIds(index, 'coding', 'free')).toEqual(['model-a', 'model-b', 'model-e']);
    expect(entryFor(index, 'coding', 'free', 'model-a').listingIds).toEqual(['listing-a-free']);
    expect(entryFor(index, 'coding', 'free', 'model-b').listingIds).toEqual(['listing-b-free']);
    expect(entryFor(index, 'coding', 'free', 'model-e').listingIds).toEqual(['listing-e-free']);
    expect(excludedCount(index, 'coding', 'free', 'no_matching_access')).toBe(1);
    expect(excludedCount(index, 'coding', 'free', 'expired_offer')).toBe(1);
    expect(totalExcluded(index, 'coding', 'free')).toBe(2);

    // Paid: A and C, in fixed reference-group order.
    expect(viewModelIds(index, 'coding', 'paid')).toEqual(['model-a', 'model-c']);
    expect(entryFor(index, 'coding', 'paid', 'model-a').listingIds).toEqual(['listing-a-paid']);
    expect(entryFor(index, 'coding', 'paid', 'model-c').listingIds).toEqual(['listing-c-paid']);
    expect(excludedCount(index, 'coding', 'paid', 'no_matching_access')).toBe(2);
    expect(excludedCount(index, 'coding', 'paid', 'expired_offer')).toBe(1);
    expect(totalExcluded(index, 'coding', 'paid')).toBe(3);

    // Open: nobody has a self-host route. D stays expired; A/B/C/E have no matching route.
    expect(viewModelIds(index, 'coding', 'open')).toEqual([]);
    expect(excludedCount(index, 'coding', 'open', 'no_matching_access')).toBe(4);
    expect(excludedCount(index, 'coding', 'open', 'expired_offer')).toBe(1);
    expect(totalExcluded(index, 'coding', 'open')).toBe(5);

    // Fixed positions prove the reference group (A, B, C, E) was not rebuilt per view.
    const aFree = reasonFor(index, entryFor(index, 'coding', 'free', 'model-a'));
    const aPaid = reasonFor(index, entryFor(index, 'coding', 'paid', 'model-a'));
    const bFree = reasonFor(index, entryFor(index, 'coding', 'free', 'model-b'));
    const cPaid = reasonFor(index, entryFor(index, 'coding', 'paid', 'model-c'));
    expectClose(aFree.contributions[0].position, 1);
    expectClose(aPaid.contributions[0].position, 1);
    expectClose(bFree.contributions[0].position, 2 / 3);
    expectClose(cPaid.contributions[0].position, 1 / 3);
    expect(aFree.contributions[0].weight).toBe(100);

    // D's expired listing is not serialized as a current route.
    expect(index.listings['listing-d-free']).toBeUndefined();
  });

  it('returns every qualifying candidate including reserves and counts zero through five (EV4-09, EV4-29)', () => {
    const values = [90, 80, 70, 60, 50];
    const ids = ['model-a', 'model-b', 'model-c', 'model-d', 'model-e'];

    for (let count = 0; count <= 4; count += 1) {
      const index = buildIndex({
        recipes: [{ taskId: 'coding' }],
        models: ids.slice(0, count).map((id, position) => ({
          id,
          scores: [{ evaluationId: 'eval-coding', value: values[position] }],
          listings: [{ id: `listing-${id}-free`, billingType: 'free' }],
        })),
      });
      expect(viewModelIds(index, 'coding', 'free')).toEqual(ids.slice(0, count));
      expect(totalExcluded(index, 'coding', 'free')).toBe(0);
    }

    const five = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        ...ids.map((id, position) => ({
          id,
          scores: [{ evaluationId: 'eval-coding', value: values[position] }],
          listings: [{ id: `listing-${id}-free`, billingType: 'free' as const }],
        })),
        {
          id: 'model-f',
          scores: [{ evaluationId: 'eval-coding', value: 10 }],
          listings: [
            {
              id: 'listing-f-free',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-3),
                expiresAt: isoDaysFromT0(-2),
              },
            },
          ],
        },
      ],
    });
    expect(viewModelIds(five, 'coding', 'free')).toEqual(ids);
    expect(viewModelIds(five, 'coding', 'free')).toContain('model-d');
    expect(viewModelIds(five, 'coding', 'free')).toContain('model-e');
    expect(totalExcluded(five, 'coding', 'free')).toBe(1);
    expect(excludedCount(five, 'coding', 'free', 'expired_offer')).toBe(1);

    const tied = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        { id: 'model-e', scores: [{ evaluationId: 'eval-coding', value: 70 }], listings: [{ id: 'listing-e-free' }] },
        { id: 'model-c', scores: [{ evaluationId: 'eval-coding', value: 90 }], listings: [{ id: 'listing-c-free' }] },
        { id: 'model-a', scores: [{ evaluationId: 'eval-coding', value: 90 }], listings: [{ id: 'listing-a-free' }] },
        { id: 'model-d', scores: [{ evaluationId: 'eval-coding', value: 80 }], listings: [{ id: 'listing-d-free' }] },
        { id: 'model-b', scores: [{ evaluationId: 'eval-coding', value: 90 }], listings: [{ id: 'listing-b-free' }] },
      ],
    });
    expect(viewModelIds(tied, 'coding', 'free')).toEqual([
      'model-a',
      'model-b',
      'model-c',
      'model-d',
      'model-e',
    ]);
    expect(totalExcluded(tied, 'coding', 'free')).toBe(0);
  });

  it('filters listings before recency and stable-ID preference (EV4-04, EV4-16, EV4-31)', () => {
    const index = buildIndex({
      recipes: [{ taskId: 'coding' }],
      providers: {
        'provider-free': { name: 'Same Host Name', freeProvider: true },
        'provider-second': { name: 'Same Host Name', freeProvider: true },
      },
      models: [
        {
          id: 'model-a',
          scores: [{ evaluationId: 'eval-coding', value: 90 }],
          listings: [
            {
              id: 'listing-a-new-expired',
              billingType: 'free',
              offer: {
                verifiedAt: isoAtOffset(-60 * 60 * 1000),
                expiresAt: isoAtOffset(-30 * 60 * 1000),
              },
            },
            {
              id: 'listing-a-retiring',
              billingType: 'free',
              status: 'retiring',
              offer: { verifiedAt: isoAtOffset(-2 * 60 * 60 * 1000) },
            },
            {
              id: 'listing-a-cutoff',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-4),
                expiresAt: P4_T0,
              },
            },
            {
              id: 'listing-a-0tie',
              billingType: 'free',
              providerId: 'provider-free',
              offer: { verifiedAt: isoDaysFromT0(-3) },
            },
            {
              id: 'listing-a-old',
              billingType: 'free',
              providerId: 'provider-second',
              offer: { verifiedAt: isoDaysFromT0(-3) },
            },
            {
              id: 'listing-a-just-current',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-5),
                expiresAt: isoAtOffset(1),
              },
            },
          ],
        },
        {
          id: 'model-b',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-b-free', billingType: 'free' }],
        },
      ],
    });

    expect(viewModelIds(index, 'coding', 'free')).toEqual(['model-a', 'model-b']);
    const modelA = entryFor(index, 'coding', 'free', 'model-a');
    expect(modelA.listingIds).toEqual([
      'listing-a-0tie',
      'listing-a-old',
      'listing-a-just-current',
    ]);
    expect(index.listings['listing-a-just-current'].validUntil).toBe(isoAtOffset(1));
    expect(index.listings['listing-b-free'].validUntil).toBe(isoDaysFromT0(14));
    expect(index.listings['listing-a-new-expired']).toBeUndefined();
    expect(index.listings['listing-a-retiring']).toBeUndefined();
    expect(index.listings['listing-a-cutoff']).toBeUndefined();
  });

  it('enforces task tags, missing task evidence, and variant compatibility (EV4-02, EV4-17)', () => {
    const tagIndex = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-a',
          taskTags: ['chat'],
          scores: [{ evaluationId: 'eval-coding', value: 95 }],
          listings: [{ id: 'listing-a-free' }],
        },
        {
          id: 'model-b',
          taskTags: ['coding'],
          listings: [{ id: 'listing-b-free' }],
        },
        {
          id: 'model-c',
          taskTags: ['coding'],
          scores: [{ evaluationId: 'eval-coding', value: 50 }],
          listings: [{ id: 'listing-c-free' }],
        },
      ],
    });
    expect(viewModelIds(tagIndex, 'coding', 'free')).toEqual(['model-c']);
    expect(excludedCount(tagIndex, 'coding', 'free', 'task_tag_missing')).toBe(1);
    expect(excludedCount(tagIndex, 'coding', 'free', 'no_task_evidence')).toBe(1);
    expect(totalExcluded(tagIndex, 'coding', 'free')).toBe(2);

    const variantIndex = buildIndex({
      recipes: [
        {
          taskId: 'coding',
          evaluationIds: ['eval-coding'],
          variants: ['standard', 'max'],
          weights: { 'eval-coding': 100 },
        },
      ],
      models: [
        {
          id: 'model-a',
          supportedVariants: ['standard', 'max'],
          scores: [{ evaluationId: 'eval-coding', value: 90, variant: 'max' }],
          listings: [
            {
              id: 'listing-a-free',
              billingType: 'free',
              supportedVariants: ['standard'],
            },
            {
              id: 'listing-a-paid',
              billingType: 'paid',
              accessMethod: 'api',
              supportedVariants: ['max'],
            },
          ],
        },
        {
          id: 'model-b',
          supportedVariants: ['standard'],
          scores: [{ evaluationId: 'eval-coding', value: 80, variant: 'standard' }],
          listings: [
            {
              id: 'listing-b-free',
              billingType: 'free',
              supportedVariants: ['standard'],
            },
          ],
        },
      ],
    });

    expect(viewModelIds(variantIndex, 'coding', 'free')).toEqual(['model-b']);
    expect(excludedCount(variantIndex, 'coding', 'free', 'variant_unavailable')).toBe(1);
    expect(totalExcluded(variantIndex, 'coding', 'free')).toBe(1);

    expect(viewModelIds(variantIndex, 'coding', 'paid')).toEqual(['model-a']);
    expect(entryFor(variantIndex, 'coding', 'paid', 'model-a').listingIds).toEqual([
      'listing-a-paid',
    ]);
    expect(excludedCount(variantIndex, 'coding', 'paid', 'no_matching_access')).toBe(1);
    expect(totalExcluded(variantIndex, 'coding', 'paid')).toBe(1);
    const paidReason = reasonFor(variantIndex, entryFor(variantIndex, 'coding', 'paid', 'model-a'));
    expect(paidReason.contributions[0].variant).toBe('max');
    expect(paidReason.contributions[0].scoreId).toBe('score-model-a-eval-coding-max');
  });

  it('requires recipe capabilities on the same listing (EV4-23)', () => {
    const index = buildIndex({
      recipes: [
        {
          taskId: 'vision',
          requiredCapabilities: ['vision'],
          evaluationIds: ['eval-vision'],
        },
      ],
      models: [
        {
          id: 'model-a',
          scores: [{ evaluationId: 'eval-vision', value: 90 }],
          listings: [
            {
              id: 'listing-a-free',
              billingType: 'free',
              capabilities: ['reasoning'],
            },
            {
              id: 'listing-a-paid',
              billingType: 'paid',
              accessMethod: 'api',
              capabilities: ['vision'],
            },
          ],
        },
        {
          id: 'model-b',
          capabilities: ['image-generation'],
          scores: [{ evaluationId: 'eval-vision', value: 95 }],
          listings: [
            {
              id: 'listing-b-free',
              billingType: 'free',
              capabilities: ['image-generation'],
            },
          ],
        },
        {
          id: 'model-c',
          scores: [{ evaluationId: 'eval-vision', value: 50 }],
          listings: [
            {
              id: 'listing-c-free',
              billingType: 'free',
              capabilities: ['vision'],
            },
          ],
        },
      ],
    });

    expect(viewModelIds(index, 'vision', 'free')).toEqual(['model-c']);
    expect(entryFor(index, 'vision', 'free', 'model-c').listingIds).toEqual([
      'listing-c-free',
    ]);
    expect(excludedCount(index, 'vision', 'free', 'capability_missing')).toBe(2);
    expect(totalExcluded(index, 'vision', 'free')).toBe(2);

    expect(viewModelIds(index, 'vision', 'paid')).toEqual(['model-a']);
    expect(entryFor(index, 'vision', 'paid', 'model-a').listingIds).toEqual([
      'listing-a-paid',
    ]);
    for (const access of VIEW_ACCESSES) {
      expect(viewModelIds(index, 'vision', access)).not.toContain('model-b');
    }
    expect(index.models['model-b']).toBeDefined();
  });

  it('applies the identity and lifecycle gates before evidence and access (EV4-01, EV4-24, EV4-27)', () => {
    const identityIndex = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-provisional',
          identityStatus: 'provisional',
          scores: [{ evaluationId: 'eval-coding', value: 95 }],
          listings: [{ id: 'listing-provisional-free' }],
        },
        {
          id: 'model-unverified',
          identityStatus: 'unverified',
          scores: [{ evaluationId: 'eval-coding', value: 94 }],
          listings: [{ id: 'listing-unverified-free' }],
        },
        {
          id: 'model-control',
          identityStatus: 'verified',
          scores: [{ evaluationId: 'eval-coding', value: 50 }],
          listings: [{ id: 'listing-control-free' }],
        },
      ],
    });
    expect(viewModelIds(identityIndex, 'coding', 'free')).toEqual(['model-control']);
    expect(excludedCount(identityIndex, 'coding', 'free', 'identity_unverified')).toBe(2);
    expect(totalExcluded(identityIndex, 'coding', 'free')).toBe(2);
    expect(identityIndex.models['model-provisional'].rating).toBe('unrated');
    expect(identityIndex.models['model-unverified'].rating).toBe('unrated');
    expect(identityIndex.models['model-control'].rating).toBe('rated');

    const lifecycleIndex = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-past',
          lifecycle: 'active',
          retiresAt: isoAtOffset(-1),
          scores: [{ evaluationId: 'eval-coding', value: 100 }],
          listings: [{ id: 'listing-past-free' }],
        },
        {
          id: 'model-at',
          lifecycle: 'active',
          retiresAt: P4_T0,
          scores: [{ evaluationId: 'eval-coding', value: 99 }],
          listings: [{ id: 'listing-at-free' }],
        },
        {
          id: 'model-beta',
          lifecycle: 'beta',
          retiresAt: isoAtOffset(1),
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [{ id: 'listing-beta-free' }],
        },
        {
          id: 'model-deprecated',
          lifecycle: 'deprecated',
          scores: [{ evaluationId: 'eval-coding', value: 98 }],
          listings: [{ id: 'listing-deprecated-free' }],
        },
        {
          id: 'model-retiring',
          lifecycle: 'retiring',
          scores: [{ evaluationId: 'eval-coding', value: 97 }],
          listings: [{ id: 'listing-retiring-free' }],
        },
        {
          id: 'model-control',
          lifecycle: 'active',
          scores: [{ evaluationId: 'eval-coding', value: 60 }],
          listings: [{ id: 'listing-control-free' }],
        },
      ],
    });

    expect(viewModelIds(lifecycleIndex, 'coding', 'free')).toEqual([
      'model-beta',
      'model-control',
    ]);
    expect(excludedCount(lifecycleIndex, 'coding', 'free', 'retired')).toBe(2);
    expect(excludedCount(lifecycleIndex, 'coding', 'free', 'lifecycle_ineligible')).toBe(2);
    expect(totalExcluded(lifecycleIndex, 'coding', 'free')).toBe(4);
    expect(lifecycleIndex.models['model-beta'].lifecycle).toBe('beta');
    expect(lifecycleIndex.listings['listing-beta-free'].validUntil).toBe(isoAtOffset(1));
    expect(lifecycleIndex.listings['listing-past-free']).toBeUndefined();
    expect(lifecycleIndex.listings['listing-at-free']).toBeUndefined();
  });

  it('qualifies subscription and null/single-component prices in Paid only (EV4-28)', () => {
    const index = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-sub',
          scores: [{ evaluationId: 'eval-coding', value: 90 }],
          listings: [
            {
              id: 'listing-sub',
              billingType: 'subscription',
              accessMethod: 'web-chat',
              offer: { terms: 'USD 20 per month' },
            },
          ],
        },
        {
          id: 'model-null',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [
            {
              id: 'listing-null',
              billingType: 'paid',
              accessMethod: 'api',
              offer: {
                terms: 'Billed per request',
                inputPerMillion: null,
                outputPerMillion: null,
              },
            },
          ],
        },
        {
          id: 'model-single',
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [
            {
              id: 'listing-single',
              billingType: 'paid',
              accessMethod: 'api',
              offer: {
                inputPerMillion: '0.5',
                outputPerMillion: null,
                priceCheckedAt: P4_T0,
              },
            },
          ],
        },
        {
          id: 'model-token',
          scores: [{ evaluationId: 'eval-coding', value: 60 }],
          listings: [
            {
              id: 'listing-token',
              billingType: 'paid',
              accessMethod: 'api',
            },
          ],
        },
      ],
    });

    expect(viewModelIds(index, 'coding', 'paid')).toEqual([
      'model-sub',
      'model-null',
      'model-single',
      'model-token',
    ]);
    expect(totalExcluded(index, 'coding', 'paid')).toBe(0);
    expect(index.listings['listing-sub'].terms).toBe('USD 20 per month');
    expect(index.listings['listing-null'].terms).toBe('Billed per request');
    expect(index.listings['listing-null'].inputPerMillion).toBeNull();
    expect(index.listings['listing-single'].inputPerMillion).toBe('0.5');
    expect(index.listings['listing-single'].outputPerMillion).toBeNull();
    expect(index.listings['listing-token'].outputPerMillion).toBe('0.75');

    for (const access of ['free', 'open'] as const) {
      expect(viewModelIds(index, 'coding', access)).toEqual([]);
      expect(excludedCount(index, 'coding', access, 'no_matching_access')).toBe(4);
      expect(totalExcluded(index, 'coding', access)).toBe(4);
    }
  });

  it('ends each claim at its own review or source deadline (EV4-25)', () => {
    const paidIndex = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-p29',
          scores: [{ evaluationId: 'eval-coding', value: 90 }],
          listings: [
            {
              id: 'listing-p29',
              billingType: 'paid',
              accessMethod: 'api',
              offer: {
                verifiedAt: isoDaysFromT0(-1),
                reviewBy: isoDaysFromT0(10),
                priceCheckedAt: isoDaysFromT0(-29),
              },
            },
          ],
        },
        {
          id: 'model-p30',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [
            {
              id: 'listing-p30',
              billingType: 'paid',
              accessMethod: 'api',
              offer: {
                verifiedAt: isoDaysFromT0(-1),
                reviewBy: isoDaysFromT0(10),
                priceCheckedAt: isoDaysFromT0(-30),
              },
            },
          ],
        },
        {
          id: 'model-p31',
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [
            {
              id: 'listing-p31',
              billingType: 'paid',
              accessMethod: 'api',
              offer: {
                verifiedAt: isoDaysFromT0(-1),
                reviewBy: isoDaysFromT0(10),
                priceCheckedAt: isoDaysFromT0(-31),
              },
            },
          ],
        },
      ],
    });
    expect(viewModelIds(paidIndex, 'coding', 'paid')).toEqual(['model-p29']);
    expect(excludedCount(paidIndex, 'coding', 'paid', 'expired_offer')).toBe(2);
    expect(totalExcluded(paidIndex, 'coding', 'paid')).toBe(2);
    expect(paidIndex.listings['listing-p29'].validUntil).toBe(isoDaysFromT0(1));
    expect(paidIndex.listings['listing-p30']).toBeUndefined();
    expect(paidIndex.listings['listing-p31']).toBeUndefined();

    const freeIndex = buildIndex({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-free-at',
          scores: [{ evaluationId: 'eval-coding', value: 90 }],
          listings: [
            {
              id: 'listing-free-at',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-14),
                reviewBy: P4_T0,
              },
            },
          ],
        },
        {
          id: 'model-free-fresh',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [
            {
              id: 'listing-free-fresh',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-13),
                reviewBy: isoDaysFromT0(1),
              },
            },
          ],
        },
      ],
    });
    expect(viewModelIds(freeIndex, 'coding', 'free')).toEqual(['model-free-fresh']);
    expect(excludedCount(freeIndex, 'coding', 'free', 'expired_offer')).toBe(1);
    expect(totalExcluded(freeIndex, 'coding', 'free')).toBe(1);
    expect(freeIndex.listings['listing-free-fresh'].validUntil).toBe(isoDaysFromT0(1));

    const openIndex = buildIndex({
      recipes: [{ taskId: 'coding' }],
      sources: {
        'source-open-89': { reviewedAt: isoDaysFromT0(-89) },
        'source-open-90': { reviewedAt: isoDaysFromT0(-90) },
      },
      models: [
        {
          id: 'model-open-89',
          weightsUrl: 'https://weights.example/open-89',
          licenseName: 'Apache-2.0',
          licenseUrl: 'https://license.example/apache-2.0',
          licenseCategory: 'permissive',
          selfHostDifficulty: 'moderate',
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [
            {
              id: 'listing-open-89',
              accessMethod: 'local',
              hosting: 'self-host',
              billingType: 'subscription',
              offer: {
                terms: 'Self-host compute costs vary',
                verifiedAt: isoDaysFromT0(-89),
                reviewBy: isoDaysFromT0(10),
                sourceId: 'source-open-89',
              },
            },
          ],
        },
        {
          id: 'model-open-90',
          weightsUrl: 'https://weights.example/open-90',
          licenseName: 'Apache-2.0',
          licenseUrl: 'https://license.example/apache-2.0',
          licenseCategory: 'permissive',
          selfHostDifficulty: 'moderate',
          scores: [{ evaluationId: 'eval-coding', value: 60 }],
          listings: [
            {
              id: 'listing-open-90',
              accessMethod: 'local',
              hosting: 'self-host',
              billingType: 'subscription',
              offer: {
                terms: 'Self-host compute costs vary',
                verifiedAt: isoDaysFromT0(-90),
                reviewBy: isoDaysFromT0(10),
                sourceId: 'source-open-90',
              },
            },
          ],
        },
      ],
    });
    expect(viewModelIds(openIndex, 'coding', 'open')).toEqual(['model-open-89']);
    expect(excludedCount(openIndex, 'coding', 'open', 'expired_offer')).toBe(1);
    expect(totalExcluded(openIndex, 'coding', 'open')).toBe(1);
    expect(openIndex.listings['listing-open-89'].validUntil).toBe(isoDaysFromT0(1));
    expect(openIndex.listings['listing-open-90']).toBeUndefined();
  });

  it('treats an invalid recipe as unusable without affecting other tasks (EV4-14)', () => {
    const index = buildIndex({
      recipes: [
        {
          taskId: 'coding',
          evaluationIds: ['eval-coding'],
          weights: { 'eval-coding': 90 },
        },
        {
          taskId: 'chat',
          evaluationIds: ['eval-chat'],
          weights: { 'eval-chat': 100 },
        },
      ],
      models: [
        {
          id: 'model-a',
          scores: [
            { evaluationId: 'eval-coding', value: 90 },
            { evaluationId: 'eval-chat', value: 80 },
          ],
          listings: [{ id: 'listing-a-free' }],
        },
        {
          id: 'model-b',
          scores: [
            { evaluationId: 'eval-coding', value: 70 },
            { evaluationId: 'eval-chat', value: 60 },
          ],
          listings: [{ id: 'listing-b-free' }],
        },
      ],
    });

    for (const access of VIEW_ACCESSES) {
      expect(viewModelIds(index, 'coding', access)).toEqual([]);
    }
    expect(viewModelIds(index, 'chat', 'free')).toEqual(['model-a', 'model-b']);
  });

  it('resolves every shared reason, listing, and evidence reference (EV4-19)', () => {
    const index = buildIndex({
      recipes: [
        {
          taskId: 'coding',
          evaluationIds: ['eval-shared'],
          weights: { 'eval-shared': 100 },
          explanation: 'Coding proxy caveat.',
        },
        {
          taskId: 'reasoning-study',
          evaluationIds: ['eval-shared'],
          weights: { 'eval-shared': 100 },
          explanation: 'Reasoning proxy caveat.',
        },
      ],
      providers: {
        'provider-reserve': { name: 'ReserveHost', freeProvider: true },
      },
      models: [
        {
          id: 'model-a',
          scores: [{ evaluationId: 'eval-shared', value: 90 }],
          listings: [{ id: 'listing-a-free' }],
        },
        {
          id: 'model-b',
          scores: [{ evaluationId: 'eval-shared', value: 80 }],
          listings: [{ id: 'listing-b-free' }],
        },
        {
          id: 'model-c',
          scores: [{ evaluationId: 'eval-shared', value: 70 }],
          listings: [{ id: 'listing-c-free' }],
        },
        {
          id: 'model-d',
          scores: [{ evaluationId: 'eval-shared', value: 60 }],
          listings: [{ id: 'listing-d-free', providerId: 'provider-reserve' }],
        },
      ],
    });

    expect(viewModelIds(index, 'coding', 'free')).toEqual([
      'model-a',
      'model-b',
      'model-c',
      'model-d',
    ]);
    expect(viewModelIds(index, 'reasoning-study', 'free')).toEqual([
      'model-a',
      'model-b',
      'model-c',
      'model-d',
    ]);

    const codingEntry = entryFor(index, 'coding', 'free', 'model-a');
    const reasoningEntry = entryFor(index, 'reasoning-study', 'free', 'model-a');
    expect(codingEntry.whyId).not.toBe(reasoningEntry.whyId);

    const codingReason = reasonFor(index, codingEntry);
    const reasoningReason = reasonFor(index, reasoningEntry);
    expect(codingReason.recipe.id).toBe('recipe-coding');
    expect(codingReason.recipe.version).toBe(1);
    expect(codingReason.recipe.taskId).toBe('coding');
    expect(codingReason.caveat).toBe('Coding proxy caveat.');
    expect(reasoningReason.recipe.taskId).toBe('reasoning-study');
    expect(reasoningReason.caveat).toBe('Reasoning proxy caveat.');
    expect(codingReason.variants).toContain('standard');
    expect(codingReason.evidenceIds.length).toBeGreaterThan(0);

    const contribution = codingReason.contributions[0];
    expect(contribution.signalId).toBe('eval-shared');
    expect(contribution.evaluationId).toBe('eval-shared');
    expect(contribution.scoreId).toBe('score-model-a-eval-shared');
    expect(contribution.variant).toBe('standard');
    expect(contribution.value).toBe(90);
    expect(contribution.weight).toBe(100);
    expect(contribution.sourceType).toBe('independent');
    expect(contribution.evaluatedAt).toBe(P4_EVALUATED_AT);
    expectClose(contribution.position, 1);
    expect(contribution.evidenceIds.length).toBeGreaterThan(0);

    const reserveEntry = entryFor(index, 'coding', 'free', 'model-d');
    expect(reserveEntry.listingIds).toEqual(['listing-d-free']);
    const reserveReason = reasonFor(index, reserveEntry);
    expectClose(reserveReason.contributions[0].position, 0);
    const reserveListing = index.listings['listing-d-free'];
    if (!reserveListing) throw new Error('missing reserve listing');
    expect(reserveListing.provider).toBe('ReserveHost');
    expect(reserveListing.limit).toBe('Synthetic limit');
    expect(reserveListing.verifiedAt).toBe(P4_T0);
    expect(reserveListing.validUntil).toBe(isoDaysFromT0(14));
    expect(reserveListing.evidenceIds.length).toBeGreaterThan(0);

    for (const views of Object.values(index.views)) {
      for (const access of VIEW_ACCESSES) {
        for (const entry of views[access]) {
          const reason = reasonFor(index, entry);
          if (entry.listingIds.length === 0) throw new Error(`missing listing for ${entry.modelId}`);
          for (const listingId of entry.listingIds) {
            const listing = index.listings[listingId];
            if (!listing) throw new Error(`dangling listing ${listingId}`);
            expect(listing.evidenceIds.length).toBeGreaterThan(0);
            for (const evidenceId of listing.evidenceIds) {
              const evidence = index.evidence[evidenceId];
              if (!evidence) throw new Error(`dangling evidence ${evidenceId}`);
              expect(evidence.url.startsWith('https://')).toBe(true);
              expect(typeof evidence.label).toBe('string');
              expect(evidence.label.length).toBeGreaterThan(0);
              expect(typeof evidence.observedAt).toBe('string');
            }
          }
          for (const evidenceId of reason.evidenceIds) {
            if (!index.evidence[evidenceId]) throw new Error(`dangling reason evidence ${evidenceId}`);
          }
          for (const item of reason.contributions) {
            for (const evidenceId of item.evidenceIds) {
              if (!index.evidence[evidenceId]) {
                throw new Error(`dangling contribution evidence ${evidenceId}`);
              }
            }
          }
        }
      }
    }
  });

  it('is stable across input order, locale-sensitive IDs, and build wall-clock changes (EV4-22)', () => {
    const catalog = makeP4Catalog({
      recipes: [{ taskId: 'coding' }],
      models: [
        {
          id: 'model-10',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-10', billingType: 'free' }],
        },
        {
          id: 'model-2',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-2', billingType: 'free' }],
        },
        {
          id: 'Model-a',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'Listing-a', billingType: 'free' }],
        },
        {
          id: 'é-model',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-é', billingType: 'free' }],
        },
      ],
    });
    const validation = validateCatalog(catalog, { production: false });
    if (!validation.ok) {
      throw new Error(`invalid Phase 4 fixture: ${JSON.stringify(validation.issues, null, 2)}`);
    }
    const first = buildHomeIndex(validation.data);
    expect(viewModelIds(first, 'coding', 'free')).toEqual([
      'Model-a',
      'model-10',
      'model-2',
      'é-model',
    ]);

    const shuffled = structuredClone(validation.data);
    shuffled.models.reverse();
    shuffled.providers.reverse();
    shuffled.listings.reverse();
    shuffled.benchmarks.reverse();
    shuffled.scores.reverse();
    shuffled.sources.reverse();
    shuffled.evidence.reverse();
    shuffled.recipes.reverse();

    const originalNow = Date.now;
    let second: HomeIndex;
    try {
      Date.now = () => Date.UTC(2030, 0, 1);
      second = buildHomeIndex(shuffled);
    } finally {
      Date.now = originalNow;
    }

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});
