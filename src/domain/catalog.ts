import { z } from 'zod';

const SUPPORTED_SCHEMA_VERSION = '1.0.0';

const PERMISSION_USES = [
  'publicStorage',
  'display',
  'ranking',
  'history',
  'export',
] as const;

const ROOT_FIELDS = [
  'release',
  'models',
  'providers',
  'listings',
  'benchmarks',
  'scores',
  'sources',
  'evidence',
  'recipes',
] as const;

type SectionName = (typeof ROOT_FIELDS)[number];

const CANONICAL_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const UTC_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseUtcTimestamp(value: string): number | null {
  const match = UTC_TIMESTAMP.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const millisecond = match[7] ? Number(match[7].padEnd(3, '0')) : 0;

  if (year < 1 || month < 1 || month > 12) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  if (day < 1 || day > daysInMonth[month - 1]) return null;

  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);
  return date.getTime();
}

function isUtcTimestamp(value: string): boolean {
  return parseUtcTimestamp(value) !== null;
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname.length > 0 &&
      url.username.length === 0 &&
      url.password.length === 0
    );
  } catch {
    return false;
  }
}

const nonEmptyString = z
  .string()
  .refine((value) => value.trim().length > 0, 'must not be empty');
const finiteNumber = z
  .number()
  .refine((value) => Number.isFinite(value), 'must be a finite number');
const decimalString = z
  .string()
  .regex(CANONICAL_DECIMAL, 'must be a non-negative decimal string');
const utcTimestamp = z
  .string()
  .refine(isUtcTimestamp, 'must be a valid UTC timestamp');
const httpsUrl = z.string().refine(isHttpsUrl, 'must be an HTTPS URL');

const ReleaseSchema = z.strictObject({
  schemaVersion: z.literal(SUPPORTED_SCHEMA_VERSION, {
    error: `missing or unsupported schemaVersion; expected ${SUPPORTED_SCHEMA_VERSION}`,
  }),
  releaseId: nonEmptyString,
  asOf: utcTimestamp,
  methodologyVersion: nonEmptyString,
  recipeVersions: z.record(z.string(), z.number().int().positive()),
  fixture: z.boolean().optional(),
});

const ModelSchema = z.strictObject({
  id: nonEmptyString,
  slug: nonEmptyString,
  name: nonEmptyString,
  developer: nonEmptyString,
  release: nonEmptyString,
  identityStatus: z.enum(['verified', 'provisional', 'unverified']),
  taskTags: z.array(nonEmptyString).min(1),
  lifecycle: z.enum(['active', 'beta', 'deprecated', 'retiring']),
  retiresAt: utcTimestamp.optional(),
  capabilities: z.array(nonEmptyString),
  supportedVariants: z.array(nonEmptyString).min(1),
  evidenceIds: z.array(nonEmptyString).min(1),
  weightsUrl: httpsUrl.optional(),
  licenseName: nonEmptyString.optional(),
  licenseUrl: httpsUrl.optional(),
  licenseCategory: z
    .enum(['permissive', 'copyleft', 'restricted', 'proprietary'])
    .optional(),
  selfHostDifficulty: z.enum(['easy', 'moderate', 'hard']).optional(),
});

const ProviderSchema = z.strictObject({
  id: nonEmptyString,
  name: nonEmptyString,
  url: httpsUrl,
  freeProvider: z.boolean(),
});

const OfferSchema = z.strictObject({
  freeSubtype: z
    .enum(['always-free', 'free-tier', 'rate-limited'])
    .optional(),
  terms: nonEmptyString.optional(),
  verifiedAt: utcTimestamp,
  reviewBy: utcTimestamp,
  expiresAt: utcTimestamp.optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'must be a three-letter uppercase currency code')
    .optional(),
  inputPerMillion: decimalString.nullable().optional(),
  outputPerMillion: decimalString.nullable().optional(),
  priceCheckedAt: utcTimestamp.optional(),
  sourceId: nonEmptyString,
});

const ListingSchema = z.strictObject({
  id: nonEmptyString,
  modelId: nonEmptyString,
  providerId: nonEmptyString,
  externalProductId: nonEmptyString,
  plan: nonEmptyString,
  accessMethod: z.enum(['web-chat', 'coding-tool', 'api', 'local']),
  hosting: z.enum(['cloud', 'self-host']),
  billingType: z.enum(['free', 'paid', 'subscription']),
  status: z.enum(['active', 'retiring']),
  supportedVariants: z.array(nonEmptyString).min(1),
  capabilities: z.array(nonEmptyString),
  contextTokens: z.number().int().positive(),
  mainLimit: nonEmptyString,
  signupRequired: z.boolean(),
  trainingPolicy: z.enum(['yes', 'no', 'unknown']),
  useUrl: httpsUrl.optional(),
  setupSteps: z.array(nonEmptyString).optional(),
  evidenceIds: z.array(nonEmptyString).min(1),
  offer: OfferSchema,
});

const BenchmarkSchema = z.strictObject({
  id: nonEmptyString,
  name: nonEmptyString,
  version: nonEmptyString,
  protocol: nonEmptyString,
  metric: nonEmptyString,
  unit: z.enum(['percent', 'points', 'seconds', 'tokens-per-second', 'usd']),
  direction: z.enum(['higher', 'lower']),
  allowedRange: z
    .tuple([finiteNumber, finiteNumber])
    .refine(
      ([minimum, maximum]) => minimum <= maximum,
      'allowed range minimum must not exceed maximum',
    ),
  evaluationIds: z.array(nonEmptyString).min(1),
  variants: z.array(nonEmptyString).min(1),
});

const ScoreSchema = z.strictObject({
  id: nonEmptyString,
  modelId: nonEmptyString,
  benchmarkId: nonEmptyString,
  value: finiteNumber,
  variant: nonEmptyString,
  evaluatedAt: utcTimestamp,
  sourceType: z.enum(['independent', 'self-reported']),
  runId: nonEmptyString.optional(),
  evidenceIds: z.array(nonEmptyString).min(1),
});

const SourceSchema = z.strictObject({
  id: nonEmptyString,
  publisher: nonEmptyString,
  url: httpsUrl,
  termsUrl: httpsUrl,
  attribution: nonEmptyString,
  reviewedAt: utcTimestamp,
  intermediaryOf: nonEmptyString.optional(),
  permissions: z.strictObject({
    publicStorage: z.boolean(),
    display: z.boolean(),
    ranking: z.boolean(),
    history: z.boolean(),
    export: z.boolean(),
  }),
});

const EvidenceSchema = z.strictObject({
  id: nonEmptyString,
  sourceId: nonEmptyString,
  url: httpsUrl,
  fields: z.array(nonEmptyString).min(1),
  observedAt: utcTimestamp,
  scope: nonEmptyString.optional(),
  qualification: nonEmptyString.optional(),
});

const TaskRecipeSchema = z.strictObject({
  id: nonEmptyString,
  version: z.number().int().positive(),
  taskId: nonEmptyString,
  requiredCapabilities: z.array(nonEmptyString),
  evaluationIds: z.array(nonEmptyString).min(1),
  protocols: z.array(nonEmptyString).min(1),
  variants: z.array(nonEmptyString).min(1),
  evidenceSelectionRule: nonEmptyString.optional(),
  weights: z.record(z.string(), finiteNumber.nonnegative()),
  explanation: nonEmptyString,
});

export const CatalogSchema = z.strictObject({
  release: ReleaseSchema,
  models: z.array(ModelSchema),
  providers: z.array(ProviderSchema),
  listings: z.array(ListingSchema),
  benchmarks: z.array(BenchmarkSchema),
  scores: z.array(ScoreSchema),
  sources: z.array(SourceSchema),
  evidence: z.array(EvidenceSchema),
  recipes: z.array(TaskRecipeSchema),
});

export type Catalog = z.infer<typeof CatalogSchema>;
export type Release = z.infer<typeof ReleaseSchema>;
export type Model = z.infer<typeof ModelSchema>;
export type Provider = z.infer<typeof ProviderSchema>;
export type Listing = z.infer<typeof ListingSchema>;
export type Benchmark = z.infer<typeof BenchmarkSchema>;
export type Score = z.infer<typeof ScoreSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type TaskRecipe = z.infer<typeof TaskRecipeSchema>;

export interface ValidationIssue {
  recordId: string;
  path: string;
  message: string;
}

export interface ValidateCatalogOptions {
  /**
   * Production validation rejects fixture-tagged releases.
   * Defaults to true so callers must opt in to synthetic records.
   */
  production?: boolean;
}

export type CatalogValidation =
  | { ok: true; data: Catalog }
  | { ok: false; issues: ValidationIssue[] };

function formatPathSegments(path: readonly PropertyKey[]): string {
  let output = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      output += `[${segment}]`;
    } else {
      output += output.length > 0 ? `.${String(segment)}` : String(segment);
    }
  }
  return output;
}

function reportSchemaIssues(
  error: z.ZodError,
  report: (field: string, message: string) => void,
): void {
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        report(formatPathSegments([...issue.path, key]), `unknown field for schema ${SUPPORTED_SCHEMA_VERSION}`);
      }
    } else {
      report(formatPathSegments(issue.path), issue.message);
    }
  }
}

function recordPath(section: SectionName, recordId: string, field: string): string {
  return field.length > 0
    ? `${section}[${recordId}].${field}`
    : `${section}[${recordId}]`;
}

function addIssue(
  issues: ValidationIssue[],
  section: SectionName,
  recordId: string,
  field: string,
  message: string,
): void {
  issues.push({ recordId, path: recordPath(section, recordId, field), message });
}

function addReleaseIssue(
  issues: ValidationIssue[],
  releaseId: string,
  field: string,
  message: string,
): void {
  issues.push({
    recordId: releaseId,
    path: field.length > 0 ? `release.${field}` : 'release',
    message,
  });
}

function recordIdOf(value: unknown, index: number): string {
  if (isRecord(value) && typeof value.id === 'string' && value.id.length > 0) {
    return value.id;
  }
  return `#${index}`;
}

function parseRecords<T>(
  section: SectionName,
  rawRecords: unknown[],
  schema: z.ZodType<T>,
  issues: ValidationIssue[],
): T[] {
  const records: T[] = [];
  rawRecords.forEach((value, index) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const recordId = recordIdOf(value, index);
      reportSchemaIssues(result.error, (field, message) =>
        addIssue(issues, section, recordId, field, message),
      );
      return;
    }
    records.push(result.data);
  });
  return records;
}

function checkDuplicateValues<T>(
  issues: ValidationIssue[],
  section: SectionName,
  records: readonly T[],
  getValue: (record: T) => string,
  getRecordId: (record: T) => string,
  field: string,
  label: string,
): void {
  const seen = new Set<string>();
  for (const record of records) {
    const value = getValue(record);
    if (seen.has(value)) {
      addIssue(issues, section, getRecordId(record), field, `duplicate ${label}`);
    } else {
      seen.add(value);
    }
  }
}

function requireReference(
  issues: ValidationIssue[],
  section: SectionName,
  recordId: string,
  field: string,
  value: string,
  targets: ReadonlySet<string>,
  label: string,
): void {
  if (!targets.has(value)) {
    addIssue(issues, section, recordId, field, `referenced ${label} does not exist`);
  }
}

function checkEvidence(
  issues: ValidationIssue[],
  evidenceById: ReadonlyMap<string, Evidence>,
  section: 'models' | 'listings' | 'scores',
  record: Model | Listing | Score,
  requiredFields: readonly string[],
): void {
  const covered = new Set<string>();
  for (const id of record.evidenceIds) {
    const citation = evidenceById.get(id);
    if (!citation) {
      addIssue(issues, section, record.id, 'evidenceIds', 'referenced evidence does not exist');
      continue;
    }
    for (const field of citation.fields) covered.add(field);
  }
  for (const field of requiredFields) {
    if (!covered.has(field)) {
      addIssue(issues, section, record.id, 'evidenceIds', `missing evidence for ${field}`);
    }
  }
}

function timestampOf(value: string): number {
  return parseUtcTimestamp(value) as number;
}

function checkOfferDates(
  issues: ValidationIssue[],
  listing: Listing,
  asOf: number,
): void {
  const verifiedAt = timestampOf(listing.offer.verifiedAt);
  const reviewBy = timestampOf(listing.offer.reviewBy);

  if (reviewBy <= verifiedAt) {
    addIssue(
      issues,
      'listings',
      listing.id,
      'offer.reviewBy',
      'reviewBy must be after verifiedAt',
    );
  }
  if (verifiedAt > asOf) {
    addIssue(
      issues,
      'listings',
      listing.id,
      'offer.verifiedAt',
      'verifiedAt must not be after release.asOf',
    );
  }
  if (
    listing.offer.priceCheckedAt &&
    timestampOf(listing.offer.priceCheckedAt) > asOf
  ) {
    addIssue(
      issues,
      'listings',
      listing.id,
      'offer.priceCheckedAt',
      'priceCheckedAt must not be after release.asOf',
    );
  }
  if (listing.offer.expiresAt) {
    const expiresAt = timestampOf(listing.offer.expiresAt);
    if (expiresAt <= verifiedAt) {
      addIssue(
        issues,
        'listings',
        listing.id,
        'offer.expiresAt',
        'expiresAt must be after verifiedAt',
      );
    }
  }
}

function checkListingOffer(
  issues: ValidationIssue[],
  listing: Listing,
): void {
  const { offer } = listing;

  if (listing.billingType === 'paid') {
    const hasTokenPrice =
      offer.inputPerMillion !== null && offer.inputPerMillion !== undefined
        ? true
        : offer.outputPerMillion !== null && offer.outputPerMillion !== undefined;

    if (hasTokenPrice) {
      if (!offer.currency) {
        addIssue(
          issues,
          'listings',
          listing.id,
          'offer.currency',
          'paid token prices require a currency',
        );
      }
      if (!offer.priceCheckedAt) {
        addIssue(
          issues,
          'listings',
          listing.id,
          'offer.priceCheckedAt',
          'paid token prices require a price check date',
        );
      }
    } else if (!offer.terms) {
      addIssue(
        issues,
        'listings',
        listing.id,
        'offer.terms',
        'paid route requires token prices or billing terms',
      );
    }
  } else if (listing.billingType === 'subscription') {
    if (!offer.terms) {
      addIssue(
        issues,
        'listings',
        listing.id,
        'offer.terms',
        'subscription route requires billing terms',
      );
    }
  } else if (!offer.freeSubtype) {
    addIssue(
      issues,
      'listings',
      listing.id,
      'offer.freeSubtype',
      'free route requires a free subtype',
    );
  }

  if (listing.accessMethod === 'local') {
    if (!listing.setupSteps || listing.setupSteps.length === 0) {
      addIssue(
        issues,
        'listings',
        listing.id,
        'setupSteps',
        'local route requires setup steps',
      );
    }
  } else if (!listing.useUrl) {
    addIssue(
      issues,
      'listings',
      listing.id,
      'useUrl',
      'non-local route requires a use URL',
    );
  }
}

function checkSources(
  issues: ValidationIssue[],
  sources: readonly Source[],
): void {
  const sourceById = new Map(sources.map((source) => [source.id, source]));

  for (const source of sources) {
    let current: Source | undefined = source;
    const visited = new Set<string>();

    while (current) {
      if (visited.has(current.id)) {
        addIssue(
          issues,
          'sources',
          source.id,
          'intermediaryOf',
          'source intermediary chain contains a cycle',
        );
        break;
      }
      visited.add(current.id);

      for (const use of PERMISSION_USES) {
        if (!current.permissions[use]) {
          addIssue(
            issues,
            'sources',
            current.id,
            `permissions.${use}`,
            `source does not permit ${use}`,
          );
        }
      }

      if (!current.intermediaryOf) break;

      const upstream = sourceById.get(current.intermediaryOf);
      if (!upstream) {
        addIssue(
          issues,
          'sources',
          current.id,
          'intermediaryOf',
          'referenced upstream source does not exist',
        );
        break;
      }
      current = upstream;
    }
  }
}

function dedupeIssues(issues: readonly ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  const unique: ValidationIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.recordId}\u0000${issue.path}\u0000${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(issue);
  }
  return unique;
}

export function validateCatalog(
  input: unknown,
  options: ValidateCatalogOptions = {},
): CatalogValidation {
  const production = options.production ?? true;
  const issues: ValidationIssue[] = [];

  if (!isRecord(input)) {
    return {
      ok: false,
      issues: [
        {
          recordId: 'catalog',
          path: 'catalog',
          message: 'must be a JSON object',
        },
      ],
    };
  }

  const allowedFields = new Set<string>(ROOT_FIELDS);
  for (const key of Object.keys(input)) {
    if (!allowedFields.has(key)) {
      issues.push({
        recordId: 'catalog',
        path: key,
        message: `unknown top-level field for schema ${SUPPORTED_SCHEMA_VERSION}`,
      });
    }
  }

  const releaseRaw = input.release;
  if (!isRecord(releaseRaw)) {
    addReleaseIssue(issues, 'release', '', 'must be an object');
  }

  const rawSections = {} as Record<SectionName, unknown[]>;
  for (const section of ROOT_FIELDS) {
    if (section === 'release') continue;
    const value = input[section];
    if (!Array.isArray(value)) {
      issues.push({
        recordId: section,
        path: section,
        message: 'must be an array',
      });
    } else {
      rawSections[section] = value;
    }
  }

  if (issues.length > 0 || !isRecord(releaseRaw)) {
    return { ok: false, issues: dedupeIssues(issues) };
  }

  const releaseId =
    typeof releaseRaw.releaseId === 'string' && releaseRaw.releaseId.length > 0
      ? releaseRaw.releaseId
      : 'release';
  const releaseResult = ReleaseSchema.safeParse(releaseRaw);
  if (!releaseResult.success) {
    reportSchemaIssues(releaseResult.error, (field, message) =>
      addReleaseIssue(issues, releaseId, field, message),
    );
  }
  const release = releaseResult.success ? releaseResult.data : undefined;

  const models = parseRecords('models', rawSections.models, ModelSchema, issues);
  const providers = parseRecords(
    'providers',
    rawSections.providers,
    ProviderSchema,
    issues,
  );
  const listings = parseRecords(
    'listings',
    rawSections.listings,
    ListingSchema,
    issues,
  );
  const benchmarks = parseRecords(
    'benchmarks',
    rawSections.benchmarks,
    BenchmarkSchema,
    issues,
  );
  const scores = parseRecords('scores', rawSections.scores, ScoreSchema, issues);
  const sources = parseRecords('sources', rawSections.sources, SourceSchema, issues);
  const evidence = parseRecords(
    'evidence',
    rawSections.evidence,
    EvidenceSchema,
    issues,
  );
  const recipes = parseRecords(
    'recipes',
    rawSections.recipes,
    TaskRecipeSchema,
    issues,
  );

  if (issues.length > 0 || !release) {
    return { ok: false, issues: dedupeIssues(issues) };
  }

  if (production && release.fixture === true) {
    addReleaseIssue(
      issues,
      release.releaseId,
      'fixture',
      'fixture releases are not allowed in production',
    );
  }

  const sectionsWithIds: Array<
    [SectionName, ReadonlyArray<{ id: string }>]
  > = [
    ['models', models],
    ['providers', providers],
    ['listings', listings],
    ['benchmarks', benchmarks],
    ['scores', scores],
    ['sources', sources],
    ['evidence', evidence],
    ['recipes', recipes],
  ];
  for (const [name, records] of sectionsWithIds) {
    checkDuplicateValues(
      issues,
      name,
      records,
      (record) => record.id,
      (record) => record.id,
      'id',
      `${name} ID`,
    );
  }

  checkDuplicateValues(
    issues,
    'models',
    models,
    (model) => model.slug,
    (model) => model.id,
    'slug',
    'model slug',
  );

  const modelIds = new Set(models.map((model) => model.id));
  const modelById = new Map(models.map((model) => [model.id, model]));
  const providerIds = new Set(providers.map((provider) => provider.id));
  const benchmarkIds = new Set(benchmarks.map((benchmark) => benchmark.id));
  const sourceIds = new Set(sources.map((source) => source.id));
  const evidenceById = new Map(evidence.map((record) => [record.id, record]));
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const benchmarkById = new Map(
    benchmarks.map((benchmark) => [benchmark.id, benchmark]),
  );
  const evaluationIds = new Set(
    benchmarks.flatMap((benchmark) => benchmark.evaluationIds),
  );
  const benchmarkByEvaluationId = new Map<string, Benchmark>();
  for (const benchmark of benchmarks) {
    for (const evaluationId of benchmark.evaluationIds) {
      if (!benchmarkByEvaluationId.has(evaluationId)) {
        benchmarkByEvaluationId.set(evaluationId, benchmark);
      }
    }
  }

  for (const model of models) {
    checkEvidence(issues, evidenceById, 'models', model, []);
  }

  for (const listing of listings) {
    requireReference(
      issues,
      'listings',
      listing.id,
      'modelId',
      listing.modelId,
      modelIds,
      'model',
    );
    requireReference(
      issues,
      'listings',
      listing.id,
      'providerId',
      listing.providerId,
      providerIds,
      'provider',
    );
    const model = modelById.get(listing.modelId);
    if (model) {
      for (const variant of listing.supportedVariants) {
        if (!model.supportedVariants.includes(variant)) {
          addIssue(
            issues,
            'listings',
            listing.id,
            'supportedVariants',
            'variant is not declared by the model',
          );
        }
      }
    }
    const claims = [listing.billingType === 'free' ? 'freeSubtype' : 'price'];
    if (listing.trainingPolicy !== 'unknown') claims.push('trainingPolicy');
    checkEvidence(issues, evidenceById, 'listings', listing, claims);
    requireReference(
      issues,
      'listings',
      listing.id,
      'offer.sourceId',
      listing.offer.sourceId,
      sourceIds,
      'source',
    );
  }

  for (const score of scores) {
    requireReference(
      issues,
      'scores',
      score.id,
      'modelId',
      score.modelId,
      modelIds,
      'model',
    );
    requireReference(
      issues,
      'scores',
      score.id,
      'benchmarkId',
      score.benchmarkId,
      benchmarkIds,
      'benchmark',
    );
    checkEvidence(issues, evidenceById, 'scores', score, ['value']);

    const benchmark = benchmarkById.get(score.benchmarkId);
    if (!benchmark) continue;

    if (!benchmark.variants.includes(score.variant)) {
      addIssue(issues, 'scores', score.id, 'variant', 'variant is not declared by the score benchmark');
    } else if (!recipes.some((recipe) =>
      recipe.variants.includes(score.variant) &&
      recipe.evaluationIds.some((id) => benchmark.evaluationIds.includes(id)),
    )) {
      addIssue(
        issues,
        'scores',
        score.id,
        'variant',
        'variant is not declared by a compatible approved recipe',
      );
    }

    const [minimum, maximum] = benchmark.allowedRange;
    if (score.value < minimum || score.value > maximum) {
      addIssue(
        issues,
        'scores',
        score.id,
        'value',
        'score is outside the benchmark allowed range',
      );
    }
  }

  for (const record of evidence) {
    requireReference(
      issues,
      'evidence',
      record.id,
      'sourceId',
      record.sourceId,
      sourceIds,
      'source',
    );
    if (timestampOf(record.observedAt) > timestampOf(release.asOf)) {
      addIssue(
        issues,
        'evidence',
        record.id,
        'observedAt',
        'observedAt must not be after release.asOf',
      );
    }
  }

  for (const recipe of recipes) {
    for (const evaluationId of recipe.evaluationIds) {
      requireReference(
        issues,
        'recipes',
        recipe.id,
        'evaluationIds',
        evaluationId,
        evaluationIds,
        'evaluation',
      );
    }

    const allowedVariants = new Set<string>();
    for (const evaluationId of recipe.evaluationIds) {
      const benchmark = benchmarkByEvaluationId.get(evaluationId);
      if (!benchmark) continue;
      for (const variant of benchmark.variants) {
        allowedVariants.add(variant);
      }
    }
    for (const variant of recipe.variants) {
      if (!allowedVariants.has(variant)) {
        addIssue(
          issues,
          'recipes',
          recipe.id,
          'variants',
          'variant is not declared by any referenced benchmark',
        );
      }
    }

    if (release.recipeVersions[recipe.id] !== recipe.version) {
      addIssue(
        issues,
        'recipes',
        recipe.id,
        'version',
        'recipe version is not approved by this release',
      );
    }
  }

  for (const [recipeId, approvedVersion] of Object.entries(
    release.recipeVersions,
  )) {
    const recipe = recipeById.get(recipeId);
    if (!recipe) {
      addReleaseIssue(
        issues,
        release.releaseId,
        `recipeVersions.${recipeId}`,
        'referenced recipe does not exist',
      );
    } else if (recipe.version !== approvedVersion) {
      addReleaseIssue(
        issues,
        release.releaseId,
        `recipeVersions.${recipeId}`,
        'approved version does not match the recipe version',
      );
    }
  }

  checkSources(issues, sources);

  const asOf = timestampOf(release.asOf);
  for (const listing of listings) {
    checkOfferDates(issues, listing, asOf);
    checkListingOffer(issues, listing);
  }

  for (const score of scores) {
    if (timestampOf(score.evaluatedAt) > asOf) {
      addIssue(
        issues,
        'scores',
        score.id,
        'evaluatedAt',
        'evaluatedAt must not be after release.asOf',
      );
    }
  }

  for (const source of sources) {
    if (timestampOf(source.reviewedAt) > asOf) {
      addIssue(
        issues,
        'sources',
        source.id,
        'reviewedAt',
        'reviewedAt must not be after release.asOf',
      );
    }
  }

  const uniqueIssues = dedupeIssues(issues);
  if (uniqueIssues.length > 0) {
    return { ok: false, issues: uniqueIssues };
  }

  return {
    ok: true,
    data: {
      release,
      models,
      providers,
      listings,
      benchmarks,
      scores,
      sources,
      evidence,
      recipes,
    },
  };
}
