// Synthetic Phase 4 fixtures only. No real provider data and no secrets.
// Fixed around P4_T0 so eligibility and expiry checks are repeatable.

import type { Catalog } from '../../../src/domain/catalog';

export const P4_T0 = '2026-01-05T12:00:00.000Z';
export const P4_T0_MS = Date.parse(P4_T0);
export const P4_DAY_MS = 86_400_000;
export const P4_EVALUATED_AT = '2026-01-02T00:00:00.000Z';

export function isoAtOffset(offsetMs: number): string {
  return new Date(P4_T0_MS + offsetMs).toISOString();
}

export function isoDaysFromT0(days: number): string {
  return isoAtOffset(days * P4_DAY_MS);
}

export interface P4EvalSpec {
  direction?: 'higher' | 'lower';
  variants?: string[];
  protocol?: string;
  benchmarkId?: string;
  unit?: Catalog['benchmarks'][number]['unit'];
  metric?: string;
  allowedRange?: [number, number];
}

export interface P4RecipeSpec {
  taskId: string;
  id?: string;
  version?: number;
  /** False leaves the recipe out of release.recipeVersions. */
  approved?: boolean;
  evaluationIds?: string[];
  evals?: Record<string, P4EvalSpec>;
  weights?: Record<string, number>;
  variants?: string[];
  requiredCapabilities?: string[];
  protocols?: string[];
  explanation?: string;
  evidenceSelectionRule?: string;
}

export interface P4SourceSpec {
  reviewedAt?: string;
  publisher?: string;
  permissions?: Partial<Catalog['sources'][number]['permissions']>;
}

export interface P4OfferSpec {
  freeSubtype?: 'always-free' | 'free-tier' | 'rate-limited' | null;
  terms?: string;
  verifiedAt?: string;
  reviewBy?: string;
  expiresAt?: string;
  currency?: string;
  inputPerMillion?: string | null;
  outputPerMillion?: string | null;
  priceCheckedAt?: string;
  sourceId?: string;
}

export interface P4ListingSpec {
  id: string;
  providerId?: string;
  billingType?: 'free' | 'paid' | 'subscription';
  status?: Catalog['listings'][number]['status'];
  retiresAt?: string;
  accessMethod?: 'web-chat' | 'coding-tool' | 'api' | 'local';
  hosting?: 'cloud' | 'self-host';
  supportedVariants?: string[];
  capabilities?: string[];
  contextTokens?: number;
  mainLimit?: string;
  signupRequired?: boolean;
  trainingPolicy?: 'yes' | 'no' | 'unknown';
  useUrl?: string | null;
  setupSteps?: string[] | null;
  externalProductId?: string;
  plan?: string;
  evidenceIds?: string[];
  offer?: P4OfferSpec;
}

export interface P4ScoreSpec {
  evaluationId: string;
  value: number;
  variant?: string;
  id?: string;
  evaluatedAt?: string;
  sourceType?: 'independent' | 'self-reported';
  runId?: string;
  evidenceIds?: string[];
  sourceId?: string;
}

export interface P4ModelSpec {
  id: string;
  slug?: string;
  name?: string;
  developer?: string;
  release?: string;
  identityStatus?: 'verified' | 'provisional' | 'unverified';
  taskTags?: string[];
  lifecycle?: 'active' | 'beta' | 'deprecated' | 'retiring';
  retiresAt?: string;
  capabilities?: string[];
  supportedVariants?: string[];
  weightsUrl?: string;
  licenseName?: string;
  licenseUrl?: string;
  licenseCategory?: 'permissive' | 'copyleft' | 'restricted' | 'proprietary';
  selfHostDifficulty?: 'easy' | 'moderate' | 'hard';
  evidenceIds?: string[];
  evidenceSourceId?: string;
  scores?: P4ScoreSpec[];
  listings?: P4ListingSpec[];
}

export interface P4CatalogSpec {
  releaseId?: string;
  asOf?: string;
  methodologyVersion?: string;
  recipes?: P4RecipeSpec[];
  models?: P4ModelSpec[];
  sources?: Record<string, P4SourceSpec>;
  providers?: Record<string, { name?: string; freeProvider?: boolean }>;
}

function addDays(timestamp: string, days: number): string {
  return new Date(Date.parse(timestamp) + days * P4_DAY_MS).toISOString();
}

function providerDefaults(id: string): string {
  if (id === 'provider-free') return 'FreeHost';
  if (id === 'provider-paid') return 'PaidAPI';
  if (id === 'provider-local') return 'LocalStack';
  return `Provider ${id}`;
}

export function makeP4Catalog(spec: P4CatalogSpec = {}): Catalog {
  const asOf = spec.asOf ?? P4_T0;
  const recipeSpecs = spec.recipes ?? [{ taskId: 'coding' }];
  const modelSpecs = spec.models ?? [];

  const defaultTaskTags = [...new Set(recipeSpecs.map((recipe) => recipe.taskId))];
  if (defaultTaskTags.length === 0) defaultTaskTags.push('coding');

  const providers = new Map<string, Catalog['providers'][number]>();
  const ensureProvider = (id: string) => {
    if (providers.has(id)) return;
    const override = spec.providers?.[id] ?? {};
    providers.set(id, {
      id,
      name: override.name ?? providerDefaults(id),
      url: `https://${id}.example`,
      freeProvider: override.freeProvider ?? id === 'provider-free',
    });
  };

  const benchmarksById = new Map<string, Catalog['benchmarks'][number]>();
  const evalMeta = new Map<string, { benchmarkId: string; variants: string[] }>();

  const ensureBenchmark = (
    evaluationId: string,
    meta: P4EvalSpec = {},
    fallbackVariants: readonly string[] = ['standard'],
    fallbackProtocol = 'single-turn',
  ): string => {
    const existing = evalMeta.get(evaluationId);
    if (existing) return existing.benchmarkId;
    const benchmarkId = meta.benchmarkId ?? `benchmark-${evaluationId}`;
    const variants = [...(meta.variants ?? fallbackVariants)];
    if (!benchmarksById.has(benchmarkId)) {
      benchmarksById.set(benchmarkId, {
        id: benchmarkId,
        name: `Synthetic ${evaluationId}`,
        version: '2026.1',
        protocol: meta.protocol ?? fallbackProtocol,
        metric: meta.metric ?? 'score',
        unit: meta.unit ?? 'percent',
        direction: meta.direction ?? 'higher',
        allowedRange: meta.allowedRange ?? [0, 100],
        evaluationIds: [evaluationId],
        variants,
      });
    }
    evalMeta.set(evaluationId, { benchmarkId, variants });
    return benchmarkId;
  };

  const sources = new Map<string, Catalog['sources'][number]>();
  const ensureSource = (id: string) => {
    if (sources.has(id)) return;
    const override = spec.sources?.[id] ?? {};
    const publisher = override.publisher ?? `Publisher ${id}`;
    sources.set(id, {
      id,
      publisher,
      url: `https://${id}.example`,
      termsUrl: `https://${id}.example/terms`,
      attribution: publisher,
      reviewedAt: override.reviewedAt ?? asOf,
      permissions: {
        publicStorage: true,
        display: true,
        ranking: true,
        history: true,
        export: true,
        ...(override.permissions ?? {}),
      },
    });
  };

  const evidence = new Map<string, Catalog['evidence'][number]>();
  const addEvidence = (
    id: string,
    sourceId: string,
    url: string,
    fields: readonly string[],
    observedAt: string,
  ) => {
    ensureSource(sourceId);
    if (evidence.has(id)) return;
    evidence.set(id, {
      id,
      sourceId,
      url,
      fields: [...fields],
      observedAt,
    });
  };

  const recipes: Catalog['recipes'][number][] = [];
  const recipeVersions: Record<string, number> = {};
  for (const recipeSpec of recipeSpecs) {
    const evaluationIds = recipeSpec.evaluationIds ?? [`eval-${recipeSpec.taskId}`];
    const recipeVariants = recipeSpec.variants ?? ['standard'];
    for (const evaluationId of evaluationIds) {
      ensureBenchmark(
        evaluationId,
        recipeSpec.evals?.[evaluationId] ?? {},
        recipeVariants,
        recipeSpec.protocols?.[0] ?? 'single-turn',
      );
    }
    const recipeId = recipeSpec.id ?? `recipe-${recipeSpec.taskId}`;
    const version = recipeSpec.version ?? 1;
    const recipe: Catalog['recipes'][number] = {
      id: recipeId,
      version,
      taskId: recipeSpec.taskId,
      requiredCapabilities: [...(recipeSpec.requiredCapabilities ?? [])],
      evaluationIds: [...evaluationIds],
      protocols: [...(recipeSpec.protocols ?? ['single-turn'])],
      variants: [...recipeVariants],
      evidenceSelectionRule: recipeSpec.evidenceSelectionRule ?? 'independent-first-latest',
      dateWindow: { start: '2026-01-01T00:00:00.000Z', end: asOf },
      weights: { ...(recipeSpec.weights ?? { [evaluationIds[0]]: 100 }) },
      explanation: recipeSpec.explanation ?? `Synthetic ${recipeSpec.taskId} proxy.`,
    };
    recipes.push(recipe);
    if (recipeSpec.approved !== false) {
      recipeVersions[recipeId] = version;
    }
  }

  const listings: Catalog['listings'][number][] = [];
  const scores: Catalog['scores'][number][] = [];
  const models: Catalog['models'][number][] = [];

  for (const modelSpec of modelSpecs) {
    const modelVariants = modelSpec.supportedVariants ?? ['standard'];
    const evidenceSourceId = modelSpec.evidenceSourceId ?? 'source-owner';
    const modelEvidenceIds =
      modelSpec.evidenceIds && modelSpec.evidenceIds.length > 0
        ? [...modelSpec.evidenceIds]
        : [`evidence-model-${modelSpec.id}`];
    for (const evidenceId of modelEvidenceIds) {
      addEvidence(
        evidenceId,
        evidenceSourceId,
        `https://evidence.example/model/${encodeURIComponent(modelSpec.id)}/${encodeURIComponent(evidenceId)}`,
        ['name', 'release', 'weights', 'license', 'selfHostDifficulty', 'capabilities'],
        asOf,
      );
    }

    models.push({
      id: modelSpec.id,
      slug: modelSpec.slug ?? modelSpec.id,
      name: modelSpec.name ?? modelSpec.id,
      developer: modelSpec.developer ?? 'Example Developer',
      release: modelSpec.release ?? '2025-12-01',
      identityStatus: modelSpec.identityStatus ?? 'verified',
      taskTags:
        modelSpec.taskTags && modelSpec.taskTags.length > 0
          ? [...modelSpec.taskTags]
          : [...defaultTaskTags],
      lifecycle: modelSpec.lifecycle ?? 'active',
      ...(modelSpec.retiresAt !== undefined ? { retiresAt: modelSpec.retiresAt } : {}),
      capabilities: [...(modelSpec.capabilities ?? ['reasoning'])],
      supportedVariants: [...modelVariants],
      evidenceIds: modelEvidenceIds,
      ...(modelSpec.weightsUrl !== undefined ? { weightsUrl: modelSpec.weightsUrl } : {}),
      ...(modelSpec.licenseName !== undefined ? { licenseName: modelSpec.licenseName } : {}),
      ...(modelSpec.licenseUrl !== undefined ? { licenseUrl: modelSpec.licenseUrl } : {}),
      ...(modelSpec.licenseCategory !== undefined
        ? { licenseCategory: modelSpec.licenseCategory }
        : {}),
      ...(modelSpec.selfHostDifficulty !== undefined
        ? { selfHostDifficulty: modelSpec.selfHostDifficulty }
        : {}),
    });

    for (const scoreSpec of modelSpec.scores ?? []) {
      const benchmarkId = ensureBenchmark(scoreSpec.evaluationId);
      const variant = scoreSpec.variant ?? 'standard';
      const scoreId =
        scoreSpec.id ?? `score-${modelSpec.id}-${scoreSpec.evaluationId}${variant === 'standard' ? '' : `-${variant}`}`;
      const evaluatedAt = scoreSpec.evaluatedAt ?? P4_EVALUATED_AT;
      let scoreEvidenceIds = scoreSpec.evidenceIds;
      if (!scoreEvidenceIds || scoreEvidenceIds.length === 0) {
        const evidenceId = `evidence-score-${scoreId}`;
        addEvidence(
          evidenceId,
          scoreSpec.sourceId ?? 'source-owner',
          `https://evidence.example/score/${encodeURIComponent(scoreId)}`,
          ['value'],
          evaluatedAt,
        );
        scoreEvidenceIds = [evidenceId];
      }
      scores.push({
        id: scoreId,
        modelId: modelSpec.id,
        benchmarkId,
        value: scoreSpec.value,
        variant,
        evaluatedAt,
        sourceType: scoreSpec.sourceType ?? 'independent',
        ...(scoreSpec.runId !== undefined ? { runId: scoreSpec.runId } : {}),
        evidenceIds: scoreEvidenceIds,
      });
    }

    for (const listingSpec of modelSpec.listings ?? []) {
      const offerSpec = listingSpec.offer ?? {};
      const billingType = listingSpec.billingType ?? 'free';
      const accessMethod =
        listingSpec.accessMethod ?? (billingType === 'free' ? 'web-chat' : 'api');
      const hosting =
        listingSpec.hosting ?? (accessMethod === 'local' ? 'self-host' : 'cloud');
      const providerId =
        listingSpec.providerId ??
        (accessMethod === 'local'
          ? 'provider-local'
          : billingType === 'free'
            ? 'provider-free'
            : 'provider-paid');
      ensureProvider(providerId);

      const verifiedAt = offerSpec.verifiedAt ?? asOf;
      const reviewBy = offerSpec.reviewBy ?? addDays(verifiedAt, 14);
      const trainingPolicy = listingSpec.trainingPolicy ?? 'unknown';
      const sourceId = offerSpec.sourceId ?? 'source-owner';

      const offer: Catalog['listings'][number]['offer'] = {
        verifiedAt,
        reviewBy,
        sourceId,
      };
      if (offerSpec.expiresAt !== undefined) offer.expiresAt = offerSpec.expiresAt;
      if (offerSpec.freeSubtype === null) {
        // A free subtype is required for schema-valid free offers; callers that pass
        // null intentionally get a schema-level failure from validateCatalog.
      } else if (billingType === 'free') {
        offer.freeSubtype = offerSpec.freeSubtype ?? 'always-free';
      }

      if (billingType === 'subscription') {
        offer.terms = offerSpec.terms ?? 'USD 20 per month';
      } else if (billingType === 'paid') {
        const hasExplicitPrice =
          offerSpec.inputPerMillion !== undefined || offerSpec.outputPerMillion !== undefined;
        const inputPerMillion = hasExplicitPrice
          ? (offerSpec.inputPerMillion ?? null)
          : '0.25';
        const outputPerMillion = hasExplicitPrice
          ? (offerSpec.outputPerMillion ?? null)
          : '0.75';
        const hasPrice = inputPerMillion !== null || outputPerMillion !== null;
        if (hasPrice) {
          offer.inputPerMillion = inputPerMillion;
          offer.outputPerMillion = outputPerMillion;
          offer.currency = offerSpec.currency ?? 'USD';
          offer.priceCheckedAt = offerSpec.priceCheckedAt ?? verifiedAt;
        }
        const terms = offerSpec.terms ?? (hasPrice ? undefined : 'Billed by provider');
        if (terms !== undefined) offer.terms = terms;
      }

      const listingEvidenceIds =
        listingSpec.evidenceIds && listingSpec.evidenceIds.length > 0
          ? [...listingSpec.evidenceIds]
          : [`evidence-listing-${listingSpec.id}`];
      for (const evidenceId of listingEvidenceIds) {
        const fields = [billingType === 'free' ? 'freeSubtype' : 'price', 'limits'];
        if (trainingPolicy !== 'unknown') fields.push('trainingPolicy');
        addEvidence(
          evidenceId,
          sourceId,
          `https://evidence.example/listing/${encodeURIComponent(listingSpec.id)}/${encodeURIComponent(evidenceId)}`,
          fields,
          verifiedAt,
        );
      }

      const supportedVariants = listingSpec.supportedVariants ?? [modelVariants[0]];
      const useUrl =
        accessMethod === 'local'
          ? null
          : listingSpec.useUrl === undefined
            ? `https://provider.example/${listingSpec.id}`
            : listingSpec.useUrl;
      const setupSteps =
        accessMethod === 'local'
          ? (listingSpec.setupSteps ?? ['Download weights and run the local server.'])
          : listingSpec.setupSteps === null
            ? null
            : (listingSpec.setupSteps ?? null);

      listings.push({
        id: listingSpec.id,
        modelId: modelSpec.id,
        providerId,
        externalProductId: listingSpec.externalProductId ?? `${providerId}-${listingSpec.id}`,
        plan: listingSpec.plan ?? 'standard',
        accessMethod,
        hosting,
        billingType,
        status: listingSpec.status ?? 'active',
        ...(listingSpec.retiresAt ? { retiresAt: listingSpec.retiresAt } : {}),
        supportedVariants,
        capabilities: [...(listingSpec.capabilities ?? [])],
        contextTokens: listingSpec.contextTokens ?? 128000,
        mainLimit: listingSpec.mainLimit ?? 'Synthetic limit',
        signupRequired: listingSpec.signupRequired ?? false,
        trainingPolicy,
        ...(useUrl !== null ? { useUrl } : {}),
        ...(setupSteps && setupSteps.length > 0 ? { setupSteps } : {}),
        evidenceIds: listingEvidenceIds,
        offer,
      });
    }
  }

  return {
    release: {
      schemaVersion: '1.1.0',
      fixture: true,
      releaseId: spec.releaseId ?? 'release-2026-01-05',
      asOf,
      methodologyVersion: spec.methodologyVersion ?? '1.0.0',
      recipeVersions,
    },
    models,
    providers: [...providers.values()],
    listings,
    benchmarks: [...benchmarksById.values()],
    scores,
    sources: [...sources.values()],
    evidence: [...evidence.values()],
    recipes,
  };
}
