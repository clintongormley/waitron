import { randomUUID } from "node:crypto";
import { nodes } from "@waitron/db";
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
}

/** Makes a live venue in `target` that receives what `source` holds. */
export async function goLive(
  source: Suite,
  target: Suite,
  initialAdministratorId: string,
  { today, now, sessionId, taxId }: GoingLive,
) {
  const [practice] = await source.db.select({ id: nodes.id }).from(nodes);
  const request = practiceRequest();
  return applyVenue(planVenue({ ...request, taxId: taxId ?? request.taxId }, ALL_MODULES), {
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
