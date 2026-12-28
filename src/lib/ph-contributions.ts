// Philippine mandatory contributions and withholding tax.
// Rates as of 2025 (verify yearly; the app stores these as editable settings and these are the defaults).
// - SSS: 15% of Monthly Salary Credit (MSC 5,000-35,000 in 500 steps); employee 5%, employer 10%.
// - PhilHealth: 5% of monthly basic salary (floor 10,000, ceiling 100,000); split 50/50.
// - Pag-IBIG: 2% employee / 2% employer of up to 10,000 monthly compensation (1% employee if <= 1,500).
// - Withholding tax: TRAIN law semi-monthly table effective 2023 onward.

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface Contribution {
  employee: number;
  employer: number;
}

export interface SssConfig {
  minMsc: number;
  maxMsc: number;
  step: number;
  employeeRate: number;
  employerRate: number;
}
export const SSS_2025: SssConfig = { minMsc: 5000, maxMsc: 35000, step: 500, employeeRate: 0.05, employerRate: 0.1 };

export function sssMsc(monthlyComp: number, c: SssConfig = SSS_2025): number {
  const msc = c.step * Math.round(monthlyComp / c.step);
  return Math.min(c.maxMsc, Math.max(c.minMsc, msc));
}

export function sss(monthlyComp: number, c: SssConfig = SSS_2025): Contribution {
  if (monthlyComp <= 0) return { employee: 0, employer: 0 };
  const msc = sssMsc(monthlyComp, c);
  return { employee: r2(msc * c.employeeRate), employer: r2(msc * c.employerRate) };
}

export interface PhilHealthConfig {
  rate: number;
  floor: number;
  ceiling: number;
}
export const PHILHEALTH_2025: PhilHealthConfig = { rate: 0.05, floor: 10000, ceiling: 100000 };

export function philhealth(monthlyBasic: number, c: PhilHealthConfig = PHILHEALTH_2025): Contribution {
  if (monthlyBasic <= 0) return { employee: 0, employer: 0 };
  const premium = Math.min(c.ceiling, Math.max(c.floor, monthlyBasic)) * c.rate;
  const half = r2(premium / 2);
  return { employee: half, employer: r2(premium - half) };
}

export interface PagibigConfig {
  maxBase: number;
  lowThreshold: number;
  lowEmployeeRate: number;
  employeeRate: number;
  employerRate: number;
}
export const PAGIBIG_2024: PagibigConfig = {
  maxBase: 10000,
  lowThreshold: 1500,
  lowEmployeeRate: 0.01,
  employeeRate: 0.02,
  employerRate: 0.02,
};

export function pagibig(monthlyComp: number, c: PagibigConfig = PAGIBIG_2024): Contribution {
  if (monthlyComp <= 0) return { employee: 0, employer: 0 };
  const base = Math.min(c.maxBase, monthlyComp);
  const eeRate = monthlyComp <= c.lowThreshold ? c.lowEmployeeRate : c.employeeRate;
  return { employee: r2(base * eeRate), employer: r2(base * c.employerRate) };
}

export interface TaxBracket {
  over: number;
  fixed: number;
  rate: number;
}
// Semi-monthly withholding tax table (TRAIN, 2023 onward).
export const TAX_SEMI_MONTHLY_2023: TaxBracket[] = [
  { over: 0, fixed: 0, rate: 0 },
  { over: 10417, fixed: 0, rate: 0.15 },
  { over: 16667, fixed: 937.5, rate: 0.2 },
  { over: 33333, fixed: 4270.7, rate: 0.25 },
  { over: 83333, fixed: 16770.7, rate: 0.3 },
  { over: 333333, fixed: 91770.7, rate: 0.35 },
];

// Weekly withholding tax table (TRAIN, 2023 onward), for weekly pay groups.
export const TAX_WEEKLY_2023: TaxBracket[] = [
  { over: 0, fixed: 0, rate: 0 },
  { over: 4808, fixed: 0, rate: 0.15 },
  { over: 7692, fixed: 432.6, rate: 0.2 },
  { over: 15385, fixed: 1971.2, rate: 0.25 },
  { over: 38462, fixed: 7740.45, rate: 0.3 },
  { over: 153846, fixed: 42355.65, rate: 0.35 },
];

export function withholdingTax(taxable: number, table: TaxBracket[] = TAX_SEMI_MONTHLY_2023): number {
  if (taxable <= 0) return 0;
  let b = table[0];
  for (const t of table) if (taxable > t.over) b = t;
  return r2(b.fixed + (taxable - b.over) * b.rate);
}
