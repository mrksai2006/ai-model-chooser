import { expect, test } from '@playwright/test';

test('navigation, direct loads and assets work under the Pages base', async (
  { page, baseURL },
  testInfo,
) => {
  const base = new URL('./', baseURL);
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

  await page.goto('./');
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(nav).toHaveCSS('display', 'flex');
  const viewModels = page.getByRole('link', { name: 'View models' });
  await expect(viewModels).toHaveAttribute('href', new URL('models/', base).pathname);

  await models.click();
  await expect(page).toHaveURL('models/');
  await page.reload();
  await expect(models).toHaveAttribute('aria-current', 'page');
  await expect(nav).toHaveCSS('display', 'flex');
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
