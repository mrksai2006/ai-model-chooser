# EVALUATIONS — AI Model Chooser

**Scope:** MVP, Phases 0–8 · **Sources:** [Implementation plan](./implementationPlan.md) and [Edge cases](./edgecases.md)

## How to evaluate a phase

Each test has a stable `EV` ID, an implementation block (`P`), and relevant edge-case references (`EC`). Use the IDs in test names, review notes, and defect reports. All scenarios start as **Not run**.

| Result | Decision rule |
| --- | --- |
| **Pass** | Every expected behaviour holds for every listed input, and the reviewer can inspect the evidence. For a negative test, the expected rejection is a pass. |
| **Fail** | Any expected behaviour is missing or incorrect. The failure column highlights specific mistakes to look for. |
| **Blocked** | A prerequisite, decision, environment, or piece of evidence is missing. Record what is needed to rerun the test. |
| **Not run** | The scenario has not been executed against the identified build or review material. |

**Phase exit:** All rows in the phase must pass. Rerun affected earlier tests after a change. A correctly explained shortage of eligible models can pass. An unsupported pick, missing citation, leaked secret, or failed release check blocks publication.

Use the [planned verification commands](./implementationPlan.md#4-verification-and-release-criteria) as their work blocks become available: `npm ci`, `npm run check`, `npm run validate`, `npm run test:unit`, `npm run build`, and `npm run test:e2e`. Run browser checks against the built preview under `/ai-model-chooser/`. Keep synthetic test builds separate from production `dist/`.

## Shared test inputs

### F1 — Five models, five tasks, three views

Freeze `Release.asOf` and the initial test clock at `T0 = 2026-01-05T12:00:00.000Z`. Create synthetic Active releases A–E. Give each task one approved higher-is-better evaluation with weight 100. Assign scores `50, 40, 30, 20, 10` in the reference order below. These are fixture values only.

- **Free:** A has two compatible listings, A1 and A2. A1 is more recently verified. C, D, and E each have one. B's free Standard route cannot use its paid-only Max result.
- **Open:** A, C, and E have reviewed licenses, difficulty ratings, and working local routes for the evaluated variant.
- **Paid:** All five have compatible paid routes. Every qualifying listing supports its task, including image input for Vision.
- Give each listing a distinct provider, URL or setup instructions, limit, and verification date. Keep all routes current at T0 unless a scenario overrides them.

Use these independently specified expected IDs to check the build output and the visible order. Reset to T0 between cases.

| Task | Reference order | Free picks | Open picks | Paid picks |
| --- | --- | --- | --- | --- |
| Writing/Resume | E, B, C, A, D | E, C, A | E, C, A | E, B, C |
| Coding | A, B, C, D, E | A, C, D | A, C, E | A, B, C |
| Reasoning/Study | B, D, E, C, A | D, E, C | E, C, A | B, D, E |
| Chat | D, A, B, E, C | D, A, E | A, E, C | D, A, B |
| Vision | C, B, D, E, A | C, D, E | C, E, A | C, B, D |

### F2 — Sequential expiry

Start with F1 Coding/Free. Set A1, A2, and E's free cutoffs to T0 + 1, 2, and 3 hours respectively. Keep C and D current. Advance the clock without reloading. This reproduces the [shared acceptance scenario](./implementationPlan.md#shared-acceptance-scenario) and EC-22.

| Time | Expected picks | Observable result |
| --- | --- | --- |
| T0 | A, C, D | A uses A1. B is absent. E is available as a reserve. |
| T0 + 1 hour | A, C, D | A switches to A2, including the action link, limit, and checked date. |
| T0 + 2 hours | C, D, E | A disappears from current Free picks. E becomes the third pick. |
| T0 + 3 hours | C, D | The page explains why only two qualify. No Paid or Unrated substitute appears. |

## Phase 0 — Decisions and evidence feasibility

**Method:** Maintainer review. **Evidence:** Decision record and five-task coverage worksheet.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV0-01 · P0.1 | Review the stack, hosting, ranking, lifecycle, review intervals, and correction route. Simulate a free service requiring payment. EC-42 | Decisions and unresolved items are recorded. Pending hosting or contact details have a deadline before deployment. The proposed fallback keeps total cost at $0. | An undecided policy is treated as approved, a required detail has no follow-up, or any step requires spending. |
| EV0-02 · P0.2 | Inspect one evidence worksheet row per task, including a task without usable data. | All five tasks identify a candidate evaluation, version, protocol, effort, publisher, URL, and expected coverage, or a documented reason for a shortfall. | A task is missing or unsupported coverage is promised. |
| EV0-03 · P0.2 | Review a direct source, an aggregator, and a manual CSV with uncertain rights. Include Artificial Analysis data without written permission. EC-01 | Each original publisher has separate decisions for public Git storage, display, ranking, history, and export. Unknown uses are excluded. Restricted scores do not support recommendations. | API access, attribution, or manual collection is accepted as permission. |
| EV0-04 · P0.1 | Review two owner decisions in sequence: approve only the stack, then approve ranking rules without selecting benchmarks. EC-43 | Record only explicit approvals. **Pass:** O02 stays open after the first decision and O03 stays open after both. Each approval has a date and reference; each open item has an owner and deadline. | A proposed policy or candidate benchmark is treated as approved by implication. |
| EV0-05 · P0.1 | The repository is public, Pages is disabled and the owner defers the correction mailbox. A Git author email is available. EC-44 | Record the intended site URL and leave the mailbox unconfirmed. **Pass:** The owner, repository, visibility and project base are documented. O04 and O05 each have a responsible owner and a deadline before deployment. | The target is described as live, an address is inferred from Git or either follow-up is missing. |
| EV0-06 · P0.2 | Compare licensed MT-Bench judgments with live LMArena scores, and a licensed question set with scores in a separate paper. EC-45 | Check the grant for each exact publication and version. **Pass:** The worksheet identifies the permitted MT-Bench aggregates and attribution. Without separate grants, all five uses of the live scores and paper results are excluded. | A license is transferred to a different publication or version without evidence. |
| EV0-07 · P0.2 | A private permission note allows display and ranking only. Inspect the rights table and proposed public diff. EC-46 | Record the permitted uses and explain the public repository gap. **Pass:** Only display and ranking are marked permitted. Public Git, history and export are excluded. The diff contains no restricted scores, derived ranks or private correspondence. | Permission to display or rank is used to justify public storage or redistribution. |
| EV0-08 · P0.2 | One result has only a file publication date. Another reports the best of two prompt settings without identifying the configuration. EC-47 | Flag the missing run date and configuration separately. **Pass:** Neither result counts toward confirmed coverage until a dated run under a comparable, identified protocol is verified. | The file date substitutes for the run date, the effort is guessed or either result counts as verified. |
| EV0-09 · P0.2 | Estimate Free coverage from four rows: two for the same qualifying release A, one for retired B and one for C’s paid-only Max variant. EC-48 | Distinguish source rows from distinct qualifying releases. **Pass:** The task stays in the worksheet with four source rows, one distinct Free candidate (A) and reasons for excluding B and C. | Duplicate rows inflate coverage, a paid variant counts as Free or the task disappears because coverage is limited. |
| EV0-10 · P0.1 | Compare the stack in `context.md` §11 with D06, D33 and O01 after owner approval. DB-001 · EC-43 | **Pass:** The confirmed stack specifies Astro, TypeScript, Tailwind, static JSON and free GitHub Pages hosting. | The summary still offers a framework choice or contradicts the hosting decision. |
| EV0-11 · P0.1 | Compare D30, architecture §3.3, conventions §7, `CLAUDE.md`, EC-32, EV6-07 and P6.4 after the template change. DB-002 · EC-32, EC-44 | **Pass:** All specify the same model-name subject and only the model and “What's wrong” lines. The copied conventions agree with the source. | Any instruction still requires IDs, a release ID or the page URL in the email or fallback. |
| EV0-12 · P0.2 | Count High labels in the 2026-06-25 LiveBench `paraphrase` file. Include `-xhigh` and `-xhigh-effort` as negative controls. DB-003 · EC-47, EC-48 | **Pass:** Only `-high` and `-high-effort` endings count: 10 of 71 rows. All 15 XHigh rows are excluded from that count. | A substring match includes XHigh or the worksheet presents the count as eligible picks. |
| EV0-13 · P0.2 | Review the 2026-11-06 LiveBench `coding` CSV alongside the board’s effort policy. DB-004 · EC-11, EC-47 | **Pass:** The worksheet labels 48 rows as the source pool. No row is confirmed as Max from the CSV alone. Require effort and tool compatibility for each match. | A coding score or “highest supported” is taken as proof of Max on a particular route. |
| EV0-14 · P0.2 | Compare Epoch AI’s internal `gpqa_diamond.csv`, its two score columns and external files in the same 2026-12-15 download. DB-005 · EC-01, EC-13, EC-45 | **Pass:** Count only internal `_high` rows with `mean_score` and `Started at` (42 of 356). External runs require their own rights review. | The best score replaces the mean, a missing timestamp is ignored or the archive license is applied to external runs. |
| EV0-15 · P0.2 | Inspect both splits of MT-Bench revision `f7d2896` and compare their judges with the Chat protocol. DB-006 · EC-47, EC-48 | **Pass:** Only `human` is a candidate. The worksheet flags the six models as historical and leaves current matches unconfirmed without dated variant evidence. | `gpt4_pair` counts as human preference or a successor inherits historical votes. |
| EV0-16 · P0.2 | Compare the Vision-only Direct requirement with MMMU-Pro v3 §3.1 and Figure 5. DB-007 · EC-45, EC-47 | **Pass:** Record zero cleared results. Require an exact, dated Direct score and verified reuse rights before reconsidering it. | A chart estimate or the higher of Direct and CoT is recorded as an exact Direct score. |

### Phase 0 review record

The original review covered EV0-01–EV0-03. See the [full acceptance run](#phase-0-acceptance-run) for the current results.

**2026-12-15 UTC (2026-12-16 local)** · Project owner decisions and assistant document review · Windows working tree based on `8147a2f`.

| Check | Result | Observed evidence |
| --- | --- | --- |
| EV0-01 · P0.1 · EC-42 | Pass | [Decision log](./decisions.md#8-items-to-resolve) records the approved defaults and deadlines for Pages and the mailbox. In the billing scenario, stop before charges, switch to free hosting or omit the paid source. Cost stays $0. |
| EV0-02 · P0.2 | Pass | [Worksheet](./launchCoverage.md#task-worksheet) has five complete task rows. Chat has historical evidence only; Vision has no cleared results. Source counts do not imply eligible picks. |
| EV0-03 · P0.2 · EC-01 | Pass | [Rights review](./launchCoverage.md#publication-rights-by-original-source) separates five uses per source. LiveBench expressly permits reuse with attribution. Artificial Analysis via OpenRouter, unverified CSV entries and the separately reviewed LMArena leaderboard are excluded. |

**Original exit:** Phase 0 passed the three checks then defined. Follow up on exact result and listing matches, Pages configuration and the public correction mailbox by the deadlines in O03–O05.

### Phase 0 regression review

**2026-12-15 UTC (2026-12-16 local)** · Assistant review on Windows · Working tree based on `8147a2f`. Compared the specifications and [worksheet](./launchCoverage.md) with the referenced source files. [DB-001–DB-007](./edgecases.md#2-discovered-during-build) record the observations and follow-up.

| Check | Result | Observed evidence |
| --- | --- | --- |
| EV0-10, EV0-11 · P0.1 | Pass | The confirmed stack matches the decision log. The correction instructions agree and `CLAUDE.md` matches `docs/conventions.md` byte for byte. |
| EV0-12, EV0-13 · P0.2 | Pass | The Writing file contained 10 High and 15 XHigh labels. The 48-row Coding file had no effort column. Neither count was presented as confirmed picks. |
| EV0-14 · P0.2 | Pass | The internal GPQA file had both score columns. The mean and timestamp check reproduced 42 High rows. The worksheet excludes external runs from Epoch AI’s grant. |
| EV0-15, EV0-16 · P0.2 | Pass | Chat specifies the human split only. Vision reports no cleared score from the chart or the best-of-two result. |

**Follow-up at that review:** EV0-04–EV0-09 had not yet been run.

### Phase 0 acceptance run

**2026-12-15 UTC (2026-12-16 local)** · Assistant document and source review · P0.1–P0.2 · Windows working tree based on `8147a2f`. Evidence: [decisions](./decisions.md#8-items-to-resolve), [worksheet and source links](./launchCoverage.md) and the proposed Git changes. The approval sequence, partial grant and four-row Free example were simulated separately from the real catalog.

| Check | Expected behaviour | Actual behaviour | Result |
| --- | --- | --- | --- |
| EV0-01 | Record approvals, deadlines and a $0 fallback. | The 14 approved decisions cover the stack, policy and hosting. Simulated billing stopped use before charges; free hosting or permitted manual curation kept cost at $0. | Pass |
| EV0-02 | One complete row or documented gap per task. | All five rows have sources, configurations, rights and coverage limits. Vision has zero cleared results. | Pass |
| EV0-03 | Check all five uses independently and exclude unknown rights. | Verified 35 decisions across seven source cases. Artificial Analysis remained excluded through OpenRouter and CSV, as did unattributed manual data. | Pass |
| EV0-04 | Stack approval leaves O02 open; neither decision closes O03. | Replaying the approvals in order left O02–O05 open after the first and O03–O05 after the second. Dates, references, owners and deadlines were present. | Pass |
| EV0-05 | Separate the target URL from live hosting and keep the mailbox unconfirmed. | GitHub reported `mrksai2006/ai-model-chooser` public with Pages disabled. O04 and O05 have separate deadlines. The Git author address was absent from the documents. | Pass |
| EV0-06 | Keep dataset licenses separate from leaderboard and paper rights. | MT-Bench aggregates require attribution. All five uses of live Arena and MMMU-Pro paper results were excluded. | Pass |
| EV0-07 | Allow only display and ranking for the partial grant. | The simulated rights row excluded public Git, history and export. The repository gap prevents inclusion; the proposed changes contain no restricted scores, derived ranks or private correspondence. | Pass |
| EV0-08 | Flag missing run dates separately from unknown prompt settings. | Both LiveBench rows initially omitted the run-date gap. After [DB-008](./edgecases.md#db-008--release-dates-obscured-missing-run-dates), both require run dates and Vision separately requires an exact Direct result. None counted as confirmed. | Fail → Pass |
| EV0-09 | Count distinct Free candidates on compatible routes. | The simulated Coding worksheet retained four source rows and one candidate, A. A’s duplicate added nothing, B was retired and C’s Max variant was paid-only. | Pass |
| EV0-10 | Match the approved stack across documents. | Context §11, D06, D33 and O01 agree on Astro, TypeScript, Tailwind, static JSON and free Pages hosting. | Pass |
| EV0-11 | Use the short correction template everywhere. | All seven references agree on the subject and two body lines. The conventions and `CLAUDE.md` match byte for byte. | Pass |
| EV0-12 | Match exact High suffixes only. | 10 of 71 Writing rows matched. All 15 XHigh controls were excluded. | Pass |
| EV0-13 | Confirm Max effort and tools independently. | All 48 Coding rows had scores, but the CSV had no effort column. No Max match was inferred. | Pass |
| EV0-14 | Use internal High runs with a mean and timestamp. | 42 of 356 GPQA rows qualified for the source count. The best-score column and external files were excluded. | Pass |
| EV0-15 | Keep human votes separate from automated judgments. | Only `human` was selected. `gpt4_pair` and successor models received no credit; the six historical models remain unconfirmed for current routes. | Pass |
| EV0-16 | Require an exact, dated, licensed Direct score. | The best-of-two result and Figure 5 supplied no cleared Direct score. Vision coverage stayed at zero. | Pass |

**Exit:** 16 passed after the EV0-08 fix. The [O03–O05 follow-ups](./decisions.md#8-items-to-resolve) remain due before recipe activation or deployment as specified.

## Phase 1 — Static site and test harness

**Method:** Clean checkout, source review, Vitest, and Playwright against the static build. Use a disposable checkout for negative tests. **Evidence:** Command results, Git index and lockfile checks, test reports, and preview request log.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV1-01 · P1.1 | Install using the pinned Node.js version and `npm ci`. Remove provider credentials and run checks, unit tests, and a static build. EC-40 | Each command exits successfully, the lockfile stays unchanged, and static HTML is generated without provider calls. | A local-only dependency, provider key, or live data request is required. |
| EV1-02 · P1.1 | Check ignore rules using disposable markers for environment files, raw imports, private notes, and build output. | Markers stay outside version control. Only intended source, reviewed inputs, and the lockfile are tracked. | Any private marker or generated build is staged. |
| EV1-03 · P1.2 | Open `/ai-model-chooser/`, follow navigation, and reload a nested route directly. EC-39 | Pages, styles, scripts, and local assets load at the configured base. Navigation works after a hard reload. | A link escapes the base path, an asset returns 404, or the site works only at `/`. |
| EV1-04 · P1.1 | Run `npm ci` without globally installed project tools. Repeat after changing a direct dependency in `package.json` to a version incompatible with the lockfile. EC-49 | Install only the locked dependencies. **Pass:** The clean checkout passes EV1-01. The mismatched install exits nonzero, identifies the mismatch and leaves `package-lock.json` byte-for-byte unchanged. | npm accepts the mismatch, rewrites the lockfile or requires a global project tool. |
| EV1-05 · P1.1 | Inspect a fresh checkout and run `npm run check` with a temporary `const label: string = null;` in a new `src/` TypeScript file. | The scaffold survives checkout and enforces strict types. **Pass:** `src/`, `data/`, `scripts/` and `tests/` exist. The check rejects the null assignment at the correct file and line, then passes after removal. | A directory is missing, the file is skipped or the invalid assignment passes. |
| EV1-06 · P1.1 | Compare `git check-ignore` with `git ls-files` for the EV1-02 paths. In a disposable index, force-add a harmless ignored marker and repeat the review. EC-51 | Detect tracked files even when ignore rules match. **Pass:** The review flags the forced marker. The real index contains no private or generated files and includes `package-lock.json`. | Ignore rules alone are accepted as proof that the index is clean. |
| EV1-07 · P1.1–P1.2 | Build and preview a clean checkout on a case-sensitive filesystem. Open Home and Models directly. EC-50 | Imports and asset references match the exact filename case. **Pass:** The build produces `dist/index.html` and `dist/models/index.html`; both pages load their styles and images without missing-file errors. | A route, import or asset works only on a case-insensitive filesystem. |
| EV1-08 · P1.2 | In Vitest, call the shared path helper with bases `/project` and `/project/`. For each, try an empty path, `/mark.svg` and `models/#details`. Inspect the Models canonical link in preview. EC-52 | Preserve the base, trailing slash and fragment. **Pass:** Both bases produce `/project/`, `/project/mark.svg` and `/project/models/#details` respectively. The canonical URL is `https://mrksai2006.github.io/ai-model-chooser/models/`. | A separator or prefix is missing or doubled, a fragment is lost or the canonical URL uses the preview origin. |
| EV1-09 · P1.2 | Run `npm run test:e2e` with `dist/` absent, then separately with the preview port occupied by a dev server. Free the port, rebuild with a temporary unique heading and rerun. EC-53 | Test only the current static build. **Pass:** Both startup failures exit nonzero. After rebuilding, Playwright sees the new heading in the preview and the smoke test passes. | An unrelated server or stale artifact can produce a passing result. |
| EV1-10 · P1.2 | Inspect Home and reloaded Models in Playwright. In separate negative runs, return HTML with HTTP 200 for the stylesheet and for the logo SVG. DB-014 · EC-54 | **Pass:** Normally the navigation has computed `display: flex` and every expected image decodes with positive natural dimensions. With HTML replacing CSS, flex layout is lost but the logo decodes. With HTML replacing the logo, decoding fails but flex layout remains. | HTTP status alone passes the check, or a broken control hides which asset failed. |
| EV1-11 · P1.2 | Review the shared layout and English labels. Navigate Home → Models → Home using the keyboard with JavaScript disabled. EC-29, EC-30 | Both pages share usable HTML navigation. **Pass:** Both declare `lang="en"`, use the same layout and labels from `src/i18n/`, show visible keyboard focus and mark only the active navigation link with `aria-current="page"`. Enter opens the intended route under the project base. | Navigation depends on scripts, focus is hidden or the current page is misidentified. |
| EV1-12 · P1.1 | Compare Node.js 20.20.2 and 24.24.0 with `.nvmrc`, `engines.node` and Astro 7.5.2's minimum of 22.23.4. DB-009 · EC-49 | Verify the active executable before installation. **Pass:** Identify 20.20.2 as unsupported. In the shell used for EV1-01, `node --version` reports `v24.24.0`, both pins agree and EV1-01 passes. | The review relies on the pin file alone or accepts results from the wrong runtime. |
| EV1-13 · P1.1 | Compare TypeScript 7.0.2 and 6.0.3 against `@astrojs/check` 0.9.12's peer range. Inspect `npm ls typescript` after `npm ci`. DB-010 · EC-49 | **Pass:** Identify 7.0.2 as outside the range. The checker resolves 6.0.3 without a peer override or invalid dependency and `npm run check` exits zero. | An unsupported compiler is accepted or a peer conflict is suppressed. |
| EV1-14 · P1.1 | After `npm ci`, inspect `npm ls css-what --all` and `npm audit --package-lock-only`. Optimize `public/mark.svg` in memory with SVGO and build the site. DB-011 · EC-49 | **Pass:** Both SVGO paths resolve a patched parser (8.1.0 in this lockfile). No advisory remains for this chain. Optimization returns nonempty SVG and Astro 7 builds both pages. | An affected nested copy remains, the parser breaks SVG processing or the fix requires downgrading Astro. |
| EV1-15 · P1.2 | Compare cached Chromium headless shell 1223 with the revision required by Playwright 1.66.0. Run `npx playwright install --only-shell chromium` and preview the built site. DB-012 | **Pass:** Recognize that 1223 alone is insufficient. Revision 1259 is available after setup and `npm run test:e2e` launches the managed browser and passes EV1-03. | An arbitrary cache entry counts as readiness or the run requires a manually selected system browser. |
| EV1-16 · P1.1 | In a disposable repository without `.gitignore`, supply an external `core.excludesFile` matching `.env.local` and set `core.autocrlf=true`. Compare `git check-ignore` before and after clearing external excludes, then run the hygiene tests with the project rules. DB-013 · EC-51 | **Pass:** The external rule alone gives exit 0; disabling it gives exit 1. With the project rules, all EV1-02 markers are ignored and EV1-06 identifies only the forced note in the disposable index. | A user-level rule masks a missing project rule, or the test changes the developer's Git settings or index. |

### Phase 1 acceptance run

**2026-12-16 UTC · Assistant review · P1.1–P1.2.** Windows checkouts of `a20e599` with the Phase 1 tests in this change. Node.js 24.24.0, npm 11.21.3, managed Chromium headless shell 1259, default desktop viewport, no throttling. Negative checks used disposable copies. Evidence: [Git checks](../tests/unit/repository-hygiene.test.ts), [path cases](../tests/unit/site-path.test.ts), [browser checks and request attachment](../tests/e2e/navigation.spec.ts), and the command results below.

| Check | Expected behaviour | Actual behaviour | Result |
| --- | --- | --- | --- |
| EV1-01 | Clean install, checks, unit tests and static build without provider keys or lockfile changes. | `npm ci`, `npm run check`, `npm run test:unit` and `npm run build` exited 0. Five unit tests passed. Both HTML files were generated without provider calls; the lockfile SHA-256 was unchanged. | Pass |
| EV1-02 | Ignore all four disposable markers. | Git ignored `.env.local`, `data/raw/probe.json`, `private/probe.md` and `dist/probe.html`. Only `.gitignore` was staged in the fixture. | Pass |
| EV1-03 | Keep navigation, reloads and assets under the Pages base. | The smoke-test log recorded 17 responses under `/ai-model-chooser/`: 8 HTTP 200 and 9 HTTP 304. Models opened directly and navigation worked after reload. | Pass |
| EV1-04 | Reject a manifest mismatch without rewriting the lockfile. | With only the pinned runtime, Git and system tools on `PATH`, the clean install passed. Requesting TypeScript 6.0.2 against locked 6.0.3 produced `EUSAGE`, exit 1, naming both versions. The lockfile hash stayed unchanged. | Pass |
| EV1-05 | Retain all four directories and reject a null assignment to a string. | `src/`, `data/`, `scripts/` and `tests/` were present. `npm run check` reported TS2322 at `src/ev1-strict.ts:1:7`, exit 1. After removal it reported zero errors, warnings or hints. | Pass |
| EV1-06 | Detect a forced marker even when an ignore rule matches. | Only `private/probe.md` was flagged after force-add. The project index tracked `package-lock.json` and no ignored files. | Pass |
| EV1-07 | Build and preview both routes on a case-sensitive filesystem. | NTFS case sensitivity was enabled for the checkout and inherited by `dist/`. Uppercase probes for `index.astro` and `mark.svg` missed. Both HTML paths built and both pages loaded their CSS and images. | Pass |
| EV1-08 | Normalize both base spellings and use the public canonical URL. | Both bases produced `/project/`, `/project/mark.svg` and `/project/models/#details`. The preview canonical was `https://mrksai2006.github.io/ai-model-chooser/models/`. | Pass |
| EV1-09 | Reject missing output and a busy port, then serve the fresh build. | Playwright exited 1 for missing `dist/` and separately for an Astro dev server on port 4321. After freeing the port and rebuilding, it found `EV1-09 fresh build 235a5515` and all four smoke tests passed. | Pass |
| EV1-10 | Detect invalid CSS and logo responses independently of HTTP status. | Normal navigation used flex and images decoded with positive dimensions. HTML substituted for CSS removed flex only; HTML substituted for the logo broke decoding only. | Pass |
| EV1-11 | Provide shared English navigation with keyboard access without JavaScript. | Both routes used `SiteLayout` and `src/i18n/en.ts`. Tab and Enter completed Home → Models → Home with visible focus, `lang="en"` and one current link. | Pass |
| EV1-12 | Use the pinned runtime rather than the unsupported shell default. | Default 20.20.2 was below Astro's 22.23.4 minimum. The install shell reported `v24.24.0`, matching both pins. | Pass |
| EV1-13 | Resolve a compiler supported by the checker. | The peer range excluded 7.0.2. `npm ls typescript` showed 6.0.3 throughout the checker tree and the clean check passed. | Pass |
| EV1-14 | Use a patched parser and retain working SVG optimization. | Both SVGO paths resolved `css-what` 8.1.0. The lockfile audit found zero vulnerabilities. SVGO returned 276 bytes of SVG and Astro 7.5.2 built two pages. | Pass |
| EV1-15 | Launch the browser revision required by Playwright. | The manifest required 1259 rather than 1223. `npx playwright install --only-shell chromium` succeeded and the managed browser passed all four Playwright tests. | Pass |
| EV1-16 | Isolate repository rules from machine-wide Git settings. | External excludes alone gave exit 0; clearing them gave exit 1. Both hygiene checks passed with conflicting parent settings. Index and Git configuration hashes stayed unchanged. | Pass |

**Exit:** 16 passed, 0 failed, 0 blocked. The expected negative-test rejections required no corrective changes.

## Phase 2 — Catalog contracts and fixtures

**Method:** Zod validation, Vitest, fixed-clock and cross-timezone runs, CLI exit and diagnostic checks, and a production-input rejection check. **Evidence:** Fixture IDs, validation results, diagnostics, exit codes, and artifact inspection.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV2-01 · P2.1 | Load one model with two providers, separate plans, scores, and evidence. EC-03 | One canonical model resolves to the correct distinct listings. Each listing retains its own terms and references. | The model is duplicated, a plan is overwritten, or a score is copied per provider. |
| EV2-02 · P2.1 | Supply zero, `null`, and unknown training policy. Convert `0.00000025` per token with no output price. Include a subscription. EC-06, EC-07 | Zero survives. Unknown numbers remain `null` and display as `—`; training policy shows Unknown. Input becomes `0.25` per million exactly. Output stays unknown; subscription terms keep their own unit. | Zero disappears, missing data becomes zero, or a price is inferred or rounded incorrectly. |
| EV2-03 · P2.2 | Independently introduce duplicate IDs/slugs, missing references or citations, invalid date ranges, unsafe URLs, unsupported units, and incompatible score records. EC-05 | Every invalid fixture is rejected with the offending record ID and field path. A valid control passes the same validator. | Any invalid fixture passes, the control fails, or a diagnostic cannot locate the fault. |
| EV2-04 · P2.2 | Feed production validation a fixture release and a record whose original publisher forbids public storage. EC-01, EC-40 | Both inputs independently stop the production build before publication. | Either enters public release data or `dist/`. |
| EV2-05 · P2.1 | Load a valid benchmark and approved task recipe with the multi-provider fixture. Then remove the benchmark's direction, unit, or allowed range, and point a recipe at an unknown evaluation. EC-05 | The valid definitions resolve by stable ID and load. **Pass:** Each schema violation or broken recipe reference fails with the record ID and field path, and no evaluation is matched by display name alone. | A valid definition fails, or a broken reference or incomplete benchmark loads. |
| EV2-06 · P2.2 | Present an empty catalog, truncated JSON, a non-object root, and a missing required file, each beside a valid control. EC-55 | **Pass:** Every bad input exits nonzero with the file path and parse location or missing-file diagnostic, no partial catalog is accepted, and the valid control still loads. | A run exits zero, continues after a parse error, or reports only an unlocated stack trace. |
| EV2-07 · P2.1–P2.2 | Supply a missing and a future `schemaVersion`, unknown lifecycle, access-method, billing, and training-policy values, and a record carrying fields from another version. EC-56 | **Pass:** Each record is rejected with its ID, field path, and the supported version or allowed values; nothing is defaulted, coerced, or silently dropped, and a supported-version control passes. | An unknown version or value is accepted, defaulted, or ignored without a diagnostic. |
| EV2-08 · P2.1–P2.2 | Give a score an effort or variant the benchmark does not define, a listing a supported configuration the model does not declare, and a recipe a compatible variant the benchmark does not define. Include matching controls. EC-57 | **Pass:** Each invalid record is rejected with the ID and field path; no effort is inferred, no unknown variant maps to a default, and the matching controls load. | An inferred or widened configuration passes. |
| EV2-09 · P2.1–P2.2 | Remove the evidence from a score, price, free condition, and privacy claim in turn; remove the direct URL from one evidence record and the observation date from another. Include a dated, linked control. EC-58 | **Pass:** Every affected record fails with the record ID and field path; `Release.asOf`, the build date, and the publication date are not accepted as the missing date; the control loads. | An undated or unsupported claim is accepted, or a build or publication date fills the gap. |
| EV2-10 · P2.1–P2.2 | Store prices as a JSON number, locale-formatted text, a negative value, and a value without currency; omit the price on a local setup and the billing terms on a paid cloud route. EC-59 | **Pass:** Invalid representations are rejected with the field path; the local setup loads without an invented price; the paid route is rejected or excluded without dated terms; unknown numbers stay `null` and display as `—`. | A number is coerced, a price is inferred, or a valid local route is rejected. |
| EV2-11 · P2.2 | Validate a timestamp without a timezone, a non-existent calendar date such as 30 February, and a valid UTC control under at least two machine timezones. EC-60 | **Pass:** The ambiguous and impossible values fail with the record ID and field path, and the UTC control yields identical records and diagnostics in every timezone run. | A result or date shifts with the machine timezone, or an ambiguous timestamp is accepted. |
| EV2-12 · P2.2 | Run the same valid and invalid fixtures through the import-facing validator and the production build or validate entry point, including duplicates, broken references, and a valid control. EC-61 | **Pass:** Both paths use the same schema and reference validator; verdicts, record IDs, and field paths match for every fixture, and production validation runs without import tooling. | One path accepts a record the other rejects, diagnostics diverge, or the build requires the importer. |
| EV2-13 · P2.2 | Place a fixture-tagged release in production inputs beside a valid production catalog, then run production validation and a build. EC-62 | **Pass:** Production validation rejects the fixture release with its record ID and exits nonzero, the valid control builds, and no fixture data appears in `dist/` or production inputs. | The fixture is accepted, the valid build is blocked, or fixture data reaches `dist/`. |
| EV2-14 · P2.2 | Trigger validation with a decoy secret, raw provider payload, and private note in invalid fields; capture stdout, stderr, and logs. EC-63 | **Pass:** Diagnostics identify the record ID, field path, and a safe description and exit nonzero; no secret, raw response, or private note appears in the output. | Any sensitive value is echoed, or the failure is swallowed. |
| EV2-15 · P2.1 | Import the domain schema and validation modules in a plain Node/Vitest environment with no Astro, browser globals, network, or filesystem access. Validate an in-memory fixture with an explicit UTC time. | **Pass:** The modules load and validate without Astro or browser APIs, perform no network or file access, return the same result when called twice, and take time from the explicit input. | An Astro or browser dependency, live request, file read, or implicit current time is required. |
| EV2-16 · P2.2 | Import a record through a permissive aggregator while the original publisher forbids public storage, display, ranking, history, or export, one use at a time. EC-01, EC-46 | **Pass:** The upstream restriction controls each use independently; forbidden or unverified uses stay excluded through the intermediary, production validation names the source and missing permission, and a fully permitted control passes. | The aggregator's terms override the original publisher, or a restricted record enters public data or `dist/`. |
| EV2-17 · P2.2 | In `score-a-coding`, replace `evidence-score-a` with the existing, dated `evidence-model-a` covering only `name` and `release`. Restore the original citation as a control. [DB-015](./edgecases.md#db-015--a-score-cites-evidence-for-model-identity) · EC-58 | The evidence must support the score's `value`. **Pass:** Reject the unrelated citation at `scores[score-a-coding].evidenceIds`; accept the restored control. | A resolving ID alone validates the score, the error points to the wrong record, or the control fails. |
| EV2-18 · P2.2 | Give one 50/50 recipe two distinct evaluations: `benchmark-coding` declares only `standard`, `benchmark-b` only `ultra`. Allow both variants on the model and recipe. Test `score-a-coding` against `benchmark-coding` first with `standard`, then `ultra`. [DB-016](./edgecases.md#db-016--a-score-borrows-a-variant-from-another-benchmark) · EC-57 | Check the score's own benchmark. **Pass:** Accept `standard` and reject `ultra` at `scores[score-a-coding].variant`, even though the shared recipe includes it. | The other benchmark widens the allowed variants, the matching control fails, or the diagnostic omits the score ID or path. |
| EV2-19 · P2.2 | In separate fixtures, replace `listing-a1`'s supported variants with a synthetic marker and append that marker to `recipe-coding`'s variants. Capture issue objects, stdout and stderr. [DB-017](./edgecases.md#db-017--variant-errors-echo-the-rejected-value) · EC-63 | Reject without quoting input. **Pass:** Each CLI run exits 1 with a safe reason and the respective path `listings[listing-a1].supportedVariants` or `recipes[recipe-coding].variants`. The marker appears in neither issues nor output. | Either input passes, a diagnostic loses its record ID or path, or any captured text contains the marker. |

**Additional regression inputs for existing scenarios** · Use the same fixed-time catalog. Each control must still pass.

| Check | Scenario | Expected behaviour and pass criterion |
| --- | --- | --- |
| EV2-06 · DB-018 | Supply an empty file, `{}`, and an array preceded by a newline and two spaces. | Reject with exit 1 and the file path. Report line 1, column 1 for both empty cases and line 2, column 3 for the array. |
| EV2-07 · DB-019 | Omit `schemaVersion`, then add `legacyField` to a model in a separate fixture. | Reject both with `1.0.0` and the appropriate ID and path: `release.schemaVersion` or `models[model-a].legacyField`. |
| EV2-09 · DB-020 | Keep the listing citation and `limits`; remove only the evidence field for a price, stated training policy or free condition in separate runs. | Each removal must fail at `listings[listing-a1].evidenceIds` and name the missing field. A citation for limits alone cannot support another claim. |

### Phase 2 acceptance run

**2026-12-16 UTC · Assistant review · P2.1–P2.2.** Windows working tree with Node.js 24.24.0, npm 11.21.3, Zod 4.6.7, Vitest 5.1.2, and Playwright 1.66.0. Evidence: [catalog contracts](../tests/unit/catalog-contracts.test.ts), [CLI and timezone checks](../tests/unit/validate-cli.test.ts), [production build checks](../tests/unit/production-catalog.test.ts), [fixture](../tests/fixtures/phase-2/catalog.ts), and the command results below.

| Check | Expected behaviour | Actual behaviour | Result |
| --- | --- | --- | --- |
| EV2-01 | One canonical model with distinct provider listings, plans, evidence, and one score. | The fixture loaded one `model-a`, two listings under `provider-alpha` and `provider-beta`, and one score. Offers and evidence IDs stayed distinct. | Pass |
| EV2-02 | Preserve zero, `null`, unknown policy, exact conversion, and subscription units; display unknown as `—`. | `inputPerMillion: '0'` survived; `outputPerMillion: null` and `trainingPolicy: 'unknown'` stayed explicit. `formatUnknownNumber(null)` returned `—`, `formatUnknownNumber(0)` returned `0`, and `formatTrainingPolicy('unknown')` returned `Unknown`. `0.00000025` per token converted to `0.25` per million; the subscription kept `USD 20 per month`. | Pass |
| EV2-03 | Reject duplicate IDs/slugs, broken references, invalid dates, unsafe URLs, unsupported units, and incompatible scores with located diagnostics. | Every invalid case was rejected with its record ID and field path. The valid control passed the same validator. | Pass |
| EV2-04 | A fixture release and an upstream public-storage restriction must each stop production before publication. | `npm run build` exited 1 for a fixture-tagged `data/catalog.json` with `release.fixture`, and separately for `sources[source-owner].permissions.publicStorage`. Removing each input restored the two-page build. The production loader tests reproduced both verdicts. | Pass |
| EV2-05 | Load a valid benchmark and recipe; reject missing direction, unit, or range, an unsupported unit, or an unknown evaluation. | The valid benchmark and recipe loaded. Missing `direction`, `unit`, or `allowedRange`, an unsupported unit, and an unknown recipe evaluation each failed with the record ID and field path. | Pass |
| EV2-06 | Bad files exit nonzero with a file path and location; no partial catalog; the valid control loads. | The valid control loaded. Missing, empty, truncated, non-object, invalid-UTF-8 files and an empty catalog object exited 1 with the file path. Truncated JSON reported `line 1, column 12`; no stack trace or partial catalog was emitted. | Pass |
| EV2-07 | Reject missing/future versions and unknown enums or foreign fields with supported values. | Missing and future `schemaVersion`, unknown lifecycle/access/billing/training values, and an extra model field were rejected. Diagnostics named the supported `1.0.0` version or allowed values such as `web-chat` and `api`; the supported control passed. | Pass |
| EV2-08 | Reject unknown score, listing, and recipe variants; matching controls load. | A score variant not in the recipe/benchmark, a listing variant not declared by the model, and a recipe variant not declared by its benchmark were rejected with field paths. The matching model, benchmark, listing, recipe, and score control loaded. | Pass |
| EV2-09 | Reject missing evidence for a score, price, free condition, or privacy claim, and missing evidence URL or date. | Removing evidence from a score, price, free condition, or privacy claim failed at the record's `evidenceIds`. An evidence URL or `observedAt` removed failed at that field. The dated, linked control loaded. | Pass |
| EV2-10 | Reject invalid price representations and missing paid terms; accept a local route without prices; show unknown as `—`. | JSON-number, locale-formatted, negative, and currency-less prices were rejected. A local setup loaded without prices, and a paid route without terms failed. Null output prices stayed `null`, and unknown numeric values formatted as `—`. | Pass |
| EV2-11 | Ambiguous and impossible dates fail; UTC controls produce identical results under two timezones. | A timestamp without a timezone and `2026-02-30` were rejected. Valid and invalid CLI runs under `TZ=UTC` and `TZ=Asia/Kolkata` produced identical stdout/stderr. | Pass |
| EV2-12 | Import-facing and production paths return the same verdicts and diagnostics, without import tooling. | The in-memory validator and file loader returned identical verdicts and issue objects for valid, duplicate-ID, duplicate-slug, and broken-reference fixtures. The CLI used that loader and reported the broken reference with its record ID and path. Production validation used only `src/domain/` and `src/build/`. | Pass |
| EV2-13 | Reject a fixture release, build the valid control, and keep fixture data out of `dist/` and production inputs. | The fixture-tagged production input was rejected by the CLI and build with exit 1 and the release ID/path. The valid control built 2 pages, `dist/` contained no fixture identifiers, and no temporary production input remained. | Pass |
| EV2-14 | Diagnostics locate invalid fields without echoing secrets, raw payloads, or private notes. | A decoy secret in `useUrl`, a raw provider payload, and a private note were rejected. Output named `listings[listing-a1].useUrl` and the unknown fields without echoing any sensitive value. | Pass |
| EV2-15 | Domain modules run without Astro, browser, network, filesystem, or implicit clock access and are deterministic. | The domain modules loaded in Vitest with only Zod and contain no filesystem, network, browser, Astro, or implicit current-time access. Two equal in-memory fixtures produced equal results using the explicit UTC fixture times. The unit suite passed 78 tests across 5 files. | Pass |
| EV2-16 | Apply each upstream permission independently through an intermediary; name the source on failure. | Each of the five upstream permissions was disabled in turn. Every case failed through `source-aggregator` with `[source-owner]` and `sources[source-owner].permissions.<use>`. The fully permitted control passed. | Pass |

**Original run (EV2-01–EV2-16):** 16 passed, 0 failed, 0 blocked. The following regression run adds three cases missed by those fixtures.

### Phase 2 regression run

**2026-12-17 UTC · Assistant review · P2.2.** Windows working tree based on `af5b8ff`, Node.js 24.24.0. Ran the [Phase 2 fixture](../tests/fixtures/phase-2/catalog.ts) at `T0` through [`validateCatalog`](../src/domain/catalog.ts), [`loadProductionCatalog`](../src/build/production-catalog.ts) and the [CLI](../scripts/validate.ts) using temporary JSON files. The original fixture passed all three paths. For each invalid input, both validators must reject the record and the CLI must exit 1.

| Check | Expected behaviour | Actual behaviour | Result |
| --- | --- | --- | --- |
| EV2-17 · DB-015 | Reject identity-only evidence for a numeric score. | Both validators accepted the unrelated citation. CLI exit 0. | Fail |
| EV2-18 · DB-016 | Accept the matching variant only. | Both validators accepted both variants. CLI exit 0 for each. | Fail |
| EV2-19 · DB-017 | Reject both invalid variants without disclosing either value. | Both inputs were rejected with the correct paths and CLI exit 1. The marker appeared in both issue messages and stderr. | Fail |

**Initial regression result:** Three unintended failures. See the [retest](#phase-2-retest) for the current decision.

### Phase 2 retest

**2026-12-17 UTC · Assistant review · P2.1–P2.2.** Windows working tree based on `af5b8ff`, Node.js 24.24.0, synthetic `release-2026-01-05` at `T0`. The expanded [contract](../tests/unit/catalog-contracts.test.ts) and [CLI](../tests/unit/validate-cli.test.ts) checks reproduced 11 unintended failures across six scenarios (76 of 87 unit tests passed before fixes). [DB-015–DB-020](./edgecases.md#db-015--a-score-cites-evidence-for-model-identity) record the causes and fixes.

| Check | Expected behaviour | Actual behaviour after fixes | Result |
| --- | --- | --- | --- |
| EV2-01–03, EV2-05, EV2-08, EV2-10 | Preserve provider terms, exact prices and unknowns; reject invalid records and configurations. | One model kept two listings and one score. Zero and `null` stayed distinct, conversion returned `0.25`, and invalid records failed at the expected paths. | Pass |
| EV2-04, EV2-13, EV2-16 | Block fixtures and prohibited uses; allow the valid control. | All five upstream denials failed independently. In a disposable checkout, `npm run validate` and `npm run build` each exited 1 for fixture and storage restrictions and 0 for the control. No fixture markers remained in production inputs or output. | Pass |
| EV2-06 · DB-018 | Locate malformed and missing files. | Empty file and object reported 1:1, indented array 2:3, and truncated JSON 1:12. Missing files and invalid UTF-8 also exited 1 with the file path. | Fail → Pass |
| EV2-07 · DB-019 | Identify the supported schema and allowed enum values. | Missing and future versions and the foreign field named `1.0.0`. Unsupported enum values were rejected. | Fail → Pass |
| EV2-09 · DB-020 | Require dated, linked evidence for each claim. | Removing just `price`, `trainingPolicy` or `freeSubtype` failed with the missing field and listing path. Complete controls passed. | Fail → Pass |
| EV2-11, EV2-15 | Validate deterministically without external access. | Plain Node returned identical records in UTC and Asia/Kolkata with file reads, fetch and implicit time disabled during validation. Both invalid timestamps failed in both zones. | Pass |
| EV2-12, EV2-14 | Match validator verdicts and protect diagnostic output. | Valid, duplicate and broken-reference checks agreed. The CLI omitted the secret, payload and note. | Pass |
| EV2-17 · DB-015 | Require evidence for the score value. | Identity-only evidence failed at `scores[score-a-coding].evidenceIds` (CLI 1); restoring the value citation passed (CLI 0). | Fail → Pass |
| EV2-18 · DB-016 | Restrict scores to their own benchmark. | The shared recipe accepted `standard` for `benchmark-coding`; `ultra` failed at `scores[score-a-coding].variant` (CLI 1). | Fail → Pass |
| EV2-19 · DB-017 | Report both variant errors without exposing the marker. | Both exited 1 with the expected paths. Neither issues nor output contained the marker. | Fail → Pass |

**Phase 2 exit: 19 passed, 0 failed, 0 blocked.** `npm ci` preserved the lockfile. Type checks were clean, all 87 unit tests and 4 browser tests passed, and the static build generated 2 pages. Rejections of deliberately invalid inputs were expected.

## Phase 3 — Imports and launch data

**Method:** Manual CSV/JSON import, mocked provider responses, and maintainer review. **Evidence:** Proposed diffs, retry logs, and before/after records.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV3-01 · P3.1 | Import a reviewed pilot release with two providers, approve it, then repeat the identical import. EC-03 | The first diff proposes one model and two listings. The second produces no changes to IDs, counts, or check dates. | Import writes unreviewed facts, duplicates records, or refreshes dates without verification. |
| EV3-02 · P3.1 | Supply a router, unresolved `~latest`, a verified alias, an unknown codename, conflicting identity, and a sudden price change. EC-04, EC-05 | Exclude routers and unresolved aliases. Pin the verified release. Keep codenames Unrated. Flag conflicts and unexpected price changes for review. | A guessed identity receives a score or a disputed change is promoted automatically. |
| EV3-03 · P3.2 | Mock successful OpenRouter and Hugging Face responses, then a missing optional key, 401, 429 with `Retry-After`, timeout, malformed and partial responses. EC-01, EC-02 | Successful imports retain original attribution. Skip the unavailable adapter, stop on authentication failure, and respect bounded retries. Failed calls preserve all reviewed values and timestamps. Manual import still works. | A failure erases facts, advances a date, leaks a key, or retries outside policy. |
| EV3-04 · P3.1 | Review a batch with a zero-priced endpoint, signup-only free tier, quota, expiring offer, and self-host option. EC-08, EC-09 | Verify actual use links or setup steps, license, provider-specific limits, privacy, and dated evidence. Only documented eligible offers receive Free status. Record gaps in the coverage report. | A zero price or public weights download alone qualifies, or claims lack evidence. |

## Phase 4 — Recommendation engine

**Method:** Vitest with explicit UTC times and shuffled inputs. **Evidence:** Eligibility decisions, exclusion codes, scores, ordered IDs, and generated `HomeIndex`.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV4-01 · P4.1 | Apply the Active/Beta policy to model and listing combinations, including Active + Retiring, Deprecated + Active, and labeled Beta. EC-09, EC-10 | Both lifecycles must qualify. Beta is labeled. Historical entries remain browsable. Each qualifying model appears once per applicable view. | An ineligible route ranks or a model occupies two slots. |
| EV4-02 · P4.1 | Try a different-task score, an incomplete recipe result, and B's free Standard route with paid-only Max evidence. EC-11 | Each incompatible candidate is excluded with a specific reason. B can still qualify on its compatible Paid route. | A Rated badge overrides missing task evidence, weights change, or Standard inherits Max. |
| EV4-03 · P4.1 | Test one millisecond before, at, and after both `verifiedAt` and `validUntil`. Vary which deadline is earliest. Include an ambiguous local time. EC-18, EC-19 | Start boundary results are `false, true, true`; end boundary results are `true, false, false`. Earliest review, offer expiry, or retirement wins. Ambiguous time is held for review. | A route qualifies before verification, at the cutoff, or on a guessed timezone. |
| EV4-04 · P4.1 | Give A multiple compatible listings, first with different check dates and then with equal dates. Change only the quoted price. EC-17 | Choose the latest verified route, then stable listing ID. A's benchmark fit remains unchanged. | Provider count, price, or import order boosts rank or breaks the tie inconsistently. |
| EV4-05 · P4.2 | Try weights totaling 99, a zero or negative weight, mirrored evaluations, and a composite plus its component. EC-12 | Reject each invalid recipe. Accept an independent pair weighted 70/30. | An overlap is counted twice, a bad weight passes, or missing weights are redistributed. |
| EV4-06 · P4.2 | For A/B/C use higher-is-better scores `90/80/70` and lower-is-better times `20/10/30`, weighted 70/30. Add a better run outside the permitted date window. EC-12, EC-13 | Relative positions yield A `0.85`, B `0.65`, C `0`. Ignore the out-of-window run. Compare calculated values within `1e-9`. “Why” references the selected runs. | Raw units are combined, lower-is-better is reversed, the best attempt is cherry-picked, or a fit is presented as a success probability. |
| EV4-07 · P4.2 | Rank `90/90/70`, then create a tie across third place and shuffle the records. EC-14 | The leaders each receive `0.75`; the third receives `0`. Equal fits are labeled and ordered by stable ID. At most three picks appear. | Input order or rounding changes the winners, or a tie creates a fourth slot. |
| EV4-08 · P4.2 | Test no approved recipe, an empty reference group, a singleton group, and one qualifying Free route in a larger group. EC-15 | Empty cases explain the gap and link to the catalog. A singleton has no percentile. A single Free pick from a larger group keeps its original fit. | The engine fabricates a score or rebuilds the group per access view. |
| EV4-09 · P4.3 | Generate F1 twice at the same `asOf`. Separately vary qualifying model counts from zero through four. EC-16, EC-17, EC-22 | All 15 lists match F1. Counts are `0, 1, 2, 3, 3`. Listing IDs, reserve order, reasons, evidence, and exclusion counts match across builds. | Any list is missing, padded, duplicated, unstable, or lacks its reserve candidates. |

## Phase 5 — Home and live expiry

**Method:** Playwright against the static preview. **Evidence:** Ordered IDs, accessible announcements, clock traces, and a timing/request log for every task and view.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV5-01 · P5.1 | Open a Free, Open, and Paid pick. Expand “Why”. Repeat with zero, one, and two eligible models. EC-08, EC-13, EC-16, EC-33 | Each pick identifies the provider, use route, action, main limit, dated terms, signup requirement, and relevant warning. “Why” matches the selected score, variant, source, date, weight, and caveat. Shortfalls explain the actual exclusions. | A claim cannot be traced, a warning appears only after leaving, or an unrelated pick fills a gap. |
| EV5-02 · P5.2 | Select Paid, choose a different task, open `#coding-open`, switch views, and use Back. EC-26 | A new task defaults to Free. The fragment selects Coding/Open. Back restores the prior view. Focus reaches the results heading and the new count is announced. | A stale view persists, the fragment is ignored, or the announced results disagree with the screen. |
| EV5-03 · P5.2 | Load Home with JavaScript disabled. Navigate by anchors, expand evidence, and follow a use link. EC-29 | HTML remains usable and clearly states the snapshot, verification, and cutoff dates. | Results disappear, links require scripts, or stale HTML claims live availability. |
| EV5-04 · P5.2 | Run the performance procedure below for F1 and repeat with a valid empty result. EC-28 | Each F1 selection matches its expected IDs. Every selection, including an empty one, takes **at most 5,000 ms** and initiates **zero requests**. | Even one result is late, incorrect, or depends on an attempted network request. |
| EV5-05 · P5.3 | Run F2 in a visible tab, then repeat while hidden across two cutoffs. Start another run with a clock earlier than `asOf`. EC-18, EC-19, EC-20, EC-22 | All F2 checkpoints match. On returning to visibility, all expired routes disappear immediately. Time never precedes `asOf`; focus and task fit remain stable. | A stale action remains, an eligible alternate route is skipped, or a reload is needed. |

**Performance procedure:** Serve the built preview on a throttled mobile profile. Record browser, viewport, CPU and network settings. After Home loads, block provider traffic and count all requests initiated by each task/view action, including failed attempts. Measure real elapsed time from activation to the first paint showing the correct actionable picks or explanation. Use a real timer for this test. Record all 15 measurements, the empty-result measurement, and the slowest value. An average cannot hide a failed selection.

## Phase 6 — Catalog, model details, and supporting pages

**Method:** Filter unit tests, Playwright, and manual review. **Evidence:** Matching listing IDs, navigation trace, and privacy checks.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV6-01 · P6.1 | Combine Free + Vision for a model with free text chat and paid image input. Add an image generator and a free image-understanding control. EC-23 | Only the control matches. All required capabilities and listing-level conditions hold on one route. | Different providers supply parts of a match or generation is treated as image understanding. |
| EV6-02 · P6.1 | Test context `199999`, `200000`, and `null`. Select two providers, a privacy condition, and multiple capabilities. EC-24 | Only `200000` passes Long context. Either provider can match, every other filter group must match, and all capabilities must be present together. | The threshold is exclusive, unknown passes, or group logic is reversed. |
| EV6-03 · P6.2 | Search by model, developer, and provider. Sort by name, checked date, context, and input/output price using tied, unknown, and reversed price pairs. EC-25 | Default order is alphabetical. Each model appears once, including Unrated entries. Sorting uses the identified matching offer, unknowns last, then stable ID for ties. Switching price fields changes the order as expected. | A hidden listing supplies the sort value, amounts sort as strings, or Unrated models disappear from browsing. |
| EV6-04 · P6.2 | Combine a valid filter and obsolete fragment value. Search for a unique unmatched string, inspect URL, storage, logs and traffic, then reset. EC-27 | Valid filters persist, invalid values are ignored, zero results are announced, and reset restores browsing. Search text stays in memory only. | The query is persisted or transmitted, a valid filter is lost, or the user cannot reset. |
| EV6-05 · P6.3 | Follow a pick to its detail page, inspect multiple offers, and repeat F2 on catalog and detail pages. EC-20, EC-22, EC-31 | One canonical page shows separate prices, licenses, privacy, lifecycle, variants, source types, and dates. Current badges and alternatives reflect the same eligible routes as Home. Exclude the current model; link to the catalog if no alternatives remain. | A page advertises an expired route, mixes listing facts, or recommends itself. |
| EV6-06 · P6.4 | Follow a citation and methodology link, return to the original view, inspect About and Disclaimer, then visit an obsolete URL. EC-31, EC-39 | Recipe version, weights, caveats, and attribution match the release. The independence statement is visible. Back restores the view; 404 recovery links reach Home and Models under the project base. | A deep link breaks, the method disagrees with “Why”, or recovery fails. |
| EV6-07 · P6.4 | Render a provider label containing markup. Inspect the correction email and copyable fallback with no mail client configured. EC-32, EC-33 | Markup appears as text. Both templates use the subject `Data correction: <Model Name>` and exactly two body lines: `Model: <Model Name>` and `What's wrong: `. The page explains sender-address disclosure. The report excludes the search query. No prompt or upload is collected. | Imported markup becomes active, private input enters the report, or no fallback is usable. |

## Phase 7 — Weekly history, exports, and release candidate

**Method:** Snapshot fixtures, file parsing, and two clean production builds. **Evidence:** Weekly diffs, export manifest, coverage report, and artifact comparison.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV7-01 · P7.1 | Start with zero snapshots, create one, rerun in the same UTC week, then add a week with unchanged facts. EC-34 | Home and Changes show “No changes yet”. The first snapshot remains identical. Same-week reruns never create a second week. | A rebuild invents history or changes an immutable snapshot. |
| EV7-02 · P7.1 | Skip a week. Add a new listing, verified removal, price change, and free-tier change. Also change a check date and omit a provider from a partial import. EC-35 | Compare the two latest distinct weeks with their actual dates. Report only evidenced additions, removals, and value changes, with sources and applicable before/after values. | Date-only refreshes become changes, a failed fetch implies removal, or a missed week is fabricated. |
| EV7-03 · P7.1 | Change a score under the same identity, then vary the benchmark version, protocol, metric, and effort individually. EC-36 | Only the matching identity yields a score delta with both source dates. Each changed identity is separate evidence. | Different evaluations are presented as a performance gain or loss. |
| EV7-04 · P7.2 | Parse `catalog.json`, `models.csv`, `listings.csv`, `scores.csv`, `evidence.csv`, and the manifest. Include a display-only source and one score shared by several providers. EC-01, EC-37 | Allowed records join by stable IDs. The shared score occurs once. Restricted fields and affected derivatives are absent. Manifest records omissions, units, attribution, and release/schema versions. | A forbidden value, dangling reference, duplicate score, or missing file is found. |
| EV7-05 · P7.2 | Round-trip commas, quotes, newlines, Unicode, formula-like text, zero, and unknowns through the downloads. EC-06, EC-38 | UTF-8 text and field boundaries survive. Spreadsheet-like formulas remain inert text. Zero remains numeric zero; unknown values use JSON `null` and blank CSV cells. | Parsing shifts a column, changes a documented value, or exposes active formula text. |
| EV7-06 · P7.3 | Freeze the reviewed release. Inspect all 15 coverage rows, create the genuine first snapshot at launch, and build twice without provider keys. EC-16, EC-34, EC-40 | Each view has supported picks or an explained gap. Both builds yield identical rankings, reasons, and exports. Public output contains no fixtures, secrets, raw imports, or prohibited facts. | Results depend on build time, provider access, or unapproved data. |

## Phase 8 — Release verification, deployment, and recovery

**Method:** Production preview, manual accessibility review, CI inspection, and live smoke test. **Evidence:** Release ID, tested commit, CI run, deployed URL, and recovery notes.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV8-01 · P8.1 | Repeat the core journeys on mobile, tablet, and desktop. Use long labels, keyboard-only navigation, a screen reader, and reduced motion. EC-30 | Users can select, inspect, filter, and download without signing in. No horizontal page overflow or hidden actions. Focus is visible, counts are announced, warnings are readable, contrast meets WCAG AA, and badges have text. | A core action is inaccessible or depends only on color, motion, or a pointer. |
| EV8-02 · P8.1 | Run the planned verification commands and repeat EV5-04 on the production preview using the reviewed coverage report for expected results. EC-28, EC-39, EC-40 | All required commands succeed. Every task/view matches current approved data after applying expiry, within 5 seconds and with zero selection-time requests. Base-path links and downloads work. | A required check is skipped, fails, or tests a different artifact. |
| EV8-03 · P8.2 | Inspect pull-request and deployment permissions. Simulate a failing validation or browser check in a rehearsal. EC-40, EC-41 | PR checks are read-only without provider secrets. A failed check prevents deployment. Only the deployment job can publish the tested `dist/` from approved `main`; the prior passing site remains available. | A failed run can publish, secrets are available to PR checks, or deployment rebuilds untested output. |
| EV8-04 · P8.3 | Verify the hosting owner, public repository, Pages source, correction contact, and free-tier settings. Simulate reaching a paid threshold. EC-42 | All release details are confirmed. Building and serving cost $0. The maintainer can stop usage or switch to a permitted free option before charges apply. | Any required setting is unresolved or a paid dependency is needed. |
| EV8-05 · P8.3 | In a fresh browser, open the deployed task fragment and a model deep link. Follow a citation and download a CSV. EC-39 | Correct view and model appear, the citation opens its intended source, the CSV parses, and the public release ID matches the tested artifact. | A route fails, a file is stale, or the chooser requires login or payment. |
| EV8-06 · P8.4 | Rehearse an early offer withdrawal and a rollback containing a source whose permission was withdrawn. EC-21, EC-41 | Recheck expiry and rights, exclude invalid facts, rebuild with a new release ID, and preserve the weekly snapshot. Record commit, results, gaps, and next review date. | An invalid offer returns, a withdrawn source is republished, or the correction creates a second weekly snapshot. |

**Release decision:** Require passing Phase 0–7 evidence and EV8-01 through EV8-04 before publishing. Complete EV8-05 and EV8-06 before closing Phase 8. If the live smoke test fails, use the reviewed recovery procedure and rerun the affected checks.

## Run record and regression follow-up

Use one record per run. Attach the test report or list the individual results when running a group. For a newly observed failure, add a `DB-###` entry in [Discovered during build](./edgecases.md#2-discovered-during-build), link the failing `EV` ID, and add a regression scenario if the existing tests missed it.

```text
Date (UTC) / reviewer:
Phase / work block / EV IDs:
Commit / release ID / fixture / clock:
Environment / viewport / throttling:
Expected and observed results (include timing and request counts where relevant):
Result per EV ID: Pass / Fail / Blocked / Not run
Evidence link or artifact path:
Related EC or DB ID / corrective action / retest result:
Phase decision and next step:
```
