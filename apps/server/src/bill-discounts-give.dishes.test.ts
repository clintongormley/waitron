import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { adjustments, createAdjustmentReason, insertPendingDiscount } from "@waitron/adjustments";
import { activityLog, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, type ExtraSelection } from "@waitron/shared";
import { applyAdjustment, previewAdjustment } from "./adjustments-apply.js";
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
import { addTabRound } from "./testing/order-writer-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import "./errors.js";

vi.mock("@waitron/adjustments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/adjustments")>();
  return { ...actual, insertPendingDiscount: vi.fn(actual.insertPendingDiscount) };
});

// The comp window's percentage or amount off a dish, held on the bill under the dish as a row of
// its own until the invoice (plan A1621 PR 7c), through the till's routes.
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
  const [order] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return {
    expectedRevision: order!.revision,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    reasonId: venue.reasonId.house,
    note: null,
    ...ask,
  };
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

const tenPercent = { action: "discount_percent", percentBp: 1000 };
const twoOff = { action: "discount_amount", amount: "2.00" };

/** A bill of `lines`, and the id of its first dish line. */
async function billOf(lines: RoundLine[], opts: Parameters<typeof billWith>[2] = {}) {
  const { billId } = await billWith(venue, lines, opts);
  const rows = await rowsOf(venue, billId);
  return { billId, dishId: rows.find(({ parentLineId }) => parentLineId === null)!.id };
}

async function prices(billId: string) {
  return (await rowsOf(venue, billId)).map(({ name, quantity, unitPriceGross, lineTotal }) => [
    name,
    quantity,
    unitPriceGross,
    lineTotal,
  ]);
}

const olives = (): ExtraSelection[] => [
  { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 1 }] },
];

/** Saves `billId`'s held basket as its one Pizza, `dishId`, with Olives added. */
async function addOlives(billId: string, dishId: string, more: Record<string, unknown> = {}) {
  return updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    operatorId: venue.staffId,
    lines: [
      {
        workingOrderLineId: dishId,
        menuItemId: venue.item("Pizza"),
        quantity: "1",
        extras: olives(),
      },
    ],
    ...more,
  });
}

function recorded(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ reduction: adjustments.reduction, percentBp: adjustments.percentBp })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId)),
  );
}

async function payInCash(billId: string) {
  return cashPayment(venue, venue.cookie.staff, billId, await shown(billId));
}

describe("a dish's own percentage or amount, held on the bill (spec 7.3)", () => {
  it("holds 10% off a 9.00 Pizza under it, covers Olives added later, and files 10% of both", async () => {
    const { billId, dishId } = await billOf([{ name: "Pizza" }], { release: "hold" });

    const given = await give(billId, { ...tenPercent, lineId: dishId });

    expect(given.status).toBe(200);
    expect(await held(billId)).toMatchObject([
      { lineId: dishId, workingOrderId: null, action: "discount_percent", percentBp: 1000 },
    ]);
    expect(await prices(billId)).toEqual([["Pizza", "1.000", "9.00", "9.00"]]);
    expect(await shown(billId)).toBe("8.10");
    expect(await recorded(billId)).toEqual([]);

    await addOlives(billId, dishId);
    expect(await prices(billId)).toEqual([
      ["Pizza", "1.000", "9.00", "9.00"],
      ["Olives", "1.000", "1.50", "1.50"],
    ]);
    expect(await shown(billId)).toBe("9.45");

    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 945 }]);
    expect(await held(billId)).toEqual([]);
  });

  it("holds 2.00 off a 9.00 Pizza, kept at 2.00 when Olives are added, and files 2.00 off", async () => {
    const { billId, dishId } = await billOf([{ name: "Pizza" }], { release: "hold" });
    expect((await give(billId, { ...twoOff, lineId: dishId })).status).toBe(200);
    const [two] = await held(billId);
    expect(two).toMatchObject({ lineId: dishId, action: "discount_amount", amount: 200 });
    expect(await shown(billId)).toBe("7.00");

    await addOlives(billId, dishId, {
      changedDishDiscounts: [{ discountId: two!.id, choice: "keep" }],
    });
    expect(await prices(billId)).toEqual([
      ["Pizza", "1.000", "9.00", "9.00"],
      ["Olives", "1.000", "1.50", "1.50"],
    ]);
    expect(await shown(billId)).toBe("8.50");

    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 850 }]);
    expect(await held(billId)).toEqual([]);
  });

  it("splits 3 of 5 beers off at giving and holds 10% on the 3, the 2 keeping no discount", async () => {
    const { billId, dishId } = await billOf([{ name: "Draught beer", quantity: "5" }], {
      shape: "grouped",
    });

    expect((await give(billId, { ...tenPercent, lineId: dishId, quantity: "3" })).status).toBe(200);

    const rows = await rowsOf(venue, billId);
    expect(
      rows.map(({ quantity, unitPriceGross, lineTotal }) => [quantity, unitPriceGross, lineTotal]),
    ).toEqual([
      ["2.000", "3.34", "6.68"],
      ["3.000", "3.34", "10.02"],
    ]);
    expect(await held(billId)).toMatchObject([{ lineId: rows[1]!.id, percentBp: 1000 }]);
    expect(await shown(billId)).toBe("15.70");

    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 1570 }]);
  });

  it.each([
    ["10%", "a Pizza ×2 line", tenPercent, { shape: "grouped" as const }],
    ["2.00", "a Pizza ×2 line", twoOff, { shape: "grouped" as const }],
    ["10%", "a till row of two Pizzas", tenPercent, {}],
    ["2.00", "a till row of two Pizzas", twoOff, {}],
  ])(
    "records %s off 1 of %s with Olives each with the Pizza's split and the Olives'",
    async (_, __, terms, shape) => {
      const { billId, dishId } = await billOf([{ name: "Pizza", quantity: "2", olives: 1 }], shape);
      const pizzas = (await rowsOf(venue, billId)).filter(({ name }) => name === "Pizza");
      const row = pizzas.length === 2 ? { lineIds: pizzas.map(({ id }) => id) } : {};

      expect((await give(billId, { ...terms, lineId: dishId, ...row, quantity: "1" })).status).toBe(
        200,
      );
      expect((await payInCash(billId)).status).toBe(200);

      const lineNoOf = new Map((await rowsOf(venue, billId)).map(({ id, lineNo }) => [id, lineNo]));
      const records = await inTx(venue, (tx) =>
        tx
          .select({ splits: adjustments.splits })
          .from(adjustments)
          .where(eq(adjustments.workingOrderId, billId)),
      );
      expect(
        records.map(({ splits }) =>
          splits.map(({ from, to }) => [lineNoOf.get(from), lineNoOf.get(to)]),
        ),
      ).toEqual([
        [
          [1, 3],
          [2, 4],
        ],
      ]);
    },
  );

  it("asks for a PIN past the Crew meal's 50% floor on a 12.00 Burger, and not at it", async () => {
    const crew = { reasonId: venue.reasonId.staffMeal, action: "discount_amount" };
    const atLimit = await billOf([{ name: "Burger" }]);
    expect(
      (await give(atLimit.billId, { ...crew, amount: "6.00", lineId: atLimit.dishId })).status,
    ).toBe(200);
    expect(await shown(atLimit.billId)).toBe("6.00");

    const past = await billOf([{ name: "Burger" }]);
    const refused = await give(past.billId, { ...crew, amount: "6.01", lineId: past.dishId });
    expect(refused.json).toMatchObject({ code: "adjustment.approval_required" });
    expect(await held(past.billId)).toEqual([]);

    const approved = await give(past.billId, {
      ...crew,
      amount: "6.01",
      lineId: past.dishId,
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    expect(approved.status).toBe(200);
    expect(await held(past.billId)).toMatchObject([
      { lineId: past.dishId, amount: 601, approvedBy: venue.managerId },
    ]);
  });
});

describe("a second discount on a dish", () => {
  it("holds a second discount on the Burger as a second row", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }]);
    await give(billId, { ...tenPercent, lineId: dishId });

    expect((await give(billId, { ...twoOff, lineId: dishId })).status).toBe(200);

    expect((await held(billId)).map(({ action, lineId }) => [action, lineId])).toEqual([
      ["discount_percent", dishId],
      ["discount_amount", dishId],
    ]);
    expect(await shown(billId)).toBe("8.80");
  });

  it("replaces the Burger's 10% with 2.00 off in one request, and a refused replacement leaves the 10% standing", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }]);
    await give(billId, { ...tenPercent, lineId: dishId });
    const [ten] = await held(billId);

    const refused = await give(billId, {
      action: "discount_amount",
      amount: "12.01",
      lineId: dishId,
      replacesDiscountId: ten!.id,
    });
    expect(refused.json).toMatchObject({ code: "adjustment.exceeds_amount" });
    expect(await held(billId)).toEqual([ten]);

    const replaced = await give(billId, { ...twoOff, lineId: dishId, replacesDiscountId: ten!.id });
    expect(replaced.status).toBe(200);
    expect(await held(billId)).toMatchObject([{ action: "discount_amount", amount: 200 }]);
    expect(await shown(billId)).toBe("10.00");
  });

  it("refuses 12.00 off a 12.00 Burger holding 10%, which leaves 10.80 of it, in the preview as in the apply", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }]);
    await give(billId, { ...tenPercent, lineId: dishId });
    const [ten] = await held(billId);
    const ask = { action: "discount_amount", amount: "12.00", lineId: dishId };
    const refusal = {
      code: "adjustment.exceeds_amount",
      params: { requested: "12.00", available: "10.80" },
    };

    expect((await preview(billId, ask)).json).toMatchObject(refusal);
    expect((await give(billId, ask)).json).toMatchObject(refusal);
    expect(await held(billId)).toEqual([ten]);
  });

  it("refuses replacing a discount held on another bill's dish", async () => {
    const other = await billOf([{ name: "Burger" }]);
    await give(other.billId, { ...tenPercent, lineId: other.dishId });
    const [stranger] = await held(other.billId);
    const { billId, dishId } = await billOf([{ name: "Burger" }]);

    const refused = await give(billId, {
      ...twoOff,
      lineId: dishId,
      replacesDiscountId: stranger!.id,
    });

    expect(refused.json).toMatchObject({ code: "management.request_invalid" });
    expect(await held(billId)).toEqual([]);
    expect(await held(other.billId)).toEqual([stranger]);
  });
});

describe("the comp window's figures for a dish's discount", () => {
  let billId: string;
  let dishId: string;
  beforeAll(async () => {
    ({ billId, dishId } = await billOf([{ name: "Burger" }, { name: "Water" }]));
    expect((await give(billId, { ...tenPercent, lineId: null })).status).toBe(200);
  });

  it("previews 10% off the Burger on a bill holding 10% as the bill shows before and after", async () => {
    expect(await shown(billId)).toBe("12.60");

    const previewed = await preview(billId, { ...tenPercent, lineId: dishId });

    expect(previewed.json).toMatchObject({ billTotal: { before: "12.60", after: "11.52" } });
    expect((await give(billId, { ...tenPercent, lineId: dishId })).status).toBe(200);
    expect(await shown(billId)).toBe("11.52");
  });
});

describe("the comp window's figures where the dish is split at giving", () => {
  it("previews 10% off 3 of 5 beers on a bill holding 10% as the apply then shows", async () => {
    const { billId, dishId } = await billOf([{ name: "Draught beer", quantity: "5" }], {
      shape: "grouped",
    });
    expect((await give(billId, { ...tenPercent, lineId: null })).status).toBe(200);
    const ask = { ...tenPercent, lineId: dishId, quantity: "3" };

    const previewed = await preview(billId, ask);

    expect(previewed.json).toMatchObject({ billTotal: { before: "15.03", after: "14.13" } });
    expect(await held(billId)).toHaveLength(1);
    expect((await give(billId, ask)).status).toBe(200);
    expect(await shown(billId)).toBe("14.13");
  });

  it("previews 10% off 3 of 5 beers holding 10% as the 0.90 it takes, not the older 10% moved with them", async () => {
    const { billId, dishId } = await billOf([{ name: "Draught beer", quantity: "5" }], {
      shape: "grouped",
    });
    expect((await give(billId, { ...tenPercent, lineId: dishId })).status).toBe(200);
    const ask = { ...tenPercent, lineId: dishId, quantity: "3" };

    const previewed = await preview(billId, ask);

    expect(previewed.json).toMatchObject({
      billTotal: { before: "15.03", after: "14.13" },
      reduction: "0.90",
      lines: [{ reduction: "0.90" }],
    });
    expect(await held(billId)).toHaveLength(1);
    expect((await give(billId, ask)).status).toBe(200);
    expect(await shown(billId)).toBe("14.13");
  });
});

describe("a bill whose order is added to after a dish's discount", () => {
  it("leaves a dish ordered later out of the Burger's 10%", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }]);
    await give(billId, { ...tenPercent, lineId: dishId });

    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [{ menuItemId: venue.item("Water"), quantity: "1" }]),
    );

    expect(await shown(billId)).toBe("12.80");
  });
});

describe("discount.given for a dish", () => {
  it("names the dish and its people by id only", async () => {
    const { billId, dishId } = await billOf([{ name: "Burger" }]);

    await give(billId, { ...tenPercent, lineId: dishId });

    const [discount] = await held(billId);
    const entries = await inTx(venue, (tx) =>
      tx
        .select({ personId: activityLog.personId, data: activityLog.data })
        .from(activityLog)
        .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
    );
    expect(entries).toEqual([
      {
        personId: venue.staffId,
        data: {
          discountId: discount!.id,
          on: { kind: "dish", targetName: "Burger" },
          action: "discount_percent",
          percentBp: 1000,
          amount: null,
          takes: "1.20",
          reasonId: venue.reasonId.house,
          reasonName: "Casa",
          requestedBy: venue.staffId,
          approvedBy: null,
          replaces: null,
        },
      },
    ]);
  });
});

describe("a till row of several portions", () => {
  /** A bill of two Burgers ordered as one row of two portions, and their line ids. */
  async function twoBurgers() {
    const { billId } = await billOf([{ name: "Burger", quantity: "2" }]);
    const burgers = (await rowsOf(venue, billId)).map(({ id }) => id);
    expect(burgers).toHaveLength(2);
    return { billId, burgers };
  }

  /** The discounts held on the row's Burgers, in the Burgers' order. */
  async function heldOnRow(billId: string, burgers: readonly string[]) {
    return (await held(billId)).sort(
      (a, b) => burgers.indexOf(a.lineId!) - burgers.indexOf(b.lineId!),
    );
  }

  async function remove(billId: string, discountId: string) {
    const ask = await body(billId, {});
    return send(
      venue.app,
      venue.cookie.staff,
      "DELETE",
      `/api/working-orders/${billId}/discounts/${discountId}`,
      {
        submissionId: randomUUID(),
        expectedRevision: ask.expectedRevision,
        expectedEdit: ask.expectedEdit,
      },
    );
  }

  it("holds 10% on the row as one row per Burger, given together, removed together, and files 10% of both", async () => {
    const { billId, burgers } = await twoBurgers();
    const ask = { ...tenPercent, lineId: burgers[0], lineIds: burgers };

    const given = await give(billId, ask);
    expect(given.status, JSON.stringify(given.json)).toBe(200);

    const rows = await heldOnRow(billId, burgers);
    expect(rows).toMatchObject([
      { lineId: burgers[0], action: "discount_percent", percentBp: 1000, origin: "given" },
      { lineId: burgers[1], action: "discount_percent", percentBp: 1000, origin: "given" },
    ]);
    expect(rows[0]!.givenTogether).toBe(rows[1]!.givenTogether);
    expect(await prices(billId)).toEqual([
      ["Burger", "1.000", "12.00", "12.00"],
      ["Burger", "1.000", "12.00", "12.00"],
    ]);
    expect(await shown(billId)).toBe("21.60");

    const removed = await remove(billId, rows[1]!.id);
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(await held(billId)).toEqual([]);
    expect(await shown(billId)).toBe("24.00");

    expect((await give(billId, ask)).status).toBe(200);
    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: 2160 }]);
    expect(await held(billId)).toEqual([]);
  });

  it("records 10% off a row of three at the invoice on its first portion, as the till shows the row", async () => {
    const { billId } = await billOf([{ name: "Croquettes", quantity: "3" }]);
    const portions = (await rowsOf(venue, billId)).map(({ id }) => id);
    const ask = {
      ...tenPercent,
      lineId: portions[1],
      lineIds: [portions[1], portions[0], portions[2]],
    };
    // Held rows made in one millisecond, as a quick give makes them, have ids in no order.
    vi.setSystemTime(new Date());
    try {
      expect((await give(billId, ask)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }

    expect((await payInCash(billId)).status).toBe(200);

    const records = await inTx(venue, (tx) =>
      tx
        .select({ lineId: adjustments.lineId, reduction: adjustments.reduction })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId)),
    );
    expect(records).toEqual([{ lineId: portions[0], reduction: 99 }]);
  });

  it("holds 5.00 off 1 of the row on the last Burger alone", async () => {
    const { billId, burgers } = await twoBurgers();

    const given = await give(billId, {
      action: "discount_amount",
      amount: "5.00",
      lineId: burgers[0],
      lineIds: burgers,
      quantity: "1",
    });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await held(billId)).toMatchObject([{ lineId: burgers[1], amount: 500 }]);
    expect(await shown(billId)).toBe("19.00");
  });

  it("shares 5.01 off the row by quantity, the cent left over on the first Burger", async () => {
    const { billId, burgers } = await twoBurgers();

    const ask = { action: "discount_amount", amount: "5.01", lineId: burgers[0], lineIds: burgers };
    expect((await preview(billId, ask)).json).toMatchObject({
      billTotal: { before: "24.00", after: "18.99" },
    });
    expect((await give(billId, ask)).status).toBe(200);

    expect(await heldOnRow(billId, burgers)).toMatchObject([
      { lineId: burgers[0], amount: 251 },
      { lineId: burgers[1], amount: 250 },
    ]);
    expect(await shown(billId)).toBe("18.99");
  });
});

describe("the comp window judges a dish's discount by what holding it takes", () => {
  /** A reason like Guest complaint whose discounts on a bill may come to `maxAmount`. */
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

  /** A bill of `quantity` `name`s as one till row of portions, and the row as the till names it. */
  async function rowOf(name: string, quantity: string) {
    const { billId } = await billOf([{ name, quantity }]);
    const portions = (await rowsOf(venue, billId)).map(({ id }) => id);
    return { billId, portions, row: { lineId: portions[0], lineIds: portions } };
  }

  it("asks for a PIN for 50% off three 3.33 Croquettes under a 5.00 limit, as it takes 5.01", async () => {
    const reasonId = await reasonUpTo("5.00");
    const { billId, row } = await rowOf("Croquettes", "3");
    const ask = { action: "discount_percent", percentBp: 5000, reasonId, ...row };

    const previewed = await preview(billId, ask);

    expect(previewed.json).toMatchObject({
      reduction: "5.01",
      billTotal: { before: "9.99", after: "4.98" },
      needsApproval: { by: "limit", limit: { kind: "reason", amount: "5.00" } },
    });
    expect((await give(billId, ask)).json).toMatchObject({ code: "adjustment.approval_required" });
    expect(await held(billId)).toEqual([]);
  });

  it("holds 50% off three 3.33 Croquettes once when the manager approves it, each Croquette's row naming the manager", async () => {
    const reasonId = await reasonUpTo("5.00");
    const { billId, portions, row } = await rowOf("Croquettes", "3");
    const ask = { action: "discount_percent", percentBp: 5000, reasonId, ...row };
    vi.mocked(insertPendingDiscount).mockClear();

    const approved = await give(billId, {
      ...ask,
      approver: { personId: venue.managerId, pin: PINS.manager },
    });

    expect(approved.status).toBe(200);
    expect(vi.mocked(insertPendingDiscount)).toHaveBeenCalledTimes(1);
    expect(await shown(billId)).toBe("4.98");
    const rows = await held(billId);
    expect(rows.map(({ lineId, approvedBy }) => ({ lineId, approvedBy }))).toEqual(
      expect.arrayContaining(portions.map((lineId) => ({ lineId, approvedBy: venue.managerId }))),
    );
    expect(rows).toHaveLength(3);
  });

  it("lets 10% off three 3.33 Croquettes through under a 0.99 limit, as it takes 0.99", async () => {
    const reasonId = await reasonUpTo("0.99");
    const { billId, row } = await rowOf("Croquettes", "3");
    const ask = { ...tenPercent, reasonId, ...row };

    const previewed = await preview(billId, ask);

    expect(previewed.json).toMatchObject({ reduction: "0.99", needsApproval: null });
    expect((await give(billId, ask)).status).toBe(200);
    expect(await shown(billId)).toBe("9.00");
  });

  it("lets 10.00 off a row of fifteen 30.00 Bottles bring a bill over the 400.00 simplified-invoice ceiling down, in the preview as in the save", async () => {
    const { billId, row } = await rowOf("Bottle", "15");
    const cfg = { ...venue.cfg, simplifiedInvoiceLimit: decimal("400.00") };
    const asked = {
      ...(await body(billId, {})),
      action: "discount_amount" as const,
      amount: decimal("10.00"),
      lineId: row.lineId!,
      lineIds: row.lineIds as string[],
      orderId: billId,
      operatorId: venue.staffId,
    };
    const previewed = await inTx(venue, (tx) =>
      previewAdjustment(tx, cfg, asked, venue.venueLocale),
    );
    expect(previewed.billTotal).toEqual({ before: "450.00", after: "440.00" });
    await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        cfg,
        { ...asked, submissionId: randomUUID(), admission: testTradingAdmission() },
        venue.venueLocale,
      ),
    );
    expect(await shown(billId)).toBe("440.00");
  });
});

describe("a bound dish whose own discount would refile its extras higher, through the comp window", () => {
  /** Two Pizzas as one row of bound portions at 1.00, each with 0.333 kg of Olives at 1.01 a
   * kilo: as `bill-discounts-filing.test.ts` has them, where 0.5% off one Pizza would refile the
   * Olives of both higher, so it takes nothing. */
  async function boundPizzas() {
    const { billId } = await billOf([{ name: "Pizza", quantity: "2", olives: 1 }]);
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 100, lineTotal: 100 })
        .where(
          and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.name, "Pizza")),
        );
      await tx
        .update(workingOrderLines)
        .set({ quantity: 333, unitPrecision: 3, unitPriceGross: 101, lineTotal: 34 })
        .where(
          and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.name, "Olives")),
        );
    });
    const pizzas = (await rowsOf(venue, billId))
      .filter(({ parentLineId }) => parentLineId === null)
      .map(({ id }) => id);
    expect(pizzas).toHaveLength(2);
    expect(await shown(billId)).toBe("2.67");
    return { billId, pizzas };
  }

  it("refuses 0.5% off one Pizza, which takes nothing, in the preview as in the save", async () => {
    const { billId, pizzas } = await boundPizzas();
    const ask = { action: "discount_percent", percentBp: 50, lineId: pizzas[0] };
    const refusal = { code: "adjustment.no_reduction" };

    expect((await preview(billId, ask)).json).toMatchObject(refusal);
    expect((await give(billId, ask)).json).toMatchObject(refusal);
    expect(await held(billId)).toEqual([]);
  });

  it("previews 50% off one Pizza as the bill then shows, and the invoice falls by it", async () => {
    const { billId, pizzas } = await boundPizzas();
    const ask = { action: "discount_percent", percentBp: 5000, lineId: pizzas[0] };

    const previewed = await preview(billId, ask);
    expect((await give(billId, ask)).status).toBe(200);

    const after = await shown(billId);
    expect(previewed.json).toMatchObject({ billTotal: { before: "2.67", after } });
    expect((await payInCash(billId)).status).toBe(200);
    expect(await salesOf(venue, billId)).toEqual([{ total: Math.round(Number(after) * 100) }]);
  });
});
