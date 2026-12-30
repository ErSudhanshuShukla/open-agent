import { describe, expect, it } from 'vitest';
import { parseCsv } from './parseCsv.js';

const cells = (csv: string) => parseCsv(csv).rows.map((row) => row.cells);

describe('parseCsv', () => {
  it('reads commas and tabs', () => {
    expect(cells('a,b\n1,2')).toEqual([['1', '2']]);
    expect(cells('a\tb\n1,5\t2')).toEqual([['1,5', '2']]);
  });

  it('prefers an unquoted tab anywhere in the header', () => {
    expect(parseCsv('Name, first\tMarks\nAsha\t81').headers).toEqual(['Name, first', 'Marks']);
  });

  it('handles quotes, line breaks, CRLF and a byte order mark', () => {
    const table = parseCsv('\uFEFFa,b\r\n"x, ""y""","line1\r\nline2"\r\n3,4\r\n');
    expect(table.headers).toEqual(['a', 'b']);
    expect(table.rows).toEqual([
      { line: 2, cells: ['x, "y"', 'line1\nline2'] },
      { line: 4, cells: ['3', '4'] },
    ]);
  });

  it('keeps empty cells and ignores blank lines', () => {
    expect(cells('a,b\n\n,2\n')).toEqual([['', '2']]);
  });

  it('reports wrong rows with line numbers', () => {
    expect(() => parseCsv('a,b\n1\n1,2,3')).toThrow('line 2 has 1, line 3 has 3');
  });

  it('rejects text after a closing quote', () => {
    expect(() => parseCsv('a,b\n"x"y,z')).toThrow('Unexpected text after closing quote on line 2.');
    expect(cells('a,b\n"x"  ,z')).toEqual([['x', 'z']]);
  });

  it.each(['', '   \n', 'a,b', 'a,a\n1,2', 'a,\n1,2', 'a\n"x'])('rejects %j', (csv) => {
    expect(() => parseCsv(csv)).toThrow();
  });

  it('enforces row and column limits', () => {
    expect(parseCsv(`a\n${'1\n'.repeat(1000)}`).rows).toHaveLength(1000);
    expect(() => parseCsv(`a\n${'1\n'.repeat(1001)}`)).toThrow('1000');
    const wide = (n: number) => {
      const names = Array.from({ length: n }, (_, i) => `c${i}`).join(',');
      return `${names}\n${names}`;
    };
    expect(parseCsv(wide(50)).headers).toHaveLength(50);
    expect(() => parseCsv(wide(51))).toThrow('50');
  });
});