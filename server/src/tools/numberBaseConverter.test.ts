import { describe, expect, it } from 'vitest';
import numberBaseConverter from './numberBaseConverter.js';

function convert(value: string, fromBase: number, toBase: number) {
  return numberBaseConverter.invoke({ value, fromBase, toBase });
}

describe('convert_number_base tool', () => {
  it.each([
    ['binary to decimal', '1011', 2, 10, '11'],
    ['octal to decimal', '755', 8, 10, '493'],
    ['decimal to binary', '10', 10, 2, '1010'],
    ['decimal to hexadecimal', '255', 10, 16, 'FF'],
    ['hexadecimal to octal', 'ff', 16, 8, '377'],
    ['base 36 to decimal', 'Z', 36, 10, '35'],
    ['zero', '0', 10, 2, '0'],
  ])('converts %s', async (_name, value, fromBase, toBase, expected) => {
    expect(await convert(value, fromBase, toBase)).toBe(expected);
  });

  it.each([
    ['0b1010', 2, '10'],
    ['0o17', 8, '15'],
    ['0xFF', 16, '255'],
    ['0XFF', 16, '255'],
  ])('accepts the matching prefix in %s', async (value, fromBase, expected) => {
    expect(await convert(value, fromBase, 10)).toBe(expected);
  });

  it('treats 0b as normal digits in base 16', async () => {
    expect(await convert('0b1', 16, 10)).toBe('177');
  });

  it('rejects a prefix that does not match fromBase', async () => {
    await expect(convert('0xFF', 10, 2)).rejects.toThrow('"x" is not a valid base 10 digit.');
  });

  it('ignores spaces and underscores between digits', async () => {
    expect(await convert('1111 0000_1010', 2, 16)).toBe('F0A');
  });

  it('converts negative numbers', async () => {
    expect(await convert('-255', 10, 16)).toBe('-FF');
    expect(await convert('-0xFF', 16, 10)).toBe('-255');
  });

  it('keeps 64-bit numbers exact', async () => {
    expect(await convert('FFFFFFFFFFFFFFFF', 16, 10)).toBe('18446744073709551615');
    expect(await convert('18446744073709551615', 10, 16)).toBe('FFFFFFFFFFFFFFFF');
  });

  it.each([
    ['102', 2, '"2" is not a valid base 2 digit.'],
    ['8', 8, '"8" is not a valid base 8 digit.'],
    ['1G', 16, '"G" is not a valid base 16 digit.'],
    ['1.5', 10, '"." is not a valid base 10 digit.'],
  ])('names the invalid digit in %s', async (value, fromBase, message) => {
    await expect(convert(value, fromBase, 10)).rejects.toThrow(message);
  });

  it.each(['-', '0x', '_ _'])('rejects "%s" because it has no digits', async (value) => {
    await expect(convert(value, 16, 10)).rejects.toThrow('does not contain any digits');
  });

  it('rejects inputs outside the accepted ranges', async () => {
    await expect(convert('', 10, 2)).rejects.toThrow();
    await expect(convert('1'.repeat(65), 10, 2)).rejects.toThrow();
    await expect(convert('1', 1, 10)).rejects.toThrow();
    await expect(convert('1', 10, 37)).rejects.toThrow();
    await expect(convert('1', 2.5, 10)).rejects.toThrow();
  });
});
