import {
  CATALOG_ACCESS_VALUES,
  CATALOG_CAPABILITY_VALUES,
  CATALOG_DIFFICULTY_VALUES,
  CATALOG_FREE_SUBTYPE_VALUES,
  CATALOG_HOSTING_VALUES,
  CATALOG_LICENSE_VALUES,
  CATALOG_LIFECYCLE_VALUES,
  CATALOG_PROVIDER_TAG_VALUES,
  CATALOG_RATING_VALUES,
  CATALOG_SORT_VALUES,
  CATALOG_TASK_VALUES,
  CATALOG_TRAINING_VALUES,
  isCatalogListingCurrent,
  queryCatalog,
  type CatalogAccess,
  type CatalogCapability,
  type CatalogDifficulty,
  type CatalogFreeSubtype,
  type CatalogHosting,
  type CatalogIndex,
  type CatalogLicenseCategory,
  type CatalogLifecycle,
  type CatalogListingIndex,
  type CatalogModelIndex,
  type CatalogProviderTag,
  type CatalogRating,
  type CatalogTaskTag,
  type CatalogTrainingPolicy,
} from '../domain/catalog-query';
import {
  parseCatalogFragment,
  serializeCatalogFragment,
  type CatalogFilterState,
} from '../domain/catalog-fragment';
import { catalog, modelCount } from '../i18n/catalog';

const MAX_TIMEOUT_MS = 2_147_483_647;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}

function isListing(value: unknown): value is CatalogListingIndex {
  return record(value) &&
    typeof value.id === 'string' &&
    typeof value.providerId === 'string' &&
    typeof value.provider === 'string' &&
    typeof value.providerFree === 'boolean' &&
    isStringOrNull(value.providerTag) &&
    typeof value.plan === 'string' &&
    ['web-chat', 'coding-tool', 'api', 'local'].includes(String(value.accessMethod)) &&
    ['cloud', 'self-host'].includes(String(value.hosting)) &&
    ['free', 'paid', 'subscription'].includes(String(value.billingType)) &&
    ['active', 'beta', 'deprecated', 'retiring'].includes(String(value.status)) &&
    isStringOrNull(value.retiresAt) &&
    isStringArray(value.supportedVariants) &&
    isStringArray(value.capabilities) &&
    isNumberOrNull(value.contextTokens) &&
    ['yes', 'no', 'unknown'].includes(String(value.trainingPolicy)) &&
    typeof value.mainLimit === 'string' &&
    typeof value.signupRequired === 'boolean' &&
    (value.freeSubtype === null ||
      ['always-free', 'free-tier', 'rate-limited'].includes(String(value.freeSubtype))) &&
    isStringOrNull(value.terms) &&
    isStringOrNull(value.inputPerMillion) &&
    isStringOrNull(value.outputPerMillion) &&
    isStringOrNull(value.currency) &&
    isStringOrNull(value.priceCheckedAt) &&
    typeof value.verifiedAt === 'string' &&
    isStringOrNull(value.validUntil) &&
    (value.routeAccess === null || ['free', 'open', 'paid'].includes(String(value.routeAccess))) &&
    isStringOrNull(value.useUrl) &&
    isStringArray(value.setupSteps) &&
    typeof value.hasAction === 'boolean';
}

function isModel(value: unknown): value is CatalogModelIndex {
  return record(value) &&
    typeof value.id === 'string' &&
    typeof value.slug === 'string' &&
    typeof value.name === 'string' &&
    typeof value.developer === 'string' &&
    typeof value.release === 'string' &&
    ['verified', 'provisional', 'unverified'].includes(String(value.identityStatus)) &&
    isStringArray(value.taskTags) &&
    ['active', 'beta', 'deprecated', 'retiring'].includes(String(value.lifecycle)) &&
    isStringOrNull(value.retiresAt) &&
    isStringArray(value.capabilities) &&
    isStringArray(value.supportedVariants) &&
    isStringOrNull(value.licenseName) &&
    isStringOrNull(value.licenseUrl) &&
    isStringOrNull(value.licenseCategory) &&
    isStringOrNull(value.licenseGroup) &&
    isStringOrNull(value.weightsUrl) &&
    isStringOrNull(value.selfHostDifficulty) &&
    typeof value.openCapable === 'boolean' &&
    (value.rating === 'rated' || value.rating === 'unrated') &&
    Array.isArray(value.listings) &&
    value.listings.every(isListing);
}

function isCatalogIndex(value: unknown): value is CatalogIndex {
  return record(value) &&
    typeof value.releaseId === 'string' &&
    typeof value.asOf === 'string' &&
    Array.isArray(value.models) &&
    value.models.every(isModel);
}

function required<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing catalog element: ${selector}`);
  return element;
}

function readIndex(root: HTMLElement): CatalogIndex {
  const element = root.querySelector<HTMLElement>('#catalog-index');
  if (!element) throw new Error('Missing catalog index');
  const parsed: unknown = JSON.parse(element.textContent ?? '');
  if (!isCatalogIndex(parsed)) throw new Error('Invalid catalog index');
  return parsed;
}

function checkedValues(root: HTMLElement, group: string): string[] {
  return Array.from(root.querySelectorAll<HTMLInputElement>(
    'input[type="checkbox"][data-catalog-filter]',
  ))
    .filter(input => input.dataset.catalogFilter === group && input.checked)
    .map(input => input.value);
}

function allowedValues<T extends string>(values: readonly string[], allowed: readonly T[]): T[] {
  return values.flatMap(value => {
    const match = allowed.find(option => option === value);
    return match ? [match] : [];
  });
}

export function watchCatalog(root: HTMLElement) {
  let index: CatalogIndex;
  try {
    index = readIndex(root);
  } catch {
    return;
  }

  const providerIds = new Set(
    index.models.flatMap(model => model.listings.map(listing => listing.providerId)),
  );
  const modelsById = new Map(index.models.map(model => [model.id, model]));
  const listingsById = new Map(index.models.flatMap(model =>
    model.listings.map(listing => [listing.id, listing] as const)));
  const cards = new Map<string, HTMLElement>();
  for (const card of root.querySelectorAll<HTMLElement>('article[data-model]')) {
    const id = card.dataset.model;
    if (id) cards.set(id, card);
  }
  const results = required<HTMLElement>(root, '[data-catalog-results]');
  const status = required<HTMLElement>(root, '[data-catalog-status]');
  const share = required<HTMLAnchorElement>(root, '[data-filter-link]');
  const controls = required<HTMLElement>(root, '[data-catalog-controls]');
  const search = required<HTMLInputElement>(root, '[data-catalog-search]');
  const sort = required<HTMLSelectElement>(root, '[data-catalog-sort]');
  const reset = required<HTMLButtonElement>(root, '[data-catalog-reset]');
  const asOfMs = Date.parse(index.asOf);
  let timer: number | undefined;

  function filterState(): CatalogFilterState {
    return {
      search: search.value,
      access: allowedValues<CatalogAccess>(
        checkedValues(root, 'access'), CATALOG_ACCESS_VALUES,
      ),
      freeSubtypes: allowedValues<CatalogFreeSubtype>(
        checkedValues(root, 'free-subtype'), CATALOG_FREE_SUBTYPE_VALUES,
      ),
      providerTags: allowedValues<CatalogProviderTag>(
        checkedValues(root, 'provider-tag'), CATALOG_PROVIDER_TAG_VALUES,
      ),
      licenseCategories: allowedValues<CatalogLicenseCategory>(
        checkedValues(root, 'license'), CATALOG_LICENSE_VALUES,
      ),
      difficulties: allowedValues<CatalogDifficulty>(
        checkedValues(root, 'difficulty'), CATALOG_DIFFICULTY_VALUES,
      ),
      capabilities: allowedValues<CatalogCapability>(
        checkedValues(root, 'capabilities'), CATALOG_CAPABILITY_VALUES,
      ),
      trainingPolicies: allowedValues<CatalogTrainingPolicy>(
        checkedValues(root, 'training'), CATALOG_TRAINING_VALUES,
      ),
      providers: checkedValues(root, 'provider').filter(id => providerIds.has(id)),
      tasks: allowedValues<CatalogTaskTag>(
        checkedValues(root, 'task'), CATALOG_TASK_VALUES,
      ),
      ratings: allowedValues<CatalogRating>(
        checkedValues(root, 'rating'), CATALOG_RATING_VALUES,
      ),
      lifecycles: allowedValues<CatalogLifecycle>(
        checkedValues(root, 'lifecycle'), CATALOG_LIFECYCLE_VALUES,
      ),
      hostings: allowedValues<CatalogHosting>(
        checkedValues(root, 'hosting'), CATALOG_HOSTING_VALUES,
      ),
      sort: CATALOG_SORT_VALUES.find(option => option === sort.value) ?? 'name',
    };
  }

  function setControls(state: CatalogFilterState) {
    for (const input of root.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"][data-catalog-filter]',
    )) {
      const group = input.dataset.catalogFilter;
      const selected = group === 'access' ? state.access
        : group === 'free-subtype' ? state.freeSubtypes
          : group === 'provider-tag' ? state.providerTags
            : group === 'license' ? state.licenseCategories
              : group === 'difficulty' ? state.difficulties
                : group === 'capabilities' ? state.capabilities
                  : group === 'training' ? state.trainingPolicies
                    : group === 'provider' ? state.providers
                      : group === 'task' ? state.tasks
                        : group === 'rating' ? state.ratings
                          : group === 'lifecycle' ? state.lifecycles
                            : group === 'hosting' ? state.hostings
                              : [];
      input.checked = selected.includes(input.value);
    }
    sort.value = state.sort;
  }

  function updateListingState(option: HTMLElement, modelId: string, listingId: string, nowMs: number) {
    const model = modelsById.get(modelId);
    const listing = listingsById.get(listingId);
    if (!model || !listing) return;
    const current = isCatalogListingCurrent(model, listing, nowMs);
    for (const badge of option.querySelectorAll<HTMLElement>('[data-current-badge]')) {
      badge.hidden = !current;
    }
    for (const badge of option.querySelectorAll<HTMLElement>('[data-reference-badge]')) {
      badge.hidden = current;
    }
  }

  function updateModelLifecycle(card: HTMLElement, model: CatalogModelIndex, nowMs: number) {
    const label = card.querySelector<HTMLElement>('[data-model-lifecycle]');
    if (!label) return;
    const retired = model.retiresAt !== null && Date.parse(model.retiresAt) <= nowMs;
    label.textContent = retired ? catalog.retired : catalog.lifecycle[model.lifecycle];
  }

  function apply(nowMs = Math.max(asOfMs, Date.now())) {
    const state = filterState();
    const matches = queryCatalog(index, state, nowMs);
    const fragment = serializeCatalogFragment(state);
    share.hidden = !fragment;
    share.href = fragment ? `#${fragment}` : location.pathname;
    const focused = document.activeElement;
    const byModel = new Map(matches.map(result => [result.model.id, result]));

    for (const [id, card] of cards) {
      const result = byModel.get(id);
      card.hidden = !result;
      if (!result) continue;
      const model = modelsById.get(id);
      const displayListing = result.listings[0]?.id ?? null;
      for (const option of card.querySelectorAll<HTMLElement>('[data-listing-option]')) {
        const listingId = option.dataset.listingOption;
        const visible = listingId === displayListing;
        option.hidden = !visible;
        if (visible && listingId) updateListingState(option, id, listingId, nowMs);
      }
      for (const message of card.querySelectorAll<HTMLElement>('[data-no-current-offer]')) {
        message.hidden = displayListing !== null;
      }
      if (model) updateModelLifecycle(card, model, nowMs);
    }
    const visible = results.querySelectorAll('article:not([hidden])');
    if (matches.some((match, i) => visible[i] !== cards.get(match.model.id))) {
      for (const result of matches) {
        const card = cards.get(result.model.id);
        if (card) results.append(card);
      }
    }
    if (focused instanceof HTMLElement && results.contains(focused)) {
      if (focused.closest('[hidden]')) reset.focus();
      else if (document.activeElement !== focused) focused.focus({ preventScroll: true });
    }

    const message = matches.length === 0
      ? `${modelCount(0)} — ${catalog.empty}`
      : modelCount(matches.length);
    if (status.textContent !== message) status.textContent = message;
    return matches;
  }

  function schedule(nowMs: number) {
    window.clearTimeout(timer);
    let nextMs = Infinity;
    for (const model of index.models) {
      if (model.retiresAt) {
        const at = Date.parse(model.retiresAt);
        if (Number.isFinite(at) && at > nowMs) nextMs = Math.min(nextMs, at);
      }
      for (const listing of model.listings) {
        if (!listing.validUntil) continue;
        const at = Date.parse(listing.validUntil);
        if (Number.isFinite(at) && at > nowMs) nextMs = Math.min(nextMs, at);
      }
    }
    if (Number.isFinite(nextMs)) {
      timer = window.setTimeout(
        () => refresh(),
        Math.min(Math.max(0, nextMs - nowMs), MAX_TIMEOUT_MS),
      );
    }
  }

  function refresh() {
    const nowMs = Math.max(asOfMs, Date.now());
    apply(nowMs);
    schedule(nowMs);
  }

  function resetFilters() {
    search.value = '';
    for (const input of root.querySelectorAll<HTMLInputElement>('input[data-catalog-filter]')) {
      input.checked = false;
    }
    sort.value = 'name';
    if (location.hash) {
      history.replaceState(null, '', `${location.pathname}${location.search}`);
    }
    apply();
  }

  function loadFragment() {
    const state = parseCatalogFragment(location.hash, { providerIds });
    setControls(state);
    const canonical = serializeCatalogFragment(state);
    const hash = canonical ? `#${canonical}` : '';
    if (location.hash !== hash && location.hash !== '#main') {
      history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    }
  }

  search.addEventListener('input', () => apply());
  for (const input of root.querySelectorAll<HTMLInputElement>('input[data-catalog-filter]')) {
    input.addEventListener('change', () => apply());
  }
  sort.addEventListener('change', () => apply());
  reset.addEventListener('click', resetFilters);
  window.addEventListener('hashchange', () => {
    if (location.hash === '#main') return;
    loadFragment();
    apply();
  });
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });

  loadFragment();
  refresh();
  controls.hidden = false;
}
