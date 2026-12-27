import { tool } from 'langchain';
import { z } from 'zod';

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
});

function roundToPaise(amount: number): number {
  return Math.round(amount * 100) / 100;
}

const schema = z.object({
  monthlyAmount: z
    .number()
    .finite()
    .gt(0)
    .max(10_000_000)
    .describe('Monthly SIP investment in rupees, greater than 0 and at most 10000000, e.g. 5000'),

  annualReturnPercent: z
    .number()
    .finite()
    .min(0)
    .max(50)
    .describe('Expected annual return percentage from 0 to 50, e.g. 12'),

  years: z
    .number()
    .int()
    .min(1)
    .max(50)
    .describe('Investment duration in whole years from 1 to 50, e.g. 10'),
});

function calculateSip(
  monthlyAmount: number,
  monthlyRate: number,
  totalMonths: number,
): number {
  if (monthlyRate === 0) {
    return monthlyAmount * totalMonths;
  }

  return (
    monthlyAmount *
    (Math.expm1(totalMonths * Math.log1p(monthlyRate)) / monthlyRate) *
    (1 + monthlyRate)
  );
}

export default tool(
  ({ monthlyAmount, annualReturnPercent, years }) => {
    const monthlyRate = annualReturnPercent / 12 / 100;
    const totalMonths = years * 12;

    const totalInvested = monthlyAmount * totalMonths;

    const finalValue = calculateSip(
      monthlyAmount,
      monthlyRate,
      totalMonths,
    );

    const estimatedGain = finalValue - totalInvested;

    return `Total invested: ${currencyFormatter.format(roundToPaise(totalInvested))}. Estimated gain: ${currencyFormatter.format(roundToPaise(estimatedGain))}. Final value: ${currencyFormatter.format(roundToPaise(finalValue))}. These are estimates only; actual returns are not guaranteed.`;
  },
  {
    name: 'sip_calculator',
    description:
      'Calculate the estimated final value, total invested amount, and estimated gain for a monthly SIP investment when the user provides the monthly investment, expected annual return, and investment duration.',
    schema,
  },
);
