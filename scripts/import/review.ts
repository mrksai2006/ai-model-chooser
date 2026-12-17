import { isDeepStrictEqual } from 'node:util';

import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import type { ImportProposal } from './proposal.ts';

interface PendingState {
  baseline: Catalog;
  candidate: Catalog;
}

// Keep staged records outside the review diff so approval requires the returned proposal.
const pendingImports = new WeakMap<ImportProposal, PendingState>();

export function stageProposal(
  proposal: ImportProposal,
  approved: Catalog,
  candidate: Catalog,
): ImportProposal {
  pendingImports.set(proposal, {
    baseline: structuredClone(approved),
    candidate: structuredClone(candidate),
  });
  return proposal;
}

/** Promote a reviewed proposal only if the approved catalog still matches its baseline. */
export async function approveImport(
  approved: Catalog,
  proposal: ImportProposal,
): Promise<Catalog> {
  const pending = pendingImports.get(proposal);
  if (!pending) throw new Error('Import proposal is not available for review');
  if (!isDeepStrictEqual(approved, pending.baseline)) {
    throw new Error('Import proposal is stale; regenerate the diff against current approved data');
  }

  const validation = validateCatalog(pending.candidate);
  if (!validation.ok) throw new Error('Import proposal no longer passes validation');
  return validation.data;
}

/** Discard a proposal so no staged change can be promoted under an earlier review. */
export function rejectImport(
  proposalOrApproved: ImportProposal | Catalog,
  maybeProposal?: ImportProposal,
): void {
  const proposal = maybeProposal ?? proposalOrApproved;
  pendingImports.delete(proposal as ImportProposal);
}

export function isProposalStaged(proposal: ImportProposal): boolean {
  return pendingImports.has(proposal);
}
