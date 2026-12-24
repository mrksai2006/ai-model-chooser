# RELEASE, DEPLOYMENT, AND RECOVERY — AI Model Chooser

**Scope:** Phase 8 (P8.1–P8.4) · **Target URL:** `https://mrksai2006.github.io/ai-model-chooser/`

Use [evals.md](./evals.md#phase-8--release-verification-deployment-and-recovery) for the acceptance checks and [decisions.md](./decisions.md) for policy decisions.

## 1. Release record

Update this table for every published release or correction.

| Item | Current value |
| --- | --- |
| Release ID | `auto-2026-12-24T03-01-10-102Z` (291 models, 382 listings: 24 free, 10 open self-host; recipes/scores pending) |
| UTC `asOf` | `2026-12-24T03:01:10.102Z` |
| Schema / methodology | `1.2.0` / `1.0.0` |
| Weekly snapshots | `2026-12-21` (empty launch snapshot; `/changes/` shows “No changes yet”) |
| Frozen release commit | `31b425e` (empty launch catalog, release metadata, snapshot); data refreshed locally from OpenRouter and Hugging Face |
| Local verification | `npm run check` 0 errors/0 hints; `validate -- --require-catalog` passed (291 models, 382 listings); 244 unit tests passed; 299-page build with six verified export files; 37 browser tests passed |
| Open gaps | O03 benchmark scores and task recipes (Home shows the explained no-recipe gap); O04 enable Pages and publish; live smoke test, manual accessibility review, and recovery rehearsal pending |
| Next review date | 2026-12-30 (weekly policy review; automatic refresh also runs Mondays at 06:00 UTC) |

## 2. Automated verification and deployment (P8.2)

- `.github/workflows/ci.yml` runs on pull requests and manual dispatch with top-level `contents: read`, no secrets, `persist-credentials: false`, and the pinned Node.js version from `.nvmrc`. It runs `npm ci`, Playwright Chromium installation, `npm run check`, `npm run validate -- --require-catalog`, `npm run test:unit`, `npm run build`, and `npm run test:e2e`.
- `.github/workflows/deploy.yml` runs only on `push` to `main` (and manual dispatch), serialized with `concurrency: pages`. Its `build` job runs the same checks once on the pinned Node.js version and uploads `dist/` as the `tested-dist` artifact. Its `deploy` job needs `build`, downloads that exact artifact without rebuilding, and is the only job with `pages: write` and `id-token: write` plus the `github-pages` environment.
- Pull-request checks never run the deploy job. A failed check or failed build prevents deployment because `deploy` needs `build`; the previous Pages deployment stays live.
- No provider credentials are used by builds or deployment.

**One-time GitHub setup (P8.3):**

1. Confirm the repository is public and `git push origin main` is complete.
2. Open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions** (O04).
3. Watch the **Deploy** workflow complete. It must run on the tested `dist/` artifact without provider keys.
4. Open `https://mrksai2006.github.io/ai-model-chooser/` in a fresh browser and confirm the release ID from section 1 appears.

## 3. Live smoke test (P8.3)

Run from a fresh browser without signing in, paying, or providing keys:

- Open a task fragment such as `/ai-model-chooser/#coding-free`; the selected view opens and shows picks or the explained shortfall within 5 seconds with no selection-time network requests.
- Open a model deep link from the catalog; verify its listings, citations, alternatives, and “Report wrong data” link (`mailto:` subject `Data correction: <Model Name>`, two body lines, copyable fallback).
- Follow a citation to its intended source and download each file from `/exports/`; all six links resolve under the project base and `manifest.json` matches the displayed release ID.
- Disable JavaScript: pages show the dated snapshot, verification and cutoff dates, working anchor navigation, and downloads.
- Confirm the public release ID matches the tested artifact.

Record the release ID, commit, results, open gaps, and next review date in section 1 before closing Phase 8.

## 4. Recovery procedure (P8.4)

### Failed checks or broken deployment

1. Do not bypass the workflow or grant broader permissions.
2. Fix the input or code and rerun `npm run check && npm run validate -- --require-catalog && npm run test:unit && npm run build && npm run test:e2e` locally or in CI.
3. A failed `build` job prevents `deploy` from running; the previous Pages deployment remains available. Resume only from a passing run on `main`.

### Early offer withdrawal or factual correction (between weekly reviews)

1. Edit the affected reviewed facts in `data/catalog.json`. Recheck current source permissions first; when a source withdraws permission, remove its facts and derived values rather than restoring them.
2. Bump `releaseId` and `asOf` in `data/catalog.json` and `data/release.json`; keep `schemaVersion`, `methodologyVersion`, and `recipeVersions` matching the frozen recipes.
3. Run `npm run validate -- --require-catalog`. Fix every diagnostic before continuing.
4. Run `npm run test:unit && npm run build && npm run test:e2e`.
5. Do not edit or delete existing snapshots in `data/snapshots/`. A correction in the same UTC week does not create another snapshot; the next distinct week captures the corrected facts. Never edit a flagged snapshot to force a change.
6. Commit to `main`; the Deploy workflow publishes the tested artifact. Run the live smoke test and record the new release ID and verification results in section 1.

### Rollback and source withdrawal

1. Never restore withdrawn data through rollback. Start from the last permitted facts and omit every withdrawn or expired record.
2. Create a new `releaseId` and rebuild through the same validation, test, and deployment workflow.
3. Keep every existing weekly snapshot byte-identical. Recheck permissions for public storage, display, ranking, history, and export before rebuilding.

### Weekly review

Recheck free offers within 14 days, token prices within 30 days, and self-host/license claims within 90 days. Import locally, review the diff and 15-view coverage report, validate, run `npm run snapshot` at most once for the reviewed UTC week, rebuild and test, then publish through `main` and update section 1.

## 5. Automatic weekly refresh (D37)

`.github/workflows/refresh.yml` runs every Monday at 06:00 UTC (and on manual dispatch). It runs `scripts/refresh-catalog.ts`, which fetches keyless public metadata from OpenRouter Models and Hugging Face, rebuilds `data/catalog.json` and `data/release.json` with a new `auto-<timestamp>` release ID, validates, runs unit and browser tests, creates the weekly snapshot when a new UTC week begins, commits the refreshed data to `main`, and deploys the tested artifact. The deployment job is the only job with `pages: write` and `id-token: write`; credentials are not used for provider APIs.

Limits of this first automatic version: benchmark scores and task recipes from LiveBench are not yet wired, so new models are Unrated until a permitted benchmark mapping is added; free limits, privacy/training policy and signup flags from OpenRouter are conservative (`unknown` where unverified); Artificial Analysis and LMArena remain excluded; OpenRouter Benchmarks needs a key and stays manual under D17.
