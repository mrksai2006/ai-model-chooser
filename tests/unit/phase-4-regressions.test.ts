import { describe, expect, it } from 'vitest';

import { buildHomeIndex, type HomeIndex } from '../../src/build/home-index';
import { validateCatalog, type Catalog } from '../../src/domain/catalog';
import {
  isoDaysFromT0,
  makeP4Catalog,
} from '../fixtures/phase-4/catalog';

function buildIndex(catalog: Catalog): HomeIndex {
  const validation = validateCatalog(catalog, { production: false });
  if (!validation.ok) throw new Error(JSON.stringify(validation.issues));
  return buildHomeIndex(validation.data);
}

function openCatalog() {
  return makeP4Catalog({
    models: [
      {
        id: 'a',
        weightsUrl: 'https://weights.example/a',
        licenseName: 'Synthetic license',
        licenseUrl: 'https://license.example/a',
        licenseCategory: 'permissive',
        selfHostDifficulty: 'easy',
        scores: [{ evaluationId: 'eval-coding', value: 75 }],
        listings: [
          { id: 'local', accessMethod: 'local' },
          { id: 'free' },
        ],
      },
    ],
  });
}

describe('Phase 4 follow-up acceptance regressions', () => {
  it('EV4-37: Vision requires image input even when the recipe omits the capability', () => {
    for (const requiredCapabilities of [['vision'], []]) {
      const index = buildIndex(makeP4Catalog({
        recipes: [{ taskId: 'vision', requiredCapabilities }],
        models: [{
          id: 'a',
          scores: [{ evaluationId: 'eval-vision', value: 80 }],
          listings: [
            { id: 'text', capabilities: ['reasoning'] },
            { id: 'image', billingType: 'paid', capabilities: ['vision'] },
          ],
        }],
      }));

      expect(index.views.vision.free).toEqual([]);
      expect(index.exclusions.vision.free).toEqual({ capability_missing: 1 });
      expect(index.views.vision.paid.map((candidate) => candidate.modelId)).toEqual(['a']);
      expect(index.views.vision.paid[0].listingIds).toEqual(['image']);
    }
  });

  it('EV4-38: unrelated old citations do not expire current Open claims', () => {
    const catalog = openCatalog();
    const before = buildIndex(catalog);
    expect(before.views.coding.open[0].modelId).toBe('a');
    expect(before.listings.local.validUntil).toBe(isoDaysFromT0(14));

    const original = catalog.sources[0];
    const citation = catalog.evidence.find((record) => record.id === catalog.models[0].evidenceIds[0]);
    if (!original || !citation) throw new Error('missing source or model citation');
    catalog.sources.push({ ...original, id: 'old', reviewedAt: isoDaysFromT0(-91) });
    catalog.evidence.push({
      ...citation,
      id: 'old-name',
      sourceId: 'old',
      observedAt: isoDaysFromT0(-91),
      fields: ['name'],
    });
    catalog.models[0].evidenceIds.push('old-name');

    const after = buildIndex(catalog);
    expect(after.views.coding.open[0].modelId).toBe('a');
    expect(after.exclusions.coding.open).toEqual({});
    expect(after.listings.local.validUntil).toBe(isoDaysFromT0(14));
    expect(after.views.coding.free).toEqual(before.views.coding.free);
  });

  it('EV4-39: Open claims require supporting citation fields', () => {
    const catalog = openCatalog();
    const before = buildIndex(catalog);
    expect(before.views.coding.open[0].modelId).toBe('a');

    const citation = catalog.evidence.find((record) => record.id === catalog.models[0].evidenceIds[0]);
    if (!citation) throw new Error('missing model citation');
    const fields = citation.fields;
    citation.fields = ['name'];
    const nameOnly = buildIndex(catalog);
    expect(nameOnly.views.coding.open).toEqual([]);
    expect(nameOnly.exclusions.coding.open).toEqual({ missing_self_host_evidence: 1 });
    expect(nameOnly.views.coding.free[0].modelId).toBe('a');

    citation.fields = fields;
    const restored = buildIndex(catalog);
    expect(restored.views.coding.open[0].modelId).toBe('a');
    expect(restored.views.coding.free).toEqual(before.views.coding.free);
  });

  it('EV4-40: extreme accepted weights retain finite fits through JSON', () => {
    for (const weights of [{ x: 70, y: 30 }, { x: 100, y: 1e-310 }]) {
      const index = buildIndex(makeP4Catalog({
        recipes: [{ taskId: 'coding', evaluationIds: ['x', 'y'], weights }],
        models: ['a', 'b'].map((id, position) => ({
          id,
          scores: ['x', 'y'].map((evaluationId) => ({
            evaluationId,
            value: 90 - position * 10,
          })),
          listings: [{ id: `free-${id}` }],
        })),
      }));
      const candidates = index.views.coding.free;
      expect(candidates.map((candidate) => candidate.modelId)).toEqual(['a', 'b']);
      for (const [position, expected] of [1, 0].entries()) {
        const reason = index.reasons[candidates[position].whyId];
        expect(reason.groupSize).toBe(2);
        expect(reason.tied).toBe(false);
        expect(Number.isFinite(reason.taskFit)).toBe(true);
        expect(Math.abs((reason.taskFit ?? Number.NaN) - expected)).toBeLessThanOrEqual(1e-9);
      }
      expect(JSON.parse(JSON.stringify(index))).toEqual(index);
    }
  });
});
