import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustmentLines, adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { billDiscountReads, salesOf } from "./testing/bill-discounts.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  REASONS,
  rowsOf,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import { expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

// The comp window's Free on a dish, held on the bill under the dish as a row of its own until the
// invoice (plan A1621 PR 7d), through the till's routes.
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

/** A bill of `lines`, its first dish line, and every line's id in line order. */
async function billOf(lines: RoundLine[], opts: Parameters<typeof billWith>[2] = {}) {
  const { billId } = await billWith(venue, lines, opts);
  const rows = await rowsOf(venue, billId);
  return {
    billId,
    dishId: rows.find(({ parentLineId }) => parentLineId === null)!.id,
    lineIds: rows.map(({ id }) => id),
  };
}

async function prices(billId: string) {
  return (await rowsOf(venue, billId)).map(({ name, quantity, unitPriceGross, lineTotal }) => [
    name,
    quantity,
    unitPriceGross,
    lineTotal,
  ]);
}

/** Saves `billId`'s held Pizza, `dishId`, with `olives` Olives, after its Water, `waterId`. */
async function setOlives(billId: string, dishId: string, waterId: string, olives: number) {
  return updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    operatorId: venue.staffId,
    lines: [
      { workingOrderLineId: waterId, menuItemId: venue.item("Water"), quantity: "1" },
      {
        workingOrderLineId: dishId,
        menuItemId: venue.item("Pizza"),
        quantity: "1",
        extras: [
          { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: olives }] },
        ],
      },
    ],
  });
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

describe("Free on a dish, held on the bill (spec 6.2, 7.3)", () => {
  it("holds Free under a 9.00 Pizza with Olives, covers Olives added later, and writes both at 0.00 with one comp at the invoice", async () => {
    const { billId, lineIds } = await billOf([{ name: "Water" }, { name: "Pizza", olives: 1 }], {
      release: "hold",
    });
    const [waterId, dishId] = lineIds;
    expect(await shown(billId)).toBe("12.50");

    const given = await give(billId, { ...free, lineId: dishId });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await held(billId)).toMatchObject([
      {
        lineId: dishId,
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
      ["Olives", "1.000", "1.50", "1.50"],
    ]);
    expect(await shown(billId)).toBe("2.00");
    expect(await recorded(billId)).toEqual([]);

    await setOlives(billId, dishId, waterId!, 2);
    expect(await prices(billId)).toEqual([
      ["Water", "1.000", "2.00", "2.00"],
      ["Pizza", "1.000", "9.00", "9.00"],
      ["Olives", "2.000", "1.50", "3.00"],
    ]);
    expect(await shown(billId)).toBe("2.00");

    const olivesId = (await rowsOf(venue, billId)).find(({ name }) => name === "Olives")!.id;

    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 200 }]);
    expect(await held(billId)).toEqual([]);
    expect(await prices(billId)).toEqual([
      ["Water", "1.000", "2.00", "2.00"],
      ["Pizza", "1.000", "0.00", "0.00"],
      ["Olives", "2.000", "0.00", "0.00"],
    ]);
    expect(await recorded(billId)).toEqual([
      {
        action: "comp",
        reduction: 1200,
        lines: expect.arrayContaining([
          [dishId, 900],
          [olivesId, 300],
        ]),
      },
    ]);
  });

  it("takes Free off with Remove, the bill's total back", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }, { name: "Water" }]);
    expect((await give(billId, { ...free, lineId: dishId })).status).toBe(200);
    expect(await shown(billId)).toBe("2.00");
    const [comp] = await held(billId);

    const removed = await remove(billId, comp!.id);

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("14.00");
  });

  it("holds Free on a row of three Croquettes as three rows given together, removed together", async () => {
    const { billId, lineIds } = await billOf([
      { name: "Croquettes", quantity: "3" },
      { name: "Water" },
    ]);
    const portions = lineIds.slice(0, 3);

    const given = await give(billId, { ...free, lineId: portions[0], lineIds: portions });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const rows = await held(billId);
    expect(rows.map(({ lineId, action }) => [lineId, action])).toEqual(
      expect.arrayContaining(portions.map((lineId) => [lineId, "comp"])),
    );
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map(({ givenTogether }) => givenTogether)).size).toBe(1);
    expect(await shown(billId)).toBe("2.00");

    expect((await remove(billId, rows[2]!.id)).status).toBe(200);
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("11.99");
  });

  it("leaves the bill open when Free brings it to zero, then the button issues the invoice, the Burger written at 0.00 and nothing left held (D14)", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }]);

    const given = await give(billId, { ...free, lineId: dishId });

    await expectClosedByButton(venue, venue.cookie.staff, billId, given);
    expect(await salesOf(venue, billId)).toEqual([{ total: 0 }]);
    expect(await held(billId)).toEqual([]);
    expect(await prices(billId)).toEqual([["Burger", "1.000", "0.00", "0.00"]]);
    expect(await recorded(billId)).toEqual([
      { action: "comp", reduction: 1200, lines: [[dishId, 1200]] },
    ]);
  });
});

describe("the comp window judges Free on a dish by its price and its extras'", () => {
  /** A reason like Guest complaint whose comps on a bill may come to `maxAmount`. */
  const reasonUpTo = (maxAmount: string) =>
    inTx(
      venue,
      async (tx) =>
        (
          await createAdjustmentReason(tx, {
            ...REASONS.complaint,
            name: `Up to ${maxAmount} ${randomUUID()}`,
            names: {},
            maxAmount: decimal(maxAmount),
          })
        ).id,
    );

  it("asks for a PIN for Free on a 9.00 Pizza with 1.50 of Olives under a 10.49 limit, and not under 10.50", async () => {
    const under = await reasonUpTo("10.49");
    const at = await reasonUpTo("10.50");
    const { billId, dishId } = await billOf([{ name: "Pizza", olives: 1 }, { name: "Water" }]);

    expect(
      (await preview(billId, { ...free, lineId: dishId, reasonId: under })).json,
    ).toMatchObject({ reduction: "10.50", needsApproval: { by: "limit" } });
    expect((await give(billId, { ...free, lineId: dishId, reasonId: under })).json).toMatchObject({
      code: "adjustment.approval_required",
    });
    expect(await held(billId)).toEqual([]);

    expect((await preview(billId, { ...free, lineId: dishId, reasonId: at })).json).toMatchObject({
      reduction: "10.50",
      needsApproval: null,
    });
    const approved = await give(billId, {
      ...free,
      lineId: dishId,
      reasonId: under,
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    expect(approved.status).toBe(200);
    expect(await held(billId)).toMatchObject([
      { lineId: dishId, action: "comp", approvedBy: venue.managerId },
    ]);
    expect(await shown(billId)).toBe("2.00");
  });
});
