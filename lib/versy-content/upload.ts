export type Send = (path: string, body?: unknown) => Promise<unknown>;
export async function uploadFile(send: Send, file: Blob, progress?: (value: number) => void) {
  const chunk = 8 * 1024 * 1024;
  if (file.size < 12 || file.size > 120 * chunk) throw Error("Choose an MP4 up to 960 MiB.");
  const { id, uploadId } = (await send("begin", {})) as { id: string; uploadId: string };
  const query = "?" + new URLSearchParams({ id, uploadId });
  const parts = [];
  try {
    for (let i = 0; i < file.size; i += chunk) {
      parts.push(await send("part" + query + "&part=" + (parts.length + 1), file.slice(i, i + chunk)));
      progress?.(Math.round((100 * Math.min(i + chunk, file.size)) / file.size));
    }
    const result = (await send("complete" + query, parts)) as { id: string; bytes: number };
    if (result.bytes !== file.size) throw Error("Incomplete video.");
    return result.id;
  } catch (e) {
    await send("abort" + query, {}).catch(() => {});
    throw e;
  }
}
