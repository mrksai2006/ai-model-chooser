import type { Catalog, Source } from './catalog.ts';
import { compareStableIds } from './stable-order.ts';

type PublicationUse = 'history' | 'export';
export type PublicationChains = ReadonlyMap<string, ReadonlySet<string>>;

export function ordered<T extends { id: string }>(records: readonly T[]): T[] {
  return [...records].sort((a, b) => compareStableIds(a.id, b.id));
}

/** A missing original or a cycle is never a grant. Keep upstream credits with each use. */
export function permittedChain(
  sources: ReadonlyMap<string, Source>,
  id: string,
  use: PublicationUse,
): Set<string> | null {
  const chain = new Set<string>();
  let source = sources.get(id);
  while (source && !chain.has(source.id)) {
    if (!source.permissions.publicStorage || !source.permissions[use]) return null;
    chain.add(source.id);
    if (!source.intermediaryOf) return chain;
    source = sources.get(source.intermediaryOf);
  }
  return null;
}

/** Resolve each publisher once per input and use. Only complete, permitted chains are indexed. */
export function publicationChains(sources: readonly Source[], use: PublicationUse): PublicationChains {
  const byId = new Map(sources.map(source => [source.id, source]));
  const chains = new Map<string, ReadonlySet<string>>();
  for (const id of byId.keys()) {
    const chain = permittedChain(byId, id, use);
    if (chain) chains.set(id, chain);
  }
  return chains;
}

type Omission = { section: 'models' | 'listings' | 'scores' | 'evidence'; id: string; reason: string };

/** Project only complete, permitted references; don't leave orphan evidence or credits. */
export function permittedFacts(catalog: Catalog, use: PublicationUse) {
  const chains = publicationChains(catalog.sources, use);
  const permittedEvidenceIds = new Set(
    catalog.evidence.filter(item => chains.has(item.sourceId)).map(item => item.id),
  );
  const providerIds = new Set(catalog.providers.map(provider => provider.id));
  const benchmarks = new Map(catalog.benchmarks.map(benchmark => [benchmark.id, benchmark]));
  const omissions: Omission[] = [];
  const missingReferenceReason = `Missing ${use} permission or required reference`;

  function select<T extends { id: string; evidenceIds: string[] }>(
    section: Omission['section'],
    records: readonly T[],
    isValid: (item: T) => boolean,
  ): T[] {
    return ordered(records).filter(item => {
      const hasEvidence = item.evidenceIds.length > 0 &&
        item.evidenceIds.every(id => permittedEvidenceIds.has(id));
      if (isValid(item) && hasEvidence) return true;
      omissions.push({ section, id: item.id, reason: missingReferenceReason });
      return false;
    });
  }

  const models = select('models', catalog.models, () => true);
  const modelIds = new Set(models.map(model => model.id));
  const listings = select('listings', catalog.listings, item =>
    modelIds.has(item.modelId) && providerIds.has(item.providerId) && chains.has(item.offer.sourceId));
  const scores = select('scores', catalog.scores, item =>
    modelIds.has(item.modelId) && benchmarks.has(item.benchmarkId));

  const references = new Set([...models, ...listings, ...scores].flatMap(item => item.evidenceIds));
  const evidence = ordered(catalog.evidence.filter(item => {
    if (!permittedEvidenceIds.has(item.id)) {
      omissions.push({ section: 'evidence', id: item.id, reason: `Missing ${use} permission` });
      return false;
    }
    // Removed records no longer reference their own confirmation. Retain it for history only.
    const ending = item.fields.includes('removed') && /^(listing|score|model):.+/.test(item.scope ?? '');
    return references.has(item.id) || (use === 'history' && ending);
  }));

  const credits = new Set<string>();
  const creditSources = [...evidence.map(item => item.sourceId), ...listings.map(item => item.offer.sourceId)];
  for (const id of creditSources) {
    for (const source of chains.get(id) ?? []) credits.add(source);
  }
  const sources = ordered(catalog.sources.filter(source => credits.has(source.id)));
  return { models, listings, scores, evidence, sources, omissions, benchmarks };
}
