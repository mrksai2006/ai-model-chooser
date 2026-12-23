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

**Recommendation-engine integrity and generated data** · P4.1–P4.3 · [Architecture §6](./architecture.md#6-recommendation-engine) and [HomeIndex contract](./architecture.md#71-browser-data-contract)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-87 | A release has complete task evidence but every listing is expired or Retiring at `asOf`; another has a usable Paid route but no usable Free route. | Form the reference group once before access-view filtering. A release with no usable route in any view is not recommendation-eligible; a release lacking only the selected view's route stays in the fixed reference group but is excluded from that view with `no_matching_access`. Never recompute the group size per view. | Compare group membership and positions for no-route-anywhere and Paid-only fixtures across all three views |
| EC-88 | A multi-signal recipe selects one Max result and one Standard result. One listing supports Max and another supports only Standard, but no single listing supports both selected configurations. | Require one compatible listing to support every selected signal variant, together with the task and access requirements. Exclude the model from that view rather than combining route compatibility piecemeal. | Two-signal, two-listing fixture with a single-route control |
| EC-89 | A score is valid and attributable but its source permits only storage or display, not ranking, or ranking permission is later revoked. | Do not count the score toward Rated status or reference-group membership. Keep permitted display uses where allowed, exclude the affected recommendation with an evidence or rights reason, and never reuse another listing's score to bypass the restriction. | Eligibility fixtures with `ranking: false` and a permitted control |
| EC-90 | A higher or newer self-reported run competes with an independent run required by policy; separately, two score IDs claim the same `runId` with conflicting values, or runs tie on every selection-policy key. | Apply the pinned source-type and run-selection policy, never score value or input order. Exclude or flag conflicting or under-specified selections for review instead of choosing arbitrarily, and keep “Why” on the selected run. | Source-selection fixtures with shuffled rows, conflicting run IDs and exact policy ties |
| EC-91 | A release-selected recipe exists but its source-selection policy or date window is missing, unknown, or internally contradictory, such as a start after its end. | Treat the recipe as invalid or unapproved rather than defaulting to latest or best. Produce an explained evidence gap for the affected task without silently changing weights or selection rules. | Invalid recipe fixtures beside a valid independent 70/30 control |
| EC-92 | A score's `evaluatedAt` or evidence `observedAt` is after `Release.asOf`, or a run falls exactly on the recipe date-window start or end. | Exclude future evidence from the historical release so newer facts cannot rewrite it. Apply the recipe's documented endpoint inclusivity consistently at both boundaries. | Fixed-`asOf` fixtures at one millisecond before, at, and after each date boundary |
| EC-93 | The newest listing is future-verified, expired, incompatible with the selected view, or missing the selected variant, while an older listing is fully eligible. | Filter for current, compatible listings before applying recency and stable-ID preference. Select and serialize the older eligible route; never let an ineligible newer record suppress a valid fallback. | Multi-listing fixtures with each newer-listing defect and an older valid control |
| EC-94 | A model has complete recipe results but omits the task from `taskTags`; separately, an otherwise eligible listing has neither a usable URL nor nonempty setup steps, or omits its main limitation. | Enforce the independent task-tag and actionable-route gates. Exclude each candidate with its specific reason instead of letting scores, model-level capabilities, or another route compensate. | Separate missing-task-tag, missing-action and missing-limit fixtures |
| EC-95 | Recipe v1 and v2 are present but the release selects only v1; separately, one task has no release-selected recipe while the other tasks do. | Use the selected recipe version consistently for eligibility, scoring, reserves, “Why,” methodology inputs and coverage. A missing recipe affects only that task's three views and must not suppress or reinterpret other tasks. | Two-version fixture and a mixed missing-recipe release; compare every generated reference |
| EC-96 | One model appears in several tasks and views, two tasks share an evaluation with different weights or caveats, and a reserve candidate references another route and evidence. | Every candidate, reserve, listing, `whyId` and evidence reference must resolve. Key shared explanations by their full recipe and contribution context so one task cannot overwrite another's reasons or citations. | Traverse the generated `HomeIndex` graph and check shared-evaluation and reserve-route fixtures |
| EC-97 | One model lacks task evidence and has two expired routes; another belongs to the reference group but has no Free route. | Derive exclusion counts and shortfall text from the same structured decisions. Count distinct models per reported reason rather than listings or providers, apply one documented reason policy consistently, and keep counts consistent with the visible explanation. | Multi-failure and multi-route fixtures with hand-calculated exclusion counts |
| EC-98 | Two models or the whole group tie, different signal contributions produce an exact aggregate tie, or near-but-unequal fits display identically after rounding. | Apply the relative-position formula to all-tied signals, label only exact ties, and use stable IDs only for exact ties. Keep near ties ordered by unrounded fit and use a deterministic signal summation order. | Two-model, all-tied, aggregate-tie and display-precision fixtures within `1e-9` |
| EC-99 | Model or listing IDs are numeric-looking, case-varied or non-ASCII, and identical inputs are generated under different locales, timezones and actual build times with the same `asOf`. | Use a specified locale-independent stable-ID comparator and the explicit release time, never the build wall clock. Produce equivalent, preferably byte-stable, `HomeIndex` output with identical order and reasons. | Locale/timezone matrix with shuffled inputs and different actual build times |
| EC-100 | A recipe declares required capabilities such as image input. The model has task-tagged evidence and a compatible variant, but its only Free listing is text-only while a paid listing supports the capability. An image-generation model is also offered as a Vision candidate. | Require the chosen listing to satisfy every recipe-required capability as well as the task tag, variant and access conditions. Exclude the Free view with a specific capability reason, never borrow another route's capability, and do not treat image generation as image understanding. | Vision (image input) Free/Paid fixture with a text-only Free chat, a paid image-input API and an image-generation control |
| EC-101 | A model has `identityStatus` `provisional` or `unverified`, or a still-unresolved alias, yet carries task-tagged scores and a compatible listing. | Apply the identity gate before evidence or access. Only a verified release may enter the reference group or a recommendation; exclude the others with an identity reason, keep them discoverable where allowed without a rank or score, and never let a score or listing override the gate. | Provisional and unverified identity fixtures with scores, beside a verified control |
| EC-102 | A listing's offer verification is fresh, but its `priceCheckedAt` is older than the 30-day price limit or the backing source's `reviewedAt` is older than the 90-day license or self-host limit; free verification follows the 14-day limit recorded in `offer.reviewBy`. | Derive each applicable review deadline from its own policy limit and claim, and let the earliest one cap `validUntil` for the affected view or claim. Exclude or flag the stale Paid price or Open self-host claim at its exact cutoff instead of presenting it as verified; rechecking one claim never renews another. | Fixed-clock fixtures with a fresh offer and stale price or source review at one millisecond before, at and after each cutoff, with valid controls |
| EC-103 | Recipe weights are decimal percentages such as `33.33`, `33.33`, `33.34`, contain binary-float drift such as `0.1 + 0.2`, are keyed to a signal missing from `evaluationIds`, omit a signal, or total `99.99` or `100.01`. | Validate weights with exact decimal arithmetic or a documented tolerance so a decimal split totaling 100 passes regardless of binary representation, and reject totals that differ from 100, zero or negative weights, and missing or extra signal keys. Sum contributions in a fixed order so key order cannot change fit. | `33.33/33.33/33.34` acceptance, `99.99` and `100.01` rejection, missing, extra and shuffled weight-key fixtures |
| EC-104 | A model's lifecycle says `active` or `beta`, but `retiresAt` is at or before `asOf` or before its verification, or `retiresAt` falls between verification and the review deadline. | Treat the earliest applicable retirement as a real cutoff. Once `retiresAt <= asOf` the release is retired and ineligible for new picks even if the stored lifecycle says Active or Beta, and the inconsistent record is flagged for review. A future `retiresAt` caps `validUntil` ahead of later review or expiry deadlines. | Active model with a past `retiresAt`, an inconsistent-lifecycle control and a future `retiresAt` before the review deadline, checked at the boundary instant |
| EC-105 | A qualifying Paid listing is billed by subscription, or quotes dated billing terms with unknown (`null` or omitted) or single-component per-token prices. | Qualify the Paid view from the verified paid route and its dated billing terms. Keep missing per-token amounts unknown (`—`), never zero, and never an exclusion reason when terms are dated. Never compare subscription and per-token billing, and apply Paid eligibility only to the Paid view. | Subscription-only, one-component and null-price paid listings with dated terms; verify Paid picks and unknown values |
| EC-106 | Four or more models qualify in one view, for example a five-model reference group with all routes current. | Return every qualifying model in the ordered view list: the first three as picks and every remaining model as an ordered reserve, with no duplicate model and no truncation at three. Exclusion counts include only models that did not qualify, never reserve candidates. | Five-model fixture: view holds five ordered entries, the first three picks plus two reserves in unrounded fit order, and exclusion counts omit reservists |

**Home recommendations and live updates** · P5.1–P5.3 · [Home journey](./architecture.md#31-home-task-to-recommendation) and [verification and expiry](./architecture.md#72-verification-and-expiry)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-107 | Home builds before an approved catalog exists. Separately, a reviewed release has no approved recipe for one task. | Keep all five tasks reachable. Distinguish pending data from a task-specific evidence gap. Show no invented picks, verification dates or exclusion counts. Keep other reviewed tasks usable. | Compare pre-data HTML with a synthetic release missing one recipe, with and without JavaScript. |
| EC-108 | The same model appears in several HTML sections with different providers, task weights or caveats. | Give each section and control a unique target. Opening “Why” or setup steps reveals only that card's evidence or instructions. Each action uses its own listing. | Inspect duplicate DOM IDs and activate disclosures by keyboard across tasks and views. |
| EC-109 | A provider label, limit or caveat contains quotes, `</script>` or markup inside the embedded `HomeIndex`. | Preserve the exact text through HTML embedding and browser updates. The data must not end the script element early, create markup, execute code or trigger requests. | Load a synthetic string containing a closing script tag and a request marker. Check text, DOM and network activity before and after selection. |
| EC-110 | A direct link uses a hyphenated task such as `#writing-resume-paid` or `#reasoning-study-open`. The requested view has zero picks while Free has results. | Resolve the full task and requested view. Keep the empty view selected, announce zero, explain the gap and offer other views without silently switching to Free. | Open and reload both links under the project base; check the heading, selected view, count and recovery links. |
| EC-111 | Home receives an unknown task, unsupported view, malformed escape such as `#coding-%ZZ`, or an unrelated page anchor. | Ignore unrecognized recommendation fragments safely. Keep task navigation usable, leave unrelated anchors functional and allow the next valid selection to work. | Try each fragment on first load and during navigation; check console errors, focus and recovery. |
| EC-112 | A visitor switches tasks rapidly, activates the same view twice, then uses Back and Forward. Two views have the same result count. | Keep the fragment, active controls, heading and picks in sync. Repeated activation must not trap Back. Announce the current task, view and count even when the count is unchanged; do not announce an obsolete selection. | Exercise rapid keyboard selections and history traversal; inspect focus, live-region updates and tab order in hidden sections. |
| EC-113 | The enhancement script starts late or cannot read the embedded index after the visitor follows an HTML anchor. | On successful startup, honor the current valid fragment and check freshness before showing live results. On failure, retain usable dated HTML, anchors and native disclosures without claiming live availability. | Delay the script until after navigation, then repeat with the index missing or malformed in a test preview. |
| EC-114 | A preferred Free provider expires. Its fallback requires signup and has different privacy terms, usage limits and citations. | Switch the action, provider, signup notice, privacy warning, terms, dates and route citations together. Keep the same model, rank and task evidence. Do not count the expired listing as an excluded model. | Give A1 and A2 different conditions in the [sequential expiry scenario](./evals.md#f2--sequential-expiry); inspect the card and expanded evidence at the first cutoff. |
| EC-115 | Multiple picks and the first reserve expire at the same instant. Another reserve has an expired preferred listing but a current fallback. | Check all routes at the same instant. Skip exhausted reserves, use the surviving fallback and promote models in the original task order. Update the shortlist once without duplicates or recalculating fit. | Advance a controlled clock across a shared cutoff; compare ordered model and listing IDs immediately before and at the boundary. |
| EC-116 | The last live route expires in a view that already had build-time exclusions. Timer, visibility and selection checks then repeat at the same instant. | Remove stale actions, show zero picks and explain the shortfall. Preserve build-time exclusions and count each newly exhausted model once. Repeated checks must not inflate counts or repeat unchanged announcements. | Expire all routes for one multi-provider model, repeat the checks and compare counts, links and announcements. |
| EC-117 | A visitor returns via the browser's back/forward cache after several deadlines, or first opens a dated page after its preferred routes have expired. | Recheck against the current time clamped to `asOf` on initial display and restoration. Preserve the requested view, remove stale actions and schedule the next remaining cutoff without requiring a reload. | Compare a late direct load with a persisted `pageshow` after the same clock advance. |
| EC-118 | A cutoff is more than the browser's maximum timer delay away, or a visitor switches to a view with an earlier deadline while a timer is pending. | Avoid immediate retry loops and missed cutoffs. Recheck the actual time on wake-up, schedule the next relevant deadline and prevent an old callback from restoring a previous view. | Use a controlled clock with a 30-day Paid deadline, switch to a one-hour Free deadline and inspect timer firings and visible picks. |
| EC-119 | Live expiry replaces or removes the action that currently has keyboard focus. In a control run, focus is outside the affected card. | Preserve focus on a surviving control. If it disappears, move focus to a logical replacement or the current results heading. Never drop focus to the document body, leave it in hidden content or interrupt an unrelated control. | Focus A's action through provider replacement and model removal, then repeat with focus on another task control. |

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
| EC-120 | A visitor searches with mixed case, extra spaces, punctuation, regex-like text such as `.*` or `[`, markup characters, or a provider name that belongs to an otherwise matching listing. | Match model, developer and provider names locally as literal, case-insensitive text, never as regular expressions or markup. Match provider names through current listings under the active listing-level conditions, and keep query text out of URLs, storage, logs and requests. | Search fixtures with punctuation, regex syntax, markup, whitespace and provider-only matches; inspect traffic and storage. |
| EC-121 | A model's listings split attributes across routes: a Free text-only route that trains on data at 128k context, a Paid Vision route at 200k that does not train, and a restricted Self-host route with unknown difficulty. | Require one listing to satisfy every selected listing-level condition before grouping by model: access/subtype, provider tag, capabilities including Self-host and Long context, at least 200,000 tokens, lifecycle, Cloud/Self-host, training policy, license category and difficulty. Apply OR within a categorical group and AND across groups, never borrow values from another listing, and do not match unknown values to a known filter. | Multi-route fixtures combining privacy, context, capability, lifecycle, Free and Open metadata with matching and cross-listing controls. |
| EC-122 | Models have decimal prices in different currencies or billing units, one-component or unknown prices, equal matching-listing values, or the sort switches between input and output price. | Sort by the numeric decimal value of the matching current listing's selected price component, never as text, so `9` precedes `100`. Compare only same-unit, same-currency amounts; put other currencies, subscription-only terms and missing components last without inventing conversions, show which offer and currency supplied the value, and break ties by stable ID. Switching input/output must not mix the other component. | Price-sort fixtures with decimal precision, `9`/`10`/`100`, mixed currencies and billing units, single-component and tied values. |
| EC-123 | No approved catalog exists, a valid catalog yields no matches for the active search/filters, or an unknown model slug is requested. | Show a distinct pending state for absent reviewed data and a zero-result state with count and reset for unmatched search/filters. Invent no model cards, counts, dates, facets or pages; generate detail routes only for canonical approved slugs and send obsolete slugs to 404 recovery. With valid data, list every model once by default. | Pre-data build plus a synthetic catalog with zero matches, an obsolete slug and a with/without-JavaScript check. |
| EC-124 | One provider has several plans or routes for a model, such as a Free web chat, Paid API and local self-host setup with different prices, limits, capabilities, privacy terms and status. | Group the model page by provider and route while keeping each plan's own facts, evidence and action together. Never collapse distinct plans into one set of terms or apply a current route's badge or action to an expired, Retiring or Deprecated route; keep the latter clearly labeled and dated outside current actions. | Same-provider multi-plan fixture with distinct terms and one expired or deprecated route; inspect groups, disclosures and destinations. |
| EC-125 | A model has approved scores across several benchmarks, units, protocols, versions, variants and runs, including independent and self-reported results and a score permitted for display but not ranking. | Show each permitted raw score in its original unit with benchmark/version, protocol, variant or effort, source type, result date and its own citation. Keep independent and self-reported results distinct and distinguish display-only evidence from rating evidence; never pick a best run, average or convert unlike units, or give an Unrated model a performance rank. | Shuffled multi-unit, multi-variant, multiple-run and display-only versus ranking-restricted score fixtures. |
| EC-126 | A provider rechecks an unchanged listing, a release is rebuilt at a later wall-clock time, or a correction changes a price, license, capability or lifecycle date. | Derive the model page's last-update date from the latest approved substantive change to that model or its listings, not from build time or a verification-date-only refresh. A corrected fact advances it; an unchanged recheck leaves it stable, and the header shows the approved lifecycle and known retirement date. | Two fixed-clock releases, one changing only check dates and one changing a substantive fact; compare update dates and lifecycle labels. |
| EC-127 | A model qualifies in several tasks and views with different competitors, has no qualifying alternative in one context, or an offer expires while its detail page stays open. | Build alternatives per task and access view from the same current candidates and expiry rules as Home, excluding the current model. Label the task and access for each alternative, deduplicate multiple routes for one model, keep contexts independent when one has no alternative and link to that filtered catalog, and refresh on expiry. | Multi-task/multi-view fixture with overlapping and empty alternative sets, plus an F2 cutoff before and after expiry. |
| EC-128 | A release selects recipe v2 while v1 remains, a task lacks a valid recipe, or supporting copy is edited separately from release data. | Generate methodology weights, evaluation IDs, caveats, proxy limitations, attribution, policy limits and versions from the same selected recipes and shared constants used by recommendations and “Why”. Explain missing or invalid recipes without inventing weights, never show stale hard-coded claims, and serve the methodology, About and Disclaimer content as readable static HTML without JavaScript. | Recipe v1/v2, missing-recipe and changed-caveat fixtures; compare release data, Home “Why” and supporting pages with scripts disabled. |
| EC-129 | A model name in the correction link contains `&`, `#`, `?`, `%`, quotes or Unicode. | Encode the `mailto:` subject and body so decoding yields exactly `Data correction: <Model Name>` and the two body lines `Model: <Model Name>` and `What's wrong: `, without injected fields or altered names. Keep the copyable fallback identical and exclude search text, private details and stored submissions. | URI decode/browser inspection of link and fallback for special-character and Unicode model names with no mail handler. |
| EC-130 | An unknown, obsolete or malformed URL is requested under the project subpath, including a path or query containing markup, encoded separators or a search term. | Serve the static 404 page with working Home and Models links under the base path. Do not reflect the unknown path, query or fragment as executable or private content; keep generic recovery copy, work without JavaScript and avoid storage or requests carrying the request text. | Preview requests for malformed, encoded and obsolete paths with markup/query under `/ai-model-chooser/`; inspect response, DOM, links, storage and traffic. |
| EC-139 | Release acceptance is checked only on one desktop viewport with default motion, or color alone carries status or data-handling warnings. | Exercise the core journeys on mobile, tablet and desktop with keyboard-only and screen-reader use, long labels and a reduced-motion preference. Keep actions reachable and readable without horizontal scrolling, focus visible and in logical order, counts and changes announced without duplicate noise, text contrast meeting WCAG 2.2 AA alongside badge colors, and non-essential motion disabled under reduced motion. Warnings must carry text or shape, never color alone. | Manual EV8-01 matrix across viewports, keyboard, screen reader, reduced-motion emulation, contrast checks and long-label fixtures. |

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
| EC-131 | A source allows public storage, display, or ranking but not history, or withdraws history permission after a snapshot exists. | Apply the original source's history permission separately when writing snapshots and deriving comparisons. Omit restricted records, fields, and changes that would reveal them from committed snapshots, `/changes/`, and the Home summary, and record the gap. On withdrawal, use the correction path to stop publishing the affected facts without restoring them on rollback. | Snapshot and comparison fixtures with a history-only restriction and later revocation beside a permitted control; inspect committed snapshots, page output, and `dist/`. |
| EC-132 | The snapshot command runs near a Sunday-to-Monday UTC boundary, from a non-UTC machine timezone, or at a different time from the reviewed release's UTC timestamp. | Derive the snapshot's week and labels from the reviewed release's explicit UTC time, never from the operator's local date or invocation time. Allow at most one snapshot per UTC week, keep that week even when the command runs later, and label skipped weeks with their actual dates. | Fixed-clock boundary and timezone matrix with delayed and repeated command runs; inspect snapshot week metadata, count, and labels. |
| EC-133 | A reviewed correction changes a fact midweek after that week's snapshot exists, followed by a same-week rerun or the next distinct week's snapshot. | Publish the correction immediately with a new release ID while leaving the existing snapshot byte-identical and creating no second snapshot for the week. The next distinct-week snapshot captures the corrected facts, and its comparison reports the change against the preserved snapshot with sources and both dates, never backdating or rewriting prior history. | Synthetic snapshot, midweek correction, same-week rerun, and following-week snapshot; compare snapshot bytes, release IDs, comparison dates, and before/after values. |
| EC-134 | Between two snapshots a new model, listing, or score appears, or a listing changes free tier, quota, signup, billing type, currency, or unit, including when the numeric amount is unchanged. | Report the addition or change once with its source, dates, and before/after values. Compare full terms and identity rather than numeric amounts alone so equal-valued currency, unit, billing, or free-tier changes are reported while check-date-only refreshes stay silent, and never present unlike units as a numeric change. | Two-week fixtures for additions, free-to-paid or quota changes, same-amount currency and unit changes, and a date-only control; compare classified changes and displayed values. |
| EC-135 | A snapshot is malformed, duplicated for one week, has dangling IDs, or uses a different schema version; separately, a normal build runs or the snapshot command receives unapproved, pending, or fixture inputs. | Validate snapshots before comparing or writing, fail with the file and record location on corruption or duplicate weeks, and compare documented facts across schema versions without treating new optional fields as removals. Only the explicit snapshot command may write a reviewed snapshot from a validated approved release, atomically and without overwriting an existing week; builds and previews never create, refresh, or advance snapshots, and reject unapproved or fixture inputs. | Malformed, duplicate-week, dangling-reference, and cross-schema snapshot fixtures; snapshot-command and build attempts with pending or fixture inputs; inspect diagnostics, file bytes, and unchanged `data/snapshots/` after a build. |
| EC-136 | `data/release.json` is missing or disagrees with the approved catalog, selected recipes, snapshot, exports, or manifest; or an export file is stale, header-only, or missing. | Validate one authoritative release identity across release metadata, catalog, recipes, the snapshot created for that release, and all downloads and the manifest, failing with field paths on mismatch and never substituting build time or defaults. Generate every required export and manifest together from that release and remove stale files; emit required files even with zero permitted rows as JSON empty arrays and header-only CSVs, with matching release date, schema, units, and omissions recorded in the manifest, never mixed releases. | Release metadata mismatch matrix; rebuild after removing a record and with a zero-row restricted section; parse every download and the manifest and compare identity, headers, units, omissions, and absence of stale files. |
| EC-137 | A permitted source requires attribution, a license or terms link, a notice, or a statement that values were filtered or aggregated, and its facts appear in a snapshot, change entry, or export. | Carry each original source's required credit, canonical link, license or terms link, notice, and modification or aggregation statement with its facts and derived values in snapshots, `/changes/`, and downloads, and list per-source attribution in the manifest. Never misattribute facts or transfer one source's credit to another, and fail validation when a required notice is missing. | CC BY-style fixture with required notice and filtered or aggregated values through a snapshot, `/changes/`, CSV and JSON downloads, and the manifest; negative fixture with omitted or swapped attribution. |
| EC-138 | The Home changes summary and `/changes/` are generated separately, or a reported change refers to a removed or obsolete model or listing. | Generate both from the same two-snapshot comparison so dates, shown values, and the “No changes yet” state agree; a summary may abbreviate but must not invent a different comparison. Link only to surviving canonical model or listing routes under the base path, render removed or obsolete targets as plain text, keep citations valid, and make both pages usable without JavaScript. | Compare Home and `/changes/` HTML for no-change, addition, change, and removal fixtures under the base path with scripts disabled; inspect links, citations, and labels. |
| EC-140 | A pull request, fork, untrusted branch or non-main ref runs CI, or workflow files grant deployment permissions, secrets or credentials broadly. | Pull-request checks run with read-only repository permissions, no provider secrets or deployment credentials, and no persisted checkout credentials. Only an approved `main` run may deploy, and Pages write plus OIDC identity permissions belong only to the deployment job; untrusted workflow edits cannot read secrets or publish. | Inspect workflow YAML permissions and environment; simulate a fork or non-main PR; confirm no secrets in logs and that deploy jobs are skipped outside approved `main`. |
| EC-141 | Two pushes to `main` race or finish out of order, CI rebuilds between testing and deployment, or CI uses a different Node.js version than the pinned one. | Build once on the pinned Node.js version, run unit, browser and download checks against that exact `dist/` artifact, and deploy the same tested artifact without rebuilding. Serialize deployments so the newest approved `main` commit wins and an older, cancelled or unfinished run cannot overwrite a newer live release; never deploy from a PR, tag or fork. | Workflow inspection, concurrent and out-of-order `main` dispatch rehearsal, artifact digest and release ID comparison between tested and deployed content, and Node version check against `.nvmrc` and `engines`. |
| EC-142 | Pages deployment or upload fails, the Pages source is not configured, or the live smoke test fails after deployment. | Fail the workflow loudly without reporting a successful deployment or publishing a partial or mixed release; keep the previous passing site available. Do not mark Phase 8 complete until the live task fragment, deep model URL, citation, CSV download and release ID pass from a fresh browser without login or payment, and record recovery results (release ID, commit, open gaps, next review date) using a corrected release rather than restoring withdrawn data. | Simulate Pages disabled and an upload failure; inspect workflow status and the prior deployment; run fresh-browser live checks and review the handover record (EV8-03–EV8-06). |
| EC-143 | A corrected release is deployed while a service worker, offline cache or long-lived cache could keep old HTML, scripts or embedded `HomeIndex`. | Avoid a persistent offline or service-worker cache that could keep expired offers or old rankings visible. Serve current HTML and embedded data from the new release with content-hashed JavaScript and CSS, and never mix old cached scripts with new data; reloading after normal HTTP revalidation shows the new release ID and facts. | Deploy two releases in sequence; check for service workers or offline caches, HTML cache headers and asset hashes, and confirm fresh and repeat visits show the new release ID, data and downloads. |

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

**Manual imports and review** · P3.1 · [Review workflow](./architecture.md#52-review-workflow) and [Phase 3 evaluations](./evals.md#phase-3--imports-and-launch-data)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-64 | A CSV contains quoted commas, doubled quotes or multiline terms. Another has duplicate headers, an unclosed quote or a row with too few columns. | Preserve valid field boundaries and text. Reject ambiguous input with a file and row or column diagnostic. Never shift a price or privacy value into a neighboring field. | Compare valid CSV with equivalent JSON; check malformed files separately. |
| EC-65 | Two sources quote the same price per token and per million, or give the same observation time in UTC and with an explicit offset. A third omits the unit or timezone. | Normalize declared units exactly once and convert explicit offsets to UTC before comparing. Preserve provenance. Flag ambiguous values for review instead of guessing a unit, timezone or check date. | Compare `0.00000025` per token with `0.25` per million and `00:30+05:30` with `19:00Z` on the previous day. Remove each declaration in turn. |
| EC-66 | A repeat import changes row order or repeats an identical listing. Two rows for the same provider, product and plan instead disagree on a price or free condition. | Produce the same proposed changes for equivalent input. Flag conflicting values with both sources for review; row order must never decide the winner. Keep distinct plans separate. | Reverse a batch containing duplicates, a conflicting pair and a second plan. Compare IDs, changes and conflicts. |
| EC-67 | A previously verified alias now points to a different release, or a provider reuses an external product ID for a new version. | Preserve the old release ID and its evidence. Flag the changed mapping, require a dated check of the new target and keep the new release separate. Never transfer scores by alias or display name. | Import two dated mappings for the same external ID and inspect the proposed links. |
| EC-68 | A plan's price jumps, its free quota shrinks without a status change, or a previously supported effort setting disappears. | Show the affected listing, old and proposed terms, source and dates. Flag the change for review even if the plan name is unchanged. Do not extend verification or copy the change to another provider. | Change each field separately in the two-provider pilot and inspect the diff and untouched listing. |
| EC-69 | A reviewer corrects the catalog after a diff was prepared, or rejects a batch containing both valid and disputed changes. | Keep the reviewed catalog intact. Compare a stale proposal with the latest approved records and obtain review of the revised diff before promotion. A rejected batch changes no facts or check dates. | Edit a reviewed price between proposal and approval; separately reject the batch and compare before/after records. |

**Optional source adapters** · P3.2 · [Source adapters](./architecture.md#51-source-adapters)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-70 | A provider returns HTTP 200 with an empty list, a renamed required field, or a later page missing after earlier pages succeeded. | Report the missing or incomplete data. Never treat absence alone as withdrawal, clear reviewed fields or refresh check dates. Require direct evidence for a removal. | Replay empty, changed-schema and interrupted responses; compare the proposed removals and reviewed records. |
| EC-71 | A 429 response gives `Retry-After` as seconds, an HTTP date, malformed text or a delay beyond the retry budget. | Honor valid delays without retrying early. Use bounded backoff for unusable values. Stop or defer when the delay exceeds the budget; repeated 429s must terminate. | Use a fixed clock and recorded responses to check request times, attempt counts and the final stop. |
| EC-72 | The optional OpenRouter Benchmarks key is absent or rejected while public model metadata is available. | Skip the keyed request when the key is absent. Stop that adapter on 401/403. Keep public metadata and manual imports usable independently, and never send the key to Hugging Face or include it in diagnostics. | Inspect mock requests and captured logs with no key and a synthetic rejected key. |
| EC-73 | One benchmark response mixes permitted results, results with unknown or restricted publishers, and scores missing a run date or variant. | Check each result against its original publisher and evidence. Propose only permitted, dated, identified results with direct attribution. Report exclusion reasons without copying restricted scores into the public diff. | Replay a mixed response including an unapproved Artificial Analysis row and inspect the proposed records and omissions. |
| EC-74 | A public Hugging Face model card lists a license that conflicts with the release's license file, or links to inaccessible weights. | Flag the discrepancy or missing access. Require the exact release's license and usable weights before confirming self-host availability. Do not infer commercial rights from repository visibility. | Compare synthetic card metadata with matching, conflicting and gated release files. |
| EC-75 | OpenRouter advertises image support or a large context window for a model, but the actual provider plan is text-only or has a lower cap. | Keep capabilities and limits specific to the verified listing. Distinguish image input with text output from image generation. Record unverified routes as coverage gaps. | Compare model metadata with two plan descriptions and an image-output-only control. |

**Import validation, approval, and build boundaries** · P3.1–P3.2 · [Review workflow](./architecture.md#52-review-workflow) and [Phase 3 evaluations](./evals.md#phase-3--imports-and-launch-data)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-76 | A manual JSON batch is malformed or has an unknown or non-array section, a non-object record, an unknown `--section` value, or an invalid mapping file. | Reject the entire batch with the file and JSON path or option diagnostic. Never infer a missing section, coerce malformed mappings, or propose records from a partially parsed file. | Malformed JSON, section, mapping and CLI option fixtures |
| EC-77 | One manual record declares both a token price and a per-million price that disagree after normalization, or gives different `sourceId` values on the listing and its offer. | Normalize each declaration once, then compare them. Flag the conflict for review and reject the batch rather than silently letting one declaration overwrite the other or mixing sources. | Disagreeing dual-unit price and mismatched source fixtures |
| EC-78 | A manual batch mixes permitted records with a broken reference, a score without supporting evidence, or a record whose source forbids public storage or ranking. | Run the shared catalog validation and rights checks before proposing any change. Block the batch with the record ID and field path, and keep disputed or restricted values out of the public diff and diagnostics. Approval alone must not promote invalid records. | Mixed manual batch fixtures with a decoy restricted value; compare with Phase 2 validation |
| EC-79 | Writing an approved catalog fails or is interrupted, or the target file is not writable. | Leave the previous approved catalog intact and valid. Validate before replacing it and write atomically so no truncated or partially promoted catalog remains. | Simulated failed write or rename; compare catalog before and after |
| EC-80 | A site build runs while a proposal awaits review, after a failed or rejected import, or with provider credentials and network access absent. | Build only from approved inputs. Run no importer, make zero provider requests, exclude pending or rejected changes from `dist/`, and never refresh check dates. | Build with a staged proposal and blocked provider access; inspect `dist/` and approved inputs |
| EC-81 | A batch coverage report is produced when a task has no approved recipe, has more than one recipe version, a model has several qualifying routes, or a listing lacks evidence for its supported variant or is expired at `asOf`. | Produce each task and access row once, using one approved recipe version per task and never mixing versions. Count each distinct supported release once across its routes, list the actual missing evidence or exclusion, and leave unfilled slots empty instead of hiding the shortfall. | Coverage fixtures for missing recipe, multiple recipe versions, multi-route models, missing variants and expired offers |

**Source adapter boundaries** · P3.2 · [Source adapters](./architecture.md#51-source-adapters)

| ID | Trigger | Expected behavior | Verify with |
| --- | --- | --- | --- |
| EC-82 | One OpenRouter model entry matches several reviewed listings or plans without a unique provider or plan selector, or repeated entries in one response disagree on the same listing. | Do not copy model-level metadata to every plan or pick one arbitrarily. Narrow to a listing only when the response identifies it uniquely; otherwise exclude it with an ambiguity or conflict reason and keep reviewed listing fields unchanged. | Two-listing scope fixture with and without a matching plan selector; conflicting duplicate entries |
| EC-83 | A paginated response supplies a next link on another origin, over plain HTTP, or repeats an earlier page. | Follow only HTTPS links on the approved API origin, detect repeated links, and enforce the page bound. Stop with an incomplete-data diagnostic, make no request to the unexpected origin, and preserve approved records and dates. | Recorded off-origin, non-HTTPS and cyclic pagination responses with a request log |
| EC-84 | A benchmark response includes a row with a missing or non-numeric value, an out-of-range value, a conflicting protocol or unit, an unrecognised source type, or a missing or non-HTTPS citation. | Exclude only the affected row with a structured reason and still propose any permitted valid rows. Never coerce a mismatched unit, guess the source type, or publish an invalid score. | Mixed benchmark response with one valid control and each invalid row |
| EC-85 | A benchmark import supplies a score or evidence ID already used by another model, benchmark, or evaluation version, or two rows in one response share an ID with conflicting values or metadata. | Treat the ID as a conflict, propose neither value, and keep the approved record intact. Never overwrite a score or citation by ID alone; require a reviewed correction with matching identity and evidence. | Reused existing score and evidence IDs for a different release; conflicting duplicate-ID rows |
| EC-86 | Hugging Face returns metadata for a renamed or different repository than requested, mappings point one repository at several releases, or the model card omits a license or lists conflicting license fields or tags. | Verify that the returned repository matches the requested, uniquely mapped release and require one unambiguous license matching the reviewed release before clearing self-host evidence. Otherwise skip or flag the release with the missing or conflicting field and infer no commercial rights. | Recorded renamed-repository, ambiguous-mapping, missing-license and conflicting-license responses |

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

**Phase 3 review · 2026-12-17 UTC** · Windows working tree, Node.js 24.24.0. The cases below were found while exercising the Phase 3 import and review flow against synthetic provider responses. No production catalog was generated and real launch facts remain pending O03.

### DB-021 — Unknown sections and malformed mappings looked like clean imports

**P3.1 · Verified · EC-76 · [EV3-20](./evals.md#phase-3--imports-and-launch-data)**

- **Reproduce:** Run manual imports with an unknown `--section` value, then a batch containing a mapping entry whose `externalId` or `modelId` is not a string.
- **Expected:** Reject the whole batch with the option or JSON path, propose zero records, and leave the approved catalog unchanged.
- **Observed:** An unknown `--section` returned `unchanged`, and a malformed mapping entry returned `pending_review`. A mistyped option could look like a successful no-op, while an unusable mapping was treated as valid input.
- **Cause and resolution:** [Manual input parsing](../scripts/import/manual-input.ts) now validates `--section` against the allowed sections and checks every mapping entry, including alias forms. [The CLI](../scripts/import/cli.ts) rejects unknown section values and malformed mapping files before an adapter runs. **EV3-20: Fail → Pass.**

### DB-022 — Pagination followed untrusted links and accepted partial pages

**P3.2 · Verified · EC-83 · [EV3-25](./evals.md#phase-3--imports-and-launch-data)**

- **Reproduce:** Return paginated OpenRouter Models with `next` on another origin or over plain HTTP; separately return a cycle or exceed the page bound.
- **Expected:** Follow only same-origin HTTPS pagination, track visited links, stop at the page bound with an incomplete-data diagnostic, make no request to the unexpected origin, and leave approved records and dates unchanged.
- **Observed:** The adapter followed off-origin and plain-HTTP links and returned `pending_review`, so the request log contained an unapproved origin. Partial paginated results could be proposed as though the response were complete.
- **Cause and resolution:** [The OpenRouter adapter](../scripts/import/openrouter.ts) now checks the scheme and approved origin before each request, tracks visited links and the page bound, and fails with an incomplete-data diagnostic instead of proposing partial rows. **EV3-25: Fail → Pass.**

### DB-023 — Reused benchmark IDs overwrote approved facts

**P3.2 · Verified · EC-85 · [EV3-27](./evals.md#phase-3--imports-and-launch-data)**

- **Reproduce:** Import an OpenRouter Benchmarks response reusing an approved score ID for a different model, benchmark or evaluation version; separately reuse an evidence ID and include same-ID rows with conflicting values or metadata.
- **Expected:** Treat each reuse as an identity conflict, propose neither value, keep the approved score, evidence and citations intact, and report the conflict for review.
- **Observed:** Score and evidence updates keyed only by ID overwrote existing approved records. Same-ID duplicate rows could also select a value by row order.
- **Cause and resolution:** Candidate merging compared IDs without checking the owning model, benchmark or evaluation identity, and applied updates by ID. [The OpenRouter adapter](../scripts/import/openrouter.ts) now detects collisions against approved records and within one response, excludes conflicted IDs and reports them. **EV3-27: Fail → Pass.**

### DB-024 — Hugging Face mismatches still produced normal proposals

**P3.2 · Verified · EC-86 · [EV3-28](./evals.md#phase-3--imports-and-launch-data)**

- **Reproduce:** Return Hugging Face metadata for a renamed or different repository, map one repository to two releases, omit the card license, or provide conflicting license fields or tags.
- **Expected:** Verify exact repository identity and one unambiguous matching license before clearing self-host evidence. Skip or flag each mismatch, and infer no commercial rights.
- **Observed:** A renamed repository, an ambiguous mapping, and conflicting license fields or tags each produced a `pending_review` proposal instead of an identity or license conflict, which could clear self-host checks or attach metadata to the wrong release.
- **Cause and resolution:** [The Hugging Face adapter](../scripts/import/huggingface.ts) accepted the response repository ID without comparing it with the request, chose among multiple mappings and did not treat contradictory license declarations as a conflict. It now requires the exact normalized repository identity, rejects ambiguous mappings, and aggregates license declarations to flag conflicts or omissions before changing self-host evidence. **EV3-28: Fail → Pass.**

### DB-025 — Mapping aliases were validated but discarded

**P3.1 · Verified · EC-76 · [EV3-29](./evals.md#phase-3--imports-and-launch-data)**

- **Reproduce:** Supply a valid mapping entry using accepted aliases such as `{"external_id":"vendor/alias","model_id":"model-a"}` through manual import. In a second run, put one malformed entry in a `--mappings` file.
- **Expected:** Normalize supplied mappings once, apply the resulting entries during identity resolution, and reject a malformed mapping file before manual or Hugging Face import with the mapping file path and entry location.
- **Observed:** Supplied mappings were validated but the normalized entries were discarded, so alias-shaped mappings never reached identity resolution. The CLI checked only the file's outer array or wrapper, so malformed entries were not rejected early and diagnostics could name the batch input instead of the mapping file.
- **Cause and resolution:** `parseManualInput` now merges normalized supplied mappings into its parsed result before `proposeManualImport` resolves identities. CLI `readMappings` delegates to `parseIdentityMappings` with the mapping file path, so invalid entries fail before adapter dispatch. A manual alias check returned normalized `externalId` and `modelId` fields; **EV3-29** records the scenario.

### DB-026 — A later duplicate entry undid an OpenRouter metadata conflict

**P3.2 · Verified · EC-82 · [EV3-30](./evals.md#phase-3--imports-and-launch-data)**

- **Reproduce:** Return three duplicate OpenRouter Models entries for one uniquely matched listing: A and B with conflicting metadata, followed by A again. Make A a material price increase so that a first-pass update would add a `price_jump` flag.
- **Expected:** Once a listing has conflicting duplicate entries, exclude it for the whole response regardless of later entries, propose no fields, and leave no stale flag from the discarded first entry.
- **Observed:** B conflicted with and deleted A's pending update, but the repeated A was treated as a fresh update and reinstated the change. The flag attached to the first A was not removed, so a conflicted listing could still carry a stale price-change warning depending on duplicate order.
- **Cause and resolution:** The adapter relied only on whether an update currently existed and cleaned up the update on conflict without all per-listing flag state. It now records conflicted listing IDs for the whole response, skips later entries and removes listing flags on conflict. A manual A/B/A check returned `unchanged` with an `identity_conflict`, zero changes and no listing flags; **EV3-30** records the scenario.

### DB-027 — An absent pre-data catalog looked like a malformed file

**P3.1 · Verified · [EV3-31](./evals.md#phase-3-acceptance-run)**

- **Reproduce:** Run `npm run validate` without a catalog argument while no approved `data/catalog.json` is committed.
- **Expected:** Report the intentional pre-data state and exit 0, matching the build, while an explicit missing path and `--require-catalog` still fail.
- **Observed:** The CLI reported `file does not exist` and exited 1 with the same diagnostic as a genuinely broken explicit path, so the Phase 3 exit check could not tell pending launch data from a broken catalog.
- **Cause and resolution:** [The validator CLI](../scripts/validate.ts) always treated the resolved default path as an explicit file. It now reports an absent default path with a "nothing to validate" message and exit 0 unless `--require-catalog` is passed for release checks; explicit paths remain fatal when missing. **EV3-31: Fail → Pass.**

**Phase 4 review · 2026-12-18 UTC** · Synthetic catalogs at `2026-01-05T12:00:00.000Z`, working tree based on `78192e2`. The [policy regression tests](../tests/unit/phase-4-policy.test.ts) reproduced the following before correction.

### DB-028 — A singleton explanation invented a position

**P4.2–P4.3 · Verified · EC-15 · EV4-33**

- **Reproduce:** Score one model and inspect the serialized explanation, not just the group result.
- **Expected / observed:** Both fit and position should be absent. Fit was `null`, but the explanation assigned position `0`.
- **Resolution:** Return `null` for a signal without peers and include the group size in the explanation. Retest passed.

### DB-029 — An editorial deadline could be extended by the offer

**P4.1 · Verified · EC-102 · EV4-34**

- **Reproduce:** Verify Free at T0 and set `reviewBy` to T0 + 60 days.
- **Expected / observed:** The route should stop at day 14. It remained current until day 60. The listing contract also lacked a separate retirement date.
- **Resolution:** Cap verification independently of `reviewBy` and include listing retirement among the deadlines. Retest passed at the exact cutoff.

### DB-030 — A later result could override the recipe

**P4.2 · Verified · EC-90–EC-92 · EV4-06, EV4-13–EV4-15**

- **Reproduce:** Add a higher run after the recipe end but before or at release. Repeat with missing policy and tied or conflicting runs.
- **Expected / observed:** The 70/30 fits should remain `0.85, 0.65, 0`. They became `0.65, 0.5, 0.35`; the engine also broke unresolved run ties by score ID.
- **Resolution:** Enforce the pinned policy and inclusive dates before selection. Return `invalid_recipe` or `ambiguous_run` where appropriate. All boundary and shuffle checks passed.

### DB-031 — A mirror hid an upstream ranking restriction

**P4.1 · Verified · EC-89 · EV4-12**

- **Reproduce:** Change the original publisher's ranking permission behind a permissive mirror and re-evaluate the in-memory catalog.
- **Expected / observed:** The affected model should become Unrated. The engine checked only the immediate source and returned Rated. Production validation already rejected this input.
- **Resolution:** Follow the entire source chain for rating and selection. Missing, cyclic or restricted provenance cannot authorize ranking. Initial restriction, approval and revocation passed in sequence.

### DB-032 — Ranked coverage was missing

**P4.3 · Verified · EC-95–EC-97 · EV4-35**

- **Reproduce:** Request the ranked rows for a selected recipe and compare the result to F1.
- **Expected / observed:** The build needed 15 rows in ranking order. The recommendation result had no coverage rows; the earlier import worksheet only assessed data readiness.
- **Resolution:** Derive the review report from the same decisions as `HomeIndex`. The [F1 comparison](../tests/unit/phase-4-coverage.test.ts) passed for all 15 rows, including reserves.

### DB-033 — Stable IDs collided with inherited object keys

**P4.3 · Verified · EC-96, EC-99 · EV4-36**

- **Reproduce:** Use `constructor`, `toString` and `__proto__` as model, listing and evidence IDs in a synthetic catalog.
- **Expected / observed:** Every candidate reference should resolve. The listing lookup treated `toString` as already registered and returned an empty listing table.
- **Resolution:** Build ID dictionaries without inherited keys and use `Object.fromEntries` for ordered output. The [regression](../tests/unit/phase-4-policy.test.ts) failed on `62a3579` and passed after the change.

**Phase 4 follow-up · 2026-12-18 UTC · `40e9982`** · Each case below passed `validateCatalog` with `production: false` and failed its [manual regression check](./evals.md#phase-4-follow-up-regressions) in `buildHomeIndex`. Use [synthetic catalogs](../tests/fixtures/phase-4/catalog.ts) at `T0 = 2026-01-05T12:00:00.000Z`.

### DB-034 — A Vision recipe omitted the image-input requirement

**P4.1 · Verified · EC-100 · EV4-37**

- **Reproduce:** Give a Vision-rated model a text-only Free listing and an image-input Paid listing. Change the Vision recipe's `requiredCapabilities` from `["vision"]` to `[]`.
- **Expected:** [Vision requires image input on the chosen route](./architecture.md#61-eligibility), even when the recipe omits the check.
- **Observed:** Free gained the text-only listing with no exclusion. Paid kept the image-input listing in both runs.
- **Cause:** `evaluateListingRoute` checks only capabilities listed in the recipe. An empty list passes on every route.
- **Resolution:** Add the built-in `vision` route requirement for every Vision recipe, in addition to recipe-declared capabilities. EV4-37 now passes with and without the duplicate recipe declaration.

### DB-035 — An unrelated citation expired a current Open route

**P4.1 · Verified · EC-102 · EV4-38**

- **Reproduce:** Start with current Free and Open routes and fresh weights, license and setup evidence. Add a second model citation covering only `name`, observed and reviewed 91 days before T0.
- **Expected:** A name citation does not change the review deadline for self-hosting or licensing.
- **Observed:** Open changed from eligible through `2026-01-19T12:00:00.000Z` to excluded with `expired_offer`. Free remained eligible.
- **Cause:** `openSourceDeadlines` applies the 90-day limit to every model citation without checking which claim it supports.
- **Resolution:** Limit Open source deadlines to citations that support weights, license or self-host difficulty. The unrelated name-only citation no longer changes the Open deadline; EV4-38 passes.

### DB-036 — A name citation passed as Open license evidence

**P4.1 · Verified · EC-09, EC-102 · EV4-39**

- **Reproduce:** Keep all Open metadata, the local setup and a separate Free chat. Change the only model citation's `fields` to `["name"]`. No other citation supports the weights, license or self-host difficulty.
- **Expected:** Withhold Open until its claims have supporting evidence. Keep the independently verified Free chat.
- **Observed:** The model appeared in both views with no Open exclusion.
- **Cause:** The engine checks populated metadata and source review dates but does not require the cited fields to support the Open claims.
- **Resolution:** Require the model's citations collectively to cover `weights`, `license` and `selfHostDifficulty`, in addition to populated metadata and current sources. Name-only evidence now reports `missing_self_host_evidence`; restored evidence qualifies again in EV4-39.

### DB-037 — Extreme decimal weights turned a winning fit into JSON null

**P4.2–P4.3 · Verified · EC-103 · EV4-40**

- **Reproduce:** Give A and B scores of 90 and 80 respectively on both higher-is-better signals. Replace weights `70/30` with `100/1e-310`, which pass the documented total tolerance. Inspect the reasons before and after JSON serialization.
- **Expected:** A wins both signals, so the two fits stay `1` and `0` for either split.
- **Observed:** The extreme split returned `[NaN, 0]` and serialized as `[null, 0]`, making A look like it had no comparison.
- **Cause:** `scoreComparableGroup` converts the scaled numerator and denominator separately to `Number`. Both overflow for A, producing `Infinity / Infinity`.
- **Resolution:** Reduce oversized integer numerator and denominator by one shared decimal divisor before conversion, retaining `BigInt` for exact ordering and ties. Both weight splits now preserve finite `1` and `0` fits through JSON; EV4-40 passes.

**Phase 5 implementation · 2026-12-20 UTC · Windows working tree based on `b199e9c`.** These checks used isolated synthetic previews under `/ai-model-chooser/` in Chromium 160.0.8195.19 at `T0 = 2026-01-05T12:00:00.000Z`. Provider traffic was blocked and production catalog data remained absent pending O03.

### DB-038 — Native fragment navigation undid startup heading focus

**P5.2 · Verified · EC-107, EC-110 · [EV5-19](./evals.md#phase-5-edge-case-acceptance-checks)**

- **Reproduce:** Remove only the Vision recipe from synthetic F1 so `#vision-open` has zero picks, then open the isolated preview directly at `/ai-model-chooser/#vision-open` in Chromium. Wait for the deferred client script to start and inspect `document.activeElement` after the page load completes.
- **Expected:** Startup selects Vision/Open, announces zero picks and leaves focus on the visible `Vision · Open` results heading so keyboard users land on the requested results instead of the document body.
- **Observed:** Startup selected Vision/Open, hid the other sections and announced `Vision · Open: 0 picks`, but focus ended on `BODY`. EV5-06 failed its heading-focus assertion.
- **Cause:** The deferred module called `heading.focus()` during startup. Chromium then completed the native fragment navigation for `#vision-open` and reset focus to `BODY`; the race was easiest to expose on the final section with zero cards.
- **Resolution:** After selecting a view, schedule a focus check on the next animation frame and again after `load` when the document is not yet complete. Restore heading focus only while focus is still on `BODY`, so focus the visitor placed elsewhere is not stolen. EV5-06’s direct `#vision-open` load and EV5-19 now pass, covering the regression and the non-stealing focus check.

### DB-039 — A dated fixture was checked against the real browser clock

**P5.2–P5.3 · Verified · EC-117, EC-118 · [EV5-20](./evals.md#phase-5-edge-case-acceptance-checks)**

- **Reproduce:** Serve an isolated synthetic F1 preview dated at `T0 = 2026-01-05T12:00:00.000Z` and open `#writing-resume-paid` without installing a Playwright clock. On the test machine’s real clock in December 2026, select Free.
- **Expected:** Freshness checks use the browser’s actual time. A synthetic preview opened after its route cutoffs should show zero picks and the expired-offer explanation, while a check intended to verify build-time picks must pin the browser clock to `T0`. [The Time rules](./architecture.md#72-verification-and-expiry) do not exempt previews or fixtures.
- **Observed:** EV5-09 expected Writing/Resume Free to contain E, C and A after choosing Free, but the browser reported 0 picks because every fixture route had expired months earlier. Pinning the browser clock to `T0` restored the three expected picks and the paid empty view remained empty.
- **Cause and resolution:** The fixture’s dates come from `T0`, while `watchRecommendations` compares against `Date.now()`; the test accidentally combined them with the real date. Direct-link, empty-view and history tests now set Playwright’s clock to `T0`, while late-load and expiry checks intentionally advance or fix the controlled clock. EV5-09 and EV5-20 pass with their clocks pinned; EV5-05 and the expiry checks cover the intentionally expired case. The unpinned-clock mistake recurred once while adding EV5-19’s valid-fragment check and was corrected before the final run.

### DB-040 - Catalog controls were disconnected from their data

**2026-12-20 · P6.2–P6.3 · Verified · EC-27, EC-127**

- **Reproduce:** Open the synthetic Phase 6 catalog at `2026-01-05T12:00:00Z` and check Free and Vision. Open a model and advance its clock past a cutoff.
- **Expected:** The result count, offers and model actions reflect the active filters and time.
- **Observed:** The initial catalog still showed all 16 cards. Both clients looked for JSON inside their roots while the templates emitted it outside the layout. An early fix also changed the URL on ordinary checkbox changes.
- **Cause and resolution:** Place each escaped payload inside its enhancement root and expose an explicit filter link. Search stays private, and reset clears the fragment. EV6-19 passed in the isolated previews.

### DB-041 - A provider search could display another provider's price

**2026-12-20 · P6.1–P6.2 · Verified · EC-25, EC-120**

- **Reproduce:** Give one model two paid providers. Search only for the older, more expensive provider, then sort by context or input price.
- **Expected:** The identified provider supplies the displayed offer and sort key.
- **Observed:** Matching the provider admitted the whole model, leaving an unrelated, cheaper route available for sorting.
- **Cause and resolution:** Narrow the candidate listings on a provider-only hit before selecting an offer. EV6-20 passed for all four tested sorts.

### DB-042 - Unknown context and explicit non-commercial terms lacked input values

**2026-12-20 · P6.1 · Verified · EC-24, EC-121**

- **Reproduce:** Validate an unknown context and a reviewed non-commercial license, then compare a proprietary license without that explicit restriction.
- **Expected:** Unknown context cannot match Long context. Only an explicit non-commercial classification supplies that filter.
- **Observed:** Schema 1.1.0 required a positive count and lacked a non-commercial category. An early projection inferred the latter from proprietary status alone.
- **Cause and resolution:** Schema 1.2.0 adds the two representations. Older inputs keep their original validation. EV6-21 passed through validation, indexing and matching.

### DB-043 — Filter fragments can split a provider ID or admit an inherited key

**2026-12-20 · P6.2 · Verified · EC-27 · [EV6-22](./evals.md#phase-6-review-checks)**

- **Reproduce:** Share Free and Paid with provider ID `A&B=1,Case` and Context sort. Append `access=constructor&sort=constructor&q=secret&provider=gone` before parsing against the original provider list.
- **Expected:** Preserve the exact provider ID and valid selections. Discard unknown providers, invalid values and free text.
- **Observed:** The initial fragment code joined provider IDs with commas, normalized their case and looked up aliases on ordinary objects. Delimiters could split one ID, and `constructor` could resolve to an inherited property.
- **Resolution and evidence:** `catalog-fragment.ts` encodes each provider separately and matches decoded IDs against the release list. The focused round-trip test in `tests/unit/phase-6.test.ts` passed.

### DB-044 — A second weights link could outlive local setup eligibility

**2026-12-20 · P6.3 · Verified · EC-124 · [EV6-23](./evals.md#phase-6-review-checks)**

- **Reproduce:** In `detailCatalog()`, set `install` to expire at `2026-01-05T13:00:00Z`. Open `/models/demo-release/` at noon UTC, expand Setup steps and advance to the cutoff.
- **Expected:** Offer one download while eligible. At expiry, remove both setup and download actions from the accessible page while retaining the license and dated evidence.
- **Observed:** The first template linked the weights inside Setup steps and again beside the license. Only the first link was inside the container hidden at expiry.
- **Resolution and evidence:** The download now lives only inside the current action container. The isolated Chromium preview showed one accessible download before expiry and zero at the cutoff.

### DB-045 — Similar provider names can receive another provider's Free tag

**2026-12-20 · P6.1 · Verified · EC-121 · [EV6-24](./evals.md#phase-6-review-checks)**

- **Reproduce:** Call `providerFreeTag` with `freeProvider: true` for `OpenRouter`, `NotOpenRouter`, `Google AI Studio` and `Google AI Research`.
- **Expected:** Only the two recognized providers receive their named tags. The unrelated synthetic providers belong to Other.
- **Observed:** The direct check returned `openrouter` for `NotOpenRouter` and `google-ai-studio` for `Google AI Research`. Selecting either tag could therefore include an unrelated listing.
- **Cause and resolution:** `catalog-query.ts` tested substrings, including the broad phrase `google ai`. It now normalizes case and whitespace and requires an exact reviewed name or the documented alias `open router`. The focused test in `tests/unit/phase-6.test.ts` returns `openrouter`, `other`, `google-ai-studio`, `other` and still accepts `  OPEN   ROUTER `.

### DB-046 — Re-observing an unchanged price advances the substantive update date

**2026-12-20 · P6.3 · Verified · EC-126 · [EV6-25](./evals.md#phase-6-review-checks)**

- **Reproduce:** Start with `detailCatalog()`. Advance `release.asOf`, `pay`'s `verifiedAt` and `priceCheckedAt`, and its price citation's `observedAt` from `2026-01-05T12:00:00Z` to `2026-01-07T12:00:00Z`. Keep the price and all other facts unchanged.
- **Expected:** The check and citation dates advance. The model's last substantive update stays on January 5.
- **Observed:** The synthetic release passed validation, but `modelDetailBuilder` moved `featured.lastUpdateAt` to January 7. The existing check-date regression keeps `observedAt` fixed and misses this case.
- **Cause and resolution:** The builder inferred the change date from the latest observation or evaluation, so a recheck looked like a correction. Schema `1.2.0` now carries an optional `Model.lastSubstantiveAt`; approval compares the model's facts with the previous release and preserves the earlier date when nothing substantive changed. The builder reads that recorded date and only falls back to dated claims when none exists. The approval-boundary test in `tests/unit/phase-6.test.ts` keeps `featured` on January 5 for the unchanged recheck and moves it to January 7 when the price changes, while `second` stays on January 5.

### DB-047 — A focused alternative can disappear without a keyboard destination

**2026-12-20 · P6.3 · Verified · EC-30, EC-127 · [EV6-26](./evals.md#phase-6-review-checks)**

- **Reproduce:** In `detailCatalog()`, expire both `second-web` and `second-tool` at `2026-01-05T13:00:00Z`. At noon UTC, focus `second` in the featured model's Chat · Free alternatives. Advance to the cutoff without reloading.
- **Expected:** When the last alternative disappears, transfer its focus to the newly visible filtered-catalog link in that context.
- **Observed:** Chromium displayed the fallback, but focus stayed briefly on the hidden `second` link and then fell back to the document body. In a control run, focus on Report wrong data stayed in place.
- **Cause and resolution:** `refreshAlternatives` toggled visibility without a focus handoff. It now detects focus inside an item it is hiding, or inside a fallback that alternatives replace, and moves focus to the first visible alternative or the filtered-catalog link. The two Playwright cases in `tests/e2e/phase-6-pages.spec.ts` confirm the fallback is focused after the cutoff and that focus on Report wrong data is left untouched.

### DB-048 — A Windows fixture preview can fail across drives

**2026-12-20 · P6.3 verification · Verified workaround · [EV6-27](./evals.md#phase-6-review-checks)**

- **Reproduce:** With the repository on `D:`, build the isolated detail preview into a temporary output directory on `C:` using `homePreview`.
- **Expected:** The preview serves the synthetic model page independently of production `dist/`.
- **Observed:** Astro failed before serving the page. Moving the generated stylesheet from `.astro/.prerender/` to the other drive raised `EXDEV`.
- **Resolution and evidence:** Build into a unique same-drive directory under `test-results/`, as Playwright's `info.outputPath()` does. The same fixture then built and loaded in Chromium. This is a preview setup constraint, not a model-page failure.

**Phase 7 review · 2026-12-20** · Windows, Node 24.24.0, working tree based on `cc2910b`. The checks below use synthetic records from `tests/fixtures/phase-7/` and isolated release directories. The production freeze remains pending [O03](./decisions.md#8-items-to-resolve).

### DB-049 — A trailing zero creates a weekly price change

**P7.1 · Verified · EC-34, EC-134 · [EV7-21](./evals.md#phase-7-review-checks)**

- **Reproduce:** Compare January 5 and 12 snapshots of `historyCatalog()`. Change only `alpha-paid`'s USD input price per million tokens from `0.25` to `0.250`.
- **Expected:** Equal decimal amounts in the same currency and unit leave history at “No changes yet”.
- **Observed:** Both catalogs validated. `compareSnapshots` reported `offer.inputPerMillion` as changed, just as it did for a real increase to `0.26`.
- **Cause and resolution:** `diffFields` compared serialized strings. It now shares the catalog's exact decimal comparator. The snapshot regression ignores trailing zeros on both components and detects increases to `0.26` and `0.25000000000000000001` without rounding.

### DB-050 — An omitted score is reported as a confirmed removal

**P7.1 · Verified · EC-35 · [EV7-22](./evals.md#phase-7-review-checks)**

- **Reproduce:** Drop `score-alpha` and its evidence from the second `historyCatalog()` week. Keep Alpha and its listings, with no withdrawal citation.
- **Expected:** Missing evidence alone cannot establish that a publisher withdrew a result.
- **Observed:** The second catalog validated. The comparison returned `removed:score:score-alpha` with only the old value citation.
- **Cause and resolution:** Only missing listings required confirmation. `comparePair` now checks the [withdrawal scope and observation window](./architecture.md#81-snapshots) for missing scores and models too. The snapshot regression reports nothing for absent or stale evidence, and one removal for a fresh `score:score-alpha` confirmation.

### DB-051 — An ended listing no longer references its confirmation

**P7.1–P7.2 · Verified · EC-35, EC-37 · [EV7-23](./evals.md#phase-7-review-checks)**

- **Reproduce:** Remove `beta-free` in week two. Vary the scope, field and observation time of the now-unreferenced `ended-beta-free` citation.
- **Expected:** Keep a permitted confirmation for history only. It must identify the exact listing, include `removed` and fall after the previous `asOf` through the new `asOf` inclusive.
- **Observed:** Wrong scope, wrong field and a citation at the previous cutoff yielded no change. The new cutoff produced one cited removal; one millisecond later failed validation.
- **Resolution and evidence:** `permittedFacts` retains standalone ending citations for history. The fixture check and `phase-7-snapshots.test.ts` confirmed the removal; the citation was absent from all six export files.

### DB-052 — A score observation ID can change or identify one of several runs

**P7.1 · Verified · EC-36 · [EV7-24](./evals.md#phase-7-review-checks)**

- **Reproduce:** Replace Alpha's sole score with a new observation ID under the same evaluation. Repeat with both IDs present in week two.
- **Expected:** Match a unique evaluation across ID changes. When either week has multiple runs, match only stable score IDs within that evaluation.
- **Observed:** The replacement yielded one change from 80 to 83. With both IDs present, `score-alpha` changed to 83 and the new 89-point observation appeared separately.
- **Resolution and evidence:** `ambiguousEvaluations` checks both weeks before indexing scores. The unique-ID Vitest case and the two-run fixture check produced the expected pairs.

### DB-053 — Frozen weeks can lose history rights without a current catalog

**P7.1 · Verified · EC-131 · [EV7-25](./evals.md#phase-7-review-checks)**

- **Reproduce:** Compare two `historyRightsCatalog()` snapshots without passing a catalog. Revoke one publisher's history permission in week two and change `control-free` to five messages.
- **Expected:** Record a permissions gap without revealing earlier restricted facts or announcing their removal. Keep the permitted change.
- **Observed:** Only `control-free` changed. The comparison contained a gap and none of the restricted fixture markers.
- **Resolution and evidence:** When the newer snapshot records a gap, `comparePair` checks earlier publishers against those retained in that snapshot. The frozen-week regression in `phase-7-snapshots.test.ts` passed.

### DB-054 — Permission to publish one output does not grant permission for another

**P7.1–P7.2 · Verified · EC-37, EC-131 · [EV7-26](./evals.md#phase-7-review-checks)**

- **Reproduce:** In `approvedCatalog(historyCatalog())`, deny `source-owner` history, export and public storage in separate runs through release validation.
- **Expected:** Filter history and downloads independently. A public-storage denial must still block the release.
- **Observed:** Each output-specific denial left three models, six listings and three scores in the permitted output and none in the denied output. Public-storage denial failed validation.
- **Resolution and evidence:** The fixture check confirmed that `filterPublicationRights` defers only history and export decisions to `permittedFacts`. `phase-7-command.test.ts` also accepts an export-denied source during strict review.

### DB-055 — Private nested fields and unused providers can accompany permitted rows

**P7.2 · Verified · EC-37 · [EV7-27](./evals.md#phase-7-review-checks)**

- **Reproduce:** Pass `restrictedExportsCatalog()` directly to `buildExports` with a marker in model `reviewNotes`, offer `rawResponse` and an unused provider's name.
- **Expected:** Export only approved fields and referenced providers. Record excluded evidence without copying private content.
- **Observed:** No download contained the marker. `catalog.json` omitted the unused provider and the manifest recorded the restricted evidence omission.
- **Resolution and evidence:** `src/build/exports.ts` selects fields separately for listings and offers and derives provider IDs from retained listings. The allowlist regression in `phase-7-exports.test.ts` passed.

### DB-056 — Matching release files can still contradict a frozen week

**P7.1, P7.3 · Verified · EC-133, EC-136 · [EV7-28](./evals.md#phase-7-review-checks)**

- **Reproduce:** Capture January 5, then change `alpha-paid` from `0.25` to `0.40` while keeping the same release ID in both input files. Retry with a new ID in both.
- **Expected:** Reject reuse of a frozen ID for different facts. Accept a separately identified correction without replacing the week.
- **Observed:** Strict validation and the snapshot command both rejected the reused ID. Both succeeded with the new ID, leaving one byte-identical snapshot.
- **Resolution and evidence:** The isolated CLI check exercised `readSnapshots`, which compares a stored snapshot with the catalog's history facts when their release IDs match.

### DB-057 — A release file without its catalog is an incomplete release

**P7.3 · Verified guard · EC-136 · [EV7-29](./evals.md#phase-7-review-checks)**

- **Reproduce:** Run validation in an empty `data/` directory, then add only `release.json` and retry validation and snapshot creation.
- **Expected:** Allow ordinary validation before either file exists. Require a catalog for strict review or once release metadata exists.
- **Observed:** Empty-directory validation exited 0 and strict validation exited 1. With metadata alone, ordinary validation and snapshot creation both exited 1 naming the missing catalog.
- **Resolution and evidence:** `scripts/validate.ts` and `loadReviewedRelease` distinguish missing launch data from an incomplete release. The isolated CLI check created no snapshot for either missing-catalog state.

### DB-058 — Fixture builds failed export verification once real data existed

**P7.3 · Verified · EC-136 · [EV7-12](./evals.md#phase-7-review-checks)**

- **Reproduce:** Run the browser suite after committing `data/catalog.json` while fixture previews substitute `production-catalog.ts`.
- **Expected:** Fixture builds use only their substituted catalog; production builds still verify generated downloads against the release inputs.
- **Observed:** The `astro:build:done` hook compared fixture downloads with the disk catalog and threw `Incorrect export: catalog.json`, failing 15 preview tests.
- **Resolution and evidence:** Fixture previews set `AMC_SKIP_EXPORT_VERIFY=1` for their build only ([preview.ts](../tests/fixtures/phase-5/preview.ts), [phase-5-expiry.spec.ts](../tests/e2e/phase-5-expiry.spec.ts)); the production build still runs the comparison. `npm run test:e2e` passed 35 tests on 2026-12-24.

### DB-059 — Empty preview built the committed catalog instead of the pre-data state

**P7.3 · Verified · EC-136, EV5-06**

- **Reproduce:** Run EV5-06 after committing `data/catalog.json`.
- **Expected:** `emptyPreview` renders the dated pre-data Home with no `<time>` elements and the pending notice.
- **Observed:** The pre-data assertion failed with 15 snapshot time elements because the default build read the committed catalog.
- **Resolution and evidence:** `emptyPreview` substitutes an absent-catalog module. EV5-06 and the production-shell pending checks pass with JavaScript enabled and disabled; `npm run test:e2e` passed 35 tests on 2026-12-24.

### DB-060 — Concurrent fixture builds raced in the shared Astro Vite cache

**P8.1 · Verified · [EV8-12](./evals.md#phase-8--release-verification-deployment-and-recovery)**

- **Reproduce:** Run `npm run test:e2e` with 7 workers while several fixture previews (`homePreview`, `emptyPreview`, the Phase 5 expiry build) build concurrently and a production `data/catalog.json` exists.
- **Expected:** Each fixture build writes only to its own output and cache directories; concurrent builds cannot corrupt the shared project cache; every test runs or passes normally.
- **Observed:** One worker failed in `beforeAll` after 1 ms with `ENOENT: rename 'D:\ai-model-chooser\node_modules\.astro\vite-sync\deps' -> '...\deps_temp_...'`; the test and three following tests in that describe block did not run (1 failed, 31 passed).
- **Cause and resolution:** Astro's build-time sync server uses `<cacheDir>/vite-sync`; concurrent builds in the same project shared `node_modules/.astro/vite-sync`. Each fixture build now receives a unique `cacheDir` (`<outDir>-astro-cache`) in [preview.ts](../tests/fixtures/phase-5/preview.ts) and [phase-5-expiry.spec.ts](../tests/e2e/phase-5-expiry.spec.ts).
- **Evidence:** A full `npm run test:e2e` run after the change passed 35 tests with no cache errors; the production build still uses the project default cache.

### DB-061 — Reduced-motion preference had no stylesheet fallback

**P8.1 · Fixed · EC-139 · [EV8-13](./evals.md#phase-8--release-verification-deployment-and-recovery)**

- **Reproduce:** Run the EV8-01 acceptance review with `prefers-reduced-motion: reduce` and inspect the shared stylesheet.
- **Expected:** Non-essential animation, transitions and smooth scrolling are disabled or effectively removed under reduced motion while focus, keyboard use and announcements stay usable.
- **Observed:** `src/styles/global.css` defined color tokens and focus-visible styles but no `prefers-reduced-motion` rule, so any added transition, animation or smooth scroll would ignore the visitor's preference.
- **Resolution and evidence:** Added a global `@media (prefers-reduced-motion: reduce)` rule forcing near-zero animation and transition durations, one iteration and `scroll-behavior: auto`. The app currently defines no animations or transitions, so this is a guard for future motion; EV8-13 covers the acceptance check.

### DB-062 — Snapshot acceptance locator also matched offer check dates

**P8.1 · Fixed · [EV8-14](./evals.md#phase-8--release-verification-deployment-and-recovery)**

- **Reproduce:** On no-JavaScript Home, count every `section[data-results] time[datetime="<release.asOf>"]` for a release whose listings have `verifiedAt` equal to `release.asOf`, beside the empty launch release.
- **Expected:** Snapshot acceptance counts only the 15 dated-snapshot timestamps on result-count lines; offer verification and cutoff dates stay inside their own cards and are not counted as snapshot labels.
- **Observed:** While writing the EV8-11 production acceptance test, counting all `time` elements in each result section would include offer card dates tuned to `asOf` once real models replace the empty launch catalog, producing false failures.
- **Resolution and evidence:** [phase-8-release.spec.ts](../tests/e2e/phase-8-release.spec.ts) scopes the snapshot selector to `section[data-results] p:has([data-count]) > time[datetime="<asOf>"]`, which matches the 15 server-rendered snapshot lines in the current build regardless of listing dates.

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
