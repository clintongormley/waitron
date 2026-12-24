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
