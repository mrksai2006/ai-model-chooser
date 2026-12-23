import { PERMISSION_USES, utcMillis } from './catalog-schema.ts';
import type {
  Benchmark, Catalog, Evidence, Listing, Model, Score, Source, TaskRecipe,
} from './catalog-schema.ts';

type Report = (section: keyof Catalog, id: string, field: string, message: string) => void;

function indexById<T extends { id: string }>(
  section: Exclude<keyof Catalog, 'release'>,
  records: readonly T[],
  report: Report,
): ReadonlyMap<string, T> {
  const index = new Map<string, T>();
  for (const record of records) {
    if (index.has(record.id)) report(section, record.id, 'id', `duplicate ${section} ID`);
    index.set(record.id, record);
  }
  return index;
}

function indexCatalog(data: Catalog, report: Report) {
  const models = indexById('models', data.models, report);
  const providers = indexById('providers', data.providers, report);
  indexById('listings', data.listings, report);
  const benchmarks = indexById('benchmarks', data.benchmarks, report);
  indexById('scores', data.scores, report);
  const sources = indexById('sources', data.sources, report);
  const evidence = indexById('evidence', data.evidence, report);
  const recipes = indexById('recipes', data.recipes, report);

  const slugs = new Set<string>();
  for (const model of data.models) {
    if (slugs.has(model.slug)) report('models', model.id, 'slug', 'duplicate model slug');
    slugs.add(model.slug);
  }

  const benchmarkByEvaluation = new Map<string, Benchmark>();
  for (const benchmark of data.benchmarks) {
    for (const id of benchmark.evaluationIds) {
      if (!benchmarkByEvaluation.has(id)) benchmarkByEvaluation.set(id, benchmark);
    }
  }

  // A recipe can span benchmarks. Its variants never expand a benchmark's own set.
  const recipeVariants = new Map<string, Set<string>>();
  for (const recipe of data.recipes) {
    for (const id of recipe.evaluationIds) {
      const variants = recipeVariants.get(id) ?? new Set<string>();
      for (const variant of recipe.variants) variants.add(variant);
      recipeVariants.set(id, variants);
    }
  }
  return { models, providers, benchmarks, sources, evidence, recipes, benchmarkByEvaluation, recipeVariants };
}

type CatalogIndex = ReturnType<typeof indexCatalog>;

function checkEvidence(
  section: 'models' | 'listings' | 'scores',
  record: Model | Listing | Score,
  claims: readonly string[],
  evidence: ReadonlyMap<string, Evidence>,
  report: Report,
): void {
  const missing = new Set(claims);
  for (const id of record.evidenceIds) {
    const citation = evidence.get(id);
    if (!citation) {
      report(section, record.id, 'evidenceIds', 'referenced evidence does not exist');
      continue;
    }
    for (const field of citation.fields) missing.delete(field);
  }
  for (const field of missing) {
    report(section, record.id, 'evidenceIds', `missing evidence for ${field}`);
  }
}

function checkListing(listing: Listing, index: CatalogIndex, report: Report): void {
  const { id, modelId, providerId, offer } = listing;
  const model = index.models.get(modelId);
  if (!model) report('listings', id, 'modelId', 'referenced model does not exist');
  if (!index.providers.has(providerId)) {
    report('listings', id, 'providerId', 'referenced provider does not exist');
  }
  if (model && listing.supportedVariants.some((v) => !model.supportedVariants.includes(v))) {
    report('listings', id, 'supportedVariants', 'variant is not declared by the model');
  }

  const claims = [listing.billingType === 'free' ? 'freeSubtype' : 'price'];
  if (listing.trainingPolicy !== 'unknown') claims.push('trainingPolicy');
  checkEvidence('listings', listing, claims, index.evidence, report);
  if (!index.sources.has(offer.sourceId)) {
    report('listings', id, 'offer.sourceId', 'referenced source does not exist');
  }
}

function checkScore(score: Score, index: CatalogIndex, report: Report): void {
  const { id, modelId, benchmarkId, variant, value } = score;
  const benchmark = index.benchmarks.get(benchmarkId);
  if (!index.models.has(modelId)) report('scores', id, 'modelId', 'referenced model does not exist');
  if (!benchmark) report('scores', id, 'benchmarkId', 'referenced benchmark does not exist');
  checkEvidence('scores', score, ['value'], index.evidence, report);
  if (!benchmark) return;

  if (!benchmark.variants.includes(variant)) {
    report('scores', id, 'variant', 'variant is not declared by the score benchmark');
  } else if (!benchmark.evaluationIds.some((key) => index.recipeVariants.get(key)?.has(variant))) {
    report('scores', id, 'variant', 'variant is not declared by a compatible approved recipe');
  }
  const [minimum, maximum] = benchmark.allowedRange;
  if (value < minimum || value > maximum) {
    report('scores', id, 'value', 'score is outside the benchmark allowed range');
  }
}

function checkRecipe(recipe: TaskRecipe, index: CatalogIndex, report: Report): void {
  const allowed = new Set<string>();
  for (const id of recipe.evaluationIds) {
    const benchmark = index.benchmarkByEvaluation.get(id);
    if (!benchmark) {
      report('recipes', recipe.id, 'evaluationIds', 'referenced evaluation does not exist');
      continue;
    }
    for (const variant of benchmark.variants) allowed.add(variant);
  }
  if (recipe.variants.some((variant) => !allowed.has(variant))) {
    report('recipes', recipe.id, 'variants', 'variant is not declared by any referenced benchmark');
  }
}

function checkRecipes(data: Catalog, index: CatalogIndex, report: Report): void {
  const { releaseId, recipeVersions } = data.release;
  for (const recipe of data.recipes) {
    checkRecipe(recipe, index, report);
    if (recipeVersions[recipe.id] !== recipe.version) {
      report('recipes', recipe.id, 'version', 'recipe version is not approved by this release');
    }
  }
  for (const [id, version] of Object.entries(recipeVersions)) {
    const recipe = index.recipes.get(id);
    const field = `recipeVersions.${id}`;
    if (!recipe) {
      report('release', releaseId, field, 'referenced recipe does not exist');
    } else if (recipe.version !== version) {
      report('release', releaseId, field, 'approved version does not match the recipe version');
    }
  }
}

function checkSourceChain(source: Source, index: CatalogIndex, report: Report): void {
  const visited = new Set<string>();
  let current = source;
  while (!visited.has(current.id)) {
    visited.add(current.id);
    for (const use of PERMISSION_USES) {
      if (!current.permissions[use]) {
        report('sources', current.id, `permissions.${use}`, `source does not permit ${use}`);
      }
    }
    if (!current.intermediaryOf) return;
    const upstream = index.sources.get(current.intermediaryOf);
    if (!upstream) {
      report('sources', current.id, 'intermediaryOf', 'referenced upstream source does not exist');
      return;
    }
    current = upstream;
  }
  report('sources', source.id, 'intermediaryOf', 'source intermediary chain contains a cycle');
}

function checkOfferDates(listing: Listing, asOf: number, report: Report): void {
  const { id, offer } = listing;
  const verifiedAt = utcMillis(offer.verifiedAt);
  if (utcMillis(offer.reviewBy) <= verifiedAt) {
    report('listings', id, 'offer.reviewBy', 'reviewBy must be after verifiedAt');
  }
  if (verifiedAt > asOf) {
    report('listings', id, 'offer.verifiedAt', 'verifiedAt must not be after release.asOf');
  }
  if (offer.priceCheckedAt && utcMillis(offer.priceCheckedAt) > asOf) {
    report('listings', id, 'offer.priceCheckedAt', 'priceCheckedAt must not be after release.asOf');
  }
  if (offer.expiresAt && utcMillis(offer.expiresAt) <= verifiedAt) {
    report('listings', id, 'offer.expiresAt', 'expiresAt must be after verifiedAt');
  }
}

function checkOfferTerms(listing: Listing, report: Report): void {
  const { id, billingType, offer } = listing;
  const hasPrice = offer.inputPerMillion != null || offer.outputPerMillion != null;
  if (billingType === 'paid' && hasPrice) {
    if (!offer.currency) {
      report('listings', id, 'offer.currency', 'paid token prices require a currency');
    }
    if (!offer.priceCheckedAt) {
      report('listings', id, 'offer.priceCheckedAt', 'paid token prices require a price check date');
    }
  } else if (billingType === 'paid' && !offer.terms) {
    report('listings', id, 'offer.terms', 'paid route requires token prices or billing terms');
  } else if (billingType === 'subscription' && !offer.terms) {
    report('listings', id, 'offer.terms', 'subscription route requires billing terms');
  } else if (billingType === 'free' && !offer.freeSubtype) {
    report('listings', id, 'offer.freeSubtype', 'free route requires a free subtype');
  }

  if (listing.accessMethod === 'local') {
    if (!listing.setupSteps?.length) report('listings', id, 'setupSteps', 'local route requires setup steps');
  } else if (!listing.useUrl) {
    report('listings', id, 'useUrl', 'non-local route requires a use URL');
  }
}

export function checkCatalogRules(data: Catalog, production: boolean, report: Report): void {
  const schemaVersion = data.release.schemaVersion;
  if (schemaVersion === '1.0.0') {
    for (const listing of data.listings) {
      if (listing.status === 'beta' || listing.status === 'deprecated') {
        report('listings', listing.id, 'status', `${listing.status} listing status requires schema 1.1.0`);
      }
      if (listing.retiresAt !== undefined) {
        report('listings', listing.id, 'retiresAt', 'listing retirement date requires schema 1.1.0');
      }
    }
    for (const recipe of data.recipes) {
      if (recipe.dateWindow !== undefined) {
        report('recipes', recipe.id, 'dateWindow', 'recipe date window requires schema 1.1.0');
      }
    }
  }
  if (schemaVersion !== '1.2.0') {
    for (const model of data.models) {
      if (model.licenseCategory === 'non-commercial') {
        report('models', model.id, 'licenseCategory', 'non-commercial requires schema 1.2.0');
      }
    }
    for (const listing of data.listings) {
      if (listing.contextTokens === null) {
        report('listings', listing.id, 'contextTokens', 'unknown context requires schema 1.2.0');
      }
    }
  }
  if (production && data.release.fixture) {
    report('release', data.release.releaseId, 'fixture', 'fixture releases are not allowed in production');
  }

  const index = indexCatalog(data, report);
  const asOf = utcMillis(data.release.asOf);
  for (const model of data.models) {
    checkEvidence('models', model, [], index.evidence, report);
    if (model.lastSubstantiveAt !== undefined) {
      if (schemaVersion !== '1.2.0') {
        report('models', model.id, 'lastSubstantiveAt', 'change dates require schema 1.2.0');
      } else if (utcMillis(model.lastSubstantiveAt) > asOf) {
        report('models', model.id, 'lastSubstantiveAt', 'change date must not be after release.asOf');
      }
    }
  }
  for (const listing of data.listings) checkListing(listing, index, report);
  for (const score of data.scores) checkScore(score, index, report);
  for (const record of data.evidence) {
    if (!index.sources.has(record.sourceId)) {
      report('evidence', record.id, 'sourceId', 'referenced source does not exist');
    }
    if (utcMillis(record.observedAt) > asOf) {
      report('evidence', record.id, 'observedAt', 'observedAt must not be after release.asOf');
    }
  }
  checkRecipes(data, index, report);
  for (const source of data.sources) checkSourceChain(source, index, report);

  // Keep time and offer diagnostics after reference and rights errors.
  for (const listing of data.listings) {
    checkOfferDates(listing, asOf, report);
    checkOfferTerms(listing, report);
  }
  for (const score of data.scores) {
    if (utcMillis(score.evaluatedAt) > asOf) {
      report('scores', score.id, 'evaluatedAt', 'evaluatedAt must not be after release.asOf');
    }
  }
  for (const source of data.sources) {
    if (utcMillis(source.reviewedAt) > asOf) {
      report('sources', source.id, 'reviewedAt', 'reviewedAt must not be after release.asOf');
    }
  }
}
