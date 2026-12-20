import { ACCESS_VIEWS, MAX_PICKS, TASK_IDS, selectPicks, type TimedRoute } from '../domain/home-picks';
import { pickCount } from '../i18n/home';

type FragmentMap = Map<string, HTMLElement>;

interface PreparedRow {
  readonly card: HTMLElement;
  readonly why: HTMLElement;
  readonly options: readonly TimedRoute[];
}

interface PreparedView {
  readonly id: string;
  readonly task: string;
  readonly section: HTMLElement;
  readonly rows: readonly PreparedRow[];
  readonly expired: HTMLElement;
  readonly expiredCount: HTMLElement;
  readonly originalExpired: number;
  readonly heading: HTMLElement;
  readonly shortfall: HTMLElement;
  readonly count: HTMLElement | null;
}

interface PreparedHome {
  readonly routes: FragmentMap;
  readonly views: readonly PreparedView[];
  readonly asOfMs: number;
  readonly status: HTMLElement;
}

const MAX_TIMEOUT_MS = 2_147_483_647;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function required(parent: ParentNode, selector: string) {
  const element = parent.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing Home element: ${selector}`);
  return element;
}

function fragments(root: HTMLElement, attribute: string): FragmentMap {
  const cache: FragmentMap = new Map();
  const spare = root.querySelector<HTMLTemplateElement>('#reserve-content');
  for (const parent of [root, spare?.content]) {
    for (const element of parent?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? []) {
      const key = element.getAttribute(attribute);
      if (key && !cache.has(key)) cache.set(key, element);
    }
  }
  return cache;
}

function readRoute(id: unknown, listings: unknown, content: FragmentMap): TimedRoute {
  if (typeof id !== 'string' || !record(listings) || !content.has(id)) throw new Error('Missing route');
  const listing = listings[id];
  if (!record(listing) || typeof listing.verifiedAt !== 'string' || typeof listing.validUntil !== 'string') {
    throw new Error('Missing route interval');
  }
  const verifiedAtMs = Date.parse(listing.verifiedAt);
  const validUntilMs = Date.parse(listing.validUntil);
  if (!(verifiedAtMs < validUntilMs)) throw new Error('Invalid route interval');
  return { id, verifiedAtMs, validUntilMs };
}

function readIndex(root: HTMLElement) {
  const index: unknown = JSON.parse(required(root, '#home-index').textContent);
  const asOfMs = record(index) && typeof index.asOf === 'string' ? Date.parse(index.asOf) : NaN;
  if (index !== null && !Number.isFinite(asOfMs)) throw new Error('Invalid Home index');
  return { index, asOfMs };
}

function viewEntries(index: unknown, task: string, access: string): unknown {
  if (index === null) return [];
  if (!record(index) || !record(index.views)) return null;
  const taskViews = index.views[task];
  return record(taskViews) ? taskViews[access] : null;
}

function readRow(
  card: HTMLElement,
  entry: unknown,
  index: unknown,
  routes: FragmentMap,
  reasons: FragmentMap,
): PreparedRow {
  if (!record(entry) || entry.modelId !== card.dataset.model || typeof entry.whyId !== 'string' ||
      !Array.isArray(entry.listingIds) || !entry.listingIds.length || !record(index)) {
    throw new Error('Invalid candidate');
  }
  const why = reasons.get(entry.whyId);
  if (!why) throw new Error('Missing explanation');
  const options = entry.listingIds.map((key: unknown) => readRoute(key, index.listings, routes));
  return { card, why, options };
}

function readView(
  root: HTMLElement,
  task: string,
  access: string,
  index: unknown,
  routes: FragmentMap,
  reasons: FragmentMap,
): PreparedView {
  const id = `${task}-${access}`;
  const section = required(root, `#${id}`);
  const cards = Array.from(section.querySelectorAll<HTMLElement>('article'));
  const entries = viewEntries(index, task, access);
  if (!Array.isArray(entries) || entries.length !== cards.length) throw new Error('Missing view');
  const rows = cards.map((card, position) =>
    readRow(card, entries[position], index, routes, reasons));
  const expired = required(section, '[data-expired]');
  const expiredCount = required(expired, 'span');
  return {
    id,
    task,
    section,
    rows,
    expired,
    expiredCount,
    originalExpired: Number(expiredCount.textContent),
    heading: required(section, 'h2'),
    shortfall: required(section, '[data-shortfall]'),
    count: section.querySelector<HTMLElement>('[data-count]'),
  };
}

// Check the navigation and timing references before changing any snapshot HTML. Only
// server-rendered nodes supply provider text, disclosures and external destinations.
function prepare(root: HTMLElement): PreparedHome {
  const { index, asOfMs } = readIndex(root);
  const routes = fragments(root, 'data-listing');
  const reasons = fragments(root, 'data-why');
  const views = TASK_IDS.flatMap(task => ACCESS_VIEWS.map(access =>
    readView(root, task, access, index, routes, reasons)));
  return { routes, views, asOfMs, status: required(root, '[role=status]') };
}

function hideRow(view: PreparedView, row: PreparedRow) {
  if (row.card.contains(document.activeElement)) view.heading.focus();
  row.card.hidden = true;
  row.card.querySelector<HTMLElement>('[data-listing]')?.remove();
}

function showRow(row: PreparedRow, listingId: string, routes: FragmentMap) {
  row.card.hidden = false;
  const old = row.card.querySelector<HTMLElement>('[data-listing]');
  if (old?.dataset.listing === listingId) return;
  const replacement = routes.get(listingId)?.cloneNode(true);
  if (!(replacement instanceof HTMLElement)) return;
  const wasFocused = old?.contains(document.activeElement);
  if (old) old.replaceWith(replacement);
  else {
    const disclosure = row.card.querySelector('[data-why]');
    if (disclosure) disclosure.before(replacement);
    else row.card.append(replacement, row.why.cloneNode(true));
  }
  if (wasFocused) required(replacement, '[data-action]').focus();
}

function updateView(view: PreparedView, routes: FragmentMap, nowMs: number) {
  const { picks, exhausted, nextMs } = selectPicks(view.rows.map(row => row.options), nowMs);
  view.rows.forEach((row, position) => {
    const listingId = picks.get(position);
    if (!listingId) hideRow(view, row);
    else showRow(row, listingId, routes);
  });
  const expired = view.originalExpired + exhausted;
  view.expired.hidden = !expired;
  view.expiredCount.textContent = String(expired);
  view.shortfall.hidden = picks.size >= MAX_PICKS;
  if (view.count) view.count.textContent = pickCount(picks.size);
  return { nextMs, count: picks.size };
}

export function watchRecommendations(root: HTMLElement) {
  let prepared: PreparedHome;
  try {
    prepared = prepare(root);
  } catch {
    return; // Keep the dated, fully navigable HTML on missing or malformed data.
  }
  const { views, routes, asOfMs, status } = prepared;
  const controls = root.querySelectorAll<HTMLElement>('[data-task]');
  const findView = (hash: string) => views.find(view => `#${view.id}` === hash);
  let current: PreparedView | undefined;
  let timer: number | undefined;

  function refresh() {
    window.clearTimeout(timer);
    if (!current) return;
    const nowMs = Math.max(asOfMs, Date.now());
    const { count, nextMs } = updateView(current, routes, nowMs);
    const message = `${current.heading.textContent.trim()}: ${pickCount(count)}`;
    if (status.textContent !== message) status.textContent = message;
    if (Number.isFinite(nextMs)) {
      timer = window.setTimeout(refresh, Math.min(nextMs - nowMs, MAX_TIMEOUT_MS));
    }
  }

  function focusHeading(view: PreparedView) {
    if (current === view && document.activeElement === document.body) {
      view.heading.focus({ preventScroll: true });
    }
  }

  function displayView(view: PreparedView | undefined) {
    for (const item of views) item.section.hidden = item !== view;
    for (const control of controls) {
      if (control.dataset.task === view?.task) control.setAttribute('aria-current', 'true');
      else control.removeAttribute('aria-current');
    }
  }

  function focusView(view: PreparedView) {
    view.heading.focus({ preventScroll: true });
    view.section.scrollIntoView({ block: 'start' });
    // Native fragment navigation can finish after startup and reset focus to body.
    requestAnimationFrame(() => focusHeading(view));
    if (document.readyState !== 'complete') {
      window.addEventListener('load', () => requestAnimationFrame(() => focusHeading(view)), { once: true });
    }
  }

  function select(view: PreparedView | undefined) {
    current = view;
    displayView(view);
    refresh();
    if (view) focusView(view);
    else status.textContent = '';
  }

  select(findView(location.hash));
  root.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.altKey || !(event.target instanceof Element)) return;
    const href = event.target.closest('a')?.getAttribute('href');
    const view = href && findView(href);
    if (!view) return;
    event.preventDefault();
    if (location.hash !== href) history.pushState(null, '', href);
    select(view);
  });
  window.addEventListener('hashchange', () => {
    const view = findView(location.hash);
    if (view || !location.hash) select(view);
  });
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
}
