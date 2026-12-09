import { compareDecimal, decimal } from "@waitron/shared";
import type { TillLiveConnection } from "../api/live-connection.js";
import type { CounterWaitingOrder, HeldOrderSummary, OrderStateCounts } from "../api/orders-api.js";
import { countText } from "../i18n/t.js";
import { liveGate } from "./live-gate.js";

export const COUNTER_REFRESH_INTERVAL_MS = 15_000;

function preparationFinished({ ordered, waiting, held, unsent }: OrderStateCounts): boolean {
  return ordered > 0 && waiting === 0 && held === 0 && unsent === 0;
}

export function readyToHandOver(order: CounterWaitingOrder | HeldOrderSummary): boolean {
  const prepared = preparationFinished(order.counts);
  if ("partyId" in order) {
    if (order.partyId !== null || order.sentAt == null) return false;
    const chargeKept =
      order.counts.ordered === 0 && compareDecimal(decimal(order.outstanding), decimal("0")) > 0;
    return prepared || chargeKept;
  }
  return prepared && order.collectedAt === null && (order.status === "placed" || order.canHandOver);
}

export interface CounterReadyZone {
  id: string;
  name: string;
  words: string;
}

export function counterReadyZones(
  zones: readonly { id: string; name: string }[],
  orders: readonly CounterWaitingOrder[],
  held: readonly HeldOrderSummary[],
): CounterReadyZone[] {
  const counts = new Map<string, number>();
  for (const order of [...orders, ...held]) {
    const id = order.zoneId;
    if (id !== null && readyToHandOver(order)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return zones.flatMap(({ id, name }) => {
    const count = counts.get(id);
    return count === undefined
      ? []
      : [
          {
            id,
            name,
            words: countText(count, "floor.counter_ready_count", "floor.counter_ready_one"),
          },
        ];
  });
}

export function watchCounterOrders(live: TillLiveConnection | undefined, run: () => void) {
  return liveGate(live, {
    types: [
      "working_orders",
      "working_order_lines",
      "ticket_items",
      "line_service_cancellations",
      "order_groups",
      "order_drafts",
      "order_draft_lines",
      "bill_payments",
    ],
    intervalMs: COUNTER_REFRESH_INTERVAL_MS,
    quietWhileConnected: true,
    run,
  });
}
