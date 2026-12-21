import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { preview } from 'astro';
import { buildHomeIndex } from '../../src/build/home-index';
import { recommendCatalog } from '../../src/domain/recommendation';
import { buildSnapshot } from '../../src/domain/snapshot';
import {
  approvedCatalog, historyCatalog, OWNER_ATTRIBUTION, P7_WEEK1, P7_WEEK2, P7_WEEK3, P7_WEEK4,
  removeListing, updateListing, updateScore,
} from '../fixtures/phase-7/catalog';

import { emptyPreview } from '../fixtures/phase-5/preview';

function releaseSite(root: string) {
  const snapshots = join(root, 'data/snapshots');
  const outDir = join(root, 'dist');
  mkdirSync(snapshots, { recursive: true });
  for (const file of ['astro.config.mjs', 'package.json', 'src', 'public']) {
    cpSync(file, join(root, file), { recursive: true });
  }
  const env = { ...process.env };
  delete env.OPENROUTER_API_KEY;
  const build = () => execFileSync(process.execPath,
    [resolve('node_modules/astro/bin/astro.mjs'), 'build'], { cwd: root, env, stdio: 'pipe' });
  return { snapshots, outDir, build };
}

// Eval-first contract for Phase 7 supporting navigation (EV7-20):
// Home and Methodology must expose /changes/ and /exports/ in page content or the
// shared footer, under the configured base, without adding them to the main nav.

test.describe('Phase 7 supporting navigation', () => {
  let site: Awaited<ReturnType<typeof emptyPreview>>;
  test.beforeAll(async ({}, info) => {
    site = await emptyPreview(info.outputPath('phase-7-nav'));
  });
  test.afterAll(async () => { await site?.stop(); });
  test.use({ javaScriptEnabled: false });

  test('EV7-20/EC-29/EC-39: changes and exports are discoverable without changing the main nav', async ({ page }) => {
    const basePath = new URL(site.home).pathname;
    const changesHref = `${basePath}changes/`;
    const exportsHref = `${basePath}exports/`;
    const changes = () => page.locator(
      `main a[href="${changesHref}"], footer a[href="${changesHref}"]`,
    );
    const exports = () => page.locator(
      `main a[href="${exportsHref}"], footer a[href="${exportsHref}"]`,
    );

    for (const path of ['', 'methodology/']) {
      await page.goto(`${site.home}${path}`);
      const mainNav = page.getByRole('navigation', { name: 'Main' });
      await expect(mainNav.getByRole('link')).toHaveText(['Home', 'Models']);
      await expect(mainNav.locator('a[href$="/changes/"], a[href$="/exports/"]')).toHaveCount(0);
      await expect(changes().first()).toBeVisible();
      await expect(exports().first()).toBeVisible();
    }

    await page.goto(site.home);
    await expect(page.getByRole('main')).toContainText('No changes yet');
    await changes().first().click();
    await expect(page).toHaveURL(`${site.home}changes/`);
    await expect(page.getByRole('main')).toContainText('No changes yet');

    await page.goto(site.home);
    await exports().first().click();
    await expect(page).toHaveURL(`${site.home}exports/`);
    await expect(page.getByRole('main')).not.toContainText('Page not found');
  });
});

test.describe('Phase 7 reviewed release', () => {
  test.use({ javaScriptEnabled: false });
  test('EV7-14/15/16: a correction updates downloads but preserves the dated weekly comparison', async ({ page, request }, info) => {
    test.setTimeout(60000);
    // Exercise the real build hook, filesystem inputs and endpoints on the project drive.
    const root = info.outputPath('release');
    const { snapshots, outDir, build } = releaseSite(root);
    const first = approvedCatalog(historyCatalog());
    const changed = removeListing(updateListing(approvedCatalog(historyCatalog(P7_WEEK2, 'second')),
      'alpha-paid', listing => { listing.offer.inputPerMillion = '0.40'; }), 'beta-free');
    const second = updateScore(changed, 'score-alpha', score => {
      score.value = 84;
      score.evaluatedAt = P7_WEEK2;
    });
    const repriced = updateListing(second, 'alpha-paid', listing => { listing.offer.inputPerMillion = '0.55'; });
    const corrected = updateScore(repriced, 'score-alpha', score => { score.value = 87; });
    corrected.release.releaseId = 'second-corrected';
    corrected.release.asOf = '2026-01-14T12:00:00.000Z';
    writeFileSync(join(root, 'data/catalog.json'), JSON.stringify(corrected));
    writeFileSync(join(root, 'data/release.json'), JSON.stringify(corrected.release));
    const frozen = [second, first].map(input => JSON.stringify(buildSnapshot(input)));
    frozen.forEach((bytes, i) => writeFileSync(join(snapshots, `${i}.json`), bytes));
    const { coverage } = recommendCatalog(corrected, { nowMs: Date.parse(corrected.release.asOf) });
    expect(coverage.rows).toHaveLength(15);
    const readHome = () => readFileSync(join(outDir, 'index.html'), 'utf8');
    build();
    const firstHome = readHome();
    const downloads = ['catalog.json', 'models.csv', 'listings.csv', 'scores.csv', 'evidence.csv', 'manifest.json'];
    const readExports = () => downloads.map(name => readFileSync(join(outDir, 'exports', name), 'utf8'));
    const baseline = readExports();
    writeFileSync(join(outDir, 'exports/obsolete.csv'), 'stale');
    build();
    expect(readHome()).toBe(firstHome);
    expect(readExports()).toEqual(baseline);
    expect(readdirSync(join(outDir, 'exports')).sort()).toEqual([...downloads, 'index.html'].sort());
    expect(readdirSync(snapshots).map(file => readFileSync(join(snapshots, file), 'utf8'))).toEqual(frozen);
    const server = await preview({ outDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
    try {
      const base = `http://127.0.0.1:${server.port}/ai-model-chooser/`;
      const main = page.getByRole('main');
      await page.goto(base);
      const index = buildHomeIndex(corrected);
      expect(JSON.parse(await page.locator('#home-index').innerText())).toEqual(index);
      for (const row of coverage.rows) {
        const entries = index.views[row.taskId][row.access];
        expect(entries.slice(0, 3).map(entry => entry.modelId)).toEqual(row.topPicks);
        if (!entries.length) expect(row.gap || Object.keys(row.exclusions).length).toBeTruthy();
        for (const entry of entries) expect(index.reasons[entry.whyId].evidenceIds.length).toBeGreaterThan(0);
      }
      for (const path of ['', 'changes/']) {
        await page.goto(base + path);
        const history = main.getByRole('region', { name: 'Weekly changes' });
        for (const value of [P7_WEEK1, P7_WEEK2, '0.25', '0.40', 'beta-free']) await expect(history).toContainText(value);
        await expect(history).not.toContainText('0.55');
        await expect(history).toContainText('USD 0.25 per million tokens');
        await expect(history).toContainText('Independent');
        await expect(history).toContainText('80 → 84');
        await expect(history).toContainText(OWNER_ATTRIBUTION);
        await expect(history.locator('a[href="https://source-owner.example/terms"]').first()).toBeVisible();
        await expect(history.getByRole('link', { name: /Removal confirmed/ }))
          .toHaveAttribute('href', 'https://evidence.example/ended/beta-free');
        await expect(history.locator('a[href*="/models/beta/"]')).toHaveCount(0);
        await expect(history.locator('a[href^="/ai-model-chooser/models/alpha/"]').first()).toBeVisible();
      }
      await main.getByRole('region', { name: 'Weekly changes' })
        .getByRole('link', { name: /Alpha · Metered/ }).click();
      await expect(page).toHaveURL(`${base}models/alpha/#listing-alpha-paid`);
      await expect(main.locator('#listing-alpha-paid')).toContainText('0.55');
      await expect(main).toContainText('87 (standard)');
      for (const path of ['methodology/', 'exports/']) {
        await page.goto(base + path);
        await expect(main).toContainText('second-corrected');
      }
      const manifest = JSON.parse(baseline[5]);
      await expect(main.locator('time')).toHaveAttribute('datetime', manifest.releaseDate);
      for (const value of [manifest.schemaVersion, manifest.units.price, OWNER_ATTRIBUTION, 'Omissions']) {
        await expect(main).toContainText(value);
      }
      expect((await request.get(`${base}exports/obsolete.csv`)).status()).toBe(404);
      for (const [index, name] of downloads.entries()) {
        const href = await main.getByRole('link', { name, exact: true }).getAttribute('href');
        expect(href).toBe(`/ai-model-chooser/exports/${name}`);
        if (!href) throw new Error(`Missing link to ${name}`);
        const response = await request.get(new URL(href, base).href);
        expect(response.ok()).toBe(true);
        expect(await response.text()).toBe(baseline[index]);
      }
      expect(baseline[2]).toContain('0.55');
      expect(baseline[3]).toContain('benchmark-eval-coding,87,standard');
      expect(JSON.parse(baseline[5]).releaseId).toBe('second-corrected');
    } finally {
      await server.stop();
    }
    writeFileSync(join(root, 'data/release.json'), JSON.stringify(second.release));
    expect(build).toThrow(/releaseId/);
    writeFileSync(join(root, 'data/release.json'), JSON.stringify(corrected.release));
    rmSync(join(root, 'src/pages/exports/[file].ts'));
    expect(build).toThrow(/catalog\.json/);
  });

  test('EV7-01/14/18/19: four frozen weeks, obsolete targets and expiry without scripts', async ({ page }, info) => {
    test.setTimeout(60000);
    const root = info.outputPath('weekly');
    const { snapshots, outDir, build } = releaseSite(root);
    const first = approvedCatalog(historyCatalog());
    const second = approvedCatalog(historyCatalog(P7_WEEK2, 'second'));
    const third = approvedCatalog(historyCatalog(P7_WEEK3, 'third'));
    third.models = third.models.map(model => model.id === 'beta' ? { ...model, slug: 'obsolete-beta' } : model);
    const last = removeListing(approvedCatalog(historyCatalog(P7_WEEK4, 'fourth')), 'beta-free');
    last.models = last.models.filter(model => model.id !== 'beta');
    last.scores = last.scores.filter(score => score.modelId !== 'beta');
    last.evidence.push({ id: 'ended-beta', scope: 'model:beta', fields: ['removed'],
      observedAt: P7_WEEK4, url: 'https://evidence.example/ended/beta', sourceId: 'source-owner' });
    const extra = last.listings.find(listing => listing.id === 'alpha-flex');
    if (!extra) throw new Error('Missing paid listing');
    last.listings.push({ ...extra, id: 'new-plan', externalProductId: 'new-plan', plan: 'New plan' });
    const final = updateListing(last, 'alpha-free', listing => {
      listing.offer.verifiedAt = '2026-02-01T12:00:00.000Z';
      listing.offer.reviewBy = P7_WEEK4;
    });
    const frozen = new Map<string, string>();
    for (const [i, catalog] of [first, second, third, final].entries()) {
      const file = join(snapshots, `${4 - i}.json`);
      const bytes = JSON.stringify(buildSnapshot(catalog));
      frozen.set(file, bytes);
      writeFileSync(file, bytes);
      writeFileSync(join(root, 'data/catalog.json'), JSON.stringify(catalog));
      writeFileSync(join(root, 'data/release.json'), JSON.stringify(catalog.release));
      build();
      expect(readdirSync(snapshots)).toHaveLength(i + 1);
      for (const [name, original] of frozen) expect(readFileSync(name, 'utf8')).toBe(original);
      const server = await preview({ outDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
      try {
        const base = `http://127.0.0.1:${server.port}/ai-model-chooser/`;
        for (const path of ['', 'changes/']) {
          await page.goto(base + path);
          const history = page.getByRole('region', { name: 'Weekly changes' });
          if (i < 2) await expect(history).toContainText('No changes yet');
          if (i > 0) {
            await expect(history).toContainText([P7_WEEK1, P7_WEEK2, P7_WEEK3][i - 1]);
            await expect(history).toContainText(catalog.release.asOf);
          }
          if (i !== 3) continue;
          await expect(history.getByRole('article')).toHaveCount(3);
          await expect(history).toContainText('Removed model: Beta');
          await expect(history).toContainText('Removed listing: Beta');
          await expect(history.locator('a[href*="/models/obsolete-beta/"], a[href*="/models/beta/"]')).toHaveCount(0);
          await expect(history.getByRole('link', { name: /New plan/ }))
            .toHaveAttribute('href', '/ai-model-chooser/models/alpha/#listing-new-plan');
          await expect(history).not.toContainText('alpha-free');
          if (!path) await expect(page.locator('#coding-free a[href*="/alpha-free"]')).toHaveCount(0);
        }
        if (i === 3) {
          await page.goto(`${base}models/alpha/`);
          await expect(page.locator('#listing-new-plan')).toBeVisible();
          await expect(page.locator('#listing-alpha-free')).toBeVisible();
          await expect(page.locator('#listing-alpha-free a[href*="provider.example"]')).toHaveCount(0);
        }
      } finally {
        await server.stop();
      }
    }
  });
});
