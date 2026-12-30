import { describe, expect, it } from 'vitest';
import analyzeTable, { average, count, max, median, min, sum, toNumber } from './analyzeTable.js';

const csv = 'name,section,marks\nAsha,A,80\nRavi,B,70\nMeena,A,91\nJai,B,\nTara,B,absent';

describe('calculations', () => {
  it('calculates each value', () => {
    const values = [5, 1, 4, 2];
    expect([count(values), sum(values), average(values), min(values), max(values)]).toEqual([
      4, 12, 3, 1, 5,
    ]);
    expect(median(values)).toBe(3);
    expect(median([3, 1, 2])).toBe(2);
  });

  it('handles no values', () => {
    expect([average([]), min([]), max([]), median([])]).toEqual([null, null, null, null]);
    expect(sum([])).toBe(0);
  });

  it.each([
    ['1,25,000', 125000],
    ['1,250,000', 1250000],
    ['₹450', 450],
    ['-₹450', -450],
    ['12.5%', 12.5],
  ])('reads %s', (text, value) => {
    expect(toNumber(text)).toBe(value);
  });

  it.each(['', 'abc', '1,2', '12abc', '--5'])('does not read %j', (text) => {
    expect(toNumber(text)).toBeNull();
  });
});

describe('analyze_table', () => {
  it('groups, sorts and reports skipped cells', async () => {
    const result = await analyzeTable.invoke({
      csv,
      groupBy: 'section',
      calculations: [{ operation: 'average', column: 'marks' }],
      sortBy: { column: 'average(marks)', order: 'desc' },
    });
    expect(result).toBe(
      '| section | average(marks) |\n| --- | --- |\n| A | 85.5 |\n| B | 70 |\n\nColumn marks: skipped 1 empty and 1 non-numeric cells.',
    );
  });

  it.each([
    ['equals', 'a', 2],
    ['notEquals', 'A', 3],
    ['contains', 'b', 3],
  ] as const)('filters with %s', async (operator, value, expected) => {
    const result = await analyzeTable.invoke({
      csv,
      filters: [{ column: 'section', operator, value }],
      calculations: [{ operation: 'count' }],
    });
    expect(result).toContain(`| ${expected} |`);
  });

  it.each([
    ['greaterThan', 2],
    ['lessThan', 1],
  ] as const)('filters with %s', async (operator, expected) => {
    const result = await analyzeTable.invoke({
      csv,
      filters: [{ column: 'marks', operator, value: '75' }],
      calculations: [{ operation: 'count' }],
    });
    expect(result).toContain(`| ${expected} |`);
  });

  it('compares long identifiers as text for filtering and sorting', async () => {
    const first = '1234567890123456789';
    const second = '1234567890123456790';
    const csv = `order_id\n${second}\n${first}`;
    const equals = await analyzeTable.invoke({
      csv,
      filters: [{ column: 'order_id', operator: 'equals', value: first }],
      calculations: [{ operation: 'count' }],
    });
    const notEquals = await analyzeTable.invoke({
      csv,
      filters: [{ column: 'order_id', operator: 'notEquals', value: first }],
      calculations: [{ operation: 'count' }],
    });
    const sorted = await analyzeTable.invoke({
      csv,
      groupBy: 'order_id',
      calculations: [{ operation: 'count' }],
      sortBy: { column: 'order_id' },
    });
    expect(equals).toContain('| 1 |');
    expect(notEquals).toContain('| 1 |');
    expect(sorted.indexOf(`| ${first} | 1 |`)).toBeLessThan(
      sorted.indexOf(`| ${second} | 1 |`),
    );
  });

  it('applies numeric filters after other filters when counting skipped cells', async () => {
    const csv = 'name,section,marks\nA,X,10\nB,X,\nC,Y,absent\nD,Y,20';
    for (const operator of ['greaterThan', 'lessThan'] as const) {
      const value = operator === 'greaterThan' ? '5' : '15';
      const filters = [
        { column: 'marks', operator, value },
        { column: 'section', operator: 'equals' as const, value: 'X' },
      ];
      const reversed = [...filters].reverse();
      const result = await analyzeTable.invoke({
        csv,
        filters,
        calculations: [{ operation: 'count' }],
      });
      const reorderedResult = await analyzeTable.invoke({
        csv,
        filters: reversed,
        calculations: [{ operation: 'count' }],
      });
      expect(result).toBe(reorderedResult);
      expect(result).toContain('Column marks: skipped 1 empty and 0 non-numeric cells.');
    }
  });

  it('sorts empty results last and reports escaped rows and the limit', async () => {
    const result = await analyzeTable.invoke({
      csv: 'name,marks\nA|B,1\nC,\nD,3\nE,2',
      groupBy: 'name',
      calculations: [{ operation: 'max', column: 'marks' }],
      sortBy: { column: 'max(marks)', order: 'desc' },
      limit: 3,
    });
    expect(result).toContain('| D | 3 |\n| E | 2 |\n| A\\|B | 1 |');
    expect(result).not.toContain('| C | - |');
    expect(result).toContain('Showing 3 of 4 groups.');
  });

  it('rounds to 4 places', async () => {
    const result = await analyzeTable.invoke({
      csv: 'n\n1\n1\n2',
      calculations: [{ operation: 'average', column: 'n' }],
    });
    expect(result).toContain('| 1.3333 |');
  });
  it('counts a skipped cell once for two filters on one column', async () => {
    const result = await analyzeTable.invoke({
      csv: 'name,marks\nA,50\nB,',
      filters: [
        { column: 'marks', operator: 'greaterThan', value: '10' },
        { column: 'marks', operator: 'lessThan', value: '90' },
      ],
      calculations: [{ operation: 'count' }],
    });
    expect(result).toContain('skipped 1 empty and 0 non-numeric');
  });
  it('lists real column names', async () => {
    await expect(
      analyzeTable.invoke({ csv, calculations: [{ operation: 'sum', column: 'x' }] }),
    ).rejects.toThrow('Columns are: name, section, marks.');
  });

  it('treats special column names like any other', async () => {
    const result = await analyzeTable.invoke({
      csv: '__proto__,constructor\na,1\na,2',
      groupBy: '__proto__',
      calculations: [{ operation: 'sum', column: 'constructor' }],
    });
    expect(result).toContain('| a | 3 |');
  });

  it('applies the default limit', async () => {
    const result = await analyzeTable.invoke({
      csv: `n\n${Array.from({ length: 25 }, (_, i) => i).join('\n')}`,
      groupBy: 'n',
      calculations: [{ operation: 'count' }],
    });
    expect(result).toContain('Showing 20 of 25 groups.');
  });

  it('enforces input limits', async () => {
    const one = { operation: 'count' as const };
    const filter = { column: 'n', operator: 'equals' as const, value: '1' };
    const base = { csv: 'n\n1', calculations: [one] };
    for (const input of [
      { ...base, csv: 'x'.repeat(20_001) },
      { ...base, csv: '' },
      { ...base, calculations: [] },
      { ...base, calculations: Array(6).fill(one) },
      { ...base, filters: Array(6).fill(filter) },
      { ...base, limit: 0 },
      { ...base, limit: 51 },
    ]) {
      await expect(analyzeTable.invoke(input)).rejects.toThrow();
    }
  });
  it('sorts numeric group values as numbers', async () => {
    const result = await analyzeTable.invoke({
      csv: 'n\n1.3\n-2\n1.25\n-10',
      groupBy: 'n',
      calculations: [{ operation: 'count' }],
      sortBy: { column: 'n' },
    });
    expect(result).toContain('| -10 | 1 |\n| -2 | 1 |\n| 1.25 | 1 |\n| 1.3 | 1 |');
  });

  it('groups case-insensitively with the first spelling as the label', async () => {
    const result = await analyzeTable.invoke({
      csv: 'name,section\nAsha,A\nRavi,a\nMeena,A',
      groupBy: 'section',
      calculations: [{ operation: 'count' }],
    });
    expect(result).toContain('| A | 3 |');
  });

  it('reports empty cells skipped by count', async () => {
    const result = await analyzeTable.invoke({
      csv: 'name,marks\nA,80\nB,',
      calculations: [{ operation: 'count', column: 'marks' }],
    });
    expect(result).toContain('skipped 1 empty and 0 non-numeric');
  });
});
