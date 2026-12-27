import { onTestFinished } from "vitest";
import { invoiceSeries, withTransaction } from "@waitron/db";
import { seedNode } from "@waitron/db/testing/seed.js";
import {
  openSuccessorInstallation,
  recordTakeover,
} from "@waitron/fiscal-verifactu/test/takeover-fixture.js";
import type { NodeId } from "@waitron/shared";
import type { BillVenue } from "./bill-venue.js";

// Invoice numbers are unique across the taxpayer's boxes, so each new box numbers its own series.
let takeovers = 0;

/**
 * Makes `venue` the box that took over from the one that issued its sales so far: a new node with
 * its own open installation and corrective series, recorded as a finished handover from the old
 * box, or as `scenario` says, at `activatedAt` when given; that box's records stay as they are.
 * With `standard`, the new box also gets a standard series, for a test that issues a new sale there.
 * `venue.cfg`, and every app `venue.appWith` mounts from now on, name the new box until the test
 * finishes; `venue.app` keeps the old one. Answers the new node.
 */
export async function takeOver(
  venue: BillVenue,
  {
    standard = false,
    series = `T${++takeovers}`,
    scenario,
    activatedAt,
  }: {
    standard?: boolean;
    series?: string;
    scenario?: "controlled" | "emergency";
    activatedAt?: string;
  } = {},
): Promise<NodeId> {
  const was = venue.cfg.nodeId;
  const nodeId = await withTransaction(venue.db, async (tx) => {
    const node = await seedNode(tx);
    await openSuccessorInstallation(tx, was, node);
    await tx
      .insert(invoiceSeries)
      .values([
        { nodeId: node, code: `${series}R`, purpose: "corrective" },
        { nodeId: node, code: `${series}F`, purpose: "full_corrective" },
        ...(standard ? [{ nodeId: node, code: `${series}S`, purpose: "standard" as const }] : []),
      ]);
    return node;
  });
  await recordTakeover(venue.db, was, nodeId, scenario, activatedAt);
  Object.assign(venue.cfg, { nodeId });
  onTestFinished(() => {
    Object.assign(venue.cfg, { nodeId: was });
  });
  return nodeId;
}
