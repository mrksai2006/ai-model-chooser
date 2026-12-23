# IMPLEMENTATION PLAN — AI Model Chooser

**Status:** Draft for review · **Target:** One-week MVP · **Budget:** $0

**Specifications:** [Architecture](./architecture.md) · [Problem statement](./problemStatement.md) · [Project context](./context.md)

## 1. Delivery goal

A visitor selects Writing/Resume, Coding, Reasoning/Study, Chat, or Vision and sees up to three distinct, verified, rated free models within **5 seconds**. Each pick explains why it fits, where to use it, and its main limitation. If fewer than three qualify, the site explains the shortfall. Open and Paid views use the same evidence and ranking rules.

The first working milestone is the **task-to-recommendation journey on Day 4**. The release milestone is a tested static site on GitHub Pages with reviewed data, a searchable catalog, model pages, weekly history, and permitted downloads.

## 2. Schedule and working rules

| Target day | Work blocks | Demonstrable result | Data review alongside development |
| --- | --- | --- | --- |
| 1 | P0.1–P0.2, P1.1–P1.2 | Decisions recorded; static site builds under the repository path. | Identify permitted sources and gaps for all five tasks. |
| 2 | P2.1–P2.2, P3.1–P3.2 | Validated catalog and local import workflow. | Verify a pilot batch, including a model with multiple providers. |
| 3 | P4.1–P4.3 | Deterministic rankings and explanations for all 15 task/view combinations. | Review benchmark versions, variants, and recipe coverage. |
| 4 | P5.1–P5.3 | Working Home journey with expiry handling and no selection-time requests. | Check the recommended access routes and their limits. |
| 5 | P6.1–P6.4 | Catalog, model details, methodology, disclaimer, and correction flow. | Review licenses, privacy claims, prices, and missing citations. |
| 6 | P7.1–P7.3 | Weekly history, downloads, and a production release candidate. | Freeze the reviewed catalog and inspect all shortlists. |
| 7 | P8.1–P8.4 | Acceptance checks, deployment, live smoke test, and recovery procedure. | Recheck time-sensitive offers and sign off on coverage. |

**Time budget:** 25 work blocks of at most 90 minutes each, or up to 37.5 hours before extra data curation and review. The week is a target. If one person handles both development and verification, allow more time for source checks. Split any unfinished block at 90 minutes and record the next concrete step.

- Start each phase in a fresh session. Read the linked specifications, the last handoff, and the relevant architecture sections. Each checkbox is an independently reviewable unit of work.
- Follow the project workflow: agree on the task, implement it, review the diff, run the relevant checks, and commit the approved change. Mark a block complete only when its checks pass.
- Use synthetic records for development while the maintainer verifies real data. Keep test builds separate from production. **Source approval and working software must both be ready before publication.**
- If the schedule slips, use the approved manual import path and split remaining blocks. Preserve evidence requirements, honest shortfalls, privacy, and the zero-cost limit.

## 3. Phase-by-phase plan

### Phase 0 — Confirm decisions and check data availability

**Depends on:** Review of [architecture §13](./architecture.md#13-decisions-before-implementation). **Output:** Recorded decisions and a launch coverage worksheet.

- [x] **P0.1 — Confirm the implementation defaults.** Review Astro + TypeScript + Tailwind, static JSON, public GitHub Pages hosting, the ranking policy, Active/Beta eligibility, and the proposed 14/30/90-day review limits. Identify the GitHub owner, repository name, and public correction contact. Record decisions and unresolved items in `docs/decisions.md`. Use `conventions.md`, `edgecases.md`, and `evals.md` for the supporting specifications in the [project workflow](./context.md#9-principles).
- [x] **P0.2 — Check evidence feasibility.** Create one worksheet row per task with candidate evaluation, version, protocol, effort, original publisher, source URL, allowed uses, and expected coverage. Check public Git storage, display, ranking, history, and export separately. Treat unknown permissions as excluded. Apply the Artificial Analysis written-permission restriction even through aggregators; review LMArena separately. Keep private correspondence outside Git.

**Exit check:** Each task has a candidate evidence path or a documented reason to show a shortfall. The maintainer knows which facts may enter a public repository. Record pending contact or hosting details with a deadline before deployment.

**Completed 2026-12-16:** [Decisions and open items](./decisions.md#8-items-to-resolve) · [Launch coverage worksheet](./launchCoverage.md) · [EV0-01–EV0-16 passed](./evals.md#phase-0-acceptance-run).

### Phase 1 — Establish the static site and test harness

**Depends on:** P0.1 stack decision. **Output:** Runnable project following [architecture §9](./architecture.md#9-proposed-repository-layout).

- [x] **P1.1 — Scaffold the project.** Initialize Git if needed, pin Node.js LTS, create the Astro static project, enable strict TypeScript and Tailwind, and commit the npm lockfile. Add the `src/`, `data/`, `scripts/`, and `tests/` structure. Ignore local secrets, raw imports, private review files, and generated builds.
- [x] **P1.2 — Make project-path delivery testable.** Configure `site` and `/ai-model-chooser` as the Pages base. Add one `BASE_URL` link helper, shared layout, English labels, local assets, and navigation. Set up Vitest and Playwright with a static preview and a smoke test for navigation, styles, and direct page loads under the base path.

**Exit check:** A clean `npm ci` followed by type checks, tests, and a static build succeeds without provider keys. Preview loads at `/ai-model-chooser/` with working links and no root-relative asset errors.

**Verified 2026-12-16 (EV1-01–03):** On Node.js 24.24.0 LTS, a clean `npm ci` preserved the lockfile. `npm run check`, `npm run test:unit` (3 passed), `npm run build` (2 pages), and `npm run test:e2e` (1 passed) succeeded without provider keys. Git ignored all four disposable markers. Chromium loaded Home, Models, the stylesheet, and both SVGs under `/ai-model-chooser/` (HTTP 200 or 304), including a direct load and reload of `models/`. No Phase 1 blockers. Next: [review the static preview](../README.md#check-the-static-build).

### Phase 2 — Define catalog contracts and test data

**Depends on:** Phase 1. **Output:** `src/domain/`, `scripts/validate.ts`, and isolated `tests/fixtures/` implementing [architecture §4](./architecture.md#4-catalog-and-evidence-contracts).

- [x] **P2.1 — Define typed records.** Use Zod schemas for release, model, provider, listing and offer, benchmark, score, source, evidence, and task recipe. Separate canonical releases from provider plans. Represent price components as decimal strings, unknown numbers as `null`, and unknown training policy explicitly. Keep domain functions independent of files, network, browser, and Astro.
- [x] **P2.2 — Validate the entire catalog.** Share validation between imports and builds. Reject duplicate IDs/slugs, broken references, impossible dates, unsafe links, unsupported units, incompatible variants, missing evidence, and disallowed public storage. Add synthetic valid and invalid catalogs with fixed UTC times. Keep test records out of production inputs and make production validation reject fixture releases.

**Exit check:** A valid multi-provider fixture loads. Each invalid fixture fails with a record ID and actionable error. A documented zero survives validation while a missing value renders as `—`. An upstream publisher restriction still applies to an intermediary's records.

**[Verified 2026-12-17 (EV2-01–EV2-19)](./evals.md#phase-2-retest):** All 19 scenarios passed after the fixes for DB-015–DB-020. On Node.js 24.24.0, type checks were clean, 87 unit tests and 4 browser tests passed, and the static build generated 2 pages. In an isolated copy, both validation and build rejected a tagged fixture and a public-storage restriction independently, then accepted the valid control. No fixture identifiers appeared in `dist/`.

### Phase 3 — Prepare imports and start the launch catalog

**Depends on:** P0.2 and Phase 2. **Output:** Local tools in `scripts/import/` and an initial reviewed set of records in `data/`.

- [x] **P3.1 — Build the manual path first.** Accept permitted CSV/JSON input, map exact releases to stable IDs, normalize declared units and UTC dates, and produce a proposed diff. Flag price jumps, changed free terms, identity conflicts, and missing variants. Exclude routers and unresolved aliases. Keep unidentified codenames Unrated. Require human review before promoting changes.
- [x] **P3.2 — Add optional source adapters.** Use OpenRouter Models and Hugging Face public metadata. Support OpenRouter Benchmarks only for permitted publishers with sufficient evidence and an optional local `OPENROUTER_API_KEY`. Respect rate limits and `Retry-After`, bound retries, and stop on authentication errors. Exercise adapters with recorded synthetic responses. Keep import commands separate from the site build.

**Exit check:** Import a pilot model with two providers, inspect the diff, and repeat the import without creating duplicates. Simulate a timeout, invalid response, and missing key. Existing facts and check dates must remain intact. The manual path works independently.

**Verified 2026-12-17, re-run 2026-12-18 (EV3-01–EV3-31):** [Import and review tools](../scripts/import/cli.ts) and the [Phase 3 acceptance run](./evals.md#phase-3-acceptance-run) recorded 31 passed, 0 failed, 0 blocked. On Node.js 24.24.0, `npm run check` reported 0 errors, 137 unit tests and 4 browser tests passed, and the static build generated 2 pages without provider keys. [DB-021–DB-027](./edgecases.md#db-021--unknown-sections-and-malformed-mappings-looked-like-clean-imports) record the fixes. `npm run validate` reports an absent pre-data catalog and exits 0; use `npm run validate -- --require-catalog` to fail while no approved catalog is committed. The reviewed launch records remain pending [O03](./decisions.md#8-items-to-resolve). Next: Phase 4 against fixtures while the data review lane continues.

#### Data review lane — Days 2 to 6

The maintainer works toward **approximately 25 canonical releases**, in small batches of up to five. Run the following checks for each batch while Phases 4–7 proceed against fixtures:

1. Verify identity, lifecycle, license, compatible effort settings, and effective capabilities per listing. Check the actual access link or local setup steps.
2. Record provider-specific free conditions, signup requirements, limits, paid input/output prices, privacy terms, check dates, and known expiries. A zero API price alone does not establish free access.
3. Capture permitted scores with original units, protocol, variant, source type, direct citation, and date. Activate only approved, versioned task recipes. Prefer one comparable evaluation at 100% weight per task for launch.
4. Validate the batch and review its effect on coverage. Track `task / access / eligible models / top picks / exclusion reasons / evidence gaps`. Use this report for P7.3. Never pad a shortlist to meet the catalog target.

### Phase 4 — Build the recommendation engine

**Depends on:** Phase 2 and the approved ranking policy. Real-data review can continue in parallel. **Output:** Tested domain functions and the build-time [HomeIndex](./architecture.md#71-browser-data-contract).

- [x] **P4.1 — Implement eligibility and time rules.** Check identity, model and listing lifecycle, evidence, task support, variant, access conditions, and usable route together. Derive badges and `validUntil` from the earliest applicable review, expiry, or retirement deadline. Accept `verifiedAt <= now < validUntil`. Prefer the most recently verified compatible listing, then stable ID.
- [x] **P4.2 — Implement comparable scoring.** Pin the recipe's selection policy and form one complete reference group per task and release before access filtering. Reject overlapping evaluations, incomplete inputs, and invalid weights. Apply the [relative-position formula](./architecture.md#63-comparable-scores-and-ordering), including metric direction and ties. Sort unrounded results deterministically. Handle zero and single-model groups without inventing a score.
- [x] **P4.3 — Generate page data.** Use `Release.asOf` to prepare all 15 ordered candidate lists, reserve candidates, qualifying listing IDs, explanations, citations, and exclusion counts. Derive catalog summaries, same-task alternatives, and methodology inputs from the same records. Generate the coverage report for review.

**Exit check:** Vitest covers zero through four eligible models, duplicate providers, ties, reversed metrics, missing signals, mixed raw units, and exact expiry. Reproduce the architecture's synthetic `0.85` example. Switching access views preserves task fit. Repeated builds with identical inputs produce the same order and reasons.

**Verified 2026-12-18:** The [Phase 4 acceptance run](./evals.md#phase-4-acceptance-run) matched all 15 synthetic F1 rows and the `0.85` example. The [engine](../src/domain/recommendation.ts) prepares review coverage and the [HomeIndex builder](../src/build/home-index.ts) projects the same decisions. For an approved catalog, run `npm run coverage:ranked -- --catalog <path>`. Production data remains pending O03.

### Phase 5 — Deliver the Home journey

**Depends on:** Phases 1 and 4. **Output:** `src/pages/index.astro`, reusable recommendation components, and local browser behavior.

- [x] **P5.1 — Render the decision in HTML.** Add five task cards, Free/Open/Paid sections, a maximum of three distinct picks, and meaningful shortfall messages. Show provider, use route, limit, checked date, terms, signup requirement, privacy warning, and Try it or Setup steps. Build the expandable “Why” panel from the exact recipe and evidence used to rank the pick.
- [x] **P5.2 — Add local interaction.** Embed the compact `HomeIndex`. Implement Free-first task selection, direct fragments such as `#coding-open`, browser Back, focus movement, and result announcements. Retain anchor navigation and dated snapshot labels when JavaScript is disabled.
- [x] **P5.3 — Handle changes between releases.** Check time on load, selection, return to a visible tab, and the next cutoff. Clamp time to at least the release timestamp. Replace an expired listing with another eligible route for that model before promoting a reserve model. Refresh reasons, counts, and limits while preserving keyboard focus.

**Exit check:** With provider access blocked, exercise every task and view. Each selection shows usable results or a truthful explanation within 5 seconds and makes zero network requests. Verify the expiry scenario below with a controlled browser clock.

#### Shared acceptance scenario

Use synthetic models in task order `A, B, C, D, E`. Model A has two compatible free listings. B's evaluated Max variant is paid-only, although B offers a free Standard route. C, D, and E have eligible free routes.

| Event | Expected Free results |
| --- | --- |
| Initial selection | A, C, D. B cannot borrow Max evidence for Standard. |
| A's preferred free listing expires | A, C, D. A now links to its second provider. |
| A's second free listing expires | C, D, E. The reference group stays fixed. |
| E's free route also expires | C, D, with an explanation for the missing third pick. |

Reuse the scenario in the catalog and detail tests to catch disagreements between pages.

**Verified 2026-12-20:** The [Phase 5 acceptance run](./evals.md#phase-5-acceptance-run) passed EV5-01–EV5-20 with isolated synthetic F1/F2 builds, the pre-data build, and a controlled browser clock. The throttled mobile run measured all 15 selections plus the empty result at or below 93 ms with zero selection-time network requests. Production data remains absent pending O03 review.

### Phase 6 — Complete catalog browsing and evidence pages

**Depends on:** Phase 4 and the shared components from Phase 5. **Output:** All routes in [architecture §3](./architecture.md#3-pages-and-user-journeys) except history and exports.

- [x] **P6.1 — Implement listing-aware search and filters.** Match model, developer, and provider names locally. Cover the [locked taxonomy](./context.md#6-taxonomy-locked), including the 200,000-token threshold. Apply AND across groups, OR within categories, and require all selected capabilities on one matching listing. Test that Free + Vision excludes a free text-only route paired with a paid vision API.
- [x] **P6.2 — Build `/models/`.** Default to alphabetical order. Support name, verification date, context, and separate input/output price sorts. Identify the matching offer, put unknowns last, and break ties by stable ID. Show each model once, including Unrated entries. Keep search text in memory; share only recognized filter fragments. Add reset, empty states, and announced counts.
- [x] **P6.3 — Build `/models/[slug]/`.** Generate one static page per canonical release with `getStaticPaths()`. Group offers by provider and route. Show lifecycle, price, license, privacy, raw scores with variants, source type, citations, update date, and alternatives excluding the current model. Apply the shared expiry rules to badges, listings, filters, and alternatives.
- [x] **P6.4 — Publish supporting pages.** Complete `/about/`, `/methodology/`, `/disclaimer/`, and `/404.html`. Generate recipe weights and caveats from release data. Include the independence statement, privacy guidance, and a `mailto:` correction link with a copyable fallback. Use the subject `Data correction: <Model Name>` and exactly two body lines: `Model: <Model Name>` and `What's wrong: `. Explain email address disclosure.

**Exit check:** A user can follow a pick to its listing, evidence, and methodology, then return to the same view. Deep links work under the project base. No filter borrows another listing's price, capability, or privacy policy. Search text never appears in a URL or request.

**2026-12-20:** [Phase 6 checks](./evals.md#phase-6-acceptance-run) use isolated synthetic releases. Production data awaits O03 approval. The correction flow originally used a clearly labeled, non-delivering preview address pending O05; the owner supplied the public mailbox `mrksai2006@gmail.com` on 2026-12-24.

### Phase 7 — Produce history, downloads, and the release candidate

**Depends on:** Phase 4 for data outputs; Phases 5–6 and the reviewed catalog for the release candidate. **Output:** `/changes/`, `/exports/`, and a production `dist/` ready for verification.

- [x] **P7.1 — Add weekly snapshots.** Implement `scripts/snapshot.ts` as an explicit maintainer command. Store one immutable, permitted snapshot per reviewed UTC week. Compare the latest two distinct weeks using stable listing IDs and exact evaluation identities. Show dates, sources, and before/after values on `/changes/` and a Home summary. Show “No changes yet” until a real difference exists.
- [x] **P7.2 — Generate downloads.** Create `catalog.json`, `models.csv`, `listings.csv`, `scores.csv`, `evidence.csv`, and a manifest containing release ID, schema version, units, attribution, and omissions. Recheck export rights for raw and derived fields, remove dangling references, and validate UTF-8, CSV escaping, formula-like text, zero, and missing values.
- [x] **P7.3 — Freeze reviewed inputs.** Review the coverage report for all 15 combinations. Resolve or omit disputed facts. Set the release ID, UTC `asOf`, and schema, methodology, and recipe versions in `data/release.json`. Create the first genuine weekly snapshot. Build from approved data with provider keys absent. Inspect the artifact for fixture records, raw imports, secrets, and restricted content.

**Exit check:** Use synthetic weeks to test additions, changes, verified removals, skipped weeks, and midweek corrections. The first production release shows “No changes yet”. Parse every download and verify join keys and omissions. Two builds of the frozen inputs produce identical rankings and exports.

**Verified 2026-12-20 — P7.1 and P7.2.** `npm run check` was clean; 219 unit and 34 browser tests passed, including 25 Phase 7 unit and two browser tests. Two isolated builds of a frozen synthetic correction produced byte-identical Home HTML and all six export files. The embedded rankings and explanations agreed with the reviewed inputs across all 15 views. Coding Free and Paid each had two picks; Coding Open had no matching access, and the other 12 views had no approved recipe. The no-JavaScript preview served the dated comparison and all downloads under the project base. The keyless pre-data build generated eight pages; inspection found no fixture, raw import, restricted-source or credential markers.

**Verified 2026-12-24 — P7.3 (empty launch release).** Frozen release `release-2026-12-23` at `2026-12-23T19:00:00.000Z` in `data/catalog.json` (schema `1.2.0`, methodology `1.0.0`, no model records or activated recipes yet) with matching `data/release.json`. `npm run validate -- --require-catalog` passed (0 models, 0 listings), `npm run snapshot` created the immutable first week [`data/snapshots/2026-12-21.json`](../data/snapshots/2026-12-21.json), `npm run build` generated 8 pages plus the six verified downloads, and `npm run check`, 236 unit tests and 35 browser tests passed. All 15 views render an explained no-approved-recipe gap and `/changes/` shows “No changes yet”. Real model data curation remains tracked under [O03](./decisions.md#8-items-to-resolve); adding models or recipes requires a new reviewed release and a new weekly snapshot.

### Phase 8 — Verify, deploy, and hand over

**Depends on:** Phase 7 and confirmed Pages owner and correction contact. **Output:** Verified public release and a repeatable recovery procedure.

- [ ] **P8.1 — Run acceptance checks.** Execute the matrix in §4 against the production preview and the deterministic fixture suite. Test mobile, tablet, and desktop, including keyboard navigation, visible focus, screen-reader announcements, contrast, reduced motion, and narrow layouts. Fix release-blocking failures before continuing.
- [x] **P8.2 — Automate verification.** Configure GitHub Actions on standard free runners. Pull requests run read-only checks without provider secrets. On approved `main` changes, build once, run browser and download checks against that `dist/`, and pass the tested artifact to the deployment job. Grant Pages write and identity permissions only to that job.
- [ ] **P8.3 — Publish the approved release.** Verify free-tier limits, repository visibility, Pages source, `site`, and `base`. Deploy the tested artifact at `https://<owner>.github.io/ai-model-chooser/`. Open a task fragment, a deep model URL, a citation, and a CSV download from a fresh browser. Confirm the expected release ID.
- [ ] **P8.4 — Rehearse recovery and hand over.** Confirm that a failed check prevents deployment. Rehearse a correction locally: revert or fix the affected input, revalidate current permissions and expiries, rebuild, and compare the results. Record the release ID, commit, verification results, open data gaps, and next review date.

**Exit check:** The live site passes the smoke test without login, payment, or provider keys. The maintainer can publish a correction without waiting for the weekly snapshot or restoring withdrawn data.

**In progress 2026-12-24 — P8.2 implemented; local acceptance suite passed.** Added [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) and [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml); the Phase 8 workflow-contract test passed 4/4. Added [release, deployment, and recovery procedure](./release.md), the Phase 8 production acceptance spec (`tests/e2e/phase-8-release.spec.ts`) and reduced-motion CSS. Latest run: `npm run check` 0 errors, `npm run validate -- --require-catalog` passed, 240 unit tests passed, `npm run build` emitted 8 pages and six verified exports, and `npm run test:e2e` passed 37 tests (including EV8-05/EV8-11 production no-JS and export checks). Remaining before closing Phase 8: manual accessibility review, enable GitHub Pages (O04), push `main`, run the live smoke test, and rehearse recovery; record results in [release.md](./release.md).

## 4. Verification and release criteria

The following command names are **planned npm scripts** to establish during implementation. Run each check as soon as its corresponding block is available.

| Check | Planned command or method | Required evidence |
| --- | --- | --- |
| Clean install and types | `npm ci`, `npm run check` | Pinned dependencies install; Astro and TypeScript checks pass. |
| Release data | `npm run validate` | References, dates, rights, recipes, and eligibility pass. No fixtures in production. |
| Domain rules | `npm run test:unit` | Vitest covers identity, price units, eligibility, scoring, ties, expiry, snapshots, and exports. |
| Static generation | `npm run build` | `dist/` builds from committed inputs without provider credentials or live data calls. |
| Browser journeys | `npm run test:e2e` against the built preview | Playwright verifies all 15 combinations, direct links, Back, filters, expiry, and downloads under `/ai-model-chooser/`. |
| Five-second target | Time selection to the first painted actionable result or explanation on a throttled mobile profile. Observe requests during each selection. | Record the slowest result, viewport, and throttle settings. Every selection takes at most 5 seconds with zero requests. |
| Trust and accessibility | Manual review against [architecture §§11–12](./architecture.md#11-user-experience-privacy-and-performance) | Check source/date trails, privacy, no signup, keyboard flow, dated no-JS fallback, and responsive layouts. |
| Cost and recovery | Inspect hosting settings and simulate a failed release. | $0 infrastructure, no paid fallback, previous successful site remains available. |

**Release rule:** A shortage of evidence is a valid user-facing outcome when explained. An unsupported recommendation, a missing citation, a leaked secret, or a failed acceptance check blocks release. Correct the affected input or implementation and rerun the relevant checks.

## 5. After launch

**Weekly:** Recheck free access and review due price, license, and setup claims. Import locally, review the diff and coverage report, validate, create the week's snapshot, and publish through the same tested workflow. Start showing changes only after two genuine weekly snapshots exist.

**Between reviews:** Correct verified errors immediately with a new release ID. Preserve the existing weekly snapshot. If a source becomes unavailable, keep the original verification dates and let the expiry rules suppress stale offers. If a free service would start charging, stop using it before charges apply.

**Later scope:** Scheduled imports may propose changes for review. Accounts, voting, alerts, media generation, advanced comparisons, and native apps remain outside the MVP.

### Session handoff template

Record progress in the project documents so the next session can resume from a verified state.

```text
Phase / block:
Completed work and changed paths:
Checks run and results:
Decisions, coverage gaps, or blockers:
Reviewed commit or release ID, if available:
Next block and its first action:
```
