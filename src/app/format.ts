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
/** "15:00" -> "3:00 PM". Anything that is not a clock time is returned unchanged. */
export const time12 = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h = Number(m[1]) % 24;
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
};
/** Shift label "15:00–01:00" -> "3:00 PM–1:00 AM"; "Day off" / "No shift" unchanged. */
export const shift12 = (label: string) => label.split("–").map(time12).join("–");
