import type { Catalog } from '../domain/catalog.ts';
import { utcMillis } from '../domain/catalog-schema.ts';
import {
  recommendCatalog, TASK_IDS, type AccessView, type CatalogSummary, type RecommendationCandidate,
  type RecommendationEvidence, type RecommendationListing, type TaskResult, type WhyExplanation,
} from '../domain/recommendation.ts';

export type HomeIndexViewEntry = Pick<RecommendationCandidate, 'modelId' | 'listingIds' | 'whyId'>;
export type HomeIndexModel = Omit<CatalogSummary, 'modelId'>;
export type HomeIndexListing = RecommendationListing;
export type HomeIndexReason = WhyExplanation;
export type HomeIndexEvidence = RecommendationEvidence;

type ByView<T> = Readonly<Record<string, Readonly<Record<AccessView, T>>>>;

export interface HomeIndex {
  readonly releaseId: string;
  readonly asOf: string;
  readonly methodologyVersion: string;
  readonly views: ByView<readonly HomeIndexViewEntry[]>;
  readonly models: Readonly<Record<string, HomeIndexModel>>;
  readonly listings: Readonly<Record<string, HomeIndexListing>>;
  readonly reasons: Readonly<Record<string, HomeIndexReason>>;
  readonly evidence: Readonly<Record<string, HomeIndexEvidence>>;
  readonly exclusions: ByView<Readonly<Record<string, number>>>;
  readonly gaps: Readonly<Record<string, TaskResult['gap']>>;
}

/** Project the frozen release into shared public summaries and ordered references. */
export function buildHomeIndex(catalog: Catalog): HomeIndex {
  const result = recommendCatalog(catalog, { nowMs: utcMillis(catalog.release.asOf) });
  const views: Record<string, HomeIndex['views'][string]> = {};
  const exclusions: Record<string, HomeIndex['exclusions'][string]> = {};
  const gaps: Record<string, TaskResult['gap']> = {};
  for (const taskId of TASK_IDS) {
    const task = result.tasks[taskId];
    const entries = (view: AccessView) => task.views[view].candidates.map(
      ({ modelId, listingIds, whyId }) => ({ modelId, listingIds, whyId }),
    );
    views[taskId] = { free: entries('free'), open: entries('open'), paid: entries('paid') };
    exclusions[taskId] = {
      free: task.views.free.exclusions,
      open: task.views.open.exclusions,
      paid: task.views.paid.exclusions,
    };
    gaps[taskId] = task.gap;
  }
  const models = Object.fromEntries(Object.values(result.models).map(
    ({ modelId, ...summary }) => [modelId, summary],
  ));
  const { releaseId, asOf, methodologyVersion, listings, reasons, evidence } = result;
  return { releaseId, asOf, methodologyVersion, views, models, listings, reasons, evidence, exclusions, gaps };
}
