import { describe, expect, it } from 'vitest';

import { validateCatalog } from '../../src/domain/catalog';
import { recommendCatalog, type RecommendationResult } from '../../src/domain/recommendation';
import {
  isoDaysFromT0,
  makeP4Catalog,
  type P4CatalogSpec,
} from '../fixtures/phase-4/catalog';

// Eval-first contract for Phase 4 (EV4-20, EV4-32): recommendCatalog(catalog, { nowMs })
// derives views, exclusion counts/shortfall, alternatives, summaries and methodology from
// one structured set of decisions.
type ViewAccess = 'free' | 'open' | 'paid';

function recommend(spec: P4CatalogSpec): RecommendationResult {
  const catalog = makeP4Catalog(spec);
  const validation = validateCatalog(catalog, { production: false });
  if (!validation.ok) {
    throw new Error(`invalid Phase 4 fixture: ${JSON.stringify(validation.issues, null, 2)}`);
  }
  return recommendCatalog(validation.data, {
    nowMs: Date.parse(validation.data.release.asOf),
  });
}

function expectClose(actual: number | null, expected: number): void {
  if (actual === null) throw new Error('expected a numeric task fit');
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9);
}

describe('Phase 4 recommendation derivations', () => {
  it('derives same-task alternatives, catalog summaries, and methodology from the same records (EV4-32)', () => {
    const result = recommend({
      recipes: [
        {
          taskId: 'coding',
          evaluationIds: ['eval-coding'],
          weights: { 'eval-coding': 100 },
          explanation: 'Synthetic coding proxy.',
        },
      ],
      models: [
        {
          id: 'model-a',
          scores: [{ evaluationId: 'eval-coding', value: 90 }],
          listings: [{ id: 'listing-a-free' }],
        },
        {
          id: 'model-b',
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-b-free' }],
        },
        {
          id: 'model-c',
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [{ id: 'listing-c-free' }],
        },
        {
          id: 'model-d',
          scores: [{ evaluationId: 'eval-coding', value: 60 }],
          listings: [{ id: 'listing-d-paid', billingType: 'paid', accessMethod: 'api' }],
        },
        {
          id: 'model-e',
          scores: [{ evaluationId: 'eval-coding', value: 50 }],
          listings: [{ id: 'listing-e-free' }],
        },
        {
          id: 'model-x',
          taskTags: ['chat'],
          listings: [{ id: 'listing-x-free' }],
        },
        {
          id: 'model-u',
          taskTags: ['coding'],
          listings: [{ id: 'listing-u-free' }],
        },
      ],
    });

    const coding = result.tasks['coding'];
    expect(coding.views['free'].candidates.map((candidate) => candidate.modelId)).toEqual([
      'model-a',
      'model-b',
      'model-c',
      'model-e',
    ]);
    expect(coding.views['paid'].candidates.map((candidate) => candidate.modelId)).toEqual([
      'model-d',
    ]);
    expect(coding.views['open'].candidates).toEqual([]);
    expect(coding.views['free'].shortfall).toBeNull();

    expectClose(coding.views['free'].candidates[0].taskFit, 1);
    expectClose(coding.views['free'].candidates[1].taskFit, 0.75);
    expectClose(coding.views['free'].candidates[2].taskFit, 0.5);
    expectClose(coding.views['free'].candidates[3].taskFit, 0);
    expectClose(coding.views['paid'].candidates[0].taskFit, 0.25);
    expect(coding.views['free'].candidates[0].tied).toBe(false);

    expect(result.alternatives['model-a']?.['coding']?.['free']).toEqual({
      kind: 'models',
      modelIds: ['model-b', 'model-c', 'model-e'],
    });
    expect(result.alternatives['model-b']?.['coding']?.['free']).toEqual({
      kind: 'models',
      modelIds: ['model-a', 'model-c', 'model-e'],
    });
    expect(result.alternatives['model-e']?.['coding']?.['free']).toEqual({
      kind: 'models',
      modelIds: ['model-a', 'model-b', 'model-c'],
    });
    expect(result.alternatives['model-d']?.['coding']?.['paid']).toEqual({
      kind: 'catalog',
    });
    expect(result.alternatives['model-x']).toBeUndefined();
    expect(result.alternatives['model-u']).toBeUndefined();

    expect(result.models['model-a'].rating).toBe('rated');
    expect(result.models['model-d'].rating).toBe('rated');
    expect(result.models['model-x']).toBeDefined();
    expect(result.models['model-x'].rating).toBe('unrated');
    expect(result.models['model-u']).toBeDefined();
    expect(result.models['model-u'].rating).toBe('unrated');

    const methodology = coding.methodology;
    if (!methodology) throw new Error('expected methodology for coding');
    expect(methodology.recipeId).toBe('recipe-coding');
    expect(methodology.recipeVersion).toBe(1);
    expect(methodology.taskId).toBe('coding');
    expect(methodology.evaluationIds).toEqual(['eval-coding']);
    expect(methodology.weights).toEqual({ 'eval-coding': 100 });
    expect(methodology.caveat).toBe('Synthetic coding proxy.');
    // D is paid-only but keeps its reference-group slot; X and U are outside the group.
    expect(methodology.groupSize).toBe(5);

    const missingRecipe = result.tasks['vision'];
    if (!missingRecipe) throw new Error('expected all five tasks');
    expect(missingRecipe.methodology).toBeNull();
    for (const access of ['free', 'open', 'paid'] as const) {
      expect(missingRecipe.views[access].candidates).toEqual([]);
      expect(missingRecipe.views[access].shortfall).not.toBeNull();
    }
  });

  it('counts distinct models by one reason and mirrors exclusion counts in shortfall (EV4-20)', () => {
    const result = recommend({
      recipes: [
        {
          taskId: 'coding',
          evaluationIds: ['eval-coding'],
          weights: { 'eval-coding': 100 },
        },
      ],
      models: [
        {
          id: 'model-a',
          taskTags: ['coding'],
          listings: [
            {
              id: 'listing-a-1',
              providerId: 'provider-one',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-5),
                expiresAt: isoDaysFromT0(-4),
              },
            },
            {
              id: 'listing-a-2',
              providerId: 'provider-two',
              billingType: 'free',
              offer: {
                verifiedAt: isoDaysFromT0(-3),
                expiresAt: isoDaysFromT0(-2),
              },
            },
          ],
        },
        {
          id: 'model-b',
          taskTags: ['coding'],
          scores: [{ evaluationId: 'eval-coding', value: 80 }],
          listings: [{ id: 'listing-b-paid', billingType: 'paid', accessMethod: 'api' }],
        },
        {
          id: 'model-c',
          taskTags: ['coding'],
          scores: [{ evaluationId: 'eval-coding', value: 70 }],
          listings: [{ id: 'listing-c-free', billingType: 'free' }],
        },
      ],
    });

    const coding = result.tasks['coding'];
    const free = coding.views['free'];
    const paid = coding.views['paid'];
    const open = coding.views['open'];

    expect(free.candidates.map((candidate) => candidate.modelId)).toEqual(['model-c']);
    expect(free.exclusions).toEqual({ no_task_evidence: 1, no_matching_access: 1 });
    expect(free.shortfall).toEqual({
      missingPicks: 2,
      reasons: { no_task_evidence: 1, no_matching_access: 1 },
    });

    expect(paid.candidates.map((candidate) => candidate.modelId)).toEqual(['model-b']);
    expect(paid.exclusions).toEqual({ no_task_evidence: 1, no_matching_access: 1 });
    expect(paid.shortfall).toEqual({
      missingPicks: 2,
      reasons: { no_task_evidence: 1, no_matching_access: 1 },
    });

    expect(open.candidates).toEqual([]);
    expect(open.exclusions).toEqual({ no_task_evidence: 1, no_matching_access: 2 });
    expect(open.shortfall).toEqual({
      missingPicks: 3,
      reasons: { no_task_evidence: 1, no_matching_access: 2 },
    });

    for (const access of ['free', 'open', 'paid'] as const) {
      const view = coding.views[access as ViewAccess];
      const totalExcluded = Object.values(view.exclusions).reduce((sum, count) => sum + count, 0);
      expect(totalExcluded).toBeLessThanOrEqual(3);
      if (!view.shortfall) throw new Error(`expected shortfall for coding/${access}`);
      expect(view.shortfall.reasons).toEqual(view.exclusions);
    }
  });
});
