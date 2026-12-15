# PROBLEM STATEMENT — AI Model Chooser

**Status:** Draft for review · **Source:** [Project context](./context.md)

## 1. The problem

**“Which AI model should I use for my task — free, open, or paid?”**

People start with a task. Most leaderboards start with model names and scores. To make a choice, users have to work out which benchmarks matter, find a provider that offers the model, and check the price, limits, and privacy terms. Those details are spread across sites and can change independently.

Consider a job seeker who wants help editing a resume. A high writing score tells them little about whether they can use the model in a free web chat today. A paid API listing may be the first result they find, even when another provider offers free access. They could pay unnecessarily, give up, or share personal information without understanding how the provider uses it.

**The goal:** Within 5 seconds of selecting a task, users should see up to three verified, rated free picks and understand where to try them. They should be able to explore open and paid options just as easily.

## 2. Who needs an answer?

| User | Use case | Decision they need to make |
| --- | --- | --- |
| Job seeker | Writing/Resume | Which free chat can help me revise a resume, and what personal details should I remove first? |
| Developer | Coding | Which model works in my coding tool, and can I run it locally under its license? |
| Student | Reasoning/Study | Which free model can help explain a difficult problem, and what usage limits apply? |
| General user | Chat | Where can I start an everyday conversation for free? |
| Student or professional | Vision | Which model can interpret a chart I upload, and where can I use that capability? |

## 3. What makes a recommendation useful?

Each pick must answer four questions in plain language:

1. **Why this model?** Explain which results support the recommendation and how they relate to the task. Label estimates clearly: a writing benchmark is only a proxy for resume quality.
2. **What will it cost?** Show the provider, free tier or rate limit, verification date, and any known expiry. For paid APIs, show separate input and output prices per million tokens and when they were checked.
3. **Where can I use it?** Identify web chat, coding tool, API, or local access. Give a link or setup steps and state the main limitation. For open models, explain license restrictions and self-hosting difficulty.
4. **What happens to my data?** Distinguish cloud from self-hosted use. Show whether the provider trains on user data (Yes / No / Unknown) and warn users to remove personal information before using free cloud models.

**Free, Open, and Paid overlap.** A single model can have open weights, a free listing with one provider, and a paid listing with another. Keep one model page with separate provider listings. Count the model once per shortlist.

## 4. MVP scope

- **Home:** Start with the five use cases above. Show Free first, with Open and Paid views available.
- **Models list:** Let users search, filter, and sort the catalog using the [agreed taxonomy](./context.md#6-taxonomy-locked).
- **Model page:** Show provider listings, capabilities, privacy, benchmark evidence, alternatives, and the last update date.
- **Supporting features:** Publish the methodology and disclaimer, provide a way to report incorrect data, and offer JSON/CSV exports where reuse is permitted. Show “No changes yet” until two weekly snapshots can be compared.

Launch with a manually curated set of 25 models, supported by free OpenRouter and Hugging Face data. Defer automatic updates, community voting, alerts, advanced comparisons, native apps, and media models. Vision covers understanding images; image generation is outside the MVP.

## 5. Evidence and trust

- Link every reported number to a source and date. For scores, include the benchmark, variant or effort level, and whether the result is independent or self-reported.
- Document the weights for each task. Keep raw percentages, Elo ratings, and indices distinct, and count each evaluation only once.
- Display missing values as “—”. Keep unrated models, including unidentified codenames, out of rankings. Resolve or exclude aliases and routers.
- Check reuse rights before using or exporting data, including manually collected results. Artificial Analysis offers a free API, but [§2.5 of its terms](https://artificialanalysiscdn.com/legal/ProDataPlatformTerms.pdf) requires written permission for model-selection guidance.

## 6. How we will know the MVP works

| Check | Passing result |
| --- | --- |
| Time to results | For each use case, the top three distinct qualifying free models appear within 5 seconds of selection when at least three qualify. |
| Limited coverage | With zero, one, or two qualifying free models, the site shows only those available and explains the shortfall within the same 5 seconds. |
| Actionable results | A user can identify why each model was picked, its main limit, and how to start using it directly from the recommendation. |
| Verifiable evidence | A user can trace every displayed score, price, and free-access claim to its source and check date. |
| Access and privacy | Every feature works without signup, login, a paywall, or collection of personal data. Paid listings describe third-party costs only. |
| Device coverage | Users can choose a task, browse models, and inspect a listing on mobile, tablet, and desktop. English is the primary launch language. |
| Project cost | Building, launching, and running the site costs $0. Any component that requires payment must be replaced with a free alternative or omitted. |
