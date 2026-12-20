import type { Catalog } from '../domain/catalog.ts';
import { LONG_CONTEXT_TOKENS } from '../domain/catalog-query.ts';
import { REVIEW_LIMITS_DAYS } from '../domain/expiry.ts';
import { TASK_IDS } from '../domain/home-picks.ts';
import { recommendCatalog, type MethodologyInput } from '../domain/recommendation.ts';
import { compareStableIds } from '../domain/stable-order.ts';

export interface MethodologyEvaluationView {
  readonly id: string;
  readonly weight: number | null;
  readonly benchmarkName: string | null;
  readonly benchmarkVersion: string | null;
  readonly unit: string | null;
}

export interface MethodologyTaskView {
  readonly taskId: string;
  readonly gap: {
    readonly code: 'invalid_recipe' | 'no_approved_recipe' | 'no_eligible_models';
    readonly recipeIds: readonly string[];
  } | null;
  readonly methodology: MethodologyInput | null;
  readonly evaluations: readonly MethodologyEvaluationView[];
  readonly scoreCount: number;
}

export interface MethodologySourceView {
  readonly id: string;
  readonly publisher: string;
  readonly attribution: string;
  readonly url: string;
  readonly termsUrl: string;
  readonly reviewedAt: string;
}

export interface MethodologyView {
  readonly releaseId: string;
  readonly asOf: string;
  readonly schemaVersion: string;
  readonly methodologyVersion: string;
  readonly tasks: readonly MethodologyTaskView[];
  readonly sources: readonly MethodologySourceView[];
  readonly limits: {
    readonly freeOfferDays: number;
    readonly tokenPriceDays: number;
    readonly selfHostDays: number;
    readonly longContextTokens: number;
  };
  readonly counts: {
    readonly models: number;
    readonly listings: number;
    readonly scores: number;
    readonly sources: number;
  };
}

/** Build supporting-page content from the same selected release recipes used by Home. */
export function buildMethodology(catalog: Catalog): MethodologyView {
  const asOfMs = Date.parse(catalog.release.asOf);
  const recommendation = recommendCatalog(catalog, { nowMs: asOfMs });

  const tasks: MethodologyTaskView[] = TASK_IDS.map((taskId) => {
    const task = recommendation.tasks[taskId];
    const methodology = task?.methodology ?? null;
    const evaluations: MethodologyEvaluationView[] = methodology
      ? methodology.evaluationIds.map((id) => {
          const benchmark = [...catalog.benchmarks]
            .filter(item => item.evaluationIds.includes(id))
            .sort((a, b) => compareStableIds(a.id, b.id))[0];
          return {
            id,
            weight: methodology.weights[id] ?? null,
            benchmarkName: benchmark?.name ?? null,
            benchmarkVersion: benchmark?.version ?? null,
            unit: benchmark?.unit ?? null,
          };
        })
      : [];
    return {
      taskId,
      gap: task?.gap ?? null,
      methodology,
      evaluations,
      scoreCount: methodology?.scoreIds.length ?? 0,
    };
  });

  const sources: MethodologySourceView[] = [...catalog.sources]
    .sort((a, b) => compareStableIds(a.id, b.id))
    .map(source => ({
      id: source.id,
      publisher: source.publisher,
      attribution: source.attribution,
      url: source.url,
      termsUrl: source.termsUrl,
      reviewedAt: source.reviewedAt,
    }));

  return {
    releaseId: catalog.release.releaseId,
    asOf: catalog.release.asOf,
    schemaVersion: catalog.release.schemaVersion,
    methodologyVersion: catalog.release.methodologyVersion,
    tasks,
    sources,
    limits: {
      freeOfferDays: REVIEW_LIMITS_DAYS.freeOffer,
      tokenPriceDays: REVIEW_LIMITS_DAYS.tokenPrice,
      selfHostDays: REVIEW_LIMITS_DAYS.selfHostAndLicense,
      longContextTokens: LONG_CONTEXT_TOKENS,
    },
    counts: {
      models: catalog.models.length,
      listings: catalog.listings.length,
      scores: catalog.scores.length,
      sources: catalog.sources.length,
    },
  };
}
