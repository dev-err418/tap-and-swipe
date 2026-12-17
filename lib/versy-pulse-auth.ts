import { createHash, createHmac } from "node:crypto";
import { jwtVerify } from "jose";
import { getAnalyticsAccess } from "./analytics-access";

export const pulseOrigin = "https://analytics.versyapp.com";
export const pulseSession = "__Host-pulse-session";

export function fromPulse(headers: Pick<Headers, "get">) {
  const key = headers.get("x-versy-pulse");
  // Only a digest of the random Worker binding is kept on the shared origin.
  return (
    !!key &&
    createHash("sha256").update(key).digest("hex") ===
      "0b5918f7d077caf3174cc1b367876616440a64b74b69f61e74a759a1a5c24a00"
  );
}

function secret() {
  if (!process.env.SESSION_SECRET) throw new Error("Missing session configuration");
  return createHmac("sha256", process.env.SESSION_SECRET).update(pulseOrigin).digest();
}

export async function readPulseToken(token?: string) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), {
      issuer: pulseOrigin,
      audience: "session",
      algorithms: ["HS256"],
      requiredClaims: ["exp", "sub"],
    });
    return Array.isArray(payload.amr) &&
      payload.amr.length === 1 &&
      payload.amr[0] === "webauthn" &&
      typeof payload.credential === "string"
      ? (payload.sub ?? null)
      : null;
  } catch {
    return null;
  }
}

export function pulseAccess(id: string | null) {
  const access = getAnalyticsAccess(id, { development: false });
  return access?.canManage ? access : null;
}
