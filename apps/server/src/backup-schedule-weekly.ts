import { createHash } from "node:crypto";
import type { BackupSchedule } from "./backup-config.js";
import { nextFireMs, type ScheduleClock } from "./backup-schedule.js";

export function weeklyCloudDueMs(
  schedule: BackupSchedule,
  clock: ScheduleClock,
  storedAt: Date,
  venueId: string,
  jitterSeed: string,
): number {
  const weekday = createHash("sha256").update(venueId).digest().readUInt32BE() % 7;
  const midnight = nextFireMs(
    { kind: "wall-clock", days: [weekday], at: { hour: 0, minute: 0 } },
    clock,
    storedAt,
    jitterSeed,
  );
  // Interval passes keep their own cadence. The first one on or after midnight qualifies.
  return schedule.kind === "interval"
    ? midnight
    : nextFireMs(schedule, clock, new Date(midnight - 1), jitterSeed);
}
