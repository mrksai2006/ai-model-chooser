import { expect, test } from 'vitest';
import { approveImport, stageProposal } from '../../scripts/import/review.ts';
import { buildCatalogIndex } from '../../src/build/catalog-index.ts';
import { buildMethodology } from '../../src/build/methodology.ts';
import { modelDetailBuilder } from '../../src/build/model-detail.ts';
import { validateCatalog } from '../../src/domain/catalog.ts';
import {
  emptyCatalogFilters, parseCatalogFragment, serializeCatalogFragment,
} from '../../src/domain/catalog-fragment.ts';
import { licenseGroupFor, providerFreeTag, queryCatalog, type CatalogFilters } from '../../src/domain/catalog-query.ts';
import { correctionTemplate } from '../../src/domain/correction.ts';
import { isoDaysFromT0, makeP4Catalog, P4_T0, P4_T0_MS } from '../fixtures/phase-4/catalog.ts';
import { f2Catalog, HOUR } from '../fixtures/phase-5/f2.ts';
import { detailCatalog, modelName, caveat } from '../fixtures/phase-6/details.ts';

test('EV6-21: reviewed unknown context and explicit non-commercial rights survive validation', () => {
  const input = detailCatalog();
  const revised = {
    ...input, release: { ...input.release, schemaVersion: '1.2.0' },
    models: input.models.map(model => ({ ...model, licenseCategory: 'non-commercial' })),
    listings: input.listings.map(item => ({ ...item, contextTokens: null })),
  };
  const checked = validateCatalog(revised, { production: false });
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  const index = buildCatalogIndex(checked.data);
  expect(queryCatalog(index, { ...emptyCatalogFilters(), capabilities: ['long-context'] })).toEqual([]);
  expect(queryCatalog(index, { ...emptyCatalogFilters(), licenseCategories: ['non-commercial'] })
    .map(item => item.usedListingId)).toEqual(['install']);
  expect(licenseGroupFor('proprietary')).toBe('restricted');
  expect(validateCatalog({ ...revised, release: input.release }, { production: false }).ok).toBe(false);
});

test('EV6-01/02/09: each matching ID meets all the selected conditions', () => {
  const data = detailCatalog();
  for (const provider of data.providers) if (provider.id === 'hub') provider.name = 'OpenRouter';
  const index = buildCatalogIndex(data);
  const ids = (filters: Partial<CatalogFilters>) => queryCatalog(index, {
    ...emptyCatalogFilters(), ...filters,
  }).flatMap(result => result.listings.map(listing => listing.id));
  expect(ids({ freeSubtypes: ['rate-limited'], providerTags: ['openrouter'],
    trainingPolicies: ['yes'], tasks: ['coding'], ratings: ['rated'] })).toEqual(['talk']);
  expect(ids({ providerTags: ['openrouter'], trainingPolicies: ['no'] })).toEqual([]);
  expect(ids({ access: ['free', 'paid'], capabilities: ['long-context', 'vision', 'tool-calling'],
    lifecycles: ['beta'], hostings: ['cloud'], trainingPolicies: ['no'] })).toEqual(['pay']);
  expect(ids({ lifecycles: ['active'], capabilities: ['vision'] })).toEqual([]);
  expect(ids({ hostings: ['cloud'], licenseCategories: ['restricted'] })).toEqual([]);
  expect(ids({ hostings: ['self-host'], access: ['open'], capabilities: ['self-host'],
    licenseCategories: ['restricted'], difficulties: ['moderate'] })).toEqual(['install']);
  expect(ids({ difficulties: ['easy'] })).toEqual([]);
  expect(ids({ lifecycles: ['deprecated'] })).toEqual(['old']);
});

test('EV6-03/08/10/20: provider-only searches also scope the displayed and sorted offer', () => {
  const data = makeP4Catalog({ models: [{ id: 'one', listings: [
    { id: 'hidden', providerId: 'new', billingType: 'paid', contextTokens: 300_000 },
    { id: 'wanted', providerId: 'older', billingType: 'paid', contextTokens: 100_000,
      offer: { verifiedAt: isoDaysFromT0(-1), inputPerMillion: '20' } },
  ] }] });
  const index = buildCatalogIndex(data);
  for (const sort of ['name', 'verified', 'context', 'input-price'] as const) {
    const [result] = queryCatalog(index, { ...emptyCatalogFilters(), sort, search: 'OLDER' });
    expect(result.usedListingId).toBe('wanted');
    expect(result.listings.map(listing => listing.id)).toEqual(['wanted']);
  }
});

test('EV6-03/10: precise numeric order, independent components and deterministic unknowns', () => {
  const data = makeP4Catalog({ models: [
    { id: 'a', listings: [
      { id: 'costly', billingType: 'paid', offer: { inputPerMillion: '100', outputPerMillion: '0' } },
      { id: 'zero', billingType: 'paid', offer: { inputPerMillion: '0', outputPerMillion: '9' } },
    ] },
    { id: 'b', listings: [{ id: 'b1', billingType: 'paid', offer: { inputPerMillion: '9.0000000000000002' } }] },
    { id: 'c', listings: [{ id: 'c1', billingType: 'paid', offer: { inputPerMillion: '9.0000000000000001' } }] },
    { id: 'd', listings: [{ id: 'd1', billingType: 'subscription' }] },
    { id: 'e', listings: [{ id: 'e1', billingType: 'paid', offer: { outputPerMillion: '2' } }] },
  ] });
  for (const models of [data.models, [...data.models].reverse()]) {
    const index = buildCatalogIndex({ ...data, models });
    const order = (sort: CatalogFilters['sort']) => queryCatalog(index, { ...emptyCatalogFilters(), sort })
      .map(result => result.listings[0].id);
    expect(order('input-price')).toEqual(['zero', 'c1', 'b1', 'd1', 'e1']);
    expect(order('output-price')).toEqual(['costly', 'e1', 'b1', 'c1', 'd1']);
  }
});

test('EV6-04/22: round trip only recognized IDs including punctuation in provider IDs', () => {
  const provider = 'A&B=1,Case';
  const hash = serializeCatalogFragment({ search: 'secret', access: ['paid', 'free'],
    providers: [provider], capabilities: ['vision'], sort: 'context' });
  expect(hash).not.toContain('secret');
  const filters = parseCatalogFragment(`#${hash}&access=constructor&sort=constructor&q=secret&provider=gone`,
    { providerIds: [provider] });
  expect(filters).toEqual({ ...emptyCatalogFilters(), access: ['free', 'paid'], providers: [provider],
    capabilities: ['vision'], sort: 'context' });
  expect(serializeCatalogFragment(filters)).toBe(hash);
});

test('EV6-05: F2 verified sort changes at the half-open cutoff', () => {
  const index = buildCatalogIndex(f2Catalog());
  const at = (offset: number) => queryCatalog(index, {
    ...emptyCatalogFilters(), access: ['free'], sort: 'verified',
  }, P4_T0_MS + offset).map(item => item.usedListingId);
  expect(at(HOUR - 1)).toEqual(['A1', 'B1', 'C1', 'D1', 'E1']);
  expect(at(HOUR)).toEqual(['A2', 'B1', 'C1', 'D1', 'E1']);
  expect(at(2 * HOUR)).toEqual(['B1', 'C1', 'D1', 'E1']);
});

test('EV6-13: include every displayable run and enforce intermediary rights on rating', () => {
  const data = makeP4Catalog({ models: [{ id: 'raw', scores: [
    { id: 'first', evaluationId: 'eval-coding', value: 44, sourceId: 'middle' },
    { id: 'second', evaluationId: 'eval-coding', value: 61, sourceId: 'original', sourceType: 'self-reported' },
    { id: 'hidden', evaluationId: 'eval-coding', value: 90, sourceId: 'hidden' },
  ] }], sources: { original: { permissions: { ranking: false } },
    hidden: { permissions: { display: false, ranking: false } } } });
  const sources = data.sources.map(item => item.id === 'middle' ? { ...item, intermediaryOf: 'original' } : item);
  for (const scores of [data.scores, [...data.scores].reverse()]) {
    const detail = modelDetailBuilder({ ...data, scores, sources })('raw');
    expect(detail.model.rating).toBe('unrated');
    expect(detail.scores.map(score => [score.id, score.value, score.rankingStatus])).toEqual([
      ['first', 44, 'display-only'], ['second', 61, 'display-only'],
    ]);
  }
});

test('EV6-14: check dates do not replace the last substantive observation', () => {
  const data = detailCatalog();
  const later = isoDaysFromT0(2);
  const refresh = { ...data, release: { ...data.release, asOf: later },
    sources: data.sources.map(source => ({ ...source, reviewedAt: later })),
    listings: data.listings.map(item => item.id !== 'pay' ? item : { ...item, offer: {
      ...item.offer, priceCheckedAt: later, verifiedAt: later, reviewBy: isoDaysFromT0(10),
    } }),
  };
  expect(modelDetailBuilder(refresh)('featured').model.lastUpdateAt).toBe(P4_T0);
  const correction = { ...refresh,
    listings: refresh.listings.map(item => item.id !== 'pay' ? item : { ...item,
      offer: { ...item.offer, inputPerMillion: '5' } }),
    evidence: data.evidence.map(item => item.id === 'evidence-listing-pay'
      ? { ...item, observedAt: later } : item),
  };
  expect(modelDetailBuilder(correction)('featured').model.lastUpdateAt).toBe(later);
  expect(modelDetailBuilder(correction)('second').model.lastUpdateAt).toBe(P4_T0);
});

test('EV6-15: alternatives have separate task and access contexts and deduplicate routes', () => {
  const detail = modelDetailBuilder(detailCatalog())('featured');
  expect(detail.alternatives.map(({ taskId, access, entries }) =>
    [taskId, access, entries.map(entry => entry.modelId)])).toEqual([
    ['coding', 'free', []], ['coding', 'open', []], ['coding', 'paid', []],
    ['chat', 'free', ['second']], ['chat', 'open', []], ['chat', 'paid', []],
  ]);
});

test('EV6-16: use only selected recipe data; invalid and missing recipes have no weights', () => {
  const data = detailCatalog();
  const old = { ...data.recipes[0], version: 1, explanation: 'obsolete' };
  const view = buildMethodology({ ...data, recipes: [old, ...data.recipes] });
  const coding = view.tasks.find(task => task.taskId === 'coding');
  expect(coding?.methodology).toMatchObject({ recipeVersion: 2, caveat, weights: { quality: 75, speed: 25 } });
  expect(view.tasks.find(task => task.taskId === 'vision')?.gap?.code).toBe('no_approved_recipe');
  const broken = buildMethodology({ ...data, recipes: [{ ...data.recipes[0], weights: {} }] });
  expect(broken.tasks.find(task => task.taskId === 'coding')).toMatchObject({
    gap: { code: 'invalid_recipe' }, methodology: null, evaluations: [],
  });
});

test('EV6-17: only subject and two body lines survive URI decoding', () => {
  const { href } = correctionTemplate(modelName);
  expect([...new URL(href).searchParams]).toEqual([
    ['subject', `Data correction: ${modelName}`], ['body', `Model: ${modelName}\nWhat's wrong: `],
  ]);
});

test('EV6-24: free-provider tags require an exact name or recognized alias', () => {
  const names = ['OpenRouter', 'NotOpenRouter', 'Google AI Studio', 'Google AI Research'];
  expect(names.map(name => providerFreeTag(name, true)))
    .toEqual(['openrouter', 'other', 'google-ai-studio', 'other']);
  expect(providerFreeTag('  OPEN   ROUTER ', true)).toBe('openrouter');
  expect(providerFreeTag('OpenRouter', false)).toBeNull();
});

test('EV6-25: review preserves the last factual change when evidence is rechecked', async () => {
  // Exercise the actual approval boundary in memory; no file is promoted.
  const baseline = detailCatalog();
  baseline.release.schemaVersion = '1.2.0';
  delete baseline.release.fixture;
  const later = isoDaysFromT0(2);
  for (const changed of [true, false]) {
    const next = structuredClone(baseline);
    next.release.asOf = later;
    const pay = next.listings.find(item => item.id === 'pay');
    const evidence = next.evidence.find(item => item.id === 'evidence-listing-pay');
    if (!pay || !evidence) throw new Error('Missing price fixture');
    pay.offer.priceCheckedAt = pay.offer.verifiedAt = evidence.observedAt = later;
    if (changed) pay.offer.inputPerMillion = '5';
    const proposal = stageProposal({ status: 'pending_review', changes: [] }, baseline, next);
    const approved = await approveImport(baseline, proposal);
    const validated = validateCatalog(JSON.parse(JSON.stringify(approved)));
    if (!validated.ok) throw new Error(JSON.stringify(validated.issues));
    const detail = modelDetailBuilder(validated.data);
    expect(detail('featured').evidence[evidence.id].observedAt).toBe(later);
    expect(detail('second').model.lastUpdateAt).toBe(P4_T0);
    expect(detail('featured').model.lastUpdateAt).toBe(changed ? later : P4_T0);
  }
});
