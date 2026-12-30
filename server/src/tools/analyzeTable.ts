import { tool } from 'langchain';
import { z } from 'zod';
import { parseCsv } from '../utils/parseCsv.js';

export function count(values: unknown[]): number {
  return values.length;
}

export function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function average(values: number[]): number | null {
  return values.length === 0 ? null : sum(values) / values.length;
}

export function min(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => Math.min(a, b));
}

export function max(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => Math.max(a, b));
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return average(sorted.slice(sorted.length % 2 ? middle : middle - 1, middle + 1));
}

const numeric = { sum, average, min, max, median };

const NUMBER =
  /^([+-])?\s*(?:₹\s*)?([+-])?(\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)?(\.\d+)?\s*%?$/;

export function toNumber(text: string): number | null {
  const match = NUMBER.exec(text.trim());
  if (!match) return null;
  const [, outer, inner, whole = '', fraction = ''] = match;
  if ((outer && inner) || (!whole && !fraction)) return null;
  const value = Number(`${whole.replaceAll(',', '')}${fraction}`);
  if (!Number.isFinite(value)) return null;
  return (outer ?? inner) === '-' ? -value : value;
}

function isSafeNumber(value: number | null): value is number {
  return value !== null && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
}

const column = z.string().trim().min(1);

const filterSchema = z.object({
  column: column.describe('Column to filter on, e.g. "section".'),
  operator: z
    .enum(['equals', 'notEquals', 'contains', 'greaterThan', 'lessThan'])
    .describe('How to compare, e.g. "greaterThan".'),
  value: z.string().describe('Value to compare with, e.g. "40".'),
});

const calculationSchema = z.object({
  operation: z
    .enum(['count', 'sum', 'average', 'min', 'max', 'median'])
    .describe('Calculation to run, e.g. "average".'),
  column: column
    .optional()
    .describe(
      'Column to calculate, e.g. "marks". Optional only for count, which then counts rows.',
    ),
});

const schema = z.object({
  csv: z
    .string()
    .max(20_000)
    .describe('CSV or tab separated text with a header row, e.g. "name,marks\\nAsha,81".'),
  filters: z
    .array(filterSchema)
    .max(5)
    .default([])
    .describe(
      'Rows must match all filters, e.g. [{"column":"section","operator":"equals","value":"A"}].',
    ),
  groupBy: column.optional().describe('Column to group rows by, e.g. "section".'),
  calculations: z
    .array(calculationSchema)
    .min(1)
    .max(5)
    .describe('Calculations to run, e.g. [{"operation":"average","column":"marks"}].'),
  sortBy: z
    .object({
      column: column.describe('Result column, e.g. "average(marks)" or the groupBy column.'),
      order: z.enum(['asc', 'desc']).default('asc').describe('Sort direction, e.g. "desc".'),
    })
    .optional()
    .describe('How to sort the result, e.g. {"column":"average(marks)","order":"desc"}.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20)
    .describe('Maximum result rows, 1 to 50, e.g. 10.'),
});

type Filter = z.infer<typeof filterSchema>;
type Value = string | number | null;

function matches(cell: string, { operator, value }: Filter): boolean {
  const left = toNumber(cell);
  const right = toNumber(value);
  if (operator === 'greaterThan' || operator === 'lessThan') {
    if (right === null)
      throw new Error(`"${value}" is not a number, so ${operator} cannot use it.`);
    if (left === null) return false;
    return operator === 'greaterThan' ? left > right : left < right;
  }
  const a = cell.trim().toLowerCase();
  const b = value.trim().toLowerCase();
  if (operator === 'contains') return a.includes(b);
  const same = isSafeNumber(left) && isSafeNumber(right) ? left === right : a === b;
  return operator === 'equals' ? same : !same;
}

function format(value: Value): string {
  if (value === null) return '-';
  if (typeof value === 'number') return String(Number(value.toFixed(4)));
  return (
    value
      .replace(/\\/g, '\\\\')
      .replace(/\|/g, '\\|')
      .replace(/\s*\n\s*/g, ' ') || '(empty)'
  );
}

function compare(a: Value, b: Value): number {
  const x = typeof a === 'number' ? a : toNumber(String(a));
  const y = typeof b === 'number' ? b : toNumber(String(b));
  if (isSafeNumber(x) && isSafeNumber(y)) return x - y;
  return String(a).localeCompare(String(b), 'en', { numeric: true });
}

export default tool(
  async ({ csv, filters, groupBy, calculations, sortBy, limit }) => {
    const { headers, rows } = parseCsv(csv);
    const indexes = new Map(headers.map((name, index) => [name, index]));
    const indexOf = (name: string): number => {
      const index = indexes.get(name);
      if (index === undefined) {
        throw new Error(`Unknown column "${name}". Columns are: ${headers.join(', ')}.`);
      }
      return index;
    };

    const notes = new Map<string, { empty: number; invalid: number }>();
    const note = (name: string, kind: 'empty' | 'invalid') => {
      const entry = notes.get(name) ?? { empty: 0, invalid: 0 };
      entry[kind] += 1;
      notes.set(name, entry);
    };

    let selected = rows;
    const numericFilters = filters.filter(
      ({ operator }) => operator === 'greaterThan' || operator === 'lessThan',
    );
    const otherFilters = filters.filter(
      ({ operator }) => operator !== 'greaterThan' && operator !== 'lessThan',
    );
    for (const filter of otherFilters) {
      const index = indexOf(filter.column);
      selected = selected.filter((row) => {
        const cell = row.cells[index] ?? '';
        return matches(cell, filter);
      });
    }
    const rowsAfterOtherFilters = selected;
    const checked = new Set<number>();
    for (const filter of numericFilters) {
      const index = indexOf(filter.column);
      if (!checked.has(index)) {
        checked.add(index);
        for (const row of rowsAfterOtherFilters) {
          const cell = row.cells[index] ?? '';
          if (toNumber(cell) === null) note(filter.column, cell.trim() === '' ? 'empty' : 'invalid');
        }
      }
      selected = selected.filter((row) => matches(row.cells[index] ?? '', filter));
    }

    const groupIndex = groupBy === undefined ? undefined : indexOf(groupBy);
    const groups = new Map<string, typeof rows>();
    const groupLabels = new Map<string, string>();
    if (groupIndex === undefined) {
      groups.set('', selected);
    } else {
      for (const row of selected) {
        const key = row.cells[groupIndex] ?? '';
        const normalized = key.trim().toLowerCase();
        const group = groups.get(normalized);
        if (group) group.push(row);
        else {
          groups.set(normalized, [row]);
          groupLabels.set(normalized, key);
        }
      }
    }

    // Count skipped cells once per column, even if several calculations use it.
    const counted = new Set<string>();
    const plans = calculations.map(({ operation, column: name }) => {
      if (name === undefined) {
        if (operation !== 'count') throw new Error(`${operation} needs a column.`);
        return { operation, label: 'count', index: undefined };
      }
      return { operation, label: `${operation}(${name})`, index: indexOf(name), name };
    });
    // Numeric calculations go first, so their note includes non-numeric cells.
    const ordered = [...plans].sort(
      (a, b) => Number(a.operation === 'count') - Number(b.operation === 'count'),
    );
    for (const plan of ordered) {
      if (plan.index === undefined) continue;
      const { index, name, operation } = plan;
      if (counted.has(name)) continue;
      counted.add(name);
      for (const row of selected) {
        const cell = row.cells[index] ?? '';
        if (cell.trim() === '') note(name, 'empty');
        else if (operation !== 'count' && toNumber(cell) === null) note(name, 'invalid');
      }
    }
    const labels = [...(groupBy === undefined ? [] : [groupBy]), ...plans.map((p) => p.label)];
    const table: Value[][] = [...groups].map(([key, group]) => [
      ...(groupBy === undefined ? [] : [groupLabels.get(key) ?? key]),
      ...plans.map(({ operation, index }) => {
        if (index === undefined) return count(group);
        const cells = group.map((row) => row.cells[index] ?? '');
        if (operation === 'count') return count(cells.filter((cell) => cell.trim() !== ''));
        return numeric[operation](cells.map(toNumber).filter((n): n is number => n !== null));
      }),
    ]);

    if (sortBy) {
      const at = labels.indexOf(sortBy.column);
      if (at === -1) {
        throw new Error(
          `Unknown sort column "${sortBy.column}". Result columns are: ${labels.join(', ')}.`,
        );
      }
      const direction = sortBy.order === 'asc' ? 1 : -1;
      table.sort((a, b) => {
        const x = a[at] ?? null;
        const y = b[at] ?? null;
        if (x === null || y === null) return Number(x === null) - Number(y === null);
        return direction * compare(x, y);
      });
    }

    const line = (cells: Value[]) => `| ${cells.map(format).join(' | ')} |`;
    const output = [
      line(labels),
      line(labels.map(() => '---')),
      ...table.slice(0, limit).map(line),
    ];

    if (selected.length === 0) output.push('', 'No rows matched the filters.');
    if (table.length > limit) output.push('', `Showing ${limit} of ${table.length} groups.`);
    for (const [name, { empty, invalid }] of notes) {
      output.push(
        '',
        `Column ${format(name)}: skipped ${empty} empty and ${invalid} non-numeric cells.`,
      );
    }
    return output.join('\n');
  },
  {
    name: 'analyze_table',
    description:
      'Filter, group, total and sort CSV or tab separated text with exact calculations. Use when the user pastes a table and asks for counts, sums, averages, medians, minimums or maximums.',
    schema,
  },
);
