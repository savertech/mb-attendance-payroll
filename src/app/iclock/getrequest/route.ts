import { admsDevice, text } from "@/lib/adms";

export const dynamic = "force-dynamic";

// Devices poll this for commands; we don't send any yet.
export async function GET(req: Request) {
  const sn = new URL(req.url).searchParams.get("SN");
  if (!(await admsDevice(sn, req))) return text("UNKNOWN DEVICE", 403);
  return text("OK");
}
