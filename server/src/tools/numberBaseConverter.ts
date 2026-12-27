import { tool } from 'langchain';
import { z } from 'zod';

const PREFIXES: Record<number, string> = { 2: '0b', 8: '0o', 16: '0x' };

/** Converts one digit at a time with BigInt, because Number loses accuracy on long values. */
function convertNumberBase(value: string, fromBase: number, toBase: number): string {
  let digits = value.replace(/[\s_]/g, '');

  const isNegative = digits.startsWith('-');
  if (isNegative) digits = digits.slice(1);

  // Only strip the prefix of fromBase: in base 16, "0b1" is a normal number.
  const prefix = PREFIXES[fromBase];
  if (prefix && digits.toLowerCase().startsWith(prefix)) digits = digits.slice(prefix.length);

  if (!digits) throw new Error(`"${value}" does not contain any digits.`);

  let result = 0n;
  for (const char of digits) {
    const digitValue = parseInt(char, 36);
    if (Number.isNaN(digitValue) || digitValue >= fromBase) {
      throw new Error(`"${char}" is not a valid base ${fromBase} digit.`);
    }
    result = result * BigInt(fromBase) + BigInt(digitValue);
  }

  return (isNegative ? -result : result).toString(toBase).toUpperCase();
}

/** Converts whole numbers between bases when a user needs binary, octal, decimal or hexadecimal. */
export default tool(({ value, fromBase, toBase }) => convertNumberBase(value, fromBase, toBase), {
  name: 'convert_number_base',
  description:
    'Convert a whole number from one base to another. Use when the user asks to convert between binary, octal, decimal, hexadecimal or any base from 2 to 36.',
  schema: z.object({
    value: z.string().min(1).max(64).describe('Whole number to convert, written in fromBase, e.g. 0xFF'),
    fromBase: z.number().int().min(2).max(36).describe('Base of the input number, from 2 to 36, e.g. 16'),
    toBase: z.number().int().min(2).max(36).describe('Base to convert the number to, from 2 to 36, e.g. 10'),
  }),
});
