"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { editDevice } from "./actions";

function Save() {
  const { pending } = useFormStatus();
  return <button type="submit" className="small-btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button>;
}

export type EditableDevice = { id: string; serial: string; vendor: string | null; model: string | null; storeId: string };

/** Edit button that opens an inline form: store, serial (network devices only) and model. */
export function EditDevice({ device, stores }: { device: EditableDevice; stores: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return <button type="button" className="secondary small-btn" onClick={() => setOpen(true)} aria-label={`Edit device ${device.serial}`}>Edit</button>;
  }
  const kiosk = device.vendor === "kiosk";
  const current = stores.some((s) => s.id === device.storeId);
  return (
    <form action={editDevice} className="device-edit">
      <input type="hidden" name="id" value={device.id} />
      {kiosk
        ? <label>Serial<input value={device.serial} disabled title="A time clock's serial is tied to the browser it was set up on" /></label>
        : <label>Serial<input name="serial" defaultValue={device.serial} required pattern="[A-Za-z0-9-]{4,40}" /></label>}
      <label>Store
        <select name="store_id" defaultValue={current ? device.storeId : ""} required>
          {!current && <option value="" disabled>Pick a store</option>}
          {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>Model (optional)<input name="model" defaultValue={device.model ?? ""} maxLength={60} placeholder="e.g. SpeedFace V5L" /></label>
      <p className="muted">Punches already recorded stay with the store they were made at. Only new punches count for the new store.</p>
      <div className="row-actions">
        <Save />
        <button type="button" className="secondary small-btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
