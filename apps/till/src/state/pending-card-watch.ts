import type { TillLiveConnection } from "../api/live-connection.js";
import { queuedLiveRefresh } from "./live-gate.js";

const PENDING_REREAD_MS = 5_000;

export function watchPendingCard(
  live: TillLiveConnection | undefined,
  options: { retry(): boolean; run(): Promise<void> },
): () => void {
  const refresh = queuedLiveRefresh(live, {
    types: ["bill_payments"],
    refreshOnEveryReady: true,
    run: options.run,
  });
  const timer = setInterval(() => {
    if (!live?.up || options.retry()) refresh.requestIfIdle();
  }, PENDING_REREAD_MS);
  return () => {
    clearInterval(timer);
    refresh.stop();
  };
}
