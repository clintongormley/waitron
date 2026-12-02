import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustments } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { billDiscountReads, salesOf } from "./testing/bill-discounts.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { serveLine } from "./testing/serve-line.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// A Free held on a dish or an extra counts under the stage its dish was at when staff gave it
// (owner, 2026-12-02, "When given").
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

const { held, shown } = billDiscountReads(() => venue);

async function give(billId: string, ask: Record<string, unknown>) {
  const body = await inTx(venue, async (tx) => ({
    expectedRevision: await readOrderRevision(tx, billId),
    expectedEdit: await readBillEditState(tx, billId),
    reasonId: venue.reasonId.house,
    note: null,
  }));
  return send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    ...body,
    action: "comp",
    ...ask,
  });
}

/** A fired bill of `lines`, and its lines' ids by name, in line order. */
async function billOf(lines: RoundLine[]) {
  const { billId } = await billWith(venue, lines);
  const rows = await rowsOf(venue, billId);
  const idsOf = (name: string) => rows.filter((row) => row.name === name).map(({ id }) => id);
  return { billId, rows, idsOf };
}

async function serveAll(billId: string, lineNos: number[]) {
  for (const lineNo of lineNos) await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, lineNo));
}

async function payInCash(billId: string) {
  const paid = await cashPayment(venue, venue.cookie.staff, billId, await shown(billId));
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  expect(await salesOf(venue, billId)).toHaveLength(1);
  expect(await held(billId)).toEqual([]);
}

function stagesRecorded(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ action: adjustments.action, stage: adjustments.stage })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId)),
  );
}

describe("a Free held on a dish records the stage the dish was at when it was given", () => {
  it("counts a Burger made Free while fired, then served, then paid, as fired", async () => {
    const { billId, idsOf, rows } = await billOf([{ name: "Burger" }, { name: "Water" }]);

    const given = await give(billId, { lineId: idsOf("Burger")[0] });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    await serveAll(billId, [rows.find(({ name }) => name === "Burger")!.lineNo]);
    await payInCash(billId);

    expect(await stagesRecorded(billId)).toEqual([{ action: "comp", stage: "fired" }]);
  });

  it("counts Free on an extra given while its dish was fired, then served, as fired", async () => {
    const { billId, idsOf, rows } = await billOf([{ name: "Pizza", olives: 1 }, { name: "Water" }]);

    const given = await give(billId, { lineId: idsOf("Olives")[0] });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    await serveAll(billId, [rows.find(({ name }) => name === "Pizza")!.lineNo]);
    await payInCash(billId);

    expect(await stagesRecorded(billId)).toEqual([{ action: "comp", stage: "fired" }]);
  });

  it("counts Free on a row of three Croquettes given while fired, then served, as fired", async () => {
    const { billId, idsOf, rows } = await billOf([
      { name: "Croquettes", quantity: "3" },
      { name: "Water" },
    ]);
    const portions = idsOf("Croquettes");
    expect(portions).toHaveLength(3);

    const given = await give(billId, { lineId: portions[0], lineIds: portions });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect((await held(billId)).map(({ givenStage }) => givenStage)).toEqual([
      "fired",
      "fired",
      "fired",
    ]);
    await serveAll(
      billId,
      rows.filter(({ name }) => name === "Croquettes").map(({ lineNo }) => lineNo),
    );
    await payInCash(billId);

    expect(await stagesRecorded(billId)).toEqual([{ action: "comp", stage: "fired" }]);
  });
});
