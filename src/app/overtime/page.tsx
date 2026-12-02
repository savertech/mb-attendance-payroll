import { redirect } from "next/navigation";

// Overtime approvals moved under Payroll; keep old links (and their messages) working.
export default async function OldOvertime({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
  redirect("/payroll/overtime" + (q.size ? `?${q}` : ""));
}
