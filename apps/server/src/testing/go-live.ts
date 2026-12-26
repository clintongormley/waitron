import { randomUUID } from "node:crypto";
import {
  floorZones,
  nodes,
  openingHours,
  seasons,
  specialDayDates,
  specialDays,
  type Database,
} from "@waitron/db";
import type { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { planVenue } from "@waitron/provisioning";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { copyVenueForGoLive } from "../go-live-copy.js";
import { ALL_MODULES } from "../modules.js";
import { practiceRequest } from "./practice-export.js";

type Suite = ReturnType<typeof useVenueDb>;
interface GoingLive {
  today: string;
  now?: Date;
  sessionId?: string;
  taxId?: string;
  dayCutover?: string;
}

/** Makes a live venue in `target` that receives what `source` holds. */
export async function goLive(
  source: Suite,
  target: Suite,
  initialAdministratorId: string,
  { today, now, sessionId, taxId, dayCutover }: GoingLive,
) {
  const [practice] = await source.db.select({ id: nodes.id }).from(nodes);
  const request = practiceRequest();
  request.taxId = taxId ?? request.taxId;
  request.dayCutover = dayCutover ?? request.dayCutover;
  return applyVenue(planVenue(request, ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    initialAdministratorId,
    beforeCommit: (tx, { nodeId }) =>
      copyVenueForGoLive({ venue: source.db, node: source.node }, tx, {
        practiceNodeId: practice!.id,
        liveNodeId: nodeId!,
        sessionId: sessionId ?? randomUUID(),
        today,
        now: now ?? new Date(`${today}T12:00:00Z`),
      }),
  });
}

/** Closes a zone from 20:00 to 05:00: every Friday, or on one `date` whose next day is not listed. */
export async function nightHours(db: Database, date?: string) {
  const [zone] = await db.select().from(floorZones);
  const times = { startsAt: "20:00:00", endsAt: "05:00:00" };
  const night = { zoneId: zone!.id, kind: "closed", ...times } as const;
  if (date === undefined) {
    const every = await db.select().from(seasons);
    const fridays = every.map(({ id }) => ({ ...night, seasonId: id, weekday: 5 }));
    await db.insert(openingHours).values(fridays);
    return;
  }
  const [special] = await db.insert(specialDays).values({ name: "Party" }).returning();
  const party = { specialDayId: special!.id, date };
  const [day] = await db.insert(specialDayDates).values(party).returning();
  await db.insert(openingHours).values({ ...night, specialDayDateId: day!.id });
}
