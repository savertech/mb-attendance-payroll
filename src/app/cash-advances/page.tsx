import { redirect } from "next/navigation";

// Cash advances moved under Payroll; keep old links and bookmarks working.
export default function OldCashAdvances() {
  redirect("/payroll/cash-advances");
}
