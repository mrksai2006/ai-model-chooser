import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import { utcMillis } from '../../src/domain/catalog-schema.ts';
import { normalizeObservationTimestamp } from './normalize.ts';

export type CoverageAccess = 'free' | 'open' | 'paid';

export const COVERAGE_ACCESS_VIEWS: readonly CoverageAccess[] = ['free', 'open', 'paid'];
export const CANONICAL_TASK_IDS = [
  'writing-resume',
  'coding',
  'reasoning-study',
  'chat',
  'vision',
] as const;

export interface CoverageExclusion {
  modelId: string;
  listingId?: string;
  code: string;
  reason: string;
  message: string;
  missingEvidence: string[];
  missingVariants?: string[];
  availableVariants?: string[];
  missingCapabilities?: string[];
}

export interface CoverageEvidenceGap {
  modelId: string;
  listingId?: string;
  code: string;
  missingEvidence: string[];
}

export interface CoverageRow {
  taskId: string;
  task: string;
  access: CoverageAccess;
  evidenceGaps: CoverageEvidenceGap[];
  eligibleModels: string[];
  eligibleModelIds: string[];
  eligibleCount: number;
  eligibleModelCount: number;
  supportedReleases: string[];
  matchingListings: Array<{ modelId: string; listingIds: string[] }>;
  topPicks: string[];
  pickIds: string[];
  picks: Array<{ modelId: string; listingIds: string[] }>;
  remainingSlots: number;
  emptySlots: number;
  exclusions: CoverageExclusion[];
  shortfall: boolean;
}

export interface CoverageReport {
  releaseId: string;
  asOf: string;
  maxPicks: number;
  rows: CoverageRow[];
  gaps: CoverageExclusion[];
  tasksWithNoRecipe: string[];
}

export interface CoverageOptions {
  asOf?: string;
  maxPicks?: number;
}

function latestRecipesByTask(catalog: Catalog) {
  const byTask = new Map<string, Catalog['recipes'][number]>();
  for (const recipe of catalog.recipes) {
    const current = byTask.get(recipe.taskId);
    if (!current || recipe.version > current.version) byTask.set(recipe.taskId, recipe);
  }
  return byTask;
}

function hasOpenRouteSupport(listing: Catalog['listings'][number], model: Catalog['models'][number]): boolean {
  return (
    listing.accessMethod === 'local' &&
    listing.hosting === 'self-host' &&
    Boolean(listing.setupSteps && listing.setupSteps.length > 0) &&
    Boolean(
      model.weightsUrl &&
        model.licenseName &&
        model.licenseUrl &&
        model.licenseCategory &&
        model.selfHostDifficulty,
    )
  );
}

function listingMatchesAccess(
  listing: Catalog['listings'][number],
  model: Catalog['models'][number],
  access: CoverageAccess,
): boolean {
  if (access === 'free') {
    return listing.billingType === 'free' && Boolean(listing.offer.freeSubtype);
  }
  if (access === 'open') return hasOpenRouteSupport(listing, model);
  return listing.billingType === 'paid' || listing.billingType === 'subscription';
}

function accessGapReason(
  access: CoverageAccess,
  listings: readonly Catalog['listings'][number][],
  model: Catalog['models'][number],
): { code: string; message: string } {
  if (access === 'free') {
    if (listings.some((listing) => listing.billingType === 'paid' || listing.billingType === 'subscription')) {
      return {
        code: 'no_matching_access',
        message: 'route is priced or subscription-only; a zero price does not establish a verified Free offer',
      };
    }
    return { code: 'no_matching_access', message: 'no verified Free route exists for this release' };
  }
  if (access === 'open') {
    if (!model.weightsUrl || !model.licenseName || !model.licenseUrl || !model.licenseCategory) {
      return {
        code: 'missing_self_host_evidence',
        message: 'weights, license terms or self-host difficulty are not verified',
      };
    }
    if (!model.selfHostDifficulty) {
      return { code: 'missing_self_host_evidence', message: 'self-host difficulty is not verified' };
    }
    if (
      !listings.some(
        (listing) =>
          listing.accessMethod === 'local' &&
          Boolean(listing.setupSteps && listing.setupSteps.length > 0),
      )
    ) {
      return {
        code: 'missing_setup_steps',
        message: 'local route does not document usable setup steps',
      };
    }
    return { code: 'no_matching_access', message: 'no verified self-host route exists for this release' };
  }
  return { code: 'no_matching_access', message: 'no verified Paid route exists for this release' };
}

/**
 * Summarize task/access coverage by distinct supported release.
 * This is a data-review worksheet, not the Phase 4 ranking engine.
 */
export function buildCoverageReport(
  catalog: Catalog,
  options: CoverageOptions = {},
): CoverageReport {
  const validation = validateCatalog(catalog, { production: false, filterPublicationRights: true });
  if (!validation.ok) {
    throw new Error(
      `Cannot produce coverage report for invalid catalog: ${validation.issues
        .map((issue) => `[${issue.recordId}] ${issue.path}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  const data = validation.data;
  const asOf = normalizeObservationTimestamp(options.asOf ?? data.release.asOf) ?? data.release.asOf;
  const asOfMs = utcMillis(asOf);
  const maxPicks = Math.max(1, Math.min(Math.trunc(options.maxPicks ?? 3), 3));
  const recipesByTask = latestRecipesByTask(data);
  const taskIds = [
    ...new Set([
      ...CANONICAL_TASK_IDS,
      ...data.recipes.map((recipe) => recipe.taskId),
    ]),
  ].sort();
  const tasksWithNoRecipe = taskIds.filter((taskId) => !recipesByTask.has(taskId));
  const listingsByModel = new Map<string, Catalog['listings'][number][]>();
  for (const listing of data.listings) {
    const list = listingsByModel.get(listing.modelId) ?? [];
    list.push(listing);
    listingsByModel.set(listing.modelId, list);
  }
  const scoresByModel = new Map<string, Catalog['scores'][number][]>();
  for (const score of data.scores) {
    const list = scoresByModel.get(score.modelId) ?? [];
    list.push(score);
    scoresByModel.set(score.modelId, list);
  }
  const benchmarkById = new Map(data.benchmarks.map((benchmark) => [benchmark.id, benchmark] as const));

  const rows: CoverageRow[] = [];
  const allGaps: CoverageExclusion[] = [];

  for (const taskId of taskIds) {
    const recipe = recipesByTask.get(taskId);
    for (const access of COVERAGE_ACCESS_VIEWS) {
      if (!recipe) {
        rows.push({
          taskId,
          task: taskId,
          access,
          evidenceGaps: [],
          eligibleModels: [],
          eligibleModelIds: [],
          eligibleCount: 0,
          eligibleModelCount: 0,
          supportedReleases: [],
          matchingListings: [],
          topPicks: [],
          pickIds: [],
          picks: [],
          remainingSlots: maxPicks,
          emptySlots: maxPicks,
          exclusions: [],
          shortfall: true,
        });
        continue;
      }

      const evaluationIds = new Set(recipe.evaluationIds);
      const eligibleModelIds: string[] = [];
      const matchingListings: Array<{ modelId: string; listingIds: string[] }> = [];
      const exclusions: CoverageExclusion[] = [];

      for (const model of [...data.models].sort((left, right) => left.id.localeCompare(right.id))) {
        if (!model.taskTags.includes(taskId)) continue;

        if (model.identityStatus !== 'verified') {
          exclusions.push({
            modelId: model.id,
            code: 'unverified_identity',
            reason: 'unverified_identity',
            message: 'unverified identities remain Unrated and do not count toward coverage',
            missingEvidence: ['verified identity'],
          });
          continue;
        }
        if (model.lifecycle !== 'active' && model.lifecycle !== 'beta') {
          exclusions.push({
            modelId: model.id,
            code: 'inactive_model',
            reason: 'inactive_model',
            message: 'model lifecycle is not active or beta',
            missingEvidence: [],
          });
          continue;
        }
        if (asOfMs >= utcMillis(model.retiresAt ?? '9999-12-31T23:59:59.999Z')) {
          exclusions.push({
            modelId: model.id,
            code: 'retired_model',
            reason: 'retired_model',
            message: 'model retirement cutoff has passed',
            missingEvidence: [],
          });
          continue;
        }

        const modelScores = scoresByModel.get(model.id) ?? [];
        const taskScores = modelScores.filter((score) => {
          const benchmark = benchmarkById.get(score.benchmarkId);
          return (
            benchmark !== undefined &&
            benchmark.evaluationIds.some((id) => evaluationIds.has(id)) &&
            recipe.protocols.includes(benchmark.protocol) &&
            recipe.variants.includes(score.variant) &&
            model.supportedVariants.includes(score.variant)
          );
        });
        const allTaskScores = modelScores.filter((score) => {
          const benchmark = benchmarkById.get(score.benchmarkId);
          return (
            benchmark !== undefined &&
            benchmark.evaluationIds.some((id) => evaluationIds.has(id))
          );
        });
        const availableScoreVariants = [
          ...new Set(taskScores.map((score) => score.variant)),
        ].sort();

        const modelListings = listingsByModel.get(model.id) ?? [];
        const qualifyingListingIds: string[] = [];
        const listingExclusions: CoverageExclusion[] = [];

        for (const listing of modelListings) {
          const accessMatches = listingMatchesAccess(listing, model, access);
          const active =
            listing.status === 'active' &&
            utcMillis(listing.offer.verifiedAt) <= asOfMs &&
            asOfMs < utcMillis(listing.offer.reviewBy) &&
            (!listing.offer.expiresAt || asOfMs < utcMillis(listing.offer.expiresAt)) &&
            (!model.retiresAt || asOfMs < utcMillis(model.retiresAt));

          if (!active) {
            listingExclusions.push({
              modelId: model.id,
              listingId: listing.id,
              code: 'expired_offer',
              reason: 'expired_offer',
              message: 'offer verification or review cutoff has passed at this release',
              missingEvidence: [],
            });
            continue;
          }
          if (!accessMatches) {
            const accessGap = accessGapReason(access, [listing], model);
            listingExclusions.push({
              modelId: model.id,
              listingId: listing.id,
              code: accessGap.code,
              reason: accessGap.code,
              message: accessGap.message,
              missingEvidence: [],
            });
            continue;
          }

          const missingCapabilities = recipe.requiredCapabilities.filter(
            (capability) => !listing.capabilities.includes(capability),
          );
          if (missingCapabilities.length > 0) {
            listingExclusions.push({
              modelId: model.id,
              listingId: listing.id,
              code: 'capability_unavailable',
              reason: 'capability_unavailable',
              message: 'listing does not provide all capabilities required by the approved task recipe',
              missingEvidence: missingCapabilities.map((capability) => `capability:${capability}`),
              missingCapabilities,
            });
            continue;
          }

          const compatibleScores = taskScores.filter((score) =>
            listing.supportedVariants.includes(score.variant),
          );
          if (compatibleScores.length === 0) {
            if (allTaskScores.length === 0 && modelScores.length === 0) {
              listingExclusions.push({
                modelId: model.id,
                listingId: listing.id,
                code: 'no_task_evidence',
                reason: 'no_task_evidence',
                message: 'model has no approved dated evidence for this task',
                missingEvidence: [`task:${taskId}`],
              });
            } else if (availableScoreVariants.length === 0) {
              listingExclusions.push({
                modelId: model.id,
                listingId: listing.id,
                code: 'variant_unavailable',
                reason: 'variant_unavailable',
                message: 'available task evidence does not match an approved recipe variant',
                missingEvidence: recipe.variants.map((variant) => `variant:${variant}`),
                missingVariants: recipe.variants.filter(
                  (variant) => !availableScoreVariants.includes(variant),
                ),
                availableVariants: availableScoreVariants,
              });
            } else {
              const missingVariants = [
                ...new Set(
                  listing.supportedVariants
                    .filter((variant) => !availableScoreVariants.includes(variant))
                    .concat(
                      availableScoreVariants.filter(
                        (variant) => !listing.supportedVariants.includes(variant),
                      ),
                    ),
                ),
              ].sort();
              const missingForListing = listing.supportedVariants.filter((variant) =>
                recipe.variants.includes(variant),
              );
              const missingEvidence =
                missingForListing.length > 0
                  ? missingForListing.map((variant) => `variant:${variant}`)
                  : availableScoreVariants.map((variant) => `variant:${variant}`);
              listingExclusions.push({
                modelId: model.id,
                listingId: listing.id,
                code: 'variant_unavailable',
                reason: 'variant_unavailable',
                message: 'listing lacks evidence for its supported effort setting',
                missingEvidence,
                missingVariants: missingVariants.length > 0 ? missingVariants : missingForListing,
                availableVariants: availableScoreVariants,
              });
            }
            continue;
          }

          const coveredEvaluations = new Set<string>();
          for (const score of compatibleScores) {
            const benchmark = benchmarkById.get(score.benchmarkId);
            if (!benchmark) continue;
            for (const evaluationId of benchmark.evaluationIds) {
              if (evaluationIds.has(evaluationId)) coveredEvaluations.add(evaluationId);
            }
          }
          const missingEvaluations = recipe.evaluationIds.filter(
            (evaluationId) => !coveredEvaluations.has(evaluationId),
          );
          if (missingEvaluations.length > 0) {
            listingExclusions.push({
              modelId: model.id,
              listingId: listing.id,
              code: 'incomplete_task_evidence',
              reason: 'incomplete_task_evidence',
              message: 'listing is missing a required task evaluation result',
              missingEvidence: missingEvaluations.map((id) => `evaluation:${id}`),
              missingVariants: [],
              availableVariants: availableScoreVariants,
            });
            continue;
          }

          qualifyingListingIds.push(listing.id);
        }

        if (qualifyingListingIds.length > 0) {
          eligibleModelIds.push(model.id);
          matchingListings.push({ modelId: model.id, listingIds: qualifyingListingIds.sort() });
          continue;
        }

        if (listingExclusions.length > 0) {
          // Prefer the most specific evidence/missing-variant reason for review.
          const priority = [
            'variant_unavailable',
            'incomplete_task_evidence',
            'no_task_evidence',
            'capability_unavailable',
            'expired_offer',
            'missing_self_host_evidence',
            'missing_setup_steps',
            'no_matching_access',
          ];
          const ordered = [...listingExclusions].sort(
            (left, right) =>
              priority.indexOf(left.code) - priority.indexOf(right.code),
          );
          const bestCode = ordered[0]!.code;
          exclusions.push(
            ...ordered.filter((exclusion) => exclusion.code === bestCode).slice(0, 4),
          );
        } else {
          exclusions.push({
            modelId: model.id,
            code: 'no_matching_access',
            reason: 'no_matching_access',
            message: 'no listing exists for this task and access view',
            missingEvidence: [],
          });
        }
      }

      eligibleModelIds.sort();
      matchingListings.sort((left, right) => left.modelId.localeCompare(right.modelId));
      exclusions.sort((left, right) =>
        `${left.modelId}\u0000${left.listingId ?? ''}\u0000${left.code}`.localeCompare(
          `${right.modelId}\u0000${right.listingId ?? ''}\u0000${right.code}`,
        ),
      );
      allGaps.push(...exclusions);

      const topPicks = eligibleModelIds.slice(0, maxPicks);
      const remainingSlots = Math.max(0, maxPicks - eligibleModelIds.length);
      const evidenceGaps = exclusions.flatMap((entry) =>
        entry.missingEvidence.length > 0
          ? [
              {
                modelId: entry.modelId,
                ...(entry.listingId ? { listingId: entry.listingId } : {}),
                code: entry.code,
                missingEvidence: [...entry.missingEvidence],
              },
            ]
          : [],
      );
      rows.push({
        taskId,
        task: taskId,
        access,
        evidenceGaps,
        eligibleModels: eligibleModelIds,
        eligibleModelIds,
        eligibleCount: eligibleModelIds.length,
        eligibleModelCount: eligibleModelIds.length,
        supportedReleases: eligibleModelIds,
        matchingListings,
        topPicks,
        pickIds: topPicks,
        picks: matchingListings.slice(0, maxPicks),
        remainingSlots,
        emptySlots: remainingSlots,
        exclusions,
        shortfall: eligibleModelIds.length < maxPicks,
      });
    }
  }

  return {
    releaseId: data.release.releaseId,
    asOf,
    maxPicks,
    rows,
    gaps: allGaps,
    tasksWithNoRecipe,
  };
}

export const coverageReport = buildCoverageReport;
export const createCoverageReport = buildCoverageReport;
