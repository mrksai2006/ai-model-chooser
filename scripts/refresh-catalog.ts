import { renameSync, writeFileSync } from 'node:fs';
import process from 'node:process';

import { z } from 'zod';

import { validateCatalog, type Catalog } from '../src/domain/catalog.ts';
import { perTokenToPerMillion } from '../src/domain/price.ts';
import { fetchJsonWithRetry } from './import/http.ts';
import { isRouterModelId, isUnresolvedAlias } from './import/identity.ts';
import { normalizeDecimalString } from './import/normalize.ts';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const HUGGING_FACE_MODELS_URL = 'https://huggingface.co/api/models?pipeline_tag=text-generation&sort=downloads&direction=-1&limit=10';
const OPENROUTER_SOURCE = 'source-openrouter';
const HUGGING_FACE_SOURCE = 'source-huggingface';
const OPENROUTER_PROVIDER = 'provider-openrouter';
const HUGGING_FACE_PROVIDER = 'provider-huggingface';
const DAY_MS = 86_400_000;
const MAX_HF_MODELS = 10;

const OpenRouterEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  context_length: z.number().int().positive(),
  pricing: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  architecture: z.object({
    input_modalities: z.array(z.string()).optional(),
    output_modalities: z.array(z.string()).optional(),
  }).loose().optional(),
  supported_parameters: z.array(z.string()).optional(),
  created: z.number().finite().optional(),
}).loose();

const OpenRouterPayloadSchema = z.object({
  data: z.array(z.unknown()).min(1),
}).loose();

const HuggingFaceEntrySchema = z.object({
  id: z.string().min(1),
  tags: z.array(z.string()).optional(),
  pipeline_tag: z.string().optional(),
  downloads: z.number().finite().optional(),
  lastModified: z.string().optional(),
}).loose();

export interface RefreshCatalogOptions {
  readonly nowMs: number;
  readonly openRouterPayload: unknown;
  readonly huggingFacePayload?: unknown;
  readonly releaseId?: string;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'value';
}

function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

function decimalPrice(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return undefined;
    return normalizeDecimalString(value.toString());
  }
  return normalizeDecimalString(value);
}

function openRouterUrl(id: string): string {
  return `https://openrouter.ai/${id.split('/').map(encodeURIComponent).join('/')}`;
}

function openRouterCapabilities(entry: z.infer<typeof OpenRouterEntrySchema>): string[] {
  const capabilities = new Set<string>();
  const params = new Set((entry.supported_parameters ?? []).map((value) => value.toLowerCase()));
  if (params.has('tools')) capabilities.add('tool-calling');
  if (params.has('response_format') || params.has('structured_outputs')) {
    capabilities.add('structured-output');
  }
  if (params.has('reasoning') || params.has('include_reasoning')) capabilities.add('reasoning');
  const modalities = new Set((entry.architecture?.input_modalities ?? []).map((value) => value.toLowerCase()));
  if (modalities.has('image')) capabilities.add('vision');
  return [...capabilities].sort();
}

function isTextOutput(entry: z.infer<typeof OpenRouterEntrySchema>): boolean {
  const outputs = entry.architecture?.output_modalities;
  if (!outputs || outputs.length === 0) return true;
  const normalized = outputs.map((value) => value.toLowerCase());
  return normalized.includes('text') &&
    !normalized.some((value) => ['image', 'audio', 'speech', 'video', 'embeddings'].includes(value));
}

function buildOpenRouterRecords(nowMs: number) {
  const asOf = new Date(nowMs).toISOString();
  return (payload: unknown) => {
    const parsedPayload = OpenRouterPayloadSchema.safeParse(payload);
    if (!parsedPayload.success) throw new Error('OpenRouter response is missing a non-empty data list');

    const entries = parsedPayload.data.data
      .map((value) => OpenRouterEntrySchema.safeParse(value))
      .flatMap((result) => (result.success ? [result.data] : []))
      .filter((entry) => !isRouterModelId(entry.id) && !isUnresolvedAlias(entry.id))
      .filter(isTextOutput)
      .sort((left, right) => left.id.localeCompare(right.id));

    const groups = new Map<string, z.infer<typeof OpenRouterEntrySchema>[]>();
    for (const entry of entries) {
      const baseId = entry.id.split(':')[0] ?? '';
      if (!baseId) continue;
      const group = groups.get(baseId) ?? [];
      group.push(entry);
      groups.set(baseId, group);
    }

    const models: Catalog['models'] = [];
    const listings: Catalog['listings'] = [];
    const evidence: Catalog['evidence'] = [];

    for (const [baseId, group] of [...groups].sort(([left], [right]) => left.localeCompare(right))) {
      const modelId = `model-${slug(baseId)}`;
      const modelSlug = `openrouter-${slug(baseId)}`;
      if (models.some((model) => model.id === modelId || model.slug === modelSlug)) continue;

      const modelEvidenceId = `evidence-model-${slug(baseId)}`;
      const modelListings: Catalog['listings'] = [];
      const listingEvidence: Catalog['evidence'] = [];
      const usedListingIds = new Set<string>();
      let displayName = '';
      let createdMs: number | undefined;
      let supportsVision = false;
      const modelCapabilities = new Set<string>();

      for (const entry of group) {
        const inputPrice = decimalPrice(entry.pricing?.prompt);
        const outputPrice = decimalPrice(entry.pricing?.completion);
        if (inputPrice === undefined || outputPrice === undefined) continue;

        const capabilities = openRouterCapabilities(entry);
        for (const capability of capabilities) modelCapabilities.add(capability);
        if (capabilities.includes('vision')) supportsVision = true;
        if (createdMs === undefined && entry.created !== undefined && entry.created > 0) {
          createdMs = entry.created * 1000;
        }
        const isFree = inputPrice === '0' && outputPrice === '0';
        if (!displayName || !isFree) {
          displayName = isFree ? entry.name.replace(/\s*\(free\)\s*$/i, '') : entry.name;
        }

        const listingId = `openrouter-${slug(entry.id)}`;
        if (usedListingIds.has(listingId)) continue;
        usedListingIds.add(listingId);
        const evidenceId = `evidence-${listingId}`;
        const url = openRouterUrl(entry.id);
        const common = {
          id: listingId,
          modelId,
          providerId: OPENROUTER_PROVIDER,
          externalProductId: entry.id,
          plan: isFree ? 'Free' : 'API',
          accessMethod: 'api' as const,
          hosting: 'cloud' as const,
          status: 'active' as const,
          supportedVariants: ['standard'],
          capabilities,
          contextTokens: entry.context_length,
          signupRequired: true,
          trainingPolicy: 'unknown' as const,
          useUrl: url,
          evidenceIds: [evidenceId],
        };

        modelListings.push(isFree
          ? {
            ...common,
            billingType: 'free',
            mainLimit: 'OpenRouter free-tier rate limits apply; check the provider page',
            offer: {
              freeSubtype: 'rate-limited',
              terms: 'Free model on OpenRouter; account and rate limits may apply.',
              verifiedAt: asOf,
              reviewBy: addDays(asOf, 14),
              sourceId: OPENROUTER_SOURCE,
            },
          }
          : {
            ...common,
            billingType: 'paid',
            mainLimit: 'Paid API usage billed per million tokens; check the provider page',
            offer: {
              currency: 'USD',
              inputPerMillion: perTokenToPerMillion(inputPrice),
              outputPerMillion: perTokenToPerMillion(outputPrice),
              priceCheckedAt: asOf,
              verifiedAt: asOf,
              reviewBy: addDays(asOf, 30),
              sourceId: OPENROUTER_SOURCE,
            },
          });
        listingEvidence.push({
          id: evidenceId,
          sourceId: OPENROUTER_SOURCE,
          url,
          fields: isFree ? ['freeSubtype', 'limits'] : ['price', 'limits'],
          observedAt: asOf,
        });
      }

      if (modelListings.length === 0) continue;

      const release = createdMs === undefined ? 'Unknown release' : new Date(createdMs).toISOString().slice(0, 10);
      const developer = baseId.includes('/') ? baseId.split('/')[0]! : 'OpenRouter';
      const taskTags = supportsVision ? ['chat', 'vision'] : ['chat'];
      models.push({
        id: modelId,
        slug: modelSlug,
        name: displayName || baseId,
        developer,
        release,
        identityStatus: 'verified',
        taskTags,
        lifecycle: 'active',
        capabilities: [...modelCapabilities].sort(),
        supportedVariants: ['standard'],
        evidenceIds: [modelEvidenceId],
      });
      listings.push(...modelListings);
      evidence.push(
        {
          id: modelEvidenceId,
          sourceId: OPENROUTER_SOURCE,
          url: openRouterUrl(baseId),
          fields: ['name', 'release'],
          observedAt: asOf,
        },
        ...listingEvidence,
      );
    }

    return { models, listings, evidence };
  };
}

function licenseCategory(tagValue: string): 'permissive' | 'copyleft' | 'non-commercial' | 'restricted' {
  const value = tagValue.toLowerCase();
  if (/(^|[-_])(nc|non[-_]?commercial)/.test(value)) return 'non-commercial';
  if (/(gpl|agpl|lgpl|mpl|epl|cddl)/.test(value)) return 'copyleft';
  if (/(apache|mit|bsd|isc|cc0|unlicense|artistic)/.test(value)) return 'permissive';
  return 'restricted';
}

function buildHuggingFaceRecords(nowMs: number) {
  const asOf = new Date(nowMs).toISOString();
  return (payload: unknown) => {
    if (!Array.isArray(payload)) return { models: [], listings: [], evidence: [] };
    const entries = payload
      .map((value) => HuggingFaceEntrySchema.safeParse(value))
      .flatMap((result) => (result.success ? [result.data] : []))
      .filter((entry) => !entry.pipeline_tag ||
        ['text-generation', 'text2text-generation'].includes(entry.pipeline_tag))
      .filter((entry) => (entry.tags ?? []).some((tag) => tag.toLowerCase().startsWith('license:')))
      .sort((left, right) => (right.downloads ?? 0) - (left.downloads ?? 0) ||
        left.id.localeCompare(right.id))
      .slice(0, MAX_HF_MODELS);

    const models: Catalog['models'] = [];
    const listings: Catalog['listings'] = [];
    const evidence: Catalog['evidence'] = [];

    for (const entry of entries) {
      const licenseTag = (entry.tags ?? []).find((tag) => tag.toLowerCase().startsWith('license:'))!;
      const license = licenseTag.split(':').slice(1).join(':').trim();
      if (!license) continue;
      const modelId = `hf-${slug(entry.id)}`;
      const modelSlug = modelId;
      if (models.some((model) => model.id === modelId || model.slug === modelSlug)) continue;

      const modelUrl = `https://huggingface.co/${entry.id.split('/').map(encodeURIComponent).join('/')}`;
      const modelEvidenceId = `evidence-model-${modelSlug}`;
      const listingId = `hf-${slug(entry.id)}-local`;
      const listingEvidenceId = `evidence-${listingId}`;
      const release = entry.lastModified && /^\d{4}-\d{2}-\d{2}/.test(entry.lastModified)
        ? entry.lastModified.slice(0, 10)
        : 'Unknown release';
      const developer = entry.id.includes('/') ? entry.id.split('/')[0]! : 'Hugging Face';
      const name = entry.id.split('/').at(-1) || entry.id;

      models.push({
        id: modelId,
        slug: modelSlug,
        name,
        developer,
        release,
        identityStatus: 'verified',
        taskTags: ['chat'],
        lifecycle: 'active',
        capabilities: [],
        supportedVariants: ['standard'],
        evidenceIds: [modelEvidenceId],
        weightsUrl: modelUrl,
        licenseName: license,
        licenseUrl: modelUrl,
        licenseCategory: licenseCategory(license),
        selfHostDifficulty: 'moderate',
      });
      listings.push({
        id: listingId,
        modelId,
        providerId: HUGGING_FACE_PROVIDER,
        externalProductId: entry.id,
        plan: 'Open weights',
        accessMethod: 'local',
        hosting: 'self-host',
        billingType: 'free',
        status: 'active',
        supportedVariants: ['standard'],
        capabilities: [],
        contextTokens: null,
        mainLimit: 'Requires your own hardware and setup; license terms apply',
        signupRequired: false,
        trainingPolicy: 'unknown',
        setupSteps: ['Download the model weights from Hugging Face and run them with your preferred inference server.'],
        evidenceIds: [listingEvidenceId],
        offer: {
          freeSubtype: 'always-free',
          terms: 'Free to download and self-host; hardware costs apply.',
          verifiedAt: asOf,
          reviewBy: addDays(asOf, 90),
          sourceId: HUGGING_FACE_SOURCE,
        },
      });
      evidence.push(
        {
          id: modelEvidenceId,
          sourceId: HUGGING_FACE_SOURCE,
          url: modelUrl,
          fields: ['name', 'release', 'weights', 'license', 'selfHostDifficulty'],
          observedAt: asOf,
        },
        {
          id: listingEvidenceId,
          sourceId: HUGGING_FACE_SOURCE,
          url: modelUrl,
          fields: ['freeSubtype', 'limits'],
          observedAt: asOf,
        },
      );
    }
    return { models, listings, evidence };
  };
}

/** Build a validated catalog from keyless public OpenRouter and Hugging Face metadata. */
export function buildRefreshedCatalog(options: RefreshCatalogOptions): Catalog {
  const asOf = new Date(options.nowMs).toISOString();
  const openRouter = buildOpenRouterRecords(options.nowMs)(options.openRouterPayload);
  const huggingFace = buildHuggingFaceRecords(options.nowMs)(options.huggingFacePayload);
  const hasOpenRouter = openRouter.models.length > 0;
  const hasHuggingFace = huggingFace.models.length > 0;

  const sources: Catalog['sources'] = [];
  if (hasOpenRouter) {
    sources.push({
      id: OPENROUTER_SOURCE,
      publisher: 'OpenRouter',
      url: 'https://openrouter.ai',
      termsUrl: 'https://openrouter.ai/terms',
      attribution: 'OpenRouter model metadata',
      reviewedAt: asOf,
      permissions: { publicStorage: true, display: true, ranking: true, history: true, export: true },
    });
  }
  if (hasHuggingFace) {
    sources.push({
      id: HUGGING_FACE_SOURCE,
      publisher: 'Hugging Face',
      url: 'https://huggingface.co',
      termsUrl: 'https://huggingface.co/terms-of-service',
      attribution: 'Hugging Face model metadata',
      reviewedAt: asOf,
      permissions: { publicStorage: true, display: true, ranking: true, history: true, export: true },
    });
  }

  const providers: Catalog['providers'] = [];
  if (hasOpenRouter) {
    providers.push({ id: OPENROUTER_PROVIDER, name: 'OpenRouter', url: 'https://openrouter.ai', freeProvider: true });
  }
  if (hasHuggingFace) {
    providers.push({ id: HUGGING_FACE_PROVIDER, name: 'Hugging Face', url: 'https://huggingface.co', freeProvider: true });
  }

  const releaseId = options.releaseId ?? `auto-${asOf.replace(/[:.]/g, '-')}`;
  const catalog: Catalog = {
    release: {
      schemaVersion: '1.2.0',
      releaseId,
      asOf,
      methodologyVersion: '1.0.0',
      recipeVersions: {},
    },
    models: [...openRouter.models, ...huggingFace.models].sort((left, right) => left.id.localeCompare(right.id)),
    providers,
    listings: [...openRouter.listings, ...huggingFace.listings].sort((left, right) => left.id.localeCompare(right.id)),
    benchmarks: [],
    scores: [],
    sources: sources.sort((left, right) => left.id.localeCompare(right.id)),
    evidence: [...openRouter.evidence, ...huggingFace.evidence].sort((left, right) => left.id.localeCompare(right.id)),
    recipes: [],
  };
  const checked = validateCatalog(catalog, { filterPublicationRights: true });
  if (!checked.ok) {
    throw new Error(checked.issues.map((issue) => `[${issue.recordId}] ${issue.path}: ${issue.message}`).join('\n'));
  }
  return checked.data;
}

function writeAtomically(path: string, value: unknown): void {
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  renameSync(temporary, path);
}

async function main(): Promise<number> {
  const nowMs = Date.now();
  const openRouter = await fetchJsonWithRetry(OPENROUTER_MODELS_URL, {
    timeoutMs: 20_000,
    maxAttempts: 3,
  });
  if (!openRouter.ok) {
    console.error(`OpenRouter Models: ${openRouter.reason}`);
    return 1;
  }

  const huggingFace = await fetchJsonWithRetry(HUGGING_FACE_MODELS_URL, {
    timeoutMs: 20_000,
    maxAttempts: 3,
  });
  if (!huggingFace.ok) {
    console.error(`Hugging Face metadata skipped: ${huggingFace.reason}`);
  }

  let catalog: Catalog;
  try {
    catalog = buildRefreshedCatalog({
      nowMs,
      openRouterPayload: openRouter.value,
      ...(huggingFace.ok ? { huggingFacePayload: huggingFace.value } : {}),
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  }
  if (catalog.models.length === 0) {
    console.error('No usable models were returned by the public sources');
    return 1;
  }

  writeAtomically('data/catalog.json', catalog);
  writeAtomically('data/release.json', catalog.release);
  const free = catalog.listings.filter((listing) => listing.billingType === 'free').length;
  console.log(`Refreshed ${catalog.models.length} models and ${catalog.listings.length} listings (${free} free) for ${catalog.release.releaseId}`);
  return 0;
}

if (process.argv[1] && process.argv[1].endsWith('refresh-catalog.ts')) {
  main().then((code) => {
    process.exitCode = code;
  });
}
