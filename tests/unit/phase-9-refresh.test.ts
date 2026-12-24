import { describe, expect, it } from 'vitest';

import { buildRefreshedCatalog } from '../../scripts/refresh-catalog.ts';
import { validateCatalog } from '../../src/domain/catalog.ts';

const NOW = Date.parse('2026-12-28T06:00:00.000Z');

const openRouterPayload = {
  data: [
    {
      id: 'deepseek/deepseek-r1:free',
      name: 'DeepSeek: R1 (free)',
      context_length: 128000,
      pricing: { prompt: '0', completion: '0' },
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      supported_parameters: ['reasoning'],
      created: 1735689600,
    },
    {
      id: 'deepseek/deepseek-r1',
      name: 'DeepSeek: R1',
      context_length: 128000,
      pricing: { prompt: '0.00000055', completion: '0.00000219' },
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      supported_parameters: ['tools', 'response_format', 'reasoning'],
      created: 1735689600,
    },
    {
      id: 'meta-llama/llama-3.3-70b-instruct:free',
      name: 'Llama 3.3 70B Instruct (free)',
      context_length: 131072,
      pricing: { prompt: '0', completion: '0' },
      architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
      supported_parameters: ['tools'],
      created: 1733000000,
    },
    {
      id: 'openrouter/auto',
      name: 'Auto Router',
      context_length: 200000,
      pricing: { prompt: '0', completion: '0' },
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
    },
    {
      id: 'image/generator',
      name: 'Image Generator',
      context_length: 4096,
      pricing: { prompt: '0', completion: '0' },
      architecture: { input_modalities: ['text'], output_modalities: ['image'] },
    },
    {
      id: 'bad/no-price',
      name: 'No Price Model',
      context_length: 4096,
      pricing: { prompt: 'not-a-number' },
    },
  ],
};

const huggingFacePayload = [
  {
    id: 'deepseek-ai/DeepSeek-R1',
    tags: ['license:mit', 'text-generation'],
    pipeline_tag: 'text-generation',
    downloads: 1000,
    lastModified: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'meta-llama/Llama-3.3-70B-Instruct',
    tags: ['license:llama3.2', 'text-generation'],
    pipeline_tag: 'text-generation',
    downloads: 500,
    lastModified: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'unlicensed/model',
    tags: ['text-generation'],
    pipeline_tag: 'text-generation',
    downloads: 9999,
  },
  {
    id: 'image/model',
    tags: ['license:mit'],
    pipeline_tag: 'text-to-image',
    downloads: 9999,
  },
];

describe('Phase 9 — automatic catalog refresh', () => {
  it('builds a valid catalog from OpenRouter and Hugging Face metadata', () => {
    const catalog = buildRefreshedCatalog({
      nowMs: NOW,
      openRouterPayload,
      huggingFacePayload,
      releaseId: 'auto-test',
    });

    expect(validateCatalog(catalog, { filterPublicationRights: true }).ok).toBe(true);
    expect(catalog.release).toMatchObject({
      releaseId: 'auto-test',
      asOf: '2026-12-28T06:00:00.000Z',
      schemaVersion: '1.2.0',
    });
    expect(catalog.models.map((model) => model.id)).toEqual([
      'hf-deepseek-ai-deepseek-r1',
      'hf-meta-llama-llama-3-3-70b-instruct',
      'model-deepseek-deepseek-r1',
      'model-meta-llama-llama-3-3-70b-instruct',
    ]);
    expect(catalog.models.find((model) => model.id === 'model-meta-llama-llama-3-3-70b-instruct'))
      .toMatchObject({ taskTags: ['chat', 'vision'], capabilities: ['tool-calling', 'vision'] });

    const deepseek = catalog.models.find((model) => model.id === 'model-deepseek-deepseek-r1');
    expect(deepseek).toMatchObject({
      name: 'DeepSeek: R1',
      developer: 'deepseek',
      capabilities: ['reasoning', 'structured-output', 'tool-calling'],
    });

    const deepseekListings = catalog.listings.filter(
      (listing) => listing.modelId === 'model-deepseek-deepseek-r1',
    );
    expect(deepseekListings.map((listing) => listing.id)).toEqual([
      'openrouter-deepseek-deepseek-r1',
      'openrouter-deepseek-deepseek-r1-free',
    ]);
    const paid = deepseekListings.find((listing) => listing.billingType === 'paid');
    expect(paid?.offer).toMatchObject({
      currency: 'USD',
      inputPerMillion: '0.55',
      outputPerMillion: '2.19',
      priceCheckedAt: '2026-12-28T06:00:00.000Z',
    });
    expect(paid?.mainLimit).toContain('Paid API usage');
    const free = deepseekListings.find((listing) => listing.billingType === 'free');
    expect(free?.offer).toMatchObject({
      freeSubtype: 'rate-limited',
      reviewBy: '2027-01-11T06:00:00.000Z',
    });
    expect(free?.signupRequired).toBe(true);

    expect(catalog.models.some((model) => model.id.includes('auto'))).toBe(false);
    expect(catalog.listings.some((listing) => listing.id.includes('image'))).toBe(false);
    expect(catalog.listings.some((listing) => listing.id.includes('no-price'))).toBe(false);

    const openModels = catalog.models.filter((model) => model.id.startsWith('hf-'));
    expect(openModels.find((model) => model.id === 'hf-deepseek-ai-deepseek-r1'))
      .toMatchObject({ licenseCategory: 'permissive', selfHostDifficulty: 'moderate' });
    expect(openModels.find((model) => model.id === 'hf-meta-llama-llama-3-3-70b-instruct'))
      .toMatchObject({ licenseCategory: 'restricted' });
    const openListing = catalog.listings.find((listing) => listing.id === 'hf-deepseek-ai-deepseek-r1-local');
    expect(openListing).toMatchObject({
      accessMethod: 'local',
      hosting: 'self-host',
      billingType: 'free',
    });
    expect(openListing?.useUrl).toBeUndefined();
    expect(openListing?.setupSteps?.length).toBeGreaterThan(0);

    expect(catalog.sources.map((source) => source.id)).toEqual([
      'source-huggingface',
      'source-openrouter',
    ]);
    expect(catalog.benchmarks).toEqual([]);
    expect(catalog.scores).toEqual([]);
    expect(catalog.recipes).toEqual([]);
  });

  it('is deterministic for identical inputs and time', () => {
    const build = () => buildRefreshedCatalog({
      nowMs: NOW,
      openRouterPayload,
      huggingFacePayload,
      releaseId: 'auto-test',
    });
    expect(build()).toEqual(build());
  });

  it('rejects an empty or malformed OpenRouter response', () => {
    expect(() => buildRefreshedCatalog({
      nowMs: NOW,
      openRouterPayload: { data: [] },
      releaseId: 'auto-test',
    })).toThrow(/non-empty data list/);
    expect(() => buildRefreshedCatalog({
      nowMs: NOW,
      openRouterPayload: {},
      releaseId: 'auto-test',
    })).toThrow(/non-empty data list/);
  });
});
