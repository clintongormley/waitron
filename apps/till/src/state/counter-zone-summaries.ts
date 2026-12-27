import type {
  CounterPreparationTiming,
  CounterWaitingOrder,
  HeldOrderSummary,
} from "../api/orders-api.js";
import { readyToHandOver } from "./counter-ready.js";

export type CounterFloorOrder = CounterWaitingOrder | HeldOrderSummary;
export type CounterSection = "ready" | "preparing" | "later" | "parked";

export function isHeldCounterOrder(order: CounterFloorOrder): order is HeldOrderSummary {
  return "partyId" in order;
}

export function heldOrdersOutsideBasket(held: readonly HeldOrderSummary[], openOrderId: string) {
  return held.filter(({ id }) => id !== openOrderId);
}

export function counterFloorRows(
  zoneId: string,
  waiting: readonly CounterWaitingOrder[],
  held: readonly HeldOrderSummary[],
) {
  const orders = new Map<string, CounterFloorOrder>();
  for (const order of held) {
    if (order.zoneId === zoneId && order.partyId === null) orders.set(order.id, order);
  }
  for (const order of waiting) {
    if (order.zoneId === zoneId && order.collectedAt === null) orders.set(order.id, order);
  }
  return [...orders.values()].map((order) => ({ order, kind: sectionFor(order) }));
}

export function sectionFor(order: CounterFloorOrder): CounterSection {
  if (isHeldCounterOrder(order) && order.sentAt == null) return "parked";
  if ("collection" in order && order.collection?.releasedAt === null) return "later";
  return readyToHandOver(order) ? "ready" : "preparing";
}

export function parkedTime(order: HeldOrderSummary) {
  return order.parkedAt ?? order.openedAt;
}

function sectionTime(order: CounterFloorOrder, section: CounterSection): string {
  if (section === "later" && "collection" in order && order.collection)
    return order.collection.wantedAt;
  if (section === "ready") return order.readyAt ?? order.sentAt ?? order.openedAt;
  if (section === "preparing") return order.sentAt ?? order.openedAt;
  return isHeldCounterOrder(order) ? parkedTime(order) : order.openedAt;
}

export function sortCounterSection(orders: CounterFloorOrder[], section: CounterSection): void {
  orders.sort((left, right) => {
    const time = sectionTime(left, section).localeCompare(sectionTime(right, section));
    return (
      (section === "preparing" || section === "later" ? time : -time) ||
      left.orderNumber - right.orderNumber
    );
  });
}

export interface CounterZoneSummary {
  id: string;
  name: string;
  ready: readonly Pick<CounterFloorOrder, "orderNumber" | "label" | "formerNumbers">[];
  preparing: number;
  timedPreparing?: readonly TimedCounterOrder[];
  parked: number;
  billOrders?: readonly CounterFloorOrder[];
  parkedOrders?: readonly HeldOrderSummary[];
}

type TimedCounterOrder = Pick<
  CounterFloorOrder,
  "id" | "orderNumber" | "label" | "formerNumbers"
> & {
  since: number;
  preparationTiming: CounterPreparationTiming;
};

export function counterZoneSummaries(
  zones: readonly Pick<CounterZoneSummary, "id" | "name">[],
  waiting: readonly CounterWaitingOrder[],
  held: readonly HeldOrderSummary[],
  openOrderId: string,
): CounterZoneSummary[] {
  const otherHeld = heldOrdersOutsideBasket(held, openOrderId);
  return zones.map(({ id, name }) => {
    const rows = counterFloorRows(id, waiting, otherHeld);
    const ready = rows.filter(({ kind }) => kind === "ready").map(({ order }) => order);
    const parkedOrders = rows.flatMap(({ kind, order }) =>
      kind === "parked" && isHeldCounterOrder(order) ? [order] : [],
    );
    const preparing = rows.filter(({ kind }) => kind === "preparing");
    const timedPreparing = preparing.flatMap(({ order }) => {
      const { id, orderNumber, label, formerNumbers, sentAt, preparationTiming } = order;
      const sent = Date.parse(sentAt ?? "");
      return preparationTiming === undefined
        ? []
        : [
            {
              id,
              orderNumber,
              label,
              formerNumbers,
              since: Number.isFinite(sent) ? sent : Infinity,
              preparationTiming,
            },
          ];
    });
    sortCounterSection(ready, "ready");
    return {
      id,
      name,
      ready,
      preparing: preparing.length,
      timedPreparing,
      parked: parkedOrders.length,
      parkedOrders,
      billOrders: rows.flatMap(({ order }) =>
        isHeldCounterOrder(order) || order.status === "placed" ? [order] : [],
      ),
    };
  });
}
