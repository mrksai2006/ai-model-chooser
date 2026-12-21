import { CatalogSchema, type Catalog, type Source } from '../domain/catalog.ts';
import { ordered, permittedFacts, publicationChains, type PublicationChains } from '../domain/publication.ts';

export const EXPORT_FILES = [
  'catalog.json', 'models.csv', 'listings.csv', 'scores.csv', 'evidence.csv', 'manifest.json',
] as const;
export type ExportFileName = (typeof EXPORT_FILES)[number];

const EXPORT_PRICE_UNIT = 'Listed currency per million tokens';

// Opt in to new public fields deliberately, even if they pass catalog validation.
const schema = CatalogSchema.shape;
const ExportModelSchema = schema.models.element.pick({
  id: true, slug: true, name: true, developer: true, release: true, identityStatus: true,
  taskTags: true, lifecycle: true, retiresAt: true, capabilities: true, supportedVariants: true,
  evidenceIds: true, weightsUrl: true, licenseName: true, licenseUrl: true, licenseCategory: true,
  selfHostDifficulty: true,
}).strip();
const ExportOfferSchema = schema.listings.element.shape.offer.pick({
  freeSubtype: true, terms: true, verifiedAt: true, reviewBy: true, expiresAt: true, currency: true,
  inputPerMillion: true, outputPerMillion: true, priceCheckedAt: true, sourceId: true,
}).strip();
const ExportListingSchema = schema.listings.element.pick({
  id: true, modelId: true, providerId: true, externalProductId: true, plan: true, accessMethod: true,
  hosting: true, billingType: true, status: true, retiresAt: true, supportedVariants: true,
  capabilities: true, contextTokens: true, mainLimit: true, signupRequired: true, trainingPolicy: true,
  useUrl: true, setupSteps: true, evidenceIds: true,
}).extend({ offer: ExportOfferSchema }).strip();
const ExportProviderSchema = schema.providers.element.pick({
  id: true, name: true, url: true, freeProvider: true,
}).strip();
const ExportBenchmarkSchema = schema.benchmarks.element.pick({
  id: true, name: true, version: true, protocol: true, metric: true, unit: true, direction: true,
  allowedRange: true, evaluationIds: true, variants: true,
}).strip();
const ExportScoreSchema = schema.scores.element.pick({
  id: true, modelId: true, benchmarkId: true, value: true, variant: true, evaluatedAt: true,
  sourceType: true, runId: true, evidenceIds: true,
}).strip();
const ExportSourceSchema = schema.sources.element.pick({
  id: true, publisher: true, url: true, termsUrl: true, attribution: true, reviewedAt: true,
  intermediaryOf: true,
}).strip();
const ExportEvidenceSchema = schema.evidence.element.pick({
  id: true, sourceId: true, url: true, fields: true, observedAt: true, scope: true, qualification: true,
}).strip();

function csvCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const raw = Array.isArray(value) ? value.join('|') : String(value);
  const text = /^\s*[=+@-]|^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function buildAttribution(sources: readonly Source[]) {
  return sources.map(({ id: sourceId, publisher, url, termsUrl, attribution }) =>
    ({ sourceId, publisher, url, termsUrl, attribution }));
}

type Attribution = ReturnType<typeof buildAttribution>;
type PermittedFacts = ReturnType<typeof permittedFacts>;

function buildManifest(
  release: Catalog['release'],
  benchmarks: readonly Catalog['benchmarks'][number][],
  attribution: Attribution,
  omissions: PermittedFacts['omissions'],
) {
  const { releaseId, asOf: releaseDate, schemaVersion, methodologyVersion, recipeVersions } = release;
  return {
    releaseId, releaseDate, schemaVersion, methodologyVersion, recipeVersions,
    units: {
      ...Object.fromEntries(benchmarks.map(item => [item.id, item.unit])),
      price: EXPORT_PRICE_UNIT,
    },
    attribution, omissions,
  };
}

function buildCatalogDocument(
  release: Catalog['release'],
  facts: Pick<PermittedFacts, 'models' | 'listings' | 'scores' | 'sources' | 'evidence'>,
  providers: readonly Catalog['providers'][number][],
  benchmarks: readonly Catalog['benchmarks'][number][],
) {
  const { releaseId, asOf: releaseDate, schemaVersion, methodologyVersion, recipeVersions } = release;
  return {
    release: { releaseId, asOf: releaseDate, schemaVersion, methodologyVersion, recipeVersions },
    models: ExportModelSchema.array().parse(facts.models),
    providers: ExportProviderSchema.array().parse(providers),
    benchmarks,
    scores: ExportScoreSchema.array().parse(facts.scores),
    sources: ExportSourceSchema.array().parse(facts.sources),
    evidence: ExportEvidenceSchema.array().parse(facts.evidence),
    listings: ExportListingSchema.array().parse(facts.listings).map(({ offer, ...listing }) => ({
      ...listing,
      offer: {
        ...offer, inputPerMillion: offer.inputPerMillion ?? null,
        outputPerMillion: offer.outputPerMillion ?? null,
      },
    })),
  };
}

interface CsvReferences {
  evidenceIds?: readonly string[];
  offerSourceId?: string;
  sourceId?: string;
}

interface CsvContext {
  release: Pick<Catalog['release'], 'releaseId' | 'asOf' | 'schemaVersion'>;
  byEvidence: ReadonlyMap<string, string>;
  chains: PublicationChains;
  credits: ReadonlyMap<string, Attribution[number]>;
}

function csvCredit(row: CsvReferences, context: CsvContext): string {
  const publishers = new Set<string>();
  function include(sourceId: string | undefined) {
    if (!sourceId) return;
    for (const id of context.chains.get(sourceId) ?? []) publishers.add(id);
  }
  for (const id of row.evidenceIds ?? []) include(context.byEvidence.get(id));
  include(row.offerSourceId ?? row.sourceId);
  return JSON.stringify([...publishers].sort().map(id => context.credits.get(id)));
}

function csv<T extends CsvReferences>(
  columns: readonly (keyof T & string)[],
  rows: readonly T[],
  context: CsvContext,
): string {
  const { releaseId, asOf, schemaVersion } = context.release;
  const lines = [[...columns, 'releaseId', 'releaseDate', 'schemaVersion', 'attribution'].join(',')];
  for (const row of rows) {
    lines.push([
      ...columns.map(column => row[column]),
      releaseId, asOf, schemaVersion, csvCredit(row, context),
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function buildExports(catalog: Catalog) {
  const facts = permittedFacts(catalog, 'export');
  const providerIds = new Set(facts.listings.map(item => item.providerId));
  const providers = ordered(catalog.providers.filter(item => providerIds.has(item.id)));
  const benchmarks = ExportBenchmarkSchema.array().parse(ordered(catalog.benchmarks));
  const attribution = buildAttribution(facts.sources);
  const manifest = buildManifest(catalog.release, benchmarks, attribution, facts.omissions);
  const document = buildCatalogDocument(catalog.release, facts, providers, benchmarks);

  // CSV rows share the JSON allowlist. Only the permission check needs the full source records.
  const { models, listings, scores, evidence, release } = document;
  const context: CsvContext = {
    release,
    byEvidence: new Map(evidence.map(item => [item.id, item.sourceId])),
    chains: publicationChains(facts.sources, 'export'),
    credits: new Map(attribution.map(item => [item.sourceId, item])),
  };

  const files: Record<ExportFileName, string> = {
    'catalog.json': json(document),
    'manifest.json': json(manifest),
    'models.csv': csv(['id', 'slug', 'name', 'developer', 'lifecycle', 'evidenceIds'], models, context),
    'listings.csv': csv([
      'id', 'modelId', 'providerId', 'plan', 'billingType', 'status', 'mainLimit', 'signupRequired',
      'trainingPolicy', 'contextTokens', 'evidenceIds', 'freeSubtype', 'terms', 'currency',
      'inputPerMillion', 'outputPerMillion', 'priceCheckedAt', 'verifiedAt', 'reviewBy', 'offerSourceId',
    ], listings.map(({ offer, ...item }) => ({ ...item, ...offer, offerSourceId: offer.sourceId })), context),
    'scores.csv': csv([
      'id', 'modelId', 'benchmarkId', 'value', 'variant', 'evaluatedAt', 'sourceType', 'evidenceIds',
    ], scores, context),
    'evidence.csv': csv(['id', 'sourceId', 'url', 'fields', 'observedAt'], evidence, context),
  };
  return { files, manifest };
}
