export type StorageBackup = { prefix: string; nodeId: string } & (
  | { kind: "live"; takenAt: string | null }
  | { kind: "file"; takenAt: string; key: string; size: number }
);

export async function readDownload(
  response: Response,
  progress: (bytes: number, total: number) => void,
): Promise<{ downloaded: string }> {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  while (reader) {
    const { value, done } = await reader.read().catch(() => {
      throw { code: "restore.connection_interrupted" };
    });
    if (done) break;
    const lines = (pending + value).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      const message = JSON.parse(line) as
        { bytes: number; total: number } | { downloaded: string } | { error: unknown };
      if ("error" in message) throw message.error;
      if ("downloaded" in message) return { downloaded: message.downloaded };
      progress(message.bytes, message.total);
    }
  }
  throw { code: "server.internal" };
}
