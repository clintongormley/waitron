import type {
  AttendanceChange,
  ApprovalHours,
  CorrectionItem,
  RotaShift,
} from "./attendance-contract.js";
import { previewSource, previewEntries } from "./attendance-day-edit.js";
import {
  compareEvents,
  compareRecording,
  originalEntry,
  isClockEntry,
} from "./effective-entries.js";
import { projectWorkSessions, type TimeEntryRecord } from "./projection.js";
import { entryDate } from "./record-period.js";
import type { PaidBreakPolicy } from "./ruleset.js";

export function requestDay(item: CorrectionItem) {
  const first = item.changes[0]!;
  return item.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes });
}

export function comparisonsForPerson(entries: TimeEntryRecord[], policy: PaidBreakPolicy | null) {
  const source = previewSource(entries);
  const days = new Map<string, TimeEntryRecord[]>();
  let open: string | undefined;
  for (const entry of [...source.effective.values()].sort(compareEvents)) {
    if (entry.entryKind === "in") open = entryDate(entry);
    const date = open ?? entryDate(entry);
    const day = days.get(date) ?? [];
    day.push(entry);
    days.set(date, day);
    if (entry.entryKind === "out") open = undefined;
  }
  function root(id: string) {
    const entry = source.byId.get(id);
    return entry ? originalEntry(entry, source.byId).entryId : id;
  }
  return (item: CorrectionItem, rota: RotaShift[]) => {
    const day = days.get(requestDay(item)) ?? [];
    function version(changes: AttendanceChange[], proposal?: TimeEntryRecord): ApprovalHours {
      // A later approval can replace the entry a disputed proposal still points to.
      const retimed = new Map(
        changes.flatMap((change) =>
          "entryId" in change.target ? [[root(change.target.entryId), change] as const] : [],
        ),
      );
      // Times first recorded after the dispute's proposal were never part of that proposal.
      const base = proposal
        ? day.filter((entry) => compareRecording(originalEntry(entry, source.byId), proposal) < 0)
        : day;
      const rows = base.map((entry) => {
        const time = retimed.get(root(entry.entryId));
        return {
          target: { entryId: entry.entryId },
          at: time?.at ?? entry.eventAt,
          offsetMinutes: time?.offsetMinutes ?? entry.offsetMinutes,
        };
      });
      const candidate = previewEntries(item.personId, source, [
        ...rows,
        ...changes.filter(({ target }) => "missingKind" in target),
      ]).sort(compareEvents);
      return {
        times: candidate
          .filter(isClockEntry)
          .map(({ entryKind: kind, eventAt: at, offsetMinutes, entryId }) => ({
            kind,
            at,
            offsetMinutes,
            automatic: source.effective.get(entryId)?.extension?.authorKind === "automatic",
          })),
        minutes: projectWorkSessions(candidate, policy).map((session) => session.workedMinutes),
      };
    }
    return {
      clocked: version([]),
      requested: version(
        item.changes,
        item.status === "disputed" ? source.byId.get(item.requestEntryIds[0]!) : undefined,
      ),
      ...(item.workerVersion && { worker: version(item.workerVersion.changes) }),
      rota,
    };
  };
}
