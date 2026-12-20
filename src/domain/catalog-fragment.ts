import {
  CATALOG_ACCESS_VALUES, CATALOG_CAPABILITY_VALUES, CATALOG_DIFFICULTY_VALUES,
  CATALOG_FREE_SUBTYPE_VALUES, CATALOG_HOSTING_VALUES, CATALOG_LICENSE_VALUES,
  CATALOG_LIFECYCLE_VALUES, CATALOG_PROVIDER_TAG_VALUES, CATALOG_RATING_VALUES,
  CATALOG_SORT_VALUES, CATALOG_TASK_VALUES, CATALOG_TRAINING_VALUES, type CatalogFilters,
} from './catalog-query.ts';
import { compareStableIds } from './stable-order.ts';

// Only these fields travel in a share link. Provider IDs are release-specific and case-sensitive.
export const FILTER_GROUPS = [
  ['access', 'access', CATALOG_ACCESS_VALUES],
  ['free-subtype', 'subtype', CATALOG_FREE_SUBTYPE_VALUES],
  ['provider-tag', 'tag', CATALOG_PROVIDER_TAG_VALUES],
  ['license', 'license', CATALOG_LICENSE_VALUES],
  ['difficulty', 'difficulty', CATALOG_DIFFICULTY_VALUES],
  ['capabilities', 'capability', CATALOG_CAPABILITY_VALUES],
  ['training', 'training', CATALOG_TRAINING_VALUES],
  ['provider', 'provider', []],
  ['task', 'task', CATALOG_TASK_VALUES],
  ['rating', 'rating', CATALOG_RATING_VALUES],
  ['lifecycle', 'lifecycle', CATALOG_LIFECYCLE_VALUES],
  ['hosting', 'hosting', CATALOG_HOSTING_VALUES],
] as const;

function selected<T extends string>(params: URLSearchParams, key: string, choices: readonly T[]) {
  const requested = new Set(params.getAll(key).flatMap(item => item.split(',')));
  return choices.filter(choice => requested.has(choice));
}

export function parseCatalogFragment(
  hash: string, { providerIds = [] }: { providerIds?: Iterable<string> } = {},
) {
  const params = new URLSearchParams();
  const raw = hash.replace(/^#/, '');
  for (const [key, value] of new URLSearchParams(raw)) {
    const group = FILTER_GROUPS.find(([control, name]) => control === key || name === key);
    if (group || key === 'sort') params.append(group?.[1] ?? key, value);
  }
  if (!raw.includes('=')) {
    for (const token of raw.split(/[+&,;|]+/)) {
      for (const access of CATALOG_ACCESS_VALUES) {
        const task = CATALOG_TASK_VALUES.find(task => `${task}-${access}` === token);
        if (task) {
          params.append('task', task);
          params.append('access', access);
        }
      }
      const group = FILTER_GROUPS.find(([, , choices]) => choices.some(value => value === token));
      if (group) params.append(group[1], token);
    }
  }
  const providerValues = new Set(params.getAll('provider'));
  return {
    search: '',
    access: selected(params, 'access', CATALOG_ACCESS_VALUES),
    freeSubtypes: selected(params, 'subtype', CATALOG_FREE_SUBTYPE_VALUES),
    providerTags: selected(params, 'tag', CATALOG_PROVIDER_TAG_VALUES),
    licenseCategories: selected(params, 'license', CATALOG_LICENSE_VALUES),
    difficulties: selected(params, 'difficulty', CATALOG_DIFFICULTY_VALUES),
    capabilities: selected(params, 'capability', CATALOG_CAPABILITY_VALUES),
    trainingPolicies: selected(params, 'training', CATALOG_TRAINING_VALUES),
    providers: [...new Set(providerIds)].filter(id => providerValues.has(id)).sort(compareStableIds),
    tasks: selected(params, 'task', CATALOG_TASK_VALUES),
    ratings: selected(params, 'rating', CATALOG_RATING_VALUES),
    lifecycles: selected(params, 'lifecycle', CATALOG_LIFECYCLE_VALUES),
    hostings: selected(params, 'hosting', CATALOG_HOSTING_VALUES),
    sort: CATALOG_SORT_VALUES.find(value => params.getAll('sort').includes(value)) ?? 'name',
  } satisfies CatalogFilters;
}

export function emptyCatalogFilters() {
  return parseCatalogFragment('');
}

export type CatalogFilterState = ReturnType<typeof parseCatalogFragment>;

export function serializeCatalogFragment(filters: Partial<CatalogFilters>): string {
  const fields = {
    access: filters.access, subtype: filters.freeSubtypes, tag: filters.providerTags,
    license: filters.licenseCategories, difficulty: filters.difficulties,
    capability: filters.capabilities, training: filters.trainingPolicies,
    provider: filters.providers, task: filters.tasks, rating: filters.ratings,
    lifecycle: filters.lifecycles, hosting: filters.hostings,
  };
  const parts: string[] = [];
  for (const [, key, choices] of FILTER_GROUPS) {
    const requested = new Set<string>(fields[key]);
    if (key === 'provider') {
      for (const id of [...requested].sort(compareStableIds)) {
        if (id) parts.push(`provider=${encodeURIComponent(id)}`);
      }
    } else {
      const values = choices.filter(value => requested.has(value));
      if (values.length) parts.push(`${key}=${values.join(',')}`);
    }
  }
  if (filters.sort && filters.sort !== 'name' && CATALOG_SORT_VALUES.includes(filters.sort)) {
    parts.push(`sort=${filters.sort}`);
  }
  return parts.join('&');
}
