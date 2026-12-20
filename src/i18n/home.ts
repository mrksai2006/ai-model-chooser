import type { ExclusionReason } from '../domain/recommendation';

export const home = {
  choose: 'Choose a task',
  intro: 'Start with free options, then compare open and paid models.',
  hints: {
    'writing-resume': 'Polish a draft or CV', coding: 'Write and debug code',
    'reasoning-study': 'Work through a problem', chat: 'Ask everyday questions',
    vision: 'Understand an image',
  },
  access: { free: 'Free', open: 'Open', paid: 'Paid' },
  accessLabel: 'Access options',
  pending: 'We’re reviewing the first models and their sources. No picks are published yet.',
  snapshot: 'Dated snapshot',
  cutoff: 'Check again by',
  checked: 'Checked',
  pricesChecked: 'Prices checked',
  browse: 'Browse all models',
  fewer: 'Fewer than three models qualify for this task and access option.',
  gaps: {
    no_approved_recipe: 'No comparison recipe has been approved for this task yet.',
    invalid_recipe: 'This task’s comparison needs further review.',
    no_eligible_models: 'No models have both comparable evidence and a qualifying route.',
  },
  exclusions: {
    identity_unverified: 'release identity unverified', lifecycle_ineligible: 'inactive model or route',
    retired: 'retired', ambiguous_run: 'conflicting evaluation runs',
    missing_self_host_evidence: 'incomplete setup or license evidence',
    no_rank_rights: 'results unavailable for ranking', task_tag_missing: 'task not supported',
    no_task_evidence: 'missing comparable task results',
    variant_unavailable: 'evaluated variant unavailable', capability_missing: 'missing a required capability',
    expired_offer: 'offers expired or due for review', no_matching_access: 'no matching access option',
    route_not_actionable: 'no verified link or setup steps', limit_missing: 'usage limit unverified',
  } satisfies Record<ExclusionReason, string>,
  routes: { 'web-chat': 'Web chat', 'coding-tool': 'Coding tool', api: 'API', local: 'Local setup' },
  hosting: { cloud: 'Cloud', 'self-host': 'Self-hosted' },
  free: { 'always-free': 'Always free', 'free-tier': 'Free tier', 'rate-limited': 'Rate-limited free access' },
  limit: 'Main limit',
  training: 'Provider trains on your data',
  signup: 'Provider signup required',
  yesNo: { yes: 'Yes', no: 'No', unknown: 'Unknown' },
  warning: 'Remove personal information before sharing text or images with this provider.',
  charges: 'Provider charges apply.',
  tokenUnit: 'per million tokens', input: 'Input', output: 'Output',
  hardware: 'Requires your own hardware. Check the license before use.',
  difficulty: 'Setup difficulty', weights: 'Download weights',
  beta: 'Beta', tied: 'Tied on task fit',
  try: 'Try it', setup: 'Setup steps', why: 'Why this pick?',
  proxy: 'These results are a proxy for the task, not a guarantee.',
  singleton: 'Only qualifying option; no comparison available.',
  recipe: 'Recipe', weight: 'Weight', run: 'Run',
  source: { independent: 'Independent', 'self-reported': 'Self-reported' },
  evidence: 'Sources',
};

export function pickCount(count: number) {
  return `${count} ${count === 1 ? 'pick' : 'picks'}`;
}

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
const instant = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC', hourCycle: 'h23',
});
export const day = (iso: string) => date.format(Date.parse(iso));
export const timestamp = (iso: string) => `${instant.format(Date.parse(iso))} UTC`;
export const number = new Intl.NumberFormat('en', { maximumSignificantDigits: 17 });

export function price(amount: string | null, currency: string | null) {
  if (amount === null || !currency) return '—';
  // Keep the reviewed fraction intact, including rates smaller than a cent.
  const [whole, fraction] = amount.split('.');
  const integer = new Intl.NumberFormat('en').format(BigInt(whole));
  return `${currency} ${integer}${fraction ? `.${fraction}` : ''}`;
}
