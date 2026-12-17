import type { D1Database } from "@cloudflare/workers-types";
import { SignJWT, jwtVerify, base64url } from "jose";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyRegistrationResponse,
  verifyAuthenticationResponse,
} from "versy-webauthn";
import { privateHeaders, signIn } from "./signin";

export const site = "https://analytics.versyapp.com";
export const origin = "https://tap-and-swipe.com";
const rpID = new URL(site).hostname;
const pairCookie = "__Host-pulse-pair";
const flowCookie = "__Host-pulse-flow";
export const sessionCookie = "__Host-pulse-session";
export type AuthEnv = { AUTH: D1Database; PULSE_KEY: string; PULSE_SIGNING_KEY: string; PULSE_OWNER: string };
export type Key = { id: string; public_key: string; counter: number; activated: number };
export function cookie(req: Request, name: string) {
  return (
    req.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((c) => c.startsWith(name + "="))
      ?.slice(name.length + 1) ?? ""
  );
}
function setCookie(r: Response, name: string, value: string, ttl: number) {
  r.headers.append(
    "Set-Cookie",
    name +
      "=" +
      value +
      "; Secure; HttpOnly; Path=/; SameSite=" +
      (name === sessionCookie ? "Lax" : "Strict") +
      "; Max-Age=" +
      ttl,
  );
  return r;
}
function signingKey(env: AuthEnv) {
  const key = base64url.decode(env.PULSE_SIGNING_KEY);
  if (key.length !== 32 || !env.PULSE_OWNER) throw Error("Invalid configuration");
  return key;
}
async function browserId(token: string) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) return "";
  return base64url
    .encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))))
    .slice(0, 24);
}
export async function validSession(req: Request, env: AuthEnv, key: Key) {
  try {
    const { payload } = await jwtVerify(cookie(req, sessionCookie), signingKey(env), {
      issuer: site,
      audience: "session",
      subject: env.PULSE_OWNER,
      algorithms: ["HS256"],
      requiredClaims: ["exp", "iat", "jti"],
      maxTokenAge: "7d",
    });
    return (
      Array.isArray(payload.amr) &&
      payload.amr.length === 1 &&
      payload.amr[0] === "webauthn" &&
      payload.credential === key.id
    );
  } catch {
    return false;
  }
}
const failure = (status = 403) => new Response(null, { status, headers: privateHeaders });
const json = (data: unknown) => Response.json(data, { headers: privateHeaders });
const verification = { expectedOrigin: site, expectedRPID: rpID, requireUserVerification: true };

export async function passkeys(req: Request, env: AuthEnv, key: Key | null) {
  const db = env.AUTH;
  const path = new URL(req.url).pathname;
  if (req.method === "GET" && path === "/passkey/setup") {
    if (key) return signIn("/");
    const previous = cookie(req, pairCookie);
    const token = (await browserId(previous))
      ? previous
      : base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
    return setCookie(signIn("/", await browserId(token)), pairCookie, token, 3600);
  }
  const route = path.match(/^\/passkey\/(register|login)\/(options|verify)$/);
  if (!route || req.method !== "POST") return failure(404);
  if (
    req.headers.get("origin") !== site ||
    req.headers.get("content-type") !== "application/json" ||
    Number(req.headers.get("content-length")) > 65536
  )
    return failure();
  const register = route[1] === "register";
  const browser = register ? await browserId(cookie(req, pairCookie)) : "";
  if (
    register &&
    (key ||
      !browser ||
      !(await db
        .prepare("SELECT slot FROM pairing WHERE browser=? AND expires>unixepoch()")
        .bind(browser)
        .first()))
  )
    return failure();
  if (!register && !key) return failure();
  const audience = "passkey-" + route[1];
  if (route[2] === "options") {
    const options = register
      ? await generateRegistrationOptions({
          rpID,
          rpName: "Versy Analytics",
          userName: "Arthur",
          attestationType: "none",
          supportedAlgorithmIDs: [-7],
          authenticatorSelection: {
            userVerification: "required",
            residentKey: "required",
            authenticatorAttachment: "platform",
          },
          timeout: 120000,
        })
      : await generateAuthenticationOptions({ rpID, userVerification: "required", timeout: 120000 });
    const flow = await new SignJWT({ browser })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(site)
      .setAudience(audience)
      .setJti(options.challenge)
      .setIssuedAt()
      .setExpirationTime("3m")
      .sign(signingKey(env));
    return setCookie(json(options), flowCookie, flow, 180);
  }
  try {
    const { payload } = await jwtVerify(cookie(req, flowCookie), signingKey(env), {
      issuer: site,
      audience,
      algorithms: ["HS256"],
      requiredClaims: ["exp", "jti"],
    });
    if (!payload.jti || payload.browser !== browser) return failure();
    const expectedChallenge = payload.jti;
    const raw = await req.text();
    if (raw.length > 65536) return failure();
    const response = JSON.parse(raw);
    const client = JSON.parse(new TextDecoder().decode(base64url.decode(response.response.clientDataJSON)));
    if (client.crossOrigin || client.topOrigin) return failure();
    const ok = setCookie(json({ ok: true }), flowCookie, "", 0);
    if (register) {
      const result = await verifyRegistrationResponse({
        ...verification,
        response,
        expectedChallenge,
        supportedAlgorithmIDs: [-7],
      });
      if (!result.verified) return failure();
      const { credential } = result.registrationInfo;
      // Only one browser grant can exist and only one credential can ever consume it.
      const [saved] = await db.batch([
        db
          .prepare(
            "INSERT OR IGNORE INTO passkey(slot,id,public_key,counter) SELECT 1,?,?,? FROM pairing WHERE browser=? AND expires>unixepoch()",
          )
          .bind(credential.id, base64url.encode(credential.publicKey), credential.counter, browser),
        db.prepare("DELETE FROM pairing WHERE browser=?").bind(browser),
      ]);
      if (!saved.meta.changes) return failure();
      return setCookie(ok, pairCookie, "", 0);
    }
    if (!key || response.id !== key.id) return failure();
    const result = await verifyAuthenticationResponse({
      ...verification,
      response,
      expectedChallenge,
      credential: {
        id: key.id,
        publicKey: new Uint8Array(base64url.decode(key.public_key)),
        counter: key.counter,
      },
    });
    if (!result.verified) return failure();
    // Only authenticated requests persist nonces. D1 rolls back the batch on replay.
    const [, , updated] = await db.batch([
      db.prepare("DELETE FROM used_challenges WHERE expires<unixepoch()"),
      db
        .prepare("INSERT INTO used_challenges(nonce,expires) VALUES(?,?)")
        .bind(expectedChallenge, payload.exp! + 60),
      db
        .prepare("UPDATE passkey SET counter=? WHERE id=? AND counter=?")
        .bind(result.authenticationInfo.newCounter, key.id, key.counter),
    ]);
    if (!updated.meta.changes) return failure();
    const session = await new SignJWT({ amr: ["webauthn"], credential: key.id })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(site)
      .setAudience("session")
      .setSubject(env.PULSE_OWNER)
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime("7d")
      .sign(signingKey(env));
    if (!key.activated) {
      // Activate a new key only once the shared origin accepts a real passkey login.
      const probe = await fetch(origin + "/analytics", {
        method: "HEAD",
        redirect: "manual",
        headers: {
          "x-versy-pulse": env.PULSE_KEY,
          cookie: sessionCookie + "=" + session,
          "cache-control": "no-store",
        },
      });
      if (probe.status !== 200 || probe.headers.has("location")) return failure(503);
      await db.prepare("UPDATE passkey SET activated=1 WHERE id=?").bind(key.id).run();
    }
    return setCookie(ok, sessionCookie, session, 604800);
  } catch {
    return failure();
  }
}
