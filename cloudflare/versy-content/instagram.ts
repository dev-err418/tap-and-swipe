import { matchesMarket } from "../../lib/versy-content/markets";
import { z } from "zod";
import type { Account, Reel } from "../../lib/versy-content/model";

const id = z.string().regex(/^\d+$/);
const account = z.object({
  id,
  handle: z.string().regex(/^[a-zA-Z0-9._]{1,30}$/),
  token: z.string().min(1),
  language: z.string().regex(/^[a-z]{2}$/),
  country: z.string().regex(/^[A-Z]{2}$/),
  zone: z.string().refine((zone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }),
});
export type Connection = z.infer<typeof account>;
export function connections(raw?: string) {
  const accounts = z.array(account).parse(JSON.parse(raw || "[]"));
  if (accounts.some((a) => !matchesMarket(a.language, a.country)))
    throw Error("Unconfigured language or market");
  if (new Set(accounts.map((a) => a.id)).size !== accounts.length) throw Error("Duplicate Instagram account");
  return accounts;
}
export function publicAccount({ id, handle, language, country, zone }: Connection): Account {
  return { id, handle, language, country, zone };
}

export class GraphError extends Error {}
async function graph(
  c: Pick<Connection, "token">,
  path: string,
  query: Record<string, string>,
  post = false,
) {
  const params = new URLSearchParams(query);
  const response = await fetch("https://graph.facebook.com/v27.0/" + path + (post ? "" : "?" + params), {
    method: post ? "POST" : "GET",
    headers: { Authorization: "Bearer " + c.token },
    body: post ? params : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  const result = (await response.json()) as { error?: { code?: number; error_subcode?: number } };
  if (!response.ok || result.error) {
    const { code, error_subcode } = result.error ?? {};
    throw new GraphError(
      "Instagram " +
        (code ?? response.status) +
        (error_subcode ? " / " + error_subcode : "") +
        (code === 190
          ? " · reconnect account"
          : code === 10
            ? " · check permissions and trial eligibility"
            : ""),
    );
  }
  return result;
}
export const message = (e: unknown) =>
  e instanceof GraphError ? e.message : "Instagram unavailable or response incomplete";
export async function assignedId(token: string, handle: string) {
  const result = await graph({ token }, "me/assigned_instagram_accounts", {
    fields: "id,username",
    limit: "100",
  });
  const found = z
    .object({ data: z.array(z.object({ id, username: z.string() })) })
    .parse(result)
    .data.find((p) => p.username.toLowerCase() === handle.toLowerCase());
  if (!found) throw new GraphError("Expected Instagram account missing from the authorized accounts.");
  return found.id;
}
export async function profile(c: Connection) {
  const p = z
    .object({ id, username: z.string(), followers_count: z.number().int().nonnegative() })
    .parse(await graph(c, c.id, { fields: "id,username,followers_count" }));
  if (p.id !== c.id || p.username.toLowerCase() !== c.handle.toLowerCase())
    throw new GraphError("Check Instagram account identity");
  return { ...publicAccount(c), followers: p.followers_count, checked: Date.now() };
}
export async function createContainer(c: Connection, r: Reel, video_url: string) {
  const data = await graph(
    c,
    c.id + "/media",
    {
      media_type: "REELS",
      video_url,
      caption: r.caption,
      is_ai_generated: "true",
      ...(r.mode === "trial"
        ? { trial_params: JSON.stringify({ graduation_strategy: "MANUAL" }) }
        : { share_to_feed: "true" }),
    },
    true,
  );
  return z.object({ id }).parse(data).id;
}
export async function status(c: Connection, container: string) {
  return z.object({ status_code: z.string() }).parse(await graph(c, container, { fields: "status_code" }))
    .status_code;
}
export async function publish(c: Connection, container: string) {
  return z.object({ id }).parse(await graph(c, c.id + "/media_publish", { creation_id: container }, true)).id;
}
export async function insights(c: Connection, media: string) {
  const data = z
    .object({
      data: z.array(
        z.object({ name: z.string(), values: z.array(z.object({ value: z.number().int().nonnegative() })) }),
      ),
    })
    .parse(await graph(c, media + "/insights", { metric: "views" }));
  const views = data.data.find((m) => m.name === "views")?.values[0]?.value;
  if (views === undefined) throw new GraphError("Views unavailable");
  return views;
}
const post = z.object({
  id,
  media_product_type: z.string(),
  is_shared_to_feed: z.boolean().nullish(),
  timestamp: z.string(),
  permalink: z.string().regex(/^https:\/\/(www\.)?instagram\.com\//),
  caption: z.string().optional(),
});
export async function recent(c: Connection) {
  return z
    .object({ data: z.array(post) })
    .parse(
      await graph(c, c.id + "/media", {
        fields: "id,media_product_type,permalink,caption,timestamp,is_shared_to_feed",
        limit: "50",
      }),
    )
    .data.filter((p) => p.media_product_type === "REELS" && Number.isFinite(Date.parse(p.timestamp)));
}

// Fetch a page of counters in one round trip. Only send cursors back to our
// fixed Graph endpoint, never follow a paging URL containing credentials.
export async function counters(c: Connection, since: number) {
  const item = post.extend({
    insights: z
      .object({
        data: z.array(
          z.object({
            name: z.string(),
            values: z.array(z.object({ value: z.number().int().nonnegative() })),
          }),
        ),
      })
      .nullish(),
  });
  const result = new Map<string, z.infer<typeof post> & { views?: number }>();
  let after: string | undefined;
  for (let page = 0; page < 10; page++) {
    const response = z
      .object({
        data: z.array(item),
        paging: z
          .object({
            next: z.string().optional(),
            cursors: z.object({ after: z.string().optional() }).optional(),
          })
          .optional(),
      })
      .parse(
        await graph(c, c.id + "/media", {
          fields:
            "id,media_product_type,permalink,caption,timestamp,is_shared_to_feed,insights.metric(views)",
          limit: "50",
          since: String(Math.floor(since / 1000) + 1),
          ...(after ? { after } : {}),
        }),
      );
    for (const { insights, ...p } of response.data) {
      if (p.media_product_type !== "REELS" || !(Date.parse(p.timestamp) > since)) continue;
      const views = insights?.data.find((m) => m.name === "views")?.values[0]?.value;
      result.set(p.id, { ...p, views });
    }
    const next = response.paging?.cursors?.after;
    if (!response.paging?.next || !next || !response.data.length || next === after) break;
    after = next;
  }
  return [...result.values()];
}
