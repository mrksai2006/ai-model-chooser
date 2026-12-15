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
| EC-32 | No email client is configured, or a page contains a visitor's search terms. | Provide a copyable correction template. Include only public IDs and the canonical URL. Explain sender-address disclosure and omit search text and personal details. | Manual review |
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

## 2. Discovered during build

No build-time cases have been recorded yet.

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
