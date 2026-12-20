// Synthetic Phase 6 catalog only. No production provider facts.
// Builds on the fixed P4_T0 clock so filters and price sorts are repeatable.

import {
  isoDaysFromT0,
  makeP4Catalog,
  type P4ListingSpec,
  type P4ModelSpec,
  type P4OfferSpec,
} from '../phase-4/catalog.ts';

const PROVIDERS = {
  free: { name: 'Nebula Cloud', freeProvider: true },
  zenith: { name: 'Zenith Labs', freeProvider: true },
  paid: { name: 'Orbit API', freeProvider: false },
  local: { name: 'LocalStack', freeProvider: false },
} as const;

function freeRoute(
  id: string,
  options: Partial<P4ListingSpec> = {},
): P4ListingSpec {
  return {
    id,
    providerId: 'provider-free',
    billingType: 'free',
    accessMethod: 'web-chat',
    hosting: 'cloud',
    capabilities: ['vision'],
    contextTokens: 200_000,
    trainingPolicy: 'no',
    offer: {
      freeSubtype: 'always-free',
      verifiedAt: isoDaysFromT0(-1),
    },
    ...options,
  };
}

function paidRoute(
  id: string,
  offer: Partial<P4OfferSpec> = {},
  options: Partial<P4ListingSpec> = {},
): P4ListingSpec {
  return {
    id,
    providerId: 'provider-paid',
    billingType: 'paid',
    accessMethod: 'api',
    hosting: 'cloud',
    capabilities: ['reasoning'],
    contextTokens: 128_000,
    trainingPolicy: 'no',
    offer: {
      verifiedAt: isoDaysFromT0(-1),
      priceCheckedAt: isoDaysFromT0(-1),
      currency: 'USD',
      inputPerMillion: '11',
      outputPerMillion: '21',
      ...offer,
    },
    ...options,
  };
}

function ratedModel(id: string, name: string, developer: string, value: number): P4ModelSpec {
  return {
    id,
    name,
    developer,
    taskTags: ['coding', 'vision'],
    scores: [{ evaluationId: 'eval-coding', value }],
  };
}

/** Expected default catalog order (alphabetical names, including Unrated entries). */
export const PHASE6_ALL_MODEL_NAMES = [
  'Aardvark Local',
  'Alpha Tie',
  'Boundary Exact',
  'Boundary Under',
  'Control Vision',
  'Euro Offer',
  'Image Generator',
  'Inquiry Only',
  'Open Forge',
  'Price A',
  'Price B',
  'Price C',
  'Split Route',
  'Train Unknown',
  'Train Yes',
  'Zeta Tie',
] as const;

export function phase6Catalog() {
  return makeP4Catalog({
    releaseId: 'fixture-phase-6-critical',
    recipes: [{ taskId: 'coding', variants: ['standard'] }],
    providers: {
      'provider-free': PROVIDERS.free,
      'provider-zenith': PROVIDERS.zenith,
      'provider-paid': PROVIDERS.paid,
      'provider-local': PROVIDERS.local,
    },
    models: [
      {
        ...ratedModel('vision-control', 'Control Vision', 'Alpha Labs', 90),
        listings: [freeRoute('control-free')],
      },
      {
        ...ratedModel('split-route', 'Split Route', 'Beta Works', 80),
        listings: [
          freeRoute('split-free-text', {
            capabilities: ['reasoning'],
            contextTokens: 128_000,
            trainingPolicy: 'yes',
          }),
          paidRoute('split-paid-vision', {}, {
            capabilities: ['vision', 'reasoning'],
            contextTokens: 200_000,
          }),
        ],
      },
      {
        ...ratedModel('image-gen', 'Image Generator', 'Gamma Studio', 70),
        listings: [freeRoute('image-gen-free', { capabilities: ['image-generation'] })],
      },
      {
        ...ratedModel('boundary-under', 'Boundary Under', 'Delta Co', 60),
        listings: [freeRoute('boundary-under-free', { contextTokens: 199_999 })],
      },
      {
        ...ratedModel('boundary-exact', 'Boundary Exact', 'Epsilon Works', 50),
        listings: [freeRoute('boundary-exact-free', { providerId: 'provider-zenith' })],
      },
      {
        ...ratedModel('train-yes', 'Train Yes', 'Zeta Studio', 40),
        listings: [freeRoute('train-yes-free', { trainingPolicy: 'yes' })],
      },
      {
        ...ratedModel('train-unknown', 'Train Unknown', 'Eta Studio', 30),
        listings: [freeRoute('train-unknown-free', { trainingPolicy: 'unknown' })],
      },
      {
        // Unrated because it has no approved score; it must still remain browsable.
        id: 'unrated-local',
        name: 'Aardvark Local',
        developer: 'Theta Works',
        taskTags: ['coding', 'vision'],
        listings: [freeRoute('unrated-local-route', {
          providerId: 'provider-local',
          accessMethod: 'local',
          hosting: 'self-host',
          capabilities: [],
          contextTokens: 32_000,
          trainingPolicy: 'unknown',
        })],
      },
      {
        ...ratedModel('price-a', 'Price A', 'Pricing Lab', 20),
        listings: [paidRoute('price-a-paid', { inputPerMillion: '9', outputPerMillion: '20' })],
      },
      {
        ...ratedModel('price-b', 'Price B', 'Pricing Lab', 19),
        listings: [paidRoute('price-b-paid', { inputPerMillion: '10', outputPerMillion: '2' })],
      },
      {
        ...ratedModel('price-c', 'Price C', 'Pricing Lab', 18),
        listings: [paidRoute('price-c-paid', { inputPerMillion: '100', outputPerMillion: '1' })],
      },
      {
        // The model ID intentionally breaks ties before the alphabetical name.
        ...ratedModel('sort-tie-a', 'Zeta Tie', 'Pricing Lab', 17),
        listings: [paidRoute('sort-tie-a-paid', { inputPerMillion: '5', outputPerMillion: '30' })],
      },
      {
        ...ratedModel('sort-tie-b', 'Alpha Tie', 'Pricing Lab', 16),
        listings: [paidRoute('sort-tie-b-paid', { inputPerMillion: '5', outputPerMillion: '30' })],
      },
      {
        ...ratedModel('price-eur', 'Euro Offer', 'Pricing Lab', 15),
        listings: [paidRoute('price-eur-paid', { currency: 'EUR', inputPerMillion: '1', outputPerMillion: '1' })],
      },
      {
        ...ratedModel('price-unknown', 'Inquiry Only', 'Pricing Lab', 14),
        listings: [paidRoute('price-unknown-paid', {
          inputPerMillion: null,
          outputPerMillion: null,
          terms: 'Billed by provider',
        })],
      },
      {
        ...ratedModel('open-forge', 'Open Forge', 'Local Guild', 13),
        weightsUrl: 'https://weights.example/open-forge',
        licenseName: 'Open Forge License',
        licenseUrl: 'https://license.example/open-forge',
        licenseCategory: 'permissive',
        selfHostDifficulty: 'easy',
        listings: [freeRoute('open-forge-local', {
          providerId: 'provider-local',
          accessMethod: 'local',
          hosting: 'self-host',
          capabilities: ['reasoning'],
          contextTokens: 160_000,
          setupSteps: ['Download the weights', 'Run the local server'],
        })],
      },
    ],
  });
}
