import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validateCatalog, type Catalog } from '../../src/domain/catalog';
import { makeCatalog, T0 } from '../fixtures/phase-2/catalog';
import {
  proposeManualImport,
  approveImport,
  rejectImport,
} from '../../scripts/import/manual';
import { proposeModels, proposeBenchmarks } from '../../scripts/import/openrouter';
import { proposeHuggingFace, assessHuggingFaceCard } from '../../scripts/import/huggingface';
import { buildCoverageReport } from '../../scripts/import/coverage';
import { parseCsv } from '../../scripts/import/csv';
import type { IdentityMapping } from '../../scripts/import/identity';
import type { ImportSection } from '../../scripts/import/proposal';

const CHECKED_AT = '2026-01-04T19:00:00.000Z';

function pilot() {
  const input = makeCatalog();
  for (const listing of input.listings) listing.offer.verifiedAt = CHECKED_AT;
  input.listings[0]!.offer.priceCheckedAt = CHECKED_AT;
  const result = validateCatalog(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  const expected = result.data;
  const { models, listings, scores } = expected;
  const baseline: Catalog = { ...expected, models: [], listings: [], scores: [] };
  return {
    baseline: structuredClone(baseline),
    json: JSON.stringify({ models, listings, scores }),
    expected,
    sections: { models, listings, scores },
  };
}

function csvCell(value: unknown): string {
  const text =
    typeof value === 'string'
      ? value
      : value === undefined
        ? ''
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function recordsToCsv(sections: Record<string, Record<string, unknown>[]>): string {
  const headers = ['section'];
  const topKeys = new Set<string>();
  for (const records of Object.values(sections)) {
    for (const record of records) {
      for (const key of Object.keys(record)) topKeys.add(key);
    }
  }
  headers.push(...[...topKeys].sort());
  const lines = [headers.map(csvCell).join(',')];
  for (const [section, records] of Object.entries(sections)) {
    for (const record of records) {
      lines.push(
        headers
          .map((header) =>
            header === 'section' ? csvCell(section) : csvCell(record[header]),
          )
          .join(','),
      );
    }
  }
  return lines.join('\n');
}

function freeCatalogForCoverage(): Catalog {
  const input = makeCatalog();
  input.models[0]!.supportedVariants = ['standard'];
  input.models[0]!.capabilities = ['tool-calling'];
  input.benchmarks[0]!.variants = ['standard', 'max'];
  input.recipes[0]!.variants = ['standard', 'max'];
  input.models.push({
    id: 'model-b',
    slug: 'model-b',
    name: 'Model B',
    developer: 'Example Developer',
    release: '2025-12-02',
    identityStatus: 'verified',
    taskTags: ['coding'],
    lifecycle: 'active',
    capabilities: ['tool-calling'],
    supportedVariants: ['standard', 'max'],
    evidenceIds: ['evidence-model-b'],
  });
  input.evidence.push(
    {
      id: 'evidence-model-b',
      sourceId: 'source-owner',
      url: 'https://publisher.example/model-b',
      fields: ['name', 'release'],
      observedAt: T0,
    },
    {
      id: 'evidence-score-b',
      sourceId: 'source-owner',
      url: 'https://publisher.example/scores-b',
      fields: ['value'],
      observedAt: '2026-01-02T00:00:00.000Z',
    },
  );
  input.scores.push({
    id: 'score-b-max',
    modelId: 'model-b',
    benchmarkId: 'benchmark-coding',
    value: 70,
    variant: 'max',
    evaluatedAt: '2026-01-02T00:00:00.000Z',
    sourceType: 'independent',
    evidenceIds: ['evidence-score-b'],
  });

  // Convert the two existing listings into eligible free routes for A with dated evidence.
  for (const [index, listing] of input.listings.entries()) {
    listing.billingType = 'free';
    listing.trainingPolicy = 'no';
    listing.mainLimit = 'Daily quota';
    listing.signupRequired = index === 1;
    listing.offer = {
      freeSubtype: 'rate-limited',
      terms: 'Free quota with "fair use" terms\nReset daily',
      verifiedAt: CHECKED_AT,
      reviewBy: '2026-01-19T12:00:00.000Z',
      sourceId: 'source-owner',
    };
    const evidenceId = index === 0 ? 'evidence-listing-a1' : 'evidence-listing-a2';
    const evidence = input.evidence.find((entry) => entry.id === evidenceId)!;
    evidence.fields = ['freeSubtype', 'limits', 'trainingPolicy'];
  }
  input.listings.push({
    id: 'listing-b1',
    modelId: 'model-b',
    providerId: 'provider-alpha',
    externalProductId: 'alpha-model-b',
    plan: 'standard',
    accessMethod: 'api',
    hosting: 'cloud',
    billingType: 'free',
    status: 'active',
    supportedVariants: ['standard'],
    capabilities: ['tool-calling'],
    contextTokens: 32000,
    mainLimit: 'Daily quota',
    signupRequired: false,
    trainingPolicy: 'no',
    useUrl: 'https://alpha.example/model-b',
    evidenceIds: ['evidence-listing-b1'],
    offer: {
      freeSubtype: 'rate-limited',
      terms: 'Free Standard quota',
      verifiedAt: CHECKED_AT,
      reviewBy: '2026-01-19T12:00:00.000Z',
      sourceId: 'source-owner',
    },
  });
  input.evidence.push({
    id: 'evidence-listing-b1',
    sourceId: 'source-owner',
    url: 'https://alpha.example/model-b',
    fields: ['freeSubtype', 'limits', 'trainingPolicy'],
    observedAt: CHECKED_AT,
  });
  const result = validateCatalog(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.data;
}

describe('Phase 3 scenarios', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(T0));
    vi.stubEnv('OPENROUTER_API_KEY', undefined);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected request')));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('EV3-05: equivalent CSV and JSON produce identical approved facts; malformed CSV is rejected with location', async () => {
    const { baseline, json, expected, sections } = pilot();
    const csv = recordsToCsv(sections as Record<string, Record<string, unknown>[]>);

    const fromJson = await proposeManualImport(baseline, json);
    expect(fromJson.status).toBe('pending_review');
    const jsonApproved = await approveImport(baseline, fromJson);

    const fromCsv = await proposeManualImport(baseline, csv, { fileName: 'pilot.csv' });
    expect(fromCsv.status).toBe('pending_review');
    expect(fromCsv.changes.map(({ action, section, id }) => `${action}:${section}:${id}`).sort())
      .toEqual(fromJson.changes.map(({ action, section, id }) => `${action}:${section}:${id}`).sort());
    const csvApproved = await approveImport(baseline, fromCsv);
    expect(csvApproved).toStrictEqual(jsonApproved);
    expect(csvApproved.listings.map((listing) => listing.offer.terms ?? null)).toEqual(
      expected.listings.map((listing) => listing.offer.terms ?? null),
    );

    const malformed = [
      ['dup.csv', 'section,id,id\nmodels,x,y', /dup\.csv.*row 1.*column/i],
      ['quote.csv', 'section,id\nmodels,"unclosed', /quote\.csv.*row 2.*column 8/i],
      ['short.csv', 'section,id,name\nmodels,m1', /short\.csv.*row 2.*column 3/i],
    ] as const;
    for (const [name, text, pattern] of malformed) {
      const result = await proposeManualImport(baseline, text, { fileName: name });
      expect(result.status).toBe('failed');
      expect(result.changes).toEqual([]);
      expect(result.reason).toMatch(pattern);
      expect(result.issues?.length).toBeGreaterThan(0);
    }
  });

  it('EV3-05/EC-64: quoted commas, doubled quotes and multiline terms preserve boundaries', () => {
    const text =
      'section,id,terms,price\nlistings,l1,"a, b ""quoted""\nsecond line",0.25\n';
    const table = parseCsv(text, 'roundtrip.csv');
    expect('headers' in table).toBe(true);
    if (!('headers' in table)) return;
    expect(table.rows[0]!.values.terms).toBe('a, b "quoted"\nsecond line');
    expect(table.rows[0]!.values.price).toBe('0.25');
  });

  it('EV3-06: normalizes per-token and offset timestamps once, and flags omitted unit/timezone', async () => {
    const p = pilot();
    const listing = p.expected.listings[0]!;
    const evidence = p.expected.evidence.find((entry) => entry.id === 'evidence-listing-a1')!;
    const baseRecord = structuredClone(listing) as unknown as Record<string, unknown>;
    const offer = baseRecord.offer as Record<string, unknown>;
    delete offer.inputPerMillion;
    delete offer.outputPerMillion;
    offer.inputPrice = '0.00000025';
    offer.outputPrice = '0.00000075';
    offer.priceUnit = 'per-token';
    offer.verifiedAt = '2026-01-05T00:30:00+05:30';
    offer.priceCheckedAt = '2026-01-05T00:30:00+05:30';
    offer.reviewBy = T0;
    const evidenceClone = structuredClone(evidence) as unknown as Record<string, unknown>;
    evidenceClone.observedAt = '2026-01-05T00:30:00+05:30';
    const normalized = await proposeManualImport(
      p.baseline,
      JSON.stringify({
        models: p.sections.models,
        providers: p.expected.providers,
        benchmarks: p.expected.benchmarks,
        sources: p.expected.sources,
        recipes: p.expected.recipes,
        evidence: [evidenceClone],
        listings: [baseRecord],
      }),
    );
    expect(normalized.normalizations?.some((entry) => entry.field === 'offer.inputPrice' && entry.normalized === '0.25')).toBe(true);
    if (normalized.status === 'pending_review') {
      const approved = await approveImport(p.baseline, normalized);
      expect(approved.listings[0]!.offer.inputPerMillion).toBe('0.25');
      expect(approved.listings[0]!.offer.outputPerMillion).toBe('0.75');
      expect(approved.listings[0]!.offer.verifiedAt).toBe('2026-01-04T19:00:00.000Z');
    } else {
      throw new Error(JSON.stringify(normalized));
    }

    const noUnit = structuredClone(baseRecord);
    delete (noUnit.offer as Record<string, unknown>).priceUnit;
    const unitResult = await proposeManualImport(
      p.baseline,
      JSON.stringify({ listings: [noUnit] }),
      { fileName: 'nounit.json' },
    );
    expect(unitResult.status).toBe('failed');
    expect(unitResult.flags?.some((flag) => flag.code === 'ambiguous_price_unit')).toBe(true);

    const noZone = structuredClone(listing) as unknown as Record<string, unknown>;
    (noZone.offer as Record<string, unknown>).verifiedAt = '2026-01-05T00:30:00';
    const zoneResult = await proposeManualImport(
      p.baseline,
      JSON.stringify({ listings: [noZone] }),
      { fileName: 'nozone.json' },
    );
    expect(zoneResult.status).toBe('failed');
    expect(zoneResult.flags?.some((flag) => flag.code === 'ambiguous_timezone')).toBe(true);
  });

  it('EV3-02/EV3-09: excludes routers/aliases, keeps unverified codenames Unrated, and flags material updates', async () => {
    const p = pilot();
    const router = structuredClone(p.expected.models[0]!) as unknown as Record<string, unknown>;
    router.id = 'openrouter/auto';
    router.slug = 'openrouter-auto';
    const alias = structuredClone(p.expected.models[0]!) as unknown as Record<string, unknown>;
    alias.id = 'vendor/model~latest';
    alias.slug = 'vendor-model-latest';
    const codename = structuredClone(p.expected.models[0]!) as unknown as Record<string, unknown>;
    codename.id = 'codename-x';
    codename.slug = 'codename-x';
    codename.name = 'Codename X';
    codename.identityStatus = 'unverified';
    codename.evidenceIds = ['evidence-model-a'];
    const codenameScore = structuredClone(p.expected.scores[0]!) as unknown as Record<string, unknown>;
    codenameScore.id = 'score-codename';
    codenameScore.modelId = 'codename-x';
    codenameScore.evidenceIds = ['evidence-score-a'];

    const result = await proposeManualImport(
      p.baseline,
      JSON.stringify({ models: [router, alias, codename], scores: [codenameScore] }),
    );
    expect(result.status).toBe('pending_review');
    expect(result.exclusions?.some((entry) => entry.code === 'excluded_router')).toBe(true);
    expect(result.exclusions?.some((entry) => entry.code === 'unresolved_alias')).toBe(true);
    expect(result.exclusions?.some((entry) => entry.code === 'unverified_identity')).toBe(true);
    expect(result.changes.some((change) => change.id === 'score-codename')).toBe(false);
    const approved = await approveImport(p.baseline, result);
    expect(approved.models.find((model) => model.id === 'codename-x')?.identityStatus).toBe('unverified');
    expect(approved.scores.some((score) => score.id === 'score-codename')).toBe(false);

    // Price tenfold and variant removal on one existing provider.
    const approvedPilot = p.expected;
    const changed = structuredClone(approvedPilot.listings[0]!) as unknown as Record<string, unknown>;
    (changed.offer as Record<string, unknown>).inputPerMillion = '2.5';
    (changed.offer as Record<string, unknown>).verifiedAt = T0;
    (changed.offer as Record<string, unknown>).priceCheckedAt = T0;
    const update = await proposeManualImport(approvedPilot, JSON.stringify({ listings: [changed] }));
    expect(update.status).toBe('pending_review');
    expect(update.flags?.some((flag) => flag.code === 'price_jump')).toBe(true);
    const priceFlag = update.flags?.find((flag) => flag.code === 'price_jump');
    expect(priceFlag?.fields).toContain('offer.inputPerMillion');
    expect(priceFlag?.sourceIds?.length).toBeGreaterThan(0);
    expect(priceFlag?.dates?.length).toBeGreaterThan(0);
    expect(approvedPilot).toStrictEqual(p.expected);

    const variantBase = makeCatalog();
    variantBase.models[0]!.supportedVariants = ['standard', 'max'];
    variantBase.listings[0]!.supportedVariants = ['standard', 'max'];
    variantBase.benchmarks[0]!.variants = ['standard', 'max'];
    variantBase.recipes[0]!.variants = ['standard', 'max'];
    const variantValid = validateCatalog(variantBase);
    if (!variantValid.ok) throw new Error(JSON.stringify(variantValid.issues));
    const variantApproved = variantValid.data;
    const variantChanged = structuredClone(variantApproved.listings[0]!) as unknown as Record<string, unknown>;
    variantChanged.supportedVariants = ['standard'];
    const variantProposal = await proposeManualImport(
      variantApproved,
      JSON.stringify({ listings: [variantChanged] }),
    );
    expect(variantProposal.status).toBe('pending_review');
    expect(variantProposal.flags?.some((flag) => flag.code === 'variant_removed')).toBe(true);

    // Free quota halved without renaming plan.
    const freePilot = freeCatalogForCoverage();
    const halved = structuredClone(freePilot.listings[0]!) as unknown as Record<string, unknown>;
    halved.mainLimit = 'Smaller daily quota';
    const freeUpdate = await proposeManualImport(freePilot, JSON.stringify({ listings: [halved] }));
    expect(freeUpdate.status).toBe('pending_review');
    expect(freeUpdate.flags?.some((flag) => flag.code === 'changed_free_terms')).toBe(true);
  });

  it('EV3-07: row order does not change changes/conflicts; duplicates collapse; disputed listing is excluded', async () => {
    const p = pilot();
    const secondPlan = structuredClone(p.expected.listings[0]!) as unknown as Record<string, unknown>;
    secondPlan.id = 'listing-a3';
    secondPlan.plan = 'team';
    secondPlan.externalProductId = 'alpha-model-a-team';
    (secondPlan.offer as Record<string, unknown>).sourceId = 'source-owner';
    const sourceA = structuredClone(p.expected.listings[0]!) as unknown as Record<string, unknown>;
    (sourceA.offer as Record<string, unknown>).sourceId = 'source-owner';
    (sourceA.offer as Record<string, unknown>).inputPerMillion = '0.25';
    const sourceB = structuredClone(p.expected.listings[0]!) as unknown as Record<string, unknown>;
    (sourceB.offer as Record<string, unknown>).sourceId = 'source-owner';
    (sourceB.offer as Record<string, unknown>).inputPerMillion = '0.50';

    const records = [sourceA, sourceB, sourceA, secondPlan];
    const forward = await proposeManualImport(
      p.baseline,
      JSON.stringify({ models: p.sections.models, listings: records }),
    );
    const reverse = await proposeManualImport(
      p.baseline,
      JSON.stringify({ models: p.sections.models, listings: [...records].reverse() }),
    );
    expect(forward.status).toBe('pending_review');
    expect(reverse.status).toBe('pending_review');
    expect(reverse.changes).toStrictEqual(forward.changes);
    expect(reverse.conflicts).toStrictEqual(forward.conflicts);
    expect(reverse.exclusions).toStrictEqual(forward.exclusions);
    expect(forward.changes.filter((change) => change.section === 'listings').map((change) => change.id)).toEqual(['listing-a3']);
    expect(forward.conflicts?.length).toBeGreaterThan(0);
    expect(JSON.stringify(forward.conflicts)).toContain('source-owner');

    // Rejecting a mixed batch leaves zero rows in approved data.
    rejectImport(forward);
    await expect(approveImport(p.baseline, forward)).rejects.toThrow();
    expect(p.baseline.listings).toHaveLength(0);
  });

  it('EV3-08: unconfirmed external ID reuse is blocked; dated confirmation keeps A intact and proposes B', async () => {
    const p = pilot();
    // Build approved pilot with A and its listing.
    const approved = p.expected;
    const modelB = structuredClone(approved.models[0]!) as unknown as Record<string, unknown>;
    modelB.id = 'model-b';
    modelB.slug = 'model-b';
    modelB.name = 'Model B';
    modelB.evidenceIds = ['evidence-model-a'];
    const listingB = structuredClone(approved.listings[0]!) as unknown as Record<string, unknown>;
    listingB.id = 'listing-b1';
    listingB.modelId = 'model-b';
    listingB.externalProductId = 'alpha-model-a';
    listingB.evidenceIds = ['evidence-listing-a1'];
    const input = JSON.stringify({
      models: [modelB],
      listings: [listingB],
      mappings: [{ externalId: 'alpha-model-a', modelId: 'model-b', confirmed: false }],
    });
    const blocked = await proposeManualImport(approved, input);
    expect(
      blocked.changes.some((change) => change.section === 'listings' && change.id === 'listing-b1'),
    ).toBe(false);
    expect(
      blocked.exclusions?.some(
        (entry) => entry.code === 'external_id_reuse' || entry.code === 'unverified_alias',
      ),
    ).toBe(true);

    const confirmed = await proposeManualImport(
      approved,
      JSON.stringify({
        models: [modelB],
        listings: [listingB],
        mappings: [
          {
            externalId: 'alpha-model-a',
            modelId: 'model-b',
            verifiedAt: CHECKED_AT,
            sourceId: 'source-owner',
          },
        ],
      }),
    );
    if (confirmed.status !== 'pending_review') throw new Error(JSON.stringify(confirmed));
    const next = await approveImport(approved, confirmed);
    expect(next.models.find((model) => model.id === 'model-a')?.id).toBe('model-a');
    expect(next.scores.find((score) => score.id === 'score-a-coding')?.modelId).toBe('model-a');
    expect(next.listings.find((listing) => listing.id === 'listing-a1')?.modelId).toBe('model-a');
    expect(next.listings.find((listing) => listing.id === 'listing-b1')?.modelId).toBe('model-b');
    expect(confirmed.flags?.some((flag) => flag.code === 'identity_remap')).toBe(true);
  });

  it('EV3-10: stale approval fails; an independent correction survives and requires a fresh diff', async () => {
    const p = pilot();
    const first = await proposeManualImport(p.baseline, p.json);
    expect(first.status).toBe('pending_review');
    const corrected = structuredClone(p.baseline);
    corrected.models.push(p.expected.models[0]!);
    await expect(approveImport(corrected, first)).rejects.toThrow(/stale/i);

    const fresh = await proposeManualImport(corrected, p.json);
    expect(fresh.status).toBe('pending_review');
    expect(fresh.changes.map((change) => `${change.action}:${change.section}:${change.id}`)).not.toContain('add:models:model-a');
    const approved = await approveImport(corrected, fresh);
    expect(approved.models.some((model) => model.id === 'model-a')).toBe(true);
  });

  it('EV3-11: empty, renamed and interrupted paginated model responses preserve approved data', async () => {
    const p = pilot();
    const approved = p.expected;
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: [] }));
    const empty = await proposeModels(approved, { maxAttempts: 1 });
    expect(empty).toMatchObject({ status: 'failed', changes: [] });
    expect(approved).toStrictEqual(p.expected);

    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ data: [{ id: 'x', name: 'X', contextLength: 200000, pricing: {} }] }),
    );
    const renamed = await proposeModels(approved, { maxAttempts: 1 });
    expect(renamed).toMatchObject({ status: 'failed', changes: [] });
    expect(renamed.reason).toBeTruthy();
    expect(approved).toStrictEqual(p.expected);

    vi.mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: 'alpha-model-a',
              name: 'Model A',
              context_length: 200000,
              pricing: { prompt: '0.00000025', completion: '0.00000075' },
            },
          ],
          next: 'https://openrouter.ai/api/v1/models?page=2',
        }),
      )
      .mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'));
    const interrupted = await proposeModels(approved, { maxAttempts: 1 });
    expect(interrupted).toMatchObject({ status: 'failed', changes: [] });
    expect(interrupted.requests?.length).toBe(2);
    expect(approved).toStrictEqual(p.expected);
  });

  it('EV3-14: only permitted benchmark rows are proposed without exposing restricted score values', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'secret-test-key');
    const p = pilot();
    const approved = p.expected;
    const validRow = {
      id: 'score-new-1',
      modelId: 'model-a',
      benchmarkId: 'benchmark-coding',
      value: 61,
      variant: 'standard',
      evaluatedAt: '2026-01-04T00:00:00.000Z',
      sourceType: 'independent',
      publisher: 'Example Publisher',
      url: 'https://publisher.example/benchmarks/coding',
      unit: 'percent',
      protocol: 'single-turn',
    };
    const restrictedValue = 98.7654;
    const rows = [
      validRow,
      { ...validRow, id: 'score-unknown', publisher: 'Unknown Org', value: 12.3456 },
      { ...validRow, id: 'score-aa', publisher: 'Artificial Analysis', value: 87.6543 },
      { ...validRow, id: 'score-nodate', evaluatedAt: undefined, value: 34.5678 },
      { ...validRow, id: 'score-novariant', variant: undefined, value: 45.6789 },
    ];
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: rows }));
    const proposal = await proposeBenchmarks(approved, { maxAttempts: 1 });
    expect(proposal.status).toBe('pending_review');
    expect(proposal.changes.map((change) => change.id).sort()).toEqual([
      'evidence-score-new-1',
      'score-new-1',
    ]);
    const serialized = JSON.stringify(proposal);
    expect(serialized).not.toContain(String(restrictedValue));
    expect(serialized).not.toContain('secret-test-key');
    expect(proposal.exclusions?.length).toBeGreaterThanOrEqual(4);
    const approvedNext = await approveImport(approved, proposal);
    const score = approvedNext.scores.find((entry) => entry.id === 'score-new-1');
    expect(score).toMatchObject({ value: 61, variant: 'standard', sourceType: 'independent' });
    expect(approvedNext.evidence.find((entry) => entry.id === 'evidence-score-new-1')).toMatchObject({
      sourceId: 'source-owner',
      url: 'https://publisher.example/benchmarks/coding',
      observedAt: '2026-01-04T00:00:00.000Z',
    });
  });

  it('EV3-15: Hugging Face only clears matching license and usable weights; no commercial inference', async () => {
    const p = pilot();
    const approved = structuredClone(p.expected);
    const model = approved.models[0]!;
    model.licenseName = 'apache-2.0';
    model.licenseUrl = 'https://huggingface.co/example/model-a';
    model.weightsUrl = 'https://huggingface.co/example/model-a';
    const valid = validateCatalog(approved);
    if (!valid.ok) throw new Error(JSON.stringify(valid.issues));
    const catalog = valid.data;
    const matchingCard = {
      id: 'example/model-a',
      cardData: { license: 'apache-2.0' },
      siblings: [{ rfilename: 'model.safetensors' }],
      private: false,
      gated: false,
    };
    const assessment = assessHuggingFaceCard(matchingCard, 'apache-2.0');
    expect(assessment).toMatchObject({
      licenseVerified: true,
      weightsAccessible: true,
      commercialRightsInferred: false,
    });
    vi.mocked(fetch).mockResolvedValueOnce(Response.json(matchingCard));
    const matching = await proposeHuggingFace(catalog, {
      repoId: 'example/model-a',
      modelId: 'model-a',
      maxAttempts: 1,
    });
    expect(matching.checks).toMatchObject({ licenseVerified: true, weightsAccessible: true });

    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ ...matchingCard, cardData: { license: 'proprietary' } }),
    );
    const conflict = await proposeHuggingFace(catalog, {
      repoId: 'example/model-a',
      modelId: 'model-a',
      maxAttempts: 1,
    });
    expect(conflict.status).toBe('unchanged');
    expect(conflict.checks).toMatchObject({ licenseConflict: true });
    expect(conflict.exclusions?.some((entry) => entry.code === 'license_conflict')).toBe(true);

    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ ...matchingCard, gated: true }),
    );
    const gated = await proposeHuggingFace(catalog, {
      repoId: 'example/model-a',
      modelId: 'model-a',
      maxAttempts: 1,
    });
    expect(gated.status).toBe('unchanged');
    expect(gated.checks).toMatchObject({ weightsAccessible: false });
    expect(gated.exclusions?.some((entry) => entry.code === 'weights_inaccessible')).toBe(true);
  });

  it('EV3-16: listing-specific modalities and context limits update only exact routes; image generation is not vision', async () => {
    const p = pilot();
    const approved = structuredClone(p.expected);
    approved.listings[0]!.externalProductId = 'openrouter/vision-chat';
    approved.listings[0]!.contextTokens = 128000;
    approved.listings[0]!.capabilities = ['tool-calling'];
    approved.listings[1]!.externalProductId = 'openrouter/text-only';
    approved.listings[1]!.contextTokens = 32000;
    approved.listings[1]!.capabilities = ['tool-calling'];
    approved.providers.push({
      id: 'provider-openrouter',
      name: 'OpenRouter',
      url: 'https://openrouter.ai',
      freeProvider: false,
    });
    approved.listings.push({
      id: 'listing-a3',
      modelId: 'model-a',
      providerId: 'provider-openrouter',
      externalProductId: 'openrouter/image-gen',
      plan: 'image',
      accessMethod: 'api',
      hosting: 'cloud',
      billingType: 'paid',
      status: 'active',
      supportedVariants: ['standard'],
      capabilities: ['tool-calling'],
      contextTokens: 16000,
      mainLimit: 'Image output plan',
      signupRequired: true,
      trainingPolicy: 'unknown',
      useUrl: 'https://openrouter.ai/openrouter/image-gen',
      evidenceIds: ['evidence-listing-a1'],
      offer: {
        currency: 'USD',
        inputPerMillion: '0.25',
        outputPerMillion: '0.75',
        priceCheckedAt: T0,
        verifiedAt: T0,
        reviewBy: '2026-01-19T12:00:00.000Z',
        sourceId: 'source-aggregator',
      },
    });
    const valid = validateCatalog(approved);
    if (!valid.ok) throw new Error(JSON.stringify(valid.issues));
    const catalog = valid.data;
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: 'openrouter/vision-chat',
            name: 'Vision Chat',
            context_length: 200000,
            architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
            supported_parameters: ['tools'],
          },
          {
            id: 'openrouter/text-only',
            name: 'Text Only',
            context_length: 32000,
            architecture: { input_modalities: ['text'], output_modalities: ['text'] },
          },
          {
            id: 'openrouter/image-gen',
            name: 'Image Gen',
            context_length: 200000,
            architecture: { input_modalities: ['text'], output_modalities: ['image'] },
          },
        ],
      }),
    );
    const proposal = await proposeModels(catalog, { maxAttempts: 1 });
    expect(proposal.status).toBe('pending_review');
    const updated = await approveImport(catalog, proposal);
    const vision = updated.listings.find((listing) => listing.id === 'listing-a1')!;
    const textOnly = updated.listings.find((listing) => listing.id === 'listing-a2')!;
    const imageGen = updated.listings.find((listing) => listing.id === 'listing-a3')!;
    expect(vision.contextTokens).toBe(200000);
    expect(vision.capabilities).toContain('vision');
    expect(textOnly.contextTokens).not.toBe(200000);
    expect(textOnly.capabilities).not.toContain('vision');
    expect(imageGen.capabilities).not.toContain('vision');
    expect(proposal.exclusions?.some((entry) => entry.code === 'unverified_capability')).toBe(true);
  });

  it('EV3-17: shared validator blocks invalid manual records with record and field path, without restricted values', async () => {
    const p = pilot();
    const listing = structuredClone(p.expected.listings[0]!) as unknown as Record<string, unknown>;
    listing.id = 'listing-broken';
    listing.providerId = 'missing-provider';
    const restrictedMarker = 'RESTRICTED_SCORE_MARKER_998877';
    const score = structuredClone(p.expected.scores[0]!) as unknown as Record<string, unknown>;
    score.id = 'score-broken';
    score.modelId = 'model-a';
    score.evidenceIds = ['evidence-model-a'];
    score.value = restrictedMarker;
    const result = await proposeManualImport(
      p.baseline,
      JSON.stringify({
        providers: p.expected.providers,
        listings: [listing],
        scores: [score],
      }),
    );
    expect(result.status).toBe('failed');
    expect(result.changes).toEqual([]);
    expect(result.reason).toContain('providerId');
    expect(JSON.stringify(result)).not.toContain(restrictedMarker);
    await expect(approveImport(p.baseline, result)).rejects.toThrow();
    expect(p.baseline).toStrictEqual(pilot().baseline);
  });

  it('EV3-18: manual CSV/JSON imports and the build stay offline and exclude pending changes', async () => {
    const p = pilot();
    const marker = 'Pending EV3-18 unique marker';
    p.sections.models[0]!.name = marker;
    const sections = p.sections as unknown as Record<string, Record<string, unknown>[]>;
    const csv = recordsToCsv(sections);
    const json = JSON.stringify(p.sections);

    const fromCsv = await proposeManualImport(p.baseline, csv, { fileName: 'pilot.csv' });
    const fromJson = await proposeManualImport(p.baseline, json, { fileName: 'pilot.json' });
    expect(fromCsv.status).toBe('pending_review');
    expect(fromJson.status).toBe('pending_review');
    expect(JSON.stringify(fromCsv)).toContain(marker);
    expect(JSON.stringify(fromJson)).toContain(marker);
    expect(fetch).not.toHaveBeenCalled();

    const dir = await mkdtemp(path.join(process.cwd(), '.eval3-18-'));
    try {
      const outDir = path.join(dir, 'dist');
      const blockNetworkPath = path.join(dir, 'block-network.mjs');
      await writeFile(
        blockNetworkPath,
        "globalThis.fetch = async (...args) => { throw new Error(`Unexpected network request: ${String(args[0])}`); };\n",
        'utf8',
      );
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        NODE_OPTIONS: [
          process.env.NODE_OPTIONS,
          `--import=${pathToFileURL(blockNetworkPath).href}`,
        ].filter(Boolean).join(' '),
      };
      delete env.OPENROUTER_API_KEY;
      delete env.HF_TOKEN;
      delete env.HUGGINGFACE_API_KEY;

      const run = spawnSync(
        process.execPath,
        [path.resolve('node_modules/astro/bin/astro.mjs'), 'build', '--outDir', outDir],
        { cwd: process.cwd(), env, encoding: 'utf8', timeout: 120000 },
      );
      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);

      const entries = await readdir(outDir, { recursive: true, withFileTypes: true });
      const files = entries.filter((entry) => entry.isFile());
      const output = await Promise.all(
        files.map((entry) => readFile(path.join(entry.parentPath, entry.name), 'utf8')),
      );
      expect(output.join('\n')).not.toContain(marker);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it('EV3-12: honors Retry-After seconds and HTTP dates, bounded backoff, and retry budget', async () => {
    const p = pilot();
    const approved = p.expected;
    let clock = Date.parse(T0);
    const delays: number[] = [];
    const sleep = vi.fn(async (milliseconds: number) => {
      delays.push(milliseconds);
      clock += milliseconds;
    });
    const nowMs = () => clock;
    const okBody = {
      data: [
        {
          id: 'alpha-model-a',
          name: 'Model A',
          context_length: 200000,
          pricing: { prompt: '0.00000025', completion: '0.00000075' },
        },
      ],
    };

    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response('rate limited', { status: 429, headers: { 'Retry-After': '5' } }),
      )
      .mockResolvedValueOnce(Response.json(okBody));
    const seconds = await proposeModels(approved, {
      maxAttempts: 2,
      sleep,
      nowMs,
      now: T0,
    });
    expect(seconds.status).not.toBe('failed');
    expect(delays).toEqual([5000]);
    expect(fetch).toHaveBeenCalledTimes(2);

    delays.length = 0;
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': new Date(clock + 5000).toUTCString() },
        }),
      )
      .mockResolvedValueOnce(Response.json(okBody));
    const httpDate = await proposeModels(approved, {
      maxAttempts: 2,
      sleep,
      nowMs,
      now: T0,
    });
    expect(httpDate.status).not.toBe('failed');
    expect(delays).toEqual([5000]);

    delays.length = 0;
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('rate limited', { status: 429, headers: { 'Retry-After': 'later' } }),
    );
    const malformed = await proposeModels(approved, {
      maxAttempts: 1,
      sleep,
      nowMs,
    });
    expect(malformed.status).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(1);

    delays.length = 0;
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('rate limited', { status: 429, headers: { 'Retry-After': '60' } }),
    );
    const excessive = await proposeModels(approved, {
      maxAttempts: 3,
      sleep,
      nowMs,
    });
    expect(excessive.status).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([]);

    delays.length = 0;
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockImplementation(async () =>
      new Response('rate limited', { status: 429, headers: { 'Retry-After': 'bad' } }),
    );
    const repeated = await proposeModels(approved, {
      maxAttempts: 3,
      sleep,
      nowMs,
    });
    expect(repeated.status).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 200]);
  });

  it('EV3-04: Free and Open coverage require verified route evidence and report gaps', () => {
    const catalog = freeCatalogForCoverage();
    const report = buildCoverageReport(catalog);
    const free = report.rows.find((entry) => entry.taskId === 'coding' && entry.access === 'free');
    const open = report.rows.find((entry) => entry.taskId === 'coding' && entry.access === 'open');
    expect(free?.eligibleModelIds).toEqual(['model-a']);
    expect(open?.eligibleModelIds).toEqual([]);
    expect(open?.remainingSlots).toBe(3);
    expect(open?.exclusions.some((entry) => entry.code === 'missing_self_host_evidence')).toBe(true);
  });

  it('EV3-01: repeating an identical full catalog batch is unchanged without refreshing dates', async () => {
    const p = pilot();
    const repeated = await proposeManualImport(p.expected, JSON.stringify(p.expected));
    expect(repeated.status).toBe('unchanged');
    expect(repeated.changes).toEqual([]);
    expect(p.expected).toStrictEqual(pilot().expected);
  });

  it('EV3-13: missing benchmark key skips with zero requests; 401/403 stops once and marks never leak', async () => {
    const p = pilot();
    vi.stubEnv('OPENROUTER_API_KEY', undefined);
    const skipped = await proposeBenchmarks(p.expected, { maxAttempts: 3 });
    expect(skipped.status).toBe('skipped');
    expect(fetch).not.toHaveBeenCalled();

    const marker = 'sentinel-secret-key-12345';
    vi.stubEnv('OPENROUTER_API_KEY', marker);
    for (const status of [401, 403]) {
      vi.mocked(fetch).mockReset();
      vi.mocked(fetch).mockResolvedValueOnce(new Response('denied', { status }));
      const failed = await proposeBenchmarks(p.expected, { maxAttempts: 3 });
      expect(failed.status).toBe('failed');
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(failed)).not.toContain(marker);
      const init = vi.mocked(fetch).mock.calls[0]?.[1];
      expect(JSON.stringify(init)).toContain(marker);
    }

    // Public Models and Hugging Face requests must not receive the benchmark credential.
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              id: 'alpha-model-a',
              name: 'Model A',
              context_length: 200000,
              pricing: { prompt: '0.00000025', completion: '0.00000075' },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: 'example/model-a',
          cardData: { license: 'mit' },
          siblings: [{ rfilename: 'model.safetensors' }],
          private: false,
        }),
      );
    const models = await proposeModels(p.expected, { maxAttempts: 1 });
    expect(models.status).not.toBe('failed');
    const hf = await proposeHuggingFace(p.expected, {
      repoId: 'example/model-a',
      modelId: 'model-a',
      maxAttempts: 1,
    });
    expect(hf.status).not.toBe('failed');
    for (const call of vi.mocked(fetch).mock.calls) {
      expect(JSON.stringify(call[1])).not.toContain(marker);
    }
  });

  it('EV3-19: coverage counts A once across two Free routes, excludes B with missing variant evidence, and leaves slots empty', () => {
    const catalog = freeCatalogForCoverage();
    const report = buildCoverageReport(catalog);
    const row = report.rows.find((entry) => entry.taskId === 'coding' && entry.access === 'free');
    expect(row).toBeDefined();
    expect(row?.eligibleModelIds).toEqual(['model-a']);
    expect(row?.eligibleCount).toBe(1);
    expect(row?.topPicks).toEqual(['model-a']);
    expect(row?.remainingSlots).toBe(2);
    const bExclusion = row?.exclusions.find((entry) => entry.modelId === 'model-b');
    expect(bExclusion).toBeDefined();
    expect(bExclusion?.code).toBe('variant_unavailable');
    expect(bExclusion?.missingEvidence).toContain('variant:standard');
    expect(row?.exclusions.some((entry) => entry.modelId === 'model-a')).toBe(false);
  });

  it('EV3-20: rejects malformed manual JSON, invalid sections, records and mappings without partial proposals', async () => {
    const p = pilot();
    const cases = [
      ['broken.json', '{"models": [', /json/i],
      ['unknown.json', JSON.stringify({ widgets: [] }), /widgets/i],
      ['nonarray.json', JSON.stringify({ models: {} }), /models/i],
      ['nonobject.json', JSON.stringify({ models: ['not-an-object'] }), /models\[0\]/i],
      [
        'mapping.json',
        JSON.stringify({
          models: p.sections.models,
          mappings: [{ externalId: 42, modelId: 'model-a' }],
        }),
        /mapping/i,
      ],
    ] as const;

    for (const [name, text, pattern] of cases) {
      const result = await proposeManualImport(p.baseline, text, { fileName: name });
      expect(result.status, name).toBe('failed');
      expect(result.changes, name).toEqual([]);
      expect(`${result.reason} ${JSON.stringify(result.issues ?? [])}`, name).toMatch(pattern);
    }
    expect(p.baseline).toStrictEqual(pilot().baseline);
  });

  it('EV3-20: rejects an unknown section option', async () => {
    const p = pilot();
    const unknownSection = await proposeManualImport(p.baseline, 'id\nx\n', {
      fileName: 'bogus.csv',
      format: 'csv',
      section: 'bogus' as ImportSection,
    });
    expect(unknownSection.status).toBe('failed');
    expect(unknownSection.changes).toEqual([]);
    expect(unknownSection.reason ?? '').toMatch(/section/i);
  });

  it('EV3-20: rejects malformed mapping entries', async () => {
    const p = pilot();
    const malformedMappings = [
      { externalId: 42, modelId: 'model-a' },
    ] as unknown as IdentityMapping[];
    const mapped = await proposeManualImport(p.baseline, JSON.stringify({ models: p.sections.models }), {
      fileName: 'mappings.json',
      mappings: malformedMappings,
    });
    expect(mapped.status).toBe('failed');
    expect(mapped.changes).toEqual([]);
    expect(JSON.stringify(mapped)).toMatch(/mapping/i);
  });

  it('EV3-21: rejects one record whose dual-unit price or source declarations disagree after normalization', async () => {
    const p = pilot();
    const listing = p.expected.listings[0]!;

    const dual = structuredClone(listing) as unknown as Record<string, unknown>;
    const offer = dual.offer as Record<string, unknown>;
    delete offer.inputPerMillion;
    delete offer.outputPerMillion;
    offer.inputPrice = '0.00000025';
    offer.priceUnit = 'per-token';
    offer.inputPerMillion = '0.50';
    const dualResult = await proposeManualImport(
      p.baseline,
      JSON.stringify({ listings: [dual] }),
      { fileName: 'dual.json' },
    );
    expect(dualResult.status).toBe('failed');
    expect(dualResult.changes).toEqual([]);
    expect(JSON.stringify(dualResult)).toMatch(/disagree|conflict/i);

    const mismatched = structuredClone(listing) as unknown as Record<string, unknown>;
    mismatched.sourceId = 'source-other';
    const mismatchResult = await proposeManualImport(
      p.baseline,
      JSON.stringify({ listings: [mismatched] }),
      { fileName: 'source.json' },
    );
    expect(mismatchResult.status).toBe('failed');
    expect(mismatchResult.changes).toEqual([]);
    expect(JSON.stringify(mismatchResult)).toMatch(/sourceId/);

    expect(p.baseline).toStrictEqual(pilot().baseline);
  });

  it('EV3-22: failed approval write leaves the approved catalog valid and unchanged', async () => {
    const p = pilot();
    const dir = await mkdtemp(path.join(tmpdir(), 'amc-eval3-22-'));
    const catalogPath = path.join(dir, 'catalog.json');
    const inputPath = path.join(dir, 'proposal.json');
    const previous = `${JSON.stringify(p.baseline, null, 2)}\n`;
    await writeFile(catalogPath, previous, 'utf8');
    await writeFile(inputPath, p.json, 'utf8');

    let restore: (() => Promise<void>) | undefined;
    try {
      if (process.platform === 'win32') {
        await chmod(catalogPath, 0o444);
        restore = async () => {
          await chmod(catalogPath, 0o666).catch(() => undefined);
        };
      } else {
        await chmod(dir, 0o555);
        restore = async () => {
          await chmod(dir, 0o755).catch(() => undefined);
        };
      }

      const run = spawnSync(
        process.execPath,
        [
          path.resolve('scripts/import/cli.ts'),
          'manual',
          inputPath,
          '--catalog',
          catalogPath,
          '--approve',
        ],
        { cwd: process.cwd(), encoding: 'utf8' },
      );
      expect(run.status).not.toBe(0);
      expect(await readFile(catalogPath, 'utf8')).toBe(previous);
    } finally {
      await restore?.();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('EV3-23: coverage report handles missing recipes, multiple recipe versions and expired routes', () => {
    const noRecipeInput = makeCatalog();
    noRecipeInput.recipes = [];
    noRecipeInput.release.recipeVersions = {};
    noRecipeInput.scores = [];
    const noRecipe = validateCatalog(noRecipeInput);
    if (!noRecipe.ok) throw new Error(JSON.stringify(noRecipe.issues));
    const missingReport = buildCoverageReport(noRecipe.data);
    expect(missingReport.tasksWithNoRecipe).toContain('coding');
    const missingCoding = missingReport.rows.filter((entry) => entry.taskId === 'coding');
    expect(missingCoding.map((entry) => entry.access)).toEqual(['free', 'open', 'paid']);
    expect(
      missingCoding.every(
        (entry) => entry.eligibleCount === 0 && entry.remainingSlots === 3,
      ),
    ).toBe(true);

    const versioned = structuredClone(freeCatalogForCoverage());
    const baseRecipe = versioned.recipes[0]!;
    versioned.recipes.push({
      ...structuredClone(baseRecipe),
      id: 'recipe-coding-v2',
      version: 2,
      requiredCapabilities: ['vision'],
      explanation: 'Second approved version requiring an unsupported capability.',
    });
    versioned.release.recipeVersions['recipe-coding-v2'] = 2;
    const versionValid = validateCatalog(versioned);
    if (!versionValid.ok) throw new Error(JSON.stringify(versionValid.issues));
    const versionReport = buildCoverageReport(versionValid.data);
    const versionRows = versionReport.rows.filter(
      (entry) => entry.taskId === 'coding' && entry.access === 'free',
    );
    expect(versionRows).toHaveLength(1);
    expect(versionRows[0]!.eligibleModelIds).toEqual([]);
    expect(
      versionRows[0]!.exclusions.some((entry) => entry.code === 'capability_unavailable'),
    ).toBe(true);

    const expired = structuredClone(freeCatalogForCoverage());
    for (const listing of expired.listings) {
      if (listing.billingType === 'free') listing.offer.expiresAt = T0;
    }
    const expiredValid = validateCatalog(expired);
    if (!expiredValid.ok) throw new Error(JSON.stringify(expiredValid.issues));
    const expiredReport = buildCoverageReport(expiredValid.data);
    const expiredFree = expiredReport.rows.find(
      (entry) => entry.taskId === 'coding' && entry.access === 'free',
    );
    expect(expiredFree?.eligibleModelIds).toEqual([]);
    expect(expiredFree?.exclusions.some((entry) => entry.code === 'expired_offer')).toBe(true);
  });

  it('EV3-24: resolves OpenRouter metadata only to a uniquely identified listing and rejects conflicting duplicates', async () => {
    const p = pilot();
    const shared = structuredClone(p.expected);
    shared.listings[0]!.externalProductId = 'openrouter/shared-model';
    shared.listings[1]!.externalProductId = 'openrouter/shared-model';
    const sharedValid = validateCatalog(shared);
    if (!sharedValid.ok) throw new Error(JSON.stringify(sharedValid.issues));
    const sharedCatalog = sharedValid.data;
    const sharedBefore = structuredClone(sharedCatalog);

    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: 'openrouter/shared-model',
            name: 'Shared Model',
            context_length: 256000,
          },
        ],
      }),
    );
    const unscoped = await proposeModels(sharedCatalog, { maxAttempts: 1 });
    expect(unscoped.status).toBe('unchanged');
    expect(unscoped.changes).toEqual([]);
    expect(unscoped.exclusions?.some((entry) => entry.code === 'ambiguous_listing_scope')).toBe(
      true,
    );
    expect(sharedCatalog).toStrictEqual(sharedBefore);

    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: 'openrouter/shared-model',
            name: 'Shared Model',
            context_length: 256000,
            plan: 'pro',
          },
        ],
      }),
    );
    const scoped = await proposeModels(sharedCatalog, { maxAttempts: 1 });
    expect(scoped.status).toBe('pending_review');
    expect(scoped.changes.map((entry) => entry.id)).toEqual(['listing-a2']);
    const scopedApproved = await approveImport(sharedCatalog, scoped);
    expect(scopedApproved.listings.find((entry) => entry.id === 'listing-a2')?.contextTokens).toBe(
      256000,
    );
    expect(scopedApproved.listings.find((entry) => entry.id === 'listing-a1')?.contextTokens).toBe(
      200000,
    );

    vi.mocked(fetch).mockReset();
    const single = structuredClone(p.expected);
    single.listings[0]!.externalProductId = 'openrouter/only-one';
    const singleValid = validateCatalog(single);
    if (!singleValid.ok) throw new Error(JSON.stringify(singleValid.issues));
    const singleCatalog = singleValid.data;
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: 'openrouter/only-one',
            name: 'Only One',
            context_length: 210000,
          },
          {
            id: 'openrouter/only-one',
            name: 'Only One',
            context_length: 220000,
          },
        ],
      }),
    );
    const conflicting = await proposeModels(singleCatalog, { maxAttempts: 1 });
    expect(conflicting.status).toBe('unchanged');
    expect(conflicting.changes).toEqual([]);
    expect(conflicting.exclusions?.some((entry) => entry.code === 'identity_conflict')).toBe(true);
    expect(singleCatalog.listings[0]!.contextTokens).toBe(200000);
  });

  it.each([
    ['another origin', 'https://evil.example/api/v1/models?page=2'],
    ['plain HTTP', 'http://openrouter.ai/api/v1/models?page=2'],
  ])('EV3-25: refuses a pagination next link to %s', async (_label, next) => {
    const p = pilot();
    const approved = structuredClone(p.expected);
    const entry = {
      id: 'alpha-model-a',
      name: 'Model A',
      context_length: 200000,
      pricing: { prompt: '0.00000025', completion: '0.00000075' },
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ data: [entry], next }))
      .mockResolvedValueOnce(Response.json({ data: [entry] }));

    const proposal = await proposeModels(approved, { maxAttempts: 1 });
    expect(proposal.status).toBe('failed');
    expect(vi.mocked(fetch).mock.calls.map((call) => String(call[0]))).toEqual([
      'https://openrouter.ai/api/v1/models',
    ]);
    expect(approved).toStrictEqual(p.expected);
  });

  it('EV3-25: stops on cyclic pagination and page bound without treating partial data as complete', async () => {
    const p = pilot();
    const approved = structuredClone(p.expected);
    const entry = {
      id: 'alpha-model-a',
      name: 'Model A',
      context_length: 200000,
      pricing: { prompt: '0.00000025', completion: '0.00000075' },
    };
    vi.mocked(fetch).mockImplementation(async () =>
      Response.json({ data: [entry], next: 'https://openrouter.ai/api/v1/models' }),
    );

    const proposal = await proposeModels(approved, { maxAttempts: 1, maxPages: 2 });
    expect(proposal.status).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(approved).toStrictEqual(p.expected);
  });

  it('EV3-26: rejects invalid benchmark rows individually and proposes only the valid row', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'secret-test-key');
    const p = pilot();
    const approved = structuredClone(p.expected);
    const before = structuredClone(approved);
    const validRow = {
      id: 'score-valid-1',
      modelId: 'model-a',
      benchmarkId: 'benchmark-coding',
      value: 61,
      variant: 'standard',
      evaluatedAt: '2026-01-04T00:00:00.000Z',
      sourceType: 'independent',
      publisher: 'Example Publisher',
      url: 'https://publisher.example/benchmarks/coding',
      unit: 'percent',
      protocol: 'single-turn',
    };
    const rows = [
      validRow,
      { ...validRow, id: 'score-missing-value', value: undefined },
      { ...validRow, id: 'score-nonnumeric', value: 'strong' },
      { ...validRow, id: 'score-out-of-range', value: 101 },
      { ...validRow, id: 'score-bad-protocol', protocol: 'multi-turn' },
      { ...validRow, id: 'score-bad-unit', unit: 'usd' },
      { ...validRow, id: 'score-missing-source-type', sourceType: undefined },
      { ...validRow, id: 'score-http-citation', url: 'http://publisher.example/scores' },
    ];
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: rows }));

    const proposal = await proposeBenchmarks(approved, { maxAttempts: 1 });
    expect(proposal.status).toBe('pending_review');
    expect(proposal.changes.map((entry) => entry.id).sort()).toEqual([
      'evidence-score-valid-1',
      'score-valid-1',
    ]);
    const codes = (proposal.exclusions ?? []).map((entry) => entry.code).sort();
    expect(codes).toEqual(
      [
        'incompatible_protocol',
        'invalid_result_value',
        'missing_citation',
        'missing_result_value',
        'missing_result_value',
        'missing_source_type',
        'unsupported_unit',
      ].sort(),
    );
    expect(approved).toStrictEqual(before);
  });

  it('EV3-27: reusing an existing approved score ID for another model is an identity conflict, not an update', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'secret-test-key');
    const approved = freeCatalogForCoverage();
    const before = structuredClone(approved);
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: 'score-a-coding',
            modelId: 'model-b',
            benchmarkId: 'benchmark-coding',
            value: 88,
            variant: 'standard',
            evaluatedAt: '2026-01-04T00:00:00.000Z',
            sourceType: 'independent',
            publisher: 'Example Publisher',
            url: 'https://publisher.example/scores-b',
            unit: 'percent',
            protocol: 'single-turn',
          },
        ],
      }),
    );

    const proposal = await proposeBenchmarks(approved, { maxAttempts: 1 });
    expect(proposal.changes).toEqual([]);
    expect(proposal.status).not.toBe('pending_review');
    expect(proposal.conflicts?.length ?? 0).toBeGreaterThan(0);
    expect(approved).toStrictEqual(before);
  });

  it('EV3-27: reusing an existing approved evidence ID for a new score is an identity conflict', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'secret-test-key');
    const p = pilot();
    const approved = structuredClone(p.expected);
    const before = structuredClone(approved);
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          {
            id: 'score-new-a',
            evidenceId: 'evidence-score-a',
            modelId: 'model-a',
            benchmarkId: 'benchmark-coding',
            value: 61,
            variant: 'standard',
            evaluatedAt: '2026-01-04T00:00:00.000Z',
            sourceType: 'independent',
            publisher: 'Example Publisher',
            url: 'https://publisher.example/scores-new',
            unit: 'percent',
            protocol: 'single-turn',
          },
        ],
      }),
    );

    const proposal = await proposeBenchmarks(approved, { maxAttempts: 1 });
    expect(proposal.changes).toEqual([]);
    expect(proposal.status).not.toBe('pending_review');
    expect(proposal.conflicts?.length ?? 0).toBeGreaterThan(0);
    expect(approved).toStrictEqual(before);
  });

  it('EV3-27: conflicting duplicate rows in one response propose neither value', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'secret-test-key');
    const p = pilot();
    const approved = structuredClone(p.expected);
    const row = {
      id: 'score-duplicate-1',
      modelId: 'model-a',
      benchmarkId: 'benchmark-coding',
      value: 61,
      variant: 'standard',
      evaluatedAt: '2026-01-04T00:00:00.000Z',
      sourceType: 'independent',
      publisher: 'Example Publisher',
      url: 'https://publisher.example/scores-duplicate',
      unit: 'percent',
      protocol: 'single-turn',
    };
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ data: [row, { ...row, value: 62 }] }),
    );

    const proposal = await proposeBenchmarks(approved, { maxAttempts: 1 });
    expect(proposal.status).toBe('unchanged');
    expect(proposal.changes).toEqual([]);
    expect(proposal.conflicts?.length ?? 0).toBeGreaterThan(0);
    expect(approved).toStrictEqual(p.expected);
  });

  it('EV3-28: rejects metadata for a renamed repository instead of changing the requested release', async () => {
    const p = pilot();
    const approved = structuredClone(p.expected);
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        id: 'example/renamed-model',
        cardData: { license: 'apache-2.0' },
        siblings: [{ rfilename: 'model.safetensors' }],
        private: false,
      }),
    );

    const proposal = await proposeHuggingFace(approved, {
      repoId: 'example/model-a',
      modelId: 'model-a',
      expectedLicense: 'apache-2.0',
      maxAttempts: 1,
    });
    expect(proposal.status).not.toBe('pending_review');
    expect(proposal.changes).toEqual([]);
    expect(proposal.exclusions?.length ?? 0).toBeGreaterThan(0);
    expect(JSON.stringify(proposal)).toMatch(/repository|repo|identity/i);
    expect(approved).toStrictEqual(p.expected);
  });

  it('EV3-28: flags a repository mapped to two releases instead of choosing one', async () => {
    const approved = structuredClone(freeCatalogForCoverage());
    for (const model of approved.models) {
      model.weightsUrl = 'https://huggingface.co/example/shared';
    }
    const valid = validateCatalog(approved);
    if (!valid.ok) throw new Error(JSON.stringify(valid.issues));
    const catalog = valid.data;
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        id: 'example/shared',
        cardData: { license: 'apache-2.0' },
        siblings: [{ rfilename: 'model.safetensors' }],
        private: false,
      }),
    );

    const proposal = await proposeHuggingFace(catalog, {
      repoId: 'example/shared',
      expectedLicense: 'apache-2.0',
      maxAttempts: 1,
      mappings: [
        { externalId: 'example/shared', modelId: 'model-a', verifiedAt: CHECKED_AT },
        { externalId: 'example/shared', modelId: 'model-b', verifiedAt: CHECKED_AT },
      ],
    });
    expect(proposal.status).not.toBe('pending_review');
    expect(proposal.changes).toEqual([]);
    expect(proposal.exclusions?.length ?? 0).toBeGreaterThan(0);
    expect(JSON.stringify(proposal)).toMatch(/identity|mapping|repository|repo/i);
  });

  it('EV3-28: omits updates when the card has no license and never infers commercial rights', async () => {
    const p = pilot();
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        id: 'example/model-a',
        cardData: {},
        siblings: [{ rfilename: 'model.safetensors' }],
        private: false,
      }),
    );

    const proposal = await proposeHuggingFace(structuredClone(p.expected), {
      repoId: 'example/model-a',
      modelId: 'model-a',
      expectedLicense: 'apache-2.0',
      maxAttempts: 1,
    });
    expect(proposal.status).toBe('unchanged');
    expect(proposal.changes).toEqual([]);
    expect(proposal.checks).toMatchObject({ commercialRightsInferred: false });
    expect(proposal.exclusions?.some((entry) => entry.code === 'license_missing')).toBe(true);
  });

  it('EV3-28: flags conflicting license fields or tags instead of clearing self-host checks', async () => {
    const p = pilot();
    const approved = structuredClone(p.expected);
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        id: 'example/model-a',
        cardData: { license: 'apache-2.0' },
        tags: ['license:proprietary'],
        siblings: [{ rfilename: 'model.safetensors' }],
        private: false,
      }),
    );

    const proposal = await proposeHuggingFace(approved, {
      repoId: 'example/model-a',
      modelId: 'model-a',
      expectedLicense: 'apache-2.0',
      maxAttempts: 1,
    });
    expect(proposal.status).not.toBe('pending_review');
    expect(proposal.changes).toEqual([]);
    expect(proposal.exclusions?.some((entry) => /license/i.test(`${entry.code} ${entry.reason}`))).toBe(
      true,
    );
    expect(approved).toStrictEqual(p.expected);
  });

  it('EV3-29: normalizes alias-shaped supplied mappings and applies them during identity resolution', async () => {
    const p = pilot();
    const canonicalInput = {
      models: structuredClone(p.sections.models),
      listings: [structuredClone(p.sections.listings[0]!)],
    };
    const aliasInput = structuredClone(canonicalInput);
    aliasInput.listings[0]!.modelId = 'vendor/alias';
    const canonicalMappings: IdentityMapping[] = [
      {
        externalId: 'vendor/alias',
        modelId: 'model-a',
        verifiedAt: CHECKED_AT,
        confirmed: true,
      },
    ];
    const aliasMappings = [
      {
        external_id: 'vendor/alias',
        model_id: 'model-a',
        verified_at: CHECKED_AT,
        confirmed: true,
      },
    ] as unknown as IdentityMapping[];

    const canonical = await proposeManualImport(
      p.baseline,
      JSON.stringify(canonicalInput),
      { fileName: 'canonical.json', mappings: canonicalMappings },
    );
    const aliased = await proposeManualImport(p.baseline, JSON.stringify(aliasInput), {
      fileName: 'alias.json',
      mappings: aliasMappings,
    });
    expect(canonical.status).toBe('pending_review');
    expect(aliased.status).toBe('pending_review');
    expect(aliased.changes).toEqual(canonical.changes);
    expect(aliased.flags?.some((entry) => entry.code === 'identity_pinned')).toBe(true);
    expect(await approveImport(p.baseline, aliased)).toStrictEqual(
      await approveImport(p.baseline, canonical),
    );
  });

  it('EV3-29: rejects malformed mapping files with the mapping path before manual or Hugging Face work', async () => {
    const p = pilot();
    const dir = await mkdtemp(path.join(tmpdir(), 'amc-eval3-29-'));
    try {
      const catalogPath = path.join(dir, 'catalog.json');
      const inputPath = path.join(dir, 'manual.json');
      const mappingsPath = path.join(dir, 'bad-mappings.json');
      await writeFile(catalogPath, `${JSON.stringify(p.baseline, null, 2)}\n`, 'utf8');
      await writeFile(inputPath, JSON.stringify({ models: [] }), 'utf8');
      await writeFile(
        mappingsPath,
        JSON.stringify([{ external_id: 42, model_id: 'model-a' }]),
        'utf8',
      );

      const commands = [
        ['manual', inputPath, '--catalog', catalogPath, '--mappings', mappingsPath],
        ['huggingface', 'example/model-a', '--catalog', catalogPath, '--mappings', mappingsPath],
      ];
      for (const args of commands) {
        const run = spawnSync(process.execPath, [path.resolve('scripts/import/cli.ts'), ...args], {
          cwd: process.cwd(),
          encoding: 'utf8',
        });
        expect(run.status, args.join(' ')).toBe(1);
        expect(run.stderr, args.join(' ')).toMatch(/bad-mappings\.json/);
        expect(run.stderr, args.join(' ')).toMatch(/mappings\[0\]/);
        expect(run.stdout, args.join(' ')).not.toMatch(/pending_review/);
      }
      expect(JSON.parse(await readFile(catalogPath, 'utf8'))).toStrictEqual(p.baseline);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('EV3-30: keeps an A/B/A duplicate metadata conflict sticky and removes stale flags', async () => {
    const p = pilot();
    const single = structuredClone(p.expected);
    single.listings[0]!.externalProductId = 'openrouter/only-one';
    const singleValid = validateCatalog(single);
    if (!singleValid.ok) throw new Error(JSON.stringify(singleValid.issues));
    const approved = singleValid.data;
    const before = structuredClone(approved);
    const first = {
      id: 'openrouter/only-one',
      name: 'Only One',
      context_length: 210000,
      pricing: { prompt: '0.000001', completion: '0.000003' },
    };
    const conflicting = {
      id: 'openrouter/only-one',
      name: 'Only One',
      context_length: 220000,
      pricing: { prompt: '0.000001', completion: '0.000003' },
    };
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ data: [first, conflicting, first] }),
    );

    const proposal = await proposeModels(approved, { maxAttempts: 1 });
    expect(proposal.status).toBe('unchanged');
    expect(proposal.changes).toEqual([]);
    expect(proposal.exclusions?.some((entry) => entry.code === 'identity_conflict')).toBe(true);
    expect(
      (proposal.flags ?? []).filter(
        (flag) => flag.section === 'listings' && flag.id === 'listing-a1',
      ),
    ).toEqual([]);
    expect(approved).toStrictEqual(before);
    expect(approved.listings[0]!.contextTokens).toBe(200000);
  });

  it('EV7-26: import commands and approved writes accept history- and export-restricted sources', async () => {
    const p = pilot();
    for (const denied of ['history', 'export'] as const) {
      const dir = await mkdtemp(path.join(tmpdir(), `amc-rights-${denied}-`));
      try {
        const catalog = structuredClone(p.expected);
        const restricted = catalog.sources.find((source) => source.id === 'source-owner')!;
        restricted.permissions[denied] = false;
        expect(validateCatalog(catalog).ok).toBe(false);
        const filtered = validateCatalog(catalog, { filterPublicationRights: true });
        if (!filtered.ok) throw new Error(JSON.stringify(filtered.issues));

        const catalogPath = path.join(dir, 'catalog.json');
        const inputPath = path.join(dir, 'update.json');
        await writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
        const changed = structuredClone(catalog.listings[0]!);
        changed.mainLimit = `Updated for ${denied}`;
        await writeFile(inputPath, JSON.stringify({ listings: [changed] }), 'utf8');

        const coverage = spawnSync(
          process.execPath,
          [path.resolve('scripts/import/cli.ts'), 'coverage', '--catalog', catalogPath],
          { cwd: process.cwd(), encoding: 'utf8' },
        );
        expect(coverage.status, coverage.stderr).toBe(0);
        expect(JSON.parse(coverage.stdout)).toBeTruthy();

        const write = spawnSync(
          process.execPath,
          [path.resolve('scripts/import/cli.ts'), 'manual', inputPath, '--catalog', catalogPath, '--approve'],
          { cwd: process.cwd(), encoding: 'utf8' },
        );
        expect(write.status, write.stderr).toBe(0);
        const saved = JSON.parse(await readFile(catalogPath, 'utf8')) as Catalog;
        expect(saved.listings[0]?.mainLimit).toBe(`Updated for ${denied}`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
});
