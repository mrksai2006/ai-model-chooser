import { expect, test } from '@playwright/test';
import { isoAtOffset, P4_T0_MS as T0 } from '../fixtures/phase-4/catalog';
import { f2Catalog, HOUR } from '../fixtures/phase-5/f2';
import { emptyPreview, homePreview } from '../fixtures/phase-5/preview';
import { caveat, detailCatalog, modelName, providerLabel } from '../fixtures/phase-6/details';

test.describe('Phase 6 reviewed fixture', () => {
  let site: Awaited<ReturnType<typeof homePreview>>;
  test.beforeAll(async ({}, info) => {
    site = await homePreview(detailCatalog(), info.outputPath('details'));
  });
  test.afterAll(async () => { await site?.stop(); });
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(T0); });

  test('EV6-04/07/11: recognized filters survive, search is private, reset restores browsing', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const url = `${site.home}models/`;
    const requests: string[] = [];
    const logs: string[] = [];
    page.on('console', event => logs.push(event.text()));
    page.on('request', request => requests.push(request.url()));
    await page.goto(`${url}#access=paid,obsolete&sort=context&unknown=value`);
    await expect(page.getByRole('checkbox', { name: 'Paid', exact: true })).toBeChecked();
    await expect(page.getByRole('status')).toHaveText('1 model');
    await expect(page.getByRole('article')).toContainText(providerLabel);
    await expect(page.locator('#bad-provider')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole('checkbox', { name: 'Long context' }).check();
    const search = page.getByRole('searchbox');
    await search.fill('unmatched-visitor-query');
    await expect(page.getByRole('status')).toHaveText('0 models — No models match these filters or search.');
    await expect(page.getByRole('link', { name: /Link to these filters/ })).toHaveAttribute('href',
      '#access=paid&capability=long-context&sort=context');
    await expect(page).toHaveURL(`${url}#access=paid&sort=context`);
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('status')).toHaveText('2 models');
    await expect(search).toHaveValue('');
    await expect(page.getByRole('combobox')).toHaveValue('name');
    expect([...requests, ...logs].join(' ')).not.toMatch(/unmatched-visitor-query|unwanted/);
  });

  test('EV6-05/06/12/13/15: Home → canonical release → citation and methodology → Back', async ({ page }) => {
    await page.goto(`${site.home}#coding-paid`);
    const view = page.locator('#coding-paid');
    await view.getByRole('link', { name: modelName }).click();
    const url = `${site.home}models/demo-release/`;
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(modelName);
    const hub = page.locator('[data-provider-group="hub"]');
    await expect(hub.locator('[data-route-group]')).toHaveCount(3);
    await expect(hub.locator('[data-listing-detail]')).toHaveCount(5);
    const talk = hub.locator('[data-listing-detail="talk"]');
    await expect(talk).toContainText('Ten messages');
    await expect(talk).toContainText('Provider trains on your data: Yes');
    await expect(talk.getByRole('link', { name: 'Try it' })).toHaveAttribute('href', 'https://provider.example/talk');
    const api = hub.locator('[data-listing-detail="pay"]');
    await expect(api).toContainText('USD 0.25');
    await expect(api).toContainText('Provider trains on your data: No');
    await expect(api).not.toContainText('Ten messages');
    await expect(hub.locator('[data-listing-detail="install"]')).toContainText('Demo license');
    for (const id of ['old', 'stale']) {
      const reference = hub.locator(`[data-listing-detail="${id}"]`);
      await expect(reference.locator('[data-reference]')).toBeVisible();
      await expect(reference.locator('[data-current-badge], [data-action]')).toHaveCount(0);
    }
    await expect(page.locator('[data-score]')).toHaveCount(3);
    const speed = page.locator('[data-score="score-featured-speed"]');
    await expect(speed).toContainText('1.25 (standard) · seconds');
    await expect(speed).toContainText('Self-reported');
    await expect(speed).toContainText('single-turn');
    await expect(speed).toContainText('run-2');
    const fallback = page.locator('[data-alternative-context="coding-paid"]');
    await expect(fallback.getByRole('link')).toHaveAttribute('href', '/ai-model-chooser/models/#access=paid&task=coding');
    await expect(page.locator('[data-alternative-context="chat-free"] li')).toHaveText(['second']);
    await page.route('https://evidence.example/**', route => route.fulfill({ body: 'Synthetic citation' }));
    await speed.getByRole('link').click();
    await expect(page).toHaveURL('https://evidence.example/score/score-featured-speed');
    await page.goBack();
    await page.getByRole('main').getByRole('link', { name: 'Methodology' }).click();
    await expect(page.locator('[data-methodology-task="coding"]')).toContainText(caveat);
    await page.goBack();
    await expect(page).toHaveURL(url);
    await page.goBack();
    await expect(page).toHaveURL(`${site.home}#coding-paid`);
    await expect(view).toBeVisible();
  });

  test('EV6-07/17: markup stays inert and the visible correction matches both mail fields', async ({ page }) => {
    await page.goto(`${site.home}models/`);
    await page.getByRole('searchbox').fill('Example Developer');
    await page.getByRole('link', { name: modelName }).click();
    const link = page.getByRole('link', { name: 'Report wrong data' });
    const href = await link.getAttribute('href');
    const mail = new URL(href ?? '');
    expect(mail.protocol).toBe('mailto:');
    const body = `Model: ${modelName}\nWhat's wrong: `;
    expect([...mail.searchParams]).toEqual([['subject', `Data correction: ${modelName}`], ['body', body]]);
    expect(await page.locator('[data-correction-body]').textContent()).toBe(body);
    await expect(page.locator('[data-correction-subject]')).toHaveText(`Data correction: ${modelName}`);
    await expect(page.locator('[data-correction]')).toContainText('shares your email address');
    await expect(page.locator('#bad-provider, form, input, textarea')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  });

  test.describe('static evidence', () => {
    test.use({ javaScriptEnabled: false });
    test('EV6-16: selected recipe, limits, coverage and privacy work without scripts', async ({ page }) => {
      await page.goto(`${site.home}#coding-free`);
      const why = page.locator('#coding-free [data-why]').first();
      await why.locator('summary').click();
      await expect(why).toContainText(caveat);
      await expect(why).toContainText('75%');
      await page.goto(`${site.home}methodology/`);
      const coding = page.locator('[data-methodology-task="coding"]');
      for (const text of [caveat, 'recipe-coding v2', 'quality: 75%', 'speed: 25%']) {
        await expect(coding).toContainText(text);
      }
      await expect(page.locator('[data-methodology-task="vision"]')).toContainText('No approved');
      for (const text of ['14 days', '30 days', '90 days', '200,000 tokens', 'Publisher source-owner']) {
        await expect(page.getByRole('main')).toContainText(text);
      }
      await page.goto(`${site.home}about/`);
      await expect(page.getByRole('main')).toContainText('2 model releases');
      await page.goto(`${site.home}disclaimer/`);
      await expect(page.getByRole('main')).toContainText('Not affiliated');
      await expect(page.getByRole('main')).toContainText('remove personal');
      await page.goto(`${site.home}models/demo-release/`);
      await expect(page.locator('[data-correction-fallback]')).toBeVisible();
      await expect(page.locator('[data-score]')).toHaveCount(3);
    });
  });
});

test.describe('Phase 6 simultaneous cutoffs', () => {
  let site: Awaited<ReturnType<typeof homePreview>>;
  test.beforeAll(async ({}, info) => {
    const data = detailCatalog();
    for (const item of data.listings) {
      if (item.modelId === 'second' || item.id === 'install') item.offer.expiresAt = isoAtOffset(HOUR);
    }
    site = await homePreview(data, info.outputPath('cutoff-pages'));
  });
  test.afterAll(async () => { await site?.stop(); });
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: T0 - 60_000 });
    await page.clock.pauseAt(T0);
    await page.goto(`${site.home}models/demo-release/`);
  });

  test('EV6-23/27: same-drive preview expires setup and its only download together', async ({ page }) => {
    const local = page.locator('[data-listing-detail="install"]');
    const setup = local.locator('summary');
    await setup.click();
    const download = page.getByRole('link', { name: 'Download weights' });
    await page.clock.fastForward(HOUR - 1);
    await expect(download).toHaveCount(1);
    await expect(download).toHaveAttribute('href', 'https://owner.example/weights');
    await page.clock.fastForward(1);
    await expect(setup).toBeHidden();
    await expect(download).toHaveCount(0);
    await expect(local.locator('[data-expired-note] time')).toBeVisible();
    await expect(local.getByRole('link', { name: 'Demo license' })).toBeVisible();
    await expect(local.locator('ul a:visible')).toHaveCount(2);
  });

  for (const focus of ['alternative', 'correction']) {
    test(`EV6-26: preserve visible focus on expiry from ${focus}`, async ({ page }) => {
      const context = page.locator('[data-alternative-context="chat-free"]');
      const link = context.getByRole('link', { name: 'second' });
      const correction = page.getByRole('link', { name: 'Report wrong data' });
      const selected = focus === 'alternative' ? link : correction;
      await selected.focus();
      await page.clock.fastForward(HOUR - 1);
      await expect(selected).toBeFocused();
      await page.clock.fastForward(1);
      await expect(link).toBeHidden();
      const fallback = context.getByRole('link', { name: 'Browse the filtered catalog' });
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveAttribute('href', '/ai-model-chooser/models/#access=free&task=chat');
      await expect(focus === 'alternative' ? fallback : correction).toBeFocused();
    });
  }
});

test('EV6-05/15: catalog, actions and alternatives expire on the same F2 clock', async ({ page }, info) => {
  const site = await homePreview(f2Catalog(), info.outputPath('f2-pages'));
  try {
    await page.clock.install({ time: T0 - 60_000 });
    await page.clock.pauseAt(T0);
    await page.goto(`${site.home}models/#access=free`);
    const card = page.locator('[data-model="A"]');
    await expect(card.locator('[data-listing-option]:visible')).toContainText('Limit A1');
    await page.clock.fastForward(HOUR);
    await expect(card.locator('[data-listing-option]:visible')).toContainText('Limit A2');
    await card.getByRole('link', { name: 'Model A' }).click();
    const a2 = page.locator('[data-listing-detail="A2"]');
    await expect(a2.getByRole('link', { name: 'Try it' })).toBeVisible();
    await page.clock.fastForward(HOUR);
    await expect(a2.locator('[data-expired-note]')).toBeVisible();
    await expect(a2.getByRole('link', { name: 'Try it' })).toHaveCount(0);
    await page.goto(`${site.home}models/C/`);
    const free = page.locator('[data-alternative-context="coding-free"]');
    await expect(free.getByRole('listitem')).toHaveText(['Model D', 'Model E']);
    await page.clock.fastForward(HOUR - 1);
    await expect(free.getByRole('listitem')).toHaveCount(2);
    await page.clock.fastForward(1);
    await expect(free.getByRole('listitem')).toHaveText(['Model D']);
    await expect(page.locator('[data-alternative-context="coding-paid"] li:visible')).toHaveCount(4);
  } finally { await site.stop(); }
});

for (const javaScriptEnabled of [true, false]) {
  test.describe(`Production shell with JavaScript ${javaScriptEnabled}`, () => {
    test.use({ javaScriptEnabled });
    test('EV6-11/18: pending and unknown routes use honest, base-aware recovery', async ({ page, baseURL }, info) => {
      const pending = await emptyPreview(info.outputPath(`pending-shell-${javaScriptEnabled}`));
      try {
        await page.goto(`${pending.home}models/`);
        await expect(page.getByRole('main')).toContainText('No models published yet');
        await expect(page.locator('article, [data-catalog-status], input')).toHaveCount(0);
      } finally {
        await pending.stop();
      }
      const referrers: string[] = [];
      page.on('request', request => referrers.push(request.headers().referer ?? ''));
      for (const path of ['models/obsolete/', 'missing%2Fslug/', '%3Cimg%20id=evil%3E/?q=private-marker#test']) {
        const response = await page.goto(path);
        expect(response?.status()).toBe(404);
        const main = page.getByRole('main');
        await expect(main.getByRole('heading')).toHaveText('Page not found');
        await expect(main).not.toContainText('private-marker');
        await expect(page.locator('#evil')).toHaveCount(0);
        await main.getByRole('link', { name: 'Browse all models' }).click();
        await expect(page).toHaveURL(`${baseURL}models/`);
        await page.goBack();
        await main.getByRole('link', { name: 'Home' }).click();
        await expect(page).toHaveURL(String(baseURL));
      }
      expect(referrers.join(' ')).not.toContain('private-marker');
    });
  });
}
