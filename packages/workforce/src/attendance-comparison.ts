import type {
  AttendanceChange,
  ApprovalHours,
  CorrectionItem,
  RotaShift,
} from "./attendance-contract.js";
import { previewEntries } from "./attendance-day-edit.js";
import { compareEvents, effectiveClockEntries, isClockEntry } from "./effective-entries.js";
import { projectWorkSessions, type TimeEntryRecord } from "./projection.js";
import { entryDate } from "./record-period.js";
import type { PaidBreakPolicy } from "./ruleset.js";

export function requestDay(item: CorrectionItem) {
  const first = item.changes[0]!;
  return item.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes });
}

export function approvalComparison(
  item: CorrectionItem,
  entries: TimeEntryRecord[],
  rota: RotaShift[],
  policy: PaidBreakPolicy | null,
) {
  const date = requestDay(item);
  let open: string | undefined;
  const day = effectiveClockEntries(entries)
    .sort(compareEvents)
    .filter((entry) => {
      if (entry.entryKind === "in") open = entryDate(entry);
      const belongs = (open ?? entryDate(entry)) === date;
      if (entry.entryKind === "out") open = undefined;
      return belongs;
    });
  function version(changes: AttendanceChange[]): ApprovalHours {
    const rows = day.map(
      (entry) =>
        changes.find(({ target }) => "entryId" in target && target.entryId === entry.entryId) ?? {
          target: { entryId: entry.entryId },
          at: entry.eventAt,
          offsetMinutes: entry.offsetMinutes,
        },
    );
    const candidate = previewEntries(item.personId, entries, [
      ...rows,
      ...changes.filter(({ target }) => "missingKind" in target),
    ]).sort(compareEvents);
    return {
      times: candidate
        .filter(isClockEntry)
        .map(({ entryKind: kind, eventAt: at, offsetMinutes, extension }) => ({
          kind,
          at,
          offsetMinutes,
          automatic: extension?.authorKind === "automatic",
        })),
      minutes: projectWorkSessions(candidate, policy).map((session) => session.workedMinutes),
    };
  }
  return {
    clocked: version([]),
    requested: version(item.changes),
    ...(item.workerVersion && { worker: version(item.workerVersion.changes) }),
    rota,
  };
}
