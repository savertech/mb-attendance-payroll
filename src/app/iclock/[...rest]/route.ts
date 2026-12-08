import { admsDevice, text } from "@/lib/adms";

export const dynamic = "force-dynamic";

// Newer firmware also calls other /iclock paths (e.g. /iclock/registry, /iclock/ping). Registered devices get OK;
// unknown ones are refused and listed on the Devices page.
async function handle(req: Request) {
  const sn = new URL(req.url).searchParams.get("SN");
  if (!(await admsDevice(sn, req))) return text("UNKNOWN DEVICE", 403);
  return text("OK");
}

export { handle as GET, handle as POST };
