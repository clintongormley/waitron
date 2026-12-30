import type { TimeEntryRecord } from "./projection.js";
import type { AttendanceChange, AttendanceDayView } from "./attendance-contract.js";
import { effectiveClockEntries, originalEntry } from "./effective-entries.js";
import { projectWorkSessions } from "./projection.js";
import { nextDate } from "./record-dates.js";

export { effectiveClockEntries, originalEntry, projectWorkSessions };

export function keepsRequestedArrival(
  change: AttendanceChange | undefined,
  previous?: AttendanceChange[],
): boolean {
  return (
    !!change &&
    "missingKind" in change.target &&
    change.target.missingKind === "in" &&
    !!previous?.some(
      ({ target, at, offsetMinutes }) =>
        "missingKind" in target &&
        target.missingKind === "in" &&
        at === change.at &&
        offsetMinutes === change.offsetMinutes,
    )
  );
}

export function attendanceEditDateInRange(
  editedDate: string,
  workDate: string | undefined,
  tomorrow: string | undefined,
  newClockIn = false,
  rotaDay?: string,
): boolean {
  return (
    editedDate === workDate ||
    (newClockIn
      ? editedDate === rotaDay && nextDate(editedDate) === workDate
      : editedDate === tomorrow)
  );
}

export function dayEditorRows(view: AttendanceDayView, requested: AttendanceChange[]) {
  const retimes = new Map(
    requested.flatMap((change) =>
      "entryId" in change.target ? [[change.target.entryId, change] as const] : [],
    ),
  );
  return [
    ...view.record.entries
      .filter((row) => row.effective)
      .sort((a, b) => a.entry.eventAt.localeCompare(b.entry.eventAt))
      .map(
        ({ entry }) =>
          retimes.get(entry.entryId) ?? {
            target: { entryId: entry.entryId },
            at: entry.eventAt,
            offsetMinutes: entry.offsetMinutes,
          },
      ),
    ...requested.filter((change) => "missingKind" in change.target),
  ];
}

export function previewDayMinutes(view: AttendanceDayView, changes: AttendanceChange[]): number {
  const entries = view.record.entries.map(({ entry }) => entry);
  return projectWorkSessions(
    previewEntries(view.personId, previewSource(entries), changes),
    view.paidBreakPolicy,
  ).reduce((total, session) => total + session.workedMinutes, 0);
}

export function previewSource(entries: TimeEntryRecord[]) {
  const byId = new Map(entries.map((entry) => [entry.entryId, entry]));
  const effective = new Map(effectiveClockEntries(entries).map((entry) => [entry.entryId, entry]));
  return { byId, effective };
}

export function previewEntries(
  personId: string,
  { byId, effective }: ReturnType<typeof previewSource>,
  changes: AttendanceChange[],
) {
  return changes.flatMap<TimeEntryRecord>(({ target, at, offsetMinutes }, sequenceNo) => {
    if ("missingKind" in target)
      return [
        {
          personId,
          entryId: `added-${sequenceNo}`,
          entryKind: target.missingKind,
          nodeId: "",
          sequenceNo,
          recordedAt: at,
          eventAt: at,
          offsetMinutes,
        },
      ];
    const entry = effective.get(target.entryId);
    return entry
      ? [
          {
            ...entry,
            correctsEntryId: null,
            eventAt: at,
            offsetMinutes,
            extension: originalEntry(entry, byId).extension,
          },
        ]
      : [];
  });
}
