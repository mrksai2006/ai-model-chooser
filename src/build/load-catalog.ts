import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TextDecoder } from 'node:util';

import {
  validateCatalog,
  type Catalog,
  type ValidateCatalogOptions,
  type ValidationIssue,
} from '../domain/catalog.ts';

export type CatalogFileResult =
  | { ok: true; filePath: string; data: Catalog }
  | { ok: false; filePath: string; issues: ValidationIssue[]; missing?: true };

export function formatCatalogIssue(issue: ValidationIssue): string {
  const prefix = issue.recordId === 'file' ? '' : `[${issue.recordId}] `;
  return `- ${prefix}${issue.path}: ${issue.message}`;
}

function fileIssue(filePath: string, message: string): ValidationIssue {
  return { recordId: 'file', path: filePath, message };
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function readErrorMessage(error: unknown): string {
  const code = errorCode(error);
  if (code === 'ENOENT') return 'file does not exist';
  if (code === 'EISDIR') return 'path is a directory, not a file';
  if (code) return `could not read file (${code})`;
  return 'could not read file';
}

function lineColumnAt(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  const end = Math.min(Math.max(offset, 0), text.length);
  for (let index = 0; index < end; index += 1) {
    if (text[index] === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function parseErrorMessage(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const lineColumn = /line (\d+) column (\d+)/.exec(message);
  if (lineColumn) {
    return `invalid JSON at line ${lineColumn[1]}, column ${lineColumn[2]}`;
  }

  const position = /at position (\d+)/.exec(message);
  let offset: number | null = position ? Number(position[1]) : null;
  if (offset === null && /Unexpected end of JSON input/i.test(message)) {
    offset = text.length;
  }
  if (offset === null) return 'invalid JSON';

  const { line, column } = lineColumnAt(text, offset);
  return `invalid JSON at line ${line}, column ${column}`;
}

/**
 * Read and validate a catalog file for a build or a manual check.
 * File and parse failures never return a partial catalog.
 */
export function loadCatalogFile(
  inputPath: string,
  options: ValidateCatalogOptions = {},
): CatalogFileResult {
  const filePath = resolve(inputPath);

  let bytes: Buffer;
  try {
    bytes = readFileSync(filePath);
  } catch (error) {
    return {
      ok: false,
      filePath,
      issues: [fileIssue(filePath, readErrorMessage(error))],
      ...(errorCode(error) === 'ENOENT' ? { missing: true } : {}),
    };
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return {
      ok: false,
      filePath,
      issues: [fileIssue(filePath, 'file is not valid UTF-8')],
    };
  }

  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  const rootOffset = text.search(/\S/);
  if (rootOffset === -1) {
    return {
      ok: false,
      filePath,
      issues: [fileIssue(filePath, 'file is empty at line 1, column 1')],
    };
  }

  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      filePath,
      issues: [fileIssue(filePath, parseErrorMessage(text, error))],
    };
  }

  const validation = validateCatalog(input, options);
  if (!validation.ok) {
    if (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).length === 0) {
      const { line, column } = lineColumnAt(text, rootOffset);
      const reason = text[rootOffset] === '{' ? 'empty catalog' : 'catalog must be a JSON object';
      return {
        ok: false,
        filePath,
        issues: [fileIssue(filePath, `${reason} at line ${line}, column ${column}`), ...validation.issues],
      };
    }
    return { ok: false, filePath, issues: validation.issues };
  }

  return { ok: true, filePath, data: validation.data };
}
