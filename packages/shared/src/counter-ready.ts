interface PreparationCounts {
  ordered: number;
  waiting: number;
  held: number;
  unsent: number;
}

export function preparationFinished({
  ordered,
  waiting,
  held,
  unsent,
}: PreparationCounts): boolean {
  return ordered > 0 && waiting === 0 && held === 0 && unsent === 0;
}

export function canHandOverCounterOrder(
  order: { status: string; collectedAt: string | null; releasedAt: string | null; fired?: number },
  counts: PreparationCounts,
) {
  return (
    order.status !== "placed" &&
    order.collectedAt === null &&
    (order.releasedAt === null ? Boolean(order.fired) : counts.unsent === 0)
  );
}

export function waitingOrderReady(order: {
  counts: PreparationCounts;
  collectedAt: string | null;
  status: string;
  canHandOver: boolean;
}) {
  return (
    preparationFinished(order.counts) &&
    order.collectedAt === null &&
    (order.status === "placed" || order.canHandOver)
  );
}
