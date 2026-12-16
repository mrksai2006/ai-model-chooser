import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

async function decodes(image: Locator): Promise<boolean> {
  return image.evaluate(async (element: HTMLImageElement) => {
    try {
      await element.decode();
      return element.naturalWidth > 0 && element.naturalHeight > 0;
    } catch {
      return false;
    }
  });
}

test('EV1-03, EV1-08, EV1-10: direct loads, assets and canonical URL under the Pages base', async (
  { page, baseURL },
  testInfo,
) => {
  const base = new URL('./', baseURL);
  expect(base.pathname).toBe('/ai-model-chooser/');
  const requests: { status: number | 'failed'; url: string }[] = [];
  page.on('response', (response) => {
    requests.push({ status: response.status(), url: response.url() });
  });
  page.on('requestfailed', (request) => {
    requests.push({ status: 'failed', url: request.url() });
  });

  const nav = page.getByRole('navigation', { name: 'Main' });
  const home = nav.getByRole('link', { name: 'Home' });
  const models = nav.getByRole('link', { name: 'Models' });
  const logo = page.locator('header img[src="/ai-model-chooser/mark.svg"]');

  await page.goto('./');
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(nav).toHaveCSS('display', 'flex');
  expect(await decodes(logo), 'Home logo').toBe(true);
  expect(await decodes(page.locator('main img')), 'Home illustration').toBe(true);
  const viewModels = page.getByRole('link', { name: 'View models' });
  await expect(viewModels).toHaveAttribute('href', new URL('models/', base).pathname);

  await models.click();
  await expect(page).toHaveURL('models/');
  await page.reload();
  await expect(models).toHaveAttribute('aria-current', 'page');
  await expect(nav).toHaveCSS('display', 'flex');
  expect(await decodes(logo), 'Models logo after reload').toBe(true);
  await home.click();
  await expect(page).toHaveURL('./');

  await page.goto('models/');
  await expect(page.getByRole('heading', { name: 'Models' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://mrksai2006.github.io/ai-model-chooser/models/',
  );

  await testInfo.attach('preview-requests', {
    body: JSON.stringify(requests, null, 2),
    contentType: 'application/json',
  });
  for (const { url, status } of requests) {
    expect(url.startsWith(base.href), url).toBe(true);
    expect([200, 304], url).toContain(status);
  }
});

for (const asset of ['**/*.css', '**/mark.svg']) {
  test(`EV1-10: detect HTML returned with HTTP 200 for ${asset}`, async ({ page }) => {
    await page.route(asset, (route) => route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Fallback</title>',
    }));
    await page.goto('./');

    const nav = page.getByRole('navigation', { name: 'Main' });
    const logo = page.locator('header img');
    if (asset === '**/*.css') {
      await expect(nav).not.toHaveCSS('display', 'flex');
      expect(await decodes(logo)).toBe(true);
    } else {
      await expect(nav).toHaveCSS('display', 'flex');
      expect(await decodes(logo)).toBe(false);
    }
  });
}

async function checkNavigation(page: Page, current: string) {
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText(['Home', 'Models']);
  await expect(nav.locator('[aria-current="page"]')).toHaveAccessibleName(current);
}

test.describe('EV1-11: keyboard navigation without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('Enter opens Models and returns to Home', async ({ page }) => {
    await page.goto('./');
    await checkNavigation(page, 'Home');
    for (const [name, path] of [['Models', 'models/'], ['Home', './']]) {
      const link = page.getByRole('navigation').getByRole('link', { name });
      const links = await page.getByRole('link').count();
      for (let i = 0; i < links; i++) {
        await page.keyboard.press('Tab');
        if (await link.evaluate((element) => element === document.activeElement)) break;
      }
      await expect(link).toBeFocused();
      await expect(link).not.toHaveCSS('outline-width', '0px');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(path);
      await checkNavigation(page, name);
    }
  });
});
