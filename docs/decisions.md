# TECHNICAL DECISIONS — AI Model Chooser

**Scope:** MVP · **Recorded:** 2026-12-15 · **Status:** Phase 0 defaults accepted 2026-12-16; other proposals remain under review

**Primary sources:** [Architecture](./architecture.md) and [Coding conventions](./conventions.md)

The site builds static pages from reviewed data. The browser can show recommendations even when provider APIs are unavailable. The trade-off is freshness: the site can enforce known deadlines, but an unannounced provider change requires a reviewed correction.

## 1. Decision status

| Status | Meaning |
| --- | --- |
| **Required** | A project constraint or locked data rule that every implementation must satisfy. |
| **Proposed** | The technical choice recommended by the draft architecture and conventions, pending review. |
| **Accepted** | A proposal approved by the project owner, with the approval date and reference recorded here. |
| **Open** | A specific choice or value still needed. See [items to resolve](#8-items-to-resolve). |
| **Superseded** | A previous decision retained for history and linked to its replacement. |

The **Recorded** date identifies the initial draft. Each decision has a stable ID for use in code reviews, tests, and later changes.

## 2. Product constraints

Sources: [Architecture §1](./architecture.md#1-architecture-decision) · [Project constraints](./context.md#4-hard-rule-zero-cost-no-money-at-any-stage) · [Locked taxonomy](./context.md#6-taxonomy-locked)

| ID · Status | Decision | Reason and practical consequence |
| --- | --- | --- |
| D01 · Required | Keep development, launch, and operation at **$0**. Use free tools, hosting, storage, and a free subdomain. | The site must remain available without a funding dependency. If a service starts charging, stop before costs accrue, reduce usage, or switch to a permitted free alternative. Paid model listings describe third-party charges only. |
| D02 · Required | Make all features available without an account, signup, payment, or collection of personal content. | Visitors can make a choice immediately. The chooser needs no authentication service, user database, prompt submission, or file upload. Vision helps people find a suitable service; the chooser never receives their image. |
| D03 · Required | Start with five tasks and show Free first. Return up to three distinct, verified, rated models within **5 seconds** of selection. | Users need a short, actionable answer. A valid result can contain zero, one, or two picks. Explain the gap and link to the catalog rather than filling empty slots with unsuitable options. |
| D04 · Required | Treat Free, Open, and Paid as overlapping views. Keep Unrated entries discoverable but outside performance rankings. | One release can have free chat, paid API access, and downloadable weights. A single access label would hide valid choices. Missing performance evidence cannot support a recommendation. |
| D05 · Required | Tie every published numeric claim to its source and date. Identify variants, distinguish independent from self-reported results, and explain each recommendation. | Visitors can check whether the evidence applies to the route they can use. A general benchmark is a proxy for a task such as resume editing, so the site must describe its limitations. |

## 3. Platform and code structure

Sources: [Proposed stack](./architecture.md#proposed-stack) · [System boundaries](./architecture.md#2-system-boundaries-and-data-flow) · [Code ownership](./conventions.md#1-where-code-belongs) · [TypeScript and validation](./conventions.md#3-typescript-and-validation)

| ID · Status | Decision | Reason and practical consequence |
| --- | --- | --- |
| D06 · Accepted | Use Astro static output, strict TypeScript, Tailwind CSS, and small browser modules. Generate model pages with `getStaticPaths()`. | The routes and model list are known at build time. Static HTML and native controls cover the main journeys without a request-time server or a large client application. Content edits require a new build. |
| D07 · Accepted | Store the curated catalog, policies, and snapshots as versioned JSON in Git. Start with approximately 25 model releases. | At this size, maintainers can review a diff, reproduce a release, and recover earlier inputs without managing a database. Revisit storage if catalog size or concurrent edits become a measured bottleneck. |
| D08 · Accepted | Keep shared rules in pure `src/domain/` functions. Isolate provider access in `scripts/import/`, file loading and generation in `src/build/`, presentation in Astro, and interactions in `src/client/`. | Home, catalog, and model pages must agree on eligibility. Explicit inputs, including time, make the same rules testable in Node and the browser. Direct imports keep filesystem code and full datasets out of browser bundles. |
| D09 · Accepted | Define each persisted record once with Zod and infer its TypeScript type. Treat external input as `unknown`. Validate structure, then references, units, dates, variants, and permissions. | TypeScript alone cannot validate external JSON or CSV. Shared schemas prevent drift between imports, tests, and production. Invalid release records fail with an ID and field path; valid but insufficient evidence produces an exclusion reason. |
| D10 · Accepted | Pin Node.js LTS, use npm with `package-lock.json` and `npm ci`, and follow the [naming and formatting rules](./conventions.md#2-formatting-and-naming). | Clean installs and case-correct imports reduce local-versus-CI differences. Named ES module exports, unit-bearing identifiers, and stable error codes make shared logic easier to inspect and reuse. |

## 4. Catalog identity, evidence, and imports

Sources: [Catalog contracts](./architecture.md#4-catalog-and-evidence-contracts) · [Data acquisition and rights](./architecture.md#5-data-acquisition-and-publication-rights) · [Catalog conventions](./conventions.md#4-catalog-and-evidence)

| ID · Status | Decision | Reason and practical consequence |
| --- | --- | --- |
| D11 · Required | Give each concrete model release one canonical ID and page. Store each provider, plan, or route as a separate listing with its own ID. | Providers can change prices, limits, privacy terms, and supported capabilities independently. A second provider must neither duplicate the model in a shortlist nor multiply its benchmark results. |
| D12 · Required | Preserve external identifiers. Exclude routers, pin moving aliases only to verified releases, and keep unidentified codenames Unrated. | An alias can point to a different model tomorrow. Stable identity prevents scores and historical changes from being attributed to the wrong release. |
| D13 · Proposed | Keep numeric unknowns as JSON `null`, display `—`, and export blank CSV fields. Preserve verified zero. Use explicit Yes / No / Unknown for training policy. | Missing evidence and a measured zero have different meanings. An absent rate must never create free access, and missing privacy information cannot justify a promise about training. |
| D14 · Proposed | Store currency and input/output prices separately as decimal strings per million tokens. Normalize documented per-token rates once with decimal-safe arithmetic. | Small rates can lose precision. Compare only matching units and currencies. Subscription prices retain their own billing terms. A zero price still requires verification of free access and restrictions. |
| D15 · Proposed | Use local CSV/JSON curation plus optional OpenRouter Models, OpenRouter Benchmarks, and Hugging Face adapters. Require a reviewed diff before promotion. | Providers can change response formats or omit records. A failed import preserves approved facts and check dates. Honor rate limits, bound retries, and stop on authentication failure. Manual curation remains available when an adapter is unavailable. |
| D16 · Required | Check the original publisher's rights separately for public Git storage, display, ranking, history, and export. Treat unknown permission as excluded for that use. | Public Git history redistributes data. A free API, aggregator, or manual transcription does not establish permission. Apply the [Artificial Analysis restriction](./architecture.md#51-source-adapters) to model-selection guidance until written permission covers it. Review other publishers independently. |
| D17 · Proposed | Keep `OPENROUTER_API_KEY` in the optional local importer only. Keep raw responses, private permissions, and credentials outside Git, browser bundles, logs, and CI. | The public site and deployment process need no provider credentials. Separating import from build lets releases proceed during an upstream outage and keeps restricted material out of `public/`. |

## 5. Filtering, ranking, and freshness

Sources: [Recommendation engine](./architecture.md#6-recommendation-engine) · [Static delivery and freshness](./architecture.md#7-static-delivery-and-freshness) · [Filtering, ranking, and expiry conventions](./conventions.md#5-filtering-ranking-and-expiry)

| ID · Status | Decision | Reason and practical consequence |
| --- | --- | --- |
| D18 · Accepted | Match all listing-level conditions on **one route** before grouping by model. Use AND across filter groups, OR within a category, and require every requested capability. | A free text chat plus a paid vision API cannot satisfy Free + Vision. The matched listing supplies the price, privacy, limit, and action. A paid-only Max score cannot justify a free Standard recommendation. |
| D19 · Accepted | Recommend only Active or clearly labeled Beta models with a qualifying Active/Beta listing. Prefer the most recently verified matching listing, then stable listing ID. | A current model can have a retiring endpoint. Check both lifecycles. Keep Deprecated and Retiring entries visible for reference. Neither price nor provider count improves benchmark fit. |
| D20 · Accepted | Use a versioned recipe per task. Start with one permitted comparable evaluation weighted 100% where available. Pin the protocol, variant, date window, and run-selection rule. | A simple recipe is easier to audit at launch. Require complete evidence, positive weights totaling 100, and independent underlying evaluations. Reject mirrors and overlapping composite inputs. Missing signals cannot silently change the weights. |
| D21 · Accepted | Fix one reference group per task and release before filtering by access. Apply the [relative-position formula](./architecture.md#63-comparable-scores-and-ordering) with the metric's direction. Sort unrounded fit, then stable model ID. | Raw Elo, percentages, and indices have different scales. Relative positions support comparison within the group. Switching tabs preserves fit. Label ties, avoid percentiles for singleton groups, and never present fit as a probability of success. |
| D22 · Accepted | Generate all 15 task/view combinations, evidence, explanation inputs, exclusions, and ordered reserves at build time. Embed a compact `HomeIndex` with Home. | Selection can make **zero network requests**. Reserves increase the initial payload slightly but allow local replacements. Build “Why” and methodology from the same recipe and score IDs to prevent contradictory explanations. |
| D23 · Accepted | Use `Release.asOf` for builds and `max(device time, asOf)` in the browser. Resolve deadlines in UTC. Use `verifiedAt <= now < validUntil`, where the earliest applicable deadline wins. | Builds remain reproducible and every page agrees at the exact cutoff. Hold ambiguous local deadlines for review. A device clock earlier than publication cannot move the release backwards. |
| D24 · Accepted | Review free access weekly with a maximum verification age of **14 days**. Recheck token prices within **30 days** and self-host instructions and license classifications within **90 days**. | Free offers change faster than setup documentation. Keep these editorial limits in one policy definition. Earlier provider expiry or retirement takes precedence. Revisit the intervals if stale offers or review workload become frequent. |
| D25 · Accepted | Recheck expiry on load, selection, return to a visible tab, and the next cutoff. Try another eligible listing for the same model before promoting a reserve. | The user keeps the recommended model when only one route expires. Change the action, terms, badges, counts, and alternatives together. Unannounced changes require a corrected release. See the [sequential expiry example](./evals.md#f2--sequential-expiry). |

## 6. Browser experience and privacy

Sources: [User journeys](./architecture.md#3-pages-and-user-journeys) · [Browser conventions](./conventions.md#6-astro-tailwind-and-browser-behavior) · [Privacy and publication](./conventions.md#7-privacy-publication-rights-and-exports)

| ID · Status | Decision | Reason and practical consequence |
| --- | --- | --- |
| D26 · Proposed | Start with usable HTML and enhance it locally. Use anchors for task/view navigation, native controls for actions, and expandable explanations. Without JavaScript, show a dated snapshot. | Slow devices and interrupted scripts should still expose the evidence and action links. Static HTML alone cannot enforce live expiry, so show verification and cutoff dates explicitly. |
| D27 · Proposed | Search and sort the small catalog in memory. Share recognized filters through URL fragments. Keep free text out of URLs, storage, telemetry, and logs. | Local search is fast and avoids collecting visitors' queries. Stable fragments support direct links and Back navigation. Ignore unknown filter values and provide reset. |
| D28 · Proposed | Use mobile-first Tailwind styles, complete class names, system fonts, and local assets. Target WCAG 2.2 AA. Keep English labels in `src/i18n/` and use `Intl` for display. | Users need readable limits and actions on phones and with assistive technology. Preserve focus, announce counts, and pair color with text. Stable IDs let future Telugu or Hindi labels change independently of filters and ranks. |
| D29 · Proposed | Render imported text through escaped expressions or `textContent`. Validate external HTTPS destinations. Show provider signup, charges, and privacy warnings before handoff. | A catalog entry should never execute provider markup or obscure where the visitor is going. Visitors can remove personal information before using a free cloud service. |
| D30 · Proposed | Use a `mailto:` correction link and a copyable fallback with the subject `Data correction: <Model Name>` and exactly two body lines: `Model: <Model Name>` and `What's wrong: `. Explain sender-address disclosure. | This supports corrections without operating a submission service or storing reports on the site. It requires a public project contact and an alternative for visitors without a configured mail client. |

## 7. History, exports, testing, and deployment

Sources: [Weekly history and downloads](./architecture.md#8-weekly-history-and-downloads) · [Build and recovery](./architecture.md#10-build-deployment-and-recovery) · [Tests and change review](./conventions.md#8-tests-and-change-review)

| ID · Status | Decision | Reason and practical consequence |
| --- | --- | --- |
| D31 · Proposed | Create at most one immutable, reviewed snapshot per UTC week through an explicit maintainer action. Compare the latest two distinct weeks by stable listing and evaluation identities. | Rebuilds and midweek corrections must not manufacture history. Ignore check-date-only refreshes, label skipped weeks with actual dates, and show “No changes yet” until a genuine comparison exists. |
| D32 · Proposed | Generate an allowlisted JSON catalog, separate models/listings/scores/evidence CSV files, and a release manifest. Recheck export rights for raw and derived values. | Stable joins avoid repeating scores for each provider. Remove dangling references, document omissions and units, preserve UTF-8 and zero values, and protect spreadsheet users from formula-like text. |
| D33 · Accepted | Publish static output to GitHub Pages using the public repository and the free project URL `https://mrksai2006.github.io/ai-model-chooser/`. Use one `BASE_URL` helper for internal paths. | This keeps distribution within the free hosting model. Project sites run under a subpath, so test assets, direct model links, 404 recovery, and downloads under `/ai-model-chooser/`. The static output can move to another permitted free host. |
| D34 · Proposed | Use Vitest for pure rules and Playwright for journeys on the built preview. Keep synthetic fixtures out of production. Measure all 15 task/view selections on throttled mobile without visitor telemetry. | Fixed clocks and controlled records expose boundary errors that live data can hide. Every selection must complete within 5 seconds with zero requests. The [evaluation scenarios](./evals.md) define the expected results. |
| D35 · Proposed | Run read-only pull-request checks. On approved `main` changes, deploy only the tested `dist/` through GitHub Actions. Limit Pages write and identity permissions to the deployment job. | Testing and publishing the same artifact prevents output drift. A failed check leaves the previous deployment available. Revalidate current rights and expiry before rebuilding a correction or rollback. |
| D36 · Required | Work in reviewed, spec-driven blocks of at most 90 minutes. Record checks, unresolved issues, and the next action in project documents. | Small changes make review practical and allow a fresh session to resume from evidence. Update the relevant specification and tests when a contract or policy changes. |
| D37 · Accepted | Run a free weekly GitHub Actions refresh that fetches keyless public sources (OpenRouter Models, Hugging Face model metadata, and later LiveBench) and publishes directly from `main` without per-release manual review, while keeping validation, tests, source permissions and the tested artifact gate. | The owner requested automatic zero-cost refreshes on 2026-12-24, accepting the review trade-off of D15 for these automated records. Keys stay absent from CI (D17); Artificial Analysis and LMArena remain excluded (D16). |

## 8. Items to resolve

These items support [architecture §13](./architecture.md#13-decisions-before-implementation) and [Phase 0](./implementationPlan.md#phase-0--confirm-decisions-and-check-data-availability). The deadlines are implementation milestones, not assumed calendar commitments.

| ID · Status | Phase 0 outcome | Responsible role and deadline | Evidence or remaining check |
| --- | --- | --- | --- |
| O01 · Resolved | Owner accepted the stack and free public GitHub Pages hosting (D06–D10, D33). | Project owner · P0.1, 2026-12-16 | Accepted as specified in [architecture §13](./architecture.md#13-decisions-before-implementation). |
| O02 · Resolved | Owner accepted the ranking, Active/Beta eligibility and freshness policies, including the 14/30/90-day limits (D18–D25). | Project owner · P0.1, 2026-12-16 | Policy approval does not approve individual scores or recipes. See O03. |
| O03 · Open | [Launch coverage worksheet](./launchCoverage.md) completed for all five tasks (D16, D20). | Data maintainer · before recipe activation and P7.3 release freeze | Recheck rights and match dated results to exact releases and listing variants. Record a shortfall where comparable evidence is insufficient. |
| O04 · Open | `origin` and the [GitHub repository record](https://api.github.com/repos/mrksai2006/ai-model-chooser) identify `mrksai2006/ai-model-chooser` as public. Pages was disabled at review. D33 records the target URL. | Project owner · confirm Pages configuration and `/ai-model-chooser/` before P8.1 | Verify a direct model page and download under the project base before deployment. |
| O05 · Resolved | Owner supplied `mrksai2006@gmail.com` as the public correction address on 2026-12-24. | Project owner · confirmed 2026-12-24 | `src/config.ts` uses the address for the `mailto:` link and copyable fallback (D30). Verify delivery before P8.1 deployment. |

**$0 fallback (EV0-01 · EC-42).** [GitHub Free supports Pages for public repositories](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). If hosting would start billing, stop before charges apply. Reduce usage to stay free or move the static output to an approved free host and subdomain. If a data source starts charging, stop using it and curate permitted facts manually or omit them. Let existing checks expire on schedule.

## 9. Maintaining this log

When a proposal is approved, update its status and append a dated entry below. For a materially different choice, allocate a new `D` ID, explain the reason and trade-off, and mark the old record **Superseded** with a link to its replacement. Reference the affected work block and evaluation IDs. Preserve historical IDs so prior reviews remain traceable.

| Date | Decision IDs | Event | Reason or reference |
| --- | --- | --- | --- |
| 2026-12-15 | D01–D36, O01–O05 | Initial draft recorded | [Architecture](./architecture.md) and [Coding conventions](./conventions.md) |
| 2026-12-16 | D06–D10, D18–D25, D33, O01–O02 | Project owner approved both sets of defaults in the P0.1 review. | [EV0-01](./evals.md#phase-0--decisions-and-evidence-feasibility) · stack, hosting, ranking and freshness |
| 2026-12-16 | O04–O05 | Verified the public repository; owner deferred the correction contact. | P0.1 · EV0-01 · deployment checks remain open above. |
| 2026-12-16 | D16, O03 | Reviewed candidate sources and reuse rights. | P0.2 · EV0-02, EV0-03 · [worksheet and exclusions](./launchCoverage.md) |
| 2026-12-24 | O03 | Froze the empty launch release `release-2026-12-23` and its first weekly snapshot for P7.3; no models, scores or recipes activated yet. | [P7.3 verification](./implementationPlan.md#phase-7--produce-history-downloads-and-the-release-candidate) · model data curation remains open under O03. |
| 2026-12-24 | O05 | Owner supplied the public correction mailbox `mrksai2006@gmail.com`. | `src/config.ts` updated; sender notice and copyable fallback retained (D30). |
| 2026-12-24 | D37 | Owner requested a free automatic weekly refresh that directly publishes keyless public-source data without per-release review. | `.github/workflows/refresh.yml` + `scripts/refresh-catalog.ts`; validation, tests and tested-artifact deploy remain required. |
