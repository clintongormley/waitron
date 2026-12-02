import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustmentLines, adjustments } from "@waitron/adjustments";
import { activityLog } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ExtraSelection } from "@waitron/shared";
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
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import "./errors.js";

// The comp window's Free, percentage or amount off an extra, held on the bill under the extra as
// a row of its own until the invoice (plan A1621 PR 7d), through the till's routes.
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

async function body(billId: string, ask: Record<string, unknown>) {
  return inTx(venue, async (tx) => ({
    expectedRevision: await readOrderRevision(tx, billId),
    expectedEdit: await readBillEditState(tx, billId),
    reasonId: venue.reasonId.house,
    note: null,
    ...ask,
  }));
}

async function give(billId: string, ask: Record<string, unknown>) {
  return send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    ...(await body(billId, ask)),
  });
}

async function preview(billId: string, ask: Record<string, unknown>) {
  return send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/working-orders/${billId}/adjustments/preview`,
    await body(billId, ask),
  );
}

async function remove(billId: string, discountId: string) {
  const { expectedRevision, expectedEdit } = await body(billId, {});
  return send(
    venue.app,
    venue.cookie.staff,
    "DELETE",
    `/api/working-orders/${billId}/discounts/${discountId}`,
    { submissionId: randomUUID(), expectedRevision, expectedEdit },
  );
}

const free = { action: "comp" };
const tenPercent = { action: "discount_percent", percentBp: 1000 };

/** A bill of `lines`: its first Pizza, the Olives on it, and every line's id in line order. */
async function billOf(lines: RoundLine[], opts: Parameters<typeof billWith>[2] = {}) {
  const { billId } = await billWith(venue, lines, opts);
  const rows = await rowsOf(venue, billId);
  return {
    billId,
    pizzaId: rows.find(({ name }) => name === "Pizza")!.id,
    olivesId: rows.find(({ name }) => name === "Olives")!.id,
    rows,
  };
}

/** A held bill of a Water and a 9.00 Pizza with two 1.50 Olives: 14.00. */
const pizzaWithOlives: RoundLine[] = [{ name: "Water" }, { name: "Pizza", olives: 2 }];

async function prices(billId: string) {
  return (await rowsOf(venue, billId)).map(({ name, quantity, unitPriceGross, lineTotal }) => [
    name,
    quantity,
    unitPriceGross,
    lineTotal,
  ]);
}

/** Each comp or discount recorded on `billId`, with what each of its lines took off, in cents. */
function recorded(billId: string) {
  return inTx(venue, async (tx) => {
    const records = await tx
      .select({ id: adjustments.id, action: adjustments.action, reduction: adjustments.reduction })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId));
    const lines = await tx
      .select({
        adjustmentId: adjustmentLines.adjustmentId,
        lineId: adjustmentLines.lineId,
        reduction: adjustmentLines.reduction,
      })
      .from(adjustmentLines);
    return records.map(({ id, action, reduction }) => ({
      action,
      reduction,
      lines: lines
        .filter(({ adjustmentId }) => adjustmentId === id)
        .map(({ lineId, reduction: taken }) => [lineId, taken]),
    }));
  });
}

async function payInCash(billId: string) {
  return cashPayment(venue, venue.cookie.staff, billId, await shown(billId));
}

/** Saves `billId`'s held basket as its Water, `waterId`, and its Pizza, `pizzaId`, with `extras`. */
async function savePizza(
  billId: string,
  waterId: string,
  pizzaId: string,
  extras: ExtraSelection[],
) {
  return updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    operatorId: venue.staffId,
    lines: [
      { workingOrderLineId: waterId, menuItemId: venue.item("Water"), quantity: "1" },
      { workingOrderLineId: pizzaId, menuItemId: venue.item("Pizza"), quantity: "1", extras },
    ],
  });
}

describe("Free or a discount on an extra, held on the bill (spec 6.2, 7.3)", () => {
  it("holds Free under two Olives, the Olives keeping their price, and writes them at 0.00 with a comp on the Olives at the invoice", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);
    expect(await shown(billId)).toBe("14.00");

    const given = await give(billId, { ...free, lineId: olivesId });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await held(billId)).toMatchObject([
      {
        lineId: olivesId,
        workingOrderId: null,
        action: "comp",
        percentBp: null,
        amount: null,
        origin: "given",
      },
    ]);
    expect(await prices(billId)).toEqual([
      ["Water", "1.000", "2.00", "2.00"],
      ["Pizza", "1.000", "9.00", "9.00"],
      ["Olives", "2.000", "1.50", "3.00"],
    ]);
    expect(await shown(billId)).toBe("11.00");
    expect(await recorded(billId)).toEqual([]);

    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 1100 }]);
    expect(await held(billId)).toEqual([]);
    expect(await prices(billId)).toEqual([
      ["Water", "1.000", "2.00", "2.00"],
      ["Pizza", "1.000", "9.00", "9.00"],
      ["Olives", "2.000", "0.00", "0.00"],
    ]);
    expect(await recorded(billId)).toEqual([
      { action: "comp", reduction: 300, lines: [[olivesId, 300]] },
    ]);
  });

  // The written figures are what giving the same discount wrote onto the Olives before 7d.
  it("holds 10% off two Olives, shows 0.30 off, and writes them at 1.35 with 0.30 recorded at the invoice", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);

    expect((await give(billId, { ...tenPercent, lineId: olivesId })).status).toBe(200);

    expect(await held(billId)).toMatchObject([
      { lineId: olivesId, action: "discount_percent", percentBp: 1000, origin: "given" },
    ]);
    expect(await prices(billId)).toContainEqual(["Olives", "2.000", "1.50", "3.00"]);
    expect(await shown(billId)).toBe("13.70");

    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 1370 }]);
    expect(await prices(billId)).toContainEqual(["Olives", "2.000", "1.35", "2.70"]);
    expect(await recorded(billId)).toEqual([
      { action: "discount_percent", reduction: 30, lines: [[olivesId, 30]] },
    ]);
  });

  it("holds 0.50 off two Olives and writes them at 1.25 with 0.50 recorded at the invoice", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);

    const given = await give(billId, {
      action: "discount_amount",
      amount: "0.50",
      lineId: olivesId,
    });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await held(billId)).toMatchObject([
      { lineId: olivesId, action: "discount_amount", amount: 50, origin: "given" },
    ]);
    expect(await prices(billId)).toContainEqual(["Olives", "2.000", "1.50", "3.00"]);
    expect(await shown(billId)).toBe("13.50");

    expect((await payInCash(billId)).status).toBe(200);
    expect(await prices(billId)).toContainEqual(["Olives", "2.000", "1.25", "2.50"]);
    expect(await recorded(billId)).toEqual([
      { action: "discount_amount", reduction: 50, lines: [[olivesId, 50]] },
    ]);
  });

  it("takes 10% off the Olives off with Remove, the bill's total back", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);
    expect((await give(billId, { ...tenPercent, lineId: olivesId })).status).toBe(200);
    const [ten] = await held(billId);

    const removed = await remove(billId, ten!.id);

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("14.00");
  });

  it("refuses 3.01 off Olives worth 3.00, holding nothing", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);

    const given = await give(billId, {
      action: "discount_amount",
      amount: "3.01",
      lineId: olivesId,
    });

    expect(given.json).toMatchObject({ code: "adjustment.exceeds_amount" });
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("14.00");
  });
});

describe("an extra's discount goes with the extra (spec 6.4)", () => {
  it("drops Free on the Olives when a held order's save takes them off, the Pizza keeping its own 10%", async () => {
    const { billId, pizzaId, olivesId, rows } = await billOf(pizzaWithOlives, { release: "hold" });
    expect((await give(billId, { ...tenPercent, lineId: pizzaId })).status).toBe(200);
    expect((await give(billId, { ...free, lineId: olivesId })).status).toBe(200);
    expect(await held(billId)).toHaveLength(2);
    expect(await shown(billId)).toBe("10.10");

    await savePizza(billId, rows.find(({ name }) => name === "Water")!.id, pizzaId, []);

    expect(await held(billId)).toMatchObject([
      { lineId: pizzaId, action: "discount_percent", percentBp: 1000 },
    ]);
    expect(await shown(billId)).toBe("10.10");
  });

  it("drops 10% off the Olives when the Olives of a dish not yet sent are cancelled", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives, { release: "hold" });
    expect((await give(billId, { ...tenPercent, lineId: olivesId })).status).toBe(200);
    expect(await held(billId)).toMatchObject([{ lineId: olivesId }]);

    const cancelled = await give(billId, {
      action: "cancel",
      lineId: olivesId,
      reasonId: venue.reasonId.houseVoid,
    });

    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("11.00");
  });
});

describe("the Olives of a till row of two Pizzas", () => {
  it("holds Free as one row per Pizza's Olives, given together, removed together", async () => {
    const { billId, rows } = await billOf([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const olives = rows.filter(({ name }) => name === "Olives").map(({ id }) => id);
    expect(olives).toHaveLength(2);
    expect(await shown(billId)).toBe("21.00");

    const given = await give(billId, { ...free, lineId: olives[0], lineIds: olives });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const comps = await held(billId);
    expect(comps.map(({ lineId, action }) => [lineId, action])).toEqual(
      expect.arrayContaining(olives.map((lineId) => [lineId, "comp"])),
    );
    expect(comps).toHaveLength(2);
    expect(comps[0]!.givenTogether).toBe(comps[1]!.givenTogether);
    expect(await shown(billId)).toBe("18.00");

    expect((await remove(billId, comps[1]!.id)).status).toBe(200);
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("21.00");
  });
});

describe("the comp window's figures for an extra's discount", () => {
  it("previews Free on the Olives as 3.00 off the Olives alone, the Pizza untouched", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);

    const shownFirst = await preview(billId, { ...free, lineId: olivesId });

    expect(shownFirst.json).toMatchObject({
      reduction: "3.00",
      billTotal: { before: "14.00", after: "11.00" },
      lines: [{ lineId: olivesId, reduction: "3.00" }],
    });
    expect(await held(billId)).toEqual([]);
  });

  it("previews Free on a row's Olives as both Olives, holding nothing", async () => {
    const { billId, rows } = await billOf([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const olives = rows.filter(({ name }) => name === "Olives").map(({ id }) => id);

    const shownFirst = await preview(billId, { ...free, lineId: olives[0], lineIds: olives });

    expect(shownFirst.json).toMatchObject({
      reduction: "3.00",
      billTotal: { before: "21.00", after: "18.00" },
      lines: [{ lineId: olives[0], reduction: "3.00" }],
    });
    expect(await held(billId)).toEqual([]);
  });
});

describe("discount.given for an extra", () => {
  it("names the extra as an extra", async () => {
    const { billId, olivesId } = await billOf(pizzaWithOlives);

    await give(billId, { ...free, lineId: olivesId });

    const entries = await inTx(venue, (tx) =>
      tx
        .select({ data: activityLog.data })
        .from(activityLog)
        .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
    );
    expect(entries).toMatchObject([
      { data: { on: { kind: "extra", targetName: "Olives" }, action: "comp", takes: "3.00" } },
    ]);
  });
});
