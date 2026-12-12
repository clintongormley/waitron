import type { HoursOpenShift } from "./attendance-contract.js";
import { compareEvents, effectiveClockEntries } from "./effective-entries.js";
import { localWallClock, type TimeEntryRecord } from "./projection.js";
import { recordRoot } from "./record-projection.js";

export function openShiftsFor(entries: readonly TimeEntryRecord[]): HoursOpenShift[] {
  let open: HoursOpenShift | undefined;
  for (const entry of entries) {
    switch (entry.entryKind) {
      case "in":
        open = { start: entry, breakStart: null };
        break;
      case "out":
        open = undefined;
        break;
      case "break_start":
        if (open) open.breakStart = entry;
        break;
      case "break_end":
        if (open) open.breakStart = null;
        break;
    }
  }
  return open === undefined ? [] : [open];
}
export function entriesFromOpenShift(
  entries: readonly TimeEntryRecord[],
  { start }: HoursOpenShift,
): TimeEntryRecord[] {
  return entries.filter((entry) => compareEvents(entry, start) >= 0);
}

/** The recorded entries of a shift clocked in on `date` and still open that a read of `date`
 * leaves out because they fall on a later day. */
export function openShiftEntriesAfterDay(
  entries: readonly TimeEntryRecord[],
  date: string,
  shown: ReadonlySet<string>,
): TimeEntryRecord[] {
  const effective = effectiveClockEntries(entries).sort(compareEvents);
  const [open] = openShiftsFor(effective);
  if (!open || localWallClock(open.start.eventAt, open.start.offsetMinutes).slice(0, 10) !== date)
    return [];
  const byId = new Map(entries.map((entry) => [entry.entryId, entry]));
  const roots = new Set(
    entriesFromOpenShift(effective, open).map((entry) => recordRoot(entry, byId).entryId),
  );
  return entries.filter(
    (entry) => !shown.has(entry.entryId) && roots.has(recordRoot(entry, byId).entryId),
  );
}

/** The effective clock-in of the first shift after the latest clock-in among `shown`. */
export function nextClockInAfter(
  entries: readonly TimeEntryRecord[],
  shown: ReadonlySet<string>,
): TimeEntryRecord | undefined {
  const clockIns = effectiveClockEntries(entries)
    .filter(({ entryKind }) => entryKind === "in")
    .sort(compareEvents);
  let latestShown = -1;
  clockIns.forEach((entry, index) => {
    if (shown.has(entry.entryId)) latestShown = index;
  });
  return latestShown < 0 ? undefined : clockIns[latestShown + 1];
}
