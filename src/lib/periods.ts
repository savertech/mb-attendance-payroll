// Semi-monthly cutoffs: cutoff 1 = 1st-15th, paid on the 15th; cutoff 2 = 16th-month end, paid on the 30th
// (or the last day of the month in February).

export interface Period {
  start: string;
  end: string;
  payDate: string;
  cutoff: 1 | 2;
}

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12

export function periodFor(year: number, month: number, cutoff: 1 | 2): Period {
  const ym = `${year}-${pad(month)}`;
  if (cutoff === 1) return { start: `${ym}-01`, end: `${ym}-15`, payDate: `${ym}-15`, cutoff };
  const last = lastDay(year, month);
  return { start: `${ym}-16`, end: `${ym}-${pad(last)}`, payDate: `${ym}-${pad(Math.min(30, last))}`, cutoff };
}

export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  while (d <= e) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export const dayOfWeek = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
