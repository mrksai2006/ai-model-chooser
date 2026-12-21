import { existsSync, readdirSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import type { Catalog } from '../domain/catalog.ts';
import { buildSnapshot, validateSnapshot, type Snapshot } from '../domain/snapshot.ts';
import { formatCatalogIssue } from './load-catalog.ts';
import { readJson } from './release.ts';

export const SNAPSHOT_DIRECTORY = 'data/snapshots';

function readSnapshot(path: string): Snapshot {
  const checked = validateSnapshot(readJson(path));
  if (!checked.ok) throw new Error(`${path}:\n${checked.issues.map(formatCatalogIssue).join('\n')}`);
  return checked.data;
}

function assertMatchesRelease(path: string, snapshot: Snapshot, catalog: Catalog): void {
  if (snapshot.releaseId === catalog.release.releaseId &&
      !isDeepStrictEqual(snapshot, buildSnapshot(catalog))) {
    throw new Error(`${path}: snapshot disagrees with release ${snapshot.releaseId}; corrections require a new releaseId`);
  }
}

/** The week in each validated file is authoritative, regardless of its filename. */
export function readSnapshots(catalog: Catalog): Snapshot[] {
  if (!existsSync(SNAPSHOT_DIRECTORY)) return [];
  const weeks = new Map<string, string>();
  const snapshots: Snapshot[] = [];
  for (const name of readdirSync(SNAPSHOT_DIRECTORY).filter(name => name.endsWith('.json'))) {
    const path = join(SNAPSHOT_DIRECTORY, name);
    const snapshot = readSnapshot(path);
    const existing = weeks.get(snapshot.week);
    if (existing) throw new Error(`${existing}, ${path}: duplicate snapshot week ${snapshot.week}`);
    weeks.set(snapshot.week, path);
    assertMatchesRelease(path, snapshot, catalog);
    snapshots.push(snapshot);
  }
  return snapshots;
}
