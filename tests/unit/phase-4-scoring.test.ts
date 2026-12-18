import { describe, expect, it } from 'vitest';

import { compareStableIds } from '../../src/domain/stable-order';
import { scoreComparableGroup, type ComparableGroup } from '../../src/domain/task-fit';

function expectFitClose(actual: number | null, expected: number): void {
  if (actual === null) throw new Error('expected a numeric task fit');
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9);
}

// Eval-first contract for Phase 4 (EV4-05, EV4-06, EV4-07, EV4-08, EV4-21, EV4-26):
// one reference group per task/release, relative positions, exact ties and validated weights.
describe('domain/stable-order compareStableIds', () => {
  it('compares by code unit, not locale or numeric value', () => {
    expect(compareStableIds('model-10', 'model-2')).toBeLessThan(0);
    expect(compareStableIds('model-2', 'model-10')).toBeGreaterThan(0);
    expect(compareStableIds('Model-a', 'model-a')).toBeLessThan(0);
    // Locale-aware collation would place é next to e, before z; code-unit order puts it after z.
    expect(compareStableIds('é-model', 'z-model')).toBeGreaterThan(0);
    expect(compareStableIds('same', 'same')).toBe(0);
  });
});

describe('domain/task-fit scoreComparableGroup', () => {
  it('computes relative positions with metric direction (EV4-06)', () => {
    const group: ComparableGroup = {
      modelIds: ['model-c', 'model-a', 'model-b'],
      signals: [
        {
          signalId: 'eval-coding',
          direction: 'higher',
          weight: 70,
          values: { 'model-a': 90, 'model-b': 80, 'model-c': 70 },
        },
        {
          signalId: 'eval-latency',
          direction: 'lower',
          weight: 30,
          values: { 'model-a': 20, 'model-b': 10, 'model-c': 30 },
        },
      ],
    };

    const result = scoreComparableGroup(group);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.comparable).toBe(true);
    expect(result.entries.map((entry) => entry.modelId)).toEqual([
      'model-a',
      'model-b',
      'model-c',
    ]);
    expectFitClose(result.entries[0].taskFit, 0.85);
    expectFitClose(result.entries[1].taskFit, 0.65);
    expectFitClose(result.entries[2].taskFit, 0);
    expect(result.entries.map((entry) => entry.tied)).toEqual([false, false, false]);
  });

  it('is invariant to signal and model input order', () => {
    const base: ComparableGroup = {
      modelIds: ['model-a', 'model-b', 'model-c'],
      signals: [
        {
          signalId: 'eval-coding',
          direction: 'higher',
          weight: 70,
          values: { 'model-a': 90, 'model-b': 80, 'model-c': 70 },
        },
        {
          signalId: 'eval-latency',
          direction: 'lower',
          weight: 30,
          values: { 'model-a': 20, 'model-b': 10, 'model-c': 30 },
        },
      ],
    };
    const shuffled: ComparableGroup = {
      modelIds: ['model-c', 'model-b', 'model-a'],
      signals: [base.signals[1], base.signals[0]],
    };

    const first = scoreComparableGroup(base);
    const second = scoreComparableGroup(shuffled);
    if (!first.ok) throw new Error(JSON.stringify(first.issues));
    if (!second.ok) throw new Error(JSON.stringify(second.issues));

    expect(second.entries.map((entry) => entry.modelId)).toEqual(
      first.entries.map((entry) => entry.modelId),
    );
    for (let index = 0; index < first.entries.length; index += 1) {
      const expected = first.entries[index].taskFit;
      const actual = second.entries[index].taskFit;
      if (expected === null || actual === null) throw new Error('expected numeric fits');
      expect(Math.abs(expected - actual)).toBeLessThanOrEqual(1e-9);
    }
  });

  it('uses half credit for tied peers and orders exact ties by stable ID (EV4-07)', () => {
    const leaders = scoreComparableGroup({
      modelIds: ['model-c', 'model-b', 'model-a'],
      signals: [
        {
          signalId: 'eval-coding',
          direction: 'higher',
          weight: 100,
          values: { 'model-a': 90, 'model-b': 90, 'model-c': 70 },
        },
      ],
    });
    if (!leaders.ok) throw new Error(JSON.stringify(leaders.issues));
    expect(leaders.entries.map((entry) => entry.modelId)).toEqual([
      'model-a',
      'model-b',
      'model-c',
    ]);
    expectFitClose(leaders.entries[0].taskFit, 0.75);
    expectFitClose(leaders.entries[1].taskFit, 0.75);
    expectFitClose(leaders.entries[2].taskFit, 0);
    expect(leaders.entries.map((entry) => entry.tied)).toEqual([true, true, false]);

    const pair = scoreComparableGroup({
      modelIds: ['model-2', 'model-10'],
      signals: [
        {
          signalId: 'eval-coding',
          direction: 'higher',
          weight: 100,
          values: { 'model-2': 50, 'model-10': 50 },
        },
      ],
    });
    if (!pair.ok) throw new Error(JSON.stringify(pair.issues));
    expect(pair.entries.map((entry) => entry.modelId)).toEqual(['model-10', 'model-2']);
    expectFitClose(pair.entries[0].taskFit, 0.5);
    expectFitClose(pair.entries[1].taskFit, 0.5);
    expect(pair.entries.map((entry) => entry.tied)).toEqual([true, true]);
  });

  it('labels exact aggregate ties but keeps near ties ordered by unrounded fit (EV4-21)', () => {
    const aggregateTie = scoreComparableGroup({
      modelIds: ['model-b', 'model-c', 'model-a'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 50,
          values: { 'model-a': 3, 'model-b': 2, 'model-c': 1 },
        },
        {
          signalId: 'signal-2',
          direction: 'higher',
          weight: 50,
          values: { 'model-a': 2, 'model-b': 3, 'model-c': 1 },
        },
      ],
    });
    if (!aggregateTie.ok) throw new Error(JSON.stringify(aggregateTie.issues));
    expect(aggregateTie.entries.map((entry) => entry.modelId)).toEqual([
      'model-a',
      'model-b',
      'model-c',
    ]);
    expectFitClose(aggregateTie.entries[0].taskFit, 0.75);
    expectFitClose(aggregateTie.entries[1].taskFit, 0.75);
    expectFitClose(aggregateTie.entries[2].taskFit, 0);
    expect(aggregateTie.entries.map((entry) => entry.tied)).toEqual([true, true, false]);

    // Fits are 0.5001, 0.5 and 0.4999: identical after two-decimal display rounding, but
    // not exact ties, so stable IDs must not override the unrounded fit order.
    const nearTie = scoreComparableGroup({
      modelIds: ['model-a', 'model-z', 'model-x'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 50.01,
          values: { 'model-z': 90, 'model-x': 80, 'model-a': 70 },
        },
        {
          signalId: 'signal-2',
          direction: 'higher',
          weight: 49.99,
          values: { 'model-a': 90, 'model-x': 80, 'model-z': 70 },
        },
      ],
    });
    if (!nearTie.ok) throw new Error(JSON.stringify(nearTie.issues));
    expect(nearTie.entries.map((entry) => entry.modelId)).toEqual([
      'model-z',
      'model-x',
      'model-a',
    ]);
    expectFitClose(nearTie.entries[0].taskFit, 0.5001);
    expectFitClose(nearTie.entries[1].taskFit, 0.5);
    expectFitClose(nearTie.entries[2].taskFit, 0.4999);
    expect(nearTie.entries.map((entry) => entry.tied)).toEqual([false, false, false]);
  });

  it('accepts a decimal weight split totaling 100 regardless of key order (EV4-26)', () => {
    const signals = [
      {
        signalId: 'signal-1',
        direction: 'higher' as const,
        weight: 33.33,
        values: { 'model-1': 30, 'model-2': 20, 'model-3': 10 },
      },
      {
        signalId: 'signal-2',
        direction: 'higher' as const,
        weight: 33.33,
        values: { 'model-1': 20, 'model-2': 10, 'model-3': 30 },
      },
      {
        signalId: 'signal-3',
        direction: 'higher' as const,
        weight: 33.34,
        values: { 'model-1': 10, 'model-2': 30, 'model-3': 20 },
      },
    ];
    const result = scoreComparableGroup({
      modelIds: ['model-1', 'model-2', 'model-3'],
      signals,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.entries.map((entry) => entry.modelId)).toEqual([
      'model-2',
      'model-3',
      'model-1',
    ]);
    expectFitClose(result.entries[0].taskFit, 0.50005);
    expectFitClose(result.entries[1].taskFit, 0.5);
    expectFitClose(result.entries[2].taskFit, 0.49995);

    const reordered = scoreComparableGroup({
      modelIds: ['model-3', 'model-2', 'model-1'],
      signals: [signals[2], signals[0], signals[1]],
    });
    if (!reordered.ok) throw new Error(JSON.stringify(reordered.issues));
    expect(reordered.entries.map((entry) => entry.modelId)).toEqual([
      'model-2',
      'model-3',
      'model-1',
    ]);
    expectFitClose(reordered.entries[0].taskFit, 0.50005);
    expectFitClose(reordered.entries[1].taskFit, 0.5);
    expectFitClose(reordered.entries[2].taskFit, 0.49995);
  });

  it('accepts a floating-point total within 1e-9 without accepting 0.01 drift (EV4-26)', () => {
    const noisyTotal = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 0.1 + 0.2,
          values: { 'model-a': 90, 'model-b': 80 },
        },
        {
          signalId: 'signal-2',
          direction: 'higher',
          weight: 99.7,
          values: { 'model-a': 70, 'model-b': 60 },
        },
      ],
    });
    if (!noisyTotal.ok) throw new Error(JSON.stringify(noisyTotal.issues));
    expectFitClose(noisyTotal.entries[0].taskFit, 1);
    expectFitClose(noisyTotal.entries[1].taskFit, 0);

    const meaningfulDrift = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 0.01,
          values: { 'model-a': 90, 'model-b': 80 },
        },
        {
          signalId: 'signal-2',
          direction: 'higher',
          weight: 99.98,
          values: { 'model-a': 70, 'model-b': 60 },
        },
      ],
    });
    expect(meaningfulDrift.ok).toBe(false);
    if (meaningfulDrift.ok) throw new Error('expected 99.99 total rejection');
    expect(meaningfulDrift.issues.some((issue) => issue.code === 'invalid_weight_total')).toBe(true);
  });

  it('rejects invalid weight totals and non-positive weights with the failing signal', () => {
    const lowTotal = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 99.99,
          values: { 'model-a': 90, 'model-b': 80 },
        },
      ],
    });
    expect(lowTotal.ok).toBe(false);
    if (lowTotal.ok) throw new Error('expected invalid total');
    expect(lowTotal.issues.some((issue) => issue.code === 'invalid_weight_total')).toBe(true);

    const highTotal = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 100.01,
          values: { 'model-a': 90, 'model-b': 80 },
        },
      ],
    });
    expect(highTotal.ok).toBe(false);
    if (highTotal.ok) throw new Error('expected invalid total');
    expect(highTotal.issues.some((issue) => issue.code === 'invalid_weight_total')).toBe(true);

    const zeroWeight = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 100,
          values: { 'model-a': 90, 'model-b': 80 },
        },
        {
          signalId: 'signal-2',
          direction: 'higher',
          weight: 0,
          values: { 'model-a': 80, 'model-b': 70 },
        },
      ],
    });
    expect(zeroWeight.ok).toBe(false);
    if (zeroWeight.ok) throw new Error('expected zero weight rejection');
    expect(
      zeroWeight.issues.some(
        (issue) => issue.code === 'invalid_weight' && issue.signalId === 'signal-2',
      ),
    ).toBe(true);

    const negativeWeight = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 110,
          values: { 'model-a': 90, 'model-b': 80 },
        },
        {
          signalId: 'signal-2',
          direction: 'higher',
          weight: -10,
          values: { 'model-a': 80, 'model-b': 70 },
        },
      ],
    });
    expect(negativeWeight.ok).toBe(false);
    if (negativeWeight.ok) throw new Error('expected negative weight rejection');
    expect(
      negativeWeight.issues.some(
        (issue) => issue.code === 'invalid_weight' && issue.signalId === 'signal-2',
      ),
    ).toBe(true);
  });

  it('rejects incomplete groups instead of computing partial fits', () => {
    const missingValue = scoreComparableGroup({
      modelIds: ['model-a', 'model-b'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 100,
          values: { 'model-a': 90 },
        },
      ],
    });
    expect(missingValue.ok).toBe(false);
    if (missingValue.ok) throw new Error('expected incomplete signal rejection');
    expect(
      missingValue.issues.some(
        (issue) =>
          issue.code === 'missing_signal_value' &&
          issue.signalId === 'signal-1' &&
          issue.modelId === 'model-b',
      ),
    ).toBe(true);

    const empty = scoreComparableGroup({
      modelIds: [],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 100,
          values: {},
        },
      ],
    });
    expect(empty.ok).toBe(false);
    if (empty.ok) throw new Error('expected empty group rejection');
    expect(empty.issues.some((issue) => issue.code === 'empty_group')).toBe(true);
  });

  it('returns no invented percentile for a singleton group (EV4-08)', () => {
    const result = scoreComparableGroup({
      modelIds: ['model-a'],
      signals: [
        {
          signalId: 'signal-1',
          direction: 'higher',
          weight: 100,
          values: { 'model-a': 80 },
        },
      ],
    });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.comparable).toBe(false);
    expect(result.entries).toEqual([{ modelId: 'model-a', taskFit: null, tied: false }]);
  });
});
