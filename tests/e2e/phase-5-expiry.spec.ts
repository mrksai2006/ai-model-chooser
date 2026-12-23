import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { preview } from 'astro';
import { buildHomeIndex } from '../../src/build/home-index.ts';
import { P4_T0_MS as T0 } from '../fixtures/phase-4/catalog.ts';
import { HOUR, loadProductionCatalog } from '../fixtures/phase-5/f2.ts';
import { fixtureBuild } from '../fixtures/phase-5/preview';

test('EV5-05 input: F2 includes a reserve, two A routes and paid-only Max evidence for B', () => {
  const index = buildHomeIndex(loadProductionCatalog().data);
  expect(index.asOf).toBe('2026-01-05T12:00:00.000Z');
  expect(index.views.coding.free.map(({ modelId, listingIds, whyId }) =>
    [modelId, listingIds, index.reasons[whyId].taskFit])).toEqual([
    ['A', ['A1', 'A2'], 1], ['C', ['C1'], 0.5], ['D', ['D1'], 0.25], ['E', ['E1'], 0],
  ]);
  expect(index.exclusions.coding.free).toEqual({ variant_unavailable: 1 });
  expect(index.views.coding.paid.map(({ modelId }) => modelId)).toEqual([...'ABCDE']);
  expect(index.reasons[index.views.coding.paid[1].whyId].variants).toEqual(['max']);
  expect(['A1', 'A2', 'E1'].map((id) => index.listings[id].validUntil)).toEqual([
    '2026-01-05T13:00:00.000Z', '2026-01-05T14:00:00.000Z', '2026-01-05T15:00:00.000Z',
  ]);
});

async function checkPicks(page: Page, routes: string[]) {
  const results = page.locator('#coding-free');
  const cards = results.getByRole('article');
  await expect(cards, `Coding/Free at ${await page.evaluate(() => new Date().toISOString())}`)
    .toHaveCount(routes.length);
  await expect(results.getByRole('link', { name: /try it/i })).toHaveCount(routes.length);
  const fits: Record<string, string> = { A: '1', C: '0.5', D: '0.25', E: '0' };
  for (const [position, id] of routes.entries()) {
    const card = cards.nth(position);
    await expect(card).toContainText(`Model ${id[0]}`);
    await expect(card).toHaveAttribute('data-task-fit', fits[id[0]]);
    await expect(card.getByRole('link', { name: /try it/i })).toHaveAttribute(
      'href', `https://provider.example/${id}`,
    );
    await expect(card.getByText(`Limit ${id}`, { exact: false })).toBeVisible();
    if (id === 'A1' || id === 'A2') {
      const date = id === 'A1' ? '2026-01-05' : '2026-01-04';
      await expect(card.getByText(`Provider host-${id}`)).toBeVisible();
      await expect(card.locator(`time[datetime^="${date}T12:00:00"]`).first()).toBeVisible();
    }
  }
  if (routes.length === 2) {
    await expect(results.getByText(/\b(two|2)\b.{0,40}expir|expir.{0,40}\b(two|2)\b/i).first()).toBeVisible();
    await expect(results.getByText(/\b(one|1)\b.{0,40}variant|variant.{0,40}\b(one|1)\b/i).first()).toBeVisible();
  }
}

test('EV5-05: switch provider before promoting a reserve, then explain the Free shortfall', async (
  { page }, testInfo,
) => {
  const outDir = testInfo.outputPath('f2-site');
  await fixtureBuild({
    outDir, cacheDir: `${outDir}-astro-cache`, logLevel: 'error',
    vite: { resolve: { alias: [{
      find: /^.*\/build\/production-catalog(?:\.ts)?$/,
      replacement: fileURLToPath(new URL('../fixtures/phase-5/f2.ts', import.meta.url)),
    }] } },
  });
  const server = await preview({ outDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  try {
    const home = `http://127.0.0.1:${server.port}/ai-model-chooser/`;
    const requests: string[] = [];
    let loading = true;
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (loading && url.startsWith(home)) return route.continue();
      requests.push(url);
      return route.abort();
    });
    await page.clock.install({ time: T0 - 60_000 });
    await page.clock.pauseAt(T0);
    const start = async (time: number) => {
      // Reset between runs even when the next fragment is identical.
      await page.goto('about:blank');
      loading = true;
      await page.clock.setSystemTime(time);
      const response = await page.goto(`${home}#coding-free`);
      expect(response?.status()).toBe(200);
      loading = false;
      await checkPicks(page, ['A1', 'C1', 'D1']);
    };
    const cAction = page.locator('#coding-free a[href="https://provider.example/C1"]');
    await test.step('visible: check the last valid millisecond and the exact cutoff', async () => {
      await start(T0);
      await cAction.focus();
      for (const [before, after] of [
        [['A1', 'C1', 'D1'], ['A2', 'C1', 'D1']],
        [['A2', 'C1', 'D1'], ['C1', 'D1', 'E1']],
        [['C1', 'D1', 'E1'], ['C1', 'D1']],
      ]) {
        await page.clock.fastForward(HOUR - 1);
        await checkPicks(page, before);
        await page.clock.fastForward(1);
        await checkPicks(page, after);
        await expect(cAction).toBeFocused();
      }
    });
    await test.step('hidden: skip timers across two cutoffs, then restore visibility', async () => {
      await start(T0);
      await cAction.focus();
      const visibility = (hidden: boolean) => page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
        Object.defineProperty(document, 'visibilityState', {
          configurable: true, value: hidden ? 'hidden' : 'visible',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
      await visibility(true);
      await page.clock.setSystemTime(T0 + 2 * HOUR);
      await visibility(false);
      await checkPicks(page, ['C1', 'D1', 'E1']);
      await expect(cAction).toBeFocused();
      await page.clock.fastForward(HOUR);
      await checkPicks(page, ['C1', 'D1']);
    });
    await test.step('early clock: A1 must already qualify at the clamped release time', async () => {
      await start(T0 - HOUR);
    });
    expect(requests, 'provider traffic or post-load network attempts').toEqual([]);
  } finally {
    await server.stop();
  }
});
