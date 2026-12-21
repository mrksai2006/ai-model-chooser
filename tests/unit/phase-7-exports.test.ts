import { expect, test, vi } from 'vitest';

import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import { validateReleaseMetadata } from '../../src/build/release.ts';
import { buildExports } from '../../src/build/exports.ts';
import {
  CC_ATTRIBUTION,
  P7_EXPORT_ASOF,
  P7_EXPORT_RELEASE,
  RESTRICTED_EXPORT_EVIDENCE_ID,
  RESTRICTED_EXPORT_LISTING_EVIDENCE_ID,
  RESTRICTED_EXPORT_LISTING_ID,
  RESTRICTED_EXPORT_SCORE_ID,
  RESTRICTED_EXPORT_SCORE_VALUE,
  RESTRICTED_EXPORT_SOURCE_ATTRIBUTION,
  RESTRICTED_EXPORT_SOURCE_ID,
  cleanExportsCatalog,
  restrictedExportsCatalog,
  withdrawnExportsCatalog,
  zeroRowExportsCatalog,
} from '../fixtures/phase-7/exports.ts';
import {
  OWNER_ATTRIBUTION,
  P7_WEEK1,
  P7_WEEK1_MIDWEEK,
  approvedCatalog,
  historyCatalog,
  updateListing,
} from '../fixtures/phase-7/catalog.ts';

// Eval-first contract for Phase 7 exports (EV7-04..06, EV7-12, EV7-13, EV7-16, EV7-17):
// - src/build/exports.ts exports buildExports(catalog) returning
//   { files: Record<'catalog.json'|'models.csv'|'listings.csv'|'scores.csv'|'evidence.csv'|'manifest.json', string> }.
// - manifest.json = { releaseId, releaseDate (release.asOf), schemaVersion,
//   units: { price: string, [benchmarkId]: unit },
//   attribution: [{ sourceId, publisher, url, termsUrl, attribution }],
//   omissions: [{ section, id, reason }] }.
// - CSV cells protect formula-like text by prefixing an apostrophe; arrays are joined for CSV.
//   Required columns: models(id,slug,name,developer,lifecycle,evidenceIds),
//   listings(id,modelId,providerId,billingType,status,mainLimit,signupRequired,trainingPolicy,
//   contextTokens,evidenceIds,freeSubtype,terms,currency,inputPerMillion,outputPerMillion,
//   verifiedAt,reviewBy,offerSourceId), scores(id,modelId,benchmarkId,value,variant,evaluatedAt,
//   sourceType,evidenceIds), evidence(id,sourceId,url,fields,observedAt).
// - src/build/release.ts exports validateReleaseMetadata(metadata, catalog) using the
//   catalog ValidationIssue shape { recordId, path, message }.

const REQUIRED_FILES = [
  'catalog.json', 'models.csv', 'listings.csv', 'scores.csv', 'evidence.csv', 'manifest.json',
] as const;

const FORBIDDEN_RESTRICTED = [
  RESTRICTED_EXPORT_LISTING_ID,
  RESTRICTED_EXPORT_SCORE_ID,
  String(RESTRICTED_EXPORT_SCORE_VALUE),
  RESTRICTED_EXPORT_EVIDENCE_ID,
  RESTRICTED_EXPORT_LISTING_EVIDENCE_ID,
  RESTRICTED_EXPORT_SOURCE_ID,
  RESTRICTED_EXPORT_SOURCE_ATTRIBUTION,
] as const;

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const text = input.replace(/^\uFEFF/, '');
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function table(content: string): { header: string[]; rows: Array<Record<string, string>> } {
  const parsed = parseCsv(content);
  const header = parsed[0] ?? [];
  const rows = parsed.slice(1).map((cells) => Object.fromEntries(
    header.map((column, index) => [column, cells[index] ?? '']),
  ) as Record<string, string>);
  return { header, rows };
}

function file(bundle: { files: Record<string, string> }, name: string): string {
  const content = bundle.files[name];
  if (content === undefined) throw new Error(`Missing export file: ${name}`);
  return content;
}

function json(value: string): Record<string, any> {
  return JSON.parse(value) as Record<string, any>;
}

function releaseMetadata(catalog: Catalog) {
  return {
    releaseId: catalog.release.releaseId,
    asOf: catalog.release.asOf,
    schemaVersion: catalog.release.schemaVersion,
    methodologyVersion: catalog.release.methodologyVersion,
    recipeVersions: { ...catalog.release.recipeVersions },
  };
}

test('EV7-04/EC-01/EC-37: exports join by stable IDs, keep a shared score once, omit restricted facts, and record omissions', () => {
  const bundle = buildExports(restrictedExportsCatalog());
  for (const name of REQUIRED_FILES) expect(file(bundle, name)).toBeTypeOf('string');

  const manifest = json(file(bundle, 'manifest.json'));
  const catalogJson = json(file(bundle, 'catalog.json'));
  const models = table(file(bundle, 'models.csv'));
  const listings = table(file(bundle, 'listings.csv'));
  const scores = table(file(bundle, 'scores.csv'));
  const evidence = table(file(bundle, 'evidence.csv'));

  expect(models.header).toEqual(expect.arrayContaining([
    'id', 'slug', 'name', 'developer', 'lifecycle', 'evidenceIds',
  ]));
  expect(listings.header).toEqual(expect.arrayContaining([
    'id', 'modelId', 'providerId', 'billingType', 'status', 'mainLimit', 'signupRequired',
    'trainingPolicy', 'contextTokens', 'evidenceIds', 'freeSubtype', 'terms', 'currency',
    'inputPerMillion', 'outputPerMillion', 'verifiedAt', 'reviewBy', 'offerSourceId',
  ]));
  expect(scores.header).toEqual(expect.arrayContaining([
    'id', 'modelId', 'benchmarkId', 'value', 'variant', 'evaluatedAt', 'sourceType', 'evidenceIds',
  ]));
  expect(evidence.header).toEqual(expect.arrayContaining([
    'id', 'sourceId', 'url', 'fields', 'observedAt',
  ]));

  expect(models.rows.map((row) => row.id).sort()).toEqual(['shared', 'zero']);
  expect(listings.rows.map((row) => row.id).sort()).toEqual(['shared-free', 'shared-paid', 'zero-free']);
  expect(scores.rows.map((row) => row.id).sort()).toEqual(['score-shared', 'score-zero']);
  expect(scores.rows.filter((row) => row.id === 'score-shared')).toHaveLength(1);

  expect(catalogJson.models.map((record: any) => record.id).sort()).toEqual(['shared', 'zero']);
  expect(catalogJson.listings.map((record: any) => record.id).sort())
    .toEqual(['shared-free', 'shared-paid', 'zero-free']);
  expect(catalogJson.scores.map((record: any) => record.id).sort())
    .toEqual(['score-shared', 'score-zero']);
  expect(catalogJson.evidence.map((record: any) => record.id).sort())
    .toEqual(evidence.rows.map((row) => row.id).sort());

  const modelIds = new Set(models.rows.map((row) => row.id));
  const listingIds = new Set(listings.rows.map((row) => row.id));
  const scoreIds = new Set(scores.rows.map((row) => row.id));
  const evidenceIds = new Set(evidence.rows.map((row) => row.id));
  const providerIds = new Set(catalogJson.providers.map((record: any) => record.id));
  const benchmarkIds = new Set(catalogJson.benchmarks.map((record: any) => record.id));
  expect(listingIds.has(RESTRICTED_EXPORT_LISTING_ID)).toBe(false);
  expect(scoreIds.has(RESTRICTED_EXPORT_SCORE_ID)).toBe(false);
  expect(evidenceIds.has(RESTRICTED_EXPORT_EVIDENCE_ID)).toBe(false);
  expect(evidenceIds.has(RESTRICTED_EXPORT_LISTING_EVIDENCE_ID)).toBe(false);

  for (const row of listings.rows) {
    expect(modelIds.has(row.modelId)).toBe(true);
    expect(providerIds.has(row.providerId)).toBe(true);
    expect(evidenceIds.has(row.evidenceIds)).toBe(true);
  }
  for (const row of scores.rows) {
    expect(modelIds.has(row.modelId)).toBe(true);
    expect(benchmarkIds.has(row.benchmarkId)).toBe(true);
    expect(evidenceIds.has(row.evidenceIds)).toBe(true);
  }
  for (const row of models.rows) expect(evidenceIds.has(row.evidenceIds)).toBe(true);

  for (const name of REQUIRED_FILES.filter((name) => name !== 'manifest.json')) {
    const content = file(bundle, name);
    for (const forbidden of FORBIDDEN_RESTRICTED) expect(content).not.toContain(forbidden);
  }

  expect(catalogJson.release).toMatchObject({
    releaseId: P7_EXPORT_RELEASE, asOf: P7_EXPORT_ASOF, schemaVersion: '1.1.0',
  });
  expect(manifest).toMatchObject({
    releaseId: P7_EXPORT_RELEASE, releaseDate: P7_EXPORT_ASOF, schemaVersion: '1.1.0',
  });
  expect(manifest.units['benchmark-eval-coding']).toBe('percent');
  expect(manifest.units['benchmark-eval-speed']).toBe('seconds');
  expect(manifest.units.price).toMatch(/million/i);
  expect(manifest.omissions).toEqual(expect.arrayContaining([
    expect.objectContaining({
      section: 'scores', id: RESTRICTED_EXPORT_SCORE_ID, reason: expect.any(String),
    }),
    expect.objectContaining({
      section: 'listings', id: RESTRICTED_EXPORT_LISTING_ID, reason: expect.any(String),
    }),
  ]));
  expect(manifest.attribution.some((entry: any) => entry.sourceId === RESTRICTED_EXPORT_SOURCE_ID)).toBe(false);
  expect(JSON.stringify(manifest)).not.toContain(String(RESTRICTED_EXPORT_SCORE_VALUE));
});

test('EV7-04: the JSON allowlist excludes extra fields, orphan providers and restricted evidence', () => {
  const input = restrictedExportsCatalog();
  Object.assign(input.models[0], { reviewNotes: 'private-marker' });
  Object.assign(input.listings[0].offer, { rawResponse: 'private-marker' });
  input.providers.push({ ...input.providers[0], id: 'unused-provider', name: 'private-marker' });
  const { files } = buildExports(input);
  for (const content of Object.values(files)) expect(content).not.toContain('private-marker');
  expect(files['catalog.json']).not.toContain('unused-provider');
  expect(json(files['manifest.json']).omissions).toEqual(expect.arrayContaining([
    expect.objectContaining({ section: 'evidence', id: RESTRICTED_EXPORT_EVIDENCE_ID }),
  ]));
});

test('EV7-05/EC-06/EC-38: CSV round-trips special text and protects formulas while preserving zero and unknowns', () => {
  const bundle = buildExports(cleanExportsCatalog());
  const catalogJson = json(file(bundle, 'catalog.json'));
  const models = table(file(bundle, 'models.csv'));
  const listings = table(file(bundle, 'listings.csv'));
  const scores = table(file(bundle, 'scores.csv'));

  const sharedModel = models.rows.find((row) => row.id === 'shared');
  const zeroModel = models.rows.find((row) => row.id === 'zero');
  expect(sharedModel?.name).toBe('Model "Atlas", Café');
  expect(sharedModel?.developer).toBe("'=SUM(A1:A2)");
  expect(zeroModel?.developer).toBe("'@SUM(A1:A2)");

  const sharedJson = catalogJson.models.find((record: any) => record.id === 'shared');
  expect(sharedJson.developer).toBe('=SUM(A1:A2)');
  expect(sharedJson.name).toBe('Model "Atlas", Café');

  const free = listings.rows.find((row) => row.id === 'shared-free');
  expect(free?.plan).toBe("'+SUM(A1:A2)");
  expect(free?.mainLimit).toBe('Line one, "quoted"\n第二行');

  const paid = listings.rows.find((row) => row.id === 'shared-paid');
  expect(paid?.plan).toBe("'-SUM(A1:A2)");
  expect(paid?.inputPerMillion).toBe('0.25');
  expect(paid?.outputPerMillion).toBe('');

  const paidJson = catalogJson.listings.find((record: any) => record.id === 'shared-paid');
  expect(paidJson.offer.inputPerMillion).toBe('0.25');
  expect(paidJson.offer.outputPerMillion).toBeNull();
  expect(Object.hasOwn(paidJson.offer, 'outputPerMillion')).toBe(true);

  const zeroScore = scores.rows.find((row) => row.id === 'score-zero');
  expect(zeroScore?.value).toBe('0');
  const zeroJsonScore = catalogJson.scores.find((record: any) => record.id === 'score-zero');
  expect(zeroJsonScore.value).toBe(0);
  expect(typeof zeroJsonScore.value).toBe('number');
  expect(file(bundle, 'models.csv')).toContain('Café');
});

test('EV7-06/EC-16/EC-40: exports are deterministic and use the frozen release date, not build time', () => {
  vi.useFakeTimers();
  try {
    const catalog = cleanExportsCatalog();
    vi.setSystemTime(new Date('2030-05-01T00:00:00.000Z'));
    const first = buildExports(catalog);
    vi.setSystemTime(new Date('2024-02-02T00:00:00.000Z'));
    const second = buildExports(catalog);
    expect(second).toEqual(first);
    const manifest = json(file(first, 'manifest.json'));
    expect(manifest.releaseDate).toBe(P7_EXPORT_ASOF);
    expect(manifest.releaseId).toBe(P7_EXPORT_RELEASE);
  } finally {
    vi.useRealTimers();
  }
});

test('EV7-12/EC-136: release metadata mismatches fail with field paths and missing values are never defaulted', () => {
  const catalog = cleanExportsCatalog();
  const metadata = releaseMetadata(catalog);
  expect(validateReleaseMetadata(metadata, catalog).ok).toBe(true);

  const mismatches: Array<[string, (value: Record<string, any>) => void, string[]]> = [
    ['release ID', (value) => { value.releaseId = 'release-somewhere-else'; }, ['releaseId']],
    ['UTC asOf', (value) => { value.asOf = '2026-02-03T12:00:00.000Z'; }, ['asOf']],
    ['schema version', (value) => { value.schemaVersion = '1.2.0'; }, ['schemaVersion']],
    ['methodology version', (value) => { value.methodologyVersion = '9.9.9'; }, ['methodologyVersion']],
    ['recipe version', (value) => { value.recipeVersions['recipe-coding'] = 99; },
      ['recipeVersions', 'recipe-coding']],
  ];
  for (const [label, mutate, pathParts] of mismatches) {
    const changed = structuredClone(metadata);
    mutate(changed);
    const result = validateReleaseMetadata(changed, catalog);
    expect(result.ok, label).toBe(false);
    if (!result.ok) {
      expect(result.issues.length, label).toBeGreaterThan(0);
      for (const part of pathParts) {
        expect(result.issues.some((issue) => issue.path.includes(part)), label).toBe(true);
      }
    }
  }

  for (const field of ['releaseId', 'asOf', 'schemaVersion', 'methodologyVersion'] as const) {
    const missing = releaseMetadata(catalog) as Record<string, unknown>;
    delete missing[field];
    const result = validateReleaseMetadata(missing, catalog);
    expect(result.ok, `missing ${field}`).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.path.includes(field)), field).toBe(true);
    }
  }
  const missingRecipe = releaseMetadata(catalog);
  delete missingRecipe.recipeVersions['recipe-coding'];
  const missingRecipeResult = validateReleaseMetadata(missingRecipe, catalog);
  expect(missingRecipeResult.ok).toBe(false);
  if (!missingRecipeResult.ok) {
    expect(missingRecipeResult.issues.some((issue) => issue.path.includes('recipeVersions')
      && issue.path.includes('recipe-coding'))).toBe(true);
  }
});

test('EV7-12/EC-136: zero-row permitted sections still emit header-only CSVs and empty JSON arrays', () => {
  const catalog = zeroRowExportsCatalog();
  const bundle = buildExports(catalog);
  for (const name of REQUIRED_FILES) expect(file(bundle, name)).toBeTypeOf('string');

  const manifest = json(file(bundle, 'manifest.json'));
  const catalogJson = json(file(bundle, 'catalog.json'));
  const listings = table(file(bundle, 'listings.csv'));
  const scores = table(file(bundle, 'scores.csv'));

  expect(listings.rows).toEqual([]);
  expect(scores.rows).toEqual([]);
  expect(listings.header).toEqual(expect.arrayContaining([
    'id', 'modelId', 'providerId', 'billingType', 'status', 'mainLimit', 'signupRequired',
    'trainingPolicy', 'contextTokens', 'evidenceIds', 'freeSubtype', 'terms', 'currency',
    'inputPerMillion', 'outputPerMillion', 'verifiedAt', 'reviewBy', 'offerSourceId',
  ]));
  expect(scores.header).toEqual(expect.arrayContaining([
    'id', 'modelId', 'benchmarkId', 'value', 'variant', 'evaluatedAt', 'sourceType', 'evidenceIds',
  ]));
  expect(catalogJson.listings).toEqual([]);
  expect(catalogJson.scores).toEqual([]);
  expect(manifest).toMatchObject({
    releaseId: catalog.release.releaseId,
    releaseDate: catalog.release.asOf,
    schemaVersion: catalog.release.schemaVersion,
  });
  expect(manifest.units['benchmark-eval-coding']).toBe('percent');
  expect(manifest.omissions).toEqual([]);
  expect(catalogJson.release).toMatchObject({
    releaseId: catalog.release.releaseId,
    asOf: catalog.release.asOf,
    schemaVersion: catalog.release.schemaVersion,
  });
});

test('EV7-13/EC-137: per-source credit and links are exact, never swapped, and missing credit fails validation', () => {
  const catalog = cleanExportsCatalog();
  const bundle = buildExports(catalog);
  const manifest = json(file(bundle, 'manifest.json'));
  const catalogJson = json(file(bundle, 'catalog.json'));

  const ownerCredit = manifest.attribution.find((entry: any) => entry.sourceId === 'source-owner');
  const ccCredit = manifest.attribution.find((entry: any) => entry.sourceId === 'source-cc');
  expect(ownerCredit).toEqual({
    sourceId: 'source-owner',
    publisher: 'Owner Lab',
    url: 'https://source-owner.example',
    termsUrl: 'https://source-owner.example/terms',
    attribution: OWNER_ATTRIBUTION,
  });
  expect(ccCredit).toEqual({
    sourceId: 'source-cc',
    publisher: 'CC Lab',
    url: 'https://source-cc.example',
    termsUrl: 'https://source-cc.example/license',
    attribution: CC_ATTRIBUTION,
  });
  expect(ownerCredit.attribution).not.toBe(ccCredit.attribution);
  expect(catalogJson.sources.find((source: any) => source.id === 'source-owner')?.attribution)
    .toBe(OWNER_ATTRIBUTION);
  expect(catalogJson.sources.find((source: any) => source.id === 'source-cc')?.attribution)
    .toBe(CC_ATTRIBUTION);

  const evidence = table(file(bundle, 'evidence.csv'));
  for (const row of evidence.rows) {
    expect(manifest.attribution.some((entry: any) => entry.sourceId === row.sourceId)).toBe(true);
  }

  const broken = cleanExportsCatalog();
  const ccSource = broken.sources.find((source) => source.id === 'source-cc');
  if (!ccSource) throw new Error('Missing CC fixture source');
  ccSource.attribution = '   ';
  const validation = validateCatalog(broken, { production: false });
  expect(validation.ok).toBe(false);
  if (!validation.ok) {
    expect(validation.issues.some((issue) => issue.recordId === 'source-cc'
      && issue.path === 'sources[source-cc].attribution')).toBe(true);
  }
});

test('EV7-16/EC-21/EC-133: a midweek correction publishes current exports under a new release ID without changing the frozen week', () => {
  const originalCatalog = approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'));
  const correctedCatalog = updateListing(
    approvedCatalog(historyCatalog(P7_WEEK1_MIDWEEK, 'release-week-1-corrected')),
    'alpha-paid',
    (listing) => {
      listing.offer.inputPerMillion = '0.40';
      listing.offer.outputPerMillion = '0.90';
    },
  );

  const original = buildExports(originalCatalog);
  const corrected = buildExports(correctedCatalog);
  const originalManifest = json(file(original, 'manifest.json'));
  const correctedManifest = json(file(corrected, 'manifest.json'));
  expect(originalManifest.releaseId).toBe('release-week-1');
  expect(correctedManifest.releaseId).toBe('release-week-1-corrected');

  const originalListing = table(file(original, 'listings.csv')).rows
    .find((row) => row.id === 'alpha-paid');
  const correctedListing = table(file(corrected, 'listings.csv')).rows
    .find((row) => row.id === 'alpha-paid');
  expect(originalListing?.inputPerMillion).toBe('0.25');
  expect(correctedListing?.inputPerMillion).toBe('0.40');
  expect(correctedListing?.outputPerMillion).toBe('0.90');
  expect(json(file(original, 'catalog.json')).release.releaseId).toBe('release-week-1');
});

test('EV7-17/EC-01/EC-37/EC-136: withdrawing export and public-storage rights removes facts and credit while preserving the control', () => {
  const before = buildExports(cleanExportsCatalog());
  const beforeManifest = json(file(before, 'manifest.json'));
  expect(beforeManifest.attribution.some((entry: any) => entry.sourceId === 'source-cc')).toBe(true);
  expect(file(before, 'scores.csv')).toContain('score-zero');

  const after = buildExports(withdrawnExportsCatalog());
  const afterManifest = json(file(after, 'manifest.json'));
  const afterJson = json(file(after, 'catalog.json'));
  const listings = table(file(after, 'listings.csv'));
  const scores = table(file(after, 'scores.csv'));

  expect(Object.keys(after.files).sort()).toEqual([...REQUIRED_FILES].sort());
  expect(afterJson.models.map((record: any) => record.id)).toContain('shared');
  expect(afterJson.models.map((record: any) => record.id)).not.toContain('zero');
  expect(listings.rows.map((row) => row.id)).toEqual(expect.arrayContaining([
    'shared-free', 'shared-paid',
  ]));
  expect(listings.rows.map((row) => row.id)).not.toContain('zero-free');
  expect(scores.rows.map((row) => row.id)).toContain('score-shared');
  expect(scores.rows.map((row) => row.id)).not.toContain('score-zero');

  expect(afterManifest.attribution.some((entry: any) => entry.sourceId === 'source-cc')).toBe(false);
  expect(JSON.stringify(afterManifest)).not.toContain(CC_ATTRIBUTION);
  expect(afterManifest.omissions).toEqual(expect.arrayContaining([
    expect.objectContaining({ section: 'scores', id: 'score-zero' }),
    expect.objectContaining({ section: 'listings', id: 'zero-free' }),
  ]));

  for (const name of REQUIRED_FILES.filter((entry) => entry !== 'manifest.json')) {
    const content = file(after, name);
    for (const forbidden of ['source-cc', CC_ATTRIBUTION, 'score-zero', 'zero-free']) {
      expect(content, name).not.toContain(forbidden);
    }
  }
});
