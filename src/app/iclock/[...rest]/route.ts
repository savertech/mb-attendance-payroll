import { admsDevice, text } from "@/lib/adms";
import { logTraffic, receiveAttendance } from "@/lib/adms-commands";

export const dynamic = "force-dynamic";

// Newer firmware also calls other /iclock paths (e.g. /iclock/registry, /iclock/ping, /iclock/querydata, /iclock/cdata.aspx).
// Attendance sent to any of them (table=ATTLOG or tablename=ATTLOG, e.g. the answer to "re-send punches") is saved.
// Registered devices get OK; unknown ones are refused and listed on the Devices page.
async function handle(req: Request) {
  const u = new URL(req.url);
  const table = u.searchParams.get("table") ?? u.searchParams.get("tablename");
  if (req.method === "POST" && (table ?? "").toUpperCase() === "ATTLOG") return receiveAttendance(req, table);
  const sn = u.searchParams.get("SN");
  const device = await admsDevice(sn, req);
  const body = req.method === "POST" ? await req.text() : "";
  const reply = device ? "OK" : "UNKNOWN DEVICE";
  if (!u.pathname.endsWith("/ping")) await logTraffic(req, body, reply);
  return text(reply, device ? 200 : 403);
}

export { handle as GET, handle as POST };
