import { describe, expect, it } from 'vitest';

import {
  makeCatalog,
  T0,
  T0_REVIEW_BY,
  type FixtureCatalog,
} from '../fixtures/phase-2/catalog';

import { validateCatalog, type CatalogValidation } from '../../src/domain/catalog';
import { perTokenToPerMillion } from '../../src/domain/price';
import { formatTrainingPolicy, formatUnknownNumber } from '../../src/i18n/format';

const PERMISSION_USES = ['publicStorage', 'display', 'ranking', 'history', 'export'] as const;

function validate(catalog: FixtureCatalog, production = false) {
  return validateCatalog(catalog, { production });
}

function expectValid(result: CatalogValidation) {
  if (!result.ok) throw new Error(`Unexpected issues: ${JSON.stringify(result.issues)}`);
  return result.data;
}

function expectIssue(
  result: CatalogValidation,
  expected: { recordId: string | string[]; path: string | RegExp },
) {
  if (result.ok) throw new Error(`Expected rejection at ${expected.path}`);
  const recordIds = Array.isArray(expected.recordId) ? expected.recordId : [expected.recordId];
  const issue = result.issues.find((candidate) => {
    if (!recordIds.includes(candidate.recordId)) return false;
    return typeof expected.path === 'string'
      ? candidate.path === expected.path
      : expected.path.test(candidate.path);
  });

  if (!issue) throw new Error(`Expected ${expected.path}, got ${JSON.stringify(result.issues)}`);
  expect(issue.message).toMatch(/\S/);
  return issue;
}

function setRaw(target: object, key: string, value: unknown): void {
  (target as Record<string, unknown>)[key] = value;
}

describe('EV2-01 — one canonical model, two provider plans', () => {
  it('loads a multi-provider catalog without duplicating the model or score', () => {
    const data = expectValid(validate(makeCatalog()));

    expect(data.models).toHaveLength(1);
    expect(data.models[0].id).toBe('model-a');
    expect(data.listings).toHaveLength(2);
    expect(new Set(data.listings.map((listing) => listing.providerId))).toEqual(
      new Set(['provider-alpha', 'provider-beta']),
    );
    expect(data.scores).toHaveLength(1);
    expect(data.scores[0].modelId).toBe('model-a');
    expect(data.listings[0].offer).not.toEqual(data.listings[1].offer);
    expect(data.listings[0].evidenceIds).not.toEqual(data.listings[1].evidenceIds);
  });
});

describe('EV2-02 — zero, null, and explicit unknowns', () => {
  it('preserves zero, null, Unknown training policy, and exact decimal strings', () => {
    const catalog = makeCatalog();
    catalog.listings[0].offer.inputPerMillion = '0';
    catalog.listings[0].offer.outputPerMillion = null;
    catalog.listings[0].trainingPolicy = 'unknown';

    const data = expectValid(validate(catalog));
    const paid = data.listings.find((listing) => listing.id === 'listing-a1');
    const subscription = data.listings.find((listing) => listing.id === 'listing-a2');

    expect(paid?.offer.inputPerMillion).toBe('0');
    expect(paid?.offer.outputPerMillion).toBeNull();
    expect(paid?.trainingPolicy).toBe('unknown');
    expect(subscription?.offer.terms).toBe('USD 20 per month');
    expect(subscription?.offer.inputPerMillion ?? null).toBeNull();
  });

  it('converts a documented per-token rate and keeps the output price unknown', () => {
    const catalog = makeCatalog();
    catalog.listings[0].offer.inputPerMillion = perTokenToPerMillion('0.00000025');
    catalog.listings[0].offer.outputPerMillion = null;

    const data = expectValid(validate(catalog));
    const paid = data.listings.find((listing) => listing.id === 'listing-a1');

    expect(paid?.offer.inputPerMillion).toBe('0.25');
    expect(paid?.offer.outputPerMillion).toBeNull();
  });

  it('renders a missing value as an em dash and an explicit unknown policy as Unknown', () => {
    expect(formatUnknownNumber(null)).toBe('—');
    expect(formatUnknownNumber(0)).toBe('0');
    expect(formatTrainingPolicy('unknown')).toBe('Unknown');
  });
});

describe('EV2-05 — benchmark and recipe contracts', () => {
  it('loads valid definitions and rejects an unknown recipe evaluation', () => {
    const valid = expectValid(validate(makeCatalog()));
    expect(valid.benchmarks).toHaveLength(1);
    expect(valid.recipes).toHaveLength(1);
    expect(valid.recipes[0].evaluationIds).toEqual(['eval-coding-1']);

    const broken = makeCatalog();
    broken.recipes[0].evaluationIds = ['eval-missing'];
    expectIssue(validate(broken), {
      recordId: 'recipe-coding',
      path: 'recipes[recipe-coding].evaluationIds',
    });
  });
});

describe('EV2-15 — deterministic, in-memory validation', () => {
  it('returns the same result for two equal in-memory catalogs', () => {
    expect(validate(makeCatalog())).toEqual(validate(makeCatalog()));
  });
});

interface InvalidCase {
  ev: string;
  name: string;
  mutate: (catalog: FixtureCatalog) => void;
  recordId: string | string[];
  path: string | RegExp;
}

const invalidCases: InvalidCase[] = [
  {
    ev: 'EV2-03',
    name: 'a duplicate model ID',
    mutate: (catalog) => {
      catalog.models.push({ ...structuredClone(catalog.models[0]), slug: 'model-a-copy' });
    },
    recordId: ['model-a', 'model-a-copy'],
    path: /^models\[[^\]]+\]\.id$/,
  },
  {
    ev: 'EV2-03',
    name: 'a duplicate model slug',
    mutate: (catalog) => {
      catalog.models.push({ ...structuredClone(catalog.models[0]), id: 'model-a-copy' });
    },
    recordId: ['model-a', 'model-a-copy'],
    path: /^models\[[^\]]+\]\.slug$/,
  },
  {
    ev: 'EV2-03',
    name: 'a listing that names a missing model',
    mutate: (catalog) => {
      catalog.listings[0].modelId = 'model-missing';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].modelId',
  },
  {
    ev: 'EV2-03',
    name: 'a score that names a missing benchmark',
    mutate: (catalog) => {
      catalog.scores[0].benchmarkId = 'benchmark-missing';
    },
    recordId: 'score-a-coding',
    path: 'scores[score-a-coding].benchmarkId',
  },
  {
    ev: 'EV2-03',
    name: 'a review deadline before verification',
    mutate: (catalog) => {
      catalog.listings[0].offer.reviewBy = '2026-01-04T12:00:00.000Z';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.reviewBy',
  },
  {
    ev: 'EV2-03',
    name: 'a non-HTTPS use link',
    mutate: (catalog) => {
      catalog.listings[0].useUrl = 'javascript:alert(1)';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].useUrl',
  },
  {
    ev: 'EV2-03',
    name: 'an unsupported benchmark unit',
    mutate: (catalog) => {
      catalog.benchmarks[0].unit = 'furlongs';
    },
    recordId: 'benchmark-coding',
    path: 'benchmarks[benchmark-coding].unit',
  },
  {
    ev: 'EV2-05',
    name: 'a benchmark without a direction',
    mutate: (catalog) => {
      setRaw(catalog.benchmarks[0], 'direction', undefined);
    },
    recordId: 'benchmark-coding',
    path: 'benchmarks[benchmark-coding].direction',
  },
  {
    ev: 'EV2-05',
    name: 'a benchmark without a unit',
    mutate: (catalog) => {
      setRaw(catalog.benchmarks[0], 'unit', undefined);
    },
    recordId: 'benchmark-coding',
    path: 'benchmarks[benchmark-coding].unit',
  },
  {
    ev: 'EV2-05',
    name: 'a benchmark without an allowed range',
    mutate: (catalog) => {
      setRaw(catalog.benchmarks[0], 'allowedRange', undefined);
    },
    recordId: 'benchmark-coding',
    path: 'benchmarks[benchmark-coding].allowedRange',
  },
  {
    ev: 'EV2-09',
    name: 'a score with no evidence',
    mutate: (catalog) => {
      catalog.scores[0].evidenceIds = [];
    },
    recordId: 'score-a-coding',
    path: 'scores[score-a-coding].evidenceIds',
  },
  {
    ev: 'EV2-09',
    name: 'a score that points at missing evidence',
    mutate: (catalog) => {
      catalog.scores[0].evidenceIds = ['evidence-missing'];
    },
    recordId: 'score-a-coding',
    path: /^scores\[score-a-coding\]\.evidenceIds/,
  },
  {
    ev: 'EV2-09',
    name: 'a price claim with no listing evidence',
    mutate: (catalog) => {
      catalog.listings[0].evidenceIds = [];
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].evidenceIds',
  },
  {
    ev: 'EV2-09',
    name: 'a free condition with no listing evidence',
    mutate: (catalog) => {
      catalog.listings[0].billingType = 'free';
      catalog.listings[0].offer.freeSubtype = 'always-free';
      catalog.listings[0].evidenceIds = [];
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].evidenceIds',
  },
  {
    ev: 'EV2-09',
    name: 'a privacy claim with no listing evidence',
    mutate: (catalog) => {
      catalog.listings[0].trainingPolicy = 'no';
      catalog.listings[0].evidenceIds = [];
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].evidenceIds',
  },
  {
    ev: 'EV2-09',
    name: 'evidence without a direct URL',
    mutate: (catalog) => {
      catalog.evidence.find((record) => record.id === 'evidence-score-a')!.url = '';
    },
    recordId: 'evidence-score-a',
    path: 'evidence[evidence-score-a].url',
  },
  {
    ev: 'EV2-09',
    name: 'evidence without an observation date',
    mutate: (catalog) => {
      catalog.evidence.find((record) => record.id === 'evidence-score-a')!.observedAt = '';
    },
    recordId: 'evidence-score-a',
    path: 'evidence[evidence-score-a].observedAt',
  },
  {
    ev: 'EV2-08',
    name: 'a score variant the benchmark does not define',
    mutate: (catalog) => {
      catalog.scores[0].variant = 'ultra';
    },
    recordId: 'score-a-coding',
    path: 'scores[score-a-coding].variant',
  },
  {
    ev: 'EV2-07',
    name: 'an unsupported schema version',
    mutate: (catalog) => {
      catalog.release.schemaVersion = '99.0.0';
    },
    recordId: 'release-2026-01-05',
    path: 'release.schemaVersion',
  },
  {
    ev: 'EV2-07',
    name: 'an unknown lifecycle value',
    mutate: (catalog) => {
      catalog.models[0].lifecycle = 'archived';
    },
    recordId: 'model-a',
    path: 'models[model-a].lifecycle',
  },
  {
    ev: 'EV2-07',
    name: 'a missing schema version',
    mutate: (catalog) => {
      setRaw(catalog.release, 'schemaVersion', undefined);
    },
    recordId: 'release-2026-01-05',
    path: 'release.schemaVersion',
  },
  {
    ev: 'EV2-07',
    name: 'an unknown access method',
    mutate: (catalog) => {
      catalog.listings[0].accessMethod = 'browser';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].accessMethod',
  },
  {
    ev: 'EV2-07',
    name: 'an unknown billing type',
    mutate: (catalog) => {
      catalog.listings[0].billingType = 'credits';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].billingType',
  },
  {
    ev: 'EV2-07',
    name: 'an unknown training policy',
    mutate: (catalog) => {
      catalog.listings[0].trainingPolicy = 'sometimes';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].trainingPolicy',
  },
  {
    ev: 'EV2-07',
    name: 'a field from another schema version',
    mutate: (catalog) => {
      setRaw(catalog.models[0], 'legacyField', true);
    },
    recordId: 'model-a',
    path: 'models[model-a].legacyField',
  },
  {
    ev: 'EV2-08',
    name: 'a listing variant the model does not declare',
    mutate: (catalog) => {
      catalog.listings[0].supportedVariants = ['ultra'];
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].supportedVariants',
  },
  {
    ev: 'EV2-08',
    name: 'a recipe variant the benchmark does not declare',
    mutate: (catalog) => {
      catalog.recipes[0].variants = ['ultra'];
    },
    recordId: 'recipe-coding',
    path: 'recipes[recipe-coding].variants',
  },
  {
    ev: 'EV2-10',
    name: 'a price stored as a JSON number',
    mutate: (catalog) => {
      setRaw(catalog.listings[0].offer, 'inputPerMillion', 0.25);
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.inputPerMillion',
  },
  {
    ev: 'EV2-10',
    name: 'a locale-formatted price',
    mutate: (catalog) => {
      catalog.listings[0].offer.inputPerMillion = '0,25';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.inputPerMillion',
  },
  {
    ev: 'EV2-10',
    name: 'a negative price',
    mutate: (catalog) => {
      catalog.listings[0].offer.inputPerMillion = '-0.25';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.inputPerMillion',
  },
  {
    ev: 'EV2-10',
    name: 'a paid route without a currency',
    mutate: (catalog) => {
      delete catalog.listings[0].offer.currency;
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.currency',
  },
  {
    ev: 'EV2-10',
    name: 'a paid route without billing terms',
    mutate: (catalog) => {
      catalog.listings[1].billingType = 'paid';
      catalog.listings[1].offer = {
        verifiedAt: T0,
        reviewBy: T0_REVIEW_BY,
        sourceId: 'source-aggregator',
      };
    },
    recordId: 'listing-a2',
    path: /^listings\[listing-a2\]\.offer/,
  },
  {
    ev: 'EV2-11',
    name: 'a timestamp without a timezone',
    mutate: (catalog) => {
      catalog.listings[0].offer.verifiedAt = '2026-01-05T12:00:00';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.verifiedAt',
  },
  {
    ev: 'EV2-11',
    name: 'an impossible calendar date',
    mutate: (catalog) => {
      catalog.listings[0].offer.verifiedAt = '2026-02-30T12:00:00.000Z';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].offer.verifiedAt',
  },
  {
    ev: 'EV2-07',
    name: 'a schema 1.1.0 Beta listing status under schema 1.0.0',
    mutate: (catalog) => {
      catalog.listings[0].status = 'beta';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].status',
  },
  {
    ev: 'EV2-07',
    name: 'a schema 1.1.0 Deprecated listing status under schema 1.0.0',
    mutate: (catalog) => {
      catalog.listings[0].status = 'deprecated';
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].status',
  },
  {
    ev: 'EV2-07',
    name: 'a schema 1.1.0 listing retirement date under schema 1.0.0',
    mutate: (catalog) => {
      setRaw(catalog.listings[0], 'retiresAt', T0_REVIEW_BY);
    },
    recordId: 'listing-a1',
    path: 'listings[listing-a1].retiresAt',
  },
  {
    ev: 'EV2-07',
    name: 'a schema 1.1.0 recipe date window under schema 1.0.0',
    mutate: (catalog) => {
      setRaw(catalog.recipes[0], 'dateWindow', {
        start: '2025-12-01T00:00:00.000Z',
        end: T0,
      });
    },
    recordId: 'recipe-coding',
    path: 'recipes[recipe-coding].dateWindow',
  },
];

describe('EV2-03, EV2-07–EV2-11 — invalid catalogs', () => {
  it.each(invalidCases)(
    '$ev: rejects $name with a record ID and field path',
    ({ mutate, recordId, path }) => {
      const catalog = makeCatalog();
      mutate(catalog);
      expectIssue(validate(catalog), { recordId, path });
    },
  );
});

describe('EV2-07 — schema 1.1.0 fields require schema 1.1.0 or newer', () => {
  it.each(['1.1.0', '1.2.0'])('accepts Beta/Deprecated status, listing retiresAt and dateWindow in %s', (version) => {
    const catalog = makeCatalog();
    catalog.release.schemaVersion = version;
    catalog.listings[0].status = 'beta';
    setRaw(catalog.listings[0], 'retiresAt', T0_REVIEW_BY);
    catalog.listings[1].status = 'deprecated';
    setRaw(catalog.recipes[0], 'dateWindow', {
      start: '2025-12-01T00:00:00.000Z',
      end: T0,
    });
    expectValid(validate(catalog));
  });
});

describe('EV2-07 — actionable version and enum diagnostics', () => {
  it.each(['99.0.0', undefined])('names the supported version for schemaVersion %s', (version) => {
    const catalog = makeCatalog();
    if (version === undefined) Reflect.deleteProperty(catalog.release, 'schemaVersion');
    else catalog.release.schemaVersion = version;

    const issue = expectIssue(validate(catalog), {
      recordId: 'release-2026-01-05',
      path: 'release.schemaVersion',
    });
    expect(issue.message).toContain('1.0.0');
  });

  it('identifies the supported schema for a foreign field', () => {
    const catalog = makeCatalog();
    setRaw(catalog.models[0], 'legacyField', true);
    const issue = expectIssue(validate(catalog), {
      recordId: 'model-a', path: 'models[model-a].legacyField',
    });
    expect(issue.message).toContain('1.0.0');
  });

  it('names the allowed access-method values', () => {
    const catalog = makeCatalog();
    catalog.listings[0].accessMethod = 'browser';

    const issue = expectIssue(validate(catalog), {
      recordId: 'listing-a1',
      path: 'listings[listing-a1].accessMethod',
    });
    expect(issue.message).toContain('web-chat');
    expect(issue.message).toContain('api');
  });
});

describe('EV2-09 — evidence for individual listing claims', () => {
  it.each(['price', 'trainingPolicy', 'freeSubtype'])(
    'rejects a listing when only the evidence for %s is removed', (claim) => {
      const catalog = makeCatalog();
      const listing = catalog.listings[0];
      const evidence = catalog.evidence.find((item) => item.id === listing.evidenceIds[0]);
      if (!evidence) throw new Error('Missing listing control');
      if (claim === 'freeSubtype') {
        listing.billingType = 'free';
        listing.offer = {
          freeSubtype: 'free-tier', verifiedAt: T0, reviewBy: T0_REVIEW_BY,
          sourceId: 'source-aggregator',
        };
      }
      if (listing.billingType === 'free') evidence.fields = ['limits', 'trainingPolicy', 'freeSubtype'];
      expectValid(validate(catalog));
      evidence.fields = evidence.fields.filter((field) => field !== claim);
      const issue = expectIssue(validate(catalog), {
        recordId: listing.id, path: 'listings[listing-a1].evidenceIds',
      });
      expect(issue.message).toContain(claim);
    },
  );
});

describe('EV2-10 — a local setup without a quoted price', () => {
  it('accepts the local route without inventing input or output prices', () => {
    const catalog = makeCatalog();
    const listing = catalog.listings[0];
    listing.accessMethod = 'local';
    listing.hosting = 'self-host';
    listing.billingType = 'free';
    catalog.evidence.find((item) => item.id === listing.evidenceIds[0])!.fields = [
      'freeSubtype', 'trainingPolicy', 'setupSteps',
    ];
    delete listing.useUrl;
    listing.setupSteps = ['Download the weights and start the local server.'];
    listing.offer = {
      freeSubtype: 'always-free',
      verifiedAt: T0,
      reviewBy: T0_REVIEW_BY,
      sourceId: 'source-aggregator',
    };

    const data = expectValid(validate(catalog));
    const local = data.listings.find((candidate) => candidate.id === 'listing-a1');
    expect(local?.offer.inputPerMillion ?? null).toBeNull();
    expect(local?.offer.outputPerMillion ?? null).toBeNull();
    expect(local?.offer.terms ?? null).toBeNull();
  });
});

describe('EV2-04, EV2-13, EV2-16 — production and publication rights', () => {
  it('defaults to production enforcement and rejects a fixture release', () => {
    const catalog = makeCatalog();
    catalog.release.fixture = true;

    expectIssue(validateCatalog(catalog), {
      recordId: 'release-2026-01-05',
      path: 'release.fixture',
    });
  });

  it('accepts a fixture release only when production enforcement is disabled', () => {
    const catalog = makeCatalog();
    catalog.release.fixture = true;

    expectValid(validate(catalog, false));
  });

  it.each(PERMISSION_USES)(
    'rejects an upstream %s restriction through an intermediary',
    (use) => {
      const catalog = makeCatalog();
      catalog.sources[0].permissions[use] = false;

      expectIssue(validate(catalog, true), {
        recordId: 'source-owner',
        path: `sources[source-owner].permissions.${use}`,
      });
    },
  );

  it('accepts the same records when all five uses are permitted', () => {
    expectValid(validate(makeCatalog(), true));
  });
});

describe('EV2-14 — safe diagnostics', () => {
  it('rejects an unsafe link without echoing the supplied secret', () => {
    const catalog = makeCatalog();
    const secret = 'sk-live-do-not-echo-123456';
    catalog.listings[0].useUrl = secret;

    const result = validate(catalog);
    expectIssue(result, {
      recordId: 'listing-a1',
      path: 'listings[listing-a1].useUrl',
    });
    expect(JSON.stringify(result)).not.toContain(secret);
  });
});
