import { serializeCatalogFragment } from '../domain/catalog-fragment';
import type { CatalogFilters } from '../domain/catalog-query';
import { en } from '../i18n/en';
import { sitePath } from './site-path';

/** Main navigation remains deliberately limited to Home and Models. */
export const ROUTES = {
  home: { href: sitePath(), label: en.navigation.home },
  models: { href: sitePath('models/'), label: en.navigation.models },
} as const;

export const PAGE_ROUTES = {
  ...ROUTES,
  about: { href: sitePath('about/'), label: en.supporting.about },
  changes: { href: sitePath('changes/'), label: en.supporting.changes },
  exports: { href: sitePath('exports/'), label: en.supporting.exports },
  methodology: { href: sitePath('methodology/'), label: en.supporting.methodology },
  disclaimer: { href: sitePath('disclaimer/'), label: en.supporting.disclaimer },
} as const;

export function modelPath(slug: string): string {
  return sitePath(`models/${encodeURIComponent(slug)}/`);
}

export function catalogPath(filters: Partial<CatalogFilters> = {}): string {
  const fragment = serializeCatalogFragment(filters);
  return `${sitePath('models/')}${fragment ? `#${fragment}` : ''}`;
}
