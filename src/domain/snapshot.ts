import { z } from 'zod';
import { CatalogSchema, type Catalog, type Evidence, type Source, type ValidationIssue } from './catalog.ts';
import { utcMillis } from './catalog-schema.ts';
import { compareDecimals } from './price.ts';
import { permittedChain, permittedFacts, publicationChains, type PublicationChains } from './publication.ts';
import { compareStableIds } from './stable-order.ts';

const GAP = 'history_restricted';
const schema = CatalogSchema.shape;
const model = schema.models.element.pick({
  id: true, slug: true, name: true, developer: true, release: true, identityStatus: true,
  lifecycle: true, capabilities: true, taskTags: true, supportedVariants: true, evidenceIds: true,
});
// Eligibility deadlines and recheck clocks do not describe a change to the offer.
const offer = schema.listings.element.shape.offer.pick({
  sourceId: true, freeSubtype: true, terms: true, currency: true, inputPerMillion: true, outputPerMillion: true,
});
const listing = schema.listings.element.omit({
  retiresAt: true, setupSteps: true, useUrl: true,
}).extend({ offer });
const benchmark = schema.benchmarks.element.omit({ allowedRange: true, evaluationIds: true });
const score = schema.scores.element.omit({ benchmarkId: true, runId: true }).extend({ benchmark });
const snapshotSchema = schema.release.pick({ releaseId: true, asOf: true, schemaVersion: true }).extend({
  week: schema.release.shape.asOf,
  sources: schema.sources, evidence: schema.evidence, models: z.array(model), listings: z.array(listing),
  scores: z.array(score), gaps: z.array(z.literal(GAP)),
});

export type Snapshot = z.infer<typeof snapshotSchema>;
type Meta = Pick<Snapshot, 'week' | 'releaseId' | 'asOf' | 'schemaVersion'>;
type Fact = z.infer<typeof model | typeof listing | typeof score>;
type Field = { field: string; before: unknown; after: unknown };
export interface SnapshotChange {
  kind: 'added' | 'removed' | 'changed';
  entity: 'model' | 'listing' | 'score';
  id: string;
  modelId: string;
  label: string;
  fields: Field[];
  sources: Source[];
  citations: Evidence[];
  currency: { previous: string | null; current: string | null };
  sourceType?: Catalog['scores'][number]['sourceType'];
  dates: { previous: string | null; current: string | null };
}
export interface HistoryView {
  state: 'no-changes' | 'changes';
  previous: Meta | null;
  current: Meta | null;
  changes: SnapshotChange[];
  gaps: string[];
}

export function utcWeekStart(iso: string): string {
  const date = new Date(utcMillis(iso));
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  date.setUTCHours(0, 0, 0, 0);
  return date.toISOString();
}

function sortedIds(items: readonly string[]): string[] {
  return [...items].sort(compareStableIds);
}

function projectEvidence(item: Evidence) {
  return { ...item, fields: sortedIds(item.fields) };
}

function projectModel(item: Catalog['models'][number]) {
  return {
    id: item.id, slug: item.slug, name: item.name, developer: item.developer, release: item.release,
    identityStatus: item.identityStatus, lifecycle: item.lifecycle, taskTags: sortedIds(item.taskTags),
    capabilities: sortedIds(item.capabilities), supportedVariants: sortedIds(item.supportedVariants),
    evidenceIds: sortedIds(item.evidenceIds),
  };
}

function projectListing(item: Catalog['listings'][number]) {
  const { retiresAt, setupSteps, useUrl, offer, ...fields } = item;
  const { verifiedAt, reviewBy, priceCheckedAt, expiresAt, ...terms } = offer;
  return {
    ...fields, offer: terms,
    capabilities: sortedIds(fields.capabilities),
    supportedVariants: sortedIds(fields.supportedVariants),
    evidenceIds: sortedIds(fields.evidenceIds),
  };
}

function projectScore(
  item: Catalog['scores'][number],
  benchmarks: ReadonlyMap<string, Catalog['benchmarks'][number]>,
) {
  const { benchmarkId, runId, ...fields } = item;
  const entry = benchmarks.get(benchmarkId);
  if (!entry) throw new Error(`scores[${item.id}].benchmarkId: missing benchmark`);
  const { evaluationIds, allowedRange, ...definition } = entry;
  return {
    ...fields, evidenceIds: sortedIds(fields.evidenceIds),
    benchmark: { ...definition, variants: sortedIds(definition.variants) },
  };
}

/** Only reviewed, complete catalogs are inputs. Raw import results are never compared. */
export function buildSnapshot(catalog: Catalog): Snapshot {
  const { models, listings, scores, sources, evidence, omissions, benchmarks } = permittedFacts(catalog, 'history');
  const { releaseId, schemaVersion, asOf } = catalog.release;
  return snapshotSchema.parse({
    week: utcWeekStart(asOf), releaseId, schemaVersion, asOf, sources,
    evidence: evidence.map(projectEvidence),
    models: models.map(projectModel),
    listings: listings.map(projectListing),
    scores: scores.map(item => projectScore(item, benchmarks)),
    gaps: omissions.length ? [GAP] : [],
  });
}

type Validation<T> = { ok: true; data: T } | { ok: false; issues: ValidationIssue[] };

function schemaValidationIssues(value: unknown, error: z.ZodError): ValidationIssue[] {
  return error.issues.map(({ path, message }) => {
    const [section, index] = path;
    const records = value && typeof value === 'object' ? Reflect.get(value, String(section)) : null;
    const id = Array.isArray(records) && typeof index === 'number' ? records[index]?.id : null;
    return { recordId: typeof id === 'string' ? id : 'snapshot', path: path.join('.'), message };
  });
}

function schemaVersionIssues(data: Snapshot): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (data.schemaVersion === '1.0.0') {
    for (const item of data.listings) {
      if (item.status === 'beta' || item.status === 'deprecated') {
        issues.push({
          recordId: item.id,
          path: 'listings.status',
          message: `${item.status} listing status requires schema 1.1.0`,
        });
      }
    }
  }
  if (data.schemaVersion !== '1.2.0') {
    for (const item of data.listings) {
      if (item.contextTokens === null) {
        issues.push({
          recordId: item.id,
          path: 'listings.contextTokens',
          message: 'unknown context requires schema 1.2.0',
        });
      }
    }
  }
  return issues;
}

function duplicateIdIssues(data: Snapshot): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const section of ['sources', 'evidence', 'models', 'listings', 'scores'] as const) {
    const seen = new Set<string>();
    for (const { id } of data[section]) {
      if (seen.has(id)) issues.push({ recordId: id, path: `${section}.id`, message: 'duplicate ID' });
      seen.add(id);
    }
  }
  return issues;
}

function referenceIssues(data: Snapshot): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const report = (recordId: string, path: string, message: string) => {
    issues.push({ recordId, path, message });
  };
  const sources = new Map(data.sources.map(source => [source.id, source]));
  const evidence = new Set(data.evidence.map(item => item.id));
  const models = new Set(data.models.map(item => item.id));
  const cutoff = utcMillis(data.asOf);

  for (const source of data.sources) {
    if (utcMillis(source.reviewedAt) > cutoff) report(source.id, 'sources.reviewedAt', 'after snapshot asOf');
    if (!permittedChain(sources, source.id, 'history')) report(source.id, 'sources', 'invalid history source chain');
  }
  for (const item of data.evidence) {
    if (utcMillis(item.observedAt) > cutoff) report(item.id, 'evidence.observedAt', 'after snapshot asOf');
    if (!sources.has(item.sourceId)) report(item.id, 'evidence.sourceId', 'missing source');
  }
  for (const item of [...data.models, ...data.listings, ...data.scores]) {
    if (item.evidenceIds.some(id => !evidence.has(id))) report(item.id, 'evidenceIds', 'missing evidence');
    if ('modelId' in item && !models.has(item.modelId)) report(item.id, 'modelId', 'missing model');
    if ('offer' in item && !sources.has(item.offer.sourceId)) report(item.id, 'offer.sourceId', 'missing source');
    if ('benchmark' in item && !item.benchmark.variants.includes(item.variant)) {
      report(item.id, 'variant', 'missing benchmark variant');
    }
    if ('evaluatedAt' in item && utcMillis(item.evaluatedAt) > cutoff) {
      report(item.id, 'scores.evaluatedAt', 'after snapshot asOf');
    }
  }
  return issues;
}

export function validateSnapshot(value: unknown): Validation<Snapshot> {
  const parsed = snapshotSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, issues: schemaValidationIssues(value, parsed.error) };
  }
  const data = parsed.data;
  const issues: ValidationIssue[] = [];
  if (data.week !== utcWeekStart(data.asOf)) {
    issues.push({ recordId: data.releaseId, path: 'week', message: 'expected the UTC Monday of asOf' });
  }
  issues.push(...schemaVersionIssues(data), ...duplicateIdIssues(data), ...referenceIssues(data));
  return issues.length ? { ok: false, issues } : { ok: true, data };
}

export function validateSnapshotSet(values: readonly unknown[]): Validation<Snapshot[]> {
  const issues: ValidationIssue[] = [];
  const weeks = new Set<string>();
  const data: Snapshot[] = [];
  for (const [index, value] of values.entries()) {
    const result = validateSnapshot(value);
    if (!result.ok) {
      issues.push(...result.issues.map(item => ({ ...item, path: `snapshots[${index}].${item.path}` })));
      continue;
    }
    const { week } = result.data;
    if (weeks.has(week)) issues.push({ recordId: week, path: 'week', message: `duplicate snapshot week ${week}` });
    weeks.add(week);
    data.push(result.data);
  }
  return issues.length ? { ok: false, issues } : { ok: true, data };
}

function meta({ week, asOf, releaseId, schemaVersion }: Snapshot): Meta {
  return { week, asOf, releaseId, schemaVersion };
}

function evaluationKey(item: Snapshot['scores'][number]) {
  const { id, version, protocol, metric, unit, direction } = item.benchmark;
  return JSON.stringify(['score', item.modelId, id, version, protocol, metric, unit, direction,
    item.variant, item.sourceType]);
}

/** A unique evaluation can have a new observation ID. Never guess between multiple runs. */
function ambiguousEvaluations(weeks: readonly Snapshot[]) {
  const ambiguous = new Set<string>();
  for (const week of weeks) {
    const seen = new Set<string>();
    for (const item of week.scores) {
      const key = evaluationKey(item);
      if (seen.has(key)) ambiguous.add(key);
      seen.add(key);
    }
  }
  return ambiguous;
}

type IndexedFact = { fact: Fact; date: string; sources: Source[]; citations: Evidence[] };

/** Recheck every recorded publisher against current rights, including old intermediary chains. */
function createCreditResolver(sources: readonly Source[], active?: PublicationChains) {
  const byId = new Map(sources.map(source => [source.id, source]));
  const chains = publicationChains(sources, 'history');
  return (ids: readonly string[]): Source[] | null => {
    const result = new Map<string, Source>();
    for (const id of ids) {
      const chain = chains.get(id);
      if (!chain) return null;
      for (const publisher of chain) {
        const source = byId.get(publisher);
        if (!source || (active && !active.has(publisher))) return null;
        result.set(publisher, source);
      }
    }
    return [...result.values()];
  };
}

function recordKey(fact: Fact, ambiguous: ReadonlySet<string>): string {
  if ('benchmark' in fact) {
    const key = evaluationKey(fact);
    return ambiguous.has(key) ? JSON.stringify([key, fact.id]) : key;
  }
  return JSON.stringify([entityOf(fact), fact.id]);
}

function indexWeek(
  snapshot: Snapshot,
  active: PublicationChains | undefined,
  gaps: Set<string>,
  ambiguous: ReadonlySet<string>,
) {
  const evidence = new Map(snapshot.evidence.map(item => [item.id, item]));
  const records = new Map<string, IndexedFact>();
  const scoreIds = new Set<string>();
  const models = new Map<string, string>();
  const credits = createCreditResolver(snapshot.sources, active);

  for (const fact of [...snapshot.models, ...snapshot.listings, ...snapshot.scores]) {
    const citations = fact.evidenceIds.flatMap(id => evidence.get(id) ?? []);
    const ids = citations.map(item => item.sourceId);
    if ('offer' in fact) ids.push(fact.offer.sourceId);
    const publishers = credits(ids);
    if (!publishers || ('modelId' in fact && !models.has(fact.modelId))) {
      gaps.add(GAP);
      continue;
    }
    if ('name' in fact) models.set(fact.id, fact.name);
    if ('benchmark' in fact) scoreIds.add(fact.id);
    records.set(recordKey(fact, ambiguous), {
      fact,
      date: 'evaluatedAt' in fact ? fact.evaluatedAt : snapshot.asOf,
      sources: publishers,
      citations,
    });
  }
  return { records, models, credits, scoreIds };
}

function comparableFields(fact?: Fact): Record<string, unknown> {
  if (!fact) return {};
  if ('benchmark' in fact) return { value: fact.value };
  const { id, evidenceIds, ...values } = fact;
  if (!('offer' in values)) return values;
  const { offer, ...fields } = values;
  const { sourceId, ...terms } = offer;
  return { ...fields, ...Object.fromEntries(Object.entries(terms).map(([key, value]) => [`offer.${key}`, value])) };
}

function sameValue(field: string, before: unknown, after: unknown): boolean {
  if (before === after) return true;
  const price = field === 'offer.inputPerMillion' || field === 'offer.outputPerMillion';
  if (price && typeof before === 'string' && typeof after === 'string') {
    return compareDecimals(before, after) === 0;
  }
  return JSON.stringify(before) === JSON.stringify(after);
}

function diffFields(before: Record<string, unknown>, after: Record<string, unknown>): Field[] {
  const diff: Field[] = [];
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const oldValue = before[field] ?? null;
    const newValue = after[field] ?? null;
    if (!sameValue(field, oldValue, newValue)) {
      diff.push({ field, before: oldValue, after: newValue });
    }
  }
  return diff;
}

/** Validation enforces the upper cutoff. Keep the first fresh confirmation per exact scope. */
function indexRemovals(previous: Snapshot, current: Snapshot) {
  const cutoff = utcMillis(previous.asOf);
  const confirmations = new Map<string, Evidence>();
  for (const item of current.evidence) {
    if (!item.scope || !item.fields.includes('removed') || confirmations.has(item.scope)) continue;
    if (utcMillis(item.observedAt) > cutoff) confirmations.set(item.scope, item);
  }
  return confirmations;
}

function entityOf(fact: Fact): SnapshotChange['entity'] {
  if ('offer' in fact) return 'listing';
  if ('benchmark' in fact) return 'score';
  return 'model';
}

function changeLabel(fact: Fact, name: string): string {
  if ('offer' in fact) return `${name} · ${fact.plan}`;
  if ('benchmark' in fact) {
    return `${name} · ${fact.benchmark.name} ${fact.benchmark.version} · ${fact.variant} (${fact.benchmark.unit})`;
  }
  return name;
}

function changeKind(left: IndexedFact | undefined, right: IndexedFact | undefined): SnapshotChange['kind'] {
  if (!left) return 'added';
  if (!right) return 'removed';
  return 'changed';
}

function currencyOf(entry: IndexedFact | undefined): string | null {
  if (!entry || !('offer' in entry.fact)) return null;
  return entry.fact.offer.currency ?? null;
}

type WeekIndex = ReturnType<typeof indexWeek>;

function compareRecord(
  key: string,
  before: WeekIndex,
  after: WeekIndex,
  removals: ReadonlyMap<string, Evidence>,
): SnapshotChange | null {
  const left = before.records.get(key);
  const right = after.records.get(key);
  const fact = right?.fact ?? left?.fact;
  if (!fact) return null;

  const fields = diffFields(comparableFields(left?.fact), comparableFields(right?.fact));
  if (!fields.length) return null;

  const entity = entityOf(fact);
  const citations = [...(left?.citations ?? []), ...(right?.citations ?? [])];
  const sources = [...(left?.sources ?? []), ...(right?.sources ?? [])];
  // A score ID retained under a new evaluation is a replacement (remove + add).
  // All other missing records need a dated confirmation from a permitted source.
  const replaced = entity === 'score' && after.scoreIds.has(fact.id);
  if (!right && !replaced) {
    const confirmation = removals.get(`${entity}:${fact.id}`);
    if (!confirmation) return null;
    const publishers = after.credits([confirmation.sourceId]);
    if (!publishers) return null;
    citations.push(confirmation);
    sources.push(...publishers);
  }

  const modelId = 'modelId' in fact ? fact.modelId : fact.id;
  const name = after.models.get(modelId) ?? before.models.get(modelId) ?? modelId;
  return {
    kind: changeKind(left, right), entity,
    id: fact.id, modelId, label: changeLabel(fact, name), fields, citations,
    currency: { previous: currencyOf(left), current: currencyOf(right) },
    sourceType: 'sourceType' in fact ? fact.sourceType : undefined,
    sources: [...new Map(sources.map(item => [item.id, item])).values()],
    dates: { previous: left?.date ?? null, current: right?.date ?? null },
  };
}

function comparePair(previous: Snapshot, current: Snapshot, catalog?: Catalog): HistoryView {
  const gaps = new Set<string>([...previous.gaps, ...current.gaps]);
  // With a filtered week and no live catalog, only its retained publishers can
  // confirm history rights. A missing publisher cannot establish a removal.
  const active = catalog && publicationChains(catalog.sources, 'history');
  const rights = active ?? (current.gaps.length ? publicationChains(current.sources, 'history') : undefined);
  const ambiguous = ambiguousEvaluations([previous, current]);
  const before = indexWeek(previous, rights, gaps, ambiguous);
  const after = indexWeek(current, active, gaps, ambiguous);
  const removals = indexRemovals(previous, current);
  const changes: SnapshotChange[] = [];
  const keys = new Set([...before.records.keys(), ...after.records.keys()]);
  for (const key of [...keys].sort(compareStableIds)) {
    const change = compareRecord(key, before, after, removals);
    if (change) changes.push(change);
  }
  return { state: changes.length ? 'changes' : 'no-changes', previous: meta(previous), current: meta(current),
    changes, gaps: [...gaps] };
}

export function buildHistoryView(snapshots: readonly Snapshot[], catalog?: Catalog): HistoryView {
  const checked = validateSnapshotSet(snapshots);
  if (!checked.ok) throw new Error(checked.issues.map(i => `${i.recordId} ${i.path}: ${i.message}`).join('; '));
  const [current, previous] = checked.data.sort((a, b) => compareStableIds(b.week, a.week));
  if (previous) return comparePair(previous, current, catalog);
  return { state: 'no-changes', previous: null, current: current ? meta(current) : null,
    changes: [], gaps: current?.gaps ?? [] };
}

export function compareSnapshots(previous: Snapshot, current: Snapshot, catalog?: Catalog): HistoryView {
  return buildHistoryView([previous, current], catalog);
}
