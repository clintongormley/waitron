import { AppError } from "@waitron/shared";
import "./errors.js";

export interface ContractDates {
  id: string | null;
  startDate: string;
  endDate: string | null;
}

export function refuseOverlaps(stored: readonly ContractDates[], drafts: readonly ContractDates[]) {
  const ordered = [...drafts].sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  const unchanged = (draft: ContractDates) =>
    stored.some(
      ({ id, startDate, endDate }) =>
        id === draft.id && startDate === draft.startDate && endDate === draft.endDate,
    );
  for (const [i, later] of ordered.entries()) {
    const earlier = ordered[i - 1];
    if (!earlier || (earlier.endDate !== null && earlier.endDate < later.startDate)) continue;
    const { startDate, endDate } = unchanged(later) ? later : earlier;
    throw new AppError("contract.overlaps", { startDate, endDate });
  }
}
