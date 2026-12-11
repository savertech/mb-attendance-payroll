import { admsDevice, admsHandshake, text } from "@/lib/adms";
import { logTraffic, receiveAttendance } from "@/lib/adms-commands";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sn = new URL(req.url).searchParams.get("SN");
  if (!(await admsDevice(sn, req))) return text("UNKNOWN DEVICE", 403);
  const reply = admsHandshake(sn!);
  await logTraffic(req, "", reply);
  return text(reply);
}

export async function POST(req: Request) {
  return receiveAttendance(req, new URL(req.url).searchParams.get("table"));
}
