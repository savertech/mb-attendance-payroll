import { manilaDate } from "@/lib/attendance";
import { cutoffFor, stepCutoff } from "@/lib/deductions";
import { DEFAULT_RULES, type CutoffRules } from "@/lib/periods";
import { isDate } from "@/lib/week";

export interface UtOtParams { from: string; to: string; store: string; all: boolean }

/** Defaults to the current payroll cutoff. */
export function readParams(sp: Record<string, string | undefined>, rules: CutoffRules = DEFAULT_RULES): UtOtParams {
  const today = manilaDate(new Date());
  const cur = cutoffFor(today, rules);
  const from = isDate(sp.from) ? sp.from : cur.start;
  const to = isDate(sp.to) ? sp.to : today < cur.end ? today : cur.end;
  return { from, to: to < from ? from : to, store: /^[0-9a-f-]{36}$/i.test(sp.store ?? "") ? sp.store! : "", all: sp.all === "1" };
}

export function cutoffs(rules: CutoffRules = DEFAULT_RULES) {
  const cur = cutoffFor(manilaDate(new Date()), rules);
  return { cur, prev: stepCutoff(cur, -1, rules) };
}
