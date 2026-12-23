import { isDeepStrictEqual } from 'node:util';

import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import { fetchJsonWithRetry, type RetryOptions } from './http.ts';
import type { IdentityMapping } from './identity.ts';
import { isRecord, normalizeObservationTimestamp } from './normalize.ts';
import type {
  ImportExclusion,
  ImportFlag,
  ImportProposal,
  ImportRequestLog,
} from './proposal.ts';
import { stageProposal } from './review.ts';

const HUGGING_FACE_API = 'https://huggingface.co/api/models';

export interface HuggingFaceOptions extends RetryOptions {
  repoId?: string;
  repo?: string;
  repository?: string;
  externalId?: string;
  modelId?: string;
  expectedLicense?: string;
  identities?: readonly IdentityMapping[];
  mappings?: readonly IdentityMapping[];
  now?: string;
  sourceId?: string;
}

export interface HuggingFaceAssessment {
  repoId: string;
  license: string | null;
  expectedLicense: string | null;
  licenseVerified: boolean;
  licenseConflict: boolean;
  weightsAccessible: boolean;
  weightsStatus: 'usable' | 'inaccessible' | 'unknown';
  commercialRightsInferred: false;
  issues: string[];
}

function failed(
  reason: string,
  requests?: ImportRequestLog[],
  checks?: Record<string, unknown>,
): ImportProposal {
  return {
    status: 'failed',
    changes: [],
    reason,
    ...(requests ? { requests } : {}),
    ...(checks ? { checks } : {}),
  };
}

function normalizeLicense(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, '-');
}

function declaredLicenses(metadata: Record<string, unknown>): string[] {
  const card = isRecord(metadata.cardData) ? metadata.cardData : undefined;
  const unique = new Map<string, string>();
  const add = (candidate: unknown): void => {
    if (typeof candidate !== 'string') return;
    const trimmed = candidate.trim();
    if (trimmed.length === 0) return;
    const key = normalizeLicense(trimmed);
    if (key.length > 0 && !unique.has(key)) unique.set(key, trimmed);
  };
  add(card?.license);
  add(card?.license_name);
  add(metadata.license);
  add(metadata.license_name);
  if (Array.isArray(metadata.tags)) {
    for (const tag of metadata.tags) {
      if (typeof tag === 'string' && tag.toLowerCase().startsWith('license:')) {
        add(tag.slice('license:'.length));
      }
    }
  }
  return [...unique.values()];
}

function isGated(metadata: Record<string, unknown>): boolean {
  const gated = metadata.gated;
  if (typeof gated === 'boolean') return gated;
  if (typeof gated === 'string') return gated.trim().length > 0 && gated !== 'false';
  return false;
}

function weightsAccessible(metadata: Record<string, unknown>): HuggingFaceAssessment['weightsStatus'] {
  if (metadata.private === true || isGated(metadata)) return 'inaccessible';

  if (Array.isArray(metadata.siblings)) {
    const hasWeights = metadata.siblings.some((sibling) => {
      const filename =
        typeof sibling === 'string'
          ? sibling
          : isRecord(sibling) && typeof sibling.rfilename === 'string'
            ? sibling.rfilename
            : '';
      return /\.(?:safetensors|bin|pt|pth|gguf|onnx|h5|msgpack)$/i.test(filename);
    });
    if (hasWeights) return 'usable';
    if (metadata.safetensors === undefined || metadata.safetensors === null) {
      return 'inaccessible';
    }
  }

  if (metadata.safetensors !== undefined && metadata.safetensors !== null) return 'usable';
  if (metadata.weightsAvailable === true || metadata.hasWeights === true) return 'usable';
  return 'unknown';
}

export function assessHuggingFaceCard(
  metadata: Record<string, unknown>,
  expectedLicense?: string | null,
): HuggingFaceAssessment {
  const repoId = typeof metadata.id === 'string' ? metadata.id : '';
  const licenses = declaredLicenses(metadata);
  const license = licenses[0] ?? null;
  const declarationConflict = licenses.length > 1;
  const expected = expectedLicense?.trim() || null;
  const licenseConflict =
    declarationConflict ||
    (license !== null &&
      expected !== null &&
      normalizeLicense(license) !== normalizeLicense(expected));
  const licenseVerified =
    !declarationConflict &&
    license !== null &&
    expected !== null &&
    normalizeLicense(license) === normalizeLicense(expected);
  const weightsStatus = weightsAccessible(metadata);
  const issues: string[] = [];
  if (licenseConflict) issues.push('license_conflict');
  if (license === null) issues.push('license_missing');
  if (expected === null) issues.push('expected_license_missing');
  if (weightsStatus === 'inaccessible') issues.push('weights_inaccessible');
  if (weightsStatus === 'unknown') issues.push('weights_accessibility_unknown');

  return {
    repoId,
    license,
    expectedLicense: expected,
    licenseVerified,
    licenseConflict,
    weightsAccessible: weightsStatus === 'usable',
    weightsStatus,
    commercialRightsInferred: false,
    issues,
  };
}

function repositoryUrl(repoId: string): string {
  return `https://huggingface.co/${repoId.split('/').map(encodeURIComponent).join('/')}`;
}

function apiUrl(repoId: string): string {
  return `${HUGGING_FACE_API}/${repoId.split('/').map(encodeURIComponent).join('/')}`;
}

function normalizeRepoId(value: string): string {
  return value
    .trim()
    .replace(/^https:\/\/huggingface\.co\//i, '')
    .replace(/^models\//i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '');
}

function selectedRepoId(
  approved: Catalog,
  options: HuggingFaceOptions,
): string | undefined {
  if (options.repoId?.trim()) return normalizeRepoId(options.repoId);
  if (options.repository?.trim()) return normalizeRepoId(options.repository);
  if (options.repo?.trim()) return normalizeRepoId(options.repo);
  if (options.externalId?.trim()) return normalizeRepoId(options.externalId);
  if (options.modelId) {
    const model = approved.models.find((candidate) => candidate.id === options.modelId);
    if (model?.weightsUrl) {
      const match = /^https:\/\/huggingface\.co\/([^/]+(?:\/[^/]+)?)/i.exec(model.weightsUrl);
      if (match?.[1]) return normalizeRepoId(decodeURIComponent(match[1]));
    }
  }
  return undefined;
}

type ModelResolution =
  | { model: Catalog['models'][number] }
  | { code: 'identity_conflict' | 'unmapped_identity'; reason: string };

function resolveModel(
  approved: Catalog,
  repoId: string,
  options: HuggingFaceOptions,
): ModelResolution {
  if (options.modelId) {
    const direct = approved.models.find((model) => model.id === options.modelId);
    if (direct) return { model: direct };
  }
  const mappings = [...(options.identities ?? []), ...(options.mappings ?? [])];
  const mappingMatches = mappings.filter(
    (mapping) => mapping.externalId === repoId || mapping.externalId === repositoryUrl(repoId),
  );
  if (mappingMatches.length > 0) {
    const targets = new Set(mappingMatches.map((mapping) => mapping.modelId));
    if (targets.size > 1) {
      return {
        code: 'identity_conflict',
        reason: 'repository identity maps to more than one reviewed release',
      };
    }
    const confirmed = mappingMatches.find(
      (mapping) =>
        mapping.confirmed === true ||
        (mapping.verifiedAt !== undefined &&
          normalizeObservationTimestamp(mapping.verifiedAt) !== undefined),
    );
    if (confirmed) {
      const mapped = approved.models.find((model) => model.id === confirmed.modelId);
      if (mapped) return { model: mapped };
      return { code: 'unmapped_identity', reason: 'repository has no reviewed release mapping' };
    }
  }
  const fallback = approved.models.filter(
    (model) =>
      model.id === repoId ||
      model.slug === repoId ||
      (model.weightsUrl !== undefined &&
        model.weightsUrl.toLowerCase().includes(repoId.toLowerCase())),
  );
  if (fallback.length > 1) {
    return {
      code: 'identity_conflict',
      reason: 'repository identity matches more than one reviewed release',
    };
  }
  if (fallback.length === 1) return { model: fallback[0]! };
  return { code: 'unmapped_identity', reason: 'repository has no reviewed release mapping' };
}

/**
 * Fetch a public Hugging Face model card and assess license and weight access.
 * Public visibility alone never clears self-host checks or implies commercial rights.
 */
export async function proposeHuggingFace(
  approved: Catalog,
  repoOrOptions: string | HuggingFaceOptions = {},
  extraOptions: HuggingFaceOptions = {},
): Promise<ImportProposal> {
  const options: HuggingFaceOptions =
    typeof repoOrOptions === 'string'
      ? { ...extraOptions, repoId: repoOrOptions }
      : { ...repoOrOptions, ...extraOptions };
  const repoId = selectedRepoId(approved, options);
  if (!repoId) return failed('Hugging Face: repository identifier is required');

  const result = await fetchJsonWithRetry(apiUrl(repoId), options);
  if (!result.ok) {
    return failed(`Hugging Face: ${result.reason}`, result.requests);
  }
  if (!isRecord(result.value) || typeof result.value.id !== 'string') {
    return failed(
      'Hugging Face: provider returned incomplete repository metadata',
      result.requests,
    );
  }
  const responseRepoId = normalizeRepoId(result.value.id);
  if (responseRepoId !== repoId) {
    const reason = 'repository identity does not match the requested repository';
    return {
      status: 'skipped',
      changes: [],
      reason: `Hugging Face: ${reason}`,
      requests: result.requests,
      exclusions: [
        {
          section: 'models',
          id: options.modelId ?? repoId,
          code: 'repository_mismatch',
          reason,
          field: 'repoId',
        },
      ],
    };
  }

  const resolution = resolveModel(approved, repoId, options);
  if (!('model' in resolution)) {
    return {
      status: 'skipped',
      changes: [],
      reason: `Hugging Face: ${resolution.reason}`,
      requests: result.requests,
      exclusions: [
        {
          section: 'models',
          id: options.modelId ?? repoId,
          code: resolution.code,
          reason: resolution.reason,
        },
      ],
    };
  }
  const model = resolution.model;

  const expectedLicense = options.expectedLicense ?? model.licenseName ?? null;
  const assessment = assessHuggingFaceCard(result.value, expectedLicense);
  const checks: Record<string, unknown> = { ...assessment };
  const exclusions: ImportExclusion[] = [];
  const flags: ImportFlag[] = [];

  if (assessment.licenseConflict) {
    exclusions.push({
      section: 'models',
      id: model.id,
      code: 'license_conflict',
      reason: 'model card license conflicts with the reviewed release license',
      field: 'licenseName',
    });
    flags.push({
      code: 'license_conflict',
      section: 'models',
      id: model.id,
      fields: ['licenseName'],
      message: 'Hugging Face model card license conflicts with reviewed release license',
      dates: [new Date((options.nowMs ?? Date.now)()).toISOString()],
      details: {
        cardLicense: assessment.license,
        expectedLicense: assessment.expectedLicense,
      },
    });
  }
  if (assessment.weightsStatus !== 'usable') {
    const code = assessment.weightsStatus === 'inaccessible'
      ? 'weights_inaccessible'
      : 'weights_accessibility_unknown';
    exclusions.push({
      section: 'models',
      id: model.id,
      code,
      reason:
        assessment.weightsStatus === 'inaccessible'
          ? 'repository weights are inaccessible or missing'
          : 'repository weight access could not be verified',
      field: 'weightsUrl',
    });
    flags.push({
      code,
      section: 'models',
      id: model.id,
      fields: ['weightsUrl'],
      message: 'weights access is not verified for self-host eligibility',
    });
  }
  if (assessment.license === null) {
    exclusions.push({
      section: 'models',
      id: model.id,
      code: 'license_missing',
      reason: 'model card does not identify a verifiable license',
      field: 'licenseName',
    });
  }

  const canPropose = assessment.licenseVerified && assessment.weightsAccessible;
  const proposed = structuredClone(model) as unknown as Record<string, unknown>;
  if (canPropose) {
    if (!proposed.weightsUrl) proposed.weightsUrl = repositoryUrl(repoId);
    if (!proposed.licenseName && assessment.license) proposed.licenseName = assessment.license;
    if (!proposed.licenseUrl) proposed.licenseUrl = repositoryUrl(repoId);
  }

  const changes: ImportProposal['changes'] = [];
  if (canPropose && !isDeepStrictEqual(proposed, model)) {
    changes.push({
      action: 'update',
      section: 'models',
      id: model.id,
      fields: Object.keys(proposed)
        .filter((key) => !isDeepStrictEqual(proposed[key], (model as unknown as Record<string, unknown>)[key]))
        .sort()
        .map((key) => ({
          field: key,
          before: (model as unknown as Record<string, unknown>)[key],
          after: proposed[key],
        })),
      ...(options.sourceId ? { sourceIds: [options.sourceId] } : {}),
    });
  }

  if (changes.length > 0) {
    const candidate = {
      ...approved,
      models: approved.models.map((entry) =>
        entry.id === model.id
          ? (proposed as unknown as Catalog['models'][number])
          : entry,
      ),
    };
    const validation = validateCatalog(candidate, { filterPublicationRights: true });
    if (!validation.ok) {
      return failed(
        `Hugging Face: validation failed: ${validation.issues
          .map((issue) => `[${issue.recordId}] ${issue.path}: ${issue.message}`)
          .join('; ')}`,
        result.requests,
        checks,
      );
    }
    const proposal: ImportProposal = {
      status: 'pending_review',
      changes,
      requests: result.requests,
      checks,
      ...(exclusions.length ? { exclusions } : {}),
      ...(flags.length ? { flags } : {}),
    };
    stageProposal(proposal, approved, validation.data);
    return proposal;
  }

  return {
    status: 'unchanged',
    changes: [],
    requests: result.requests,
    checks,
    ...(exclusions.length ? { exclusions } : {}),
    ...(flags.length ? { flags } : {}),
  };
}

export const proposeMetadata = proposeHuggingFace;
export const proposeModelMetadata = proposeHuggingFace;
export const proposeHuggingFaceMetadata = proposeHuggingFace;
export const assessHuggingFace = assessHuggingFaceCard;
export const proposeHuggingFaceCard = proposeHuggingFace;
