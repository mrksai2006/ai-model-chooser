import { expect, test, type Locator, type Page } from '@playwright/test';

import { P4_T0_MS as T0 } from '../fixtures/phase-4/catalog';
import { homePreview } from '../fixtures/phase-5/preview';
import { PHASE6_ALL_MODEL_NAMES, phase6Catalog } from '../fixtures/phase-6/catalog';

let site: Awaited<ReturnType<typeof homePreview>>;

test.describe('Phase 6 critical catalog behavior', () => {
  test.beforeAll(async ({}, info) => {
    site = await homePreview(phase6Catalog(), info.outputPath('phase-6-critical'));
  });

  test.afterAll(async () => {
    await site?.stop();
  });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(T0);
    await page.route('**/*', route => route.request().url().startsWith(site.home)
      ? route.continue()
      : route.abort());
  });

  test('EV6-01/02/09: filters require one complete listing, not attributes from different routes', async ({
    page,
  }) => {
    await openCatalog(page);
    await expectModels(page, [...PHASE6_ALL_MODEL_NAMES]);

    await accessGroup(page).getByRole('checkbox', { name: 'Free', exact: true }).check();
    await capabilitiesGroup(page).getByRole('checkbox', { name: 'Vision', exact: true }).check();

    // Split Route's free route is text-only and its Vision route is Paid.
    // Image Generator has image generation, not image understanding.
    await expectModels(page, [
      'Boundary Exact',
      'Boundary Under',
      'Control Vision',
      'Train Unknown',
      'Train Yes',
    ]);

    await capabilitiesGroup(page).getByRole('checkbox', { name: 'Long context', exact: true }).check();
    await expectModels(page, [
      'Boundary Exact',
      'Control Vision',
      'Train Unknown',
      'Train Yes',
    ]);

    await trainingGroup(page).getByRole('checkbox', { name: 'No', exact: true }).check();
    await expectModels(page, ['Boundary Exact', 'Control Vision']);

    // Provider selections OR together while still AND-ed with the other groups.
    await providerGroup(page).getByRole('checkbox', { name: 'Zenith Labs', exact: true }).check();
    await expectModels(page, ['Boundary Exact']);
    await providerGroup(page).getByRole('checkbox', { name: 'Nebula Cloud', exact: true }).check();
    await expectModels(page, ['Boundary Exact', 'Control Vision']);

    await reset(page).click();
    await expectModels(page, [...PHASE6_ALL_MODEL_NAMES]);
    for (const checkbox of [
      accessGroup(page).getByRole('checkbox', { name: 'Free', exact: true }),
      capabilitiesGroup(page).getByRole('checkbox', { name: 'Vision', exact: true }),
      capabilitiesGroup(page).getByRole('checkbox', { name: 'Long context', exact: true }),
      trainingGroup(page).getByRole('checkbox', { name: 'No', exact: true }),
      providerGroup(page).getByRole('checkbox', { name: 'Zenith Labs', exact: true }),
      providerGroup(page).getByRole('checkbox', { name: 'Nebula Cloud', exact: true }),
    ]) {
      await expect(checkbox).not.toBeChecked();
    }

    // Split Route qualifies only through its separate Paid Vision route.
    await accessGroup(page).getByRole('checkbox', { name: 'Paid', exact: true }).check();
    await capabilitiesGroup(page).getByRole('checkbox', { name: 'Vision', exact: true }).check();
    await trainingGroup(page).getByRole('checkbox', { name: 'No', exact: true }).check();
    await expectModels(page, ['Split Route']);
  });

  test('EV6-04/08: search matches literal fields locally and never leaks query text', async ({
    page,
  }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));

    const search = await openCatalog(page);
    await expectModels(page, [...PHASE6_ALL_MODEL_NAMES]);
    const catalogUrl = page.url();

    const requests: string[] = [];
    page.on('request', request => requests.push(request.url()));

    await search.fill('sPlIt RoUtE');
    await expectModels(page, ['Split Route']);
    await expect(page).toHaveURL(catalogUrl);

    await search.fill('aLpHa LaBs');
    await expectModels(page, ['Control Vision']);
    await expect(page).toHaveURL(catalogUrl);

    await search.fill('  zEnItH lAbS  ');
    await expectModels(page, ['Boundary Exact']);
    await expect(page).toHaveURL(catalogUrl);

    // Provider search follows the current listing conditions: Zenith Labs only
    // has a Free listing, so it must not match while Paid is selected.
    await search.fill('');
    await accessGroup(page).getByRole('checkbox', { name: 'Paid', exact: true }).check();
    await search.fill('Zenith Labs');
    await expectModels(page, []);
    await expect(page).toHaveURL(catalogUrl);

    await reset(page).click();
    await expectModels(page, [...PHASE6_ALL_MODEL_NAMES]);
    await expect(search).toHaveValue('');

    await search.fill('.*');
    await expectModels(page, []);

    const marker = '<img id="search-marker" src="https://marker.example/x">';
    await search.fill(marker);
    await expectModels(page, []);
    await expect(page.locator('#search-marker')).toHaveCount(0);
    expect(page.url()).not.toContain(encodeURIComponent(marker));
    expect(new URL(page.url()).search).toBe('');

    const stored = await page.evaluate(() => ({
      localStorage: Object.fromEntries(
        Object.keys(localStorage).map(key => [key, localStorage.getItem(key)]),
      ),
      sessionStorage: Object.fromEntries(
        Object.keys(sessionStorage).map(key => [key, sessionStorage.getItem(key)]),
      ),
    }));
    expect(JSON.stringify(stored)).not.toContain('search-marker');
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('EV6-03/10/25: price sorts use numeric matching offers with unknowns last and stable ties', async ({
    page,
  }) => {
    await openCatalog(page);
    await expectModels(page, [...PHASE6_ALL_MODEL_NAMES]);

    const unrated = page.locator('main article').filter({ hasText: 'Aardvark Local' });
    await expect(unrated).toHaveCount(1);
    await expect(unrated).toContainText(/unrated/i);

    await accessGroup(page).getByRole('checkbox', { name: 'Paid', exact: true }).check();
    await expectModels(page, [
      'Alpha Tie',
      'Euro Offer',
      'Inquiry Only',
      'Price A',
      'Price B',
      'Price C',
      'Split Route',
      'Zeta Tie',
    ]);

    await sortBy(page, 'Input price');
    await expectModels(page, [
      'Zeta Tie',
      'Alpha Tie',
      'Price A',
      'Price B',
      'Split Route',
      'Price C',
      'Euro Offer',
      'Inquiry Only',
    ]);
    const split = page.locator('main article').filter({
      has: page.getByRole('heading', { name: 'Split Route', exact: true }),
    });
    await expect(split).toHaveCount(1);
    await expect(split).toContainText('Orbit API');
    await expect(split).toContainText(/11/);

    await sortBy(page, 'Output price');
    await expectModels(page, [
      'Price C',
      'Price B',
      'Price A',
      'Split Route',
      'Zeta Tie',
      'Alpha Tie',
      'Euro Offer',
      'Inquiry Only',
    ]);
    await expect(split).toContainText(/21/);
  });
});

function accessGroup(page: Page): Locator {
  return page.getByRole('group', { name: /access/i });
}

function capabilitiesGroup(page: Page): Locator {
  return page.getByRole('group', { name: /capabilities/i });
}

function trainingGroup(page: Page): Locator {
  return page.getByRole('group', { name: /trains on data/i });
}

function providerGroup(page: Page): Locator {
  return page.getByRole('group', { name: /providers?/i });
}

function reset(page: Page): Locator {
  return page.getByRole('button', { name: /reset/i });
}

async function openCatalog(page: Page): Promise<Locator> {
  await page.goto(`${site.home}models/`);
  const search = page.getByRole('searchbox', { name: /search/i });
  await expect(search).toBeVisible({ timeout: 10_000 });
  return search;
}

async function cardNames(page: Page): Promise<string[]> {
  return page.locator('main article').evaluateAll(nodes => nodes
    .filter(node => !node.hasAttribute('hidden'))
    .map(node => node.querySelector('h2, h3, h4')?.textContent?.trim() ?? '')
    .filter(Boolean));
}

async function expectModels(page: Page, expected: readonly string[]): Promise<void> {
  await expect.poll(() => cardNames(page), { timeout: 10_000 }).toEqual([...expected]);
  const status = page.getByRole('status').first();
  if (expected.length === 0) {
    await expect(status).toContainText(/0\s+models?|no\s+models/i);
  } else {
    await expect(status).toContainText(
      new RegExp(`\\b${expected.length}\\s+(?:matching\\s+)?models?\\b`, 'i'),
    );
  }
}

async function sortBy(page: Page, optionName: string): Promise<void> {
  const select = page.getByLabel(/sort/i);
  const option = select.locator('option').filter({ hasText: new RegExp(optionName, 'i') }).first();
  const value = await option.getAttribute('value');
  if (value === null) throw new Error(`Missing sort option: ${optionName}`);
  await select.selectOption(value);
}
