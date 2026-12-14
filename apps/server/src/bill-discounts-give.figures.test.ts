import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Transaction } from "@waitron/db";
import { planAdjustment, type AdjustmentArgs } from "./adjustments-apply.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { giveHeldDiscount } from "./bill-discounts-give.js";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderFigures } from "./stored-order-lines.js";
import {
  billWith,
  inTx,
  lineIdOf,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

// The bill's figures a dish's save hands to the next dish of the same request, read once its
// discount is held, and withheld where something writes or issues after that reading.
let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    db.run(sql`update devices set receipt_printer_id = ${venue.printerId}`);
  },
});

const billOf = async (lines: RoundLine[]) => (await billWith(venue, lines)).billId;

async function argsFor(
  tx: Transaction,
  billId: string,
  lineId: string,
  ask: Pick<AdjustmentArgs, "action" | "percentBp" | "lineIds">,
): Promise<AdjustmentArgs> {
  const [order] = await tx
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  return {
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    expectedRevision: order!.revision,
    submissionId: randomUUID(),
    lineId,
    reasonId: venue.reasonId.house,
    note: null,
    operatorId: venue.staffId,
    ...ask,
  };
}

/** Plans `args` as the save does, holding a dish's discount while it is judged, and gives it. */
async function giveSaved(
  tx: Transaction,
  args: AdjustmentArgs,
  opts: {
    approvedBy: string | null;
    complete?: Parameters<typeof giveHeldDiscount>[5]["complete"];
  },
) {
  const plan = await planAdjustment(tx, venue.cfg, args, "en", { before: null, at: undefined });
  const given = await giveHeldDiscount(tx, venue.cfg, args, plan, plan.held!, {
    before: null,
    approvedBy: opts.approvedBy,
    given: plan.dish?.given,
    at: undefined,
    ...(opts.complete === undefined ? {} : { complete: opts.complete }),
  });
  return { plan, given };
}

const tenPercent = { action: "discount_percent", percentBp: 1000 } as const;

describe("the figures a held discount hands to the next dish", () => {
  it("hands back the bill as read after holding it", async () => {
    const billId = await billOf([{ name: "Soup", quantity: "2" }]);
    const row = [await lineIdOf(venue, billId, 1), await lineIdOf(venue, billId, 2)];
    await inTx(venue, async (tx) => {
      // A till row is held while it is judged.
      const args = await argsFor(tx, billId, row[0]!, { ...tenPercent, lineIds: row });
      const { plan, given } = await giveSaved(tx, args, { approvedBy: null });

      expect(plan.dish?.given).toBeDefined();
      expect(given.figures).toEqual(await storedOrderFigures(tx, args.orderId));
    });
  });

  it("hands back nothing once it approves the rows the plan held, so the next dish reads afresh", async () => {
    const billId = await billOf([{ name: "Soup", quantity: "2" }]);
    const row = [await lineIdOf(venue, billId, 1), await lineIdOf(venue, billId, 2)];
    await inTx(venue, async (tx) => {
      // A till row is held while it is judged.
      const args = await argsFor(tx, billId, row[0]!, { ...tenPercent, lineIds: row });
      const { plan, given } = await giveSaved(tx, args, { approvedBy: venue.managerId });

      expect(plan.dish?.given).toBeDefined();
      expect(given).not.toHaveProperty("figures");
    });
  });

  it("hands back nothing once the bill's invoice is issued, so the next dish reads afresh", async () => {
    const billId = await billOf([{ name: "Soup" }]);
    const lineId = await lineIdOf(venue, billId, 1);
    await inTx(venue, async (tx) => {
      const args = await argsFor(tx, billId, lineId, { action: "comp" });
      const { given } = await giveSaved(tx, args, {
        approvedBy: null,
        complete: () =>
          issueIfFullyPaid(
            tx,
            {
              db: venue.db,
              backend: venue.backend,
              clock: venue.clock,
              admission: testTradingAdmission(),
            },
            venue.cfg,
            args.orderId,
            venue.staffId,
            { closeZero: true },
          ),
      });

      expect(given.invoice).toBeDefined();
      expect(given).not.toHaveProperty("figures");
    });
  });
});
