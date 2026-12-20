import type { Catalog, Evidence, Listing, Score } from '../domain/catalog.ts';
import { isCatalogListingCurrent, type CatalogListingIndex } from '../domain/catalog-query.ts';
import { latestModelEvidence } from '../domain/model-update.ts';
import {
  ACCESS_VIEWS, TASK_IDS, recommendCatalog, scoreEvidenceAllows, scoreIsRankable,
  type RecommendationResult, type TaskId, type AccessView,
} from '../domain/recommendation.ts';
import { compareStableIds } from '../domain/stable-order.ts';
import { buildCatalogIndex } from './catalog-index.ts';

export interface ModelDetailEvidence extends Evidence {
  readonly label: string;
  readonly attribution: string;
}

export interface ModelDetailListing extends CatalogListingIndex {
  readonly reviewBy: string;
  readonly expiresAt: string | null;
  readonly evidenceIds: readonly string[];
  readonly detailEligible: boolean;
}

interface Alternative {
  readonly modelId: string;
  readonly name: string;
  readonly slug: string;
  readonly listingIds: readonly string[];
}

interface Context {
  readonly taskId: TaskId;
  readonly access: AccessView;
  readonly entries: readonly Alternative[];
}

type Interval = { verifiedAt: string; validUntil: string };

function alternativesFor(result: RecommendationResult, modelId: string) {
  const contexts: Context[] = [];
  const intervals: Record<string, Interval> = Object.create(null);
  for (const taskId of TASK_IDS) {
    for (const access of ACCESS_VIEWS) {
      const alternatives = result.alternatives[modelId]?.[taskId]?.[access];
      if (!alternatives) continue;
      const ids = new Set(alternatives.kind === 'models' ? alternatives.modelIds : []);
      const entries = result.tasks[taskId].views[access].candidates
        .filter(candidate => ids.has(candidate.modelId))
        .map(({ modelId, listingIds }) => {
          const { name, slug } = result.models[modelId];
          for (const id of listingIds) {
            const { verifiedAt, validUntil } = result.listings[id];
            intervals[id] = { verifiedAt, validUntil };
          }
          return { modelId, name, slug, listingIds };
        });
      contexts.push({ taskId, access, entries });
    }
  }
  return { contexts, intervals };
}

const routeOrder: Listing['accessMethod'][] = ['web-chat', 'coding-tool', 'api', 'local'];

function compareOffers(a: ModelDetailListing, b: ModelDetailListing) {
  return compareStableIds(a.provider.toLowerCase(), b.provider.toLowerCase()) ||
    compareStableIds(a.providerId, b.providerId) ||
    routeOrder.indexOf(a.accessMethod) - routeOrder.indexOf(b.accessMethod) ||
    compareStableIds(a.plan, b.plan) || compareStableIds(a.id, b.id);
}

/** Prepare recommendation and evidence indexes once for the whole static release. */
export function modelDetailBuilder(catalog: Catalog) {
  const { releaseId, asOf, methodologyVersion } = catalog.release;
  const nowMs = Date.parse(asOf);
  const result = recommendCatalog(catalog, { nowMs });
  const summaries = buildCatalogIndex(catalog, result.models);
  const models = new Map(summaries.models.map(model => [model.id, model]));
  const records = new Map(catalog.models.map(model => [model.id, model]));
  const offers = new Map(catalog.listings.map(listing => [listing.id, listing]));
  const benchmarks = new Map(catalog.benchmarks.map(item => [item.id, item]));
  const sourcesById = new Map(catalog.sources.map(source => [source.id, source]));
  const evidenceById = new Map(catalog.evidence.map(item => [item.id, item]));
  const rights = { releaseAsOfMs: nowMs, sourcesById, evidenceById };

  function displayScore(score: Score) {
    const benchmark = benchmarks.get(score.benchmarkId);
    if (!benchmark || !scoreEvidenceAllows(score, rights, 'display')) return [];
    const rankable = models.get(score.modelId)?.identityStatus === 'verified' &&
      scoreIsRankable(score, benchmark, rights);
    return [{
      ...score,
      benchmarkName: benchmark.name, benchmarkVersion: benchmark.version,
      protocol: benchmark.protocol, metric: benchmark.metric,
      unit: benchmark.unit, direction: benchmark.direction,
      rankingStatus: rankable ? 'ranking' : 'display-only',
    }];
  }

  return (modelId: string) => {
    const model = models.get(modelId);
    const record = records.get(modelId);
    if (!model || !record) throw new Error(`Unknown model: ${modelId}`);
    const listings = model.listings.map(listing => {
      const offer = offers.get(listing.id);
      if (!offer) throw new Error(`Missing listing: ${listing.id}`);
      return {
        ...listing, reviewBy: offer.offer.reviewBy, expiresAt: offer.offer.expiresAt ?? null,
        detailEligible: isCatalogListingCurrent(model, listing, nowMs),
        evidenceIds: listing.routeAccess === 'open'
          ? [...new Set([...offer.evidenceIds, ...record.evidenceIds])] : offer.evidenceIds,
      };
    }).sort(compareOffers);
    const scores = catalog.scores.filter(score => score.modelId === modelId)
      .flatMap(displayScore).sort((a, b) =>
        compareStableIds(a.benchmarkName, b.benchmarkName) ||
        compareStableIds(a.variant, b.variant) || compareStableIds(a.id, b.id));

    const evidence: Record<string, ModelDetailEvidence> = Object.create(null);
    const ids = new Set([...record.evidenceIds, ...listings.flatMap(item => item.evidenceIds),
      ...scores.flatMap(score => score.evidenceIds)]);
    for (const id of ids) {
      const item = evidenceById.get(id);
      const source = item && sourcesById.get(item.sourceId);
      if (!item || !source) throw new Error(`Missing source for evidence: ${id}`);
      evidence[id] = { ...item, label: source.publisher, attribution: source.attribution };
    }
    const lastUpdateAt = record.lastSubstantiveAt ?? latestModelEvidence(catalog, record);
    const { contexts, intervals } = alternativesFor(result, modelId);
    const index = {
      releaseId, asOf, methodologyVersion,
      model: { id: model.id, retiresAt: model.retiresAt },
      listings: listings.map(({ id, verifiedAt, validUntil, detailEligible }) =>
        ({ id, verifiedAt, validUntil, detailEligible })),
      alternatives: contexts.map(({ taskId, access, entries }) => ({
        taskId, access, entries: entries.map(({ modelId, listingIds }) => ({ modelId, listingIds })),
      })),
      routeIntervals: intervals,
    };
    return {
      index, model: { ...model, evidenceIds: record.evidenceIds, lastUpdateAt },
      listings, scores, evidence, alternatives: contexts,
    };
  };
}

export type ModelDetail = ReturnType<ReturnType<typeof modelDetailBuilder>>;
export type ModelDetailIndex = ModelDetail['index'];
