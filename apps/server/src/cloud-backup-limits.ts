export const MAX_CLOUD_ARCHIVE_BYTES = 5 * 1024 ** 3;
export const MAX_CLOUD_EXPANDED_BYTES = 20 * 1024 ** 3;
export const MAX_CLOUD_TRANSFER_MS = 80 * 60_000;
export const CLOUD_GRANT_MARGIN_MS = 5_000;

export function watchCloudTransfer(stop?: AbortSignal) {
  const idle = new AbortController();
  const timer = setTimeout(() => idle.abort(), 120_000);
  const timeout = AbortSignal.timeout(MAX_CLOUD_TRANSFER_MS);
  return {
    signal: AbortSignal.any(stop ? [stop, idle.signal, timeout] : [idle.signal, timeout]),
    progress: () => timer.refresh(),
    close: () => clearTimeout(timer),
  };
}
