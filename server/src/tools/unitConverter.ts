import { tool } from 'langchain';
import { z } from 'zod';

// Size of one unit in the base unit of its kind: metres for length, kilograms for mass.
const length = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 };
const mass = { mg: 0.000001, g: 0.001, kg: 1, oz: 0.028349523125, lb: 0.45359237 };
// Temperature scales have different zero points, so they convert through Celsius instead of a factor.
const temperature = {
  c: { toCelsius: (value: number) => value, fromCelsius: (value: number) => value },
  f: {
    // Multiplying by 5 / 9 directly avoids overflowing before the division for very large values.
    toCelsius: (value: number) => (value - 32) * (5 / 9),
    fromCelsius: (value: number) => value * (9 / 5) + 32,
  },
  k: { toCelsius: (value: number) => value - 273.15, fromCelsius: (value: number) => value + 273.15 },
};

type Unit = keyof typeof length | keyof typeof mass | keyof typeof temperature;

const units = [...Object.keys(length), ...Object.keys(mass), ...Object.keys(temperature)] as [
  Unit,
  ...Unit[],
];

// Length and mass both convert with factors, so one loop handles both kinds.
const factorTables: Record<string, number>[] = [length, mass];

function convert(value: number, from: Unit, to: Unit): number {
  for (const factors of factorTables) {
    if (from in factors && to in factors) {
      // Using the ratio keeps the intermediate value small, so only a truly too-large result overflows.
      return value * (factors[from] / factors[to]);
    }
  }
  if (from in temperature && to in temperature) {
    const celsius = temperature[from as keyof typeof temperature].toCelsius(value);
    return temperature[to as keyof typeof temperature].fromCelsius(celsius);
  }
  throw new Error(`Cannot convert ${from} to ${to}. Use two units of length, mass, or temperature.`);
}

/** Converts common length, mass, and temperature units without calling an external service. */
export default tool(
  ({ value, from, to }) => {
    const result = convert(value, from, to);
    if (!Number.isFinite(result)) {
      throw new Error('The converted value is too large to represent.');
    }
    // 12 significant digits hides floating-point noise such as 211.99999999999997.
    return `${value} ${from} = ${Number(result.toPrecision(12))} ${to}`;
  },
  {
    name: 'unit_converter',
    description:
      'Convert a number between units of length (mm, cm, m, km, in, ft, yd, mi), mass (mg, g, kg, oz, lb), or temperature (c, f, k). Use it whenever the user asks for a unit conversion instead of estimating.',
    schema: z.object({
      value: z.number().describe('Finite number to convert, e.g. 5 or -40'),
      from: z.enum(units).describe('Unit of the input value, e.g. km'),
      to: z.enum(units).describe('Target unit of the same kind, e.g. mi'),
    }),
  },
);
