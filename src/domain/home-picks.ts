import { isCurrent } from './expiry.ts';

export const TASK_IDS = ['writing-resume', 'coding', 'reasoning-study', 'chat', 'vision'] as const;
export const ACCESS_VIEWS = ['free', 'open', 'paid'] as const;
export const MAX_PICKS = 3;

export interface TimedRoute {
  readonly id: string;
  readonly verifiedAtMs: number;
  readonly validUntilMs: number;
}

/** Each row is one model, in release order, with preferred providers first. */
export function selectPicks(rows: readonly (readonly TimedRoute[])[], nowMs: number) {
  const picks = new Map<number, string>();
  let nextMs = Infinity;
  let exhausted = 0;
  rows.forEach((routes, position) => {
    const route = routes.find(r => isCurrent(r.verifiedAtMs, r.validUntilMs, nowMs));
    if (!route) {
      exhausted++;
    } else if (picks.size < MAX_PICKS) {
      picks.set(position, route.id);
      nextMs = Math.min(nextMs, route.validUntilMs);
    }
  });
  return { picks, exhausted, nextMs };
}
