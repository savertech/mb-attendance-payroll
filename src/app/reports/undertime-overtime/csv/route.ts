import { loadCutoffRules } from "@/lib/cutoff-settings";
import { undertimeOvertime } from "@/lib/reports";
import { readParams } from "../params";

export const dynamic = "force-dynamic";

const cell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
};
const hours = (min: number) => (min / 60).toFixed(2);

export async function GET(req: Request) {
  const p = readParams(Object.fromEntries(new URL(req.url).searchParams), await loadCutoffRules());
  let rows;
  try {
    rows = await undertimeOvertime(p.from, p.to, p.store || undefined);
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Bad request", { status: 400 });
  }
  if (!p.all) rows = rows.filter((r) => r.undertimeMinutes || r.otMinutes || r.lateMinutes);
  const lines = [
    ["Employee no.", "Name", "Store", "Days worked", "Late (h)", "Undertime (h)", "OT worked (h)", "OT approved (h)", "OT pending (h)", "OT rejected (h)"],
    ...rows.map((r) => [r.employeeNo, r.name, r.store, r.daysWorked, hours(r.lateMinutes), hours(r.undertimeMinutes), hours(r.otMinutes), hours(r.otApprovedMinutes), hours(r.otPendingMinutes), hours(r.otRejectedMinutes)]),
  ];
  const body = "﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="undertime-overtime_${p.from}_to_${p.to}.csv"`,
    },
  });
}
