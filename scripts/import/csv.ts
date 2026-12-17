import type { ImportDiagnosticResult } from './diagnostics.ts';

export interface CsvTable {
  headers: string[];
  rows: Array<{ row: number; values: Record<string, string> }>;
}

function diagnostic(
  fileName: string,
  row: number,
  column: number,
  message: string,
): ImportDiagnosticResult {
  return {
    ok: false,
    reason: `${fileName}: row ${row}, column ${column}: ${message}`,
    issues: [
      {
        recordId: 'file',
        path: `${fileName}:${row}:${column}`,
        message,
      },
    ],
  };
}

/**
 * Parse RFC 4180-style CSV without trimming field text.
 * Ambiguous structure is rejected with the source file and the affected row/column.
 */
export function parseCsv(text: string, fileName = 'manual-input.csv'): CsvTable | ImportDiagnosticResult {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (input.trim().length === 0) return diagnostic(fileName, 1, 1, 'CSV input is empty');

  const records: Array<{ row: number; fields: string[]; columns: number[] }> = [];
  let row: string[] = [];
  let rowColumns: number[] = [];
  let field = '';
  let fieldColumn = 1;
  let line = 1;
  let column = 1;
  let inQuotes = false;
  let quoteLine = 1;
  let quoteColumn = 1;
  let fieldStarted = false;
  let afterClosingQuote = false;
  let rowStartLine = 1;

  const finishField = (): void => {
    row.push(field);
    rowColumns.push(fieldColumn);
    field = '';
    fieldStarted = false;
    afterClosingQuote = false;
  };

  const finishRow = (): void => {
    finishField();
    records.push({ row: rowStartLine, fields: row, columns: rowColumns });
    row = [];
    rowColumns = [];
    fieldColumn = column;
    rowStartLine = line;
  };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;

    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
          column += 2;
        } else {
          inQuotes = false;
          afterClosingQuote = true;
          column += 1;
        }
      } else {
        field += char;
        if (char === '\n') {
          line += 1;
          column = 1;
        } else {
          column += 1;
        }
      }
      continue;
    }

    if (afterClosingQuote) {
      if (char === ',') {
        finishField();
        column += 1;
        fieldColumn = column;
        continue;
      }
      if (char === '\r' || char === '\n') {
        finishRow();
        if (char === '\r' && input[index + 1] === '\n') index += 1;
        line += 1;
        column = 1;
        rowStartLine = line;
        fieldColumn = column;
        continue;
      }
      return diagnostic(fileName, line, column, 'unexpected character after closing quote');
    }

    if (char === '"') {
      if (fieldStarted) {
        return diagnostic(fileName, line, column, 'unexpected quote inside an unquoted field');
      }
      inQuotes = true;
      fieldStarted = true;
      quoteLine = line;
      quoteColumn = column;
      column += 1;
      continue;
    }

    if (char === ',') {
      finishField();
      column += 1;
      fieldColumn = column;
      continue;
    }

    if (char === '\r' || char === '\n') {
      finishRow();
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      line += 1;
      column = 1;
      rowStartLine = line;
      fieldColumn = column;
      continue;
    }

    field += char;
    fieldStarted = true;
    column += 1;
  }

  if (inQuotes) {
    return diagnostic(fileName, quoteLine, quoteColumn, 'unclosed quoted field');
  }

  // Flush the final record unless the file ended immediately after a line break.
  if (fieldStarted || afterClosingQuote || row.length > 0 || field.length > 0) {
    finishRow();
  }

  const [headerRecord, ...dataRecords] = records;
  if (!headerRecord) return diagnostic(fileName, 1, 1, 'CSV input is missing a header row');

  const headers = headerRecord.fields.map((value) => value.trim());
  const seen = new Map<string, number>();
  for (const [index, header] of headers.entries()) {
    const columnNumber = headerRecord.columns[index] ?? index + 1;
    if (header.length === 0) {
      return diagnostic(fileName, headerRecord.row, columnNumber, 'empty CSV header');
    }
    const key = header.toLowerCase();
    if (seen.has(key)) {
      return diagnostic(
        fileName,
        headerRecord.row,
        columnNumber,
        `duplicate header ${headers[seen.get(key)!]}`,
      );
    }
    seen.set(key, index);
  }

  const rows: CsvTable['rows'] = [];
  for (const record of dataRecords) {
    if (record.fields.length !== headers.length) {
      const column =
      record.fields.length < headers.length
        ? record.fields.length + 1
        : (record.columns[headers.length] ?? headers.length + 1);
      return diagnostic(
        fileName,
        record.row,
        column,
        record.fields.length < headers.length
          ? `row has ${record.fields.length} fields; expected ${headers.length}`
          : `row has ${record.fields.length} fields; expected ${headers.length}`,
      );
    }
    const values: Record<string, string> = {};
    for (const [index, header] of headers.entries()) {
      values[header] = record.fields[index] ?? '';
    }
    rows.push({ row: record.row, values });
  }

  if (rows.length === 0) return diagnostic(fileName, 2, 1, 'CSV input has no data rows');
  return { headers, rows };
}
