import { NextRequest, NextResponse } from "next/server";
import { exchangeCode, getUser } from "@/lib/discord";
import {
  fromPulse, pulseOrigin, pulseCallback, pulseAccess, pulseToken, readPulseToken, pulseCookie, pulseState, pulseSession,
} from "@/lib/versy-pulse-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, {params}: {params: Promise<{action:string}>}) {
  if (!fromPulse(request.headers)) return new NextResponse(null,{status:404});
  const { action } = await params;
  const query = request.nextUrl.searchParams;
  if (action === "login") {
    const clientId = process.env.DISCORD_CLIENT_ID;
    if (!clientId || !process.env.DISCORD_CLIENT_SECRET || !process.env.ADMIN_DISCORD_ID || !process.env.SESSION_SECRET)
      return new NextResponse(null,{status:503});
    const platform = ["ios","android"].find(p=>p===query.get("platform")) ?? "all";
    const tool = query.get("tool");
    const state = await pulseToken("state", tool === "content" || tool === "meta-ads" ? tool : platform);
    const search = new URLSearchParams({ client_id:clientId, redirect_uri:pulseCallback,
      response_type:"code", scope:"identify", state });
    const res = NextResponse.redirect("https://discord.com/oauth2/authorize?"+search);
    res.cookies.set(pulseState,state,{...pulseCookie,maxAge:300});
    return res;
  }
  if (action !== "callback") return new NextResponse(null,{status:404});
  const finish = (path: string) => {
    const res = NextResponse.redirect(pulseOrigin + path);
    res.cookies.set(pulseState,"",{...pulseCookie,maxAge:0});
    return res;
  };
  const code = query.get("code");
  const state = request.cookies.get(pulseState)?.value;
  const destination = state && state === query.get("state") ? await readPulseToken("state",state) : null;
  const tool = destination === "content" || destination === "meta-ads" ? destination : null;
  const retry = (error: string) => finish("/login?error=" + error + (tool ? "&tool="+tool : ""));
  if (!destination || !code || query.has("error") || (query.has("iss") && query.get("iss") !== "https://discord.com"))
    return retry("expired");
  try {
    const {access_token} = await exchangeCode(code,pulseCallback);
    const user = await getUser(access_token);
    if (!pulseAccess(user.id)) return retry("denied");
    const res = finish(tool ? "/"+tool :
      destination === "ios" || destination === "android" ? "/?platform="+destination : "/");
    res.cookies.set(pulseSession,await pulseToken("session",user.id),{...pulseCookie,maxAge:604800});
    return res;
  } catch {
    return retry("discord");
  }
}
