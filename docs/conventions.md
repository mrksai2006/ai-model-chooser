# CODING CONVENTIONS — AI Model Chooser

**Status:** Draft for review · **Scope:** MVP · **Sources:** [Project context](./context.md) and [Architecture](./architecture.md)

Use these conventions when writing or reviewing Astro pages, TypeScript, Tailwind styles, catalog data, import scripts, and tests. The [locked taxonomy](./context.md#6-taxonomy-locked) defines the product vocabulary. The [architecture](./architecture.md) defines the data contracts and algorithms. Keep proposed policy values, such as review intervals, in one place so a policy change does not require edits across pages.

## 1. Where code belongs

**Implement a business rule once in `src/domain/`.** The static build and the browser must agree about access, eligibility, and expiry. Choose the location of a change by what it does:

| Location | Responsibility | Boundary |
| --- | --- | --- |
| `src/domain/` | Zod schemas, identity, eligibility, ranking, filtering, expiry, and snapshot comparisons | Pure TypeScript. Accept data and time as arguments. No filesystem, network, environment, DOM, Astro, or system clock access. |
| `scripts/import/` | Read permitted APIs or manual files, normalize records, and propose a diff | Only these local adapters call providers. Reuse domain validation before review. |
| `scripts/validate.ts`, `scripts/snapshot.ts` | Validate release inputs and explicitly create reviewed weekly snapshots | A build must never refresh data, advance check dates, or create snapshots. |
| `src/build/` | Read approved JSON, validate references and rights, and prepare page data, `HomeIndex`, and exports | Build-time only. No live provider calls. |
| `src/pages/`, `src/layouts/`, `src/components/` | Compose routes, shared HTML, and typed presentation components | Render prepared data. Keep ranking, price conversions, and access rules out of templates. |
| `src/client/` | Enhance navigation, local filters, focus handling, and expiry updates | Import only small browser-safe helpers. Keep build modules, source files, and credentials out of bundles. |
| `src/i18n/`, `src/styles/` | English labels, formatters, design tokens, and shared styles | Keep display text and styling independent of IDs and ranking logic. |
| `data/`, `public/`, `tests/fixtures/` | Reviewed release inputs, publishable assets, and synthetic test records respectively | Keep them separate. Everything in `public/` is directly downloadable. |

Use direct imports for shared browser rules. For example, import the expiry predicate from `domain/expiry.ts` rather than an index that also imports build tools or the entire catalog.

## 2. Formatting and naming

- Use UTF-8, LF line endings, two spaces per indentation level, and a final newline. Aim for 100 columns in source code. Let long URLs and Markdown tables remain readable.
- Use single quotes in TypeScript, double quotes in HTML attributes and JSON, semicolons, and trailing commas in multiline TypeScript. Keep JSON valid: no comments or trailing commas.
- Use ES modules, named exports for shared functions, and `import type` for type-only dependencies. Group external, internal, then local imports. Match filename case exactly for Linux CI.
- Pin a supported Node.js LTS version, use npm, and commit `package-lock.json`. Prefer platform APIs and existing dependencies. Any added package must work within the $0 constraint.
- Write comments for non-obvious decisions, units, or exceptions. Explain why a rule exists and link its specification when useful. Avoid comments that repeat the code.

| Item | Convention | Example |
| --- | --- | --- |
| Astro components and layouts | PascalCase | `PickCard.astro`, `SiteLayout.astro` |
| Routes | Astro file routing, lowercase static segments | `models/index.astro`, `models/[slug].astro` |
| TypeScript modules and folders | kebab-case, specific to the responsibility | `match-listing.ts`, `task-fit.ts` |
| Functions and variables | camelCase; verbs for actions | `selectPicks`, `matchingListings` |
| Boolean predicates | `is`, `has`, `can`, or `supports` | `isCurrent`, `supportsVision` |
| Types and schemas | PascalCase, `Schema` suffix for validators | `Listing`, `ListingSchema` |
| Fixed shared constants | UPPER_SNAKE_CASE with units where useful | `LONG_CONTEXT_TOKENS`, `MAX_PICKS` |
| JSON fields and references | camelCase, `Id` or `Ids` for references | `modelId`, `evidenceIds`, `priceCheckedAt` |
| Internal slugs and URL fragments | Stable lowercase kebab-case | `#coding-free`, `#reasoning-study-open` |
| Domain exclusion codes | Stable snake_case, translated at the UI boundary | `expired_offer`, `variant_unavailable` |
| Tests | `*.test.ts` for Vitest, `*.spec.ts` for Playwright | `expiry.test.ts`, `home.spec.ts` |

Preserve external product IDs and benchmark names exactly as published. Map them explicitly to internal IDs. Keep the existing project document names, including `problemStatement.md` and `implementationPlan.md`.

## 3. TypeScript and validation

- Enable strict TypeScript. Use `unknown` for untrusted input and narrow it with a schema. Avoid `any`, unchecked `as` casts, non-null assertions, and blanket compiler suppressions.
- Define each persisted record with one Zod schema and derive its TypeScript type with `z.infer<typeof ListingSchema>`. Use the same schema for imports, release validation, and tests.
- Validate structure first, then cross-record rules: unique IDs and slugs, resolvable references, valid time ranges, compatible variants, units, permissions, and dated evidence. Report the record ID and field path on failure.
- Use `const` by default and `readonly` for inputs. Sort a copy of shared arrays. Keep an explicit secondary sort key so a different input order cannot change a result.
- Use discriminated unions for mutually exclusive states such as an eligible result or an exclusion with a reason. Free, Open, and Paid are overlapping **views**; never store a single exclusive `model.access` value.
- Keep functions small enough to test one decision at a time. Prefer descriptive parameters with units (`nowMs`, `contextTokens`) over positional flags or ambiguous names such as `value1`.

### Error handling

| Condition | Required behavior |
| --- | --- |
| Malformed input or prohibited record in a release | Fail validation with an actionable diagnostic and a nonzero exit code. |
| Provider unavailable, rate-limited, or returning an unexpected format | Stop that import safely. Retain reviewed data and original verification dates. Honor `Retry-After`, bound retries, and stop on authentication failure. |
| Valid data but insufficient evidence or access | Return a structured exclusion. Render the real shortfall and a catalog link. |
| Unknown URL filter | Ignore the invalid value and preserve valid selections. Offer a reset action. |

Log enough context to reproduce an error, such as `listings[demo-free].offer.reviewBy: invalid UTC timestamp`. Keep API keys, raw responses, private notes, and visitor input out of logs.

## 4. Catalog and evidence

Follow the [versioned input contracts](./architecture.md#42-versioned-inputs). Keep JSON records in a predictable field order and sort unordered collections by stable ID for reviewable diffs. Preserve order where it carries meaning, such as setup steps and ranked results.

- **Identity:** One canonical model ID represents one concrete release. A provider, plan, or access route has its own listing ID. Resolve moving aliases to reviewed versions or exclude them. Keep unidentified codenames Unrated.
- **Unknowns:** Store unknown numeric values as `null`, show `—`, and emit a blank CSV field. Preserve verified zero. Prefer `value ?? '—'` over `value || '—'`. Keep training policy explicitly Yes / No / Unknown.
- **Money:** Store currency and separate input/output decimal strings per million tokens. Convert documented per-token prices using decimal-safe arithmetic once during normalization. Compare amounts numerically in matching currencies and units. A zero price alone cannot establish verified free access.
- **Evidence:** Retain the original publisher, direct link, relevant fields, and observation date. A score also requires a benchmark version, raw metric and unit, variant/effort, result date, and independent or self-reported classification. Display the variant beside the score.
- **Derived fields:** Compute badges, rating, task fit, long-context eligibility, and order from validated records. Keep underlying evidence IDs and recipe versions so the UI can explain the result. Update the schema or recipe version when its contract or meaning changes.
- **Dates:** Persist instants as ISO 8601 UTC timestamps ending in `Z`. Preserve date-only source precision for citations. Resolve the provider's timezone before using a deadline; flag ambiguous cutoffs for review. Format dates only for display.

## 5. Filtering, ranking, and expiry

### Match a complete listing

Use AND across filter groups, OR within a categorical group, and require all requested capabilities. Apply listing-level tests to **the same listing** before grouping by model. For example, given validated listings and shared domain predicates:

```ts
const matchingListings = listings.filter(
  (listing) => isVerifiedFree(listing, nowMs) && supportsVision(listing),
);
```

Two separate `some()` calls could match a free text-only chat and a paid vision API. Keep the matching listing IDs for the displayed price, privacy terms, limits, and action link. Apply the same rule to evaluation variants: a paid-only Max result cannot justify a free Standard pick.

### Keep ranking reproducible

- Implement the [scoring formula](./architecture.md#63-comparable-scores-and-ordering) once. Fix the reference group by task and release before filtering by access. Require complete compatible evidence and positive weights totaling 100. Reject repeated underlying evaluations, including overlaps with composite indices.
- Compare like metrics before weighting relative positions. Never add raw Elo, percentage, and index values together. Sort by unrounded task fit, then stable model ID. Label ties. Round only for display and describe task fit as a proxy.
- Return no invented score for an empty or single-model comparison. Keep Unrated models discoverable but unranked. Choose at most three distinct qualifying models and explain any shortfall.
- Generate “Why” and methodology content from the exact recipe and evidence IDs used for selection. Keep the ordered reserve candidates in `HomeIndex` so the browser can replace expired offers locally.

### Make time explicit

Compute `validUntil` from the earliest applicable review, expiry, listing retirement, or model retirement deadline. Convert validated timestamps to epoch milliseconds at the boundary. Use the same half-open interval everywhere:

```ts
export function isCurrent(verifiedAtMs: number, validUntilMs: number, nowMs: number): boolean {
  return verifiedAtMs <= nowMs && nowMs < validUntilMs;
}
```

Build with `Release.asOf`. In the browser, use `Math.max(Date.now(), asOfMs)` and pass that time into shared predicates. Recheck on load, selection, return to a visible tab, and the next cutoff. Try another qualifying route for the same model before advancing to a reserve. Update related counts, badges, and alternatives together.

## 6. Astro, Tailwind, and browser behavior

- Generate static HTML. Use `getStaticPaths()` for model pages and typed `Props` for components. Prepare data in Astro frontmatter; use small local scripts for interactions. Pass each component only the fields it renders.
- Build internal links, assets, downloads, and canonical paths through one helper using `import.meta.env.BASE_URL`. Test from `/ai-model-chooser/`, including direct navigation to a model page. Avoid literal repository prefixes scattered across templates.
- Embed the compact, public `HomeIndex` with the page. Task and view changes must make **zero network requests**. A new task opens Free; respect direct fragments and browser Back. With JavaScript disabled, show a clearly dated HTML snapshot with check dates and cutoffs.
- Use mobile-first Tailwind classes and shared tokens for spacing, color, and typography. Map variants to complete class names so Tailwind can detect them. Avoid interpolated class fragments such as `bg-${color}-500`.
- Prefer semantic headings, links for navigation, buttons for actions, labeled form controls, and `<details>` for expandable explanations. Target WCAG 2.2 AA. Support keyboard use, visible focus, reduced motion, text alongside colored badges, and announced result counts. Preserve focus during expiry updates.
- Keep English copy in `src/i18n/` and use `Intl` formatters for user-facing dates, numbers, and currencies. Never compare localized strings to decide eligibility. Make room for longer translated labels on small screens.
- Lead each pick with where to use it, its main limit, the verified date, and an action. Indicate third-party signup or payment requirements. Warn users to remove personal information before following a free cloud link.

## 7. Privacy, publication rights, and exports

- Keep search text in memory. Allow only recognized task, view, and filter IDs in URL fragments. Do not collect prompts, files, personal profiles, or search history. Use local assets and system fonts. Use the correction email subject `Data correction: <Model Name>` and exactly two body lines: `Model: <Model Name>` and `What's wrong: `.
- Render imported text through escaped Astro expressions or DOM `textContent`. Validate external HTTPS URLs. Do not inject provider markup with `set:html` or `innerHTML`.
- Read `OPENROUTER_API_KEY` only in the optional local importer, from an ignored environment file. Never use a `PUBLIC_` prefix for secrets. Builds, fixtures, browser bundles, and deployment jobs must work without provider credentials.
- Check original-source rights independently for public Git storage, display, ranking, history, and exports. Unknown permission means exclusion. Apply the [Artificial Analysis restriction](./architecture.md#51-source-adapters) through intermediaries and manual imports too. Respect terms, robots.txt, rate limits, and attribution requirements.
- Generate exports from an explicit allowlist. Enforce permissions on inputs and derived values, preserve stable joins, remove dangling references, escape CSV correctly, and protect spreadsheet users from formula-like text. Include release and schema versions, units, attribution, and omissions in the manifest.
- Write at most one immutable reviewed snapshot per UTC week. Compare distinct weeks using stable identities. A changed verification date alone is not a factual change. Show “No changes yet” until there is an evidenced difference.

## 8. Tests and change review

**Vitest:** Test pure functions with fixed times and synthetic records. Name tests by observable behavior, for example `excludes an offer at its exact cutoff`. Cover the instant before, at, and after a deadline. Include zero versus missing data, incompatible variants, duplicate providers, restricted evidence, ties, and incomplete recipes.

**Playwright:** Exercise the built site under its deployment base. Prefer role and accessible-name selectors. Use a controlled clock for expiry and wait for visible results instead of fixed sleeps. Verify all five tasks across three access views, zero requests on selection, and actionable results or an explanation within 5 seconds. Include keyboard navigation, mobile layouts, deep links, and downloads.

**Planned checks:** The [implementation plan](./implementationPlan.md#4-verification-and-release-criteria) defines these commands for the project scaffold:

```sh
npm ci
npm run check
npm run validate
npm run test:unit
npm run build
npm run test:e2e
```

Keep fixture builds separate from production `dist/`. Run browser checks against the artifact that will be deployed. Publish only an approved, passing artifact from `main` using the free hosting workflow.

### Before handing off a change

- [ ] Keep the diff focused on one implementation block. Split work at the 90-minute limit and record the next step.
- [ ] Add or update tests for changed behavior. For data or ranking changes, inspect affected shortlists, citations, and exports.
- [ ] Record checks run, results, and any unresolved gaps. Update the relevant specification when a contract or policy changes.
- [ ] After review, use a short, imperative commit message such as `fix(eligibility): exclude offers at the exact cutoff`. Keep generated builds, raw imports, private notes, and secrets out of Git.
