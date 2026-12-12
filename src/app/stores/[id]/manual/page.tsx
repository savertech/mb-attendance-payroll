import { redirect } from "next/navigation";

/** Moved to Payroll → Manual Time Entry; old links keep working. */
export default async function OldManual({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/payroll/manual-entry?store=${encodeURIComponent(id)}`);
}
