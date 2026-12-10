import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentAccount } from "@/lib/accounts";
import { manilaDate } from "@/lib/attendance";
import { cutoffFor, cutoffLabel, stepCutoff } from "@/lib/deductions";
import { loadCutoffRules, saveCutoffRules } from "@/lib/cutoff-settings";
import { DEFAULT_RULES, rulesProblems, type CutoffRules, type Period } from "@/lib/periods";

export const dynamic = "force-dynamic";

const PAGE = "/settings/payroll-cutoff";

function rulesFrom(get: (k: string) => string | null | undefined): CutoffRules {
  const n = (k: string) => Number(get(k));
  return {
    firstStartDay: n("first_start_day"), firstEndDay: n("first_end_day"),
    pay1Day: n("pay1_day"), pay1NextMonth: get("pay1_next_month") === "1",
    pay2Day: n("pay2_day"), pay2NextMonth: get("pay2_next_month") === "1",
  };
}

async function save(fd: FormData) {
  "use server";
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/login");
  const r = rulesFrom((k) => fd.get(k) as string | null);
  const problems = rulesProblems(r);
  if (problems.length) redirect(`${PAGE}?error=${encodeURIComponent(problems.join(" "))}`);
  await saveCutoffRules(r, me.id);
  revalidatePath("/payroll");
  redirect(`${PAGE}?msg=${encodeURIComponent("Cut-off days saved. They apply to payroll periods you open from now on.")}`);
}

const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
const PAY_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

function upcoming(rules: CutoffRules, count = 6): Period[] {
  let p = cutoffFor(manilaDate(new Date()), rules);
  const out: Period[] = [];
  for (let i = 0; i < count; i++) { out.push(p); p = stepCutoff(p, 1, rules); }
  return out;
}

export default async function PayrollCutoffSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const me = await currentAccount();
  if (!me || me.role !== "admin") redirect("/");
  const saved = await loadCutoffRules();
  const previewing = sp.preview === "1";
  const shown = previewing ? rulesFrom((k) => sp[k]) : saved;
  const problems = previewing ? rulesProblems(shown) : [];
  const rules = problems.length ? saved : shown;
  const second = `${ord(rules.firstEndDay + 1)} to ${rules.firstStartDay === 1 ? "end of the month" : `${ord(rules.firstStartDay - 1)}`}`;
  const isDefault = JSON.stringify(saved) === JSON.stringify(DEFAULT_RULES);

  return (
    <>
      {sp.msg && <p className="notice success">{sp.msg}</p>}
      {(sp.error || problems.length > 0) && <p className="notice error">{sp.error ?? problems.join(" ")}</p>}
      <section className="card stack">
        <h2>Payroll cut-off days</h2>
        <p className="muted">
          Set which days each semi-monthly payroll covers and when it is paid. Payroll periods already opened keep their dates;
          these days apply to periods you open from now on in <Link className="link" href="/payroll">Payroll → Payroll Cut-off</Link>. When you switch, the first new payroll starts the day after the last opened one ends, so no day is paid twice or skipped.
          {isDefault && " You are using the standard 1st–15th and 16th–end of month."}
        </p>
        <form action={save} className="cutoff-form" key={JSON.stringify(shown)}>
          <fieldset>
            <legend>1st cut-off</legend>
            <label>From day
              <select name="first_start_day" defaultValue={shown.firstStartDay}>{DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>To day
              <select name="first_end_day" defaultValue={shown.firstEndDay}>{DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>Paid on
              <select name="pay1_day" defaultValue={shown.pay1Day}>{PAY_DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>of
              <select name="pay1_next_month" defaultValue={shown.pay1NextMonth ? "1" : "0"}>
                <option value="0">the month the cut-off ends</option>
                <option value="1">the following month</option>
              </select>
            </label>
          </fieldset>
          <fieldset>
            <legend>2nd cut-off</legend>
            <p className="muted small-note">Covers the remaining days: {second}.</p>
            <label>Paid on
              <select name="pay2_day" defaultValue={shown.pay2Day}>{PAY_DAYS.map((d) => <option key={d} value={d}>{ord(d)}</option>)}</select>
            </label>
            <label>of
              <select name="pay2_next_month" defaultValue={shown.pay2NextMonth ? "1" : "0"}>
                <option value="0">the month the cut-off ends</option>
                <option value="1">the following month</option>
              </select>
            </label>
          </fieldset>
          <p className="muted small-note">
            If the &quot;from&quot; day is after the &quot;to&quot; day (for example 26th to 10th), the 1st cut-off starts in the previous month.
            A pay day past the end of a short month falls on its last day.
          </p>
          <div className="inline">
            <button type="submit" formAction={PAGE} formMethod="get" name="preview" value="1" className="secondary">Preview</button>
            <button type="submit">Save cut-off days</button>
          </div>
        </form>
      </section>
      <section className="card stack">
        <h2>{previewing && !problems.length ? "Preview (not saved yet)" : "Next cut-offs"}</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Cut-off</th><th>Covers</th><th className="num">Days</th><th>Pay date</th></tr></thead>
            <tbody>
              {upcoming(rules).map((p) => (
                <tr key={p.start}>
                  <td>{p.cutoff === 1 ? "1st" : "2nd"}</td>
                  <td>{cutoffLabel(p)}</td>
                  <td className="num">{(new Date(p.end).getTime() - new Date(p.start).getTime()) / 86_400_000 + 1}</td>
                  <td>{fmt(p.payDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
