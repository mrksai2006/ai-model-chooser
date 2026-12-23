import { expect, test, vi } from 'vitest';

import { buildExports } from '../../src/build/exports.ts';
import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import {
  buildHistoryView,
  buildSnapshot,
  compareSnapshots,
  utcWeekStart,
  validateSnapshot,
  validateSnapshotSet,
  type Snapshot,
} from '../../src/domain/snapshot.ts';
import {
  OWNER_ATTRIBUTION,
  P7_EVAL_DATE,
  P7_SKIPPED_WEEK,
  P7_SKIPPED_WEEK_START,
  P7_WEEK1,
  P7_WEEK1_MIDWEEK,
  P7_WEEK1_START,
  P7_WEEK2,
  P7_WEEK2_START,
  P7_WEEK3,
  P7_WEEK3_START,
  P7_WEEK4,
  P7_WEEK4_START,
  RESTRICTED_ATTRIBUTION,
  RESTRICTED_LISTING_ID,
  RESTRICTED_SCORE_ID,
  RESTRICTED_SCORE_VALUE,
  RESTRICTED_SOURCE_ID,
  addGammaModel,
  addIdentityScore,
  approvedCatalog,
  historyCatalog,
  historyRightsCatalog,
  removeListing,
  updateListing,
  updateScore,
} from '../fixtures/phase-7/catalog.ts';

// Eval-first contract for Phase 7 history (EV7-01..03, EV7-07..11, EV7-13, EV7-18, EV7-19):
// src/domain/snapshot.ts must export:
// - utcWeekStart(iso): ISO timestamp for Monday 00:00:00.000Z of the UTC week
// - buildSnapshot(catalog): permitted facts plus week/release/schema/asOf/sources/gaps
// - validateSnapshot(value), validateSnapshotSet(values): ok/data or ok/ issues
// - compareSnapshots(previous, current, currentCatalog?): HistoryView
// - buildHistoryView(snapshots, currentCatalog?): latest-two HistoryView; throws on corrupt/duplicate input
// HistoryView = { state, previous, current, changes, gaps }
// Change = { kind: 'added'|'removed'|'changed', entity: 'model'|'listing'|'score', id,
//            fields: [{ field, before, after }], sources, dates: { previous, current } }.

function snapshotOf(input: Catalog | Snapshot): Snapshot {
  const built = 'release' in input ? buildSnapshot(input) : input;
  const checked = validateSnapshot(built);
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  return checked.data;
}

function withTimezone<T>(timezone: string, run: () => T): T {
  const previous = process.env.TZ;
  process.env.TZ = timezone;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

const SECRETS = [
  RESTRICTED_LISTING_ID,
  RESTRICTED_SCORE_ID,
  String(RESTRICTED_SCORE_VALUE),
  RESTRICTED_SOURCE_ID,
  RESTRICTED_ATTRIBUTION,
] as const;

test('EV7-01/EC-34: fewer than two distinct weeks or unchanged facts show no changes; reruns are byte-stable', () => {
  const first = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  const rerun = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  expect(JSON.stringify(rerun)).toBe(JSON.stringify(first));

  expect(buildHistoryView([])).toMatchObject({
    state: 'no-changes', previous: null, current: null, changes: [],
  });
  const one = buildHistoryView([first]);
  expect(one).toMatchObject({
    state: 'no-changes',
    previous: null,
    current: { week: P7_WEEK1_START, releaseId: 'release-week-1', asOf: P7_WEEK1 },
    changes: [],
  });

  const next = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2'))));
  const unchanged = buildHistoryView([first, next]);
  expect(unchanged.state).toBe('no-changes');
  expect(unchanged.changes).toEqual([]);
  expect(unchanged.previous).toMatchObject({
    week: P7_WEEK1_START, releaseId: 'release-week-1', asOf: P7_WEEK1,
  });
  expect(unchanged.current).toMatchObject({
    week: P7_WEEK2_START, releaseId: 'release-week-2', asOf: P7_WEEK2,
  });
});

test('EV7-08/EC-132: UTC week boundaries ignore local timezones, run time, file order, and skipped weeks', () => {
  const boundaries: Array<[input: string, expected: string]> = [
    ['2026-01-04T23:59:59.999Z', '2025-12-29T00:00:00.000Z'],
    ['2026-01-05T00:00:00.000Z', '2026-01-05T00:00:00.000Z'],
    ['2026-01-11T23:59:59.999Z', '2026-01-05T00:00:00.000Z'],
    ['2026-01-12T00:00:00.000Z', '2026-01-12T00:00:00.000Z'],
  ];
  for (const timezone of ['UTC', 'Asia/Kolkata', 'America/Los_Angeles']) {
    withTimezone(timezone, () => {
      for (const [input, expected] of boundaries) expect(utcWeekStart(input)).toBe(expected);
    });
  }

  vi.useFakeTimers();
  try {
    const catalog = approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'));
    vi.setSystemTime(new Date('2030-06-01T00:00:00.000Z'));
    const delayed = buildSnapshot(catalog);
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
    const repeated = buildSnapshot(catalog);
    expect(JSON.stringify(repeated)).toBe(JSON.stringify(delayed));
    expect(delayed.week).toBe(P7_WEEK1_START);
    expect(delayed.asOf).toBe(P7_WEEK1);
  } finally {
    vi.useRealTimers();
  }

  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  const week2 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2'))));
  const skipped = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_SKIPPED_WEEK, 'release-skip'))));
  const view = buildHistoryView([skipped, week1, week2]);
  expect(view.previous).toMatchObject({
    week: P7_WEEK2_START, releaseId: 'release-week-2', asOf: P7_WEEK2,
  });
  expect(view.current).toMatchObject({
    week: P7_SKIPPED_WEEK_START, releaseId: 'release-skip', asOf: P7_SKIPPED_WEEK,
  });
  expect(JSON.stringify(view)).not.toContain(P7_WEEK3_START);
});

test('EV7-09/EC-133: midweek correction keeps the existing week snapshot and next week compares against it', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  const originalBytes = JSON.stringify(week1);

  const corrected = snapshotOf(buildSnapshot(updateListing(
    approvedCatalog(historyCatalog(P7_WEEK1_MIDWEEK, 'release-week-1-corrected')),
    'alpha-paid',
    (listing) => {
      listing.offer.inputPerMillion = '0.40';
      listing.offer.outputPerMillion = '0.90';
    },
  )));
  expect(corrected.week).toBe(P7_WEEK1_START);
  expect(corrected.releaseId).toBe('release-week-1-corrected');
  expect(JSON.stringify(week1)).toBe(originalBytes);

  const duplicateSet = validateSnapshotSet([week1, corrected]);
  expect(duplicateSet.ok).toBe(false);
  if (!duplicateSet.ok) {
    expect(duplicateSet.issues.some((issue) => /duplicate/i.test(issue.message)
      && /week/i.test(issue.message))).toBe(true);
  }
  expect(() => buildHistoryView([week1, corrected])).toThrow(/duplicate/i);

  const next = snapshotOf(buildSnapshot(updateListing(
    approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2')),
    'alpha-paid',
    (listing) => {
      listing.offer.inputPerMillion = '0.40';
      listing.offer.outputPerMillion = '0.90';
    },
  )));
  const view = buildHistoryView([week1, next]);
  expect(view.previous?.releaseId).toBe('release-week-1');
  expect(view.current?.releaseId).toBe('release-week-2');
  const change = view.changes.find((item) => item.entity === 'listing' && item.id === 'alpha-paid');
  expect(change).toMatchObject({ kind: 'changed' });
  expect(change?.fields).toEqual(expect.arrayContaining([
    { field: 'offer.inputPerMillion', before: '0.25', after: '0.40' },
    { field: 'offer.outputPerMillion', before: '0.75', after: '0.90' },
  ]));
  expect(change?.dates).toEqual({ previous: P7_WEEK1, current: P7_WEEK2 });
  expect(change?.sources).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: 'source-owner',
      publisher: 'Owner Lab',
      url: 'https://source-owner.example',
      termsUrl: 'https://source-owner.example/terms',
      attribution: OWNER_ATTRIBUTION,
    }),
  ]));

  const recheck = snapshotOf(buildSnapshot(updateListing(
    approvedCatalog(historyCatalog(P7_WEEK3, 'release-week-3')),
    'alpha-paid',
    (listing) => {
      listing.offer.inputPerMillion = '0.40';
      listing.offer.outputPerMillion = '0.90';
    },
  )));
  const recheckView = buildHistoryView([next, recheck]);
  expect(recheckView.state).toBe('no-changes');
  expect(recheckView.changes).toEqual([]);
});

test('EV7-02/EC-35: skipped-week diff reports actual dates, value change and removal, ignoring check-date refreshes', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  let skippedCatalog = approvedCatalog(historyCatalog(P7_SKIPPED_WEEK, 'release-skip'));
  skippedCatalog = updateListing(skippedCatalog, 'alpha-paid', (listing) => {
    listing.offer.inputPerMillion = '0.40';
  });
  skippedCatalog = removeListing(skippedCatalog, 'beta-free');
  const skipped = snapshotOf(buildSnapshot(skippedCatalog));

  const view = buildHistoryView([skipped, week1]);
  expect(view.previous).toMatchObject({
    week: P7_WEEK1_START, releaseId: 'release-week-1', asOf: P7_WEEK1,
  });
  expect(view.current).toMatchObject({
    week: P7_SKIPPED_WEEK_START, releaseId: 'release-skip', asOf: P7_SKIPPED_WEEK,
  });
  expect(view.changes.map((change) => `${change.kind}:${change.entity}:${change.id}`).sort())
    .toEqual(['changed:listing:alpha-paid', 'removed:listing:beta-free']);

  const price = view.changes.find((change) => change.id === 'alpha-paid');
  expect(price?.fields).toEqual([
    { field: 'offer.inputPerMillion', before: '0.25', after: '0.40' },
  ]);
  expect(price?.dates).toEqual({ previous: P7_WEEK1, current: P7_SKIPPED_WEEK });
  expect(price?.sources).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'source-owner', attribution: OWNER_ATTRIBUTION }),
  ]));

  const removed = view.changes.find((change) => change.id === 'beta-free');
  expect(removed).toMatchObject({ kind: 'removed', entity: 'listing' });
  expect(removed?.dates).toEqual({ previous: P7_WEEK1, current: null });
  expect(removed?.sources).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'source-owner', attribution: OWNER_ATTRIBUTION }),
  ]));

  expect(view.changes.some((change) => change.id === 'alpha-free')).toBe(false);
  expect(JSON.stringify(view)).not.toContain(P7_WEEK3_START);
});

test('EV7-02: a missing listing without a dated removal citation is not a verified ending', () => {
  const first = buildSnapshot(approvedCatalog(historyCatalog()));
  const partial = approvedCatalog(historyCatalog(P7_WEEK2, 'partial'));
  partial.listings = partial.listings.filter(item => item.id !== 'beta-free');
  expect(compareSnapshots(first, buildSnapshot(partial)).changes).toEqual([]);

  const verified = removeListing(approvedCatalog(historyCatalog(P7_WEEK2, 'verified')), 'beta-free');
  const view = compareSnapshots(first, buildSnapshot(verified));
  expect(view.changes).toHaveLength(1);
  expect(view.changes[0]).toMatchObject({
    kind: 'removed', id: 'beta-free',
    citations: expect.arrayContaining([expect.objectContaining({
      url: 'https://evidence.example/ended/beta-free', observedAt: P7_WEEK2,
    })]),
  });
});

test('EV7-21: compare exact decimal prices without counting formatting changes', () => {
  const first = snapshotOf(approvedCatalog(historyCatalog()));
  function comparePrice(input: string) {
    const next = updateListing(approvedCatalog(historyCatalog(P7_WEEK2, 'next')), 'alpha-paid', listing => {
      listing.offer.inputPerMillion = input;
      listing.offer.outputPerMillion = '0.7500';
    });
    expect(validateCatalog(next).ok).toBe(true);
    return compareSnapshots(first, snapshotOf(next), next);
  }
  expect(comparePrice('0.250')).toMatchObject({ state: 'no-changes', changes: [] });
  for (const after of ['0.26', '0.25000000000000000001']) {
    expect(comparePrice(after).changes).toMatchObject([{
      id: 'alpha-paid', fields: [{ field: 'offer.inputPerMillion', before: '0.25', after }],
    }]);
  }
});

test('EV7-22: a missing score needs a fresh withdrawal citation for that observation', () => {
  const first = snapshotOf(approvedCatalog(historyCatalog()));
  const next = approvedCatalog(historyCatalog(P7_WEEK2, 'partial'));
  const omitted = next.scores.find(score => score.id === 'score-alpha');
  if (!omitted) throw new Error('Missing score-alpha fixture');
  next.scores = next.scores.filter(score => score !== omitted);
  next.evidence = next.evidence.filter(item => !omitted.evidenceIds.includes(item.id));
  const changes = () => compareSnapshots(first, snapshotOf(next), next).changes;
  expect(validateCatalog(next).ok).toBe(true);
  expect(changes()).toEqual([]);
  const withdrawal = {
    id: 'withdrawal', sourceId: 'source-owner', scope: 'score:score-alpha',
    fields: ['removed'], observedAt: P7_WEEK1, url: 'https://evidence.example/withdrawal',
  };
  next.evidence.push(withdrawal);
  expect(changes()).toEqual([]);
  withdrawal.observedAt = P7_WEEK2;
  expect(changes()).toMatchObject([{
    kind: 'removed', entity: 'score', id: 'score-alpha', citations: expect.arrayContaining([withdrawal]),
  }]);
  expect(Object.values(buildExports(next).files).join('')).not.toContain(withdrawal.url);
});

test('EV7-23: listing confirmation must match scope, field and (previous, current] cutoffs', () => {
  const first = snapshotOf(approvedCatalog(historyCatalog()));
  const next = removeListing(approvedCatalog(historyCatalog(P7_WEEK2, 'ended')), 'beta-free');
  const evidence = next.evidence.find(item => item.id === 'ended-beta-free');
  if (!evidence) throw new Error('Missing ending fixture');
  const changes = () => compareSnapshots(first, snapshotOf(next), next).changes;
  expect(changes()).toMatchObject([{
    id: 'beta-free', kind: 'removed', citations: expect.arrayContaining([evidence]),
  }]);
  expect(Object.values(buildExports(next).files).join('')).not.toContain(evidence.id);
  const valid = { ...evidence };
  for (const invalid of [{ scope: 'listing:alpha-free' }, { fields: ['limits'] }, { observedAt: P7_WEEK1 }]) {
    Object.assign(evidence, valid, invalid);
    expect(changes()).toEqual([]);
  }
  evidence.observedAt = new Date(Date.parse(P7_WEEK2) + 1).toISOString();
  expect(validateSnapshot(buildSnapshot(next))).toMatchObject({ ok: false, issues: [
    { recordId: evidence.id, path: 'evidence.observedAt' },
  ] });
});

test('EV7-03/24: a new record ID for the same unique evaluation still compares the two values', () => {
  const first = buildSnapshot(approvedCatalog(historyCatalog()));
  const next = updateScore(approvedCatalog(historyCatalog(P7_WEEK2, 'next')), 'score-alpha', item => {
    item.id = 'new-observation';
    item.value = 83;
    item.evaluatedAt = P7_WEEK2;
  });
  const view = compareSnapshots(first, buildSnapshot(next));
  expect(view.changes).toMatchObject([{
    kind: 'changed', id: 'new-observation', fields: [{ field: 'value', before: 80, after: 83 }],
    dates: { previous: P7_EVAL_DATE, current: P7_WEEK2 },
  }]);
  const concurrent = updateScore(approvedCatalog(historyCatalog(P7_WEEK2, 'two-runs')), 'score-alpha',
    score => { score.value = 83; });
  const replacement = next.scores.find(score => score.id === 'new-observation');
  if (!replacement) throw new Error('Missing observation fixture');
  concurrent.scores.push({ ...replacement, value: 89 });
  expect(compareSnapshots(first, snapshotOf(concurrent)).changes).toMatchObject([
    { kind: 'added', id: 'new-observation', fields: [{ before: null, after: 89 }] },
    { kind: 'changed', id: 'score-alpha', fields: [{ before: 80, after: 83 }] },
  ]);
});

test('EV7-03/EC-36: score deltas require matching identity and carry both source dates; new identities are separate evidence', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));

  const evaluatedAt = '2026-01-10T12:00:00.000Z';
  const matching = snapshotOf(buildSnapshot(updateScore(
    approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2')),
    'score-alpha',
    (score) => {
      score.value = 90;
      score.evaluatedAt = evaluatedAt;
    },
  )));
  const matchingView = compareSnapshots(week1, matching);
  const delta = matchingView.changes.find((change) => change.entity === 'score' && change.id === 'score-alpha');
  expect(delta).toMatchObject({
    kind: 'changed',
    fields: [{ field: 'value', before: 80, after: 90 }],
    dates: { previous: P7_EVAL_DATE, current: evaluatedAt },
  });
  expect(delta?.sources).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'source-owner', attribution: OWNER_ATTRIBUTION }),
  ]));
  expect(matchingView.changes.filter((change) => change.entity === 'listing')).toEqual([]);

  let variedCatalog = approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2'));
  variedCatalog = addIdentityScore(variedCatalog, {
    suffix: 'version', scoreId: 'score-alpha-v2', value: 91, evaluatedAt,
    benchmarkOverrides: { version: '2026.2' },
  });
  variedCatalog = addIdentityScore(variedCatalog, {
    suffix: 'protocol', scoreId: 'score-alpha-protocol', value: 92, evaluatedAt,
    benchmarkOverrides: { protocol: 'agentic' },
  });
  variedCatalog = addIdentityScore(variedCatalog, {
    suffix: 'metric', scoreId: 'score-alpha-metric', value: 93, evaluatedAt,
    benchmarkOverrides: { metric: 'pass-at-one' },
  });
  variedCatalog = addIdentityScore(variedCatalog, {
    suffix: 'effort', scoreId: 'score-alpha-high', value: 94, evaluatedAt, variant: 'high',
  });
  const varied = snapshotOf(buildSnapshot(variedCatalog));
  const variedView = compareSnapshots(week1, varied);
  const additions = variedView.changes.filter((change) => change.entity === 'score' && change.kind === 'added');
  expect(additions.map((change) => change.id).sort()).toEqual([
    'score-alpha-high', 'score-alpha-metric', 'score-alpha-protocol', 'score-alpha-v2',
  ]);
  expect(variedView.changes.some((change) => change.entity === 'score'
    && change.kind === 'changed' && change.fields.some((field) => field.field === 'value'))).toBe(false);
  expect(additions.every((change) => change.dates.current === evaluatedAt)).toBe(true);

  // A reused score ID with a changed benchmark identity is separate evidence, never a numeric delta.
  const sameIdCatalog = approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2'));
  const benchmark = sameIdCatalog.benchmarks.find((item) => item.id === 'benchmark-eval-coding');
  if (!benchmark) throw new Error('Missing coding benchmark fixture');
  benchmark.version = '2026.2';
  const sameId = snapshotOf(buildSnapshot(updateScore(sameIdCatalog, 'score-alpha', (score) => {
    score.value = 99;
    score.evaluatedAt = evaluatedAt;
  })));
  const sameIdChanges = compareSnapshots(week1, sameId).changes
    .filter((change) => change.entity === 'score' && change.id === 'score-alpha');
  expect(sameIdChanges.some((change) => change.kind === 'changed'
    && change.fields.some((field) => field.field === 'value'))).toBe(false);
  expect(sameIdChanges.map((change) => change.kind).sort()).toEqual(['added', 'removed']);
});

test('EV7-10/EC-134: additions and semantic term changes appear once; date-only control stays silent', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  let week2Catalog = approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2'));
  week2Catalog = updateListing(week2Catalog, 'alpha-free', (listing) => {
    listing.offer.freeSubtype = 'free-tier';
    listing.mainLimit = 'Five messages';
    listing.signupRequired = true;
  });
  week2Catalog = updateListing(week2Catalog, 'alpha-paid', (listing) => {
    listing.offer.currency = 'EUR';
  });
  week2Catalog = updateListing(week2Catalog, 'alpha-flex', (listing) => {
    listing.billingType = 'subscription';
    delete listing.offer.currency;
    delete listing.offer.inputPerMillion;
    delete listing.offer.outputPerMillion;
    delete listing.offer.priceCheckedAt;
    listing.offer.terms = 'USD 0.25 per month';
  });
  const evaluatedAt = '2026-01-10T12:00:00.000Z';
  week2Catalog = updateScore(week2Catalog, 'score-shared', (score) => {
    score.value = 65;
    score.evaluatedAt = evaluatedAt;
  });
  week2Catalog = addGammaModel(week2Catalog, evaluatedAt);
  const week2 = snapshotOf(buildSnapshot(week2Catalog));
  const changes = buildHistoryView([week1, week2]).changes;

  const free = changes.find((change) => change.entity === 'listing' && change.id === 'alpha-free');
  expect(free?.dates).toEqual({ previous: P7_WEEK1, current: P7_WEEK2 });
  expect(free?.fields).toEqual(expect.arrayContaining([
    { field: 'offer.freeSubtype', before: 'always-free', after: 'free-tier' },
    { field: 'mainLimit', before: 'Ten messages', after: 'Five messages' },
    { field: 'signupRequired', before: false, after: true },
  ]));

  const currency = changes.find((change) => change.entity === 'listing' && change.id === 'alpha-paid');
  expect(currency?.fields).toEqual([
    { field: 'offer.currency', before: 'USD', after: 'EUR' },
  ]);

  const billing = changes.find((change) => change.entity === 'listing' && change.id === 'alpha-flex');
  expect(billing?.fields).toEqual(expect.arrayContaining([
    { field: 'billingType', before: 'paid', after: 'subscription' },
    { field: 'offer.terms', before: null, after: 'USD 0.25 per month' },
  ]));
  expect(billing?.fields.some((field) => /delta/i.test(field.field))).toBe(false);

  expect(changes.filter((change) => change.kind === 'added'
    && change.entity === 'model' && change.id === 'gamma')).toHaveLength(1);
  expect(changes.filter((change) => change.kind === 'added'
    && change.entity === 'listing' && change.id === 'gamma-free')).toHaveLength(1);
  expect(changes.filter((change) => change.kind === 'added'
    && change.entity === 'score' && change.id === 'score-gamma')).toHaveLength(1);

  const sharedScore = changes.filter((change) => change.entity === 'score' && change.id === 'score-shared');
  expect(sharedScore).toHaveLength(1);
  expect(sharedScore[0]).toMatchObject({
    kind: 'changed',
    fields: [{ field: 'value', before: 55, after: 65 }],
    dates: { previous: P7_EVAL_DATE, current: evaluatedAt },
  });

  expect(changes.some((change) => change.id === 'beta-free')).toBe(false);
  for (const change of changes) {
    for (const field of change.fields) {
      expect(field.field).not.toMatch(/verifiedAt|reviewBy|priceCheckedAt|evaluatedAt/);
    }
  }
});

test('EV7-07/EC-131: history rights are independent and withdrawal cannot resurrect hidden facts', () => {
  const restricted = snapshotOf(buildSnapshot(
    historyRightsCatalog(P7_WEEK1, 'release-history-restricted', false),
  ));
  const serialized = JSON.stringify(restricted);
  for (const secret of SECRETS) expect(serialized).not.toContain(secret);
  expect(restricted.models.some((model) => model.id === 'alpha')).toBe(true);
  expect(restricted.listings.map((listing) => listing.id)).toEqual(
    expect.arrayContaining(['alpha-free', 'control-free']),
  );
  expect(restricted.listings.map((listing) => listing.id)).not.toContain(RESTRICTED_LISTING_ID);
  expect(restricted.scores.map((score) => score.id)).toContain('score-alpha');
  expect(restricted.scores.map((score) => score.id)).not.toContain(RESTRICTED_SCORE_ID);
  expect(restricted.sources.map((source) => source.id)).toEqual(['source-owner']);
  expect(restricted.sources[0]).toMatchObject({
    id: 'source-owner',
    publisher: 'Owner Lab',
    url: 'https://source-owner.example',
    termsUrl: 'https://source-owner.example/terms',
    attribution: OWNER_ATTRIBUTION,
  });
  expect(restricted.gaps.length).toBeGreaterThan(0);
  for (const gap of restricted.gaps) for (const secret of SECRETS) expect(gap).not.toContain(secret);

  const before = snapshotOf(buildSnapshot(historyRightsCatalog(P7_WEEK1, 'release-before-withdraw', true)));
  expect(JSON.stringify(before)).toContain(RESTRICTED_LISTING_ID);
  const withdrawalCatalog = historyRightsCatalog(P7_WEEK2, 'release-after-withdraw', false);
  const after = snapshotOf(buildSnapshot(withdrawalCatalog));
  const view = buildHistoryView([after, before], withdrawalCatalog);
  const output = JSON.stringify({ after, view });
  for (const secret of SECRETS) expect(output).not.toContain(secret);
  expect(view.gaps.length).toBeGreaterThan(0);
  expect(view.changes).toEqual([]);

  const rollback = buildHistoryView([before], withdrawalCatalog);
  for (const secret of SECRETS) expect(JSON.stringify(rollback)).not.toContain(secret);
});

test('EV7-07/25: a rights gap is not a removal when comparing frozen weeks without a catalog', () => {
  const before = buildSnapshot(historyRightsCatalog(P7_WEEK1, 'before', true));
  const after = buildSnapshot(updateListing(historyRightsCatalog(P7_WEEK2, 'after', false),
    'control-free', listing => { listing.mainLimit = 'Five messages'; }));

  const view = compareSnapshots(before, after);
  expect(view.changes.map(change => change.id)).toEqual(['control-free']);
  expect(view.gaps.length).toBeGreaterThan(0);
  for (const secret of SECRETS) expect(JSON.stringify(view)).not.toContain(secret);
});

test('EV7-26: history and export grants filter independently; public storage is mandatory', () => {
  for (const denied of ['history', 'export', 'publicStorage'] as const) {
    const catalog = approvedCatalog(historyCatalog());
    catalog.sources[0].permissions[denied] = false;
    const result = validateCatalog(catalog, { filterPublicationRights: true });
    if (denied === 'publicStorage') {
      expect(result).toMatchObject({ ok: false, issues: expect.arrayContaining([
        expect.objectContaining({ path: 'sources[source-owner].permissions.publicStorage' }),
      ]) });
      continue;
    }
    expect(result.ok).toBe(true);
    const outputs = { history: snapshotOf(catalog), export: JSON.parse(buildExports(catalog).files['catalog.json']) };
    for (const [use, data] of Object.entries(outputs)) {
      expect([data.models.length, data.listings.length, data.scores.length])
        .toEqual(use === denied ? [0, 0, 0] : [3, 6, 3]);
    }
  }
});

test('EV7-11/EC-135: corrupt, duplicate, dangling, and cross-schema snapshots are checked before comparison', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-schema-11'), '1.1.0')));

  const badVersion = validateSnapshot({ ...week1, schemaVersion: '9.9.9' });
  expect(badVersion.ok).toBe(false);
  if (!badVersion.ok) {
    expect(badVersion.issues.some((issue) => issue.path.includes('schemaVersion'))).toBe(true);
  }
  expect(validateSnapshot({}).ok).toBe(false);

  const oldStatus = structuredClone(week1);
  oldStatus.schemaVersion = '1.0.0';
  oldStatus.listings[0]!.status = 'beta';
  expect(validateSnapshot(oldStatus)).toMatchObject({ ok: false, issues: expect.arrayContaining([
    expect.objectContaining({
      recordId: oldStatus.listings[0]!.id,
      path: expect.stringContaining('status'),
    }),
  ]) });
  const oldContext = structuredClone(week1);
  oldContext.listings[0]!.contextTokens = null;
  expect(validateSnapshot(oldContext)).toMatchObject({ ok: false, issues: expect.arrayContaining([
    expect.objectContaining({
      recordId: oldContext.listings[0]!.id,
      path: expect.stringContaining('contextTokens'),
    }),
  ]) });

  const future = structuredClone(week1);
  future.evidence[0].observedAt = P7_WEEK2;
  expect(validateSnapshot(future)).toMatchObject({ ok: false, issues: expect.arrayContaining([
    expect.objectContaining({ recordId: future.evidence[0].id, path: expect.stringContaining('observedAt') }),
  ]) });

  const dangling = structuredClone(week1);
  const listing = dangling.listings[0];
  if (!listing) throw new Error('Missing snapshot listing');
  listing.evidenceIds = ['missing-evidence'];
  const danglingResult = validateSnapshot(dangling);
  expect(danglingResult.ok).toBe(false);
  if (!danglingResult.ok) {
    expect(danglingResult.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ recordId: listing.id }),
    ]));
  }

  const duplicate = structuredClone(week1);
  duplicate.releaseId = 'release-rerun-same-week';
  const duplicateSet = validateSnapshotSet([week1, duplicate]);
  expect(duplicateSet.ok).toBe(false);
  if (!duplicateSet.ok) {
    expect(duplicateSet.issues.some((issue) => /duplicate/i.test(issue.message)
      && /week/i.test(issue.message))).toBe(true);
  }
  expect(() => buildHistoryView([week1, duplicate])).toThrow(/duplicate/i);

  const week2Catalog = approvedCatalog(historyCatalog(P7_WEEK2, 'release-schema-12'), '1.2.0');
  for (const model of week2Catalog.models) model.lastSubstantiveAt = P7_WEEK1;
  const next = snapshotOf(buildSnapshot(week2Catalog));
  expect(validateSnapshot(week1).ok).toBe(true);
  expect(validateSnapshot(next).ok).toBe(true);
  expect(week1.schemaVersion).toBe('1.1.0');
  expect(next.schemaVersion).toBe('1.2.0');
  const comparison = compareSnapshots(week1, next);
  expect(comparison.state).toBe('no-changes');
  expect(comparison.changes).toEqual([]);
});

test('EV7-13/EC-137: snapshots and change entries carry exact source credit and links', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  expect(week1.sources.find((source) => source.id === 'source-owner')).toEqual(
    expect.objectContaining({
      id: 'source-owner',
      publisher: 'Owner Lab',
      url: 'https://source-owner.example',
      termsUrl: 'https://source-owner.example/terms',
      attribution: OWNER_ATTRIBUTION,
    }),
  );

  const week2 = snapshotOf(buildSnapshot(updateListing(
    approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2')),
    'alpha-paid',
    (listing) => { listing.offer.inputPerMillion = '0.40'; },
  )));
  expect(JSON.stringify(week2)).toContain(OWNER_ATTRIBUTION);
  const change = compareSnapshots(week1, week2).changes.find((item) => item.id === 'alpha-paid');
  expect(change?.sources).toEqual(expect.arrayContaining([
    expect.objectContaining({
      id: 'source-owner',
      publisher: 'Owner Lab',
      url: 'https://source-owner.example',
      termsUrl: 'https://source-owner.example/terms',
      attribution: OWNER_ATTRIBUTION,
    }),
  ]));
});

test('EV7-18/EC-34/EC-132/EC-133: later weeks retain every earlier snapshot and compare only the latest two', () => {
  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  const week2 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2'))));
  const week3 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK3, 'release-week-3'))));
  const week4 = snapshotOf(buildSnapshot(updateListing(
    approvedCatalog(historyCatalog(P7_WEEK4, 'release-week-4')),
    'alpha-paid',
    (listing) => { listing.offer.inputPerMillion = '0.40'; },
  )));

  const snapshots = [week4, week2, week1, week3];
  const retained = new Map(snapshots.map((snapshot) => [snapshot.week, JSON.stringify(snapshot)]));
  expect(validateSnapshotSet(snapshots).ok).toBe(true);

  const view = buildHistoryView(snapshots);
  expect(view.previous).toMatchObject({
    week: P7_WEEK3_START, releaseId: 'release-week-3', asOf: P7_WEEK3,
  });
  expect(view.current).toMatchObject({
    week: P7_WEEK4_START, releaseId: 'release-week-4', asOf: P7_WEEK4,
  });
  expect(view.changes.map((change) => `${change.kind}:${change.entity}:${change.id}`))
    .toEqual(['changed:listing:alpha-paid']);
  for (const snapshot of snapshots) {
    expect(JSON.stringify(snapshot), snapshot.week).toBe(retained.get(snapshot.week));
  }
  expect(JSON.stringify(view)).not.toContain(P7_WEEK1_START);
  expect(JSON.stringify(view)).not.toContain(P7_WEEK2_START);
});

test('EV7-19/EC-21/EC-35: expiry and check-date refreshes stay silent while verified removal appears once', () => {
  const expireAlphaFree = (listing: Catalog['listings'][number]) => {
    listing.offer.verifiedAt = '2026-01-06T00:00:00.000Z';
    listing.offer.reviewBy = P7_WEEK2;
    listing.offer.expiresAt = P7_WEEK2;
    listing.offer.priceCheckedAt = P7_WEEK2;
  };

  const week1 = snapshotOf(buildSnapshot(approvedCatalog(historyCatalog(P7_WEEK1, 'release-week-1'))));
  const week2 = snapshotOf(buildSnapshot(updateListing(
    approvedCatalog(historyCatalog(P7_WEEK2, 'release-week-2')),
    'alpha-free',
    expireAlphaFree,
  )));
  const dateOnly = buildHistoryView([week1, week2]);
  expect(dateOnly.state).toBe('no-changes');
  expect(dateOnly.changes).toEqual([]);

  const week3 = snapshotOf(buildSnapshot(removeListing(
    updateListing(
      approvedCatalog(historyCatalog(P7_WEEK3, 'release-week-3')),
      'alpha-free',
      expireAlphaFree,
    ),
    'beta-free',
  )));
  const verified = buildHistoryView([week2, week3]);
  expect(verified.changes.map((change) => `${change.kind}:${change.entity}:${change.id}`))
    .toEqual(['removed:listing:beta-free']);
  expect(verified.changes[0]?.dates).toEqual({ previous: P7_WEEK2, current: null });
});
