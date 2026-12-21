import { describe, expect, it } from 'vitest';
import unitConverter from './unitConverter.js';

describe('unit_converter tool', () => {
  it.each([
    [{ value: 5, from: 'km', to: 'mi' }, '5 km = 3.10685596119 mi'],
    [{ value: 12, from: 'in', to: 'cm' }, '12 in = 30.48 cm'],
    [{ value: 1, from: 'kg', to: 'lb' }, '1 kg = 2.20462262185 lb'],
    [{ value: 16, from: 'oz', to: 'lb' }, '16 oz = 1 lb'],
    [{ value: 100, from: 'c', to: 'f' }, '100 c = 212 f'],
    [{ value: 32, from: 'f', to: 'c' }, '32 f = 0 c'],
    [{ value: 0, from: 'c', to: 'k' }, '0 c = 273.15 k'],
    [{ value: 1e308, from: 'km', to: 'mi' }, '1e+308 km = 6.21371192237e+307 mi'],
    [{ value: 1e308, from: 'f', to: 'c' }, '1e+308 f = 5.55555555556e+307 c'],
    [{ value: 5e307, from: 'c', to: 'f' }, '5e+307 c = 9e+307 f'],
  ] as const)('converts %o', async (input, expected) => {
    await expect(unitConverter.invoke(input)).resolves.toBe(expected);
  });

  it.each([
    [{ value: 1, from: 'km', to: 'kg' }, 'Cannot convert km to kg'],
    [{ value: 1, from: 'c', to: 'm' }, 'Cannot convert c to m'],
    [{ value: 1e308, from: 'km', to: 'mm' }, 'too large'],
    [{ value: 1, from: 'parsec', to: 'm' }, 'did not match expected schema'],
    [{ value: Infinity, from: 'm', to: 'km' }, 'did not match expected schema'],
    [{ value: -Infinity, from: 'm', to: 'km' }, 'did not match expected schema'],
    [{ value: Number.NaN, from: 'm', to: 'km' }, 'did not match expected schema'],
  ])('rejects %o', async (input, message) => {
    await expect(unitConverter.invoke(input as never)).rejects.toThrow(message);
  });
});
