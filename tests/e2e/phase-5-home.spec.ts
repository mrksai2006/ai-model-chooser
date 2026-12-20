import { expect, test, type Page } from '@playwright/test';
import { P4_T0_MS as T0, P4_DAY_MS } from '../fixtures/phase-4/catalog';
import { f1, marker } from '../fixtures/phase-5/f1';
import { homePreview } from '../fixtures/phase-5/preview';

const expected = [
  ['writing-resume', 'ECA', 'ECA', 'EBC'], ['coding', 'ACD', 'ACE', 'ABC'],
  ['reasoning-study', 'DEC', 'ECA', 'BDE'], ['chat', 'DAE', 'AEC', 'DAB'],
  ['vision', 'CDE', 'CEA', 'CBD'],
] as const;

async function selected(page: Page, id: string, picks: string) {
  const section = page.locator(`#${id}`);
  await expect(page).toHaveURL(new RegExp(`#${id}$`));
  await expect(section.locator('h2')).toBeFocused();
  await expect(page.locator('[data-results]:visible')).toHaveCount(1);
  await expect(page.getByRole('status')).toHaveText(
    `${(await section.locator('h2').innerText()).trim()}: ${picks.length} picks`,
  );
  await expect(section.getByRole('article').getByRole('heading')).toHaveText([...picks]);
  await expect(section.locator('[data-action]:visible')).toHaveCount(picks.length);
}

test.describe('Home with F1', () => {
  let site: Awaited<ReturnType<typeof homePreview>>;
  test.beforeAll(async ({}, info) => { site = await homePreview(f1(), info.outputPath('f1')); });
  test.afterAll(async () => { await site?.stop(); });
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(T0); // Date only. performance.now and animation frames stay real.
    await page.route('**/*', route => route.request().url().startsWith(site.home)
      ? route.continue() : route.abort());
  });

  test('EV5-04: 15 F1 selections and a valid empty result on throttled mobile', async (
    { page, browser }, info,
  ) => {
    const cdp = await page.context().newCDPSession(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750,
    });
    await page.goto(site.home);
    const requests: string[] = [];
    page.on('request', request => requests.push(request.url()));
    const durations: Record<string, number> = {};
    async function measure(id: string, picks: string) {
      const link = page.locator(`a[href="#${id}"]:visible`).first();
      const elapsed = await link.evaluate(async (element: HTMLAnchorElement) => {
        const start = performance.now();
        element.click();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return performance.now() - start;
      });
      durations[picks ? id : 'empty'] = Math.ceil(elapsed);
      await selected(page, id, picks);
      expect(elapsed).toBeLessThanOrEqual(5000);
      expect(requests).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    for (const [task, free, open, paid] of expected) {
      await measure(`${task}-free`, free);
      await measure(`${task}-open`, open);
      await measure(`${task}-paid`, paid);
    }
    await page.clock.setFixedTime(T0 + 15 * P4_DAY_MS);
    await measure('coding-free', '');
    await expect(page.locator('#coding-free [data-expired]')).toContainText('4 — offers expired');
    const log = { browser: browser.version(), durations, requests };
    console.log(JSON.stringify(log));
    await info.attach('mobile-measurements', { body: JSON.stringify(log), contentType: 'application/json' });
  });

  test('EV5-01/07/08: exact evidence, terms and literal imported text on each route', async ({ page }) => {
    const external: string[] = [];
    page.on('request', req => { if (!req.url().startsWith(site.home)) external.push(req.url()); });
    await page.goto(`${site.home}#coding-free`);
    const card = page.getByRole('article').first();
    await expect(card).toContainText(`Provider A1 ${marker}`);
    await expect(card).toContainText(`Limit A1 ${marker}`);
    await expect(card).toContainText('Provider signup required: No');
    await expect(card).toContainText('Provider trains on your data: Unknown');
    await expect(card.getByText(/Remove personal/)).toBeVisible();
    await card.getByText('Why this pick?').press('Enter');
    const why = card.locator('[data-why]');
    for (const text of [`coding proxy ${marker}`, 'Synthetic eval-coding v2026.1',
      '50 percent · standard', 'Weight: 100% · Independent', 'coding-A-run', 'Jan 2, 2026']) {
      await expect(why).toContainText(text);
    }
    await expect(why.getByRole('link')).toHaveAttribute('href', 'https://evidence.example/score/score-A-eval-coding');
    await page.getByRole('link', { name: 'Open', exact: true }).press('Enter');
    await expect(card).toContainText('License A · restricted');
    await expect(card).toContainText('Setup difficulty: moderate');
    await card.getByText('Setup steps').press('Enter');
    await expect(card.getByRole('listitem').filter({ hasText: 'Install A' })).toBeVisible();
    await page.getByRole('link', { name: 'Paid', exact: true }).click();
    for (const text of ['Input: USD 0 per million', 'Output: — per million',
      'Prices checked', 'Provider signup required: Yes', 'Provider trains on your data: No']) {
      await expect(card).toContainText(text);
    }
    await expect(card.getByRole('link', { name: 'Try it' })).toHaveAttribute('href', 'https://provider.example/A-api');
    await page.getByRole('link', { name: 'Chat', exact: true }).click();
    const chatA = page.getByRole('article').nth(1);
    await chatA.getByText('Why this pick?').press('Enter');
    await expect(chatA.locator('[data-why]')).toContainText('chat-A-run');
    await expect(page.locator('details[open]:visible')).toHaveCount(1);
    const ids = await page.locator('[id]').evaluateAll(nodes => nodes.map(node => node.id));
    expect(new Set(ids).size).toBe(ids.length);
    await expect(page.locator('#marker')).toHaveCount(0);
    expect(external).toEqual([]);
  });

  test('EV5-02/10/11: Free first, deep links, repeated selection and history', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    for (const hash of ['unknown-free', 'coding-unknown', 'coding-%ZZ', 'main']) {
      await page.goto(`${site.home}#${hash}`);
      await expect(page.locator('[data-task][aria-current]')).toHaveCount(0);
    }
    await page.goto(`${site.home}#coding-open`);
    await selected(page, 'coding-open', 'ACE');
    const press = (name: string) => page.getByRole('link', { name, exact: true }).press('Enter');
    await press('Free');
    await press('Paid');
    await press('Chat');
    await press('Chat');
    await selected(page, 'chat-free', 'DAE');
    await page.goBack();
    await selected(page, 'coding-paid', 'ABC');
    await page.goForward();
    await selected(page, 'chat-free', 'DAE');
    await page.goto(`${site.home}#coding-%ZZ`);
    await press('Coding');
    await selected(page, 'coding-free', 'ACD');
    expect(errors).toEqual([]);
  });

  test('EV5-03: dated snapshot, anchors, evidence and provider link without JS', async ({ browser }) => {
    const page = await browser.newPage({ javaScriptEnabled: false });
    try {
      await page.route('https://**/*', route => route.abort());
      await page.goto(site.home);
      await page.getByRole('link', { name: 'Coding', exact: true }).click();
      await expect(page).toHaveURL(`${site.home}#coding-free`);
      const section = page.locator('#coding-free');
      await expect(section).toContainText('Dated snapshot: Jan 5, 2026');
      const card = section.getByRole('article').first();
      await expect(card).toContainText('Checked Jan 5, 2026');
      await expect(card).toContainText('Check again by Jan 19, 2026');
      await card.getByText('Why this pick?').click();
      await expect(card.getByText(/coding-A-run/)).toBeVisible();
      const request = page.waitForRequest('https://provider.example/A1');
      await card.getByRole('link', { name: 'Try it' }).click();
      await request;
    } finally { await page.close(); }
  });
});
