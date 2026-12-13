// Date window for the Manual Time Entry "Recent kiosk and manual entries" list.
import type { CutoffRules, Period } from "./periods";
import { cutoffByStart, cutoffLabel } from "./deductions";

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`));

export interface EntryWindow { start: string; end: string; label: string; cutoff?: string }

/**
 * A picked cut-off wins; otherwise From/To (one of them alone = that single day; swapped dates are put in order).
 * Null = no filter, so the page keeps its default "last 3 days" view.
 */
export function entryWindow(q: { cutoff?: string; from?: string; to?: string }, rules: CutoffRules, payrolls: Period[]): EntryWindow | null {
  if (isDate(q.cutoff)) {
    const p = cutoffByStart(q.cutoff, rules, payrolls);
    if (p) return { start: p.start, end: p.end, label: `cut-off ${cutoffLabel(p)}`, cutoff: p.start };
  }
  const from = isDate(q.from) ? q.from : undefined;
  const to = isDate(q.to) ? q.to : undefined;
  if (!from && !to) return null;
  let [start, end] = [from ?? to!, to ?? from!];
  if (start > end) [start, end] = [end, start];
  return { start, end, label: start === end ? dayLabel(start) : cutoffLabel({ start, end }) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayLabel(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}
