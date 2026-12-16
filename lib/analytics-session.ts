import { cookies, headers } from "next/headers";
import { fromPulse, pulseSession, pulseAccess, readPulseToken } from "./versy-pulse-auth";
import { getSession } from "@/lib/session";
import { getAnalyticsAccess } from "@/lib/analytics-access";

export async function getAnalyticsViewer() {
  const session = await getSession();
  return getAnalyticsAccess(session?.discordId);
}

export async function getPulseViewer() {
  const requestHeaders = await headers();
  if (!fromPulse(requestHeaders)) {
    const host = requestHeaders.get("host")?.split(":")[0];
    if (process.env.NODE_ENV === "development" && (host === "localhost" || host === "127.0.0.1"))
      return getAnalyticsViewer();
    return null;
  }
  const token = (await cookies()).get(pulseSession)?.value;
  return pulseAccess(await readPulseToken("session",token));
}
