import type { R2Bucket } from "@cloudflare/workers-types";
import { z } from "zod";

export const uuid = z.uuid();
export class Invalid extends Error {}
type MediaEnv = { VIDEOS: R2Bucket; CONTENT_SIGNING_KEY: string };
const keyFor = (id: string) => "reels/" + uuid.parse(id) + ".mp4";

async function signature(secret: string, id: string, until: number) {
  if (!secret || secret.length < 32) throw Error("Media signing key missing");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(id + "." + until));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function videoUrl(env: MediaEnv, id: string) {
  const until = Date.now() + 2 * 3600000;
  return (
    "https://analytics.versyapp.com/api/content/pull/" +
    uuid.parse(id) +
    ".mp4?until=" +
    until +
    "&sig=" +
    (await signature(env.CONTENT_SIGNING_KEY, id, until))
  );
}
export async function serve(req: Request, env: MediaEnv, id: string, pull: boolean) {
  const params = new URL(req.url).searchParams;
  if (pull) {
    const until = Number(params.get("until"));
    if (
      !(Number.isSafeInteger(until) && until > Date.now()) ||
      params.get("sig") !== (await signature(env.CONTENT_SIGNING_KEY, id, until))
    )
      return new Response(null, { status: 403 });
  }
  const key = keyFor(id);
  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const meta = await env.VIDEOS.head(key);
  if (!meta) return new Response(null, { status: 404 });
  const range = req.headers.get("range");
  let offset = 0,
    end = meta.size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match?.[1]) {
      offset = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else if (match?.[2]) offset = Math.max(0, meta.size - Number(match[2]));
    else offset = meta.size;
    if (offset > end)
      return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + meta.size } });
    headers.set("Content-Range", `bytes ${offset}-${end}/${meta.size}`);
  }
  const length = end - offset + 1;
  headers.set("Content-Length", String(length));
  headers.set("ETag", meta.httpEtag);
  const obj = req.method === "HEAD" ? null : await env.VIDEOS.get(key, { range: { offset, length } });
  return new Response(obj?.body as unknown as ReadableStream | null, { status: range ? 206 : 200, headers });
}

export async function upload(req: Request, env: MediaEnv, action: string) {
  if (action === "begin") {
    const id = crypto.randomUUID();
    const { uploadId } = await env.VIDEOS.createMultipartUpload(keyFor(id), {
      httpMetadata: { contentType: "video/mp4" },
    });
    return { id, uploadId };
  }
  const params = new URL(req.url).searchParams;
  const id = uuid.parse(params.get("id"));
  const multi = env.VIDEOS.resumeMultipartUpload(keyFor(id), z.string().min(1).parse(params.get("uploadId")));
  if (action === "abort") {
    await multi.abort();
    return { id };
  }
  if (action === "part") {
    const part = z.coerce.number().int().min(1).max(120).parse(params.get("part"));
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > 8388608 || !bytes.byteLength) throw new Invalid("Use 8 MiB parts.");
    if (part === 1 && new TextDecoder().decode(bytes.slice(4, 8)) !== "ftyp")
      throw new Invalid("Expected an MP4 file.");
    return multi.uploadPart(part, bytes);
  }
  const parts = z
    .array(z.object({ partNumber: z.number().int(), etag: z.string() }))
    .min(1)
    .max(120)
    .parse(await req.json());
  if (!parts.every((p, i) => p.partNumber === i + 1)) throw new Invalid("Missing part.");
  const file = await multi.complete(parts);
  return { id, bytes: file.size };
}
