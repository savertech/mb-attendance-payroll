"use client";
import { useActionState, useState } from "react";
import { saveEmployee } from "./actions";
import { DAYS, type FormValues } from "@/lib/employee-form";

interface Opt { id: string; name: string }

export function EmployeeForm({ initial, stores, shifts, statuses, id }: { initial: FormValues; stores: Opt[]; shifts: Opt[]; statuses: string[]; id?: string }) {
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
          <label>Store *
            <select name="store_id" defaultValue={val("store_id")} required>
              <option value="">Choose…</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>Shift
            <select name="shift_id" defaultValue={val("shift_id")}>
              <option value="">No fixed shift</option>
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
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
          <label>Rate type *
            <select name="rate_type" defaultValue={val("rate_type") || "daily"}>
              <option value="daily">Daily rate</option>
              <option value="hourly">Hourly rate</option>
            </select>
          </label>
          {field("rate", "Rate (₱) *", { type: "number", min: "0.01", step: "0.01", required: true })}
          {field("hours_per_day", "Hours per day", { type: "number", min: "1", max: "24", step: "0.5" })}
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

      <div className="toolbar"><button type="submit" disabled={pending}>{pending ? "Saving…" : id ? "Save changes" : "Add employee"}</button></div>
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
