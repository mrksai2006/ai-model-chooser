import type { Catalog, Model } from './catalog.ts';
import { compareStableIds } from './stable-order.ts';

const sorted = (values: readonly string[]) => [...values].sort(compareStableIds);
const byId = (a: { id: string }, b: { id: string }) => compareStableIds(a.id, b.id);

/** The facts on a model page, excluding provenance and the clocks used to recheck them. */
export function modelFacts(catalog: Catalog, model: Model) {
  const { lastSubstantiveAt, evidenceIds, ...identity } = model;
  const listings = catalog.listings.filter(item => item.modelId === model.id).sort(byId)
    .map(({ evidenceIds, offer, ...listing }) => {
      const { verifiedAt, priceCheckedAt, reviewBy, sourceId, ...terms } = offer;
      return {
        ...listing, offer: terms, capabilities: sorted(listing.capabilities),
        supportedVariants: sorted(listing.supportedVariants),
      };
    });
  const scores = catalog.scores.filter(item => item.modelId === model.id).sort(byId)
    .map(({ evidenceIds, ...score }) => score);
  return {
    ...identity, taskTags: sorted(model.taskTags), capabilities: sorted(model.capabilities),
    supportedVariants: sorted(model.supportedVariants), listings, scores,
  };
}

/** Seed the first reviewed date from the model's own dated claims, never the build clock. */
export function latestModelEvidence(catalog: Catalog, model: Model): string {
  const ids = new Set(model.evidenceIds);
  const dates: string[] = [];
  for (const listing of catalog.listings) {
    if (listing.modelId === model.id) for (const id of listing.evidenceIds) ids.add(id);
  }
  for (const score of catalog.scores) {
    if (score.modelId !== model.id) continue;
    dates.push(score.evaluatedAt);
    for (const id of score.evidenceIds) ids.add(id);
  }
  for (const item of catalog.evidence) if (ids.has(item.id)) dates.push(item.observedAt);
  return dates.sort((a, b) => Date.parse(b) - Date.parse(a) || compareStableIds(a, b))[0];
}
