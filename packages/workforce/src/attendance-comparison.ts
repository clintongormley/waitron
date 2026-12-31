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
import type { ClockEntryKind } from "./record-types.js";
import type { PaidBreakPolicy } from "./ruleset.js";

export function approvalTimes(times: (TimeEntryRecord & { entryKind: ClockEntryKind })[]) {
  return times.map((time) => ({
    kind: time.entryKind,
    at: time.eventAt,
    offsetMinutes: time.offsetMinutes,
    automatic: time.extension?.authorKind === "automatic",
  }));
}

export function requestDay(item: CorrectionItem) {
  const first = item.changes[0]!;
  return item.date ?? entryDate({ eventAt: first.at, offsetMinutes: first.offsetMinutes });
}

function indexedDays(entries: TimeEntryRecord[]) {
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
  return { source, days };
}

export function comparisonsForPerson(entries: TimeEntryRecord[], policy: PaidBreakPolicy | null) {
  const current = indexedDays(entries);
  function root(id: string) {
    const { source } = current;
    const entry = source.byId.get(id);
    return entry ? originalEntry(entry, source.byId).entryId : id;
  }
  return (item: CorrectionItem, rota: RotaShift[]) => {
    function version(changes: AttendanceChange[], proposal?: TimeEntryRecord): ApprovalHours {
      // A later approval can also change times the manager left untouched.
      const { source, days } = proposal
        ? indexedDays(
            entries.filter((entry) => isClockEntry(entry) || compareRecording(entry, proposal) < 0),
          )
        : current;
      const base = days.get(requestDay(item)) ?? [];
      const retimed = new Map(
        changes.flatMap((change) =>
          "entryId" in change.target ? [[root(change.target.entryId), change] as const] : [],
        ),
      );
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
        item.status === "disputed" ? current.source.byId.get(item.requestEntryIds[0]!) : undefined,
      ),
      ...(item.workerVersion && { worker: version(item.workerVersion.changes) }),
      rota,
    };
  };
}
