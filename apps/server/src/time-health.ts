import type { ClockServiceStatus } from "./box-host-client.js";

/** Whether the system clock is NTP-synchronised, as the box's clock service reads it from the
 * host's `timedatectl`. `source: "unavailable"` (never `warn: true`) where that service does not
 * answer — dev machines, Docker Desktop, a host without systemd — so the probe never cries wolf
 * where it cannot know. */
export type TimeHealth = { synced: boolean; source: "timedatectl" | "unavailable"; warn: boolean };

export async function checkTimeHealth(deps: {
  status: () => Promise<ClockServiceStatus>;
}): Promise<TimeHealth> {
  const status = await deps.status();
  if (!status.available) return { synced: false, source: "unavailable", warn: false };
  return { synced: status.synchronised, source: "timedatectl", warn: !status.synchronised };
}
