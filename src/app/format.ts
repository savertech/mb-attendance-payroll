export const fmtTime = (d: Date | null) =>
  d ? d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }) : "—";
export const fmtNow = (d: Date) =>
  d.toLocaleString("en-PH", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" });
export const STATUS_LABEL = {
  on_duty: "On duty",
  clocked_out: "Clocked out",
  late_not_in: "Not in yet (late)",
  absent: "Absent",
  scheduled: "Scheduled",
  day_off: "Day off",
} as const;
export const peso = (n: number) =>
  n.toLocaleString("en-PH", { style: "currency", currency: "PHP", minimumFractionDigits: 2 });
