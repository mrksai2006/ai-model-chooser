import { isDeepStrictEqual } from 'node:util';

import { validateCatalog, type Catalog } from '../../src/domain/catalog.ts';
import { latestModelEvidence, modelFacts } from '../../src/domain/model-update.ts';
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

  const validation = validateCatalog(pending.candidate, { filterPublicationRights: true });
  if (!validation.ok) throw new Error('Import proposal no longer passes validation');
  const next = validation.data;
  // Only review has both versions. Persist the decision so static builds need no history.
  if (next.release.schemaVersion === '1.2.0') {
    const previous = new Map(approved.models.map(model => [model.id, model]));
    for (const model of next.models) {
      const prior = previous.get(model.id);
      const unchanged = prior && isDeepStrictEqual(modelFacts(approved, prior), modelFacts(next, model));
      model.lastSubstantiveAt = unchanged
        ? prior.lastSubstantiveAt ?? latestModelEvidence(approved, prior)
        : latestModelEvidence(next, model);
    }
    const dated = validateCatalog(next, { filterPublicationRights: true });
    if (!dated.ok) throw new Error('Reviewed model dates do not match this release');
    return dated.data;
  }
  return next;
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
