import { expect, it } from 'vitest';
import { buildHomeIndex } from '../../src/build/home-index';
import { validateCatalog } from '../../src/domain/catalog';
import { recommendCatalog } from '../../src/domain/recommendation';
import { isoAtOffset, makeP4Catalog, P4_T0_MS, type P4ListingSpec } from '../fixtures/phase-4/catalog';

// Independent F1 oracle: reference order, then the complete Free/Open/Paid orders.
const cases = [
  ['writing-resume', 'EBCAD', 'ECAD', 'ECA', 'EBCAD'],
  ['coding', 'ABCDE', 'ACDE', 'ACE', 'ABCDE'],
  ['reasoning-study', 'BDECA', 'DECA', 'ECA', 'BDECA'],
  ['chat', 'DABEC', 'DAEC', 'AEC', 'DABEC'],
  ['vision', 'CBDEA', 'CDEA', 'CEA', 'CBDEA'],
] as const;

function f1() {
  let offset = 0;
  function route(id: string, options: Partial<P4ListingSpec> = {}): P4ListingSpec {
    return { id, providerId: `host-${id}`, capabilities: ['vision'], mainLimit: `Limit ${id}`,
      offer: { verifiedAt: isoAtOffset(--offset) }, ...options };
  }
  const catalog = makeP4Catalog({
    recipes: cases.map(([taskId]) => ({ taskId, variants: ['standard', 'max'],
      requiredCapabilities: taskId === 'vision' ? ['vision'] : [] })),
    models: [...'ABCDE'].map((id) => {
      const variant = id === 'B' ? 'max' : 'standard';
      const listings = [route(`${id}1`)];
      if (id === 'A') listings.push(route('A2'));
      if ('ACE'.includes(id)) listings.push(route(`${id}-local`, {
        accessMethod: 'local', setupSteps: [`Set up ${id}`],
      }));
      listings.push(route(`${id}-api`, { billingType: 'paid', supportedVariants: [variant] }));
      return { id, supportedVariants: ['standard', 'max'], listings,
        weightsUrl: `https://weights.example/${id}`, licenseName: 'Synthetic license',
        licenseUrl: `https://license.example/${id}`, licenseCategory: 'permissive' as const,
        selfHostDifficulty: 'moderate' as const,
        scores: cases.map(([taskId, order]) => ({ evaluationId: `eval-${taskId}`,
          value: 50 - order.indexOf(id) * 10, variant })),
      };
    }),
  });
  const validation = validateCatalog(catalog, { production: false });
  if (!validation.ok) throw new Error(JSON.stringify(validation.issues));
  return validation.data;
}

it('EV4-09/35: all 15 ranked coverage rows, picks, reserves and route IDs match F1', () => {
  const catalog = f1();
  const index = buildHomeIndex(catalog);
  const { coverage, tasks } = recommendCatalog(catalog, { nowMs: P4_T0_MS });
  expect(coverage.rows).toHaveLength(15);
  for (const [taskId, reference, free, open, paid] of cases) {
    expect(tasks[taskId].group.map((m) => m.modelId)).toEqual([...reference]);
    for (const access of ['free', 'open', 'paid'] as const) {
      const order = [...{ free, open, paid }[access]];
      const view = index.views[taskId][access];
      expect(view.map((m) => m.modelId)).toEqual(order);
      const row = coverage.rows.find((r) => r.taskId === taskId && r.access === access);
      expect(row).toMatchObject({ eligibleModelIds: order, topPicks: order.slice(0, 3),
        exclusions: index.exclusions[taskId][access], gap: null });
      for (const { modelId, whyId, listingIds } of view) {
        expect(index.reasons[whyId].taskFit).toBe(1 - reference.indexOf(modelId) / 4);
        expect(listingIds).toEqual(access === 'free' ? (modelId === 'A' ? ['A1', 'A2'] : [`${modelId}1`])
          : [`${modelId}-${access === 'open' ? 'local' : 'api'}`]);
      }
    }
  }
  catalog.models.reverse();
  catalog.listings.reverse();
  catalog.scores.reverse();
  expect(JSON.stringify(buildHomeIndex(catalog))).toBe(JSON.stringify(index));
  expect(recommendCatalog(catalog, { nowMs: P4_T0_MS }).coverage).toEqual(coverage);
});

it('EV4-16/17/30: independently gates action, limitation and self-host evidence', () => {
  for (const key of ['weightsUrl', 'licenseCategory', 'selfHostDifficulty'] as const) {
    const catalog = f1();
    delete catalog.models[0][key];
    const index = buildHomeIndex(catalog);
    expect(index.exclusions.coding.open.missing_self_host_evidence).toBe(1);
    expect(index.views.coding.free[0].modelId).toBe('A');
  }
  for (const defect of ['future', 'variant', 'action', 'limit', 'paid', 'retiring'] as const) {
    const catalog = f1();
    const route = catalog.listings[0];
    if (defect === 'future') route.offer.verifiedAt = isoAtOffset(1);
    if (defect === 'variant') route.supportedVariants = ['max'];
    if (defect === 'action') delete route.useUrl;
    if (defect === 'limit') route.mainLimit = ' ';
    if (defect === 'paid') route.billingType = 'paid';
    if (defect === 'retiring') route.status = 'retiring';
    const index = buildHomeIndex(catalog);
    expect(index.views.coding.free[0].listingIds).toEqual(['A2']);
    expect(index.listings.A2).toMatchObject({ limit: 'Limit A2', useUrl: 'https://provider.example/A2' });
    catalog.listings.splice(1, 1);
    const counts = buildHomeIndex(catalog).exclusions.coding.free;
    if (defect === 'action') expect(counts.route_not_actionable).toBe(1);
    if (defect === 'limit') expect(counts.limit_missing).toBe(1);
    if (defect === 'retiring') expect(counts.lifecycle_ineligible).toBe(1);
  }
  const local = f1();
  local.listings = local.listings.filter((l) => l.modelId === 'A' && l.accessMethod === 'local');
  delete local.listings[0].setupSteps;
  const index = buildHomeIndex(local);
  expect(index.views.coding.free).toEqual([]);
  expect(index.views.coding.open).toEqual([]);
  expect(index.exclusions.coding.open.route_not_actionable).toBe(1);
});

it('EV4-04/07/29: price changes do not affect a tie across the third slot', () => {
  const catalog = f1();
  for (const s of catalog.scores) if (s.modelId === 'D') s.value = 30;
  const before = buildHomeIndex(catalog);
  const price = catalog.listings.find((l) => l.id === 'D-api');
  if (!price) throw new Error('missing paid listing');
  price.offer.inputPerMillion = '0';
  catalog.models.reverse();
  const index = buildHomeIndex(catalog);
  expect(index.views).toEqual(before.views);
  expect(index.reasons).toEqual(before.reasons);
  const paid = index.views.coding.paid;
  expect(paid.slice(0, 3).map((m) => m.modelId)).toEqual(['A', 'B', 'C']);
  expect(paid[3].modelId).toBe('D');
  expect(paid.slice(2, 4).every((m) => index.reasons[m.whyId].tied)).toBe(true);
});
