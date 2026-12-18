import { admsDevice, text } from "@/lib/adms";
import { logTraffic, markCommandsDone } from "@/lib/adms-commands";

export const dynamic = "force-dynamic";

// The device reports the result of each command it ran: "ID=12&Return=0&CMD=DATA".
export async function POST(req: Request) {
  const sn = new URL(req.url).searchParams.get("SN");
  const body = await req.text();
  const device = await admsDevice(sn, req);
  if (device) await markCommandsDone(device.id, body);
  await logTraffic(req, body, "OK");
  return text("OK");
}
