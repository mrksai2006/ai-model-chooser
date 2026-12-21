import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSnapshots, SNAPSHOT_DIRECTORY } from '../src/build/history.ts';
import { loadReviewedRelease } from '../src/build/release.ts';
import { buildSnapshot, validateSnapshot, type Snapshot } from '../src/domain/snapshot.ts';

function writeSnapshotAtomically(path: string, snapshot: Snapshot): void {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx', flush: true });
    // Publishing a complete file by hard link is atomic and never replaces a competing writer.
    linkSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

function captureWeek() {
  const catalog = loadReviewedRelease();
  if (!catalog) throw new Error('No approved production catalog at data/catalog.json');
  const existing = readSnapshots(catalog);
  const checked = validateSnapshot(buildSnapshot(catalog));
  if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
  const snapshot = checked.data;
  if (existing.some(item => item.week === snapshot.week)) {
    console.log(`Keeping existing snapshot for ${snapshot.week}`);
    return;
  }
  mkdirSync(SNAPSHOT_DIRECTORY, { recursive: true });
  const path = join(SNAPSHOT_DIRECTORY, `${snapshot.week.slice(0, 10)}.json`);
  writeSnapshotAtomically(path, snapshot);
  console.log(`Created ${path} for ${snapshot.releaseId}`);
}

try {
  captureWeek();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
