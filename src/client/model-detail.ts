import type { ModelDetailIndex } from '../build/model-detail';
import { isCurrentOffer } from '../domain/expiry';

const MAX_TIMEOUT_MS = 2_147_483_647;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isDetailIndex(value: unknown): value is ModelDetailIndex {
  if (!record(value) || typeof value.asOf !== 'string') return false;
  if (!record(value.model) || typeof value.model.id !== 'string') return false;
  if (!Array.isArray(value.listings) || !value.listings.every(item =>
    record(item) &&
    typeof item.id === 'string' &&
    typeof item.verifiedAt === 'string' &&
    isStringOrNull(item.validUntil) &&
    typeof item.detailEligible === 'boolean')) return false;
  if (!Array.isArray(value.alternatives) || !value.alternatives.every(context =>
    record(context) &&
    typeof context.taskId === 'string' &&
    typeof context.access === 'string' &&
    Array.isArray(context.entries) &&
    context.entries.every(entry =>
      record(entry) &&
      typeof entry.modelId === 'string' &&
      Array.isArray(entry.listingIds) &&
      entry.listingIds.every(id => typeof id === 'string')))) return false;
  if (!record(value.routeIntervals)) return false;
  return Object.values(value.routeIntervals).every(interval =>
    record(interval) &&
    typeof interval.verifiedAt === 'string' &&
    typeof interval.validUntil === 'string');
}

type AlternativeEntry = { readonly listingIds: readonly string[] };

function alternativeIsCurrent(
  entry: AlternativeEntry,
  routeIntervals: ModelDetailIndex['routeIntervals'],
  nowMs: number,
): boolean {
  return entry.listingIds.some(id => {
    const interval = routeIntervals[id];
    return interval != null && isCurrentOffer(interval, nowMs);
  });
}

function readIndex(root: HTMLElement): ModelDetailIndex | null {
  const element = root.querySelector<HTMLScriptElement>('#model-detail-index');
  const payload = element?.textContent;
  if (!payload) return null;
  try {
    const parsed: unknown = JSON.parse(payload);
    return isDetailIndex(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function watchModelDetail(root: HTMLElement) {
  const parsedIndex = readIndex(root);
  if (!parsedIndex) return;
  const index: ModelDetailIndex = parsedIndex;
  const asOfMs = Date.parse(index.asOf);
  if (!Number.isFinite(asOfMs)) return;
  const listingsById = new Map(index.listings.map(listing => [listing.id, listing]));
  const listingArticles = new Map<string, HTMLElement>();
  for (const article of root.querySelectorAll<HTMLElement>('[data-listing-detail]')) {
    const id = article.dataset.listingDetail;
    if (id) listingArticles.set(id, article);
  }
  let timer: number | undefined;

  function toggleHidden(element: Element | null, hidden: boolean) {
    if (element instanceof HTMLElement) element.hidden = hidden;
  }

  function refreshListings(nowMs: number) {
    for (const [id, article] of listingArticles) {
      const listing = listingsById.get(id);
      if (!listing) continue;
      const current = listing.detailEligible && isCurrentOffer(listing, nowMs);
      toggleHidden(article.querySelector('[data-current-badge]'), !current);
      toggleHidden(article.querySelector('[data-reference]'), current);
      const expired = listing.validUntil !== null &&
        nowMs >= Date.parse(listing.validUntil);
      toggleHidden(article.querySelector('[data-expired-note]'), !expired);
      toggleHidden(article.querySelector('[data-reference-generic]'), expired);
      for (const container of article.querySelectorAll<HTMLElement>('[data-action-container]')) {
        if (!current && container.contains(document.activeElement)) {
          article.querySelector<HTMLElement>('[data-listing-heading]')?.focus();
        }
        container.hidden = !current;
      }
    }
  }

  function refreshAlternatives(nowMs: number) {
    for (const context of index.alternatives) {
      const selector = `[data-alternative-context="${context.taskId}-${context.access}"]`;
      const section = root.querySelector<HTMLElement>(selector);
      if (!section) continue;
      const current = new Set(context.entries
        .filter(entry => alternativeIsCurrent(entry, index.routeIntervals, nowMs))
        .map(entry => entry.modelId));
      const fallback = section.querySelector<HTMLElement>('[data-alternative-fallback]');
      const items = section.querySelectorAll<HTMLElement>('[data-alternative-model]');
      const focused = document.activeElement;
      let replaceFocus = current.size > 0 && fallback?.contains(focused);
      toggleHidden(fallback, current.size > 0);
      for (const item of items) {
        const hide = !current.has(item.dataset.alternativeModel ?? '');
        if (hide && item.contains(focused)) replaceFocus = true;
        item.hidden = hide;
      }
      if (replaceFocus) {
        const target = current.size ? '[data-alternative-model]:not([hidden]) a' : '[data-alternative-fallback] a';
        section.querySelector<HTMLAnchorElement>(target)?.focus();
      }
    }
  }

  function refreshModelHeader(nowMs: number) {
    const label = root.querySelector<HTMLElement>('[data-model-header-lifecycle]');
    if (!label) return;
    const retired = index.model.retiresAt !== null && Date.parse(index.model.retiresAt) <= nowMs;
    if (retired) label.textContent = 'Retired';
  }

  function schedule(nowMs: number) {
    window.clearTimeout(timer);
    let nextMs = Infinity;
    if (index.model.retiresAt) {
      const at = Date.parse(index.model.retiresAt);
      if (Number.isFinite(at) && at > nowMs) nextMs = Math.min(nextMs, at);
    }
    for (const listing of index.listings) {
      if (!listing.detailEligible || !listing.validUntil) continue;
      const at = Date.parse(listing.validUntil);
      if (Number.isFinite(at) && at > nowMs) nextMs = Math.min(nextMs, at);
    }
    for (const interval of Object.values(index.routeIntervals)) {
      const at = Date.parse(interval.validUntil);
      if (Number.isFinite(at) && at > nowMs) nextMs = Math.min(nextMs, at);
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
    refreshListings(nowMs);
    refreshAlternatives(nowMs);
    refreshModelHeader(nowMs);
    schedule(nowMs);
  }

  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  refresh();
}
