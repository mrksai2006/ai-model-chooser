import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validateCatalog, type Catalog } from '../../src/domain/catalog';
import { fetchJsonWithRetry } from '../../scripts/import/http';
import { makeCatalog, T0 } from '../fixtures/phase-2/catalog';

// Test-first boundaries for the local importers. Load the real modules inside each
// test so a missing adapter cannot prevent the manual or fixture checks from running.
interface Proposal {
  status: 'pending_review' | 'unchanged' | 'failed' | 'skipped';
  changes: { action: string; section: keyof Catalog; id: string }[];
  reason?: string;
}

interface ManualImporter {
  proposeManualImport(approved: Catalog, json: string): Promise<Proposal>;
  approveImport(approved: Catalog, proposal: Proposal): Promise<Catalog>;
}

interface OpenRouterImporter {
  proposeModels(approved: Catalog, options: { maxAttempts: number }): Promise<Proposal>;
  proposeBenchmarks(approved: Catalog): Promise<Proposal>;
}

const CHECKED_AT = '2026-01-04T19:00:00.000Z';

function pilot() {
  const input = makeCatalog();
  // A refresh to the import clock (T0) must be detectable even on the first run.
  for (const listing of input.listings) listing.offer.verifiedAt = CHECKED_AT;
  input.listings[0].offer.priceCheckedAt = CHECKED_AT;
  const result = validateCatalog(input);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));

  // The baseline already has reviewed providers, citations and permissions.
  const expected = result.data;
  const { models, listings, scores } = expected;
  const baseline: Catalog = { ...expected, models: [], listings: [], scores: [] };
  return {
    baseline: structuredClone(baseline),
    json: JSON.stringify({ models, listings, scores }),
    expected,
  };
}

describe('Phase 3 — two-provider import exit check', () => {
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

  it('EV3-01: the pilot starts valid and adds one exact release on two distinct routes', () => {
    const { baseline, json } = pilot();
    expect(validateCatalog(baseline).ok).toBe(true);
    const candidate = validateCatalog({ ...baseline, ...JSON.parse(json) });
    expect(candidate.ok).toBe(true);
    if (!candidate.ok) return;
    expect(candidate.data.models.map((model) => model.id)).toEqual(['model-a']);
    expect(candidate.data.listings.map(({ id, modelId, providerId }) => [id, modelId, providerId]))
      .toEqual([
        ['listing-a1', 'model-a', 'provider-alpha'],
        ['listing-a2', 'model-a', 'provider-beta'],
      ]);
  });

  it('EV3-01: proposes offline, waits for approval and produces an empty repeat diff', async () => {
    const { baseline, json, expected } = pilot();
    const before = structuredClone(baseline);
    const { proposeManualImport, approveImport } = await vi.importActual<ManualImporter>(
      '../../scripts/import/manual.ts',
    );

    const first = await proposeManualImport(baseline, json);
    expect(baseline).toStrictEqual(before);
    expect(first.status).toBe('pending_review');
    expect(first.changes.map(({ action, section, id }) => `${action}:${section}:${id}`).sort())
      .toEqual([
        'add:listings:listing-a1',
        'add:listings:listing-a2',
        'add:models:model-a',
        'add:scores:score-a-coding',
      ]);

    const approved = await approveImport(baseline, first);
    expect(approved).toStrictEqual(expected);
    const repeat = await proposeManualImport(approved, json);
    expect(repeat).toMatchObject({ status: 'unchanged', changes: [] });
    expect(approved).toStrictEqual(expected);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['timeout', () => Promise.reject(new DOMException('Timed out', 'TimeoutError'))],
    ['malformed JSON', async () => new Response('{"data":')],
    ['incomplete model', async () => Response.json({ data: [{ id: 'alpha-model-a' }] })],
  ] as const)('EV3-03: %s preserves every approved fact and check date', async (_, respond) => {
    const { expected } = pilot();
    const approved = structuredClone(expected);
    vi.mocked(fetch).mockImplementation(respond);
    const { proposeModels } = await vi.importActual<OpenRouterImporter>(
      '../../scripts/import/openrouter.ts',
    );

    const proposal = await proposeModels(approved, { maxAttempts: 2 });
    expect(fetch).toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.length).toBeLessThanOrEqual(2);
    expect(proposal).toMatchObject({ status: 'failed', changes: [] });
    expect(approved).toStrictEqual(expected);
  });

  it('EV3-03, EV3-13: missing key skips Benchmarks without a request or a change', async () => {
    const { expected } = pilot();
    const approved = structuredClone(expected);
    const { proposeBenchmarks } = await vi.importActual<OpenRouterImporter>(
      '../../scripts/import/openrouter.ts',
    );

    const proposal = await proposeBenchmarks(approved);
    expect(fetch).not.toHaveBeenCalled();
    expect(proposal).toMatchObject({ status: 'skipped', changes: [] });
    expect(approved).toStrictEqual(expected);
  });

  it.each([401, 403])(
    'EV3-13: HTTP %i stops after one keyed request without retrying or exposing the key',
    async (status) => {
      const decoyKey = 'decoy-openrouter-key-marker';
      vi.stubEnv('OPENROUTER_API_KEY', decoyKey);
      const { expected } = pilot();
      const approved = structuredClone(expected);
      vi.mocked(fetch).mockResolvedValue(new Response('Rejected', { status }));
      const { proposeBenchmarks } = await vi.importActual<OpenRouterImporter>(
        '../../scripts/import/openrouter.ts',
      );

      const proposal = await proposeBenchmarks(approved);
      expect(fetch).toHaveBeenCalledTimes(1);
      const [requestUrl, requestInit] = vi.mocked(fetch).mock.calls[0] ?? [];
      expect(String(requestUrl)).toMatch(/openrouter\.ai\/api\/v1\/benchmarks/);
      expect(new Headers(requestInit?.headers).get('authorization')).toContain(decoyKey);
      expect(proposal).toMatchObject({ status: 'failed', changes: [] });
      expect(JSON.stringify(proposal)).not.toContain(decoyKey);
      expect(approved).toStrictEqual(expected);
    },
  );

  it('EV3-03/EV3-12: bounds a stalled response body and retries within the attempt budget', async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      signals.push(init?.signal);
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => new Promise<unknown>(() => {}),
      } as unknown as Response;
    });

    const result = await fetchJsonWithRetry('https://provider.example/models', {
      fetchImpl,
      maxAttempts: 2,
      timeoutMs: 20,
      maxElapsedMs: 1_000,
      sleep: async () => {},
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('provider request timed out');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(signals).toHaveLength(2);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
    expect(result.requests.map((entry) => entry.outcome)).toEqual(['timeout', 'timeout']);
  });
});
