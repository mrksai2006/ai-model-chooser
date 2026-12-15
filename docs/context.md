# CONTEXT — AI Model Chooser

## 1. What we are building
A 100% free website that answers one question in 5 seconds:
**"Which AI model should I use for my task — free, open, or paid?"**

Decision-first site (not another leaderboard dump):
pick a use case -> see the best options with real benchmark data, price, and sources.

## 2. Why
- Too many AI models and too many benchmark sites spread everywhere.
- Existing sites are leaderboard-first and developer-focused.
- Normal users cannot quickly tell which model is best for THEIR task, and which option is free.

## 3. Who it is for
- For everyone: students, job seekers, developers, and general users.
- Website language: any language (English primary; Telugu/Hindi can be added later).
- Works on all devices: mobile, tablet, desktop (fully responsive).
- No login, no signup, no paywall — fully free for everyone.

## 4. Hard rule: ZERO COST (no money at any stage)
No money should be spent — not to build, not to launch, not to run.
- Hosting: Vercel / Cloudflare Pages / GitHub Pages free tier.
- Data: OpenRouter Models API (free, no key), OpenRouter Benchmarks API (free key),
  Hugging Face API (free), public pages with manual curation.
- Domain: free subdomain (*.vercel.app / *.pages.dev / *.github.io).
  Paid custom domain is optional and never required.
- Storage/DB: JSON files in a free GitHub repo (no paid database).
- Tools/libraries/design: open-source / free only.
- No paid AI APIs are needed to build this site.
- No login, no signup, no paywall — every feature is free for every user.
- Rule: if something needs money -> find a free alternative or skip it.

## 5. MVP scope (3 core pages)
1. Home — use-case cards (Writing/Resume, Coding, Reasoning/Study, Chat, Vision)
   -> top 3 picks (Free / Open / Paid options).
   -> Free first (see §12). If fewer than 3 verified, rated models qualify, show only those and explain why.
2. Models list — search, filters, sort.
3. Model page — listings (provider, price, free/paid), scores with source +
   benchmark + variant + date, capabilities, privacy, alternatives, last updated.
Extras: About/Methodology, Disclaimer, "Report wrong data" link, JSON/CSV export.

## 6. Taxonomy (locked)
- Main tabs (overlapping views, not exclusive buckets): Free / Open / Paid
- Badges:
  - FREE -> sub: Always-free / Free with rate limits / Free tier
  - OPEN -> license (Commercial OK / Restricted / Non-commercial) + self-host difficulty (Easy/Medium/Hard)
  - PAID -> price per 1M input/output tokens, price last-checked date
  - RATED / UNRATED
  - Active / Beta / Deprecated / Retiring (expiration date)
- Use-case tags (multi): Writing/Resume, Coding, Reasoning/Study, Chat, Vision
- Capability filters: Reasoning, Tool-calling, Structured output, Vision, Long context (200k+), Self-host
- Privacy: Cloud / Self-host; Trains on data? Yes / No / Unknown
- Free provider sub-tags: via OpenCode, via OpenRouter, via NVIDIA, via Google AI Studio, other
- Excluded (phase 2): media models (image, music, speech-to-text, TTS, detectors, embeddings)
- Routers/aliases excluded or resolved (e.g. openrouter/auto, openrouter/free, openrouter/fusion, ~latest)

## 7. Data rules
- Model -> Listings are separate. One model page, many providers.
  (Same model can be Free on NVIDIA, Paid on OpenRouter.)
- Every score stores: source, benchmark, score, variant/effort, date,
  type (independent / self-reported), source link.
- Missing data = "—" (never 0). Unrated models are never ranked.
- Score always shows variant (e.g. "41 (Max)").
- Free status has a verified date; expiry date shown if known.
- Different benchmark formats (index, Elo, %) are never merged into one raw number.
- Use-case score = documented weighted formula, no double counting the same eval.
- Every recommendation shows a "Why" breakdown.
  Also show where to use it (web chat / coding tool / API / local), the main limit, and a link or setup steps.
- Weekly snapshots -> price/score/free changes -> "New/Changed this week" feed.
- The history/feed starts after 2+ weekly snapshots (empty at launch, shows "No changes yet").

## 8. Non-goals (phase 2+)
Community voting, alerts/notifications, accounts/login, media AI section,
advanced comparisons, native mobile app, paid features.

## 9. Principles
- Decision-first, not leaderboard-first.
- Honest: no fake precision, no guessing stealth models, label proxies clearly.
- Privacy: no login, no personal data collected; warn users not to paste PII into free cloud models.
- Attribution: link every source; state "not affiliated with AA / LMArena / OpenRouter / vendors".
- Respect robots.txt and ToS, rate limits, no wholesale republishing.
- Spec-driven workflow (docs/ folder):
  context.md -> problemStatement.md -> architecture.md -> implementationPlan.md ->
  conventions.md -> edgecases.md -> evals.md -> decisions.md.
  Spec -> prompt -> AI executes -> review -> test -> commit.
  New phase = new chat/session. Docs hold project history (not chat history).

## 10. Risks / assumptions
- Benchmark score != resume performance; use-case scores are weighted proxies.
- Free offers change/expire -> always show verified date.
- Scraping may break / ToS may restrict -> fallback is manual curation (CSV).
- AA and LMArena have no official free API -> launch with manual top-25.
  **Correction (AA):** AA has a [free API](https://artificialanalysis.ai/documentation), but [§2.5](https://artificialanalysiscdn.com/legal/ProDataPlatformTerms.pdf) requires written permission for model-selection guidance. Check reuse rights before including or exporting data, even if collected manually.
- Stealth/codename models stay Unrated (e.g. big-pickle, iceman-free, tidepool-alpha, subq-savant).

## 11. Decisions (confirmed by user)
- Name: AI Model Chooser
- Audience: everyone (students, job seekers, developers, general users)
- Language: any language (English primary)
- Devices: works on all devices — mobile, tablet, desktop
- Access: full free, no login, no signup, no paywall
- Workflow: spec-driven mindset — write spec first, approve, then build in small tasks.
  AI builds, user reviews/approves.
- Timeline: build fast — target ~1 week for a small working MVP (then improve).
  This is a target only; phases may be split into smaller phases if needed (90-minute rule).
- Launch data: manual curated top-25 models + OpenRouter/HF APIs (fast & safe); automatic updates later (phase 2).
- Stack: Astro + TypeScript + Tailwind + static JSON on GitHub Pages (all free)

## 12. Success criteria
- User clicks a use case -> sees top 3 free picks within 5 seconds.
- Every number has source + date.
- Zero cost to build and host.
- Full free with no login — every feature open to everyone.
- Works well on all devices (mobile, tablet, desktop).
