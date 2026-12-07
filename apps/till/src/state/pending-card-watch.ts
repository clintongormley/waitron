import type { TillLiveConnection } from "../api/live-connection.js";
import { liveGate, queuedLiveRefresh } from "./live-gate.js";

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
  const timer = liveGate(undefined, {
    types: [],
    intervalMs: PENDING_REREAD_MS,
    quietWhileConnected: false,
    run: () => {
      if (!live?.up || options.retry()) refresh.requestIfIdle();
    },
  });
  return () => {
    timer.stop();
    refresh.stop();
  };
}
