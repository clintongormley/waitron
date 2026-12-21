import type { ReactiveControllerHost } from "lit";
import type { BillBalance } from "../api/payments-api.js";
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

// A reader deadline can pass without a payment event. Only the box decides when a choice is due.
export function watchReaderChoice(
  host: ReactiveControllerHost & { busy: boolean },
  shown: () => BillBalance | null | undefined,
  refresh: (id: string) => Promise<unknown> | undefined,
) {
  let timer: ReturnType<typeof liveGate> | undefined;
  let reading = false;
  function stop() {
    timer?.stop();
    timer = undefined;
  }
  host.addController({
    hostUpdated() {
      const balance = shown();
      if (
        balance?.outstanding !== "0.00" ||
        !balance.payments.some(
          (p) => p.entry === "reader" && p.state === "pending" && !p.canChoose && !p.readerChoice,
        )
      )
        return stop();
      timer ??= liveGate(undefined, {
        types: [],
        quietWhileConnected: false,
        intervalMs: 10_000,
        run: () => {
          const bill = shown();
          if (!bill || reading || host.busy || document.hidden) return;
          reading = true;
          void Promise.resolve(refresh(bill.workingOrderId))
            .catch(() => undefined)
            .finally(() => {
              reading = false;
            });
        },
      });
    },
    hostDisconnected: stop,
  });
}
