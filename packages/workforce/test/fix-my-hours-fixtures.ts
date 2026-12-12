import type { AttendanceDayView } from "../src/attendance-contract.js";
import { hoursDay } from "./hours-view-fixtures.js";

type Kind = "in" | "break_start" | "break_end" | "out";

/** A worker's day at a +01:00 venue (Madrid in winter), each time given as its wall clock. */
export function fixDay(
  times: [kind: Kind, wall: string, automatic?: boolean][],
  date = "2026-11-26",
): AttendanceDayView {
  const day = hoursDay();
  const row = day.record.entries[0]!;
  day.date = date;
  day.timeZone = "Europe/Madrid";
  day.record.entries = times.map(([kind, wall, automatic], index) => {
    const at = new Date(Date.parse(`${wall}:00.000Z`) - 3_600_000).toISOString();
    return {
      ...row,
      author: { kind: automatic ? "automatic" : "worker", personId: null },
      entry: {
        ...row.entry,
        entryId: `${kind}-${index}`,
        entryKind: kind,
        eventAt: at,
        recordedAt: at,
        sequenceNo: index + 1,
        offsetMinutes: 60,
        extension: { ...row.entry.extension!, authorKind: automatic ? "automatic" : "worker" },
      },
    } as (typeof day.record.entries)[number];
  });
  return day;
}

/** A published rota shift at the same +01:00 venue, given as its wall clock start and end. */
export function rotaShift(starts: string, ends: string) {
  const at = (wall: string) => new Date(Date.parse(`${wall}:00.000Z`) - 3_600_000).toISOString();
  return {
    startsAt: at(starts),
    startsOffsetMinutes: 60,
    endsAt: at(ends),
    endsOffsetMinutes: 60,
  };
}
