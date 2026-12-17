import type { ValidationIssue } from '../../src/domain/catalog.ts';

export interface ImportDiagnosticResult {
  ok: false;
  reason: string;
  issues: ValidationIssue[];
}

export function fieldLabel(recordId: string, field: string): string {
  return field ? `${recordId}:${field}` : recordId;
}

export function issue(recordId: string, path: string, message: string): ValidationIssue {
  return { recordId, path, message };
}
