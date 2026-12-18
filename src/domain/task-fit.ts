import { compareStableIds } from './stable-order.ts';

export type SignalDirection = 'higher' | 'lower';

export interface ComparableSignal {
  /** Stable signal identifier used to key the recipe weight. */
  readonly signalId: string;
  readonly direction: SignalDirection;
  /** Positive percentage weight; total tolerance is 1e-9 percentage points. */
  readonly weight: number;
  /** Complete map: every model in the group has one finite value per signal. */
  readonly values: Readonly<Record<string, number>>;
}

export interface ComparableGroup {
  readonly modelIds: readonly string[];
  readonly signals: readonly ComparableSignal[];
}

export interface ScoredModel {
  readonly modelId: string;
  /** Unrounded fit in [0, 1]; null for a singleton group (no comparison). */
  readonly taskFit: number | null;
  /** True when another model has exactly the same aggregate fit. */
  readonly tied: boolean;
}

export type TaskFitIssueCode =
  | 'empty_group'
  | 'duplicate_model'
  | 'no_signals'
  | 'duplicate_signal'
  | 'invalid_weight'
  | 'invalid_weight_total'
  | 'missing_signal_value'
  | 'invalid_signal_value'
  | 'unexpected_signal_value';

export interface TaskFitIssue {
  readonly code: TaskFitIssueCode;
  readonly message: string;
  readonly modelId?: string;
  readonly signalId?: string;
}

export type TaskFitResult =
  | {
      readonly ok: true;
      readonly comparable: boolean;
      readonly entries: readonly ScoredModel[];
    }
  | { readonly ok: false; readonly issues: readonly TaskFitIssue[] };

export interface RelativePosition {
  readonly position: number | null;
  readonly worse: number;
  readonly tiedPeers: number;
}

/**
 * Relative position among the other models in one comparable group.
 * otherValues must exclude the model being placed. A singleton has no position.
 */
export function relativePosition(
  value: number,
  otherValues: readonly number[],
  direction: SignalDirection,
): RelativePosition {
  if (otherValues.length === 0) {
    return { position: null, worse: 0, tiedPeers: 0 };
  }
  let worse = 0;
  let tiedPeers = 0;
  for (const other of otherValues) {
    if (other === value) {
      tiedPeers += 1;
      continue;
    }
    const isWorse = direction === 'higher' ? other < value : other > value;
    if (isWorse) worse += 1;
  }
  return {
    position: (worse + 0.5 * tiedPeers) / otherValues.length,
    worse,
    tiedPeers,
  };
}

interface DecimalValue {
  readonly numerator: bigint;
  readonly scale: number;
}

/** Recover the decimal written by the caller (shortest round-trip string) for exact sums. */
function decimalValue(value: number): DecimalValue | null {
  if (!Number.isFinite(value) || value < 0) return null;
  const text = value.toString();
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) return null;
  const whole = match[1];
  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? '0');
  const scale = fraction.length - exponent;
  const digits = BigInt(whole + fraction);
  if (scale >= 0) return { numerator: digits, scale };
  return { numerator: digits * 10n ** BigInt(-scale), scale: 0 };
}

function weightsTotalIsHundred(values: readonly DecimalValue[]): boolean {
  if (values.length === 0) return false;
  const maxScale = values.reduce((max, value) => Math.max(max, value.scale), 0);
  let total = 0n;
  for (const value of values) {
    total += value.numerator * 10n ** BigInt(maxScale - value.scale);
  }
  const target = 100n * 10n ** BigInt(maxScale);
  const difference = total >= target ? total - target : target - total;
  // Allow only binary floating-point noise (at most 1e-9), never a 0.01 gap.
  const tolerance = 10n ** BigInt(maxScale) / 1_000_000_000n;
  return difference <= tolerance;
}

/**
 * Positive finite weights totaling 100 within 1e-9 percentage points.
 * Accepts decimal splits such as 33.33/33.33/33.34 without binary float drift.
 */
export function areWeightsValid(weights: readonly number[]): boolean {
  if (weights.length === 0) return false;
  const values: DecimalValue[] = [];
  for (const weight of weights) {
    if (!Number.isFinite(weight) || weight <= 0) return false;
    const value = decimalValue(weight);
    if (!value) return false;
    values.push(value);
  }
  return weightsTotalIsHundred(values);
}

/**
 * Score one fixed reference group using relative positions (architecture §6.3).
 * This function is pure: callers pass the complete group and never rebuild it per view.
 */
export function scoreComparableGroup(group: ComparableGroup): TaskFitResult {
  const issues: TaskFitIssue[] = [];
  const modelIds = [...group.modelIds];

  if (modelIds.length === 0) {
    issues.push({ code: 'empty_group', message: 'reference group has no models' });
  }

  const seenModels = new Set<string>();
  for (const modelId of modelIds) {
    if (seenModels.has(modelId)) {
      issues.push({
        code: 'duplicate_model',
        message: `duplicate model ${modelId} in reference group`,
        modelId,
      });
    }
    seenModels.add(modelId);
  }

  const signals = [...group.signals];
  if (signals.length === 0) {
    issues.push({ code: 'no_signals', message: 'reference group has no signals' });
  }

  const seenSignals = new Set<string>();
  const weightDecimals = new Map<string, DecimalValue>();
  let allWeightsPositive = signals.length > 0;

  for (const signal of signals) {
    if (seenSignals.has(signal.signalId)) {
      issues.push({
        code: 'duplicate_signal',
        message: `duplicate signal ${signal.signalId}`,
        signalId: signal.signalId,
      });
    }
    seenSignals.add(signal.signalId);

    if (!Number.isFinite(signal.weight) || signal.weight <= 0) {
      allWeightsPositive = false;
      issues.push({
        code: 'invalid_weight',
        message: `signal ${signal.signalId} must have a positive weight`,
        signalId: signal.signalId,
      });
    } else {
      const decimal = decimalValue(signal.weight);
      if (!decimal) {
        allWeightsPositive = false;
        issues.push({
          code: 'invalid_weight',
          message: `signal ${signal.signalId} has an unreadable weight`,
          signalId: signal.signalId,
        });
      } else {
        weightDecimals.set(signal.signalId, decimal);
      }
    }

    for (const modelId of modelIds) {
      if (!Object.prototype.hasOwnProperty.call(signal.values, modelId)) {
        issues.push({
          code: 'missing_signal_value',
          message: `missing value for ${modelId} on ${signal.signalId}`,
          signalId: signal.signalId,
          modelId,
        });
        continue;
      }
      const raw: unknown = signal.values[modelId];
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        issues.push({
          code: 'invalid_signal_value',
          message: `non-finite value for ${modelId} on ${signal.signalId}`,
          signalId: signal.signalId,
          modelId,
        });
      }
    }
    for (const key of Object.keys(signal.values)) {
      if (!seenModels.has(key)) {
        issues.push({
          code: 'unexpected_signal_value',
          message: `value for model ${key} outside the reference group on ${signal.signalId}`,
          signalId: signal.signalId,
          modelId: key,
        });
      }
    }
  }

  if (allWeightsPositive) {
    const decimals = signals.map((signal) => weightDecimals.get(signal.signalId));
    if (
      decimals.some((decimal) => decimal === undefined) ||
      !weightsTotalIsHundred(decimals.filter((decimal): decimal is DecimalValue => decimal !== undefined))
    ) {
      issues.push({
        code: 'invalid_weight_total',
        message: 'signal weights must total exactly 100',
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  if (modelIds.length === 1) {
    return {
      ok: true,
      comparable: false,
      entries: [{ modelId: modelIds[0], taskFit: null, tied: false }],
    };
  }

  const orderedSignals = [...signals].sort((a, b) => compareStableIds(a.signalId, b.signalId));
  const weightValues = orderedSignals.map((signal) => {
    const decimal = weightDecimals.get(signal.signalId);
    if (!decimal) throw new Error(`missing validated weight for ${signal.signalId}`);
    return { signal, decimal };
  });
  const maxScale = weightValues.reduce((max, item) => Math.max(max, item.decimal.scale), 0);
  const scaledWeights = weightValues.map((item) => ({
    signal: item.signal,
    weight: item.decimal.numerator * 10n ** BigInt(maxScale - item.decimal.scale),
  }));
  const totalScaledWeight = scaledWeights.reduce((sum, item) => sum + item.weight, 0n);

  const fitNumerators = new Map<string, bigint>();
  for (const modelId of modelIds) fitNumerators.set(modelId, 0n);

  for (const { signal, weight } of scaledWeights) {
    for (const modelId of modelIds) {
      const value = signal.values[modelId];
      const otherValues = modelIds
        .filter((otherId) => otherId !== modelId)
        .map((otherId) => signal.values[otherId]);
      const relative = relativePosition(value, otherValues, signal.direction);
      const positionNumerator = BigInt(2 * relative.worse + relative.tiedPeers);
      const current = fitNumerators.get(modelId) ?? 0n;
      fitNumerators.set(modelId, current + weight * positionNumerator);
    }
  }

  const denominator = 2n * BigInt(modelIds.length - 1) * totalScaledWeight;
  const internal = modelIds
    .map((modelId) => ({
      modelId,
      numerator: fitNumerators.get(modelId) ?? 0n,
      taskFit: Number(fitNumerators.get(modelId) ?? 0n) / Number(denominator),
    }))
    .sort((a, b) => {
      if (a.numerator > b.numerator) return -1;
      if (a.numerator < b.numerator) return 1;
      return compareStableIds(a.modelId, b.modelId);
    });

  const numeratorCounts = new Map<bigint, number>();
  for (const entry of internal) {
    numeratorCounts.set(entry.numerator, (numeratorCounts.get(entry.numerator) ?? 0) + 1);
  }

  return {
    ok: true,
    comparable: true,
    entries: internal.map((entry) => ({
      modelId: entry.modelId,
      taskFit: entry.taskFit,
      tied: (numeratorCounts.get(entry.numerator) ?? 0) > 1,
    })),
  };
}
