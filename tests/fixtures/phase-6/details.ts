import { isoDaysFromT0, makeP4Catalog } from '../phase-4/catalog.ts';

export const modelName = 'Demo & #1? 95% "α" + 東京';
export const providerLabel = 'OpenRouter </script><img id="bad-provider" src="/unwanted">';
export const caveat = 'Synthetic coding checks do not measure maintenance work.';

export function detailCatalog() {
  return makeP4Catalog({
    releaseId: 'fixture-phase-6-details', methodologyVersion: '2.4.0',
    providers: { hub: { name: providerLabel, freeProvider: true } },
    recipes: [
      { taskId: 'coding', version: 2, explanation: caveat,
        evaluationIds: ['quality', 'speed'], weights: { quality: 75, speed: 25 },
        evals: { speed: { unit: 'seconds', direction: 'lower', metric: 'latency' } } },
      { taskId: 'chat' },
    ],
    models: [
      {
        id: 'featured', name: modelName, slug: 'demo-release',
        licenseName: 'Demo license', licenseUrl: 'https://owner.example/license',
        licenseCategory: 'restricted', selfHostDifficulty: 'moderate',
        weightsUrl: 'https://owner.example/weights',
        scores: [
          { evaluationId: 'quality', value: 84, runId: 'run-1' },
          { evaluationId: 'speed', value: 1.25, sourceType: 'self-reported', runId: 'run-2' },
          { evaluationId: 'eval-chat', value: 44 },
        ],
        listings: [
          { id: 'talk', providerId: 'hub', plan: 'Starter', mainLimit: 'Ten messages',
            trainingPolicy: 'yes', offer: { freeSubtype: 'rate-limited' } },
          { id: 'pay', providerId: 'hub', plan: 'Metered', billingType: 'paid',
            mainLimit: 'Five requests', trainingPolicy: 'no', contextTokens: 200_000,
            capabilities: ['vision', 'tool-calling'], status: 'beta' },
          { id: 'install', providerId: 'hub', plan: 'Local', accessMethod: 'local',
            setupSteps: ['Install the demo runtime.'] },
          { id: 'old', providerId: 'hub', plan: 'Legacy', billingType: 'subscription',
            status: 'deprecated', offer: { terms: 'USD 17 monthly' } },
          { id: 'stale', providerId: 'hub', plan: 'Trial',
            offer: { verifiedAt: isoDaysFromT0(-3), expiresAt: isoDaysFromT0(-1) } },
        ],
      },
      { id: 'second', taskTags: ['chat'], scores: [{ evaluationId: 'eval-chat', value: 40 }],
        listings: [{ id: 'second-web' }, { id: 'second-tool', accessMethod: 'coding-tool' }] },
    ],
  });
}
