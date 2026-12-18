import { redirect } from "next/navigation";
import { SETTINGS_TABS } from "./tabs";

// /settings opens the first sub-tab; keeps old Stores & shifts links (and their messages) working.
export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") q.set(k, v);
  redirect(SETTINGS_TABS[0].href + (q.size ? `?${q}` : ""));
}
