import { trackedAccounts } from "./markets";
import { isTracking } from "./model";
export type RadarReel = { account: string; id: string; code: string; title: string; published: number };
export type Frame = { minute: number; sampled: number; counters: string };

export function* observations(reels: RadarReel[], frames: Frame[]) {
  const byId = new Map<string, Array<[number, number]>>();
  for (const frame of frames) {
    for (const [id, n] of Object.entries(JSON.parse(frame.counters) as Record<string, number>)) {
      const series = byId.get(id) ?? [];
      series.push([frame.sampled, n]);
      byId.set(id, series);
    }
  }
  for (const { id, code, title, published, account } of reels) {
    const owner = trackedAccounts.find((a) => a.id === account);
    const snapshots = byId.get(id)?.filter(([time]) => isTracking(published, time));
    if (!owner || !snapshots?.length) continue;
    const [sampled, views] = snapshots.at(-1)!;
    yield {
      title,
      style: "Instagram",
      caption: title,
      permalink: "https://www.instagram.com/" + owner.handle + "/reel/" + code + "/",
      published,
      sampled,
      views,
      observed: true,
      snapshots,
    };
  }
}
