import { redirect } from "next/navigation";

// Accounts moved under Settings; keep old links (and their messages) working.
export default async function OldAccounts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
  redirect("/settings/accounts" + (q.size ? `?${q}` : ""));
}
