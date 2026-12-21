import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { approvedCatalog, historyCatalog, P7_WEEK1_MIDWEEK, P7_WEEK2 } from '../fixtures/phase-7/catalog.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'chooser-week-'));
  mkdirSync(join(root, 'data'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function command(timezone = 'America/Los_Angeles') {
  return spawnSync(process.execPath, [resolve('scripts/snapshot.ts')], {
    cwd: root, env: { ...process.env, TZ: timezone }, encoding: 'utf8',
  });
}

function writeInputs(catalog = approvedCatalog(historyCatalog()), metadata = catalog.release) {
  writeFileSync(join(root, 'data/catalog.json'), JSON.stringify(catalog));
  writeFileSync(join(root, 'data/release.json'), JSON.stringify(metadata));
}

function validate(strict = true) {
  const args = strict ? ['--require-catalog'] : [];
  return spawnSync(process.execPath, [resolve('scripts/validate.ts'), ...args], {
    cwd: root, encoding: 'utf8',
  });
}

test('EV7-29: orphan metadata cannot pass as an empty pre-data site', () => {
  expect(validate(false).status).toBe(0);
  const strict = validate();
  writeFileSync(join(root, 'data/release.json'), JSON.stringify(approvedCatalog(historyCatalog()).release));
  for (const result of [strict, validate(false), command()]) {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('catalog.json');
  }
  expect(readdirSync(join(root, 'data'))).toEqual(['release.json']);
}, 15000);

test('EV7-28: frozen facts require a new release ID even if metadata agrees', () => {
  const catalog = approvedCatalog(historyCatalog());
  writeInputs(catalog);
  expect(command().status).toBe(0);
  const directory = join(root, 'data/snapshots');
  const path = join(directory, '2026-01-05.json');
  const original = readFileSync(path);
  const listing = catalog.listings.find(item => item.id === 'alpha-paid');
  if (!listing) throw new Error('Missing alpha-paid fixture');
  listing.offer.inputPerMillion = '0.40';
  writeInputs(catalog);
  for (const result of [validate(), command()]) {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('2026-01-05.json');
    expect(result.stderr).toContain('new releaseId');
  }
  catalog.release.releaseId = 'corrected';
  writeInputs(catalog);
  expect(validate().status).toBe(0);
  expect(command().status).toBe(0);
  expect(readdirSync(directory)).toEqual(['2026-01-05.json']);
  expect(readFileSync(path)).toEqual(original);
}, 15000);

test('EV7-08: delayed and repeated CLI runs preserve UTC weeks across local midnight', () => {
  const directory = join(root, 'data/snapshots');
  for (const [asOf, week] of [
    ['2026-01-11T23:59:59.999Z', '2026-01-05'],
    ['2026-01-12T00:00:00.000Z', '2026-01-12'],
  ]) {
    writeInputs(approvedCatalog(historyCatalog(asOf, `release-${week}`)));
    const path = join(directory, `${week}.json`);
    const initial = command('Asia/Kolkata');
    expect(initial.status, initial.stderr).toBe(0);
    const original = readFileSync(path, 'utf8');
    expect(JSON.parse(original).week).toBe(`${week}T00:00:00.000Z`);
    expect(command('America/Los_Angeles').status).toBe(0);
    expect(readFileSync(path, 'utf8')).toBe(original);
  }
  expect(readdirSync(directory).sort()).toEqual(['2026-01-05.json', '2026-01-12.json']);
}, 15000);

test('EV7-11: a publication failure leaves no partial week or overwritten snapshot', () => {
  writeInputs();
  expect(command().status).toBe(0);
  const directory = join(root, 'data/snapshots');
  const original = readFileSync(join(directory, '2026-01-05.json'));
  writeInputs(approvedCatalog(historyCatalog(P7_WEEK2, 'second')));
  // Fail after the temp file is flushed but before it becomes visible as a week.
  const preload = join(root, 'interrupt.cjs');
  writeFileSync(preload, `require('node:fs').linkSync = () => { throw Error('interrupted'); };
    require('node:module').syncBuiltinESMExports();`);
  const failed = spawnSync(process.execPath, ['--require', preload, resolve('scripts/snapshot.ts')], {
    cwd: root, encoding: 'utf8',
  });
  expect(failed.status).toBe(1);
  expect(failed.stderr).toContain('interrupted');
  expect(readdirSync(directory)).toEqual(['2026-01-05.json']);
  expect(readFileSync(join(directory, '2026-01-05.json'))).toEqual(original);
});

test('EV7-12: release validation checks metadata and stored weeks without writing a snapshot', () => {
  const catalog = approvedCatalog(historyCatalog());
  writeInputs(catalog, { ...catalog.release, methodologyVersion: 'different' });
  const mismatch = validate();
  expect(mismatch.status).toBe(1);
  expect(mismatch.stderr).toContain('methodologyVersion');
  catalog.sources[0].permissions.export = false;
  writeInputs(catalog);
  const valid = validate();
  expect(valid.status, valid.stderr).toBe(0);
  expect(readdirSync(join(root, 'data')).sort()).toEqual(['catalog.json', 'release.json']);
  mkdirSync(join(root, 'data/snapshots'));
  writeFileSync(join(root, 'data/snapshots/invalid.json'), '{}');
  const corrupt = validate();
  expect(corrupt.status).toBe(1);
  expect(corrupt.stderr).toContain('invalid.json');
});

test('EV7-08/09/11: only an approved release can create one complete file per reviewed UTC week', () => {
  const directory = join(root, 'data/snapshots');
  expect(command().status).not.toBe(0);
  writeInputs(historyCatalog());
  expect(command().stderr).toMatch(/fixture/i);
  writeInputs(approvedCatalog(historyCatalog()), { ...historyCatalog().release, releaseId: 'other' });
  expect(command().stderr).toContain('releaseId');
  expect(readdirSync(join(root, 'data')).sort()).toEqual(['catalog.json', 'release.json']);

  writeInputs();
  const first = command();
  expect(first.status, first.stderr).toBe(0);
  const [file] = readdirSync(directory);
  const bytes = readFileSync(join(directory, file), 'utf8');
  expect(JSON.parse(bytes).week).toBe('2026-01-05T00:00:00.000Z');
  writeInputs(approvedCatalog(historyCatalog(P7_WEEK1_MIDWEEK, 'corrected')));
  expect(command().status).toBe(0);
  expect(readdirSync(directory)).toEqual([file]);
  writeInputs(approvedCatalog(historyCatalog(P7_WEEK2, 'next')));
  expect(command().status).toBe(0);
  expect(readdirSync(directory)).toHaveLength(2);
  expect(readFileSync(join(directory, file), 'utf8')).toBe(bytes);
  writeFileSync(join(directory, 'duplicate.json'), bytes);
  const duplicate = command();
  expect(duplicate.status).not.toBe(0);
  expect(duplicate.stderr).toContain('duplicate.json');
  expect(duplicate.stderr).toMatch(/duplicate snapshot week/i);
}, 15000);
