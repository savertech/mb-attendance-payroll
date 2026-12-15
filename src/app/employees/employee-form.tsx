"use client";
import { useActionState, useState } from "react";
import { saveEmployee } from "./actions";
import { DAYS, type FormValues } from "@/lib/employee-form";
import type { OvertimeRateRow, PayRate } from "@/lib/pay-rates";
import { OT_UNIT_LABEL } from "@/lib/rate-labels";

interface Opt { id: string; name: string }
interface StoreOpt extends Opt { payGroupId?: string | null }
interface ShiftOpt extends Opt { stores: string[] }
interface PayGroupOpt extends Opt { isDefault: boolean }

export function EmployeeForm({ initial, stores, shifts, statuses, rates, otRates, payGroups = [], id, allowCustom = true, readOnly = false }: { initial: FormValues; stores: StoreOpt[]; payGroups?: PayGroupOpt[]; shifts: ShiftOpt[]; statuses: string[]; rates: PayRate[]; otRates: OvertimeRateRow[]; id?: string; allowCustom?: boolean; readOnly?: boolean }) {
  const [state, action, pending] = useActionState(saveEmployee, null);
  const v = state?.values ?? initial;
  const val = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const rest = Array.isArray(v.rest_days) ? v.rest_days : v.rest_days ? [v.rest_days as string] : [];
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>{label}<input name={name} defaultValue={val(name)} {...props} /></label>
  );

  return (
    <form action={action} key={state?.n ?? 0} className="emp-form">
      {id && <input type="hidden" name="id" value={id} />}
      {state?.error && <p className="notice error">{state.error}</p>}
      {readOnly && <p className="notice">Read only: your account can&apos;t edit employee details (Settings → Accounts → Role Access).</p>}
      <fieldset disabled={readOnly} className="plain-fieldset">

      <fieldset className="card">
        <legend>Personal</legend>
        <div className="grid-form">
          {field("first_name", "First name *", { required: true, autoComplete: "off" })}
          {field("last_name", "Last name *", { required: true, autoComplete: "off" })}
          {field("birth_date", "Birth date", { type: "date" })}
          {field("phone", "Mobile number", { type: "tel", placeholder: "09xx xxx xxxx" })}
          {field("email", "Email", { type: "email" })}
          {field("address", "Address")}
          {field("emergency_contact", "Emergency contact")}
          {field("emergency_phone", "Emergency contact number", { type: "tel" })}
        </div>
      </fieldset>

      <fieldset className="card">
        <legend>Employment</legend>
        <div className="grid-form">
          {field("employee_no", "Employee no. *", { required: true, autoCapitalize: "characters", placeholder: "e.g. E0081" })}
          {field("position", "Position", { placeholder: "e.g. Cashier" })}
          <label>Employment status
            <select name="employment_status" defaultValue={val("employment_status")}>
              <option value="">Not set</option>
              {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
              {val("employment_status") && !statuses.includes(val("employment_status")) && <option value={val("employment_status")}>{val("employment_status")}</option>}
            </select>
          </label>
          <StoreShiftFields stores={stores} shifts={shifts} store={val("store_id")} shift={val("shift_id")} saved={typeof initial.shift_id === "string" ? initial.shift_id : ""} payGroups={payGroups} payGroup={val("pay_group")} />
          {field("hired_on", "Date hired", { type: "date" })}
          {field("device_user_id", "Biometric device ID", { placeholder: "User no. on the ZKTeco device" })}
          <StatusFields active={val("active") || "1"} separatedOn={val("separated_on")} hiredOn={val("hired_on")} />
        </div>
        <div className="days">
          <span className="muted">Rest days</span>
          {DAYS.map((d, i) => (
            <label key={d} className="check"><input type="checkbox" name="rest_days" value={i} defaultChecked={rest.includes(String(i))} />{d}</label>
          ))}
        </div>
      </fieldset>

      <fieldset className="card">
        <legend>Pay</legend>
        <div className="grid-form">
          <RateFields allowCustom={allowCustom} savedChoice={initial.pay_rate ? String(initial.pay_rate) : `custom-${String(initial.rate_type || "daily")}`} rates={rates} otRates={otRates} otChoice={val("overtime_rate")} choice={val("pay_rate") || `custom-${val("rate_type") || "daily"}`} amount={val("rate")} />
          {field("hours_per_day", "Hours per day (only if no shift)", { type: "number", min: "0", max: "24", step: "0.5", title: "Payroll always uses the paid hours of the employee's shift for the day (end - start - break). This number is used only when they have no shift; 0 = 8 hours." })}
          <label className="check"><input type="checkbox" name="minimum_wage_earner" defaultChecked={val("minimum_wage_earner") === "on" || val("minimum_wage_earner") === "1"} />Minimum wage earner (no withholding tax)</label>
        </div>
      </fieldset>

      <fieldset className="card">
        <legend>Government IDs</legend>
        <div className="grid-form">
          {field("sss_no", "SSS no.")}
          {field("philhealth_no", "PhilHealth no.")}
          {field("pagibig_no", "Pag-IBIG MID no.")}
          {field("tin", "TIN")}
        </div>
      </fieldset>

      <fieldset className="card">
        <legend>Notes</legend>
        <textarea name="notes" defaultValue={val("notes")} rows={3} />
      </fieldset>

      </fieldset>
      {!readOnly && <div className="toolbar"><button type="submit" disabled={pending}>{pending ? "Saving…" : id ? "Save changes" : "Add employee"}</button></div>}
    </form>
  );
}

/** Status plus separation date: the date is required (and only shown) for Separated / inactive. */
function StatusFields({ active: initialActive, separatedOn, hiredOn }: { active: string; separatedOn: string; hiredOn: string }) {
  const [active, setActive] = useState(initialActive);
  const separated = active === "0";
  return (
    <>
      <label>Status
        <select name="active" value={active} onChange={(e) => setActive(e.target.value)}>
          <option value="1">Active</option>
          <option value="0">Separated / inactive</option>
        </select>
      </label>
      {separated && (
        <label>Separation date *
          <input name="separated_on" type="date" defaultValue={separatedOn} required min={hiredOn || undefined} />
          <span className="small-note muted">Last day of work. They stay in the payroll cut-off that has this date and are left out of every later cut-off, Overtime and Holiday pay.</span>
        </label>
      )}
    </>
  );
}

const pesoAmt = (a: string) => Number(a).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Rate type = a rate from Settings → Rates (fills in the amount, which then follows that rate) or a custom daily/hourly
 * amount typed by hand for this employee only.
 */
function RateFields({ rates, otRates, otChoice, choice: initialChoice, amount: initialAmount, allowCustom, savedChoice }: { rates: PayRate[]; otRates: OvertimeRateRow[]; otChoice: string; choice: string; amount: string; allowCustom: boolean; savedChoice: string }) {
  const [choice, setChoice] = useState(initialChoice);
  const [amount, setAmount] = useState(initialAmount);
  const picked = rates.find((r) => r.id === choice);
  const basis = picked ? picked.basis : choice === "custom-hourly" ? "hourly" : "daily";
  // Role Access "Custom Rate Type" denied: custom choices are hidden, except the custom rate an existing employee already has,
  // which stays as it is (read-only) until a rate from Settings → Rates is picked.
  const keepOnly = !allowCustom && !picked && choice === savedChoice ? choice : null;
  const locked = !!picked || !!keepOnly;
  const shown = picked ? picked.amount : amount;
  return (
    <>
      <label>Rate type *
        <select name="pay_rate" value={choice} required onChange={(e) => {
          const r = rates.find((x) => x.id === e.target.value);
          if (r) setAmount(r.amount); // a custom amount starts from the last rate picked
          setChoice(e.target.value);
        }}>
          {rates.length > 0 && (
            <optgroup label="Rates (Settings → Rates)">
              {rates.map((r) => <option key={r.id} value={r.id}>{r.name} (₱{pesoAmt(r.amount)}/{r.basis === "daily" ? "day" : "hr"})</option>)}
            </optgroup>
          )}
          {allowCustom ? (
            <optgroup label="Custom amount for this employee">
              <option value="custom-daily">Custom daily rate</option>
              <option value="custom-hourly">Custom hourly rate</option>
            </optgroup>
          ) : savedChoice.startsWith("custom-") && (
            <optgroup label="Current custom amount (can't be changed)">
              <option value={savedChoice}>{savedChoice === "custom-hourly" ? "Custom hourly rate" : "Custom daily rate"}</option>
            </optgroup>
          )}
        </select>
      </label>
      <input type="hidden" name="rate_type" value={basis} />
      <label>Rate (₱/{basis === "daily" ? "day" : "hour"}) *
        <input name="rate" type="number" min="0.01" step="0.01" required value={shown} readOnly={locked}
          onChange={(e) => setAmount(e.target.value)} className={locked ? "readonly" : undefined} />
        {keepOnly && <span className="small-note muted">Your account can&apos;t change custom rates. Pick a rate from Settings → Rates to change it.</span>}
        {picked && <span className="small-note muted">Set by the rate. Change it on Settings → Rates, or pick a custom rate.</span>}
      </label>
      {(() => {
        const otLabel = (o: OvertimeRateRow) => `${o.name} (₱${pesoAmt(o.amount)} ${OT_UNIT_LABEL[o.unit]})`;
        if (picked) {
          // Overtime rate comes from the Rate type.
          const o = otRates.find((x) => x.id === picked.overtime_rate_id);
          return (
            <label>Overtime rate
              <input value={o ? otLabel(o) : "No overtime rate"} readOnly className="readonly" />
              <span className="small-note muted">Linked to the rate type on Settings → Rates.{o ? "" : " Approved overtime is not paid."}</span>
            </label>
          );
        }
        return (
          <label>Overtime rate
            {keepOnly && <input type="hidden" name="overtime_rate" value={otChoice} />}
            <select name={keepOnly ? undefined : "overtime_rate"} defaultValue={otChoice} disabled={!!keepOnly}>
              <option value="">No overtime rate</option>
              {otRates.map((o) => <option key={o.id} value={o.id}>{otLabel(o)}</option>)}
            </select>
            <span className="small-note muted">For this custom amount. Pays approved overtime in whole blocks.</span>
          </label>
        );
      })()}
    </>
  );
}

/** Store + usual shift. The shift list follows the chosen store: only shifts set for it (none set = all stores). */
function StoreShiftFields({ stores, shifts, store, shift, saved, payGroups, payGroup }: { stores: StoreOpt[]; shifts: ShiftOpt[]; store: string; shift: string; saved: string; payGroups: PayGroupOpt[]; payGroup: string }) {
  const [storeId, setStoreId] = useState(store);
  const [shiftId, setShiftId] = useState(shift);
  const fits = (s: ShiftOpt, st: string) => s.stores.length === 0 || !st || s.stores.includes(st);
  const choices = shifts.filter((s) => fits(s, storeId));
  // A saved shift that isn't set for the store stays selectable (marked) so opening the profile doesn't change it.
  const keep = saved && shiftId === saved && !choices.some((s) => s.id === saved) ? shifts.find((s) => s.id === saved) : undefined;
  return (
    <>
      <label>Store *
        <select name="store_id" value={storeId} required onChange={(ev) => {
          const next = ev.target.value;
          setStoreId(next);
          const cur = shifts.find((s) => s.id === shiftId);
          if (cur && !fits(cur, next)) setShiftId("");
        }}>
          <option value="">Choose…</option>
          {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>Shift
        <select name="shift_id" value={shiftId} onChange={(ev) => setShiftId(ev.target.value)}>
          <option value="">No fixed shift</option>
          {choices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          {keep && <option value={keep.id}>{keep.name} (not set for this store)</option>}
        </select>
      </label>
      {payGroups.length > 0 && (() => {
        // The store's pay group, which the employee follows unless another one is picked here.
        const st = stores.find((s) => s.id === storeId);
        const storeGroup = payGroups.find((g) => g.id === st?.payGroupId) ?? payGroups.find((g) => g.isDefault);
        return (
          <label>Pay group
            <select name="pay_group" defaultValue={payGroup}>
              <option value="">Same as store{storeGroup ? ` (${storeGroup.name})` : ""}</option>
              {payGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
        );
      })()}
    </>
  );
}
