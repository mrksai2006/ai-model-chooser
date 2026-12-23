# AI Model Chooser

Static Astro site for the GitHub Pages path `/ai-model-chooser/`. The Home and Models
pages use local assets and need no provider keys.

## Local setup

Use Node.js 24.24.0 LTS (pinned in `.nvmrc`) and its bundled npm.

```sh
npm ci
npx playwright install --only-shell chromium
npm run dev
```

Open [the local site](http://localhost:4321/ai-model-chooser/). Stop the dev server
before running the browser tests, which use the same port.

## Check the static build

```sh
npm run check
npm run test:unit
npm run build
npm run test:e2e
```

Playwright starts and stops a static preview of `dist/`. To inspect that build manually,
run `npm run preview` and open the same local URL.

Keep local environment variables in `.env.local`, raw inputs in `data/raw/`, and private
review notes in `private/`. These paths are ignored by Git. Everything in `public/` is
served as-is.

## Deploy and recover

GitHub Actions runs read-only checks on pull requests and deploys the tested `dist/`
artifact from `main` to GitHub Pages. Enable **Settings → Pages → Source: GitHub Actions**
once, then follow the release record, live smoke test, and correction/recovery steps in
[docs/release.md](docs/release.md).
