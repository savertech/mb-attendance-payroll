// ZKTeco ADMS ("Cloud Server" / PUSH) protocol: devices call /iclock/cdata and /iclock/getrequest over HTTP.
import { sql } from "./db";

export async function admsDevice(sn: string | null) {
  if (!sn) return null;
  const [d] = await sql<{ id: string }[]>`select id from devices where serial_no = ${sn} and vendor = 'zkteco'`;
  if (d) await sql`update devices set last_seen_at = now() where id = ${d.id}`;
  return d ?? null;
}

/** Options sent on the device's first connection. Stamp "None" asks the device to upload its whole log once. */
export function admsHandshake(sn: string): string {
  return [
    `GET OPTION FROM: ${sn}`,
    "ATTLOGStamp=None",
    "OPERLOGStamp=9999",
    "ATTPHOTOStamp=None",
    "ErrorDelay=30",
    "Delay=10",
    "TransTimes=00:00;14:05",
    "TransInterval=1",
    "TransFlag=TransData AttLog",
    "TimeZone=8",
    "Realtime=1",
    "Encrypt=None",
  ].join("\n");
}

export const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain" } });
