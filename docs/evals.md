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

## Phase 1 — Static site and test harness

**Method:** Clean checkout, build, Vitest, and Playwright smoke test. **Evidence:** Command results and preview request log.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV1-01 · P1.1 | Install using the pinned Node.js version and `npm ci`. Remove provider credentials and run checks, unit tests, and a static build. EC-40 | Each command exits successfully, the lockfile stays unchanged, and static HTML is generated without provider calls. | A local-only dependency, provider key, or live data request is required. |
| EV1-02 · P1.1 | Check ignore rules using disposable markers for environment files, raw imports, private notes, and build output. | Markers stay outside version control. Only intended source, reviewed inputs, and the lockfile are tracked. | Any private marker or generated build is staged. |
| EV1-03 · P1.2 | Open `/ai-model-chooser/`, follow navigation, and reload a nested route directly. EC-39 | Pages, styles, scripts, and local assets load at the configured base. Navigation works after a hard reload. | A link escapes the base path, an asset returns 404, or the site works only at `/`. |

## Phase 2 — Catalog contracts and fixtures

**Method:** Zod validation, Vitest, and a production-input rejection check. **Evidence:** Fixture IDs, validation results, and diagnostics.

| Test / block | Scenario | Expected behaviour and pass criterion | Fail if |
| --- | --- | --- | --- |
| EV2-01 · P2.1 | Load one model with two providers, separate plans, scores, and evidence. EC-03 | One canonical model resolves to the correct distinct listings. Each listing retains its own terms and references. | The model is duplicated, a plan is overwritten, or a score is copied per provider. |
| EV2-02 · P2.1 | Supply zero, `null`, and unknown training policy. Convert `0.00000025` per token with no output price. Include a subscription. EC-06, EC-07 | Zero survives. Unknown numbers remain `null` and display as `—`; training policy shows Unknown. Input becomes `0.25` per million exactly. Output stays unknown; subscription terms keep their own unit. | Zero disappears, missing data becomes zero, or a price is inferred or rounded incorrectly. |
| EV2-03 · P2.2 | Independently introduce duplicate IDs/slugs, missing references or citations, invalid date ranges, unsafe URLs, unsupported units, and incompatible score records. EC-05 | Every invalid fixture is rejected with the offending record ID and field path. A valid control passes the same validator. | Any invalid fixture passes, the control fails, or a diagnostic cannot locate the fault. |
| EV2-04 · P2.2 | Feed production validation a fixture release and a record whose original publisher forbids public storage. EC-01, EC-40 | Both inputs independently stop the production build before publication. | Either enters public release data or `dist/`. |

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
| EV6-07 · P6.4 | Render a provider label containing markup. Inspect the correction email and copyable fallback with no mail client configured. EC-32, EC-33 | Markup appears as text. The report contains only public IDs and a canonical URL, explains sender-address disclosure, and excludes the search query. No prompt or upload is collected. | Imported markup becomes active, private input enters the report, or no fallback is usable. |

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
