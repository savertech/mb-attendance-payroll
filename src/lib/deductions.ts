// Helpers for cutoffs: they are identified by their start date and follow the rules from Settings → Payroll Cut-off.
import { DEFAULT_RULES, dayOfWeek, isWeekly, periodFor, weekFor, type CutoffRules, type Period } from "./periods";

/** The cutoff of `rules` that starts on `start`, or null. Falls back to the default 1–15 / 16–end cutoffs. */
export function periodFromStart(start: string, rules: CutoffRules = DEFAULT_RULES): Period | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  if (isWeekly(rules)) return dayOfWeek(start) === (rules.weekStartDay ?? 1) ? weekFor(start, rules) : null;
  for (const r of rules === DEFAULT_RULES ? [rules] : [rules, DEFAULT_RULES]) {
    for (const [yy, mm] of [[y, mo], [y, mo + 1]]) {
      const ny = mm > 12 ? yy + 1 : yy, nm = mm > 12 ? 1 : mm;
      for (const c of [1, 2] as const) {
        const p = periodFor(ny, nm, c, r);
        if (p.start === start) return p;
      }
    }
  }
  return null;
}

/** The cutoff that contains `date`. */
export function cutoffFor(date: string, rules: CutoffRules = DEFAULT_RULES): Period {
  if (isWeekly(rules)) return weekFor(date, rules);
  const [y, m] = date.split("-").map(Number);
  for (const [yy, mm] of [[y, m - 1], [y, m], [y, m + 1]]) {
    const ny = mm > 12 ? yy + 1 : mm < 1 ? yy - 1 : yy, nm = mm > 12 ? 1 : mm < 1 ? 12 : mm;
    for (const c of [1, 2] as const) {
      const p = periodFor(ny, nm, c, rules);
      if (p.start <= date && date <= p.end) return p;
    }
  }
  return periodFor(y, m, 1, rules); // not reachable with valid rules
}

/** The cutoff right before or after `p`. */
export function stepCutoff(p: Period, dir: 1 | -1, rules: CutoffRules = DEFAULT_RULES): Period {
  return cutoffFor(dir === 1 ? addDays(p.end, 1) : addDays(p.start, -1), rules);
}
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Cutoffs around today, oldest first: `back` before the current one and `ahead` after it. */
export function cutoffOptions(today: string, back = 2, ahead = 3, rules: CutoffRules = DEFAULT_RULES): Period[] {
  let p = cutoffFor(today, rules);
  for (let i = 0; i < back; i++) p = stepCutoff(p, -1, rules);
  const out: Period[] = [];
  for (let i = 0; i < back + 1 + ahead; i++) { out.push(p); p = stepCutoff(p, 1, rules); }
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 1–15, 2026", or "Dec 26, 2026 – Jan 10, 2027" when a cutoff spans two months. */
export function cutoffLabel(p: Pick<Period, "start" | "end">): string {
  const [y1, m1, d1] = p.start.split("-").map(Number);
  const [y2, m2, d2] = p.end.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${MONTHS[m1 - 1]} ${d1}–${d2}, ${y1}`;
  if (y1 === y2) return `${MONTHS[m1 - 1]} ${d1} – ${MONTHS[m2 - 1]} ${d2}, ${y2}`;
  return `${MONTHS[m1 - 1]} ${d1}, ${y1} – ${MONTHS[m2 - 1]} ${d2}, ${y2}`;
}

/**
 * Cut-offs as people actually use them: payroll periods already opened keep their own dates (for example a shorter
 * transition period after the cut-off days were changed), so a rule cut-off that overlaps one is replaced by it.
 */
export function withPayrolls(list: Period[], payrolls: Period[]): Period[] {
  const out: Period[] = [];
  const add = (q: Period) => { if (!out.some((o) => o.start === q.start)) out.push(q); };
  for (const p of list) {
    payrolls.filter((q) => q.start <= p.end && q.end >= p.start).forEach(add);
    const fit = fitAfterPayrolls(p, payrolls);
    if (!fit.clash) add(fit.period);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** Like periodFromStart, but an opened payroll period with that start wins. */
export function cutoffByStart(start: string, rules: CutoffRules, payrolls: Period[]): Period | null {
  return payrolls.find((q) => q.start === start) ?? periodFromStart(start, rules);
}

/** The cut-off containing `date`: an opened payroll period if there is one, else from the rules. */
export function currentCutoff(date: string, rules: CutoffRules, payrolls: Period[]): Period {
  return payrolls.find((q) => q.start <= date && date <= q.end) ?? cutoffFor(date, rules);
}

/**
 * Where to start a new payroll for rule cut-off `p`: when an opened payroll overlaps only its first days (the cut-off
 * days were just changed), start the day after it so no day is paid twice. Returns null start when it can't fit.
 */
export function fitAfterPayrolls(p: Period, payrolls: Period[]): { period: Period; trimmedFrom?: Period; clash?: Period } {
  const same = payrolls.find((q) => q.start === p.start && q.end === p.end);
  if (same) return { period: same };
  const clashes = payrolls.filter((q) => q.start <= p.end && q.end >= p.start).sort((a, b) => b.end.localeCompare(a.end));
  if (!clashes.length) return { period: p };
  const last = clashes[0];
  if (clashes.every((q) => q.start < p.start) && last.end < p.end) {
    return { period: { ...p, start: addDays(last.end, 1) }, trimmedFrom: last };
  }
  return { period: p, clash: last };
}

/**
 * Cut-offs for report pickers, newest first, matching Payroll → Payroll Cut-off: every opened payroll period with its
 * own dates, then the current cut-off. Rule cut-offs from before the first opened payroll are left out (they were never
 * used). With no payroll opened yet, the last `back` rule cut-offs are listed.
 */
export function reportCutoffs(today: string, rules: CutoffRules, payrolls: Period[], back = 12): Period[] {
  const current = currentCutoff(today, rules, payrolls);
  const firstStart = payrolls.length ? payrolls.reduce((a, q) => (q.start < a ? q.start : a), payrolls[0].start) : "";
  const list = withPayrolls(cutoffOptions(today, back, 0, rules), payrolls)
    .filter((o) => o.start <= current.start && (!firstStart || o.start >= firstStart));
  if (!list.some((o) => o.start === current.start)) list.push(current);
  return list.sort((a, b) => b.start.localeCompare(a.start)).slice(0, back + 1);
}
