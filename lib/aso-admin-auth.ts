import { getSession } from "@/lib/session";

export async function isAsoAdmin() {
  const adminId = process.env.ADMIN_DISCORD_ID;
  if (!adminId) return false;
  return (await getSession())?.discordId === adminId;
}
