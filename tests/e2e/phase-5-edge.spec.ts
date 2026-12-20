import { expect, test } from '@playwright/test';
import { makeP4Catalog, P4_T0_MS as T0, isoAtOffset, isoDaysFromT0 } from '../fixtures/phase-4/catalog';
import { f1 } from '../fixtures/phase-5/f1';
import { f2Catalog, HOUR } from '../fixtures/phase-5/f2';
import { emptyPreview, homePreview } from '../fixtures/phase-5/preview';

test('EV5-06: pre-data Home and a task with no approved recipe', async ({ browser }, info) => {
  const empty = await emptyPreview(info.outputPath('empty'));
  try {
    for (const javaScriptEnabled of [true, false]) {
      const context = await browser.newContext({ javaScriptEnabled });
      const page = await context.newPage();
      await page.goto(empty.home);
      await expect(page.getByRole('link', { name: /Writing\/Resume|^Coding$|Reasoning\/Study|^Chat$|^Vision$/ })).toHaveCount(5);
      await expect(page.getByRole('article')).toHaveCount(0);
      await expect(page.locator('time')).toHaveCount(0);
      await expect(page.getByText(/We’re reviewing the first models/).first()).toBeVisible();
      await page.getByRole('link', { name: 'Vision', exact: true }).click();
      await expect(page).toHaveURL(/#vision-free$/);
      await expect(page.locator('#vision-free')).toContainText('We’re reviewing the first models');
      await expect(page.locator('#vision-free').getByRole('link', { name: 'Browse all models' }))
        .toHaveAttribute('href', '/ai-model-chooser/models/');
      if (!javaScriptEnabled) await expect(page.locator('section[data-results]')).toHaveCount(15);
      await context.close();
    }
  } finally { await empty.stop(); }

  const catalog = f1();
  catalog.recipes = catalog.recipes.filter(recipe => recipe.taskId !== 'vision');
  delete catalog.release.recipeVersions['recipe-vision'];
  catalog.scores = catalog.scores.filter(score => score.benchmarkId !== 'benchmark-eval-vision');
  const missing = await homePreview(catalog, info.outputPath('missing-recipe'));
  try {
    const page = await browser.newPage();
    await page.goto(`${missing.home}#vision-open`);
    const vision = page.locator('#vision-open');
    await expect(vision.locator('h2')).toBeFocused();
    await expect(page.getByRole('status')).toHaveText('Vision · Open: 0 picks');
    await expect(vision).toContainText('No comparison recipe has been approved for this task yet.');
    await expect(vision.getByRole('article')).toHaveCount(0);
    await expect(vision.getByRole('link', { name: 'Browse all models' }))
      .toHaveAttribute('href', '/ai-model-chooser/models/');
    await expect(page.locator('[data-results]:visible')).toHaveCount(1);
    const other = (await Promise.all(['writing-resume', 'coding', 'reasoning-study', 'chat'].map(
      async task => Promise.all(['free', 'open', 'paid'].map(async access => [
        task, access, await page.locator(`#${task}-${access} article:not([hidden]) h3`).allInnerTexts(),
      ] as const)),
    ))).flat();
    expect(Object.fromEntries(other.map(([task, access, ids]) => [`${task}-${access}`, ids]))).toEqual({
      'writing-resume-free': ['E', 'C', 'A'], 'writing-resume-open': ['E', 'C', 'A'],
      'writing-resume-paid': ['E', 'B', 'C'], 'coding-free': ['A', 'C', 'D'], 'coding-open': ['A', 'C', 'E'],
      'coding-paid': ['A', 'B', 'C'], 'reasoning-study-free': ['D', 'E', 'C'],
      'reasoning-study-open': ['E', 'C', 'A'], 'reasoning-study-paid': ['B', 'D', 'E'],
      'chat-free': ['D', 'A', 'E'], 'chat-open': ['A', 'E', 'C'], 'chat-paid': ['D', 'A', 'B'],
    });
    await page.close();

    const noScript = await browser.newContext({ javaScriptEnabled: false });
    const plain = await noScript.newPage();
    await plain.goto(`${missing.home}#vision-paid`);
    await expect(plain.locator('#vision-paid')).toContainText('No comparison recipe has been approved');
    await expect(plain.locator('#coding-paid article:not([hidden]) h3'))
      .toHaveText(['A', 'B', 'C']);
    await noScript.close();
  } finally { await missing.stop(); }
});

test('EV5-01: one and two eligible models explain the shortfall', async ({ page }, info) => {
  const catalog = makeP4Catalog({
    releaseId: 'fixture-phase-5-f4',
    recipes: [{ taskId: 'coding', variants: ['standard', 'max'] }],
    models: ['A', 'B'].map(id => ({
      id,
      supportedVariants: ['standard', 'max'],
      listings: id === 'A' ? [
        { id: 'A1' },
        { id: 'A-paid', billingType: 'paid' as const, supportedVariants: ['standard'] },
      ] : [
        { id: 'B1', supportedVariants: ['standard'] },
        { id: 'B-paid', billingType: 'paid' as const, supportedVariants: ['max'] },
      ],
      scores: [{ evaluationId: 'eval-coding', value: id === 'A' ? 90 : 80, variant: id === 'B' ? 'max' : 'standard' }],
    })),
  });
  const site = await homePreview(catalog, info.outputPath('small-shortfalls'));
  try {
    await page.clock.setFixedTime(T0);
    await page.goto(`${site.home}#coding-free`);
    const free = page.locator('#coding-free');
    await expect(page.getByRole('status')).toHaveText('Coding · Free: 1 pick');
    await expect(free.locator('article:not([hidden]) h3')).toHaveText(['A']);
    await expect(free.locator('[data-shortfall]')).toBeVisible();
    await expect(free.locator('[data-shortfall]')).toContainText('Fewer than three models qualify');
    await expect(free.locator('[data-shortfall]')).toContainText('1 — evaluated variant unavailable');
    await page.goto(`${site.home}#coding-paid`);
    const paid = page.locator('#coding-paid');
    await expect(page.getByRole('status')).toHaveText('Coding · Paid: 2 picks');
    await expect(paid.locator('article:not([hidden]) h3')).toHaveText(['A', 'B']);
    await expect(paid.locator('[data-shortfall]')).toBeVisible();
    await expect(paid.locator('[data-shortfall]')).toContainText('Fewer than three models qualify');
    await expect(paid.locator('[data-why]')).toHaveCount(2);
  } finally { await site.stop(); }
});

test('EV5-09: direct links keep an empty paid or open view until Free is chosen', async ({ page }, info) => {
  const writing = f1();
  const writingRecipe = writing.recipes.find(recipe => recipe.taskId === 'writing-resume');
  if (!writingRecipe) throw new Error('missing writing recipe');
  writingRecipe.requiredCapabilities = ['vision'];
  for (const listing of writing.listings) if (listing.billingType === 'paid') listing.capabilities = [];
  const writingSite = await homePreview(writing, info.outputPath('writing-paid-empty'));

  const reasoning = f1();
  const reasoningRecipe = reasoning.recipes.find(recipe => recipe.taskId === 'reasoning-study');
  if (!reasoningRecipe) throw new Error('missing reasoning recipe');
  reasoningRecipe.requiredCapabilities = ['vision'];
  for (const listing of reasoning.listings) if (listing.accessMethod === 'local') listing.capabilities = [];
  const reasoningSite = await homePreview(reasoning, info.outputPath('reasoning-open-empty'));

  try {
    await page.clock.setFixedTime(T0);
    for (const [site, id, freePicks, exclusion] of [
      [writingSite, 'writing-resume-paid', ['E', 'C', 'A'], 'missing a required capability'],
      [reasoningSite, 'reasoning-study-open', ['D', 'E', 'C'], 'missing a required capability'],
    ] as const) {
      await page.goto(`${site.home}#${id}`);
      await expect(page.locator(`#${id} h2`)).toBeFocused();
      await expect(page.locator('[data-results]:visible')).toHaveCount(1);
      const heading = await page.locator(`#${id} h2`).innerText();
      const task = id.includes('writing') ? 'Writing/Resume' : 'Reasoning/Study';
      const view = id.endsWith('paid') ? 'Paid' : 'Open';
      await expect(page.getByRole('status')).toHaveText(`${heading.trim()}: 0 picks`);
      const section = page.locator(`#${id}`);
      await expect(section).toContainText('Fewer than three models qualify');
      await expect(section).toContainText(exclusion);
      await expect(section.getByRole('article')).toHaveCount(0);
      await page.reload();
      await expect(page.locator(`#${id} h2`)).toBeFocused();
      await expect(page.getByRole('status')).toHaveText(`${task} · ${view}: 0 picks`);
      await page.locator(`#${id}`).getByRole('link', { name: 'Free', exact: true }).click();
      await expect(page.locator(`#${id.replace(/-(paid|open)$/, '-free')} h2`)).toBeFocused();
      await expect(page.getByRole('status')).toHaveText(`${task} · Free: 3 picks`);
      await expect(page.locator(`#${id.replace(/-(paid|open)$/, '-free')} article:not([hidden]) h3`))
        .toHaveText([...freePicks]);
    }
  } finally {
    await writingSite.stop();
    await reasoningSite.stop();
  }
});

test('EV5-12: delayed or failed enhancement honors or preserves the dated HTML', async (
  { browser, page }, info,
) => {
  const site = await homePreview(f2Catalog(), info.outputPath('delayed'));
  try {
    // Hold the script request until the visitor has followed the native task anchor.
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0 + 2 * HOUR);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*.js', async route => { await gate; await route.continue(); });
    await page.goto(site.home, { waitUntil: 'commit' });
    await page.getByRole('link', { name: 'Coding', exact: true }).click();
    release();
    await expect(page.getByRole('status')).toHaveText('Coding · Free: 3 picks');
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model C', 'Model D', 'Model E']);
    await expect(page.locator('#coding-free a[href="https://provider.example/E1"]')).toBeVisible();
    await expect(page.locator('#coding-free a[href="https://provider.example/A1"]')).toHaveCount(0);
    await page.close();

    for (const breakIndex of ['malformed', 'missing']) {
      const fresh = await browser.newPage();
      const errors: Error[] = [];
      fresh.on('pageerror', error => errors.push(error));
      const body = await (await fetch(`${site.home}index.html`)).text();
      const changed = breakIndex === 'malformed'
        ? body.replace(/(<div[^>]*id="home-index"[^>]*>)[\s\S]*?(<\/div>)/, '$1{$2')
        : body.replace(/<div[^>]*id="home-index"[^>]*>[\s\S]*?<\/div>/, '');
      expect(changed, breakIndex).not.toBe(body);
      await fresh.route(site.home, route => route.fulfill({ contentType: 'text/html', body: changed }));
      await fresh.goto(`${site.home}#coding-free`);
      await expect(fresh.locator('#coding-free')).toContainText('Dated snapshot');
      await expect(fresh.locator('#coding-free')).toContainText('Check again by');
      const nativeDetail = fresh.locator('#coding-free details').first();
      await nativeDetail.locator('summary').click();
      await expect(nativeDetail).toHaveAttribute('open', '');
      await fresh.locator('#coding-free').getByRole('link', { name: 'Open', exact: true }).click();
      await expect(fresh).toHaveURL(/#coding-open$/);
      await expect(fresh.locator('#coding-open')).toBeVisible();
      await expect(fresh.locator('#coding-open')).toContainText('Dated snapshot');
      await expect(fresh.locator('#coding-open')).not.toContainText('live');
      await expect(fresh.getByRole('status')).toHaveText('');
      expect(errors).toEqual([]);
      await fresh.close();
    }
  } finally { await site.stop(); }
});

test('EV5-13: a fallback route replaces its provider, terms, privacy and citations together', async (
  { page }, info,
) => {
  const catalog = f2Catalog();
  const a2 = catalog.listings.find(listing => listing.id === 'A2');
  if (!a2) throw new Error('missing A2');
  catalog.providers.push({
    id: 'host-a2-backup', name: 'FallbackHost', url: 'https://fallback.example', freeProvider: true,
  });
  a2.providerId = 'host-a2-backup';
  a2.mainLimit = 'A2 alternate limit';
  a2.signupRequired = true;
  a2.trainingPolicy = 'yes';
  a2.offer.terms = 'A2 alternate terms';
  catalog.evidence.push({
    id: 'evidence-a2-alt', sourceId: 'source-owner', url: 'https://evidence.example/a2-alt',
    fields: ['freeSubtype', 'trainingPolicy'], observedAt: isoDaysFromT0(-1),
  });
  a2.evidenceIds.push('evidence-a2-alt');
  const site = await homePreview(catalog, info.outputPath('fallback'));
  try {
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0);
    await page.goto(`${site.home}#coding-free`);
    const card = page.locator('#coding-free article[data-model="A"]');
    await expect(card).toContainText('Provider host-A1');
    await expect(card).toContainText('Provider signup required: No');
    await expect(card).toContainText('Provider trains on your data: Unknown');
    await expect(card.locator('a[href="https://evidence.example/listing/A2/evidence-listing-A2"]')).toHaveCount(0);
    await expect(card.locator('a[href="https://provider.example/A1"]')).toBeVisible();
    await expect(card).toHaveAttribute('data-task-fit', '1');
    const reasonText = await card.locator('[data-why]').textContent();
    expect(reasonText).toContain('score-A-eval-coding');
    const exclusionText = await page.locator('#coding-free [data-shortfall]').textContent();
    await page.clock.fastForward(HOUR);
    await expect(card).toContainText('FallbackHost');
    await expect(card).toContainText('A2 alternate limit');
    await expect(card).toContainText('A2 alternate terms');
    await expect(card).toContainText('Provider signup required: Yes');
    await expect(card).toContainText('Provider trains on your data: Yes');
    await expect(card.locator('a[href="https://evidence.example/a2-alt"]')).toBeVisible();
    await expect(card.getByRole('link', { name: 'Try it' })).toHaveAttribute(
      'href', 'https://provider.example/A2',
    );
    await expect(card.locator('a[href="https://provider.example/A1"]')).toHaveCount(0);
    await expect(card).toHaveAttribute('data-task-fit', '1');
    expect(await card.locator('[data-why]').textContent()).toBe(reasonText);
    expect(await page.locator('#coding-free [data-shortfall]').textContent()).toBe(exclusionText);
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model A', 'Model C', 'Model D']);
  } finally { await site.stop(); }
});

test('EV5-14/15: simultaneous cutoffs promote reserves and exhaustion counts once', async (
  { page }, info,
) => {
  const simultaneous = makeP4Catalog({
    releaseId: 'fixture-phase-5-f5',
    recipes: [{ taskId: 'coding' }],
    models: [...'ABCDEF'].map((id, index) => {
      const listings = id === 'A' ? [
        { id: 'A1', offer: { expiresAt: isoAtOffset(HOUR) } },
        { id: 'A2', offer: { expiresAt: isoAtOffset(HOUR) } },
      ] : id === 'D' ? [
        { id: 'D1', offer: { expiresAt: isoAtOffset(HOUR) } },
        { id: 'D2', offer: { expiresAt: isoAtOffset(HOUR) } },
      ] : id === 'E' ? [
        { id: 'E1', offer: { expiresAt: isoAtOffset(HOUR) } },
        { id: 'E2', offer: {} },
      ] : [{
        id: `${id}1`, ...(id === 'B' ? { offer: { expiresAt: isoAtOffset(HOUR) } } : {}),
      }];
      return { id, listings, scores: [{ evaluationId: 'eval-coding', value: 90 - index * 10 }] };
    }),
  });
  const site = await homePreview(simultaneous, info.outputPath('simultaneous'));
  try {
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0);
    await page.goto(`${site.home}#coding-free`);
    const cards = page.locator('#coding-free article');
    const fit = await cards.evaluateAll(nodes => nodes.map(
      node => `${node.querySelector('h3')?.textContent}:${(node as HTMLElement).dataset.taskFit}`,
    ));
    expect(fit).toEqual(['A:1', 'B:0.8', 'C:0.6', 'D:0.4', 'E:0.2', 'F:0']);
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['A', 'B', 'C']);
    await page.clock.fastForward(HOUR - 1);
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['A', 'B', 'C']);
    await page.clock.fastForward(1);
    await expect(page.locator('#coding-free article:not([hidden])')).toHaveCount(3);
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['C', 'E', 'F']);
    await expect(page.locator('#coding-free a[href="https://provider.example/E2"]')).toBeVisible();
    await expect(page.locator('#coding-free a[href="https://provider.example/E1"]')).toHaveCount(0);
    await expect(page.locator('#coding-free [data-shortfall]')).toBeHidden();
    await expect(page.locator('#coding-free')).toHaveAttribute('id', 'coding-free');
  } finally { await site.stop(); }

  const exhausted = makeP4Catalog({
    releaseId: 'fixture-phase-5-f6',
    recipes: [{ taskId: 'coding', variants: ['standard', 'max'] }],
    models: ['A', 'B'].map(id => ({
      id, supportedVariants: ['standard', 'max'],
      listings: id === 'A' ? [
        { id: 'A1', offer: { expiresAt: isoAtOffset(HOUR) } },
        { id: 'A2', offer: { expiresAt: isoAtOffset(HOUR) } },
        { id: 'A-paid', billingType: 'paid' as const },
      ] : [
        { id: 'B1' },
        { id: 'B-paid', billingType: 'paid' as const, supportedVariants: ['max'] },
      ],
      scores: [{ evaluationId: 'eval-coding', value: id === 'A' ? 90 : 80, variant: id === 'B' ? 'max' : 'standard' }],
    })),
  });
  const exhaustedSite = await homePreview(exhausted, info.outputPath('exhausted'));
  try {
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0);
    await page.goto(`${exhaustedSite.home}#coding-free`);
    const section = page.locator('#coding-free');
    await expect(section.locator('article:not([hidden]) h3')).toHaveText(['A']);
    await expect(section).toContainText('1 — evaluated variant unavailable');
    await page.clock.fastForward(HOUR);
    await expect(section.locator('article:not([hidden])')).toHaveCount(0);
    await expect(section).toContainText('0 picks');
    await expect(section).toContainText('1 — evaluated variant unavailable');
    await expect(section).toContainText('1 — offers expired or due for review');
    await expect(page.getByRole('status')).toHaveText('Coding · Free: 0 picks');
    const unchanged = await page.evaluate(async () => {
      const status = document.querySelector('[role=status]')!;
      const records: string[] = [];
      const observer = new MutationObserver(() => records.push(status.textContent ?? ''));
      observer.observe(status, { childList: true, characterData: true, subtree: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('hashchange'));
      await Promise.resolve();
      await Promise.resolve();
      observer.disconnect();
      return records;
    });
    expect(unchanged).toEqual([]);
    await expect(section).toContainText('1 — offers expired or due for review');
  } finally { await exhaustedSite.stop(); }
});

test('EV5-16/17/18: bfcache, long timers across views, and focus preservation', async (
  { browser, page }, info,
) => {
  const catalog = f2Catalog();
  for (const listing of catalog.listings) {
    if (listing.billingType === 'paid') listing.offer.reviewBy = isoDaysFromT0(30);
  }
  const site = await homePreview(catalog, info.outputPath('timers'));
  try {
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0 + 2.5 * HOUR);
    await page.goto(`${site.home}#coding-free`);
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model C', 'Model D', 'Model E']);
    await expect(page.locator('#coding-free a[href="https://provider.example/A1"]')).toHaveCount(0);
    await page.clock.fastForward(HOUR / 2);
    await expect(page.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model C', 'Model D']);
    await page.close();

    const restored = await browser.newPage();
    await restored.clock.install({ time: T0 });
    await restored.clock.pauseAt(T0);
    await restored.goto(`${site.home}#coding-free`);
    await expect(restored.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model A', 'Model C', 'Model D']);
    await restored.clock.setSystemTime(T0 + 2.5 * HOUR);
    await restored.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(restored.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model C', 'Model D', 'Model E']);
    await restored.clock.fastForward(HOUR / 2);
    await expect(restored.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model C', 'Model D']);
    await restored.close();

    const long = await browser.newPage();
    await long.clock.install({ time: T0 });
    await long.addInitScript(() => {
      const original = window.setTimeout.bind(window);
      const delays: number[] = [];
      Object.assign(window, { __delays: delays });
      window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        delays.push(Number(timeout));
        return original(handler, timeout, ...args);
      }) as typeof window.setTimeout;
    });
    await long.clock.pauseAt(T0);
    await long.goto(`${site.home}#coding-paid`);
    await expect(long.locator('#coding-paid article:not([hidden]) h3')).toHaveText(['Model A', 'Model B', 'Model C']);
    await long.clock.fastForward(30 * 24 * HOUR - 1);
    await expect(long.locator('#coding-paid article:not([hidden]) h3')).toHaveText(['Model A', 'Model B', 'Model C']);
    await long.clock.fastForward(1);
    await expect(long.locator('#coding-paid article:not([hidden])')).toHaveCount(0);
    await expect(long.locator('#coding-paid')).toContainText('5 — offers expired or due for review');
    const delays = await long.evaluate(() => (window as unknown as { __delays: number[] }).__delays);
    expect(delays.length).toBeGreaterThan(0);
    expect(delays.length).toBeLessThan(20);
    expect(delays.every(delay => delay > 0 && delay <= 2_147_483_647)).toBe(true);
    await long.close();

    const switched = await browser.newPage();
    await switched.clock.install({ time: T0 });
    await switched.clock.pauseAt(T0);
    await switched.goto(`${site.home}#coding-paid`);
    await switched.locator('#coding-paid').getByRole('link', { name: 'Free', exact: true }).click();
    await expect(switched).toHaveURL(/#coding-free$/);
    await expect(switched.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model A', 'Model C', 'Model D']);
    await switched.clock.fastForward(HOUR);
    await expect(switched.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model A', 'Model C', 'Model D']);
    await expect(switched.locator('#coding-free a[href="https://provider.example/A2"]')).toBeVisible();
    await switched.clock.fastForward(30 * 24 * HOUR);
    await expect(switched).toHaveURL(/#coding-free$/);
    await expect(switched.getByRole('status')).toHaveText('Coding · Free: 0 picks');
    await expect(switched.locator('#coding-free')).toContainText('4 — offers expired or due for review');
    await expect(switched.locator('#coding-free')).toContainText('1 — evaluated variant unavailable');
    await switched.close();

    const focus = await browser.newPage();
    await focus.clock.install({ time: T0 });
    await focus.clock.pauseAt(T0);
    await focus.goto(`${site.home}#coding-free`);
    const a1 = focus.locator('#coding-free a[href="https://provider.example/A1"]');
    await a1.focus();
    await focus.clock.fastForward(HOUR - 1);
    await expect(a1).toBeFocused();
    await focus.clock.fastForward(1);
    const a2 = focus.locator('#coding-free a[href="https://provider.example/A2"]');
    await expect(a2).toBeFocused();
    await focus.clock.fastForward(HOUR - 1);
    await expect(a2).toBeFocused();
    await focus.clock.fastForward(1);
    await expect(focus.locator('#coding-free h2')).toBeFocused();
    await expect(a1).toHaveCount(0);
    await expect(a2).toHaveCount(0);
    await focus.reload();
    await expect(focus.locator('#coding-free h2')).toBeFocused();
    const c1 = focus.locator('#coding-free a[href="https://provider.example/C1"]');
    await c1.focus();
    await focus.clock.fastForward(2 * HOUR);
    await expect(c1).toBeFocused();
    await expect(c1).toBeVisible();
    await focus.close();

    const control = await browser.newPage();
    await control.clock.install({ time: T0 });
    await control.clock.pauseAt(T0);
    await control.goto(`${site.home}#coding-free`);
    const taskControl = control.locator('a[data-task="writing-resume"]');
    await taskControl.focus();
    await control.clock.fastForward(2 * HOUR);
    await expect(taskControl).toBeFocused();
    await expect(control.locator('#coding-free article:not([hidden]) h3')).toHaveText(['Model C', 'Model D', 'Model E']);
    await control.close();
  } finally { await site.stop(); }
});

test('EV5-19: startup focus survives native fragment navigation without stealing active focus', async (
  { browser }, info,
) => {
  const catalog = f1();
  catalog.recipes = catalog.recipes.filter(recipe => recipe.taskId !== 'vision');
  delete catalog.release.recipeVersions['recipe-vision'];
  catalog.scores = catalog.scores.filter(score => score.benchmarkId !== 'benchmark-eval-vision');
  const site = await homePreview(catalog, info.outputPath('focus-race'));
  try {
    const direct = await browser.newPage();
    await direct.clock.setFixedTime(T0);
    await direct.goto(`${site.home}#vision-open`);
    await expect(direct.locator('#vision-open h2')).toBeFocused();
    await expect(direct.getByRole('status')).toHaveText('Vision · Open: 0 picks');
    await expect(direct.locator('[data-results]:visible')).toHaveCount(1);
    await direct.close();

    const valid = await browser.newPage();
    await valid.clock.setFixedTime(T0);
    await valid.goto(`${site.home}#coding-open`);
    await expect(valid.locator('#coding-open h2')).toBeFocused();
    await expect(valid.getByRole('status')).toHaveText('Coding · Open: 3 picks');
    await valid.close();

    const preserve = await browser.newPage();
    await preserve.clock.setFixedTime(T0);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await preserve.route('**/chooser.svg', async route => { await gate; await route.continue(); });
    await preserve.goto(`${site.home}#coding-free`, { waitUntil: 'domcontentloaded' });
    const taskControl = preserve.locator('a[data-task="writing-resume"]');
    await taskControl.focus();
    await expect(taskControl).toBeFocused();
    release();
    await preserve.waitForLoadState('load');
    await preserve.evaluate(() => new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(taskControl).toBeFocused();
    await preserve.close();
  } finally { await site.stop(); }
});

test('EV5-20: dated fixture follows the real browser clock unless the clock is pinned', async (
  { browser }, info,
) => {
  const site = await homePreview(f1(), info.outputPath('fixture-clock'));
  try {
    const realClock = await browser.newPage();
    await realClock.goto(`${site.home}#writing-resume-free`);
    const free = realClock.locator('#writing-resume-free');
    await expect(realClock.getByRole('status')).toHaveText('Writing/Resume · Free: 0 picks');
    await expect(free.locator('article:not([hidden])')).toHaveCount(0);
    await expect(free.locator('[data-shortfall]')).toBeVisible();
    await expect(free.locator('[data-shortfall]')).toContainText('offers expired or due for review');
    await expect(free.locator('[data-action]')).toHaveCount(0);
    await realClock.close();

    const pinned = await browser.newPage();
    await pinned.clock.setFixedTime(T0);
    await pinned.goto(`${site.home}#writing-resume-free`);
    await expect(pinned.getByRole('status')).toHaveText('Writing/Resume · Free: 3 picks');
    await expect(pinned.locator('#writing-resume-free article:not([hidden]) h3'))
      .toHaveText(['E', 'C', 'A']);
    await expect(pinned.locator('#writing-resume-free [data-shortfall]')).toBeHidden();
    await pinned.close();
  } finally { await site.stop(); }
});
