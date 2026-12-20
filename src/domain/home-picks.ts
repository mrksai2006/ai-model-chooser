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
  const currentRoutes = rows.map(routes => routes.find(route =>
    isCurrent(route.verifiedAtMs, route.validUntilMs, nowMs)));
  const picks = new Map<number, string>();
  let nextMs = Infinity;
  for (const [position, route] of currentRoutes.entries()) {
    if (!route) continue;
    if (picks.size >= MAX_PICKS) break;
    picks.set(position, route.id);
    nextMs = Math.min(nextMs, route.validUntilMs);
  }
  const exhausted = currentRoutes.reduce(
    (count, route) => route ? count : count + 1,
    0,
  );
  return { picks, exhausted, nextMs };
}
