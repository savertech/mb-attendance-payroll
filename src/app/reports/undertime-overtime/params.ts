import { manilaDate } from "@/lib/attendance";
import { periodFor } from "@/lib/periods";
import { isDate } from "@/lib/week";

export interface UtOtParams { from: string; to: string; store: string; all: boolean }

/** Defaults to the current payroll cutoff. */
export function readParams(sp: Record<string, string | undefined>): UtOtParams {
  const today = manilaDate(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const cur = periodFor(y, m, d <= 15 ? 1 : 2);
  const from = isDate(sp.from) ? sp.from : cur.start;
  const to = isDate(sp.to) ? sp.to : today < cur.end ? today : cur.end;
  return { from, to: to < from ? from : to, store: /^[0-9a-f-]{36}$/i.test(sp.store ?? "") ? sp.store! : "", all: sp.all === "1" };
}

export function cutoffs() {
  const today = manilaDate(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const cur = periodFor(y, m, d <= 15 ? 1 : 2);
  const prev = d <= 15 ? periodFor(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1, 2) : periodFor(y, m, 1);
  return { cur, prev };
}
