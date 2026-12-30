export const MAX_ROWS = 1_000;
export const MAX_COLUMNS = 50;

export interface CsvRow {
  line: number;
  cells: string[];
}

export interface CsvTable {
  headers: string[];
  rows: CsvRow[];
}

function detectDelimiter(text: string): ',' | '\t' {
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === '\t') return '\t';
    else if (!quoted && char === '\n') break;
  }
  return ',';
}

function readRecords(text: string, delimiter: string): CsvRow[] {
  const records: CsvRow[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  let startLine = 1;

  const endCell = () => {
    cells.push(wasQuoted ? cell : cell.trim());
    cell = '';
    wasQuoted = false;
  };
  const endRecord = () => {
    const blank = cells.length === 0 && !wasQuoted && cell.trim() === '';
    if (!blank) {
      endCell();
      records.push({ line: startLine, cells });
    }
    cells = [];
    cell = '';
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (char === '\r' && text.charAt(i + 1) === '\n') continue;
    if (quoted) {
      if (char === '"' && text.charAt(i + 1) === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        if (char === '\n') line += 1;
        cell += char;
      }
    } else if (char === '"' && !wasQuoted && cell.trim() === '') {
      cell = '';
      quoted = true;
      wasQuoted = true;
    } else if (wasQuoted && char !== delimiter && char !== '\n' && char.trim() !== '') {
      throw new Error(`Unexpected text after closing quote on line ${line}.`);
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n') {
      endRecord();
      line += 1;
      startLine = line;
    } else if (!wasQuoted || char.trim() !== '') {
      cell += char;
    }
  }

  if (quoted) throw new Error(`Unclosed quote in the row starting on line ${startLine}.`);
  endRecord();
  return records;
}

export function parseCsv(input: string): CsvTable {
  const text = input.replace(/^\uFEFF/, '');
  const [header, ...rows] = readRecords(text, detectDelimiter(text));

  if (!header) throw new Error('The CSV is empty.');
  const headers = header.cells.map((name) => name.trim());
  if (headers.length > MAX_COLUMNS) throw new Error(`The CSV has more than ${MAX_COLUMNS} columns.`);
  if (headers.some((name) => name === '')) throw new Error('Every column needs a name.');
  if (new Set(headers).size !== headers.length) throw new Error('Column names must be unique.');
  if (rows.length === 0) throw new Error('The CSV has a header but no data rows.');
  if (rows.length > MAX_ROWS) throw new Error(`The CSV has more than ${MAX_ROWS} data rows.`);

  const bad = rows.filter((row) => row.cells.length !== headers.length);
  if (bad.length > 0) {
    const details = bad
      .slice(0, 10)
      .map((row) => `line ${row.line} has ${row.cells.length}`)
      .join(', ');
    throw new Error(
      `Expected ${headers.length} values per row, but ${details} (${bad.length} bad rows in total).`,
    );
  }

  return { headers, rows };
}