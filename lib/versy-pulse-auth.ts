import { createHash, createHmac, randomUUID } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { getAnalyticsAccess } from "./analytics-access";

export const pulseOrigin = "https://analytics.versyapp.com";
export const pulseCallback = pulseOrigin + "/api/auth/discord/callback";
export const pulseState = "__Host-pulse-state";
export const pulseSession = "__Host-pulse-session";
export const pulseCookie = { secure:true, httpOnly:true, sameSite:"lax", path:"/" } as const;

export function fromPulse(headers: Pick<Headers,"get">) {
  const key = headers.get("x-versy-pulse");
  // Only a digest of the random Worker binding is kept on the shared origin.
  return !!key && createHash("sha256").update(key).digest("hex") === "0b5918f7d077caf3174cc1b367876616440a64b74b69f61e74a759a1a5c24a00";
}

function secret() {
  if (!process.env.SESSION_SECRET) throw new Error("Missing session configuration");
  return createHmac("sha256",process.env.SESSION_SECRET).update(pulseOrigin).digest();
}

export function pulseToken(kind: "state" | "session", subject: string) {
  return new SignJWT({}).setProtectedHeader({alg:"HS256"}).setIssuer(pulseOrigin).setAudience(kind)
    .setSubject(subject).setJti(randomUUID()).setIssuedAt().setExpirationTime(kind === "state" ? "5m" : "7d").sign(secret());
}

export async function readPulseToken(kind: "state" | "session", token?: string) {
  if (!token) return null;
  try {
    const {payload} = await jwtVerify(token,secret(),{issuer:pulseOrigin,audience:kind,algorithms:["HS256"],requiredClaims:["exp","sub"]});
    return payload.sub ?? null;
  } catch { return null; }
}

export function pulseAccess(id: string | null) {
  const access = getAnalyticsAccess(id,{development:false});
  return access?.canManage ? access : null;
}
