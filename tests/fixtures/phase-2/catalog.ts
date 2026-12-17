// Synthetic Phase 2 fixtures only. No real provider data and no secrets.
// T0 is fixed so validation and expiry checks are repeatable.

export const T0 = '2026-01-05T12:00:00.000Z';
export const T0_REVIEW_BY = '2026-01-19T12:00:00.000Z';

export type PermissionUse = 'publicStorage' | 'display' | 'ranking' | 'history' | 'export';

export interface FixtureOffer {
  freeSubtype?: string;
  terms?: string;
  verifiedAt: string;
  reviewBy: string;
  expiresAt?: string;
  currency?: string;
  inputPerMillion?: string | null;
  outputPerMillion?: string | null;
  priceCheckedAt?: string;
  sourceId: string;
}

export interface FixtureListing {
  id: string;
  modelId: string;
  providerId: string;
  externalProductId: string;
  plan: string;
  accessMethod: string;
  hosting: string;
  billingType: string;
  status: string;
  supportedVariants: string[];
  capabilities: string[];
  contextTokens: number;
  mainLimit: string;
  signupRequired: boolean;
  trainingPolicy: string;
  useUrl?: string;
  setupSteps?: string[];
  evidenceIds: string[];
  offer: FixtureOffer;
}

export interface FixtureSource {
  id: string;
  publisher: string;
  url: string;
  termsUrl: string;
  attribution: string;
  reviewedAt: string;
  intermediaryOf?: string;
  permissions: Record<PermissionUse, boolean>;
}

export interface FixtureCatalog {
  release: {
    schemaVersion: string;
    releaseId: string;
    asOf: string;
    methodologyVersion: string;
    recipeVersions: Record<string, number>;
    fixture?: boolean;
  };
  models: Array<{
    id: string;
    slug: string;
    name: string;
    developer: string;
    release: string;
    identityStatus: string;
    taskTags: string[];
    lifecycle: string;
    capabilities: string[];
    supportedVariants: string[];
    evidenceIds: string[];
  }>;
  providers: Array<{ id: string; name: string; url: string; freeProvider: boolean }>;
  listings: FixtureListing[];
  benchmarks: Array<{
    id: string;
    name: string;
    version: string;
    protocol: string;
    metric: string;
    unit: string;
    direction: string;
    allowedRange: [number, number];
    evaluationIds: string[];
    variants: string[];
  }>;
  scores: Array<{
    id: string;
    modelId: string;
    benchmarkId: string;
    value: number;
    variant: string;
    evaluatedAt: string;
    sourceType: string;
    evidenceIds: string[];
  }>;
  sources: FixtureSource[];
  evidence: Array<{
    id: string;
    sourceId: string;
    url: string;
    fields: string[];
    observedAt: string;
  }>;
  recipes: Array<{
    id: string;
    version: number;
    taskId: string;
    requiredCapabilities: string[];
    evaluationIds: string[];
    protocols: string[];
    variants: string[];
    weights: Record<string, number>;
    explanation: string;
  }>;
}

const baseCatalog: FixtureCatalog = {
  release: {
    schemaVersion: '1.0.0',
    releaseId: 'release-2026-01-05',
    asOf: T0,
    methodologyVersion: '1.0.0',
    recipeVersions: { 'recipe-coding': 1 },
  },
  models: [
    {
      id: 'model-a',
      slug: 'model-a',
      name: 'Model A',
      developer: 'Example Developer',
      release: '2025-12-01',
      identityStatus: 'verified',
      taskTags: ['coding'],
      lifecycle: 'active',
      capabilities: ['reasoning', 'tool-calling', 'structured-output'],
      supportedVariants: ['standard'],
      evidenceIds: ['evidence-model-a'],
    },
  ],
  providers: [
    {
      id: 'provider-alpha',
      name: 'Alpha',
      url: 'https://alpha.example',
      freeProvider: false,
    },
    {
      id: 'provider-beta',
      name: 'Beta',
      url: 'https://beta.example',
      freeProvider: true,
    },
  ],
  listings: [
    {
      id: 'listing-a1',
      modelId: 'model-a',
      providerId: 'provider-alpha',
      externalProductId: 'alpha-model-a',
      plan: 'standard',
      accessMethod: 'api',
      hosting: 'cloud',
      billingType: 'paid',
      status: 'active',
      supportedVariants: ['standard'],
      capabilities: ['tool-calling'],
      contextTokens: 200000,
      mainLimit: 'Rate limited by plan',
      signupRequired: true,
      trainingPolicy: 'no',
      useUrl: 'https://alpha.example/model-a',
      evidenceIds: ['evidence-listing-a1'],
      offer: {
        currency: 'USD',
        inputPerMillion: '0.25',
        outputPerMillion: '0.75',
        priceCheckedAt: T0,
        verifiedAt: T0,
        reviewBy: T0_REVIEW_BY,
        sourceId: 'source-aggregator',
      },
    },
    {
      id: 'listing-a2',
      modelId: 'model-a',
      providerId: 'provider-beta',
      externalProductId: 'beta-model-a',
      plan: 'pro',
      accessMethod: 'web-chat',
      hosting: 'cloud',
      billingType: 'subscription',
      status: 'active',
      supportedVariants: ['standard'],
      capabilities: ['tool-calling'],
      contextTokens: 128000,
      mainLimit: 'Subscription quota',
      signupRequired: true,
      trainingPolicy: 'unknown',
      useUrl: 'https://beta.example/model-a',
      evidenceIds: ['evidence-listing-a2'],
      offer: {
        terms: 'USD 20 per month',
        verifiedAt: T0,
        reviewBy: T0_REVIEW_BY,
        sourceId: 'source-aggregator',
      },
    },
  ],
  benchmarks: [
    {
      id: 'benchmark-coding',
      name: 'Synthetic Coding',
      version: '2026.1',
      protocol: 'single-turn',
      metric: 'pass-rate',
      unit: 'percent',
      direction: 'higher',
      allowedRange: [0, 100],
      evaluationIds: ['eval-coding-1'],
      variants: ['standard'],
    },
  ],
  scores: [
    {
      id: 'score-a-coding',
      modelId: 'model-a',
      benchmarkId: 'benchmark-coding',
      value: 50,
      variant: 'standard',
      evaluatedAt: '2026-01-02T00:00:00.000Z',
      sourceType: 'independent',
      evidenceIds: ['evidence-score-a'],
    },
  ],
  sources: [
    {
      id: 'source-owner',
      publisher: 'Example Publisher',
      url: 'https://publisher.example',
      termsUrl: 'https://publisher.example/terms',
      attribution: 'Example Publisher',
      reviewedAt: T0,
      permissions: {
        publicStorage: true,
        display: true,
        ranking: true,
        history: true,
        export: true,
      },
    },
    {
      id: 'source-aggregator',
      publisher: 'Example Aggregator',
      url: 'https://aggregator.example',
      termsUrl: 'https://aggregator.example/terms',
      attribution: 'Example Publisher via Example Aggregator',
      reviewedAt: T0,
      intermediaryOf: 'source-owner',
      permissions: {
        publicStorage: true,
        display: true,
        ranking: true,
        history: true,
        export: true,
      },
    },
  ],
  evidence: [
    {
      id: 'evidence-model-a',
      sourceId: 'source-aggregator',
      url: 'https://publisher.example/model-a',
      fields: ['name', 'release'],
      observedAt: T0,
    },
    {
      id: 'evidence-listing-a1',
      sourceId: 'source-aggregator',
      url: 'https://alpha.example/model-a',
      fields: ['price', 'limits', 'trainingPolicy'],
      observedAt: T0,
    },
    {
      id: 'evidence-listing-a2',
      sourceId: 'source-aggregator',
      url: 'https://beta.example/model-a',
      fields: ['price', 'limits'],
      observedAt: T0,
    },
    {
      id: 'evidence-score-a',
      sourceId: 'source-aggregator',
      url: 'https://publisher.example/scores',
      fields: ['value'],
      observedAt: '2026-01-02T00:00:00.000Z',
    },
  ],
  recipes: [
    {
      id: 'recipe-coding',
      version: 1,
      taskId: 'coding',
      requiredCapabilities: ['tool-calling'],
      evaluationIds: ['eval-coding-1'],
      protocols: ['single-turn'],
      variants: ['standard'],
      weights: { 'eval-coding-1': 100 },
      explanation: 'Synthetic coding proxy.',
    },
  ],
};

export function makeCatalog(): FixtureCatalog {
  return structuredClone(baseCatalog);
}
