# ARCHITECTURE — AI Model Chooser

**Status:** Draft for review · **Scope:** MVP · **Inputs:** [Project context](./context.md) and [Problem statement](./problemStatement.md)

## 1. Architecture decision

Build a **static Astro website** from a reviewed catalog of approximately 25 models. Calculate recommendations when the site is built. Deliver the results with the home page so that choosing a task requires **no network request**. A visitor can see the best qualifying free options even if every upstream data API is unavailable.

The [locked taxonomy and data rules](./context.md#6-taxonomy-locked) govern the implementation. The stack selection, ranking method, and review intervals below are proposed defaults for approval.

| Requirement | Design decision | How to verify it |
| --- | --- | --- |
| Results within 5 seconds | Precompute all five tasks across Free, Open, and Paid. Show Free first. | Measure from selection to visible, actionable results or an explained shortfall. |
| $0 to build, launch, and run | Use free tools, a public GitHub repository, and static hosting on a free subdomain. | Build without provider credentials. Review hosting limits and keep paid usage disabled. |
| Trustworthy choices | Keep evidence, model identity, and provider offers separate. | Trace each pick to its exact model version, listing, evaluation, source, and date. |
| Open access and privacy | Run search and filters locally. Collect no user profiles, prompts, or search history. | Complete every site flow in a fresh browser without signing in. |
| Small, reviewable MVP | Use one repository, one static build, and manual data releases. | Rebuild a release from its committed inputs and lockfile. |

### Proposed stack

| Layer | Choice | Why it fits |
| --- | --- | --- |
| Pages | Astro, static output, TypeScript | One page per model can be generated ahead of time. The main content is ordinary HTML. |
| Styling | Tailwind CSS, system fonts, local icons | Responsive components without external font or script requests. |
| Interaction | Small browser TypeScript modules and native HTML controls | Task switching, expiry checks, and filtering a small catalog need little client code. |
| Catalog | Versioned JSON files in Git, validated with Zod | Review changes in a diff and recover earlier data without managing a database. |
| Data preparation | Node.js LTS, npm lockfile, local TypeScript scripts | Reuse schemas and business rules across imports, builds, and tests. |
| Verification | Vitest for domain rules; Playwright for browser flows | Test calculations separately from what visitors actually see. |
| Delivery | GitHub Actions on standard free runners and GitHub Pages | Publish the verified `dist/` directory at `https://<owner>.github.io/ai-model-chooser/`. |

The main trade-off is freshness: a static release can show what was verified and when, but cannot detect an unannounced provider change. Dates, expiry checks, weekly reviews, and a correction link address that limitation.

## 2. System boundaries and data flow

```mermaid
flowchart LR
    A[Permitted APIs and public sources] --> B[Local import or manual CSV]
    B --> C[Validate identity, units and rights]
    C --> D[Human review of proposed changes]
    D --> E[Versioned catalog and policies in Git]
    E --> F[Validate and build release]
    F --> G[Rankings and explanations]
    F --> H[Weekly changes and allowed exports]
    G --> I[Astro static output]
    H --> I
    I --> J[GitHub Pages]
    J --> K[Browser: select, filter and inspect]
    K -->|User follows a link| L[Provider or original source]
```

| Boundary | Responsibilities | Output |
| --- | --- | --- |
| Maintainer workstation | Fetch permitted metadata, normalize it, resolve discrepancies, and review the diff. | Proposed catalog edits. Raw responses and credentials stay local. |
| Repository | Hold approved public facts, citations, policies, and weekly snapshots. | A reviewable, versioned release input. |
| Build | Validate references and rights, select evidence, compute rankings, and render pages and downloads. | A self-contained static directory. No provider calls during the build. |
| Browser | Select a precomputed view, suppress expired offers, search locally, and display evidence. | A decision and a link or setup instructions. |
| External provider | Handle any signup, inference, payment, and data processing under its own terms. | The visitor leaves the chooser deliberately. |

Only the import step needs provider access. The chooser never accepts a resume, image, prompt, or API key from a visitor. **Vision** means finding a model that can interpret an image; the user uploads the image on the chosen service, if appropriate.

## 3. Pages and user journeys

Paths below are relative to the configured site base. Use one link helper based on Astro's `BASE_URL` for navigation, downloads, assets, and canonical URLs. Test with the repository subpath enabled.

| Route | Built content | Browser behavior |
| --- | --- | --- |
| `/` | Five task cards, results, methodology link, and weekly changes summary. | Select a task, default to Free, switch views, expand “Why”, or open a model. |
| `/models/` | Searchable catalog, model summaries, access badges, and matching listing data. | Filter, sort, clear filters, and announce the result count. |
| `/models/[slug]/` | One page per canonical model, generated using `getStaticPaths()`. | Inspect offers, variants, costs, privacy, evidence, alternatives, and last update. |
| `/about/` and `/methodology/` | Purpose, data coverage, calculation rules, weights, exclusions, sources, and limitations. | Follow a recommendation directly to its task recipe and supporting evidence. |
| `/disclaimer/` | Independence, third-party terms, privacy guidance, and correction instructions. | Open the “Report wrong data” link. |
| `/changes/` | Latest weekly comparison with dates and citations. | Follow a change to the affected model or listing. |
| `/exports/` | Download links, schema version, release date, license notes, and omissions. | Download permitted JSON or CSV without signup. |
| `/404.html` | Recovery links to Home and Models. | Recover from an unknown or obsolete URL. |

### 3.1 Home: task to recommendation

1. Present **Writing/Resume**, **Coding**, **Reasoning/Study**, **Chat**, and **Vision** in plain language. No benchmark knowledge is required.
2. A task link such as `#coding-free` selects the matching section. A fresh task selection always opens Free. A direct link to `#coding-open` preserves the requested view. Browser Back restores the prior selection.
3. Read the ordered candidates for that task and view. Check the validity of their matching listings at the time of selection, then take the first three distinct eligible models. Move focus to the results heading and announce the count.
4. Each card shows the model, provider, access method, main limit, checked date, and a **Try it** link or **Setup steps**. Show the relevant price, license, or free conditions and any provider signup requirement before the user leaves.
5. “Why” expands to show the task proxy, supporting results with variants, source links and dates, weights, and limitations. A security or privacy warning must be visible before following a free cloud link.
6. If only zero, one, or two qualify, explain the reason using the actual exclusion counts. For example: “Two models have both a verified free offer and comparable coding results.” Offer an explicit link to browse other views. Never fill gaps with paid, duplicate, or unrated entries.

### 3.2 Catalog: find a model without mixing providers

Search model names, developers, and provider names locally. Keep free-text queries in memory. Use a URL fragment for shareable predefined filters only. Ignore unknown filter values and provide a visible reset action.

- **Access:** Free / Open / Paid are overlapping views. A model appears once per result set.
- **Free:** Always-free / Free with rate limits / Free tier. Provider tags: via OpenCode, OpenRouter, NVIDIA, Google AI Studio, or other.
- **Open:** Commercial OK / Restricted / Non-commercial, with Easy / Medium / Hard self-host difficulty and a link to the license. Open weights do not imply free hosting.
- **Paid:** Input and output prices per 1M tokens, currency, and last-checked date. Show other billing units separately.
- **Other filters:** the five task tags, Rated / Unrated, Active / Beta / Deprecated / Retiring, Cloud / Self-host, and Trains on data? Yes / No / Unknown.
- **Capabilities:** Reasoning, Tool-calling, Structured output, Vision, Long context (at least 200,000 tokens), and Self-host.

Apply AND across filter groups, OR among selected values within a categorical group, and require every selected capability. **One listing must satisfy all listing-level conditions together.** A free text-only chat and a paid vision API for the same model do not satisfy Free + Vision.

Default to alphabetical browsing. Support sorting by name, most recently verified, context length, or a specified input or output price. Use the matching listing's values, show which offer was used, put missing values last, and break ties by stable ID. Unrated entries remain discoverable in the catalog but never receive a performance rank.

Schema `1.2.0` permits `Listing.contextTokens: null` for unknown context, `Model.licenseCategory: "non-commercial"` for an explicit restriction, and an optional `Model.lastSubstantiveAt` recorded at approval when a model's facts last changed. Unknown context sorts last and never meets Long context. A proprietary license alone does not establish a non-commercial restriction. The catalog groups proprietary, restricted and copyleft licenses under Restricted and links to the reviewed terms. Earlier schema versions retain their existing inputs.

### 3.3 Model detail and corrections

The model header identifies the developer, release, lifecycle, retirement date if known, and last substantive update. Approval records that date from the latest dated claim when facts change and preserves it when only verification or check dates advance, so build time and routine rechecks never move it. Group listings by provider and access method. Present raw scores in their original units, including the variant, for example `41 (Max)`. Show independent and self-reported results distinctly. Link each claim to its source and date.

Generate alternatives from the same eligible task and view, excluding the current model. Label the task and access type that make each alternative relevant. If none qualify, link to the filtered catalog.

“Report wrong data” opens a prefilled `mailto:` link to a configured project contact. Use the subject `Data correction: <Model Name>` and exactly two body lines: `Model: <Model Name>` and `What's wrong: `. Provide a copyable template if no mail client is configured. Explain that sending email shares the sender's address with the recipient; ask for a public source link and no sensitive information. The site stores no submissions.

## 4. Catalog and evidence contracts

### 4.1 Entity relationships

```text
Model 1 ──── * Listing * ──── 1 Provider
  │                │
  │                └── Access conditions, effective capabilities, pricing, privacy
  └───────── * Score * ────── 1 Benchmark definition

Each factual record ──> one or more Evidence references ──> Source and rights policy
Task recipe + eligible scores + matching listings ──> derived recommendations
```

One `modelId` identifies one concrete model release. A new provider, free tier, or API endpoint creates a listing. A materially different model release gets a new ID. Effort settings belong to evaluations and to the listing's supported configurations. Provider display names, moving aliases, and prices are never identity keys.

### 4.2 Versioned inputs

| Record | Required information and constraints |
| --- | --- |
| `Release` | `schemaVersion`, `releaseId`, `asOf` in UTC, `methodologyVersion`, and the approved task-recipe versions. `asOf` fixes the build's evaluation time. |
| `Model` | Stable `id`, unique `slug`, name, developer, exact release, identity status, task tags, lifecycle, optional `retiresAt`, capabilities, supported variants, and evidence references. Open models also need weights URL, license name/URL, license category, and self-host difficulty. |
| `Provider` | Stable `id`, display name, official URL, and free-provider tag where relevant. The developer and the provider can differ. |
| `Listing` | Stable `id`, `modelId`, `providerId`, external product ID, plan, access method (web chat / coding tool / API / local), Cloud / Self-host, billing type, status, supported variants, effective capabilities, context tokens, main limit, signup requirement, training policy, use URL or setup steps, and evidence. |
| `Offer` within listing | Free subtype or paid billing terms, `verifiedAt`, `reviewBy`, optional `expiresAt`, and source. For token pricing store `currency`, `inputPerMillion`, `outputPerMillion`, and `priceCheckedAt`. A local setup may have no quoted price. |
| `Benchmark` | Stable ID, evaluation name and version, protocol, metric, unit, direction, allowed range, declared variants, and underlying evaluation IDs for detecting overlaps. |
| `Score` | `modelId`, benchmark ID, raw value, variant/effort, evaluation or publication date, independent / self-reported, original run ID if available, and evidence with the direct source link. |
| `Source` | Original publisher, canonical URL, terms URL, attribution text, date reviewed, and explicit permissions for public storage, display, ranking, history, and export. Track an intermediary separately. |
| `Evidence` | Stable ID, source ID, direct URL, field or fields supported, observation/check date, and optional scope or qualification. A score's citations must cover `value`. A listing's citations must together cover `price` for paid or subscription terms, `freeSubtype` for free conditions, and `trainingPolicy` when known. Price and privacy claims may use different sources. |
| `TaskRecipe` | Task ID, version, required capability checks, evaluation IDs, compatible protocols and variants, evidence-selection rule, weights, and plain-language explanation of the proxy. |

### 4.3 Invariants

- Store unknown numeric data as `null` and display **—**. Preserve a documented zero. Represent unknown training practices explicitly as **Unknown**.
- Store prices as decimal strings. Convert documented per-token USD values to per-million prices by multiplying by 1,000,000 using decimal-safe arithmetic. Preserve input and output separately. A subscription, variable charge, or unknown price cannot be converted into a token price by assumption.
- A zero API price alone does not prove free access. Verify actual eligibility, restrictions, plan, and expiry. Never interpret a missing value as a free offer.
- Derive access badges, rating status, long-context eligibility, and recommendation order from approved inputs. Editing a badge cannot override evidence.
- Every published numeric claim resolves to dated evidence. Derived values also identify the formula version and input records. A build date cannot replace a missing check or evaluation date.
- All references must resolve. Reject duplicate IDs/slugs, invalid time ranges, unsupported units, unsafe URLs, and variant mismatches. Validate against the same schemas in import tools and production builds.

## 5. Data acquisition and publication rights

### 5.1 Source adapters

Adapters propose changes to the curated launch set. An upstream catalog entry never becomes a public recommendation solely because it appeared in an API response.

| Source | Intended use | Access and fallback |
| --- | --- | --- |
| [OpenRouter Models](https://openrouter.ai/docs/api/api-reference/models/get-models) | `GET /api/v1/models` for candidate IDs, modalities, context, pricing, and supported parameters. | Use public, keyless metadata where available. Keep provider-specific limitations distinct. Fall back to verified product pages. |
| [OpenRouter Benchmarks](https://openrouter.ai/docs/api/api-reference/benchmarks/get-benchmarks) | `GET /api/v1/benchmarks` for permitted results with sufficient variant and date information. | Optional local free key. Filter by original publisher and retain its attribution. Skip the adapter if unavailable. |
| [Hugging Face Hub](https://huggingface.co/docs/hub/api) | Public model metadata, repository identity, cards, weights, and license references. | Check the actual license and release. A public repository alone does not grant commercial use. |
| Official provider and evaluation pages | Verify free access, caps, privacy, pricing, retirement dates, and benchmark details. | Manually enter permitted facts through CSV or JSON, recording direct links and check dates. |

**Artificial Analysis:** Its [API exists](https://artificialanalysis.ai/documentation). Per the [context correction](./context.md#10-risks--assumptions) and [terms §2.5](https://artificialanalysiscdn.com/legal/ProDataPlatformTerms.pdf), exclude its data from model-selection guidance unless written permission covers that use. Apply the same rule to results received via an aggregator. Review LMArena and other publishers individually before use.

### 5.2 Review workflow

1. **Check permissions first.** Record what the publisher permits. Unknown rights default to excluded. A public Git repository, including its history, is itself a form of redistribution. Only commit facts allowed there. Keep evidence of private permissions outside the repository.
2. **Collect locally.** Respect terms, robots.txt, rate limits, and attribution. Use timeouts and bounded retries, honor `Retry-After`, and stop on authentication failure. Do not mirror whole datasets. Use manual curation only where reuse is allowed.
3. **Resolve identity.** Map exact external IDs to reviewed model releases. Exclude `openrouter/auto`, `openrouter/free`, `openrouter/fusion`, and unresolved `~latest` aliases. If an alias is resolved, record the pinned release and check date. Never guess the identity of a stealth model.
4. **Normalize.** Convert declared units, parse dates, preserve original provenance, and check capability support on the actual listing. Restrict launch coverage to text-output tasks, including image understanding.
5. **Review the diff.** Highlight changed free status, sudden price changes, conflicting claims, missing variants, and new IDs. Hold disputed fields out of recommendations until reconciled. A failed import cannot erase the catalog or advance verification dates.
6. **Approve and commit.** Run validation and inspect affected shortlists. Commit the permitted records, release metadata, and weekly snapshot when due. Only reviewed changes reach production.

The importer may read `OPENROUTER_API_KEY` from an ignored local environment file. Never put it in a `PUBLIC_` variable, browser bundle, repository, test fixture, log, or hosted build. Publishing must work with the key absent.

## 6. Recommendation engine

The engine is a set of pure TypeScript functions. It accepts validated catalog records, task recipes, and an explicit time. It returns ordered candidate IDs, compatible listings, supporting evidence, and structured exclusion reasons. The UI renders those results using the same vocabulary as the methodology page.

### 6.1 Eligibility

| Gate | Rule |
| --- | --- |
| Identity and lifecycle | Require a known release. Proposed default: allow Active and clearly labeled Beta; keep Deprecated and Retiring visible for reference, outside new recommendations. Apply the same check to listings. |
| Rated | Require at least one valid, attributable score permitted for ranking. Stealth/codename entries such as `big-pickle` remain Unrated. A Rated badge alone does not qualify a model for every task. |
| Task evidence | Require the task tag, all required recipe results, and a compatible variant. A paid-only Max result cannot support a free Standard listing. |
| Usable access | Require a verified, current listing that supports the task, states its main limitation, and provides a usable URL or setup steps. Vision requires image input on that route. |
| Free | Require a verified free subtype and the applicable limits. A local weights download alone does not qualify. |
| Open | Require identifiable weights, a reviewed license classification, difficulty, and a working self-host route. Disclose compute requirements and restrictions. |
| Paid | Require a verified paid route and dated billing terms. Do not compare unlike billing units. |

Keep listing IDs grouped under their canonical model. When several listings qualify, prefer the most recently verified, then stable listing ID. Show other qualifying routes on the detail page. Provider count and price do not increase a model's benchmark score.

### 6.2 Task recipes

For launch, prefer **one approved comparable evaluation per task, weighted 100%**, where coverage permits. The formula supports additional independent signals after review. The table describes what to measure; the actual benchmark names, versions, and source permissions must be recorded before activating a recipe.

| Task | Evidence to seek | Limitation to disclose |
| --- | --- | --- |
| Writing/Resume | Evaluated writing or editing quality and instruction following. | General writing performance is a proxy for resume editing. |
| Coding | Reproducible coding or software-task results under a common harness. | Tool access and the testing environment affect results. |
| Reasoning/Study | Comparable reasoning or problem-solving evaluations. | Correct answers do not guarantee good explanations. |
| Chat | Comparable conversational preference or instruction-following results. | Preferences vary by language and audience. |
| Vision | Image understanding, chart reading, or visual question answering. | Image generation results are irrelevant to this task. |

Each recipe pins the evaluation version, metric, compatible configuration, source-selection policy, and date window. Select one result per model per signal using that policy, never the best score across attempts. Keep source types distinct. A change to the recipe requires a new version and an updated methodology page.

Schema `1.1.0` adds `TaskRecipe.dateWindow` (`start` and `end`, both inclusive UTC instants) and supports Beta/Deprecated listing status and optional listing `retiresAt`. `1.0.0` remains readable. Ranking requires a window and an explicit `evidenceSelectionRule`: `independent-only-latest` requires an independent result; `independent-first-latest` permits self-reported results only if no eligible independent result exists. Select the latest evaluation within that source class. Reject duplicate run IDs or an unresolved tie for latest; do not break those ties by score or row ID. Neither a score nor its citation may postdate `Release.asOf`. Missing or unknown policy leaves the task unranked.

### 6.3 Comparable scores and ordering

1. Form one **reference group** per task and release: distinct eligible model releases with complete comparable evidence for every required signal. Establish the group before filtering by access view. Keep it fixed for the release so switching tabs cannot change the measured task fit.
2. Detect duplicate evaluations by underlying evaluation IDs, including mirrors and components of composite indices. Reject a recipe with overlapping inputs or unverified independence. Never add raw Elo, percentages, and index values together.
3. Convert each signal to a relative position within its comparable group, honoring whether higher or lower is better. With `N > 1`, count only the **other** models in ties:

   ```text
   position = (number of worse results + 0.5 × number of tied peers) / (N - 1)
   taskFit  = sum(weight × position) / sum(weight)
   ```

4. Require positive weights totaling 100. Never silently redistribute a missing weight. Sort by unrounded `taskFit` descending, then stable model ID. Mark equal results as ties; ID order is for display only. A relative position is not a success probability.
5. With `N = 1`, show the single verified, rated option if its listing qualifies, labeled “Only qualifying option; no comparison available.” Do not invent a percentile. With `N = 0` or no approved recipe, show an evidence shortfall and the catalog link.
6. Filter the ordered models to each view and attach only compatible, verified listings. Return at most three distinct picks after the time checks in §7. Explain exclusions such as `no_task_evidence`, `variant_unavailable`, `expired_offer`, and `no_matching_access` in plain language.

**Illustrative calculation, not model data:** In a three-model group, a model that places first on one signal and second on another has positions `1` and `0.5`. With example weights `70` and `30`, its internal fit is `0.85`. The card explains the two results and weights. It must not say “85% likely to succeed.”

The “Why” panel and methodology page are generated from the same recipe and score IDs used in sorting. Include the group size, evaluation dates, score variants, and proxy caveat. Different tasks and weekly releases are not directly comparable.

For review, `npm run coverage:ranked -- --catalog <path>` prints the 15 ranked rows at `Release.asOf`, including picks, eligible IDs, recipe versions and exclusion details. `npm run import:coverage` is the earlier data-readiness worksheet. Count each excluded model once: identity, lifecycle, task tag, evidence, then route. Within route failures prefer lifecycle, expiry, missing self-host evidence, capability, variant, action, then limit; use `no_matching_access` if no route matches. A model without a usable route in any view has the same primary exclusion across views. Weight totals permit at most `1e-9` percentage points of floating-point noise; exact scaled numerators decide fit ties.

## 7. Static delivery and freshness

### 7.1 Browser data contract

Generate a compact `HomeIndex` with the home page. Store shared summaries once and refer to them by stable IDs. The browser needs the ordered reserve candidates as well as the initial top three so that an expired offer can be replaced between releases.

```text
HomeIndex
  releaseId, asOf, methodologyVersion
  views[taskId][access] -> ordered list of { modelId, listingIds, whyId }
  models[modelId]       -> name, slug, lifecycle, rating
  listings[listingId]   -> provider, route, terms, limit, verifiedAt, validUntil, evidenceIds
  reasons[whyId]        -> recipe, contributions, variants, caveat, evidenceIds
  evidence[id]          -> source label, link, date
  exclusions[taskId][access] -> counts by reason at build time
```

Render the initial sections as HTML with anchor navigation and native expandable explanations. Enhance them with local scripts. The catalog page receives only the summaries needed to filter listings. Detailed history and full score tables stay on their own pages. Download files are fetched only when requested.

### 7.2 Verification and expiry

Proposed review defaults: recheck free offers weekly with a **14-day** maximum verification age, token prices within **30 days**, and self-host instructions and license classifications within **90 days**. A provider's earlier deadline always wins. These are editorial limits, not guarantees from providers.

```text
validUntil = earliest applicable date among reviewBy, offer expiry,
             listing retirement, and model retirement
eligible   = verifiedAt <= now AND now < validUntil
```

- Use UTC timestamps and record the provider's timezone when converting a deadline. Treat ambiguous expiry as requiring review. An offer is ineligible at the exact cutoff.
- At build time, use `Release.asOf`. At runtime, check the device clock on page load, task/view selection, return to a visible tab, and the next upcoming cutoff. Never move earlier than the published `asOf` time.
- If one route expires, check the same model's other qualifying routes before advancing to the next model. Refresh counts, badges, alternatives, and visible limits from the same listing rules. Show an expired or stale record as dated history, outside current picks.
- Without JavaScript, label HTML results as a **dated snapshot**, include verification and cutoff dates, and avoid live availability claims. A static page cannot update itself without a script or a new deployment.
- If a provider changes an offer early, a maintainer corrects it and publishes a new release immediately. Do not wait for the weekly snapshot. Mark all exports with their release date.

## 8. Weekly history and downloads

### 8.1 Snapshots

Create one immutable, permitted snapshot for each reviewed UTC week. Record the release ID, schema version, observation date, and stable IDs for listings and scores. A rebuild or a midweek correction does not create a second week.

Compare the two most recent distinct weekly snapshots. Match prices and free terms by listing ID; match results by model, benchmark version, protocol, metric, and variant. Include source links, dates, and before/after values. Treat a new benchmark version as new evidence. A changed check date alone is not a price or score change.

Before two snapshots exist, or when no eligible changes exist, show **“No changes yet”**. If a week was missed, label the actual comparison dates. A failed fetch or missing field is not proof that an offer ended. Require verified evidence for removals.

To confirm a missing listing, score or model was withdrawn, retain a reviewed `Evidence` record in the new catalog with the exact scope `listing:<id>`, `score:<id>` or `model:<id>`, `fields` including `"removed"`, and a direct citation observed after the previous snapshot and no later than the new release. The weekly comparison checks history rights on the original facts and confirmation. Without that evidence it suppresses the removal. Standalone confirmations belong to history, not current downloads.

Compare decimal prices exactly, ignoring trailing fractional zeros. A unique score comparison follows the evaluation identity across observation IDs; if either week contains multiple matching observations, use stable score IDs to disambiguate them. A retained score ID reassigned to a different evaluation represents a replacement (remove and add), never a numeric delta.

### 8.2 Exports

Generate `catalog.json` and separate `models.csv`, `listings.csv`, `scores.csv`, and `evidence.csv` files. Join records by stable IDs to avoid multiplying scores by provider count. Publish a manifest with release ID, schema version, units, attribution, and excluded fields or sources.

- Allowlist exportable fields and apply the original source's export rights again. Exclude derived values when their inputs cannot be redistributed for that use. Remove dangling references.
- Emit UTF-8, JSON `null`, and blank CSV fields for unknowns. Quote and escape CSV cells correctly and protect spreadsheet users from formula-like text. Preserve documented numeric zeros.
- Publish only generated public files under `/exports/`. Never copy the repository data directory, raw imports, or review notes wholesale into the site.

## 9. Proposed repository layout

```text
ai-model-chooser/
├── docs/                         # Project specifications and decision history
├── data/
│   ├── release.json              # Release identity, UTC cutoff, versions
│   ├── models.json               # Canonical releases and capabilities
│   ├── providers.json
│   ├── listings.json             # Provider offers, terms and privacy
│   ├── benchmarks.json           # Metric definitions and overlap metadata
│   ├── scores.json
│   ├── sources.json              # Attribution and allowed uses
│   ├── evidence.json              # Field-level references and dates
│   ├── recipes.json              # Task rules, weights and explanations
│   └── snapshots/                # Reviewed weekly history
├── scripts/
│   ├── import/                   # Optional API and manual CSV adapters
│   ├── validate.ts               # Schema, references, rights and release checks
│   └── snapshot.ts               # Explicit maintainer operation
├── src/
│   ├── domain/                   # Schemas, eligibility, ranking, expiry, diffs
│   ├── build/                    # Load catalog, prepare view data and exports
│   ├── components/               # TaskCard, PickCard, WhyPanel, Offer, Citation
│   ├── layouts/                  # Shared navigation, metadata and footer
│   ├── pages/                    # Static routes, including models/[slug].astro
│   ├── client/                   # Task switching, filtering and freshness checks
│   ├── i18n/                     # English labels and formatter helpers
│   └── styles/                   # Tailwind entry and shared design tokens
├── public/                       # Reviewed local assets only
├── tests/                        # Synthetic fixtures, unit and browser checks
├── .github/workflows/            # Validation and Pages deployment
├── astro.config.mjs
├── package.json
└── package-lock.json
```

**Dependency rule:** `domain/` has no network, filesystem, browser, or framework dependency. `build/` and import scripts call the domain rules. Pages consume prepared data. Browser scripts import only the small shared rules needed for filtering and expiry. This prevents the catalog and home page from interpreting “free” differently.

## 10. Build, deployment, and recovery

### 10.1 Release path

1. Pin a supported Node.js LTS version and commit the npm lockfile. Install with `npm ci`. Keep import and snapshot commands separate from `npm run build`.
2. On a proposed change, run schema validation, type checks, unit tests, and a production build. Preview the generated site under `/ai-model-chooser/` and run browser and download checks against that output.
3. On an approved change to `main`, publish only the tested `dist/` artifact. Restrict Pages deployment permissions to the deployment job. Pull-request checks use read-only repository access and no provider secrets.
4. Configure Astro `site` as `https://<owner>.github.io` and `base` as `/ai-model-chooser` for the project site. Use the [Astro GitHub Pages guide](https://docs.astro.build/en/guides/deploy/github/). Verify a deep model URL, a task link, and a CSV download after deployment.
5. Keep the release ID visible on methodology and export pages. Use content-hashed JS and CSS. Avoid a persistent offline cache that could keep outdated offers visible across releases.

The production build reads committed facts only. With dependencies installed, it can run without provider network access. The deployment workflow publishes reviewed edits; weekly data ingestion remains manual during the MVP.

### 10.2 Failure handling

| Event | Required response |
| --- | --- |
| API unavailable, rate-limited, or changed | Stop that import. Preserve prior reviewed facts and original dates. Use permitted manual sources when possible. |
| Data invalid or permissions uncertain | Hold the proposed record out of publication. Fail validation if an invalid record reaches the release inputs. |
| No comparable results or all offers stale | Render the correct shortfall and offer a catalog link. Keep the rest of the site usable. |
| Build or browser check fails | Keep the last successful deployment. Correct the input or code and rerun checks. |
| Wrong data already published | Correct or revert the affected change, recheck current expiry and rights, and rebuild. Never restore a withdrawn source through rollback. |
| Free tier or hosting terms change | Check [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits). Reduce artifact size or build frequency, or move the static output to another permitted free host. Stop before incurring charges. |

## 11. User experience, privacy, and performance

- **Responsive layout:** Use one column on small screens, expand cards as space allows, and make offer comparisons readable without horizontal page scrolling. Put the decision, access route, and main limit ahead of detailed evidence.
- **Accessibility:** Target WCAG 2.2 AA. Use headings, real links and buttons, labels, visible focus, keyboard navigation, announced result counts, reduced motion, and text alongside badge colors. Preserve focus when an offer changes.
- **Language:** Launch in English. Keep stable IDs independent of labels, use locale-aware date and currency formatting, and organize copy so Telugu and Hindi can be added later.
- **Privacy:** No app accounts, analytics trackers, profiling cookies, remote fonts, or search logging. Disclose that the host handles ordinary web requests and that external services have their own privacy terms. Warn visitors to remove personal information before using free cloud models.
- **Safe rendering:** Treat imported labels and descriptions as untrusted text. Validate external HTTPS links, escape displayed values, and avoid rendering provider-supplied HTML. Keep outbound links free of user input and tracking parameters.
- **Attribution:** Link original sources next to claims, show check dates, and display “Not affiliated with Artificial Analysis, LMArena, OpenRouter, or model vendors.” Distinguish the free chooser from third-party charges.
- **Performance:** Keep initial scripts small, embed the task lookup data, and load no provider resources during selection. Measure on a mobile-sized viewport with CPU and network throttling. Record timings in local or CI tests rather than collecting visitor telemetry.

## 12. Architecture acceptance checks

| Scenario | Pass condition |
| --- | --- |
| All five tasks × three access views | Each selection produces the correct ordered results or explanation within 5 seconds. Newly selected tasks default to Free. No selection triggers an API request. |
| Zero, one, two, three, and four eligible models | Show `min(3, eligible distinct models)`. Explain shortfalls. Multiple free listings for one release count once. |
| Same model, different capabilities | A free text route never borrows vision support, privacy promises, or a Max score from a paid route. |
| Expiry while the page is open | At the cutoff, switch to another eligible listing or the next qualifying model. The same stale offer disappears from current filters. |
| Missing, zero, stealth, and mixed metrics | Preserve zero, show missing as —, exclude Unrated models, and reject duplicated evaluation inputs. Verify tied and single-model groups. |
| Restricted publisher via an aggregator | Original-source restrictions hold in Git inputs, rankings, pages, snapshots, and downloads. |
| First and second weekly releases | First shows “No changes yet”. Second shows only evidenced differences with correct dates and units. |
| Privacy and access | Core flows work without accounts on mobile, tablet, and desktop. Keyboard users can select, inspect, and navigate. Search text stays local. |
| Reproducibility and cost | The same approved inputs and release time produce the same ranks and exports without API keys, a database, or paid infrastructure. |

## 13. Decisions before implementation

| Decision | Proposed default |
| --- | --- |
| Framework and hosting | Astro + Tailwind + static JSON on GitHub Pages, using a public repository for redistributable data. |
| Ranking policy | Versioned task recipes, complete comparable evidence, relative positions, and verified listing compatibility. Select the actual permitted evaluations during the launch data review. |
| Freshness and lifecycle | Weekly manual review, the limits in §7, and Active/Beta recommendations only. |
| Correction route | Provide the public project contact used by the report link. |

The one-week MVP target favors small, reviewable tasks. Carry these decisions into `implementationPlan.md` after review. Scheduled imports, accounts, voting, alerts, media generation, advanced comparisons, and native apps are outside the MVP. A later automated importer can propose the same reviewed data changes without changing the public site architecture.
