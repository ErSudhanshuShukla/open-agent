import { describe, expect, it } from 'vitest';
import sipCalculator from './sipCalculator.js';

describe('sip_calculator tool', () => {
  it('calculates SIP investment and returns for the issue example', async () => {
    const result = await sipCalculator.invoke({
      monthlyAmount: 5000,
      annualReturnPercent: 12,
      years: 10,
    });

    expect(result).toContain('₹6,00,000.00');
    expect(result).toContain('₹5,61,695.38');
    expect(result).toContain('₹11,61,695.38');
  });

  it('calculates SIP correctly with 0% return', async () => {
    const result = await sipCalculator.invoke({
      monthlyAmount: 5000,
      annualReturnPercent: 0,
      years: 10,
    });

    expect(result).toContain('₹6,00,000.00');
    expect(result).toContain('₹0.00');
  });

  it('handles an extremely small positive return rate', async () => {
    const result = await sipCalculator.invoke({
      monthlyAmount: 5000,
      annualReturnPercent: 1e-14,
      years: 10,
    });

    expect(result).toContain('₹6,00,000.00');
    expect(result).not.toContain('NaN');
    expect(result).not.toContain('Infinity');
  });

  it('rejects inputs outside the accepted ranges', async () => {
    await expect(
      sipCalculator.invoke({
        monthlyAmount: 0,
        annualReturnPercent: 12,
        years: 10,
      }),
    ).rejects.toThrow();

    await expect(
      sipCalculator.invoke({
        monthlyAmount: 5000,
        annualReturnPercent: 51,
        years: 10,
      }),
    ).rejects.toThrow();

    await expect(
      sipCalculator.invoke({
        monthlyAmount: 5000,
        annualReturnPercent: 12,
        years: 51,
      }),
    ).rejects.toThrow();
  });
});
