import type { Transaction } from "@waitron/db";
import { rangeDates } from "@waitron/venue-service";
import { resolveBookingPaint } from "./paint.js";
import { listProfiles } from "./profiles.js";
import { zoneLimits } from "./size-check.js";
import { zoneCapacities } from "./most-guests.js";

export async function onlineAreaSizes(
  tx: Transaction,
  departmentId: string,
  today: string,
  furthest: string,
) {
  const paint = await resolveBookingPaint(tx, departmentId, rangeDates(today, furthest));
  const used = new Set(
    [...paint.values()].flatMap((blocks) => blocks.map((block) => block.profileId)),
  );
  const profiles = (await listProfiles(tx, departmentId)).filter((p) => used.has(p.id));
  const capacities = await zoneCapacities(tx, departmentId);
  return (id: string) => {
    for (let party = capacities.get(id) ?? 0; party > 0; party--) {
      if (
        profiles.some((profile) => {
          const { arrivals } = profile;
          if (
            arrivals.kind === "any" &&
            arrivals.guestsPerTime !== null &&
            party > arrivals.guestsPerTime
          )
            return false;
          return zoneLimits(profile, party)?.has(id) ?? true;
        })
      )
        return party;
    }
    return 0;
  };
}
