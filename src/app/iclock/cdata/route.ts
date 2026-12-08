import { admsDevice, admsHandshake, text } from "@/lib/adms";
import { insertPunches } from "@/lib/punch-store";
import { parseAttLog } from "@/lib/zk-import";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sn = new URL(req.url).searchParams.get("SN");
  if (!(await admsDevice(sn, req))) return text("UNKNOWN DEVICE", 403);
  return text(admsHandshake(sn!));
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const sn = url.searchParams.get("SN");
  const device = await admsDevice(sn, req);
  if (!device) return text("UNKNOWN DEVICE", 403);
  const body = await req.text();
  if ((url.searchParams.get("table") ?? "").toUpperCase() !== "ATTLOG") return text("OK"); // OPERLOG, ATTPHOTO, etc.
  const { punches } = parseAttLog(body);
  if (punches.length) await insertPunches(punches, { deviceId: device.id, source: "device", method: "zkteco" });
  return text(`OK: ${punches.length}`);
}
