import { describe, expect, it } from 'vitest';
import { buildHomeIndex } from '../../src/build/home-index';
import { validateCatalog, type Catalog } from '../../src/domain/catalog';
import { recommendCatalog } from '../../src/domain/recommendation';
import {
  isoAtOffset, isoDaysFromT0, makeP4Catalog, P4_T0, P4_T0_MS, type P4ScoreSpec,
} from '../fixtures/phase-4/catalog';

const score = { evaluationId: 'eval-coding', value: 60 };
function single(scores: P4ScoreSpec[] = [score]) {
  return makeP4Catalog({ models: [{ id: 'a', scores, listings: [{ id: 'a1' }] }] });
}

function rank(catalog: Catalog) {
  return recommendCatalog(catalog, { nowMs: P4_T0_MS });
}

describe('Phase 4 pinned evidence and coverage', () => {
  it('EV4-19/22: stable IDs that resemble object keys still resolve through JSON', () => {
    const catalog = makeP4Catalog({ models: [{ id: 'constructor', scores: [score],
      listings: [{ id: 'toString', evidenceIds: ['__proto__'] }] }] });
    const index = buildHomeIndex(catalog);
    expect(Object.keys(index.listings)).toEqual(['toString']);
    expect(Object.keys(index.evidence)).toContain('__proto__');
    expect(Object.keys(index.models)).toEqual(['constructor']);
  });

  it('EV4-02/13: no partial fits, unrelated results or unauthorized self-reports', () => {
    const catalog = makeP4Catalog({
      recipes: [
        { taskId: 'coding', evaluationIds: ['x', 'y'], weights: { x: 70, y: 30 },
          evidenceSelectionRule: 'independent-only-latest' },
        { taskId: 'chat' },
      ],
      models: [
        { id: 'other', scores: [{ evaluationId: 'eval-chat', value: 90 }], listings: [{ id: 'chat' }] },
        { id: 'partial', scores: [{ evaluationId: 'x', value: 70 }], listings: [{ id: 'partial' }] },
        { id: 'self', scores: [{ evaluationId: 'x', value: 50 },
          { evaluationId: 'y', value: 99, sourceType: 'self-reported' }], listings: [{ id: 'self' }] },
      ],
    });
    expect(rank(catalog).tasks.coding.views.free.exclusions).toEqual({ no_task_evidence: 3 });
    expect(rank(catalog).tasks.chat.views.free.candidates[0].modelId).toBe('other');
  });

  it('EV4-05/06: compares mixed units and cites only in-window runs; rejects overlaps', () => {
    const catalog = makeP4Catalog({
      recipes: [{ taskId: 'coding', evaluationIds: ['quality', 'time'],
        weights: { quality: 70, time: 30 }, evals: { time: { direction: 'lower', unit: 'seconds' } },
      }],
      models: ['a', 'b', 'c'].map((id, i) => ({ id, listings: [{ id: `route-${id}` }], scores: [
        { evaluationId: 'quality', value: 90 - 10 * i },
        { evaluationId: 'time', value: [20, 10, 30][i] },
        { evaluationId: 'quality', value: 100, id: `late-${id}`, evaluatedAt: P4_T0 },
      ] })),
    });
    catalog.recipes[0].dateWindow = { start: isoDaysFromT0(-4), end: isoAtOffset(-1) };
    const result = rank(catalog);
    expect(result.tasks.coding.group.map((m) => m.taskFit)).toEqual([0.85, 0.65, 0]);
    expect(JSON.stringify(result.reasons)).not.toContain('late-');
    for (const id of ['component', 'quality']) {
      const overlap = structuredClone(catalog);
      overlap.benchmarks[0].evaluationIds.push(id);
      overlap.benchmarks[1].evaluationIds.push(id);
      expect(rank(overlap).tasks.coding.group).toEqual([]);
    }
  });

  it('EV4-11: requires both selected variants on one route', () => {
    const variants = ['standard', 'max'];
    const index = buildHomeIndex(makeP4Catalog({
      recipes: [{ taskId: 'coding', evaluationIds: ['x', 'y'], variants, weights: { x: 70, y: 30 } }],
      models: ['split', 'both'].map((id) => ({ id, supportedVariants: variants, scores: [
        { evaluationId: 'x', value: 80, variant: 'max' }, { evaluationId: 'y', value: 60 },
      ], listings: id === 'split' ? variants.map((v) => ({ id: v, supportedVariants: [v] }))
        : [{ id: 'all', supportedVariants: variants }] })),
    }));
    expect(index.views.coding.free.map((c) => c.modelId)).toEqual(['both']);
    expect(index.exclusions.coding.free).toEqual({ variant_unavailable: 1 });
  });

  it('EV4-12: excludes restricted and revoked upstream ranking rights, preserving display data', () => {
    const catalog = makeP4Catalog({ models: [
      { id: 'a', scores: [{ ...score, sourceId: 'mirror' }], listings: [{ id: 'a1' }, { id: 'a2' }] },
      { id: 'b', scores: [score], listings: [{ id: 'b1' }] },
    ] });
    const source = catalog.sources.find((s) => s.id === 'mirror');
    if (!source) throw new Error('missing source');
    const owner = { ...structuredClone(source), id: 'original' };
    catalog.sources.push(owner);
    source.intermediaryOf = owner.id;
    for (const allowed of [false, true, false]) {
      owner.permissions.ranking = allowed;
      const result = rank(catalog);
      expect(result.models.a.rating).toBe(allowed ? 'rated' : 'unrated');
      expect(result.tasks.coding.group.map((m) => m.modelId)).toEqual(allowed ? ['a', 'b'] : ['b']);
      if (!allowed) {
        expect(result.tasks.coding.views.free.exclusions).toEqual({ no_rank_rights: 1 });
        expect(JSON.stringify(result.reasons)).not.toContain('score-a-');
        expect(catalog.scores[0].value).toBe(60);
        expect(validateCatalog(catalog, { production: false }).ok).toBe(false);
      }
    }
  });

  it('EV4-13: prefers independent evidence; rejects conflicting run IDs and policy ties', () => {
    const first = { ...score, id: 'independent', runId: 'first' };
    const later = { ...score, id: 'later', value: 99, evaluatedAt: P4_T0 };
    const catalog = single([first, { ...later, sourceType: 'self-reported' }]);
    for (let i = 0; i < 2; i++) {
      catalog.scores.reverse();
      const result = rank(catalog);
      expect(Object.values(result.reasons)[0].contributions[0].scoreId).toBe(first.id);
      expect(JSON.stringify(result.reasons)).not.toContain('later');
    }
    for (const other of [{ ...later, runId: 'first' }, { ...first, id: 'tie', runId: 'second' }]) {
      const conflict = single([first, other]);
      for (let i = 0; i < 2; i++) {
        conflict.scores.reverse();
        expect(rank(conflict).tasks.coding.views.free.exclusions).toEqual({ ambiguous_run: 1 });
      }
    }
  });

  it('EV4-14/26: invalid policies, windows and key sets explain the task gap', () => {
    for (const invalid of [
      { evidenceSelectionRule: undefined }, { evidenceSelectionRule: 'best' },
      { dateWindow: undefined }, { dateWindow: { start: P4_T0, end: isoAtOffset(-1) } },
      { weights: {} }, { weights: { 'eval-coding': 100, extra: 1 } },
    ]) {
      const catalog = single();
      Object.assign(catalog.recipes[0], invalid);
      const task = rank(catalog).tasks.coding;
      expect(task.group).toEqual([]);
      expect(task.gap).toEqual({ code: 'invalid_recipe', recipeIds: ['recipe-coding'] });
    }
  });

  it('EV4-15: both window endpoints and release time are inclusive for eligible evidence', () => {
    for (const offset of [-11, -10, -9, -6, -5, -4]) {
      const catalog = single([{ ...score, evaluatedAt: isoAtOffset(offset) }]);
      catalog.recipes[0].dateWindow = { start: isoAtOffset(-10), end: isoAtOffset(-5) };
      expect(rank(catalog).tasks.coding.group.length).toBe(offset >= -10 && offset <= -5 ? 1 : 0);
    }
    for (const offset of [-1, 0, 1]) {
      for (const field of ['evaluatedAt', 'observedAt']) {
        const catalog = single();
        const citation = catalog.evidence.find((e) => e.id === catalog.scores[0].evidenceIds[0]);
        if (!citation) throw new Error('missing citation');
        if (field === 'evaluatedAt') catalog.scores[0].evaluatedAt = isoAtOffset(offset);
        else citation.observedAt = isoAtOffset(offset);
        expect(rank(catalog).tasks.coding.group.length).toBe(offset <= 0 ? 1 : 0);
      }
    }
  });

  it('EV4-18: only the release-selected version supplies reasons, coverage and methodology', () => {
    const catalog = single();
    const first = rank(catalog);
    catalog.recipes.push({ ...catalog.recipes[0], version: 2, explanation: 'Unapproved' });
    expect(rank(catalog)).toEqual(first);
    expect(first.coverage.rows[3]).toMatchObject({ taskId: 'coding', access: 'free', recipeVersion: 1 });
    delete catalog.release.recipeVersions['recipe-coding'];
    expect(rank(catalog).tasks.coding.gap?.code).toBe('no_approved_recipe');
  });

  it('EV4-33: never serializes a comparison for a singleton', () => {
    const reason = Object.values(buildHomeIndex(single()).reasons)[0];
    expect(reason.contributions[0].position).toBeNull();
    expect(reason.groupSize).toBe(1);
    expect(reason.taskFit).toBeNull();
  });

  it('EV4-34: caps a late reviewBy and respects listing retirement and Beta status', () => {
    const catalog = single();
    const listing = catalog.listings[0];
    listing.offer.reviewBy = isoDaysFromT0(60);
    expect(buildHomeIndex(catalog).listings.a1.validUntil).toBe(isoDaysFromT0(14));
    listing.offer.verifiedAt = isoDaysFromT0(-14);
    expect(buildHomeIndex(catalog).views.coding.free).toEqual([]);
    listing.offer.verifiedAt = P4_T0;
    listing.status = 'beta';
    listing.retiresAt = isoAtOffset(1);
    expect(buildHomeIndex(catalog).listings.a1).toMatchObject({ status: 'beta', validUntil: isoAtOffset(1) });
    listing.retiresAt = P4_T0;
    expect(buildHomeIndex(catalog).views.coding.free).toEqual([]);
  });
});
