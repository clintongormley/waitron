interface PreparationCounts {
  ordered: number;
  waiting: number;
  held: number;
  unsent: number;
}

export function preparationFinished(
  { ordered, waiting, held, unsent }: PreparationCounts,
  collection?: { started: boolean; wantedAt: string; now: number },
): boolean {
  if (ordered <= 0 || waiting !== 0 || held !== 0 || unsent !== 0) return false;
  // Without kitchen work the promised collection time is the only signal before handover.
  return !collection || collection.started || collection.now >= Date.parse(collection.wantedAt);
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

export function waitingOrderReady(
  order: {
    counts: PreparationCounts;
    collectedAt: string | null;
    status: string;
    canHandOver: boolean;
  },
  collection?: Parameters<typeof preparationFinished>[1],
) {
  return (
    preparationFinished(order.counts, collection) &&
    order.collectedAt === null &&
    (order.status === "placed" || order.canHandOver)
  );
}
