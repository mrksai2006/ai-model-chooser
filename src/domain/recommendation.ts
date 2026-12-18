import type {
  Benchmark,
  Catalog,
  Evidence,
  Listing,
  Model,
  Provider,
  Score,
  Source,
  TaskRecipe,
} from './catalog.ts';
import { utcMillis } from './catalog-schema.ts';
import { DAY_MS, isCurrent, REVIEW_LIMITS_DAYS } from './expiry.ts';
import { compareStableIds } from './stable-order.ts';
import {
  areWeightsValid,
  relativePosition,
  scoreComparableGroup,
  type SignalDirection,
} from './task-fit.ts';

export const TASK_IDS = [
  'writing-resume',
  'coding',
  'reasoning-study',
  'chat',
  'vision',
] as const;
export const ACCESS_VIEWS = ['free', 'open', 'paid'] as const;
export const MAX_PICKS = 3;

export type TaskId = (typeof TASK_IDS)[number];
export type AccessView = (typeof ACCESS_VIEWS)[number];

export type ExclusionReason =
  | 'identity_unverified'
  | 'lifecycle_ineligible'
  | 'retired'
  | 'ambiguous_run'
  | 'missing_self_host_evidence'
  | 'no_rank_rights'
  | 'task_tag_missing'
  | 'no_task_evidence'
  | 'variant_unavailable'
  | 'capability_missing'
  | 'expired_offer'
  | 'no_matching_access'
  | 'route_not_actionable'
  | 'limit_missing';

export interface WhyContribution {
  readonly signalId: string;
  readonly evaluationId: string;
  readonly scoreId: string;
  readonly variant: string;
  readonly value: number;
  readonly position: number | null;
  readonly metric: string;
  readonly unit: Benchmark['unit'];
  readonly weight: number;
  readonly sourceType: 'independent' | 'self-reported';
  readonly evaluatedAt: string;
  readonly evidenceIds: readonly string[];
}

export interface WhyExplanation {
  readonly groupSize: number;
  readonly taskFit: number | null;
  readonly tied: boolean;
  readonly recipe: {
    readonly id: string;
    readonly version: number;
    readonly taskId: string;
  };
  readonly contributions: readonly WhyContribution[];
  readonly variants: readonly string[];
  readonly caveat: string;
  readonly evidenceIds: readonly string[];
}

export interface Shortfall {
  readonly missingPicks: number;
  readonly reasons: Readonly<Record<string, number>>;
}

export type Alternatives =
  | { readonly kind: 'models'; readonly modelIds: readonly string[] }
  | { readonly kind: 'catalog' };

export interface MethodologyInput {
  readonly evidenceSelectionRule: string;
  readonly dateWindow: NonNullable<TaskRecipe['dateWindow']>;
  readonly scoreIds: readonly string[];
  readonly taskId: string;
  readonly recipeId: string;
  readonly recipeVersion: number;
  readonly evaluationIds: readonly string[];
  readonly weights: Readonly<Record<string, number>>;
  readonly caveat: string;
  readonly groupSize: number;
  readonly variants: readonly string[];
  readonly requiredCapabilities: readonly string[];
}

export interface RecommendationCandidate {
  readonly modelId: string;
  readonly taskFit: number | null;
  readonly tied: boolean;
  readonly listingIds: readonly string[];
  readonly whyId: string;
}

export interface ViewResult {
  readonly access: AccessView;
  readonly candidates: readonly RecommendationCandidate[];
  readonly exclusions: Readonly<Record<string, number>>;
  readonly shortfall: Shortfall | null;
}

export interface TaskResult {
  readonly gap: {
    readonly code: 'invalid_recipe' | 'no_approved_recipe' | 'no_eligible_models';
    readonly recipeIds: readonly string[];
  } | null;
  readonly taskId: string;
  readonly recipe: TaskRecipe | null;
  readonly group: readonly {
    readonly modelId: string;
    readonly taskFit: number | null;
    readonly tied: boolean;
  }[];
  readonly methodology: MethodologyInput | null;
  readonly views: Readonly<Record<AccessView, ViewResult>>;
}

export interface CatalogSummary {
  readonly modelId: string;
  readonly name: string;
  readonly slug: string;
  readonly lifecycle: Model['lifecycle'] | 'retired';
  readonly rating: 'rated' | 'unrated';
}

export interface RecommendationListing {
  readonly providerId: string;
  readonly status: Listing['status'];
  readonly useUrl: string | null;
  readonly setupSteps: readonly string[];
  readonly billingType: Listing['billingType'];
  readonly freeSubtype: Listing['offer']['freeSubtype'] | null;
  readonly inputPerMillion: string | null;
  readonly outputPerMillion: string | null;
  readonly currency: string | null;
  readonly priceCheckedAt: string | null;
  readonly provider: string;
  readonly route: string;
  readonly terms: string | null;
  readonly limit: string;
  readonly verifiedAt: string;
  readonly validUntil: string;
  readonly evidenceIds: readonly string[];
}

export interface RecommendationEvidence {
  readonly label: string;
  readonly url: string;
  readonly observedAt: string;
}

export interface RecommendationResult {
  readonly coverage: {
    readonly releaseId: string;
    readonly asOf: string;
    readonly rows: readonly {
      readonly taskId: TaskId;
      readonly access: AccessView;
      readonly recipeVersion: number | null;
      readonly eligibleModelIds: readonly string[];
      readonly topPicks: readonly string[];
      readonly exclusions: ViewResult['exclusions'];
      readonly gap: TaskResult['gap'];
      readonly evidenceGaps: Readonly<Record<string, ExclusionReason>>;
    }[];
  };
  readonly releaseId: string;
  readonly asOf: string;
  readonly methodologyVersion: string;
  readonly tasks: Readonly<Record<string, TaskResult>>;
  readonly models: Readonly<Record<string, CatalogSummary>>;
  readonly alternatives: Readonly<
    Record<string, Readonly<Record<string, Readonly<Partial<Record<AccessView, Alternatives>>>>>>
  >;
  readonly listings: Readonly<Record<string, RecommendationListing>>;
  readonly reasons: Readonly<Record<string, WhyExplanation>>;
  readonly evidence: Readonly<Record<string, RecommendationEvidence>>;
}

interface CatalogData {
  readonly catalog: Catalog;
  readonly releaseAsOfMs: number;
  readonly providersById: ReadonlyMap<string, Provider>;
  readonly benchmarksById: ReadonlyMap<string, Benchmark>;
  readonly scoresByModel: ReadonlyMap<string, readonly Score[]>;
  readonly listingsByModel: ReadonlyMap<string, readonly Listing[]>;
  readonly evidenceById: ReadonlyMap<string, Evidence>;
  readonly sourcesById: ReadonlyMap<string, Source>;
  readonly ratingByModel: ReadonlyMap<string, 'rated' | 'unrated'>;
}

function parseTimestamp(value: string | undefined): number | null {
  if (value === undefined) return null;
  const ms = utcMillis(value);
  return Number.isFinite(ms) ? ms : null;
}

function nonEmpty(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasTokenPrice(listing: Listing): boolean {
  return listing.offer.inputPerMillion != null || listing.offer.outputPerMillion != null;
}

function hasDatedBillingTerms(listing: Listing, releaseAsOfMs: number): boolean {
  if (nonEmpty(listing.offer.terms)) return true;
  if (!hasTokenPrice(listing)) return false;
  if (!nonEmpty(listing.offer.currency)) return false;
  const priceCheckedAtMs = parseTimestamp(listing.offer.priceCheckedAt);
  return priceCheckedAtMs !== null && priceCheckedAtMs <= releaseAsOfMs;
}

function scoreHasRankingEvidence(
  score: Score,
  data: CatalogData,
): boolean {
  if (score.evidenceIds.length === 0) return false;
  for (const evidenceId of score.evidenceIds) {
    const evidence = data.evidenceById.get(evidenceId);
    if (!evidence) return false;
    const observedAtMs = parseTimestamp(evidence.observedAt);
    if (observedAtMs === null || observedAtMs > data.releaseAsOfMs) return false;
    const visited = new Set<string>();
    let sourceId: string | undefined = evidence.sourceId;
    while (sourceId) {
      const source = data.sourcesById.get(sourceId);
      if (!source?.permissions.ranking || visited.has(sourceId)) return false;
      visited.add(sourceId);
      sourceId = source.intermediaryOf;
    }
  }
  return true;
}

function scoreIsRankable(score: Score, benchmark: Benchmark, data: CatalogData): boolean {
  if (!Number.isFinite(score.value)) return false;
  if (!benchmark.variants.includes(score.variant)) return false;
  const [minimum, maximum] = benchmark.allowedRange;
  if (score.value < minimum || score.value > maximum) return false;
  const evaluatedAtMs = parseTimestamp(score.evaluatedAt);
  if (evaluatedAtMs === null || evaluatedAtMs > data.releaseAsOfMs) return false;
  return scoreHasRankingEvidence(score, data);
}

function buildCatalogData(catalog: Catalog, releaseAsOfMs: number): CatalogData {
  const providersById = new Map<string, Provider>();
  for (const provider of catalog.providers) providersById.set(provider.id, provider);

  const benchmarksById = new Map<string, Benchmark>();
  for (const benchmark of catalog.benchmarks) benchmarksById.set(benchmark.id, benchmark);

  const scoresByModel = new Map<string, Score[]>();
  for (const score of catalog.scores) {
    const list = scoresByModel.get(score.modelId) ?? [];
    list.push(score);
    scoresByModel.set(score.modelId, list);
  }

  const listingsByModel = new Map<string, Listing[]>();
  for (const listing of catalog.listings) {
    const list = listingsByModel.get(listing.modelId) ?? [];
    list.push(listing);
    listingsByModel.set(listing.modelId, list);
  }

  const evidenceById = new Map<string, Evidence>();
  for (const evidence of catalog.evidence) evidenceById.set(evidence.id, evidence);

  const sourcesById = new Map<string, Source>();
  for (const source of catalog.sources) sourcesById.set(source.id, source);

  const dataWithoutRatings: CatalogData = {
    catalog,
    releaseAsOfMs,
    providersById,
    benchmarksById,
    scoresByModel,
    listingsByModel,
    evidenceById,
    sourcesById,
    ratingByModel: new Map(),
  };

  const ratingByModel = new Map<string, 'rated' | 'unrated'>();
  for (const model of catalog.models) {
    let rating: 'rated' | 'unrated' = 'unrated';
    if (model.identityStatus === 'verified') {
      const scores = scoresByModel.get(model.id) ?? [];
      const hasRankable = scores.some((score) => {
        const benchmark = benchmarksById.get(score.benchmarkId);
        return benchmark !== undefined && scoreIsRankable(score, benchmark, dataWithoutRatings);
      });
      if (hasRankable) rating = 'rated';
    }
    ratingByModel.set(model.id, rating);
  }

  return { ...dataWithoutRatings, ratingByModel };
}

interface RecipeSignal {
  readonly evaluationId: string;
  readonly benchmark: Benchmark;
  readonly weight: number;
}

interface UsableRecipe {
  readonly recipe: TaskRecipe & Required<Pick<TaskRecipe, 'dateWindow' | 'evidenceSelectionRule'>>;
  readonly startMs: number;
  readonly endMs: number;
  readonly signals: readonly RecipeSignal[];
  readonly variants: readonly string[];
  readonly requiredCapabilities: readonly string[];
}

function findBenchmarkForEvaluation(data: CatalogData, evaluationId: string): Benchmark | null {
  const matches = data.catalog.benchmarks.filter((benchmark) =>
    benchmark.evaluationIds.includes(evaluationId),
  );
  if (matches.length !== 1) return null;
  return matches[0];
}

function resolveRecipe(data: CatalogData, selected: TaskRecipe[]): UsableRecipe | null {
  if (selected.length !== 1) return null;
  const recipe = selected[0];
  const { dateWindow, evidenceSelectionRule } = recipe;
  if (!dateWindow || (evidenceSelectionRule !== 'independent-first-latest' &&
    evidenceSelectionRule !== 'independent-only-latest')) return null;
  const startMs = utcMillis(dateWindow.start);
  const endMs = utcMillis(dateWindow.end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) return null;

  const evaluationIds = [...recipe.evaluationIds];
  if (evaluationIds.length === 0 || new Set(evaluationIds).size !== evaluationIds.length) {
    return null;
  }
  const weightKeys = Object.keys(recipe.weights);
  if (
    weightKeys.length !== evaluationIds.length ||
    !evaluationIds.every((evaluationId) =>
      Object.prototype.hasOwnProperty.call(recipe.weights, evaluationId),
    )
  ) {
    return null;
  }
  if (!areWeightsValid(evaluationIds.map((evaluationId) => recipe.weights[evaluationId]))) {
    return null;
  }

  const signals: RecipeSignal[] = [];
  const seenBenchmarkIds = new Set<string>();
  const seenUnderlyingEvaluations = new Set<string>();
  for (const evaluationId of [...evaluationIds].sort(compareStableIds)) {
    const benchmark = findBenchmarkForEvaluation(data, evaluationId);
    if (!benchmark) return null;
    if (!recipe.protocols.includes(benchmark.protocol)) return null;
    if (seenBenchmarkIds.has(benchmark.id)) return null;
    seenBenchmarkIds.add(benchmark.id);
    for (const underlying of benchmark.evaluationIds) {
      if (seenUnderlyingEvaluations.has(underlying)) return null;
      seenUnderlyingEvaluations.add(underlying);
    }
    signals.push({ evaluationId, benchmark, weight: recipe.weights[evaluationId] });
  }

  return {
    recipe: { ...recipe, dateWindow, evidenceSelectionRule },
    startMs,
    endMs,
    signals,
    variants: [...recipe.variants],
    requiredCapabilities: [...recipe.requiredCapabilities],
  };
}

type ScoreSelectionResult =
  | { readonly ok: true; readonly scores: ReadonlyMap<string, Score> }
  | { readonly ok: false; readonly reason: ExclusionReason };

function selectScoresForModel(
  model: Model,
  usable: UsableRecipe,
  data: CatalogData,
): ScoreSelectionResult {
  const scoresForModel = data.scoresByModel.get(model.id) ?? [];
  const selected = new Map<string, Score>();

  for (const signal of usable.signals) {
    const pool = scoresForModel.filter((score) => score.benchmarkId === signal.benchmark.id);
    if (!pool.length) return { ok: false, reason: 'no_task_evidence' };
    const variants = pool.filter((s) => usable.variants.includes(s.variant) &&
      model.supportedVariants.includes(s.variant) && signal.benchmark.variants.includes(s.variant));
    if (!variants.length) return { ok: false, reason: 'variant_unavailable' };
    const inWindow = variants.filter((score) => {
      const time = utcMillis(score.evaluatedAt);
      return usable.startMs <= time && time <= usable.endMs && time <= data.releaseAsOfMs &&
        (usable.recipe.evidenceSelectionRule !== 'independent-only-latest' ||
          score.sourceType === 'independent');
    });
    if (!inWindow.length) return { ok: false, reason: 'no_task_evidence' };
    const runs = inWindow.filter((s) => scoreIsRankable(s, signal.benchmark, data));
    if (!runs.length) return { ok: false, reason: 'no_rank_rights' };
    const ids = runs.flatMap((s) => s.runId ? [s.runId] : []);
    if (new Set(ids).size !== ids.length) return { ok: false, reason: 'ambiguous_run' };
    const independent = runs.filter((s) => s.sourceType === 'independent');
    const preferred = independent.length ? independent : runs;
    preferred.sort((a, b) => utcMillis(b.evaluatedAt) - utcMillis(a.evaluatedAt));
    if (preferred.length > 1 && utcMillis(preferred[0].evaluatedAt) === utcMillis(preferred[1].evaluatedAt)) {
      return { ok: false, reason: 'ambiguous_run' };
    }
    selected.set(signal.evaluationId, preferred[0]);
  }

  return { ok: true, scores: selected };
}

function modelGateReason(
  model: Model,
  taskId: string,
  nowMs: number,
): ExclusionReason | null {
  if (model.identityStatus !== 'verified') return 'identity_unverified';
  if (model.retiresAt !== undefined) {
    const retiresAtMs = parseTimestamp(model.retiresAt);
    if (retiresAtMs !== null && retiresAtMs <= nowMs) return 'retired';
  }
  if (model.lifecycle !== 'active' && model.lifecycle !== 'beta') {
    return 'lifecycle_ineligible';
  }
  if (!model.taskTags.includes(taskId)) return 'task_tag_missing';
  return null;
}

type RouteFailureReason = Extract<
  ExclusionReason,
  | 'missing_self_host_evidence'
  | 'lifecycle_ineligible'
  | 'expired_offer'
  | 'capability_missing'
  | 'variant_unavailable'
  | 'route_not_actionable'
  | 'limit_missing'
>;

// Documented reason policy when several route checks fail for one model in one view.
const ROUTE_FAILURE_PRIORITY: readonly RouteFailureReason[] = [
  'lifecycle_ineligible',
  'expired_offer',
  'missing_self_host_evidence',
  'capability_missing',
  'variant_unavailable',
  'route_not_actionable',
  'limit_missing',
];

function pickRouteFailureReason(failures: readonly RouteFailureReason[]): ExclusionReason {
  for (const reason of ROUTE_FAILURE_PRIORITY) {
    if (failures.includes(reason)) return reason;
  }
  return 'no_matching_access';
}

interface EligibleListing {
  readonly listing: Listing;
  readonly verifiedAtMs: number;
  readonly validUntilMs: number;
}

interface ViewRouteEvaluation {
  readonly eligible: EligibleListing[];
  readonly failures: RouteFailureReason[];
}

type RoutingByView = Record<AccessView, ViewRouteEvaluation>;

function listingMatchesAccess(
  listing: Listing,
  access: AccessView,
  releaseAsOfMs: number,
): boolean {
  const cloudRoute = listing.hosting === 'cloud' && listing.accessMethod !== 'local';
  if (access === 'free') {
    return (
      cloudRoute && listing.billingType === 'free' && nonEmpty(listing.offer.freeSubtype)
    );
  }
  if (access === 'open') {
    return listing.accessMethod === 'local' && listing.hosting === 'self-host';
  }
  return (
    cloudRoute &&
    (listing.billingType === 'paid' || listing.billingType === 'subscription') &&
    hasDatedBillingTerms(listing, releaseAsOfMs)
  );
}

function openSourceDeadlines(
  listing: Listing,
  model: Model,
  data: CatalogData,
): number[] | null {
  const deadlines: number[] = [];
  const selfHostLimitMs = REVIEW_LIMITS_DAYS.selfHostAndLicense * DAY_MS;

  const offerSource = data.sourcesById.get(listing.offer.sourceId);
  if (!offerSource) return null;
  const offerReviewedAtMs = parseTimestamp(offerSource.reviewedAt);
  if (offerReviewedAtMs === null) return null;
  deadlines.push(offerReviewedAtMs + selfHostLimitMs);

  for (const evidenceId of model.evidenceIds) {
    const evidence = data.evidenceById.get(evidenceId);
    if (!evidence) return null;
    const source = data.sourcesById.get(evidence.sourceId);
    if (!source) return null;
    const reviewedAtMs = parseTimestamp(source.reviewedAt);
    if (reviewedAtMs === null) return null;
    deadlines.push(reviewedAtMs + selfHostLimitMs);
  }

  return deadlines;
}

type ListingRouteResult =
  | { readonly ok: true; readonly verifiedAtMs: number; readonly validUntilMs: number }
  | { readonly ok: false; readonly reason: RouteFailureReason };

function evaluateListingRoute(
  listing: Listing,
  model: Model,
  access: AccessView,
  usable: UsableRecipe,
  requiredVariants: readonly string[],
  data: CatalogData,
  nowMs: number,
): ListingRouteResult {
  const failures: RouteFailureReason[] = [];
  if (listing.status !== 'active' && listing.status !== 'beta') failures.push('lifecycle_ineligible');
  if (access === 'open' && !(model.weightsUrl && model.licenseName && model.licenseUrl &&
    model.licenseCategory && model.selfHostDifficulty)) failures.push('missing_self_host_evidence');
  if (!nonEmpty(listing.mainLimit)) failures.push('limit_missing');

  const isLocal = listing.accessMethod === 'local';
  const hasAction = isLocal
    ? Array.isArray(listing.setupSteps) &&
      listing.setupSteps.length > 0 &&
      listing.setupSteps.every((step) => nonEmpty(step))
    : nonEmpty(listing.useUrl);
  if (!hasAction) failures.push('route_not_actionable');

  if (
    !usable.requiredCapabilities.every((capability) =>
      listing.capabilities.includes(capability),
    )
  ) {
    failures.push('capability_missing');
  }
  if (!requiredVariants.every((variant) => listing.supportedVariants.includes(variant))) {
    failures.push('variant_unavailable');
  }

  const verifiedAtMs = parseTimestamp(listing.offer.verifiedAt);
  const reviewByMs = parseTimestamp(listing.offer.reviewBy);
  if (verifiedAtMs === null || reviewByMs === null) {
    return { ok: false, reason: 'expired_offer' };
  }
  const deadlines = [reviewByMs];
  for (const date of [listing.offer.expiresAt, listing.retiresAt, model.retiresAt]) {
    if (date !== undefined) deadlines.push(utcMillis(date));
  }
  if (access === 'free') deadlines.push(verifiedAtMs + REVIEW_LIMITS_DAYS.freeOffer * DAY_MS);
  if (access === 'paid' && hasTokenPrice(listing)) {
    const checked = parseTimestamp(listing.offer.priceCheckedAt);
    if (checked === null || checked > data.releaseAsOfMs) failures.push('expired_offer');
    else deadlines.push(checked + REVIEW_LIMITS_DAYS.tokenPrice * DAY_MS);
  }
  if (access === 'open') {
    deadlines.push(verifiedAtMs + REVIEW_LIMITS_DAYS.selfHostAndLicense * DAY_MS);
    const reviews = openSourceDeadlines(listing, model, data);
    if (reviews === null) failures.push('expired_offer');
    else deadlines.push(...reviews);
  }
  const validUntilMs = Math.min(...deadlines);
  if (!isCurrent(verifiedAtMs, validUntilMs, nowMs)) failures.push('expired_offer');
  const reason = ROUTE_FAILURE_PRIORITY.find((candidate) => failures.includes(candidate));
  if (reason) return { ok: false, reason };
  return { ok: true, verifiedAtMs, validUntilMs };
}

function evaluateModelRoutes(
  model: Model,
  usable: UsableRecipe,
  selectedScores: ReadonlyMap<string, Score>,
  data: CatalogData,
  nowMs: number,
): RoutingByView {
  const requiredVariants = [
    ...new Set([...selectedScores.values()].map((score) => score.variant)),
  ].sort(compareStableIds);
  const result: RoutingByView = {
    free: { eligible: [], failures: [] },
    open: { eligible: [], failures: [] },
    paid: { eligible: [], failures: [] },
  };
  const modelListings = data.listingsByModel.get(model.id) ?? [];

  for (const access of ACCESS_VIEWS) {
    for (const listing of modelListings) {
      if (!listingMatchesAccess(listing, access, data.releaseAsOfMs)) continue;
      const outcome = evaluateListingRoute(
        listing,
        model,
        access,
        usable,
        requiredVariants,
        data,
        nowMs,
      );
      if (outcome.ok) {
        result[access].eligible.push({
          listing,
          verifiedAtMs: outcome.verifiedAtMs,
          validUntilMs: outcome.validUntilMs,
        });
      } else {
        result[access].failures.push(outcome.reason);
      }
    }
    result[access].eligible.sort((a, b) => {
      if (a.verifiedAtMs !== b.verifiedAtMs) return b.verifiedAtMs - a.verifiedAtMs;
      return compareStableIds(a.listing.id, b.listing.id);
    });
  }

  return result;
}

interface GroupModelOutcome {
  readonly kind: 'group';
  readonly selectedScores: ReadonlyMap<string, Score>;
  readonly routes: RoutingByView;
}

interface ExcludedModelOutcome {
  readonly kind: 'excluded';
  readonly reason: ExclusionReason;
}

type ModelOutcome = GroupModelOutcome | ExcludedModelOutcome;

function evaluateModelOutcome(
  model: Model,
  taskId: string,
  usable: UsableRecipe,
  data: CatalogData,
  nowMs: number,
): ModelOutcome {
  const gate = modelGateReason(model, taskId, nowMs);
  if (gate !== null) return { kind: 'excluded', reason: gate };

  const selection = selectScoresForModel(model, usable, data);
  if (!selection.ok) return { kind: 'excluded', reason: selection.reason };

  const routes = evaluateModelRoutes(model, usable, selection.scores, data, nowMs);
  const hasUsableRoute = ACCESS_VIEWS.some(
    (access) => routes[access].eligible.length > 0,
  );
  if (!hasUsableRoute) {
    const failures = ACCESS_VIEWS.flatMap((access) => routes[access].failures);
    return { kind: 'excluded', reason: pickRouteFailureReason(failures) };
  }

  return { kind: 'group', selectedScores: selection.scores, routes };
}

function createEmptyTask(taskId: string, selected: TaskRecipe[]): TaskResult {
  const emptyView = (access: AccessView): ViewResult => ({
    access,
    candidates: [],
    exclusions: {},
    shortfall: { missingPicks: MAX_PICKS, reasons: {} },
  });
  return {
    taskId,
    gap: { code: selected.length ? 'invalid_recipe' : 'no_approved_recipe',
      recipeIds: selected.map((recipe) => recipe.id).sort(compareStableIds) },
    recipe: null,
    group: [],
    methodology: null,
    views: {
      free: emptyView('free'),
      open: emptyView('open'),
      paid: emptyView('paid'),
    },
  };
}

function sortedRecord<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  const result: Record<string, T> = {};
  for (const key of Object.keys(record).sort(compareStableIds)) {
    result[key] = record[key];
  }
  return result;
}

interface CandidateInfo {
  readonly modelId: string;
  readonly taskFit: number | null;
  readonly tied: boolean;
  readonly whyId: string;
  readonly outcome: GroupModelOutcome;
}

export function recommendCatalog(
  catalog: Catalog,
  options: { readonly nowMs: number },
): RecommendationResult {
  const releaseAsOfMs = utcMillis(catalog.release.asOf);
  const nowMs = options.nowMs;
  const data = buildCatalogData(catalog, releaseAsOfMs);

  const tasks: Record<string, TaskResult> = {};
  const rows: RecommendationResult['coverage']['rows'][number][] = [];
  const alternatives: Record<
    string,
    Record<string, Partial<Record<AccessView, Alternatives>>>
  > = {};
  const listings: Record<string, RecommendationListing> = {};
  const reasons: Record<string, WhyExplanation> = {};
  const evidence: Record<string, RecommendationEvidence> = {};

  const registerEvidence = (evidenceId: string): void => {
    if (evidence[evidenceId] !== undefined) return;
    const record = data.evidenceById.get(evidenceId);
    if (!record) return;
    const source = data.sourcesById.get(record.sourceId);
    evidence[evidenceId] = {
      label: source?.publisher ?? record.sourceId,
      url: record.url,
      observedAt: record.observedAt,
    };
  };

  const registerListing = (listing: Listing, validUntilMs: number): void => {
    if (listings[listing.id] !== undefined) return;
    const provider = data.providersById.get(listing.providerId);
    listings[listing.id] = {
      providerId: listing.providerId,
      status: listing.status,
      useUrl: listing.useUrl ?? null,
      setupSteps: [...(listing.setupSteps ?? [])],
      billingType: listing.billingType,
      freeSubtype: listing.offer.freeSubtype ?? null,
      inputPerMillion: listing.offer.inputPerMillion ?? null,
      outputPerMillion: listing.offer.outputPerMillion ?? null,
      currency: listing.offer.currency ?? null,
      priceCheckedAt: listing.offer.priceCheckedAt ?? null,
      provider: provider?.name ?? listing.providerId,
      route: listing.accessMethod,
      terms: listing.offer.terms ?? null,
      limit: listing.mainLimit,
      verifiedAt: listing.offer.verifiedAt,
      validUntil: new Date(validUntilMs).toISOString(),
      evidenceIds: [...listing.evidenceIds].sort(compareStableIds),
    };
    for (const evidenceId of listing.evidenceIds) registerEvidence(evidenceId);
  };

  const setAlternative = (
    modelId: string,
    taskId: string,
    access: AccessView,
    value: Alternatives,
  ): void => {
    const byTask = alternatives[modelId] ?? {};
    alternatives[modelId] = byTask;
    const byAccess = byTask[taskId] ?? {};
    byTask[taskId] = byAccess;
    byAccess[access] = value;
  };

  for (const taskId of TASK_IDS) {
    const selected = catalog.recipes.filter((r) => r.taskId === taskId &&
      catalog.release.recipeVersions[r.id] === r.version);
    const usable = resolveRecipe(data, selected);
    if (!usable) {
      tasks[taskId] = createEmptyTask(taskId, selected);
      for (const access of ACCESS_VIEWS) {
        rows.push({ taskId, access, recipeVersion: null, eligibleModelIds: [], topPicks: [],
          exclusions: {}, gap: tasks[taskId].gap, evidenceGaps: {} });
      }
      continue;
    }

    const outcomes = new Map<string, ModelOutcome>();
    for (const model of catalog.models) {
      outcomes.set(model.id, evaluateModelOutcome(model, taskId, usable, data, nowMs));
    }

    const groupModels = catalog.models.filter(
      (model) => outcomes.get(model.id)?.kind === 'group',
    );
    const groupModelIds = groupModels.map((model) => model.id);

    const valuesBySignal = new Map<string, Record<string, number>>();
    for (const signal of usable.signals) {
      const values: Record<string, number> = {};
      for (const model of groupModels) {
        const outcome = outcomes.get(model.id);
        if (!outcome || outcome.kind !== 'group') continue;
        const score = outcome.selectedScores.get(signal.evaluationId);
        if (score) values[model.id] = score.value;
      }
      valuesBySignal.set(signal.evaluationId, values);
    }

    const scoringResult =
      groupModels.length === 0
        ? ({ ok: true, comparable: false, entries: [] } as const)
        : scoreComparableGroup({
            modelIds: groupModelIds,
            signals: usable.signals.map((signal) => {
              const values = valuesBySignal.get(signal.evaluationId) ?? {};
              const direction: SignalDirection = signal.benchmark.direction;
              return {
                signalId: signal.evaluationId,
                direction,
                weight: signal.weight,
                values,
              };
            }),
          });

    if (!scoringResult.ok) {
      throw new Error(`Invalid group for ${usable.recipe.id}: ${JSON.stringify(scoringResult.issues)}`);
    }

    const gap: TaskResult['gap'] = groupModels.length ? null : {
      code: 'no_eligible_models', recipeIds: [usable.recipe.id],
    };

    const candidateInfos: CandidateInfo[] = [];
    for (const entry of scoringResult.entries) {
      const outcome = outcomes.get(entry.modelId);
      if (!outcome || outcome.kind !== 'group') continue;

      const contributions: WhyContribution[] = [];
      for (const signal of usable.signals) {
        const score = outcome.selectedScores.get(signal.evaluationId);
        const values = valuesBySignal.get(signal.evaluationId);
        if (!score || !values) continue;
        const otherValues = groupModelIds
          .filter((modelId) => modelId !== entry.modelId)
          .map((modelId) => values[modelId]);
        const relative = relativePosition(
          values[entry.modelId],
          otherValues,
          signal.benchmark.direction,
        );
        contributions.push({
          signalId: signal.evaluationId,
          evaluationId: signal.evaluationId,
          scoreId: score.id,
          variant: score.variant,
          value: score.value,
          metric: signal.benchmark.metric,
          unit: signal.benchmark.unit,
          position: relative.position,
          weight: signal.weight,
          sourceType: score.sourceType,
          evaluatedAt: score.evaluatedAt,
          evidenceIds: [...score.evidenceIds].sort(compareStableIds),
        });
      }

      const evidenceIdSet = new Set<string>();
      for (const contribution of contributions) {
        for (const evidenceId of contribution.evidenceIds) evidenceIdSet.add(evidenceId);
      }
      const evidenceIds = [...evidenceIdSet].sort(compareStableIds);
      const variants = [
        ...new Set(contributions.map((contribution) => contribution.variant)),
      ].sort(compareStableIds);

      const whyId = [
        taskId,
        `${usable.recipe.id}@${usable.recipe.version}`,
        entry.modelId,
        ...contributions.map(
          (contribution) => `${contribution.signalId}=${contribution.scoreId}`,
        ),
      ].join('|');

      reasons[whyId] = {
        groupSize: groupModelIds.length,
        taskFit: entry.taskFit,
        tied: entry.tied,
        recipe: {
          id: usable.recipe.id,
          version: usable.recipe.version,
          taskId,
        },
        contributions,
        variants,
        caveat: usable.recipe.explanation,
        evidenceIds,
      };
      for (const evidenceId of evidenceIds) registerEvidence(evidenceId);

      candidateInfos.push({
        modelId: entry.modelId,
        taskFit: entry.taskFit,
        tied: entry.tied,
        whyId,
        outcome,
      });
    }

    const buildView = (access: AccessView): ViewResult => {
      const candidates: RecommendationCandidate[] = [];
      for (const candidate of candidateInfos) {
        const routeEvaluation = candidate.outcome.routes[access];
        if (routeEvaluation.eligible.length === 0) continue;
        const listingIds: string[] = [];
        for (const eligible of routeEvaluation.eligible) {
          listingIds.push(eligible.listing.id);
          registerListing(eligible.listing, eligible.validUntilMs);
        }
        candidates.push({
          modelId: candidate.modelId,
          taskFit: candidate.taskFit,
          tied: candidate.tied,
          listingIds,
          whyId: candidate.whyId,
        });
      }

      for (const candidate of candidates) {
        const otherModelIds = candidates
          .filter((other) => other.modelId !== candidate.modelId)
          .map((other) => other.modelId);
        const alternative: Alternatives =
          otherModelIds.length === 0
            ? { kind: 'catalog' }
            : { kind: 'models', modelIds: otherModelIds };
        setAlternative(candidate.modelId, taskId, access, alternative);
      }

      const counts = new Map<string, number>();
      const evidenceGaps: Record<string, ExclusionReason> = Object.create(null);
      for (const model of catalog.models) {
        const outcome = outcomes.get(model.id);
        if (!outcome) continue;
        let reason: ExclusionReason | null = null;
        if (outcome.kind === 'excluded') {
          reason = outcome.reason;
        } else if (outcome.routes[access].eligible.length === 0) {
          reason = pickRouteFailureReason(outcome.routes[access].failures);
        }
        if (reason !== null) {
          counts.set(reason, (counts.get(reason) ?? 0) + 1);
          evidenceGaps[model.id] = reason;
        }
      }

      const exclusions: Record<string, number> = {};
      for (const reason of [...counts.keys()].sort(compareStableIds)) {
        exclusions[reason] = counts.get(reason) ?? 0;
      }

      const missingPicks = Math.max(
        0,
        MAX_PICKS - Math.min(MAX_PICKS, candidates.length),
      );
      const shortfall: Shortfall | null =
        missingPicks > 0 ? { missingPicks, reasons: exclusions } : null;

      const eligibleModelIds = candidates.map((candidate) => candidate.modelId);
      rows.push({ taskId, access, recipeVersion: usable.recipe.version, eligibleModelIds,
        topPicks: eligibleModelIds.slice(0, MAX_PICKS), exclusions, gap,
        evidenceGaps: sortedRecord(evidenceGaps) });
      return { access, candidates, exclusions, shortfall };
    };

    const views: Record<AccessView, ViewResult> = {
      free: buildView('free'),
      open: buildView('open'),
      paid: buildView('paid'),
    };

    const weights: Record<string, number> = {};
    for (const signal of usable.signals) {
      weights[signal.evaluationId] = signal.weight;
    }
    const methodology: MethodologyInput = {
      dateWindow: usable.recipe.dateWindow,
      evidenceSelectionRule: usable.recipe.evidenceSelectionRule,
      scoreIds: candidateInfos.flatMap(({ whyId }) => reasons[whyId].contributions.map((c) => c.scoreId)),
      taskId,
      recipeId: usable.recipe.id,
      recipeVersion: usable.recipe.version,
      evaluationIds: usable.signals.map((signal) => signal.evaluationId),
      weights,
      caveat: usable.recipe.explanation,
      groupSize: scoringResult.entries.length,
      variants: [...usable.recipe.variants],
      requiredCapabilities: [...usable.requiredCapabilities],
    };

    tasks[taskId] = {
      gap,
      taskId,
      recipe: usable.recipe,
      group: scoringResult.entries.map((entry) => ({
        modelId: entry.modelId,
        taskFit: entry.taskFit,
        tied: entry.tied,
      })),
      methodology,
      views,
    };
  }

  const models: Record<string, CatalogSummary> = {};
  const orderedModels = [...catalog.models].sort((a, b) =>
    compareStableIds(a.id, b.id),
  );
  for (const model of orderedModels) {
    models[model.id] = {
      modelId: model.id,
      name: model.name,
      slug: model.slug,
      lifecycle: model.retiresAt && utcMillis(model.retiresAt) <= nowMs ? 'retired' : model.lifecycle,
      rating: data.ratingByModel.get(model.id) ?? 'unrated',
    };
  }

  return {
    coverage: { releaseId: catalog.release.releaseId, asOf: catalog.release.asOf, rows },
    releaseId: catalog.release.releaseId,
    asOf: catalog.release.asOf,
    methodologyVersion: catalog.release.methodologyVersion,
    tasks,
    models,
    alternatives,
    listings: sortedRecord(listings),
    reasons: sortedRecord(reasons),
    evidence: sortedRecord(evidence),
  };
}
