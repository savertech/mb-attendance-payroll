// Semi-monthly cutoffs. The days each cutoff covers and its pay day come from Settings → Payroll Cut-off.
// Default: cutoff 1 = 1st–15th, paid on the 15th; cutoff 2 = 16th–month end, paid on the 30th (last day in February).

export interface Period {
  start: string;
  end: string;
  payDate: string;
  cutoff: 1 | 2;
}

/**
 * Cutoff 1 of a month covers `firstStartDay`..`firstEndDay`; when the start day is after the end day it begins in the
 * previous month (e.g. 26th–10th). Cutoff 2 covers the days in between (day after cutoff 1 ends up to the day before the
 * next cutoff 1 starts). Pay dates fall on the pay day of the month the cutoff ends in (or the month after), capped at
 * that month's last day.
 */
export interface CutoffRules {
  firstStartDay: number;
  firstEndDay: number;
  pay1Day: number;
  pay1NextMonth: boolean;
  pay2Day: number;
  pay2NextMonth: boolean;
}

export const DEFAULT_RULES: CutoffRules = { firstStartDay: 1, firstEndDay: 15, pay1Day: 15, pay1NextMonth: false, pay2Day: 30, pay2NextMonth: false };

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
/** Date string for y/m/d, normalising month overflow (m may be 0 or 13); d is capped at the month's last day. */
function ymd(y: number, m: number, d: number): string {
  const t = new Date(Date.UTC(y, m - 1, 1));
  const yy = t.getUTCFullYear(), mm = t.getUTCMonth() + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(d, lastDay(yy, mm)))}`;
}
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function payDate(end: string, day: number, nextMonth: boolean): string {
  const [y, m] = end.split("-").map(Number);
  return ymd(y, m + (nextMonth ? 1 : 0), day);
}

function firstStart(y: number, m: number, r: CutoffRules): string {
  return r.firstStartDay <= r.firstEndDay ? ymd(y, m, r.firstStartDay) : ymd(y, m - 1, r.firstStartDay);
}

export function periodFor(year: number, month: number, cutoff: 1 | 2, r: CutoffRules = DEFAULT_RULES): Period {
  if (cutoff === 1) {
    const end = ymd(year, month, r.firstEndDay);
    return { start: firstStart(year, month, r), end, payDate: payDate(end, r.pay1Day, r.pay1NextMonth), cutoff };
  }
  const start = addDays(ymd(year, month, r.firstEndDay), 1);
  const end = addDays(firstStart(year, month + 1, r), -1);
  return { start, end, payDate: payDate(end, r.pay2Day, r.pay2NextMonth), cutoff };
}

/** Problems with a set of rules, or [] if they are usable. */
export function rulesProblems(r: CutoffRules): string[] {
  const out: string[] = [];
  const day = (n: number) => Number.isInteger(n) && n >= 1 && n <= 28;
  if (!day(r.firstStartDay) || !day(r.firstEndDay)) out.push("Cut-off days must be between 1 and 28, so they exist in every month.");
  if (!Number.isInteger(r.pay1Day) || r.pay1Day < 1 || r.pay1Day > 31 || !Number.isInteger(r.pay2Day) || r.pay2Day < 1 || r.pay2Day > 31)
    out.push("Pay days must be between 1 and 31.");
  if (out.length) return out;
  const len = (p: Period) => datesBetween(p.start, p.end).length;
  for (const [y, m] of [[2026, 2], [2026, 3], [2026, 1]]) {
    if (len(periodFor(y, m, 1, r)) < 7 || len(periodFor(y, m, 2, r)) < 7) {
      out.push("Each cut-off must cover at least 7 days.");
      break;
    }
  }
  return out;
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
