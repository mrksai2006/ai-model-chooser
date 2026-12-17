import type { ValidationIssue } from '../../src/domain/catalog.ts';
import type { Catalog } from '../../src/domain/catalog.ts';

export type ImportSection = Exclude<keyof Catalog, 'release'>;
export type ChangeAction = 'add' | 'update' | 'remove';
export type ImportStatus = 'pending_review' | 'unchanged' | 'failed' | 'skipped';

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
  sourceId?: string;
  verifiedAt?: string;
}

export interface ImportChange {
  action: ChangeAction;
  section: ImportSection;
  id: string;
  fields?: FieldChange[];
  flags?: string[];
  sourceIds?: string[];
  verifiedAt?: string;
}

export interface ImportFlag {
  code: string;
  section?: ImportSection;
  id?: string;
  field?: string;
  fields?: string[];
  message: string;
  sourceIds?: string[];
  dates?: string[];
  details?: Record<string, unknown>;
}

export interface ImportConflictValue {
  value: unknown;
  sourceId?: string;
  row?: number;
}

export interface ImportConflict {
  section: ImportSection;
  id: string;
  field: string;
  values: ImportConflictValue[];
}

export interface ImportExclusion {
  section?: ImportSection;
  id: string;
  code: string;
  reason: string;
  field?: string;
  row?: number;
  source?: string;
}

export interface ImportNormalization {
  section?: ImportSection;
  id?: string;
  field: string;
  raw: string;
  normalized: string;
  sourceId?: string;
}

export interface ImportRequestLog {
  url: string;
  attempt: number;
  status?: number;
  retryAfterMs?: number;
  waitedMs?: number;
  outcome:
    | 'success'
    | 'retry'
    | 'authentication_failed'
    | 'rate_limited'
    | 'http_error'
    | 'malformed_json'
    | 'network_error'
    | 'timeout';
}

export interface ImportProposal {
  status: ImportStatus;
  changes: ImportChange[];
  reason?: string;
  issues?: ValidationIssue[];
  flags?: ImportFlag[];
  conflicts?: ImportConflict[];
  exclusions?: ImportExclusion[];
  normalizations?: ImportNormalization[];
  requests?: ImportRequestLog[];
  checks?: Record<string, unknown>;
  coverage?: unknown;
}
