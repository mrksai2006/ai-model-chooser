import { makeP4Catalog, isoAtOffset, type P4ListingSpec } from '../phase-4/catalog.ts';

export const marker = `"quoted" </script><img id="marker" src="https://marker.example/test">`;

// Reference orders from F1, independent of the browser's expected shortlists.
const tasks = {
  'writing-resume': 'EBCAD', coding: 'ABCDE', 'reasoning-study': 'BDECA',
  chat: 'DABEC', vision: 'CBDEA',
};

export function f1() {
  let offset = 0;
  function route(id: string, options: Partial<P4ListingSpec> = {}): P4ListingSpec {
    return {
      id, providerId: `host-${id}`, capabilities: ['vision'], mainLimit: `Limit ${id}`,
      offer: { verifiedAt: isoAtOffset(--offset) }, ...options,
    };
  }
  return makeP4Catalog({
    releaseId: 'fixture-phase-5-f1',
    providers: { 'host-A1': { name: `Provider A1 ${marker}` } },
    recipes: Object.keys(tasks).map(taskId => ({
      taskId, variants: ['standard', 'max'], explanation: `${taskId} proxy ${marker}`,
    })),
    models: [...'ABCDE'].map(id => {
      const variant = id === 'B' ? 'max' : 'standard';
      const listings = [route(`${id}1`, { mainLimit: `Limit ${id}1 ${marker}` })];
      if (id === 'A') listings.push(route('A2'));
      if ('ACE'.includes(id)) listings.push(route(`${id}-local`, {
        accessMethod: 'local', setupSteps: [`Install ${id}`, `Run ${id}`],
      }));
      listings.push(route(`${id}-api`, {
        billingType: 'paid', supportedVariants: [variant], signupRequired: true,
        trainingPolicy: 'no', offer: { verifiedAt: isoAtOffset(--offset), inputPerMillion: '0' },
      }));
      return {
        id, supportedVariants: ['standard', 'max'], listings,
        weightsUrl: `https://weights.example/${id}`, licenseName: `License ${id}`,
        licenseUrl: `https://license.example/${id}`, licenseCategory: 'restricted' as const,
        selfHostDifficulty: 'moderate' as const,
        scores: Object.entries(tasks).map(([task, order]) => ({
          evaluationId: `eval-${task}`, value: 50 - order.indexOf(id) * 10, variant,
          runId: `${task}-${id}-run`,
        })),
      };
    }),
  });
}
