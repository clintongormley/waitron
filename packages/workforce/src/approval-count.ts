import { matchesClocked, canKeepHours } from "./attendance-contract.js";
import type {
  AttendanceLookups,
  AttendanceManagerQueue,
  CorrectionItem,
} from "./attendance-contract.js";

export type ApprovalDecision = "approve" | "decline" | "keep";

export function canApproveDay(
  viewerId: string,
  lookups: Pick<AttendanceLookups, "viewer"> | null,
  personId: string,
): boolean {
  return personId !== viewerId || lookups?.viewer.canSelfApprove === true;
}

export function canSettle(
  viewerId: string,
  lookups: Pick<AttendanceLookups, "viewer"> | null,
  item: CorrectionItem,
  action: ApprovalDecision,
  surface: "queue" | "hours" = "queue",
): boolean {
  if (action === "keep")
    return (
      item.status === "disputed" &&
      item.personId !== viewerId &&
      !!item.comparison &&
      canKeepHours(item.comparison.clocked)
    );
  if (item.status === "disputed") {
    const facts = item.comparison;
    return (
      action === "approve" &&
      item.personId !== viewerId &&
      !!item.workerVersion &&
      (!facts ||
        (!!facts.worker?.times.length &&
          canKeepHours(facts.worker) &&
          (surface === "hours" || !matchesClocked(facts.clocked, facts.worker))))
    );
  }
  if (item.status !== "waiting-manager") return false;
  return action === "approve"
    ? canApproveDay(viewerId, lookups, item.personId) && item.readyToApply
    : item.personId !== viewerId;
}

export function canEdit(viewerId: string, item: CorrectionItem): boolean {
  return (
    item.personId !== viewerId && (item.status === "waiting-manager" || item.status === "disputed")
  );
}

export function requestCount(
  viewerId: string,
  lookups: Pick<AttendanceLookups, "viewer"> | null,
  items: CorrectionItem[],
): number {
  return items.filter(
    (item) => canEdit(viewerId, item) || canSettle(viewerId, lookups, item, "approve"),
  ).length;
}

export function approvalCount(
  viewerId: string,
  lookups: Pick<AttendanceLookups, "viewer"> | null,
  queue: AttendanceManagerQueue,
): number {
  return (
    queue.finishedDays.filter((day) => canApproveDay(viewerId, lookups, day.personId)).length +
    requestCount(viewerId, lookups, queue.items)
  );
}
