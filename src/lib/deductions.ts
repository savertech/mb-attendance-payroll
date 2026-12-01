// Helpers for Payroll > Deductions: cutoffs are identified by their start date (YYYY-MM-01 or YYYY-MM-16).
import { periodFor, type Period } from "./periods";

export function periodFromStart(start: string): Period | null {
  const m = /^(\d{4})-(\d{2})-(01|16)$/.exec(start);
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return periodFor(Number(m[1]), month, m[3] === "01" ? 1 : 2);
}

export function cutoffFor(date: string): Period {
  const [y, m, d] = date.split("-").map(Number);
  return periodFor(y, m, d <= 15 ? 1 : 2);
}

/** Cutoffs around today, oldest first: `back` before the current one and `ahead` after it. */
export function cutoffOptions(today: string, back = 2, ahead = 3): Period[] {
  const cur = cutoffFor(today);
  let [y, m] = cur.start.split("-").map(Number);
  let c: 1 | 2 = cur.cutoff;
  const step = (dir: 1 | -1) => {
    if (dir === 1) { if (c === 1) c = 2; else { c = 1; m++; if (m > 12) { m = 1; y++; } } }
    else { if (c === 2) c = 1; else { c = 2; m--; if (m < 1) { m = 12; y--; } } }
  };
  for (let i = 0; i < back; i++) step(-1);
  const out: Period[] = [];
  for (let i = 0; i < back + 1 + ahead; i++) { out.push(periodFor(y, m, c)); step(1); }
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 1–15, 2026" */
export function cutoffLabel(p: Period): string {
  const [y, m, d1] = p.start.split("-").map(Number);
  const d2 = Number(p.end.slice(8, 10));
  return `${MONTHS[m - 1]} ${d1}–${d2}, ${y}`;
}
