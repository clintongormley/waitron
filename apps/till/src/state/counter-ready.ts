import { compareDecimal, decimal } from "@waitron/shared";
import type { TillLiveConnection } from "../api/live-connection.js";
import type {
  CounterPreparationTiming,
  CounterWaitingOrder,
  HeldOrderSummary,
  OrderStateCounts,
} from "../api/orders-api.js";
import { countText, t } from "../i18n/t.js";
import { liveGate } from "./live-gate.js";
import type { CounterZoneSummary } from "./counter-zone-summaries.js";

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

export type CounterPreparationAlert = "overdue" | "forgotten";

export function counterPreparationAlert(
  timing: CounterPreparationTiming | undefined,
  now: number,
): CounterPreparationAlert | undefined {
  if (timing === undefined) return undefined;
  if (now >= timing.forgottenAt) return "forgotten";
  if (now >= timing.overdueAt) return "overdue";
  return undefined;
}

export function counterPreparationAlertText(alert: CounterPreparationAlert) {
  return t(alert === "forgotten" ? "counter.preparation_forgotten" : "signal.wait_overdue");
}

export function counterZoneAlert(orders: CounterZoneSummary["timedPreparing"], now: number) {
  let alert: CounterPreparationAlert | undefined;
  for (const { preparationTiming } of orders ?? []) {
    const band = counterPreparationAlert(preparationTiming, now);
    if (band === "forgotten") return band;
    alert ??= band;
  }
  return alert;
}

export function counterAlertAt(zones: readonly CounterZoneSummary[], now: number): number {
  let next = Infinity;
  for (const zone of zones) {
    for (const {
      preparationTiming: { overdueAt, forgottenAt },
    } of zone.timedPreparing ?? []) {
      if (overdueAt > now) next = Math.min(next, overdueAt);
      if (forgottenAt > now) next = Math.min(next, forgottenAt);
    }
  }
  return next;
}

export interface CounterReadyZone {
  id: string;
  name: string;
  count: number;
  words: string;
}

export function counterReadyZones(zones: readonly CounterZoneSummary[]): CounterReadyZone[] {
  return zones.flatMap(({ id, name, ready }) => {
    const count = ready.length;
    return count === 0
      ? []
      : [
          {
            id,
            name,
            count,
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
