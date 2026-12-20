import { z } from 'zod';

import { CANONICAL_DECIMAL } from './price.ts';

export const SUPPORTED_SCHEMA_VERSION = '1.2.0';
const SUPPORTED_VERSIONS = ['1.0.0', '1.1.0', SUPPORTED_SCHEMA_VERSION] as const;

const UTC_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

/** Return NaN for invalid dates instead of accepting JavaScript's calendar rollover. */
export function utcMillis(value: string): number {
  const match = UTC_TIMESTAMP.exec(value);
  if (!match) return NaN;

  const [, year, month, day, hour, minute, second] = match.map(Number);
  const millisecond = Number((match[7] ?? '').padEnd(3, '0'));
  if (year < 1 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return NaN;
  }

  // setUTCFullYear preserves years 0001–0099, unlike Date.UTC.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCMonth() !== month - 1) return NaN;
  return date.setUTCHours(hour, minute, second, millisecond);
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
  .refine((value) => Number.isFinite(utcMillis(value)), 'must be a valid UTC timestamp');
const httpsUrl = z.string().refine(isHttpsUrl, 'must be an HTTPS URL');
const nonEmptyList = z.array(nonEmptyString).min(1);

const ReleaseSchema = z.strictObject({
  schemaVersion: z.enum(SUPPORTED_VERSIONS, {
    error: `missing or unsupported schemaVersion; expected ${SUPPORTED_VERSIONS.join(' or ')}`,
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
  taskTags: nonEmptyList,
  lifecycle: z.enum(['active', 'beta', 'deprecated', 'retiring']),
  retiresAt: utcTimestamp.optional(),
  lastSubstantiveAt: utcTimestamp.optional(),
  capabilities: z.array(nonEmptyString),
  supportedVariants: nonEmptyList,
  evidenceIds: nonEmptyList,
  weightsUrl: httpsUrl.optional(),
  licenseName: nonEmptyString.optional(),
  licenseUrl: httpsUrl.optional(),
  licenseCategory: z
    .enum(['permissive', 'copyleft', 'restricted', 'proprietary', 'non-commercial'])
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
  freeSubtype: z.enum(['always-free', 'free-tier', 'rate-limited']).optional(),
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
  status: z.enum(['active', 'beta', 'deprecated', 'retiring']),
  retiresAt: utcTimestamp.optional(),
  supportedVariants: nonEmptyList,
  capabilities: z.array(nonEmptyString),
  contextTokens: z.number().int().positive().nullable(),
  mainLimit: nonEmptyString,
  signupRequired: z.boolean(),
  trainingPolicy: z.enum(['yes', 'no', 'unknown']),
  useUrl: httpsUrl.optional(),
  setupSteps: z.array(nonEmptyString).optional(),
  evidenceIds: nonEmptyList,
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
  evaluationIds: nonEmptyList,
  variants: nonEmptyList,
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
  evidenceIds: nonEmptyList,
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
  fields: nonEmptyList,
  observedAt: utcTimestamp,
  scope: nonEmptyString.optional(),
  qualification: nonEmptyString.optional(),
});

const TaskRecipeSchema = z.strictObject({
  id: nonEmptyString,
  version: z.number().int().positive(),
  taskId: nonEmptyString,
  requiredCapabilities: z.array(nonEmptyString),
  evaluationIds: nonEmptyList,
  protocols: nonEmptyList,
  variants: nonEmptyList,
  evidenceSelectionRule: nonEmptyString.optional(),
  dateWindow: z.strictObject({ start: utcTimestamp, end: utcTimestamp }).optional(),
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

export const PERMISSION_USES = SourceSchema.shape.permissions.keyof().options;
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
