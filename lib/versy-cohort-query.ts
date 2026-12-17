import { z } from "zod";

export async function queryVersyCohorts<T>(key: string, sql: string, schema: z.ZodType<T>, timeout = 90000) {
  const response = await fetch("https://api.superwall.com/v2/organizations/25476/query", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "text/plain" },
    body: sql,
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Superwall unavailable");
  const result = await response.json();
  if (
    result.exception ||
    !Array.isArray(result.data) ||
    !result.rows ||
    result.rows !== result.data.length ||
    result.rows >= 50000
  )
    throw new Error("Incomplete Superwall response");
  return z.array(schema).parse(result.data);
}
