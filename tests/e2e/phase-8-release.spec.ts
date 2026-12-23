import { existsSync, readFileSync, readdirSync } from 'node:fs';

import { expect, test } from '@playwright/test';

// Eval-first contract for Phase 8 production acceptance (EV8-05, EV8-11):
// - The built site under /ai-model-chooser/ works with JavaScript disabled,
//   labels results as a dated snapshot, and keeps base-aware links.
// - All six downloads match the reviewed release ID, date and schema version.

interface ReleaseShape {
  readonly releaseId: string;
  readonly asOf: string;
  readonly schemaVersion: string;
}

interface CatalogShape {
  readonly release: ReleaseShape;
  readonly models: readonly { readonly slug: string; readonly name: string }[];
}

const EXPORTS = [
  'catalog.json', 'models.csv', 'listings.csv', 'scores.csv', 'evidence.csv', 'manifest.json',
] as const;
type ExportName = (typeof EXPORTS)[number];

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function snapshotCount(): number {
  if (!existsSync('data/snapshots')) return 0;
  return readdirSync('data/snapshots').filter((name) => name.endsWith('.json')).length;
}

function snapshotTimestampSelector(asOf: string): string {
  return `section[data-results] p:has([data-count]) > time[datetime="${asOf}"]`;
}

function expectExportMatchesRelease(name: ExportName, text: string, release: ReleaseShape): void {
  if (name === 'catalog.json') {
    expect(JSON.parse(text)).toMatchObject({
      release: {
        releaseId: release.releaseId,
        asOf: release.asOf,
        schemaVersion: release.schemaVersion,
      },
    });
    return;
  }
  if (name === 'manifest.json') {
    expect(JSON.parse(text)).toMatchObject({
      releaseId: release.releaseId,
      releaseDate: release.asOf,
      schemaVersion: release.schemaVersion,
    });
    return;
  }
  expect(text.split(/\r?\n/)[0]).toMatch(/releaseId,releaseDate,schemaVersion,attribution$/);
}

const catalog = readJson<CatalogShape>('data/catalog.json');
const release = readJson<ReleaseShape>('data/release.json');

test.describe('Phase 8 production release without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('EV8-11: dated snapshot, anchors, catalog and supporting pages stay usable', async ({ page }) => {
    expect(release.releaseId).toBe(catalog.release.releaseId);

    await page.goto('./');
    await expect(page.locator('a[data-task]')).toHaveCount(5);
    await expect(page.locator('section[data-results]')).toHaveCount(15);
    await expect(page.locator(snapshotTimestampSelector(release.asOf))).toHaveCount(15);
    await expect(page.locator('section[data-results]').first()).toContainText('Dated snapshot');
    await page.locator('a[data-task="coding"]').click();
    await expect(page).toHaveURL(/#coding-free$/);
    await expect(page.locator('#coding-free')).toBeVisible();

    await page.goto('models/');
    await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
    await expect(page.getByRole('main')).toContainText(`Release ${release.releaseId}`);
    await expect(page.getByRole('main')).toContainText('Dated snapshot');
    await expect(page.locator('[data-catalog-status]')).toBeVisible();
    await expect(page.locator('[data-catalog-controls]')).toBeHidden();

    if (catalog.models.length > 0) {
      const first = catalog.models[0]!;
      await page.goto(`models/${encodeURIComponent(first.slug)}/`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(first.name);
      await expect(page.locator('[data-correction-fallback]')).toBeVisible();
    }

    await page.goto('methodology/');
    const main = page.getByRole('main');
    for (const text of [
      release.releaseId, release.schemaVersion, 'Dated snapshot',
      '14 days', '30 days', '90 days', '200,000 tokens',
    ]) await expect(main).toContainText(text);

    await page.goto('changes/');
    await expect(page.getByRole('main')).toContainText('Weekly changes');
    if (snapshotCount() < 2) {
      await expect(page.getByRole('main')).toContainText('No changes yet');
    }
  });

  test('EV8-05/11: exports are readable and match the tested release under the base path', async (
    { page, request, baseURL },
  ) => {
    await page.goto('exports/');
    const main = page.getByRole('main');
    await expect(main).toContainText(release.releaseId);
    await expect(main).toContainText(release.schemaVersion);
    await expect(main.locator('time')).toHaveAttribute('datetime', release.asOf);

    for (const name of EXPORTS) {
      const link = main.getByRole('link', { name, exact: true });
      await expect(link).toHaveAttribute('href', `/ai-model-chooser/exports/${name}`);
      const response = await request.get(new URL(`exports/${name}`, baseURL).href);
      expect(response.ok(), name).toBe(true);
      expect(response.status(), name).toBe(200);
      expectExportMatchesRelease(name, await response.text(), release);
    }
    expect((await request.get(new URL('exports/obsolete.csv', baseURL).href)).status()).toBe(404);
  });
});
