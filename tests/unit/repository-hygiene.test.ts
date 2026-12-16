import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, it } from 'vitest';

const markers = ['.env.local', 'data/raw/probe.json', 'private/probe.md', 'dist/probe.html'];

function git(cwd: string, ...args: string[]): string[] {
  // A parent Git hook can export paths pointing back to the developer's index.
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  // Global ignore patterns must not mask omissions in the project's .gitignore.
  const options = ['-c', 'core.excludesFile=', '-c', 'core.autocrlf=false'];
  const output = execFileSync('git', [...options, ...args], { cwd, env, encoding: 'utf8' });
  return output.split(/\r?\n/).filter(Boolean);
}

function trackedButIgnored(cwd: string): string[] {
  return git(cwd, 'ls-files', '--cached', '--ignored', '--exclude-per-directory=.gitignore');
}

it('EV1-02, EV1-06: ignores disposable files but detects a force-added private note', () => {
  const repo = mkdtempSync(join(tmpdir(), 'chooser-git-'));
  try {
    git(repo, 'init', '--quiet');
    copyFileSync('.gitignore', join(repo, '.gitignore'));
    for (const marker of markers) {
      const path = join(repo, marker);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, 'synthetic marker\n');
    }

    expect(git(repo, 'check-ignore', '--', ...markers)).toEqual(markers);
    git(repo, 'add', '--all');
    expect(git(repo, 'ls-files')).toEqual(['.gitignore']);
    expect(trackedButIgnored(repo)).toEqual([]);

    const note = 'private/probe.md';
    git(repo, 'add', '--force', '--', note);
    expect(git(repo, 'check-ignore', '--no-index', '--', note)).toEqual([note]);
    expect(trackedButIgnored(repo)).toEqual([note]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

it('EV1-06: the project tracks the lockfile and no ignored files', () => {
  expect(git(process.cwd(), 'ls-files', '--', 'package-lock.json')).toEqual(['package-lock.json']);
  expect(trackedButIgnored(process.cwd())).toEqual([]);
});
