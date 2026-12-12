import { admsDevice, text } from "@/lib/adms";
import { autoCatchUp, logTraffic, takeCommands } from "@/lib/adms-commands";

export const dynamic = "force-dynamic";

// Devices poll this every few seconds. We answer with commands queued on the Devices page (e.g. re-send punches), else OK.
// The app also asks each device by itself for punches it may still hold: after it was offline, and every few hours.
export async function GET(req: Request) {
  const sn = new URL(req.url).searchParams.get("SN");
  const device = await admsDevice(sn, req);
  if (!device) return text("UNKNOWN DEVICE", 403);
  try {
    await autoCatchUp(device.id, device.prevSeen);
  } catch (e) {
    console.warn("[adms] automatic catch-up not queued", e);
  }
  const cmds = await takeCommands(device.id);
  if (!cmds.length) return text("OK");
  const reply = cmds.join("\n");
  await logTraffic(req, "", reply);
  return text(reply);
}
