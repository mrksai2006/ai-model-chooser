import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// Eval-first contract for Phase 8 (EV8-03, EV8-07, EV8-08, EV8-10):
// - .github/workflows/ci.yml runs read-only pull-request checks with no secrets
//   and no deployment actions.
// - .github/workflows/deploy.yml runs only on approved main pushes, builds and
//   tests once on the pinned Node.js version, passes the tested dist/ artifact
//   to a separate deployment job that alone holds pages: write and id-token: write.
// - The site ships no service worker or persistent offline cache.

const WORKFLOW_DIR = resolve('.github/workflows');
const PROVIDER_SECRETS = /secrets\.|OPENROUTER_API_KEY|HF_TOKEN|HUGGINGFACE_API_KEY/;
const READ_ONLY_PERMISSIONS = /^permissions:\s*\n\s+contents:\s*read\s*$/m;
const ANY_WRITE_PERMISSION = /\b(contents|actions|pages|id-token|packages|pull-requests|issues):\s*write\b/;
const NON_PAGES_WRITE_PERMISSION = /\b(contents|actions|packages|pull-requests|issues):\s*write\b/;
const OFFLINE_CACHE_PATTERN = /navigator\.serviceWorker|serviceWorker\.register|caches\.open\(|workbox/i;
const REQUIRED_COMMANDS = [
  'npm ci',
  'npm run check',
  'npm run validate -- --require-catalog',
  'npm run test:unit',
  'npm run build',
  'npm run test:e2e',
] as const;

interface Workflow {
  name: string;
  text: string;
}

function workflowEntries(): Workflow[] {
  if (!existsSync(WORKFLOW_DIR)) return [];
  return readdirSync(WORKFLOW_DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => ({ name, text: readFileSync(join(WORKFLOW_DIR, name), 'utf8') }));
}

function findWorkflow(matches: (text: string) => boolean, description: string): string {
  const workflow = workflowEntries().find(({ text }) => matches(text));
  expect(workflow, description).toBeDefined();
  return workflow!.text;
}

function expectRequiredCommands(text: string): void {
  for (const command of REQUIRED_COMMANDS) expect(text).toContain(command);
}

/** Return one two-space-indented job block from the `jobs:` mapping. */
function jobBlock(text: string, name: string): string {
  const lines = text.split(/\r?\n/);
  const jobsIndex = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  if (jobsIndex === -1) return '';
  const start = lines.findIndex(
    (line, index) => index > jobsIndex && new RegExp(`^ {2}${name}:\\s*$`).test(line),
  );
  if (start === -1) return '';
  const block = [lines[start]!];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(line)) break;
    if (line.trim() !== '' && !/^\s/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

function offlineCacheOffenders(): string[] {
  return ['src', 'public'].flatMap(filesUnder)
    .filter((path) => /\.(ts|astro|js|mjs|css|html|json|svg)$/i.test(path))
    .filter((path) => OFFLINE_CACHE_PATTERN.test(readFileSync(path, 'utf8')));
}

describe('Phase 8 — release verification and deployment', () => {
  it('EV8-07: workflows exist and never receive provider secrets', () => {
    const workflows = workflowEntries();
    expect(workflows.length, 'Phase 8 requires workflow files under .github/workflows')
      .toBeGreaterThan(0);
    for (const { name, text } of workflows) {
      expect(text, name).not.toMatch(PROVIDER_SECRETS);
    }
  });

  it('EV8-07: pull-request checks are read-only and cannot deploy', () => {
    const text = findWorkflow(
      (workflow) => /^\s*pull_request:/m.test(workflow),
      'a pull_request workflow is required',
    );

    expect(text).toMatch(READ_ONLY_PERMISSIONS);
    expect(text).not.toMatch(ANY_WRITE_PERMISSION);
    expect(text).toContain('persist-credentials: false');
    expectRequiredCommands(text);
    expect(text).not.toContain('actions/deploy-pages');
    expect(text).not.toContain('actions/upload-pages-artifact');
  });

  it('EV8-03/08: main deployment builds and tests once, then scopes Pages writes to the deploy job', () => {
    const text = findWorkflow(
      (workflow) => workflow.includes('actions/deploy-pages') && /^\s+push:/m.test(workflow),
      'a deployment workflow using actions/deploy-pages is required',
    );

    // Only approved main pushes, serialized so the newest run wins.
    expect(text).toMatch(/^on:[\s\S]*?push:/m);
    expect(text).toMatch(/branches:[\s\S]{0,80}?main/);
    expect(text).not.toMatch(/^\s*pull_request:/m);
    expect(text).toMatch(/^concurrency:/m);
    expect(text).not.toMatch(/cancel-in-progress:\s*true/);
    expect(text).toMatch(READ_ONLY_PERMISSIONS);

    const build = jobBlock(text, 'build');
    const deployJob = jobBlock(text, 'deploy');
    expect(build, 'deploy workflow requires a build job').not.toBe('');
    expect(deployJob, 'deploy workflow requires a deploy job').not.toBe('');

    const nvmrc = readFileSync('.nvmrc', 'utf8').trim();
    expect(build).toMatch(
      new RegExp(`node-version-file:\\s*['"]?\\.nvmrc|node-version:\\s*['"]?${nvmrc.replaceAll('.', '\\.')}`),
    );
    expectRequiredCommands(build);
    expect(build).toContain('persist-credentials: false');
    expect(build).toContain('actions/upload-artifact');
    expect(build).toMatch(/path:\s*['"]?dist\/?['"]?/);
    expect(build).not.toMatch(ANY_WRITE_PERMISSION);

    // The tested dist/ is handed over without rebuilding or retesting.
    expect((text.match(/npm run build/g) ?? [])).toHaveLength(1);
    expect(deployJob).not.toContain('npm ci');
    expect(deployJob).not.toContain('npm run build');
    expect(deployJob).not.toContain('npm run test:unit');
    expect(deployJob).not.toContain('npm run test:e2e');
    expect(deployJob).toMatch(/needs:[\s\S]{0,80}?build/);
    expect(deployJob).toContain('actions/download-artifact');
    expect(deployJob).toContain('actions/upload-pages-artifact');
    expect(deployJob).toContain('actions/deploy-pages');
    expect(deployJob).toMatch(/pages:\s*write/);
    expect(deployJob).toMatch(/id-token:\s*write/);
    expect(deployJob).not.toMatch(NON_PAGES_WRITE_PERMISSION);
    expect(deployJob).toMatch(/environment:/);
    expect(deployJob).toMatch(/name:\s*['"]?github-pages['"]?/);
  });

  it('EV8-10: the site ships no service worker or persistent offline cache', () => {
    expect(offlineCacheOffenders()).toEqual([]);
    expect(existsSync(resolve('public/sw.js'))).toBe(false);
  });

  it('EV9-01: weekly refresh fetches public sources, tests, then deploys the tested artifact', () => {
    const text = findWorkflow(
      (workflow) => /^\s*schedule:/m.test(workflow) && workflow.includes('scripts/refresh-catalog.ts'),
      'a scheduled catalog refresh workflow is required',
    );

    expect(text).toMatch(/^\s*schedule:/m);
    expect(text).toContain('workflow_dispatch:');
    expect(text).toMatch(/^concurrency:/m);
    expect(text).not.toMatch(/cancel-in-progress:\s*true/);
    expect(text).toMatch(READ_ONLY_PERMISSIONS);

    const refresh = jobBlock(text, 'refresh');
    const deployJob = jobBlock(text, 'deploy');
    expect(refresh, 'refresh workflow requires a refresh job').not.toBe('');
    expect(deployJob, 'refresh workflow requires a deploy job').not.toBe('');

    expect(refresh).toContain('scripts/refresh-catalog.ts');
    expect(refresh).toContain('actions/upload-artifact');
    expect(refresh).toMatch(/contents:\s*write/);
    expect(refresh).not.toMatch(/\b(pages|id-token):\s*write\b/);
    expect(refresh).toContain('git commit');
    expect(deployJob).toMatch(/needs:[\s\S]{0,80}?refresh/);
    expect(deployJob).toContain('actions/download-artifact');
    expect(deployJob).toContain('actions/upload-pages-artifact');
    expect(deployJob).toContain('actions/deploy-pages');
    expect(deployJob).toMatch(/pages:\s*write/);
    expect(deployJob).toMatch(/id-token:\s*write/);
    expect(deployJob).not.toMatch(NON_PAGES_WRITE_PERMISSION);
    expect(deployJob).not.toContain('npm ci');
    expect(deployJob).not.toContain('npm run build');
  });
});
