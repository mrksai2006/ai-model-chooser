# EDGE CASES — AI Model Chooser

**Scope:** MVP · **Sources:** [Implementation plan](./implementationPlan.md) and [Architecture](./architecture.md)

## 1. Anticipated

Use the case IDs in tests and review notes. The work-block references point to the [phase-by-phase plan](./implementationPlan.md#3-phase-by-phase-plan). Use synthetic records and a fixed clock for repeatable checks.

**Release rule:** A valid catalog can yield fewer than three picks, including none. Explain the shortfall. Invalid release data, unsupported claims, missing citations, exposed secrets, or failed acceptance checks [block publication](./implementationPlan.md#4-verification-and-release-criteria).

**Source permissions, imports, and validation** · P0.2, P2.1–P3.2 · [Architecture §§4–5](./architecture.md#4-catalog-and-evidence-contracts)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-01 | A public API, aggregator, or manual CSV supplies data with unclear reuse rights. | Check the original publisher's permissions for public Git storage, display, ranking, history, and export separately. Exclude unknown uses. Artificial Analysis data requires written permission for model-selection guidance, even through an intermediary. | Source review and validator |
| EC-02 | An optional key is missing, authentication fails, or a provider returns a timeout, rate limit, or incomplete response. | Skip an unavailable adapter, stop on authentication failure, and bound retries while honoring `Retry-After`. Preserve the last reviewed records and check dates. Manual import and static builds still work. | Mock adapter responses |
| EC-03 | The same import runs twice, or two providers list the same release under different names. | Reuse the canonical model ID and stable listing IDs. A second identical import produces no duplicates. Preserve distinct plans and routes. | Import diff |
| EC-04 | A router, moving alias, or unidentified codename appears in the feed. | Exclude routers. Pin an alias only when the exact release is verified. Keep unidentified models Unrated and out of recommendations. | Import fixtures |
| EC-05 | A release contains duplicate IDs or slugs, broken references, impossible date ranges, unsafe URLs, or unsupported units. | Fail validation with the record ID and field path. Hold disputed import changes for review before they enter the catalog. | Invalid release fixtures |
| EC-06 | A source omits a score, price, or training policy; another explicitly reports zero. | Preserve documented zero. Store missing numbers as `null`, display `—`, and leave CSV cells blank. Show unknown training policy as **Unknown**. | Unit and export tests |
| EC-07 | A per-token price is very small, only one price component is known, or billing is by subscription. | Convert documented token rates with decimal-safe arithmetic. For example, `0.00000025` per token becomes `0.25` per million. Keep input and output separate. Do not invent the missing rate or compare unlike units. | Unit tests |
| EC-08 | An API reports zero price, a provider requires signup, or free access has a quota or expiry. | Require verified free conditions before showing a Free badge. Show the applicable tier, signup requirement, main limit, check date, and known expiry before the visitor follows the link. | Listing review |

**Eligibility, ranking, and explanations** · P4.1–P4.3, P5.1 · [Architecture §6](./architecture.md#6-recommendation-engine)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-09 | A model has open weights, a free chat, and a paid API. | Allow it in each qualifying view, once per shortlist. Open requires reviewed weights, license, difficulty, and a usable local route. A weights download alone does not qualify as free hosting. | Unit tests |
| EC-10 | A model is Active but its only listing is Retiring, or the model itself is Deprecated. | Under the proposed Active/Beta policy, check both lifecycles. Keep historical entries available for reference, exclude ineligible routes from new picks, and label Beta clearly. | Unit tests |
| EC-11 | A model is Rated for another task, lacks a required signal, or has a Max score available only on a paid route. | Require complete evidence for the selected task and a compatible listing variant. Do not reuse Max evidence for Standard or redistribute missing weights. Explain the exclusion. | Unit tests |
| EC-12 | A recipe counts the same evaluation twice through a mirror or composite index, or its weights are invalid. | Reject the recipe. Require independent inputs and positive weights totaling 100. Never combine raw Elo, index, and percentage values directly. | Recipe validation |
| EC-13 | Several runs exist for one model, or a metric rewards lower values. | Use the pinned protocol, variant, date window, and selection rule rather than the best attempt. Apply the declared metric direction. “Why” must cite the actual run, source type, variant, and date. | Ranking fixtures |
| EC-14 | Two of three models tie for first, or a tie crosses the third-pick cutoff. | In the three-model example, each leader has position `(1 + 0.5) / 2 = 0.75`. Mark ties, sort unrounded fit by descending value, and break ties by stable model ID. Return at most three picks. | Vitest with shuffled inputs |
| EC-15 | No recipe is approved, the reference group is empty, or only one comparable model exists. | With no comparison data, explain the gap and link to the catalog. If the whole group has one eligible model, show it without a percentile and state that comparison is unavailable. | Unit and browser tests |
| EC-16 | A view has zero, one, two, three, or four eligible models after filtering a larger reference group. | Show respectively zero, one, two, three, or three distinct picks. Explain shortfalls with actual exclusion reasons. Keep the release reference group fixed across views. Never fill Free with Paid or Unrated entries. | Unit and browser tests |
| EC-17 | A model has several eligible listings or a provider changes its price. | Prefer the most recently verified compatible listing, then stable listing ID. Neither price nor provider count improves benchmark fit. Keep the other routes on the model page. | Unit tests |

**Expiry and reserve candidates** · P4.1, P5.3, P6.3 · [Architecture §7](./architecture.md#7-static-delivery-and-freshness)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-18 | Verification starts in the future, or provider expiry precedes the review deadline. | Use the earliest applicable review, expiry, or retirement cutoff. Eligibility starts at `verifiedAt` and ends immediately at `validUntil`. Check one millisecond before, exactly at, and one millisecond after each boundary. | Fixed-clock unit tests |
| EC-19 | A provider gives an ambiguous local deadline, or the browser clock predates the release. | Resolve the provider timezone before accepting the deadline. Hold ambiguous cases for review. Build at `Release.asOf` and never evaluate browser freshness earlier than that timestamp. | Validator and browser clock |
| EC-20 | A tab stays open or hidden across several expiries. | Recheck on load, selection, return to visibility, and the next cutoff. Drop all expired routes, refresh counts, limits, filters, and alternatives, and preserve keyboard focus. | Playwright clock |
| EC-21 | An offer ends earlier than its announced deadline. | Show the actual verification date. Publish a reviewed correction promptly with a new release ID. Preserve the existing weekly snapshot. | Correction rehearsal |

**EC-22 — Sequential expiry across pages.** Use the [shared acceptance scenario](./implementationPlan.md#shared-acceptance-scenario) with task order `A, B, C, D, E`. A has two eligible free providers. B's evaluated Max variant is paid-only; its free route offers Standard. C, D, and E have qualifying free routes. Advance the browser clock without reloading.

| Event | Expected Free picks | Additional check |
| --- | --- | --- |
| Initial selection | A, C, D | B's Standard route does not inherit Max evidence. |
| A's preferred listing expires | A, C, D | A's action, limit, and verification date now refer to its second provider. |
| A's second listing expires | C, D, E | E moves up from the reserve list without a network request or recalculating task fit. |
| E's free listing expires | C, D | Explain the missing third pick. Current catalog filters and alternatives agree with the remaining routes. |

**Browsing, navigation, accessibility, and privacy** · P5.1–P6.4, P8.1 · [Architecture §3](./architecture.md#3-pages-and-user-journeys)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-23 | A model offers free text chat and a paid vision API, or different providers meet different selected capabilities. | Require one listing to satisfy all listing-level conditions. Free + Vision must exclude the example. Image generation alone does not establish image understanding. | Filter fixtures |
| EC-24 | Context limits are 199,999, 200,000, or unknown; multiple filters are selected. | Only the 200,000-token listing meets Long context. Apply AND across groups, OR within categorical groups, and require every selected capability. | Boundary tests |
| EC-25 | Filtered listings have equal values, missing prices, or different input and output rates. | Sort by the selected field of the matching listing, show which offer was used, place unknowns last, and break ties by stable ID. Keep Unrated models browsable. | Catalog tests |
| EC-26 | A new task follows a Paid selection, a visitor opens `#coding-open`, or the visitor uses Back. | A fresh task opens Free. A valid direct fragment opens its requested view. Back restores the prior selection. Focus the results heading and announce the updated count. | Playwright navigation |
| EC-27 | A filter fragment contains obsolete values or a search produces no matches. | Ignore unknown values, retain valid selections, show the result count, and offer reset. Keep search text in memory and out of URLs, requests, and logs. | Browser and network inspection |
| EC-28 | Provider APIs are offline or a mobile device is slow. | After Home loads, each of the 15 task/view selections displays actionable results or an explanation within 5 seconds with zero selection-time requests. | Throttled Playwright run |
| EC-29 | JavaScript is unavailable. | Keep HTML anchor navigation, expandable evidence, and usable links. Label results as a dated snapshot and show verification and cutoff dates. | JavaScript-disabled preview |
| EC-30 | Long names and limits wrap on a narrow display, or the visitor uses only a keyboard. | Keep actions and warnings readable without horizontal page scrolling. Provide visible focus, text alongside badges, usable controls, and announced changes. | Mobile and keyboard review |
| EC-31 | A model has no qualifying alternative, or a visitor follows an obsolete model URL. | Exclude the current model from alternatives. Link to the filtered catalog if none remain. The 404 page offers working Home and Models links. | Direct-link tests |
| EC-32 | No email client is configured, or a page contains a visitor's search terms. | Provide a copyable correction template with the subject `Data correction: <Model Name>` and exactly two body lines: `Model: <Model Name>` and `What's wrong: `. Explain sender-address disclosure and omit search text and personal details. | Manual review |
| EC-33 | Imported labels contain markup, or a free cloud route accepts personal documents. | Render imported text literally. Validate destination URLs and show the personal-information warning before leaving. Do not collect prompts or uploads on the chooser. | Browser inspection |

**Weekly history, exports, and deployment** · P7.1–P8.4 · [Architecture §8](./architecture.md#8-weekly-history-and-downloads) and [§10](./architecture.md#10-build-deployment-and-recovery)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-34 | There are fewer than two distinct weekly snapshots, no actual differences, or a second build in the same UTC week. | Show “No changes yet” when no comparison or change exists. Keep one immutable reviewed snapshot per week. A rebuild or correction cannot create an extra week. | Snapshot fixtures |
| EC-35 | A week is skipped, a check date changes, or a provider disappears from a partial import. | Compare the two latest distinct weeks and label the actual dates. Ignore date-only refreshes. Require confirmed evidence before reporting removal. | Snapshot diff tests |
| EC-36 | A benchmark changes version, protocol, metric, or effort while keeping its display name. | Treat the new result as separate evidence. Report a score delta only for matching evaluation identities. Include both source dates for a genuine change. | Snapshot diff tests |
| EC-37 | A source allows display but prohibits export, or one score serves several provider listings. | Omit restricted fields and affected derived values, remove broken references, and document omissions. Join by stable IDs without multiplying scores by provider count. | Parse generated exports |
| EC-38 | CSV text includes commas, quotes, line breaks, Unicode, or formula-like prefixes. | Preserve UTF-8 and field boundaries, protect spreadsheet users from formula-like text, and round-trip genuine numeric zeros and missing values correctly. | CSV round-trip tests |
| EC-39 | A deep page, asset, or download works at `/` but fails under GitHub Pages. | Resolve internal URLs through the configured base. Verify direct model navigation, a task fragment, recovery links, and a CSV download under `/ai-model-chooser/`. | Production preview |
| EC-40 | A production build needs provider credentials, changes ranking order on repetition, or contains fixtures, raw imports, or secrets. | Block publication. Build from the same approved inputs and `asOf` without provider keys. Compare rankings and exports, then inspect the tested `dist/` artifact. | Clean builds and artifact review |
| EC-41 | Validation or browser checks fail, or a rollback would restore withdrawn data. | Keep the last passing deployment on failure. For corrections, recheck current permissions and expiry before rebuilding. Publish only the tested artifact. | Deployment rehearsal |
| EC-42 | Hosting or a source adapter would start incurring charges. | Stop before charges apply. Reduce usage, use permitted manual curation, or move the static output to an approved free host. | Maintainer review |

**Decisions and evidence feasibility** · P0.1–P0.2 · [Decision log](./decisions.md#8-items-to-resolve) and [launch coverage worksheet](./launchCoverage.md)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-43 | The owner approves the stack but leaves a policy undecided, or approves ranking rules without selecting benchmarks. | Record only the decisions explicitly approved, with the date and reference. Assign each open item an owner and deadline. Policy approval alone does not clear a score for ranking. | EV0-01 · Decision log |
| EC-44 | The repository is public, but Pages is disabled or the correction mailbox is still pending. | Record the project URL as a target. Track hosting and contact verification separately with deadlines before deployment. Never use a Git author address as the public contact. | EV0-01 · O04–O05 |
| EC-45 | A license covers benchmark questions or historical judgments, but the desired scores come from a separate publication. | Check the grant for the exact results and version. For example, the MT-Bench dataset license does not cover the live LMArena leaderboard. Exclude uses without a verified grant. | EV0-03 · Source and license comparison |
| EC-46 | A publisher privately permits display or ranking but does not grant public Git storage. | Keep the affected data and correspondence out of Git. Record only the public-safe scope of permission and the resulting coverage gap. | EV0-03 · Rights table and proposed diff |
| EC-47 | A release file gives only its publication date, or reports the best score across multiple prompt settings without identifying the winning configuration. | Mark the missing run date or configuration in the worksheet. Do not substitute the file date or infer the effort. Exclude the result until a dated, comparable run is verified. | EV0-02 · Source metadata review |
| EC-48 | A large results file contains repeated releases, historical models or variants unavailable on the target routes. | Report source row counts separately from distinct qualifying models. Keep the task in the worksheet and explain any unconfirmed coverage or shortfall instead of promising three picks. | EV0-02 · Five-task worksheet |

**Static site and test harness** · P1.1–P1.2 · [Phase 1 evaluations](./evals.md#phase-1--static-site-and-test-harness)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-49 | A local install hides an undeclared dependency, or `package.json` and the lockfile disagree. | On the pinned Node.js LTS, a clean `npm ci` must leave the lockfile unchanged. A mismatch must fail installation. Checks, unit tests, and the build must work without global project tools. | EV1-01 · Clean checkout and lockfile diff |
| EC-50 | An import or asset path differs from the filename only in letter case and works on Windows. | Match the tracked filename exactly. Both pages must build and load their local assets on a case-sensitive filesystem. | EV1-01, EV1-03 · Case-sensitive build and preview |
| EC-51 | An environment file, raw import, private note, or generated file was tracked before an ignore rule was added. | Check the Git index as well as ignore rules. Keep these files out of version control even when they are absent from `dist/`. Keep the npm lockfile tracked. | EV1-02 · Disposable markers, `git check-ignore` and `git ls-files` |
| EC-52 | The base ends in `/`, a helper input starts with `/`, or the input is empty. | Join with exactly one separator. An empty input returns the site home. Preserve route trailing slashes and fragments. The Models canonical URL must contain the project prefix exactly once and use the public origin even in local preview. | EV1-03 · Vitest path cases and Playwright canonical link check |
| EC-53 | A dev server already occupies the preview port, or `dist/` is missing or stale. | Build from the current checkout before starting Playwright. Fail the smoke run if the static preview cannot start; never accept a pass from an unrelated server. | EV1-03 · Occupied-port and missing-build checks |
| EC-54 | A fallback page returns HTTP 200 for a missing stylesheet or SVG. | Verify that Tailwind styles take effect and local images decode on initial load and after a nested page reload. A successful HTTP status alone is insufficient. | EV1-03 · Playwright computed styles, image dimensions, and request log |

**Catalog contracts and validation** · P2.1–P2.2 · [Architecture §4](./architecture.md#4-catalog-and-evidence-contracts) and [Phase 2 evaluations](./evals.md#phase-2--catalog-contracts-and-fixtures)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-55 | A catalog file is missing, empty, truncated, or not valid JSON. | Fail with the file path and the parse location or a missing-file diagnostic, never a bare stack trace. Exit nonzero and do not continue with a partial catalog. | Malformed-file fixtures |
| EC-56 | A record declares an unsupported or missing `schemaVersion`, uses an unrecognized lifecycle, access-method, billing, or training-policy value, or carries fields from another version. | Reject it with the record ID, field path, and the supported version or allowed values. Never partially parse it, apply a permissive default, or silently drop unknown fields. | Invalid schema and enum fixtures |
| EC-57 | A score names a variant or effort setting the benchmark does not define, or a listing claims a supported configuration the model does not declare. | Reject the record with its ID and field path. Never infer an effort setting, map an unknown variant to a default, or widen a listing's supported configurations. | EV2-03 · Invalid variant fixtures |
| EC-58 | A score, price, free condition, or privacy claim has no evidence, or its evidence lacks a direct URL or observation date. | Fail validation with the record ID and field path. `Release.asOf`, the build date, or a publication date never substitutes for a missing check or evaluation date. | EV2-03 · Invalid evidence fixtures |
| EC-59 | A price arrives as a JSON number, locale-formatted text, a negative value, or without its currency; a local setup has no quoted price; a paid cloud route omits its billing terms. | Require canonical decimal strings with a supported currency and unit. Reject coercible, negative, or ambiguous values. Accept a local setup without inventing a price, and reject or exclude a paid route without dated billing terms. Keep unknown numbers `null` and display `—`. | EV2-02, EV2-03 · Price and offer fixtures |
| EC-60 | A timestamp omits its timezone, names a date that does not exist, or depends on the machine's local timezone. | Parse and store UTC instants. Reject impossible or ambiguous values with the record ID and field path, and produce identical validation results under any machine timezone. | Fixed-clock timezone and calendar fixtures |
| EC-61 | The import path accepts a catalog that the build path rejects, or the reverse, because validation is duplicated or configured differently. | Run one shared schema and reference validator in both paths. The same fixture produces the same verdict and diagnostic in each. Production builds must not depend on import tooling. | Import and build validation parity test |
| EC-62 | A synthetic or fixture release enters production inputs or a production build. | Production validation rejects fixture-tagged records with the record ID. Fixtures stay under `tests/fixtures/` and never appear in production inputs or `dist/`. | EV2-04 · Production-validation fixture rejection |
| EC-63 | A validation or import diagnostic echoes a secret, raw provider response, or private note. | Report the record ID and field path with a safe description, such as `listings[demo-free].offer.reviewBy: invalid UTC timestamp`. Keep values, raw responses, and private notes out of logs, and exit nonzero. | Fixture with a decoy secret in an invalid field |

## 2. Discovered during build

**Phase 0 review · 2026-12-15 UTC (2026-12-16 local)** · Windows working tree based on `8147a2f`. The cases below came from comparing the project documents and inspecting the sources cited in the [launch worksheet](./launchCoverage.md#task-worksheet). A passing exclusion check can still leave a coverage gap open under [O03](./decisions.md#8-items-to-resolve).

### DB-001 — The confirmed stack still offered two frameworks

**P0.1 · Verified · EC-43**

- **Reproduce:** Compare the stack in `context.md` §11 at `8147a2f` with the owner’s acceptance of D06 and D33.
- **Expected:** The confirmed stack names the selected framework and hosting platform.
- **Observed:** The context still offered Next.js or Astro, so a maintainer could start with the wrong framework.
- **Cause and resolution:** The acceptance was recorded separately from the project summary. [Context §11](./context.md#11-decisions-confirmed-by-user) now matches the [decision log](./decisions.md). **EV0-10: Pass.**

### DB-002 — The copied correction instructions lagged behind the specification

**P0.1 · Verified · EC-32, EC-44**

- **Reproduce:** Compare `CLAUDE.md` at `8147a2f` with the revised correction template in [conventions §7](./conventions.md#7-privacy-publication-rights-and-exports) and D30.
- **Expected:** The project instructions and specifications describe the same short email and copyable fallback.
- **Observed:** The older copy still requested public IDs and a canonical URL. Following it would restore fields the owner removed.
- **Cause and resolution:** [CLAUDE.md](../CLAUDE.md) is a separate copy. Refreshing it from `docs/conventions.md` brought both files into agreement. **EV0-11: Pass.**

### DB-003 — High and XHigh share a text suffix

**P0.2 · Verified · EC-47, EC-48**

- **Reproduce:** In the [LiveBench 1.0 release](https://livebench.ai/v1/table_2026_06_25.csv), compare model names ending in `-high` or `-high-effort` with `-xhigh` or `-xhigh-effort`.
- **Expected:** Only exact High labels contribute to the Writing/Resume candidate count.
- **Observed:** Of 71 rows, 10 had High labels and 15 had XHigh labels. Searching for `high` alone would mix effort settings.
- **Cause and resolution:** The effort is embedded in the model name. The [Writing/Resume row](./launchCoverage.md#task-worksheet) specifies the complete suffixes and counts 10 source rows. **EV0-12: Pass.**

### DB-004 — A coding score does not establish Max effort

**P0.2 · Open · EC-11, EC-47**

- **Reproduce:** Compare the [LiveBench 2.0 CSV](https://livebench.ai/data/20261106/table.csv) header with the [board methodology](https://livebench.ai/#/methodology).
- **Expected:** Confirm the exact effort and equivalent coding tools before counting a route as compatible.
- **Observed:** All 48 rows have a coding score, but the CSV has no effort field. The board’s highest supported setting varies by model. Treating every row as Max would overstate coverage.
- **Cause and resolution:** The CSV omits configuration details. The [Coding row](./launchCoverage.md#task-worksheet) records the count before compatibility checks. O03 remains open for individual matches. **EV0-13: Pass** for withholding confirmation.

### DB-005 — One benchmark archive contains different publishers and score columns

**P0.2 · Verified · EC-01, EC-13, EC-45**

- **Reproduce:** Inspect the [Epoch AI download](https://epoch.ai/benchmarks/use-this-data#downloads), its external files and the header of `gpqa_diamond.csv`.
- **Expected:** Apply Epoch AI’s grant only to its own runs and use the specified mean.
- **Observed:** The archive includes external results. The internal file offers both `mean_score` and `Best score (across scorers)`. Selecting by archive or headline score alone could misapply rights or inflate performance.
- **Cause and resolution:** Packaging does not identify the rights holder or metric. The [Reasoning/Study row](./launchCoverage.md#task-worksheet) identifies the internal file and field; the [rights table](./launchCoverage.md#publication-rights-by-original-source) separates external terms. **EV0-14: Pass.**

### DB-006 — A human-judgment dataset also contains automated judgments

**P0.2 · Open · EC-47, EC-48**

- **Reproduce:** Inspect the splits and fields of the [MT-Bench dataset card at `f7d2896`](https://huggingface.co/datasets/lmsys/mt_bench_human_judgments/blob/f7d2896d2cc5d80f8b55c2bbc722613555233c25/README.md).
- **Expected:** Only human judgments can support the proposed Chat comparison, with dated, matching releases and configurations.
- **Observed:** The dataset includes `human` and `gpt4_pair`. Pooling them would describe automated votes as human preferences. The card does not establish run dates or effort for the six historical models.
- **Cause and resolution:** The dataset name alone does not identify the judge. The [Chat row](./launchCoverage.md#task-worksheet) selects `human` and leaves current coverage unconfirmed under O03. **EV0-15: Pass** for separating the splits.

### DB-007 — A prompt comparison chart cannot supply an exact Vision result

**P0.2 · Open · EC-45, EC-47**

- **Reproduce:** Compare §3.1 and [Figure 5 of MMMU-Pro v3](https://arxiv.org/html/2409.02813v3#S3.F5) with the requested Vision-only Direct setting.
- **Expected:** Require an exact, dated, reusable result for that setting.
- **Observed:** The overall results select the higher of Direct and CoT. The chart compares prompts but does not provide a table of exact values. Reading a value off the plot would imply unsupported precision.
- **Cause and resolution:** Neither the headline result nor the chart establishes the required score. Reuse rights also remain unverified. The [Vision row](./launchCoverage.md#task-worksheet) records zero usable results pending O03. **EV0-16: Pass** for exclusion.

### DB-008 — Release dates obscured missing run dates

**P0.2 · Verified · EC-47 · 2026-12-15 UTC · Windows working tree based on `8147a2f`**

- **Reproduce:** Compare the LiveBench `paraphrase` and `coding` CSV headers with the dates in the [task worksheet](./launchCoverage.md#task-worksheet). Check the Vision prompt setting separately.
- **Expected:** Each affected row distinguishes a missing run date from an unknown configuration. Neither counts toward confirmed coverage.
- **Observed:** Both CSVs lacked run dates. The worksheet gave release dates and a general warning, but neither row identified the missing run date. A reviewer could mistake the release date for evidence of a dated run.
- **Cause and resolution:** The warning was separate from the estimates. Both rows now label the release date and require individual run dates. Vision separately flags the unknown winning prompt. **EV0-08: Fail → Pass** on [retest](./evals.md#phase-0-acceptance-run).

**Phase 1 review · 2026-12-16** · Windows working tree based on `a20e599`, including the subsequent Vitest and Playwright checks. The [Phase 1 evaluations](./evals.md#phase-1--static-site-and-test-harness) give the regression criteria.

### DB-009 — The default shell selected an unsupported Node.js version

**P1.1 · Verified · EC-49 · EV1-12**

- **Reproduce:** Compare `node --version` with `.nvmrc`, `package.json` and the locked Astro engine requirement.
- **Expected:** The install, checks and build use the pinned LTS runtime.
- **Observed:** The Windows shell selected Node.js 20.20.2. Astro 7.5.2 requires at least 22.23.4. The presence of `.nvmrc` did not switch the active executable.
- **Cause and resolution:** The shell used its existing `PATH`. Selecting Node.js 24.24.0 for the process matched both project pins. The clean install, checks and static build succeeded with that runtime.

### DB-010 — The latest TypeScript release exceeded the Astro checker's supported range

**P1.1 · Verified · EC-49 · EV1-13**

- **Reproduce:** Compare TypeScript 7.0.2, the latest release at setup, with the `typescript` peer range of `@astrojs/check` 0.9.12 in the lockfile.
- **Expected:** The compiler used for `npm run check` satisfies the checker's declared peer dependency.
- **Observed:** The checker accepts `^5.0.0` or `^6.0.0`. Selecting the latest release independently would have produced an incompatible pair.
- **Cause and resolution:** The packages support different major versions. The scaffold locks TypeScript 6.0.3. `npm ls typescript` showed that version throughout the checker tree and `npm run check` reported zero errors.

### DB-011 — A clean install still resolved an affected SVG dependency

**P1.1 · Verified · EC-49 · EV1-14**

- **Reproduce:** Inspect `npm ls css-what --all` and `npm audit --package-lock-only`. The original resolution used SVGO's `css-what` 7.x range, directly and through `css-select`.
- **Expected:** Both dependency paths resolve to a patched parser and SVG processing still works.
- **Observed:** The first audit reported four moderate findings in this chain. The suggested forced fix would have downgraded Astro to 5.15.9.
- **Cause and resolution:** The [SVGO override](../package.json) resolves both paths to `css-what` 8.1.0. The revised lockfile audit reported zero findings, SVGO optimized `public/mark.svg`, and Astro built both pages.

### DB-012 — A cached Chromium installation belonged to another Playwright version

**P1.2 · Verified · EV1-15**

- **Reproduce:** Compare the installed `playwright-core` browser manifest with the available Chromium headless shell revisions before launching the smoke test.
- **Expected:** The browser used for preview checks matches the locked Playwright version.
- **Observed:** The cache initially contained revision 1223. Playwright 1.66.0 requested revision 1259. The older directory alone did not establish browser readiness.
- **Cause and resolution:** Browser binaries are installed separately from npm packages. The [documented install command](../README.md#local-setup) downloaded revision 1259, and the browser tests passed against the static preview.

### DB-013 — Machine-wide Git settings influenced the disposable repository

**P1.1 · Verified · EC-51 · EV1-16**

- **Reproduce:** In an empty temporary repository without `.gitignore`, supply an external excludes file matching `.env.local`. Compare `git check-ignore -v --no-index -- .env.local` with and without `-c core.excludesFile=` before `check-ignore`.
- **Expected:** The hygiene test proves that the project's own rules protect the markers.
- **Observed:** The first Windows run emitted LF-to-CRLF warnings. A separate controlled check showed that external excludes alone could hide `.env.local` even with no repository rule. Clearing the setting exposed the missing rule.
- **Cause and resolution:** A temporary repository inherits Git configuration. The [hygiene test](../tests/unit/repository-hygiene.test.ts) disables external excludes and line-ending conversion per command. Both checks passed with conflicting parent settings, including detection of the force-added note.

### DB-014 — The original smoke test could miss a broken logo

**P1.2 · Verified · EC-54 · EV1-10**

- **Reproduce:** Compare the request checks at `a20e599` with the [Playwright fallback scenarios](../tests/e2e/navigation.spec.ts). Substitute HTML with status 200 for `mark.svg` and the stylesheet in separate runs.
- **Expected:** The checks distinguish a decoded image and applied CSS from a successful HTTP response.
- **Observed:** The original test accepted status 200 without checking image decoding. In the controlled logo substitution, navigation still displayed as flex but the image failed to decode. Replacing only CSS left the logo usable but removed the flex layout.
- **Cause and resolution:** Status alone cannot establish that an asset rendered. EV1-10 now checks decoded image dimensions and computed layout. The normal preview and both negative controls passed.

**Phase 2 review · 2026-12-17 UTC** · Windows working tree based on `af5b8ff`, Node.js 24.24.0. Each check started with the [synthetic catalog](../tests/fixtures/phase-2/catalog.ts) at `2026-01-05T12:00:00.000Z`. The [regression run](./evals.md#phase-2-regression-run) compares the domain validator, production loader and CLI.

### DB-015 — A score cites evidence for model identity

**P2.2 · Verified · EC-58 · [EV2-17](./evals.md#phase-2-retest)**

- **Reproduce:** Replace `score-a-coding`'s only citation, `evidence-score-a`, with `evidence-model-a`. Both IDs resolve to dated, linked evidence, but the replacement covers only `name` and `release`.
- **Expected:** Reject the unsupported score at `scores[score-a-coding].evidenceIds`. Restoring the citation for `value` must pass.
- **Observed:** Validation succeeded and the CLI exited 0. A reviewer following the citation could verify the model identity but not the score.
- **Cause and resolution:** The [validator](../src/domain/catalog.ts) checked only the ID. It now requires `value` among the cited fields. Restoring the score citation passed both alone and alongside the identity citation. **EV2-17: Fail → Pass.**

### DB-016 — A score borrows a variant from another benchmark

**P2.2 · Verified · EC-57 · [EV2-18](./evals.md#phase-2-retest)**

- **Reproduce:** Keep `benchmark-coding` limited to `standard`. Add `benchmark-b` with a distinct evaluation `eval-b` and only `ultra`. Let the model and the shared 50/50 recipe support both variants. Change only `score-a-coding.variant` from `standard` to `ultra` while retaining `benchmarkId: benchmark-coding`.
- **Expected:** Reject `scores[score-a-coding].variant`. The recipe cannot authorize a configuration absent from the score's own benchmark.
- **Observed:** Both variants passed and the CLI exited 0 in both runs. The catalog could attribute a result to a configuration the benchmark never defined.
- **Cause and resolution:** The score check pooled variants from matching recipes. It now checks the score's own benchmark before checking recipe compatibility. Only `standard` passed for `benchmark-coding`. **EV2-18: Fail → Pass.**

### DB-017 — Variant errors echo the rejected value

**P2.2 · Verified · EC-63 · [EV2-19](./evals.md#phase-2-retest)**

- **Reproduce:** Use a harmless, unique marker as the sole variant of `listing-a1`. In a fresh fixture, append the marker to `recipe-coding.variants`. Capture validation issues and both CLI output streams separately.
- **Expected:** Reject both inputs with a safe reason, record ID and field path. Omit the marker from diagnostics and logs.
- **Observed:** Each CLI run exited 1 as intended, but both the issue message and stderr included the marker. A private value in either field would reach logs.
- **Cause and resolution:** Both checks interpolated the rejected value. They now describe the rule without quoting the input. The marker was absent from issues, stdout and stderr. **EV2-19: Fail → Pass.**

### DB-018 — Empty files and invalid JSON roots lacked locations

**P2.2 · Verified · EC-55 · [EV2-06](./evals.md#phase-2-retest)**

- **Reproduce:** Run the CLI with an empty file, then an array starting on line 2 after two spaces.
- **Expected:** Exit nonzero and identify the file and location.
- **Observed:** Both exited 1 but lacked line and column numbers. The original checks asserted only the path and reason.
- **Cause and resolution:** Only JSON syntax errors carried locations. The [loader](../src/build/load-catalog.ts) now locates empty input and invalid roots. The CLI reported 1:1 and 2:3 respectively. **EV2-06: Fail → Pass.**

### DB-019 — Schema errors omitted the supported version

**P2.1–P2.2 · Verified · EC-56 · [EV2-07](./evals.md#phase-2-retest)**

- **Reproduce:** Delete `release.schemaVersion` and, separately, add `legacyField` to `model-a`.
- **Expected:** Both diagnostics identify the record, field and supported schema version.
- **Observed:** The validator rejected both records but reported only a missing string or unknown key.
- **Cause and resolution:** The version check ran only on strings, and unknown keys used generic messages. A literal version check and per-field diagnostics now name `1.0.0`. **EV2-07: Fail → Pass.**

### DB-020 — Other citations hid a missing listing claim

**P2.2 · Verified · EC-58 · [EV2-09](./evals.md#phase-2-retest)**

- **Reproduce:** Keep a listing's dated citation and `limits` field. Remove only `price`, `trainingPolicy` or `freeSubtype` from the appropriate control, one at a time.
- **Expected:** Reject the listing at `evidenceIds` and identify the unsupported claim.
- **Observed:** All three listings passed. Removing all citations in the earlier tests had hidden the gap.
- **Cause and resolution:** The validator checked references but not field coverage. It now checks the combined fields of the listing's own citations. Each omission failed and each intact control passed. **EV2-09: Fail → Pass.**

### Recording a new case

For each observed issue, copy the template below and assign the next `DB-###` ID. Link the relevant `EC-##` case when an anticipated behavior fails. Keep resolved entries with their regression evidence so later sessions can verify the fix.

```text
DB-### — Short description
Date / work block / release or commit:
Status: Open | Investigating | Fixed | Verified
Related anticipated case, if any:
Environment and minimal fixture (include UTC time for expiry issues):
Steps to reproduce:
Expected behavior:
Observed behavior and user impact:
Cause and resolution:
Regression test or manual check, result, and fix reference:
```
