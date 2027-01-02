import { openTillSession } from "./testing/session-device.js";
import { seedZone } from "@waitron/db/testing/seed.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  billShare,
  observedPaymentSender,
  paySavedBillInCash,
  seedPendingCardPayment,
  takeReaderBillPayment,
} from "./testing/bill-payment-fixture.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { updateHeldOrder, updateOrderLine, placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  activityLog,
  kitchenStations,
  serviceCommands,
  orderGroups,
  parties,
  printJobs,
  products,
  saleLines,
  sales,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  adjustmentLines,
  adjustments,
  computeAdjustmentReport,
  createAdjustmentReason,
  readAdjustmentSettings,
  saveAdjustmentSettings,
  updateAdjustmentReason,
  type AdjustmentAction,
} from "@waitron/adjustments";
import {
  createCategory,
  createUnit,
  createExtraList,
  createProduct,
  localToday,
  rateLines,
  setTakeawayVatRate,
  writeProductModifiers,
  type GrossLines,
} from "@waitron/menu";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { listStationNotices } from "@waitron/venue-service";
import { decimal, subtractDecimal, sumDecimals, toScale, type Decimal } from "@waitron/shared";
import { applyAdjustment, previewAdjustment, reasonNameIn } from "./adjustments-apply.js";
import { crystallised, discountRowsHeldOn } from "./testing/bill-discounts.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import { removeHeldDiscount } from "./bill-discounts-api.js";
import type { AdjustmentArgs } from "./adjustments-apply.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { fireGroup } from "./order-group-release.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { formatReceipt } from "./receipt-ticket.js";
import { printedLines } from "./testing/decode-ticket.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { closeZeroBill } from "./bill-payments.js";
import { readSettledTicket, type TillSaleResult } from "./till-sale.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { parkOrder } from "./working-order-open.js";
import { readOrderRevision } from "./working-order-context.js";
import { cashPayment, send as rawPaymentSend } from "./testing/bill-venue.js";
import { serveLine } from "./testing/serve-line.js";
import {
  billWith,
  inTx,
  lineIdOf,
  PINS,
  provisionAdjustmentVenue,
  REASONS,
  rowsOf,
  ticketOf,
  todayLine,
  todayLineNos,
  type AdjustmentVenue,
  type RoundLine,
  approverPin,
} from "./testing/adjustment-venue.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";

// Cancellations, comps and discounts applied to an open bill (service design §7),
// against a provisioned venue that files real Veri*Factu records.
let venue: AdjustmentVenue;
let approvalReasonId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    approvalReasonId = (
      await inTx(venue, (tx) =>
        createAdjustmentReason(tx, {
          ...REASONS.complaint,
          name: "Approval required",
          names: {},
          maxAmount: decimal("0"),
        }),
      )
    ).id;
  },
});

type Ask = Partial<Omit<AdjustmentArgs, "amount">> & {
  action: AdjustmentAction;
  amount?: string;
};

async function adjust(billId: string, ask: Ask) {
  return inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...(await argsFor(tx, billId, ask)), admission: testTradingAdmission() },
      venue.venueLocale,
    ),
  );
}

async function argsFor(tx: Transaction, billId: string, ask: Ask): Promise<AdjustmentArgs> {
  const [order] = await tx
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const { amount, ...rest } = ask;
  return {
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    submissionId: randomUUID(),
    expectedRevision: order!.revision,
    lineId: null,
    reasonId: ask.action === "cancel" ? venue.reasonId.houseVoid : venue.reasonId.house,
    note: null,
    operatorId: ask.action === "cancel" ? venue.supervisorId : venue.staffId,
    ...rest,
    ...(amount === undefined ? {} : { amount: decimal(amount) }),
  };
}

const crystallise = (billId: string) => crystallised(venue, billId);

function heldOn(billId: string) {
  return inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
}

function givenEntries(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ id: activityLog.id })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
  );
}

/** Each discount held on `billId`, oldest first: its action, its percentage or amount, who
 * approved it and what the working-out has it take off now; and the bill's shown total. */
async function heldTaking(billId: string) {
  return inTx(venue, async (tx) => {
    const worked = (await readBillDiscounts(tx, [billId])).get(billId)!.discounts;
    return {
      held: (await discountRowsHeldOn(tx, billId))
        .sort((a, b) => a.position - b.position)
        .map((row) => [
          row.action,
          row.percentBp ?? row.amount,
          row.approvedBy,
          worked.find(({ id }) => id === row.id)!.takes,
        ]),
      shown: await storedOrderTotal(tx, billId),
    };
  });
}

/** Gives `ask` on `billId` and writes what the bill holds into the lines, as the invoice will. */
async function adjustWritten(billId: string, ask: Ask) {
  const given = await adjust(billId, ask);
  await crystallise(billId);
  return given;
}

function preview(billId: string, ask: Ask) {
  return inTx(venue, async (tx) => {
    const { submissionId, approver, ...args } = await argsFor(tx, billId, ask);
    void submissionId;
    void approver;
    return previewAdjustment(tx, venue.cfg, args, venue.venueLocale);
  });
}

/** Everything an adjustment could change on a bill, to show that a refused one changed nothing. */
async function stateOf(billId: string) {
  return inTx(venue, async (tx) => {
    const [order] = await tx
      .select({ revision: workingOrders.revision, party: parties.revision })
      .from(workingOrders)
      .innerJoin(parties, eq(parties.id, workingOrders.partyId))
      .where(eq(workingOrders.id, billId));
    const recorded = await tx
      .select({ id: adjustments.id })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId));
    return { order, recorded };
  }).then(async (state) => ({ ...state, rows: await rowsOf(venue, billId) }));
}

async function refusedWith(billId: string, ask: Ask, code: string, params?: object) {
  const before = await stateOf(billId);
  await expect(adjust(billId, ask)).rejects.toMatchObject({
    code,
    ...(params === undefined ? {} : { params }),
  });
  expect(await stateOf(billId)).toEqual(before);
}

function recordedOn(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select()
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId))
      .orderBy(asc(adjustments.createdAt), asc(adjustments.id)),
  );
}

const bill = (lines: RoundLine[], opts?: Parameters<typeof billWith>[2]) =>
  billWith(venue, lines, opts);

function total(rows: { lineTotal: string }[]): string {
  return toScale(sumDecimals(rows.map((row) => decimal(row.lineTotal))), 2);
}

/** The prices and totals of a bill's rows, as `[name, quantity, unit, list, total]`. */
async function priced(billId: string) {
  return (await rowsOf(venue, billId)).map((row) => [
    row.name,
    row.quantity,
    row.unitPriceGross,
    row.listUnitPriceGross,
    row.lineTotal,
  ]);
}

/** `priced` rows of `count` identical portions: each portion's rows, in turn. */
function portions(count: number, ...rows: (string | null)[][]) {
  return Array.from({ length: count }, () => rows).flat();
}

async function payAdjustedBill(billId: string, tendered: string) {
  const personId = venue.staffId;
  const sessionId = await openTillSession(venue.db, {
    deviceId: venue.cfg.origin.deviceId,
    personId,
  });
  return paySavedBillInCash(
    { admission: testTradingAdmission(), db: venue.db, backend: venue.backend, clock: venue.clock },
    venue.cfg,
    { personId, sessionId },
    billId,
    tendered,
  );
}

/** Closes a bill whose total is nothing through Pay, filing its invoice. */
async function closeAtZero(billId: string) {
  const personId = venue.staffId;
  const sessionId = await openTillSession(venue.db, {
    deviceId: venue.cfg.origin.deviceId,
    personId,
  });
  return closeZeroBill(
    { admission: testTradingAdmission(), db: venue.db, backend: venue.backend, clock: venue.clock },
    venue.cfg,
    billId,
    {
      expectedEdit: await readBillEditState(venue.db, billId),
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "0.00",
      method: "cash",
      tendered: "0.00",
      applied: "0.00",
      tip: "0.00",
    },
    { personId, sessionId },
  );
}

/** Pays the whole bill in cash, filing its invoice; answers the sale and its lines. */
async function payAll(billId: string) {
  const due = total(await rowsOf(venue, billId));
  await payAdjustedBill(billId, due);
  const [sale] = await inTx(venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  const lines = await inTx(venue, (tx) =>
    tx
      .select({ name: saleLines.name, lineGross: saleLines.lineGross, total: saleLines.lineTotal })
      .from(saleLines)
      .where(eq(saleLines.saleId, sale!.id))
      .orderBy(saleLines.lineNo),
  );
  return { sale: sale!, lines };
}

/** The VAT breakdown `rateLines` gives lines at these rates and gross totals, by rate. */
function breakdownOf(lines: [string, string][]) {
  const gross: GrossLines = {
    lines: lines.map(([rate, lineGross]) => ({
      vatRates: [{ from: null, rate }],
      grossUnitPrice: decimal(lineGross),
      lineGross: decimal(lineGross),
    })) as unknown as GrossLines["lines"],
    total: decimal("0"),
  };
  return byRate(rateLines(gross, localToday()).vatBreakdown);
}

function byRate(rows: readonly { rate: string; base: string; tax: string }[]) {
  return Object.fromEntries(
    rows.map((row) => [Number(row.rate).toFixed(2), { base: row.base, tax: row.tax }]),
  );
}

describe("comps by permission", () => {
  it("a waiter applies a staff meal within limits and a Supervisor approves a zero-limit complaint", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const line = await todayLine(venue, billId, 1);
    await adjust(billId, {
      ...line,
      action: "discount_amount",
      amount: "1.00",
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
    });
    const [staffMeal] = await heldOn(billId);
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, {
        ...REASONS.complaint,
        name: randomUUID(),
        maxAmount: decimal("0.00"),
      }),
    );
    const ask: Ask = { ...line, action: "comp", reasonId: reason.id, operatorId: venue.staffId };
    expect((await preview(billId, ask)).needsApproval).toEqual({
      by: "limit",
      permission: "adjustment.approve",
      limit: { kind: "reason", amount: "0.00", percentBp: null },
    });
    await adjust(billId, {
      ...ask,
      approver: approverPin(venue.supervisorId, PINS.supervisor),
    });

    await expect(closeAtZero(billId)).rejects.toMatchObject({
      code: "adjustment.no_longer_applies",
      params: {
        discounts: [
          {
            discountId: staffMeal!.id,
            why: "cut_down",
            on: { kind: "dish", targetName: "Burger" },
            action: "discount_amount",
            amount: "1.00",
          },
        ],
      },
    });
    await inTx(venue, async (tx) =>
      removeHeldDiscount(
        tx,
        { attendance: undefined, clock: venue.clock },
        {
          orderId: billId,
          discountId: staffMeal!.id,
          personId: venue.staffId,
          expectedRevision: await readOrderRevision(tx, billId),
          expectedEdit: await readBillEditState(tx, billId),
          approver: undefined,
        },
      ),
    );
    await closeAtZero(billId);
    const [sale] = await inTx(venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    expect(sale!.total).toBe(0);
    expect(
      (await recordedOn(billId)).map((row) => ({
        action: row.action,
        requestedBy: row.requestedBy,
        approvedBy: row.approvedBy,
        reduction: row.reduction,
      })),
    ).toEqual([
      {
        action: "comp",
        requestedBy: venue.staffId,
        approvedBy: venue.supervisorId,
        reduction: 1200,
      },
    ]);
  });

  it("judges a Free on a dish holding a staff meal on the whole 12.00 it takes", async () => {
    const { billId } = await billWith(venue, [{ name: "Burger" }]);
    const line = await todayLine(venue, billId, 1);
    await adjust(billId, {
      ...line,
      action: "discount_amount",
      amount: "1.00",
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
    });
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, {
        ...REASONS.complaint,
        name: randomUUID(),
        maxAmount: decimal("11.50"),
      }),
    );

    expect(
      (
        await preview(billId, {
          ...line,
          action: "comp",
          reasonId: reason.id,
          operatorId: venue.staffId,
        })
      ).needsApproval,
    ).toEqual({
      by: "limit",
      permission: "adjustment.approve",
      limit: { kind: "reason", amount: "11.50", percentBp: null },
    });
  });
});

describe("a comp (plan D4)", () => {
  it("sets the line to zero, keeps its list price, and files the bill with the line at zero", async () => {
    const { billId } = await bill([{ name: "Burger" }, { name: "Bread" }]);
    const burger = await lineIdOf(venue, billId, 1);

    await adjustWritten(billId, {
      lineId: burger,
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });

    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "0.00", "12.00", "0.00"],
      ["Bread", "1.000", "2.50", null, "2.50"],
    ]);
    const [row] = await recordedOn(billId);
    expect(row).toMatchObject({
      lineId: burger,
      action: "comp",
      beforeAmount: 1200,
      afterAmount: 0,
      reduction: 1200,
      nominalValue: 1200,
      stage: "fired",
      requestedBy: venue.staffId,
      approvedBy: null,
      lineName: "Burger",
      lineListUnitPrice: 1200,
    });
    const { sale, lines } = await payAll(billId);
    expect(lines.map((line) => [line.name, line.lineGross, line.total])).toEqual([
      ["Burger", 0, 0],
      ["Bread", 250, expect.any(Number)],
    ]);
    const filed = byRate(sale.vatBreakdown);
    const comped = breakdownOf([
      ["10.00", "0.00"],
      ["10.00", "2.50"],
    ]);
    const uncomped = breakdownOf([
      ["10.00", "12.00"],
      ["10.00", "2.50"],
    ]);
    const burgerAlone = breakdownOf([["10.00", "12.00"]]);
    expect(filed).toEqual(comped);
    expect(filed).toEqual({ "10.00": { base: "2.27", tax: "0.23" } });
    // The rate's base and tax drop by exactly the Burger's.
    expect(decimalDifference(uncomped["10.00"]!.base, filed["10.00"]!.base)).toBe(
      burgerAlone["10.00"]!.base,
    );
    expect(decimalDifference(uncomped["10.00"]!.tax, filed["10.00"]!.tax)).toBe(
      burgerAlone["10.00"]!.tax,
    );
  });

  it("comps a served dish whose ticket is ready, telling the kitchen nothing and printing nothing", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    const ticket = await ticketOf(venue, billId, 1);
    await inTx(venue, (tx) => advanceTicketItem(tx, ticket.id, "preparing"));
    await inTx(venue, (tx) => advanceTicketItem(tx, ticket.id, "ready"));
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 1));
    const notices = await noticesAtStation();
    const jobs = await printJobCount();
    const items = await ticketItemCount(billId);

    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });

    expect(await priced(billId)).toEqual([["Burger", "1.000", "0.00", "12.00", "0.00"]]);
    expect(await noticesAtStation()).toEqual(notices);
    expect(await printJobCount()).toBe(jobs);
    expect(await ticketItemCount(billId)).toBe(items);
    expect((await recordedOn(billId))[0]).toMatchObject({ stage: "served", reduction: 1200 });
  });

  it("comps 1 of Steak ×2 by splitting it into a row at €25.00 and a row at €0.00", async () => {
    const { billId } = await bill([{ name: "Steak", quantity: "2" }]);
    const steak = await todayLine(venue, billId, 1);

    await adjustWritten(billId, { ...steak, action: "comp", quantity: "1" });

    expect(await priced(billId)).toEqual([
      ["Steak", "1.000", "25.00", null, "25.00"],
      ["Steak", "1.000", "0.00", "25.00", "0.00"],
    ]);
    const [row] = await recordedOn(billId);
    expect(row).toMatchObject({
      lineId: (await todayLine(venue, billId, 2)).lineId,
      quantity: 1000,
      lineQuantity: 1000,
      reduction: 2500,
      nominalValue: 2500,
      splits: [{ from: steak.lineId, to: (await todayLine(venue, billId, 2)).lineId }],
    });
  });

  it("comps 0.005 kg of ham at €24.00/kg to a unit price of exactly €0.00", async () => {
    const { billId } = await bill([{ name: "Ham", quantity: "0.005" }]);

    await adjustWritten(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

    expect(await priced(billId)).toEqual([["Ham", "0.005", "0.00", "24.00", "0.00"]]);
    expect((await recordedOn(billId))[0]).toMatchObject({
      beforeAmount: 12,
      afterAmount: 0,
      reduction: 12,
    });
  });

  it("comps a dish together with its extras", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);

    await adjustWritten(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "0.00", "9.00", "0.00"],
      ["Olives", "1.000", "0.00", "1.50", "0.00"],
    ]);
    expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 1050, nominalValue: 1050 });
  });

  it("records the parent and variant staff pair for a comp and cancel", async () => {
    const glass = { name: "Wine", variantId: venue.wineGlassId };
    const comped = await bill([glass]);
    const cancelled = await bill([glass]);

    await adjustWritten(comped.billId, {
      ...(await todayLine(venue, comped.billId, 1)),
      action: "comp",
    });
    await adjust(cancelled.billId, {
      ...(await todayLine(venue, cancelled.billId, 1)),
      action: "cancel",
    });

    expect((await recordedOn(comped.billId))[0]).toMatchObject({
      action: "comp",
      lineName: "Wine (Wine glass)",
      lineListUnitPrice: 400,
    });
    // The cancel deleted the line, so the record is the only place the variant is still named.
    expect(await rowsOf(venue, cancelled.billId)).toEqual([]);
    expect((await recordedOn(cancelled.billId))[0]).toMatchObject({
      action: "cancel",
      lineName: "Wine (Wine glass)",
    });
  });
});

describe("the extras rows a whole comp lowers with their dish (B11f)", () => {
  /** A bill of Pizza × `quantity` with olives, and the ids of the pizza and its one extras row. */
  async function pizzaWithOlives(quantity = "1") {
    const { billId } = await bill([{ name: "Pizza", quantity, olives: 1 }]);
    const target = await todayLine(venue, billId, 1);
    const pizza = target.lineId;
    const extras = (await rowsOf(venue, billId))
      .filter((row) => row.parentLineId === pizza)
      .map((row) => row.id);
    expect(extras).toHaveLength(1);
    return { billId, pizza, target, extras };
  }

  it("keeps a served dish's extra on the bill", async () => {
    const { billId, extras } = await pizzaWithOlives();
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 1));
    await refusedWith(billId, { lineId: extras[0]!, action: "cancel" }, "ticket.already_served");
  });

  it("keeps the olives on a partly served line of two pizzas", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }], {
      shape: "grouped",
    });
    venue.db.run(
      sql`update working_order_lines set served_quantity = 1000 where working_order_id = ${billId}`,
    );
    const extra = await todayLine(venue, billId, 2);
    await refusedWith(billId, { ...extra, action: "cancel" }, "ticket.already_served");
  });

  it("lowers the dish's extras row with it on a whole comp", async () => {
    const { billId, pizza, extras } = await pizzaWithOlives();

    await adjustWritten(billId, { lineId: pizza, action: "comp" });

    const records = await recordedOn(billId);
    expect(records).toMatchObject([{ lineId: pizza, action: "comp", splits: [] }]);
    const lowered = await inTx(venue, (tx) =>
      tx.select().from(adjustmentLines).where(eq(adjustmentLines.adjustmentId, records[0]!.id)),
    );
    expect(lowered).toContainEqual(
      expect.objectContaining({ lineId: extras[0], reduction: 150, quantity: 1000 }),
    );
  });

  it("records the splits on a comp of part of the dish", async () => {
    const { billId, pizza, target } = await pizzaWithOlives("2");

    await adjustWritten(billId, { ...target, action: "comp", quantity: "1" });

    const [row] = await recordedOn(billId);
    const carved = (await rowsOf(venue, billId)).find(
      ({ id, name }) => name === "Pizza" && id !== pizza,
    )!.id;
    expect(row).toMatchObject({ lineId: carved, action: "comp", quantity: 1000 });
    expect(row!.splits).not.toEqual([]);
  });

  it("records the free extra's split without a reduction row on a partial comp", async () => {
    const { menuItemId, pizzaExtras } = await inTx(venue, async (tx) => {
      const [pizza] = await tx
        .select({ categoryId: products.categoryId })
        .from(products)
        .where(eq(products.name, "Pizza"));
      const product = await createProduct(tx, {
        categoryId: pizza!.categoryId,
        name: "Pizza with free olives",
        pricingUnit: "each",
        unitPrice: "12.00",
      });
      const list = await createExtraList(
        tx,
        {
          name: "Free toppings",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 2,
          active: true,
          items: [{ productId: venue.olivesId, maxQuantity: 2, preselected: false, price: "0.00" }],
        },
        venue.venueLocale,
      );
      await writeProductModifiers(tx, product.id, [{ kind: "extras", id: list.id }]);
      const offers = await offerProducts(tx, { zone: "tables" });
      return { menuItemId: offers.offerFor(product.id), pizzaExtras: list.id };
    });
    const { billId } = await billWith({ ...venue, item: () => menuItemId, pizzaExtras }, [
      { name: "Pizza with free olives", quantity: "2", olives: 1 },
    ]);
    const target = await todayLine(venue, billId, 1);
    const freeExtra = (await rowsOf(venue, billId)).find(
      (row) => row.parentLineId === target.lineId,
    );
    expect(freeExtra).toMatchObject({ unitPriceGross: "0.00" });

    await adjustWritten(billId, { ...target, action: "comp", quantity: "1" });

    const [row] = await recordedOn(billId);
    const split = row!.splits.find(({ from }) => from === freeExtra!.id);
    expect(split?.to).toEqual(expect.any(String));
    const lowered = await inTx(venue, (tx) =>
      tx
        .select({ lineId: adjustmentLines.lineId })
        .from(adjustmentLines)
        .where(eq(adjustmentLines.adjustmentId, row!.id)),
    );
    expect(lowered.map(({ lineId }) => lineId)).not.toContain(split!.to);
  });

  it("records a comp of the extras row on its own", async () => {
    const { billId, extras } = await pizzaWithOlives();

    await adjustWritten(billId, { lineId: extras[0]!, action: "comp" });

    expect(await recordedOn(billId)).toMatchObject([{ lineId: extras[0], action: "comp" }]);
  });

  it("records a percent discount of the dish", async () => {
    const { billId, pizza } = await pizzaWithOlives();

    await adjust(billId, { lineId: pizza, action: "discount_percent", percentBp: 1000 });
    await crystallise(billId);

    expect(await recordedOn(billId)).toMatchObject([{ lineId: pizza, action: "discount_percent" }]);
  });
});

describe("the receipt (ruling R13)", () => {
  /** A ticket's lines as `[customer name, gross, total before the change, what was taken off]`. */
  const shown = (ticket: TillSaleResult) =>
    ticket.lines.map((line) => [
      line.descriptions["es-ES"],
      line.gross,
      line.listGross,
      line.adjustments,
    ]);

  async function compBurgerAndDiscountBottle() {
    const { billId } = await bill([{ name: "Burger" }, { name: "Bottle" }, { name: "Bread" }]);
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "discount_percent",
      percentBp: 1000,
    });
    return billId;
  }

  const ADJUSTED_LINES = [
    ["Beef burger", "0.00", "12.00", [{ kind: "comp", amount: "12.00" }]],
    ["Bottle of Rioja", "27.00", "30.00", [{ kind: "discount", percentBp: 1000, amount: "3.00" }]],
    ["Country bread", "2.50", undefined, undefined],
  ];

  it("prints the Burger at €12.00 with a Descuento 100 % line beneath it, when the bill is paid and when it is printed again", async () => {
    const billId = await compBurgerAndDiscountBottle();

    const ticket = await payAdjustedBill(billId, "29.50");

    expect(shown(ticket)).toEqual(ADJUSTED_LINES);
    const again = await inTx(venue, (tx) =>
      readSettledTicket(venue.backend, tx, venue.cfg, billId),
    );
    expect(shown(again)).toEqual(ADJUSTED_LINES);
    const printed = printedLines(
      formatReceipt({
        result: again,
        issuer: { venueName: "Ajustes SL", nif: "62000003K" },
        receipt: {},
        invoiceLocale: "es-ES",
        printer: {
          paperWidth: "80mm",
          resolution: "180dpi",
        },
      }),
    );
    const burger = printed.findIndex((line) => /^Beef burger +12,00$/u.test(line));
    expect(burger).toBeGreaterThanOrEqual(0);
    expect(printed[burger + 1]).toMatch(/^ {2}Descuento 100 % +-12,00$/u);
  });

  async function payOnReader(billId: string, provider: FakePaymentProvider) {
    const personId = venue.staffId;
    const sessionId = await openTillSession(venue.db, {
      deviceId: venue.cfg.origin.deviceId,
      personId,
    });
    return takeReaderBillPayment(
      { ...venue, admission: testTradingAdmission(), provider },
      venue.cfg,
      billId,
      billShare("card", "29.50", { entry: "reader" }),
      { personId, sessionId },
    );
  }

  it("shows the change on a card reader's receipt too", async () => {
    const billId = await compBurgerAndDiscountBottle();

    const paid = await payOnReader(billId, new FakePaymentProvider(venue.db));

    expect(paid.outcome).toBe("received");
    expect(shown(paid.invoice!)).toEqual(ADJUSTED_LINES);
  });

  it("shows the change when a card payment whose reply was lost is filed later", async () => {
    const billId = await compBurgerAndDiscountBottle();
    const provider = new FakePaymentProvider(venue.db);
    provider.crashNextCollect("captured");
    await expect(payOnReader(billId, provider)).rejects.toThrow(
      "fake provider: the process stopped after writing a captured row",
    );

    const pass = await settlePendingBillPayments({ ...venue, admission: testTradingAdmission() });
    expect(pass).toMatchObject({ received: 1 });
    const ticket = await inTx(venue, (tx) =>
      readSettledTicket(venue.backend, tx, venue.cfg, billId),
    );
    expect(shown(ticket)).toEqual(ADJUSTED_LINES);
  });
});

describe("a line discount (plan D4)", () => {
  it("takes 10% off a €30.00 bottle, leaving €27.00, with one adjustment of €3.00", async () => {
    const { billId } = await bill([{ name: "Bottle" }]);

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await crystallise(billId);

    expect(await priced(billId)).toEqual([["Bottle", "1.000", "27.00", "30.00", "27.00"]]);
    const recorded = await recordedOn(billId);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      action: "discount_percent",
      percentBp: 1000,
      beforeAmount: 3000,
      afterAmount: 2700,
      reduction: 300,
    });
  });

  it("keeps the list price the first adjustment saw through a second one", async () => {
    const { billId } = await bill([{ name: "Bottle" }]);
    const bottle = await lineIdOf(venue, billId, 1);
    await adjust(billId, { lineId: bottle, action: "discount_percent", percentBp: 1000 });

    await adjust(billId, { lineId: bottle, action: "discount_amount", amount: "2.00" });
    await crystallise(billId);

    expect(await priced(billId)).toEqual([["Bottle", "1.000", "25.00", "30.00", "25.00"]]);
    const recorded = await recordedOn(billId);
    expect(recorded.map(({ action }) => action).sort()).toEqual([
      "discount_amount",
      "discount_percent",
    ]);
    expect(recorded.find(({ action }) => action === "discount_amount")).toMatchObject({
      beforeAmount: 2700,
      reduction: 200,
      lineListUnitPrice: 3000,
      nominalValue: 3000,
    });
  });

  it("keeps whole cents a unit: 10% off Croquettes ×3 at €3.33 is 2 × €3.00 and 1 × €2.99, filed at €8.99", async () => {
    const { billId } = await bill([{ name: "Croquettes", quantity: "3" }], { shape: "grouped" });

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ["Croquettes", "2.000", "3.00", "3.33", "6.00"],
      ["Croquettes", "1.000", "2.99", "3.33", "2.99"],
    ]);
    expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 100 });
    const { sale, lines } = await payAll(billId);
    expect(lines.map((line) => line.lineGross)).toEqual([600, 299]);
    expect(sale.total).toBe(899);
  });

  it("spreads a discount over a dish and its extras, each row at a whole-cent price", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "8.10", "9.00", "8.10"],
      ["Olives", "1.000", "1.35", "1.50", "1.35"],
    ]);
    expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 105 });
  });

  it("discounts a frozen three-portion extra at its price basis and keeps its physical amount", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);
    const extraId = await lineIdOf(venue, billId, 2);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ quantity: 150, priceQuantity: 50, unitPriceGross: 1, lineTotal: 3 })
        .where(eq(workingOrderLines.id, extraId)),
    );

    await adjustWritten(billId, { lineId: extraId, action: "discount_amount", amount: "0.03" });

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "9.00", null, "9.00"],
      ["Olives", "0.150", "0.00", "0.01", "0.00"],
    ]);
    expect((await recordedOn(billId))[0]).toMatchObject({
      beforeAmount: 3,
      reduction: 3,
      nominalValue: 3,
    });
  });

  it("discounts part of a line by splitting that part off first", async () => {
    const { billId } = await bill([{ name: "Croquettes", quantity: "5" }], { shape: "grouped" });

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_amount",
      quantity: "3",
      amount: "1.00",
    });
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ["Croquettes", "2.000", "3.33", null, "6.66"],
      ["Croquettes", "2.000", "3.00", "3.33", "6.00"],
      ["Croquettes", "1.000", "2.99", "3.33", "2.99"],
    ]);
    const [row] = await recordedOn(billId);
    const [kept, taken, second] = [1, 2, 3].map((lineNo) => lineIdOf(venue, billId, lineNo));
    expect(row).toMatchObject({
      lineId: await taken,
      quantity: 3000,
      beforeAmount: 999,
      reduction: 100,
    });
    expect(row!.splits).toEqual([
      { from: await taken, to: await second },
      { from: await kept, to: await taken },
    ]);
  });
});

describe("too large (plan D4)", () => {
  it("refuses a €40.00 discount on a €30.00 line, changing nothing", async () => {
    const { billId } = await bill([{ name: "Bottle" }]);
    await refusedWith(
      billId,
      { ...(await todayLine(venue, billId, 1)), action: "discount_amount", amount: "40.00" },
      "adjustment.exceeds_amount",
      { requested: "40.00", available: "30.00" },
    );
  });

  it("refuses a €150.00 discount on a €120.00 bill, changing nothing", async () => {
    const { billId } = await bill([{ name: "Bottle", quantity: "4" }]);
    await refusedWith(
      billId,
      { action: "discount_amount", amount: "150.00" },
      "adjustment.exceeds_amount",
      { requested: "150.00", available: "120.00" },
    );
  });
});

describe("a bill discount with a weighed line (plan D15)", () => {
  it("takes €5.00 off a €10.00 salad and 2.5 kg of fish exactly, the salad giving back the fish's extra cent", async () => {
    const { billId } = await bill([{ name: "Salad" }, { name: "Fish", quantity: "2.5" }]);

    await adjustWritten(billId, { action: "discount_amount", amount: "5.00" });

    expect(await priced(billId)).toEqual([
      ["Salad", "1.000", "8.83", "10.00", "8.83"],
      ["Fish", "2.500", "11.46", "12.99", "28.65"],
    ]);
    const [row] = await recordedOn(billId);
    expect(row).toMatchObject({
      lineId: null,
      stage: null,
      beforeAmount: 4248,
      afterAmount: 3748,
      reduction: 500,
      nominalValue: 4248,
    });
  });

  it("records what a bill of only weighed lines actually loses, which the preview showed", async () => {
    const { billId } = await bill([{ name: "Fish", quantity: "2.5" }]);
    const ask: Ask = { action: "discount_amount", amount: "3.27" };

    expect(await preview(billId, ask)).toMatchObject({ reduction: "3.28" });
    await adjustWritten(billId, ask);

    expect(await priced(billId)).toEqual([["Fish", "2.500", "11.68", "12.99", "29.20"]]);
    expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 328 });
  });

  it("puts the fish's missing cent on the bread, which has room", async () => {
    const { billId } = await bill([{ name: "Fish", quantity: "2.5" }, { name: "Bread" }]);

    await adjustWritten(billId, { action: "discount_amount", amount: "3.27" });

    expect(await priced(billId)).toEqual([
      ["Fish", "2.500", "11.78", "12.99", "29.45"],
      ["Bread", "1.000", "2.26", "2.50", "2.26"],
    ]);
    expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 327 });
  });

  it("leaves a comped water at €0.00 whichever way the fish misses, recording what was achieved", async () => {
    const cutDown = await bill([{ name: "Fish", quantity: "2.5" }, { name: "Water" }]);
    await adjustWritten(cutDown.billId, {
      ...(await todayLine(venue, cutDown.billId, 2)),
      action: "comp",
    });
    const before = {
      ...(await stateOf(cutDown.billId)),
      held: await heldOn(cutDown.billId),
    };
    const fishCannotTake: Ask = { action: "discount_amount", amount: "3.24" };
    await expect(preview(cutDown.billId, fishCannotTake)).rejects.toMatchObject({
      code: "adjustment.exceeds_amount",
    });
    await refusedWith(cutDown.billId, fishCannotTake, "adjustment.exceeds_amount");
    expect({ ...(await stateOf(cutDown.billId)), held: await heldOn(cutDown.billId) }).toEqual(
      before,
    );
    expect(before.held).toEqual([]);

    for (const [asked, achieved, fish] of [
      ["3.27", 328, ["Fish", "2.500", "11.68", "12.99", "29.20"]],
    ] as const) {
      const { billId } = await bill([{ name: "Fish", quantity: "2.5" }, { name: "Water" }]);
      await adjustWritten(billId, { ...(await todayLine(venue, billId, 2)), action: "comp" });
      const ask: Ask = { action: "discount_amount", amount: asked };

      expect((await preview(billId, ask)).reduction).toBe((achieved / 100).toFixed(2));
      await adjustWritten(billId, ask);

      expect(await priced(billId)).toEqual([fish, ["Water", "1.000", "0.00", "2.00", "0.00"]]);
      expect((await recordedOn(billId))[1]).toMatchObject({ reduction: achieved });
    }
  });
});

describe("a bill discount over a dish with extras", () => {
  it("keeps the olives at their nearest price and moves the cent they miss onto the pizzas", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }, { name: "Salad" }]);

    await adjustWritten(billId, { action: "discount_amount", amount: "3.01" });

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "8.12", "9.00", "8.12"],
      ["Olives", "1.000", "1.36", "1.50", "1.36"],
      ["Pizza", "1.000", "8.12", "9.00", "8.12"],
      ["Olives", "1.000", "1.36", "1.50", "1.36"],
      ["Salad", "1.000", "9.03", "10.00", "9.03"],
    ]);
    expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 301 });
  });

  it("takes €0.01 off Pizza ×2 with an olive each off one pizza, and €0.01 off its two olives alone off one olive", async () => {
    for (const [lineNo, expected] of [
      [
        1,
        [
          ["Pizza", "1.000", "8.99", "9.00", "8.99"],
          ["Olives", "1.000", "1.50", null, "1.50"],
          ["Pizza", "1.000", "9.00", null, "9.00"],
          ["Olives", "1.000", "1.50", null, "1.50"],
        ],
      ],
      [
        2,
        [
          ["Pizza", "1.000", "9.00", null, "9.00"],
          ["Olives", "1.000", "1.49", "1.50", "1.49"],
          ["Pizza", "1.000", "9.00", null, "9.00"],
          ["Olives", "1.000", "1.50", null, "1.50"],
        ],
      ],
    ] as const) {
      const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
      const ask: Ask = {
        ...(await todayLine(venue, billId, lineNo)),
        action: "discount_amount",
        amount: "0.01",
      };

      expect((await preview(billId, ask)).reduction).toBe("0.01");
      await adjustWritten(billId, ask);

      expect(await priced(billId)).toEqual(expected);
      expect((await recordedOn(billId))[0]).toMatchObject({ reduction: 1 });
    }
  });
});

describe("a bill discount across VAT rates (Review Focus 5)", () => {
  it("gives €1.67, €1.66 and €1.67, the tie going to the line added first, and files each rate's base from what is left", async () => {
    await inTx(venue, async (tx) => {
      for (const [name, rate] of [
        ["Tortilla", "10.00"],
        ["Peppers", "10.00"],
        ["Draught beer", "21.00"],
      ] as const) {
        const [product] = await tx
          .select({ id: products.id })
          .from(products)
          .where(eq(products.name, name));
        await setTakeawayVatRate(tx, product!.id, rate);
      }
    });
    const shares = [];
    for (let run = 0; run < 2; run++) {
      const { billId } = await bill([]);
      await inTx(venue, async (tx) => {
        await tx
          .update(workingOrders)
          .set({ dining: "takeaway" })
          .where(eq(workingOrders.id, billId));
        await addTabRound(
          tx,
          venue.cfg,
          billId,
          ["Tortilla", "Peppers", "Draught beer"].map((name) => ({
            menuItemId: venue.item(name),
            quantity: "1",
          })),
        );
      });

      await adjustWritten(billId, { action: "discount_amount", amount: "5.00" });

      const rows = await priced(billId);
      expect(rows).toEqual([
        ["Tortilla", "1.000", "1.66", "3.33", "1.66"],
        ["Peppers", "1.000", "1.67", "3.33", "1.67"],
        ["Draught beer", "1.000", "1.67", "3.34", "1.67"],
      ]);
      shares.push(rows);
      const { sale } = await payAll(billId);
      expect(byRate(sale.vatBreakdown)).toEqual(
        breakdownOf([
          ["10.00", "1.66"],
          ["10.00", "1.67"],
          ["21.00", "1.67"],
        ]),
      );
    }
    expect(shares[1]).toEqual(shares[0]);
  });
});

// A generated id, digest or timestamp can hold the PIN's digits by chance, so such a value skips the
// "contains the PIN" check, but only when its key names that kind of value and it has that shape.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function generatedShape(key: string): RegExp | null {
  if (key === "fingerprint") return /^[0-9a-f]{64}$/;
  if (key.endsWith("At")) return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  if (key === "id" || key === "madeHere" || /Ids?$/.test(key)) return UUID;
  return null;
}

function expectNoPinIn(value: unknown, pin: string, key = ""): void {
  if (Array.isArray(value)) {
    for (const item of value) expectNoPinIn(item, pin, key);
  } else if (typeof value === "object" && value !== null) {
    for (const [name, item] of Object.entries(value)) {
      expect(name.toLowerCase()).not.toBe("pin");
      expect(name).not.toContain(pin);
      expectNoPinIn(item, pin, name);
    }
  } else {
    const text = String(value);
    expect(text).not.toBe(pin);
    if (!generatedShape(key)?.test(text)) expect(text).not.toContain(pin);
  }
}

describe("approval (plan D6)", () => {
  const comp = async (billId: string, approver?: AdjustmentArgs["approver"]) => ({
    ...(await todayLine(venue, billId, 1)),
    action: "comp" as const,
    reasonId: approvalReasonId,
    operatorId: venue.staffId,
    ...(approver === undefined ? {} : { approver }),
  });

  it("refuses a staff member's comp under Guest complaint with no approver, naming the required permission", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    await refusedWith(billId, await comp(billId), "adjustment.approval_required", {
      approval: "limit",
    });
    expect(await preview(billId, await comp(billId))).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
      reduction: "12.00",
    });
  });

  it("applies it with a supervisor's PIN, recording who asked and who approved", async () => {
    const { billId } = await bill([{ name: "Burger" }]);

    await adjustWritten(
      billId,
      await comp(billId, approverPin(venue.supervisorId, PINS.supervisor)),
    );

    expect((await recordedOn(billId))[0]).toMatchObject({
      requestedBy: venue.staffId,
      approvedBy: venue.supervisorId,
    });
    // The recorded command never holds the PIN (ruling R2).
    const commands = await inTx(venue, (tx) =>
      tx.select().from(serviceCommands).where(eq(serviceCommands.scopeId, billId)),
    );
    expect(commands).toHaveLength(1);
    expectNoPinIn(commands, PINS.supervisor);
  });

  it("refuses a staff member's PIN as the approver", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    await refusedWith(
      billId,
      await comp(billId, approverPin(venue.staffId, PINS.staff)),
      "adjustment.approval_required",
      { approval: "limit" },
    );
  });

  it("lets a manager who can approve comp straight through", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.complaint,
          name: "Complaint, supervisors apply",
          names: {},
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Burger" }]);
    const ask = { ...(await comp(billId)), reasonId, operatorId: venue.managerId };
    expect(await preview(billId, ask)).toMatchObject({ needsApproval: null });

    await adjustWritten(billId, ask);

    expect((await recordedOn(billId))[0]).toMatchObject({
      requestedBy: venue.managerId,
      approvedBy: null,
    });
  });

  it("refuses a wrong PIN as pin.invalid", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    await refusedWith(
      billId,
      await comp(billId, approverPin(venue.managerId, "0000")),
      "pin.invalid",
    );
  });
});

describe("a cancel's approval (A758 D12, D13)", () => {
  const cancel = async (billId: string, extra: Partial<Ask> = {}): Promise<Ask> => ({
    ...(await todayLine(venue, billId, 1)),
    action: "cancel",
    operatorId: venue.staffId,
    ...extra,
  });

  /** A bill whose one Burger nothing has sent or held. */
  async function unsentBill(): Promise<string> {
    const { billId } = await bill([]);
    await updateHeldOrder({ admission: testTradingAdmission(), db: venue.db }, venue.cfg, billId, {
      revision: (await stateOf(billId)).order!.revision,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
      operatorId: venue.staffId,
    });
    return billId;
  }

  it("staff cancel an unsent dish with nobody's PIN", async () => {
    const billId = await unsentBill();
    expect(await preview(billId, await cancel(billId))).toMatchObject({ needsApproval: null });

    await adjust(billId, await cancel(billId));

    expect(await recordedOn(billId)).toMatchObject([
      { action: "cancel", stage: "unsent", requestedBy: venue.staffId, approvedBy: null },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });

  it("staff cancel a held dish with nobody's PIN", async () => {
    const { billId } = await bill([{ name: "Burger" }], { release: "hold" });
    expect(await preview(billId, await cancel(billId))).toMatchObject({ needsApproval: null });

    await adjust(billId, await cancel(billId));

    expect(await recordedOn(billId)).toMatchObject([
      { action: "cancel", stage: "held", requestedBy: venue.staffId, approvedBy: null },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });

  it("staff cancel a dish waiting for the pass with nobody's PIN, at stage unsent (D3)", async () => {
    const stations = await inTx(venue, (tx) =>
      tx
        .select({ id: kitchenStations.id, waits: kitchenStations.waitsForPass })
        .from(kitchenStations),
    );
    await inTx(venue, (tx) =>
      setStationsWaitForPass(
        tx,
        true,
        stations.map((station) => station.id),
      ),
    );
    try {
      const { billId } = await bill([{ name: "Burger" }]);
      expect(
        await inTx(venue, (tx) =>
          tx
            .select({ requestedAt: ticketItems.requestedAt, firedAt: ticketItems.firedAt })
            .from(ticketItems)
            .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
            .where(eq(workingOrderLines.workingOrderId, billId)),
        ),
      ).toEqual([{ requestedAt: expect.any(String), firedAt: null }]);
      expect(await preview(billId, await cancel(billId))).toMatchObject({ needsApproval: null });

      await adjust(billId, await cancel(billId));

      expect(await recordedOn(billId)).toMatchObject([
        { action: "cancel", stage: "unsent", requestedBy: venue.staffId, approvedBy: null },
      ]);
    } finally {
      await inTx(venue, async (tx) => {
        for (const station of stations)
          await setStationsWaitForPass(tx, station.waits, [station.id]);
      });
    }
  });

  it("staff are refused a fired dish without a PIN, naming Approve discounts", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    expect(await preview(billId, await cancel(billId))).toMatchObject({
      needsApproval: { by: "served", permission: "adjustment.approve" },
    });
    await refusedWith(billId, await cancel(billId), "adjustment.approval_required", {
      approval: "served",
    });
  });

  it("staff cancel a fired dish with a supervisor's PIN, recorded as approved by them", async () => {
    const { billId } = await bill([{ name: "Burger" }]);

    await adjust(
      billId,
      await cancel(billId, { approver: approverPin(venue.supervisorId, PINS.supervisor) }),
    );

    expect(await recordedOn(billId)).toMatchObject([
      {
        action: "cancel",
        stage: "fired",
        requestedBy: venue.staffId,
        approvedBy: venue.supervisorId,
      },
    ]);
    expect(await rowsOf(venue, billId)).toEqual([]);
  });

  it("a staff PIN is refused as the approver", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    await refusedWith(
      billId,
      await cancel(billId, { approver: approverPin(venue.staffId, PINS.staff) }),
      "adjustment.approval_required",
      { approval: "served" },
    );
  });

  it.each(["supervisor", "staff"])(
    "refuses a served dish for %s in preview and on write",
    async (role) => {
      const { billId } = await bill([{ name: "Burger" }]);
      await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 1));
      const ask = await cancel(
        billId,
        role === "supervisor" ? { operatorId: venue.supervisorId } : {},
      );
      await expect(preview(billId, ask)).rejects.toMatchObject({ code: "ticket.already_served" });
      await refusedWith(billId, ask, "ticket.already_served");
    },
  );

  it("refuses a whole row of served burgers", async () => {
    const { billId } = await bill([{ name: "Burger", quantity: "2" }]);
    for (const n of [1, 2]) await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, n));
    const row = await todayLine(venue, billId, 1);
    expect(row.lineIds).toHaveLength(2);
    await refusedWith(billId, { ...row, action: "cancel" }, "ticket.already_served");
  });

  it("a Comp reason cannot cancel", async () => {
    const { billId } = await bill([{ name: "Burger" }], { release: "hold" });
    await refusedWith(
      billId,
      await cancel(billId, { reasonId: venue.reasonId.house, operatorId: venue.supervisorId }),
      "adjustment.action_not_allowed",
    );
  });
});

describe("retries (plan D8)", () => {
  it("applies a resent adjustment once, and refuses the same id asking another amount", async () => {
    const { billId } = await bill([{ name: "Bottle" }]);
    const args = await inTx(venue, (tx) =>
      argsFor(tx, billId, {
        lineId: null,
        action: "discount_amount",
        amount: "5.00",
      }),
    );

    const first = await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...args, admission: testTradingAdmission() },
        venue.venueLocale,
      ),
    );
    const again = await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...args, admission: testTradingAdmission() },
        venue.venueLocale,
      ),
    );

    expect(again).toEqual(first);
    expect(await heldOn(billId)).toMatchObject([{ action: "discount_amount", amount: 500 }]);
    expect(await givenEntries(billId)).toHaveLength(1);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, billId))).toBe("25.00");
    const before = { ...(await stateOf(billId)), held: await heldOn(billId) };
    await expect(
      inTx(venue, (tx) =>
        applyAdjustment(
          tx,
          venue.cfg,
          { admission: testTradingAdmission(), ...args, amount: decimal("6.00") },
          venue.venueLocale,
        ),
      ),
    ).rejects.toMatchObject({
      code: "submission.id_reused",
      params: { submissionId: args.submissionId },
    });
    expect({ ...(await stateOf(billId)), held: await heldOn(billId) }).toEqual(before);
    await crystallise(billId);
    expect(await recordedOn(billId)).toHaveLength(1);
    expect(await priced(billId)).toEqual([["Bottle", "1.000", "25.00", "30.00", "25.00"]]);
  });
});

describe("split rows and groups (plan D19)", () => {
  it("keeps both rows of a part-comped held Steak in its group, credited to its person, and moves the party on", async () => {
    const { billId, partyId } = await bill([{ name: "Steak", quantity: "2" }], {
      release: "hold",
    });
    const partyBefore = await partyRevision(partyId);

    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      quantity: "1",
    });

    const rows = await rowsOf(venue, billId);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.groupId).toBe(rows[0]!.groupId);
    expect(rows[0]!.groupId).not.toBeNull();
    expect(rows.map((row) => row.creditedTo)).toEqual([venue.staffId, venue.staffId]);
    expect(await partyRevision(partyId)).toBe(partyBefore + 1);
    expect((await recordedOn(billId))[0]).toMatchObject({
      stage: "held",
      creditedTo: venue.staffId,
    });
  });

  it("records a line nothing has sent or held as unsent", async () => {
    // Saving a party's empty bill as an order adds lines no group holds and nothing sends.
    const { billId } = await bill([]);
    await updateHeldOrder({ admission: testTradingAdmission(), db: venue.db }, venue.cfg, billId, {
      revision: (await stateOf(billId)).order!.revision,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
      operatorId: venue.staffId,
    });
    const [row] = await rowsOf(venue, billId);
    expect(row!.groupId).toBeNull();
    expect(await ticketItemCount(billId)).toBe(0);

    await adjustWritten(billId, { lineId: row!.id, action: "comp" });

    expect((await recordedOn(billId))[0]).toMatchObject({ stage: "unsent", reduction: 1200 });
  });

  it("marks a held group removed when its only line is cancelled", async () => {
    const { billId } = await bill([{ name: "Steak" }], { release: "hold" });
    const [row] = await rowsOf(venue, billId);

    await adjust(billId, { lineId: row!.id, action: "cancel" });

    const [group] = await inTx(venue, (tx) =>
      tx
        .select({ state: orderGroups.state })
        .from(orderGroups)
        .where(eq(orderGroups.id, row!.groupId!)),
    );
    expect(group!.state).toBe("removed");
    expect(await rowsOf(venue, billId)).toEqual([]);
  });
});

describe("raising an adjusted line the kitchen does not have (ruling R12)", () => {
  /** Line `lineNo`'s group state, and whether its kitchen item has fired. */
  async function kitchenOf(billId: string, lineNo: number) {
    const [row] = await inTx(venue, (tx) =>
      tx
        .select({ group: orderGroups.state, firedAt: ticketItems.firedAt })
        .from(workingOrderLines)
        .innerJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
        .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(
          and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)),
        ),
    );
    return row;
  }

  /** Line `lineNo`'s group, whether it was stamped sent, and its kitchen items. */
  async function placeOf(billId: string, lineNo: number) {
    const [row] = await rowsWhere(billId, lineNo);
    const items = await inTx(venue, (tx) =>
      tx
        .select({ firedAt: ticketItems.firedAt })
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, row!.id)),
    );
    return { groupId: row!.groupId, sent: row!.sentAt !== null, items };
  }

  function rowsWhere(billId: string, lineNo: number) {
    return inTx(venue, (tx) =>
      tx
        .select({
          id: workingOrderLines.id,
          groupId: workingOrderLines.groupId,
          sentAt: workingOrderLines.sentAt,
        })
        .from(workingOrderLines)
        .where(
          and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, lineNo)),
        ),
    );
  }

  /** The kitchen printer's jobs after the first `from`, each as its non-blank lines. */
  async function kitchenJobsSince(from: number): Promise<string[][]> {
    const jobs = await inTx(venue, (tx) =>
      tx
        .select({ payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.printerId, venue.printerId))
        .orderBy(sql`rowid`),
    );
    return jobs
      .slice(from)
      .map((job) => printedLines(job.payload).filter((line) => line.trim() !== ""));
  }

  async function kitchenJobCount(): Promise<number> {
    return (await kitchenJobsSince(0)).length;
  }

  async function raise(billId: string, lineNo: number, quantity: string) {
    await inTx(venue, async (tx) =>
      updateOrderLine(
        tx,
        venue.cfg,
        billId,
        lineNo,
        { portionLineNos: [], quantity },
        await readOrderRevision(tx, billId),
        venue.staffId,
      ),
    );
  }

  it("sells the added Burger at today's price on a line of its own, leaving the comped one at €0.00", async () => {
    const { billId, partyId } = await bill([{ name: "Burger" }], { release: "hold" });
    // Bread fired since: a dish new to the bill would now go straight to the kitchen.
    await inTx(venue, (tx) =>
      placeGroups(tx, venue.cfg, partyId, {
        groups: [{ lines: [{ menuItemId: venue.item("Bread"), quantity: "1" }], release: "fire" }],
        operatorId: venue.staffId,
        billId,
      }),
    );
    await adjustWritten(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
    const before = total(await rowsOf(venue, billId));

    await raise(billId, 1, "2");

    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "0.00", "12.00", "0.00"],
      ["Bread", "1.000", "2.50", null, "2.50"],
      ["Burger", "1.000", "12.00", null, "12.00"],
    ]);
    expect(decimalDifference(total(await rowsOf(venue, billId)), before)).toBe("12.00");
    // The added Burger waits in the comped one's group, and fires with it.
    expect(await kitchenOf(billId, 3)).toEqual({ group: "held", firedAt: null });
    const held = await placeOf(billId, 1);
    expect((await placeOf(billId, 3)).groupId).toBe(held.groupId);
    await inTx(venue, async (tx) =>
      fireGroup(tx, venue.cfg, partyId, held.groupId!, {
        submissionId: randomUUID(),
        expectedPartyRevision: (
          await tx
            .select({ revision: parties.revision })
            .from(parties)
            .where(eq(parties.id, partyId))
        )[0]!.revision,
        operatorId: venue.staffId,
      }),
    );
    expect((await placeOf(billId, 1)).items).toEqual([{ firedAt: expect.any(String) }]);
    expect((await placeOf(billId, 3)).items).toEqual([{ firedAt: expect.any(String) }]);
  });

  it("sends the Burger added to a comped waiting one as waiting too, in its fired group, printing nothing", async () => {
    const stationIds = (
      await inTx(venue, (tx) => tx.select({ id: kitchenStations.id }).from(kitchenStations))
    ).map((row) => row.id);
    await inTx(venue, (tx) => setStationsWaitForPass(tx, true, stationIds));
    try {
      const { billId } = await bill([{ name: "Burger" }], { release: "fire" });
      const waiting = await inTx(venue, (tx) =>
        tx
          .select({ requestedAt: ticketItems.requestedAt, firedAt: ticketItems.firedAt })
          .from(ticketItems)
          .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
          .where(eq(workingOrderLines.workingOrderId, billId)),
      );
      expect(waiting).toEqual([{ requestedAt: expect.any(String), firedAt: null }]);
      await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
      const jobsBefore = await inTx(venue, (tx) => tx.select().from(printJobs));

      await raise(billId, 1, "2");

      const comped = await placeOf(billId, 1);
      const added = await rowsWhere(billId, 2);
      expect(added[0]!.groupId).toBe(comped.groupId);
      expect(
        await inTx(venue, (tx) =>
          tx
            .select({
              requestedAt: ticketItems.requestedAt,
              firedAt: ticketItems.firedAt,
              passControlled: ticketItems.passControlled,
            })
            .from(ticketItems)
            .where(eq(ticketItems.workingOrderLineId, added[0]!.id)),
        ),
      ).toEqual([{ requestedAt: expect.any(String), firedAt: null, passControlled: true }]);
      expect(await inTx(venue, (tx) => tx.select().from(printJobs))).toEqual(jobsBefore);
    } finally {
      await inTx(venue, (tx) => setStationsWaitForPass(tx, false, stationIds));
    }
  });

  it("corrects the queued HOLD ticket with +1, as a raise of a line nobody adjusted does", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    try {
      const comped = await bill([{ name: "Burger" }], { release: "hold" });
      const plain = await bill([{ name: "Burger" }], { release: "hold" });
      await adjust(comped.billId, {
        ...(await todayLine(venue, comped.billId, 1)),
        action: "comp",
      });

      const beforePlain = await kitchenJobCount();
      await raise(plain.billId, 1, "2");
      const plainJobs = await kitchenJobsSince(beforePlain);
      const beforeComped = await kitchenJobCount();
      await raise(comped.billId, 1, "2");
      const compedJobs = await kitchenJobsSince(beforeComped);

      // Each prints one HOLD CHANGED slip adding one Burger, and no new HOLD ticket.
      const shape = (jobs: string[][]) =>
        jobs.map((job) => [job[0]!.trim(), job.find((line) => line.includes("BURG × "))!.trim()]);
      expect(shape(plainJobs)).toEqual([
        [
          `*** ${kitchenTicketWords("es").holdChanged} ***`,
          `${kitchenTicketWords("es").add} BURG × 1`,
        ],
      ]);
      expect(shape(compedJobs)).toEqual(shape(plainJobs));
    } finally {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false }));
    }
  });

  it("leaves the Burger added to a comped line nothing sent or held unsent too", async () => {
    const { billId } = await bill([]);
    await updateHeldOrder({ admission: testTradingAdmission(), db: venue.db }, venue.cfg, billId, {
      revision: (await stateOf(billId)).order!.revision,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
      operatorId: venue.staffId,
    });
    await adjustWritten(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

    await raise(billId, 1, "2");

    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "0.00", "12.00", "0.00"],
      ["Burger", "1.000", "12.00", null, "12.00"],
    ]);
    expect(await placeOf(billId, 2)).toEqual({ groupId: null, sent: false, items: [] });
  });

  it("clears the chosen station on added units of an adjusted unsent line", async () => {
    const { billId } = await bill([]);
    await updateHeldOrder({ admission: testTradingAdmission(), db: venue.db }, venue.cfg, billId, {
      revision: (await stateOf(billId)).order!.revision,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1", makeAt: venue.stationId }],
      operatorId: venue.staffId,
    });
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

    await inTx(venue, async (tx) =>
      updateOrderLine(
        tx,
        venue.cfg,
        billId,
        1,
        { portionLineNos: [], quantity: "2", makeAt: null },
        await readOrderRevision(tx, billId),
        venue.staffId,
      ),
    );

    const stations = await inTx(venue, (tx) =>
      tx
        .select({ makeAt: workingOrderLines.makeAtStationId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
        .orderBy(workingOrderLines.lineNo),
    );
    expect(stations).toEqual([{ makeAt: null }, { makeAt: null }]);
    expect(await placeOf(billId, 2)).toEqual({ groupId: null, sent: false, items: [] });
  });

  it("sends the coffee added to a comped one poured at the bar straight away, in its group", async () => {
    const { billId } = await bill([{ name: "Coffee" }]);
    const coffee = await placeOf(billId, 1);
    expect(coffee).toMatchObject({ sent: true, items: [] });
    await adjustWritten(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

    await raise(billId, 1, "2");

    expect(await priced(billId)).toEqual([
      ["Coffee", "1.000", "0.00", "1.50", "0.00"],
      ["Coffee", "1.000", "1.50", null, "1.50"],
    ]);
    expect(await placeOf(billId, 2)).toEqual({ groupId: coffee.groupId, sent: true, items: [] });
  });

  it("sells the added bottle at its full price beside the discounted one", async () => {
    const { billId } = await bill([{ name: "Bottle" }], { release: "hold" });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });

    await raise(billId, 1, "2");
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ["Bottle", "1.000", "27.00", "30.00", "27.00"],
      ["Bottle", "1.000", "30.00", null, "30.00"],
    ]);
  });

  /** Bind line `lineNo` to a portion of a cohort of its own, as the portion writers do; a line the
   * writer already bound keeps its portion. Answers the portion's cohort. */
  async function bindAsPortion(billId: string, lineNo: number): Promise<string> {
    const lineId = await lineIdOf(venue, billId, lineNo);
    const [bound] = venue.db.all<{ cohortId: string }>(
      sql`select cohort_id as cohortId from working_order_lines
          where id = ${lineId} and cohort_id is not null`,
    );
    if (bound !== undefined) return bound.cohortId;
    const cohortId = randomUUID();
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ cohortId, cohortOrdinal: 1, wholePortion: true })
        .where(eq(workingOrderLines.id, lineId)),
    );
    return cohortId;
  }

  /** Each dish line's number, the cohort and ordinal of its portion, its price and served count. */
  function dishPortions(billId: string) {
    return venue.db.all<{
      lineNo: number;
      cohortId: string | null;
      ordinal: number | null;
      unitPrice: number;
      served: number;
    }>(
      sql`select l.line_no as lineNo, l.cohort_id as cohortId, l.cohort_ordinal as ordinal,
            l.unit_price_gross as unitPrice, l.served_quantity as served
          from working_order_lines l
          where l.working_order_id = ${billId} and l.parent_line_id is null
          order by l.line_no`,
    );
  }

  it("A803 portions: raising a bound held Burger to 3 adds two held portions and prints a plain raise's HOLD CHANGED slip", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    try {
      const bound = await bill([{ name: "Burger" }], { release: "hold" });
      const plain = await bill([{ name: "Burger" }], { release: "hold" });
      const cohortId = await bindAsPortion(bound.billId, 1);

      const beforePlain = await kitchenJobCount();
      await raise(plain.billId, 1, "3");
      const plainJobs = await kitchenJobsSince(beforePlain);
      const beforeBound = await kitchenJobCount();
      await raise(bound.billId, 1, "3");
      const boundJobs = await kitchenJobsSince(beforeBound);

      expect(
        dishPortions(bound.billId).map((line) => [line.lineNo, line.cohortId, line.ordinal]),
      ).toEqual([
        [1, cohortId, 1],
        [2, cohortId, 2],
        [3, cohortId, 3],
      ]);
      const held = await placeOf(bound.billId, 1);
      for (const lineNo of [2, 3])
        expect(await kitchenOf(bound.billId, lineNo)).toEqual({ group: "held", firedAt: null });
      expect((await placeOf(bound.billId, 3)).groupId).toBe(held.groupId);
      const shape = (jobs: string[][]) =>
        jobs.map((job) => [job[0]!.trim(), job.find((line) => line.includes("BURG × "))!.trim()]);
      expect(shape(plainJobs)).toEqual([
        [
          `*** ${kitchenTicketWords("es").holdChanged} ***`,
          `${kitchenTicketWords("es").add} BURG × 2`,
        ],
      ]);
      expect(shape(boundJobs)).toEqual(shape(plainJobs));
    } finally {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false }));
    }
  });

  it("A803 portions: raising a comped bound held Burger to 3 sells the two added at today's price as two portions of a new cohort, with a plain raise's slip", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    try {
      const comped = await bill([{ name: "Burger" }], { release: "hold" });
      const plain = await bill([{ name: "Burger" }], { release: "hold" });
      const cohortId = await bindAsPortion(comped.billId, 1);
      await adjustWritten(comped.billId, {
        ...(await todayLine(venue, comped.billId, 1)),
        action: "comp",
      });

      const beforePlain = await kitchenJobCount();
      await raise(plain.billId, 1, "3");
      const plainJobs = await kitchenJobsSince(beforePlain);
      const beforeComped = await kitchenJobCount();
      await raise(comped.billId, 1, "3");
      const compedJobs = await kitchenJobsSince(beforeComped);

      const dishes = dishPortions(comped.billId);
      expect(dishes.map((line) => [line.lineNo, line.ordinal, line.unitPrice])).toEqual([
        [1, 1, 0],
        [2, 1, 1200],
        [3, 2, 1200],
      ]);
      expect(dishes[0]!.cohortId).toBe(cohortId);
      expect(dishes[1]!.cohortId).not.toBe(cohortId);
      expect(dishes[2]!.cohortId).toBe(dishes[1]!.cohortId);
      const shape = (jobs: string[][]) =>
        jobs.map((job) => [job[0]!.trim(), job.find((line) => line.includes("BURG × "))!.trim()]);
      expect(shape(compedJobs)).toEqual(shape(plainJobs));
    } finally {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false }));
    }
  });

  it("A803 portions: raising a served bound coffee poured at the bar adds a sent, unserved portion with no kitchen item", async () => {
    const { billId } = await bill([{ name: "Coffee" }]);
    const coffee = await placeOf(billId, 1);
    const cohortId = await bindAsPortion(billId, 1);
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 1));

    await raise(billId, 1, "2");

    expect(dishPortions(billId)).toEqual([
      { lineNo: 1, cohortId, ordinal: 1, unitPrice: 150, served: 1000 },
      { lineNo: 2, cohortId, ordinal: 2, unitPrice: 150, served: 0 },
    ]);
    expect(await placeOf(billId, 2)).toEqual({ groupId: coffee.groupId, sent: true, items: [] });
  });

  it.each([false, true])(
    "A803 portions: Olives added while raising a bound held Pizza to 2 are one dish's on each Pizza, comped=%s",
    async (comped) => {
      const { billId } = await bill([{ name: "Pizza" }], { release: "hold" });
      await bindAsPortion(billId, 1);
      if (comped) await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

      await inTx(venue, async (tx) =>
        updateOrderLine(
          tx,
          venue.cfg,
          billId,
          1,
          {
            portionLineNos: [],
            quantity: "2",
            extras: [
              { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 1 }] },
            ],
          },
          await readOrderRevision(tx, billId),
          venue.staffId,
        ),
      );

      const rows = await rowsOf(venue, billId);
      const olives = rows.filter((row) => row.name === "Olives");
      expect(olives.map((row) => [row.quantity, row.lineTotal])).toEqual([
        ["1.000", "1.50"],
        ["1.000", "1.50"],
      ]);
      expect(new Set(olives.map((row) => row.parentLineId)).size).toBe(2);
    },
  );

  it("A803 portions: a raise that would add 100 portions of a bound held Burger is refused and changes nothing; 99 goes", async () => {
    const { billId } = await bill([{ name: "Burger" }], { release: "hold" });
    await bindAsPortion(billId, 1);

    await expect(raise(billId, 1, "101")).rejects.toMatchObject({
      code: "tab.portions_too_many",
      params: { limit: 99 },
    });
    expect(dishPortions(billId)).toHaveLength(1);

    await raise(billId, 1, "100");
    expect(dishPortions(billId)).toHaveLength(100);
  });

  it("A803 portions: a raise that would add 100 portions of a comped bound held Burger is refused and changes nothing; 99 goes", async () => {
    const { billId } = await bill([{ name: "Burger" }], { release: "hold" });
    await bindAsPortion(billId, 1);
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

    await expect(raise(billId, 1, "101")).rejects.toMatchObject({
      code: "tab.portions_too_many",
      params: { limit: 99 },
    });
    expect(dishPortions(billId)).toHaveLength(1);

    await raise(billId, 1, "100");
    expect(dishPortions(billId)).toHaveLength(100);
  });

  it("still widens a line nobody adjusted", async () => {
    const { billId } = await bill([{ name: "Burger" }], { release: "hold" });

    await raise(billId, 1, "2");

    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "12.00", null, "12.00"],
      ["Burger", "1.000", "12.00", null, "12.00"],
    ]);
  });
});

describe("the reason as it was (plan D20)", () => {
  it("prefers the Valencian reason name, then Catalan, then the staff name", async () => {
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, {
        ...REASONS.complaint,
        name: "Staff reason",
        names: { "ca-ES-valencia": "Regional reason", ca: "Base reason" },
      }),
    );
    expect(reasonNameIn(reason, "ca-ES-valencia", "es-ES")).toBe("Regional reason");
    expect(reasonNameIn({ ...reason, names: { ca: "Base reason" } }, null, "ca-ES-valencia")).toBe(
      "Base reason",
    );
    expect(reasonNameIn(reason, "en-GB", "ca-ES-valencia")).toBe("Staff reason");
  });

  it("keeps the name and policy an adjustment was made under, and groups both under one reason id", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.complaint,
          name: "Complaint D20",
          names: {},
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Burger" }, { name: "Burger" }]);
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      reasonId,
    });

    await inTx(venue, (tx) =>
      updateAdjustmentReason(tx, reasonId, {
        ...REASONS.complaint,
        name: "Guest recovery",
        names: {},
        maxAmount: decimal("50.00"),
      }),
    );
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "comp",
      reasonId,
    });

    const [first, second] = await recordedOn(billId);
    expect(first).toMatchObject({
      reasonId,
      reasonName: "Complaint D20",
      policySnapshot: expect.objectContaining({ maxAmount: "30.00" }),
    });
    expect(second).toMatchObject({
      reasonId,
      reasonName: "Guest recovery",
      policySnapshot: expect.objectContaining({ maxAmount: "50.00" }),
    });
  });

  it("records the reason's name in the fallback language for an operator with none", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });
    // The operator has no language of their own, so the fallback language passed in, here the
    // venue's es-ES, is used.
    expect((await recordedOn(billId))[0]!.reasonName).toBe("Queja");
  });

  it("names the reason in the fallback language it is given, not the receipt's, for an operator with none", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    const lineId = await lineIdOf(venue, billId, 1);
    expect(venue.cfg.locale).toBe("es-ES");
    await inTx(venue, async (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        {
          ...(await argsFor(tx, billId, {
            lineId,
            action: "comp",
            reasonId: venue.reasonId.complaint,
          })),
          admission: testTradingAdmission(),
        },
        "en-GB",
      ),
    );
    await crystallise(billId);
    expect((await recordedOn(billId))[0]!.reasonName).toBe("Guest complaint");
  });
});

describe("a stale bill (plan D19)", () => {
  it("refuses a discount made from a revision another device has since moved on", async () => {
    const { billId, revision } = await bill([{ name: "Bottle" }]);
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [{ menuItemId: venue.item("Bread"), quantity: "1" }]),
    );
    const current = (await stateOf(billId)).order!.revision;

    await refusedWith(
      billId,
      { action: "discount_amount", amount: "1.00", expectedRevision: revision },
      "working_order.out_of_date",
      { workingOrderId: billId, revision: current },
    );
  });
});

describe("cumulative limits (plan D6)", () => {
  const MANAGER_PIN = () => approverPin(venue.managerId, PINS.manager);

  it("asks past the reason's €30 on the bill", async () => {
    const { billId } = await bill([{ name: "Burger" }, { name: "Burger" }, { name: "Burger" }]);
    const comp = async (lineNo: number) => ({
      ...(await todayLine(venue, billId, lineNo)),
      action: "comp" as const,
      reasonId: venue.reasonId.complaint,
    });
    await adjust(billId, await comp(1));
    await adjust(billId, await comp(2));

    await refusedWith(billId, await comp(3), "adjustment.approval_required", {
      approval: "limit",
    });
    expect(await preview(billId, await comp(3))).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
  });

  it("does not count a cancel the reason made as a Void reason toward its €5 as a Comp reason", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (await createAdjustmentReason(tx, { ...REASONS.houseVoid, name: "Turned comp" })).id;
    });
    const { billId } = await bill([{ name: "Burger" }, { name: "Burger" }], { release: "hold" });
    const kept = await lineIdOf(venue, billId, 2);
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "cancel", reasonId });
    await inTx(venue, (tx) =>
      updateAdjustmentReason(tx, reasonId, {
        ...REASONS.house,
        name: "Turned comp",
        names: {},
        actions: ["discount_amount"],
        maxAmount: decimal("5.00"),
      }),
    );
    const off = (amount: string): Ask => ({
      lineId: kept,
      action: "discount_amount",
      amount,
      reasonId,
      operatorId: venue.staffId,
    });
    expect(await preview(billId, off("5.01"))).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });

    await adjust(billId, off("1.00"));
    await crystallise(billId);

    expect(
      (await recordedOn(billId)).map((row) => [row.reasonId, row.action, row.approvedBy]),
    ).toEqual([
      [reasonId, "cancel", null],
      [reasonId, "discount_amount", null],
    ]);
  });

  it("asks for a second 30% on one line under a 50% item limit, and applies it with a manager's PIN", async () => {
    const { billId } = await bill([{ name: "Salad" }]);
    const discount = async (approver?: AdjustmentArgs["approver"]) => ({
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent" as const,
      percentBp: 3000,
      reasonId: venue.reasonId.staffMeal,
      ...(approver === undefined ? {} : { approver }),
    });
    await adjust(billId, await discount());

    await refusedWith(billId, await discount(), "adjustment.approval_required", {
      approval: "limit",
    });
    await adjust(billId, await discount(MANAGER_PIN()));
    await crystallise(billId);
    expect(
      (await recordedOn(billId))
        .map((row) => [row.beforeAmount, row.approvedBy])
        .sort(([a], [b]) => Number(b) - Number(a)),
    ).toEqual([
      [1000, null],
      [700, venue.managerId],
    ]);
  });

  it("refuses a €12.00 amount off the €12.00 Burger under a reason without Free, as it refuses Free", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.staffMeal,
          name: "A fifth off",
          names: {},
          maxPercentBp: 2000,
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Burger" }]);
    const ask = {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_amount" as const,
      amount: "12.00",
      reasonId,
    };
    await expect(preview(billId, ask)).rejects.toMatchObject({
      code: "adjustment.free_not_allowed",
    });
    await refusedWith(billId, ask, "adjustment.free_not_allowed");
  });

  describe("a reason without Free refuses everything off too (owner, 2026-10-28; plan D37 rule 4)", () => {
    it("Crew meal refuses 100% off a Burger, and €12.00 off it, even with a manager's PIN", async () => {
      const { billId } = await bill([{ name: "Burger" }]);
      const lineId = await lineIdOf(venue, billId, 1);
      const off = { lineId, reasonId: venue.reasonId.staffMeal, approver: MANAGER_PIN() };
      await refusedWith(
        billId,
        { ...off, action: "discount_percent", percentBp: 10000 },
        "adjustment.free_not_allowed",
      );
      await refusedWith(
        billId,
        { ...off, action: "discount_amount", amount: "12.00" },
        "adjustment.free_not_allowed",
      );
    });

    it("100% off the whole bill is refused under Crew meal and goes through under House", async () => {
      const { billId } = await bill([{ name: "Salad" }, { name: "Burger" }]);
      const all = (reasonId: string): Ask => ({
        action: "discount_percent",
        percentBp: 10000,
        reasonId,
        operatorId: venue.managerId,
      });
      await refusedWith(billId, all(venue.reasonId.staffMeal), "adjustment.free_not_allowed");

      await adjustWritten(billId, all(venue.reasonId.house));

      expect(total(await rowsOf(venue, billId))).toBe("0.00");
    });

    it("Crew meal refuses 99.99% off a €12.00 Burger, which leaves it at €0.00", async () => {
      const { billId } = await bill([{ name: "Burger" }]);
      await refusedWith(
        billId,
        {
          ...(await todayLine(venue, billId, 1)),
          action: "discount_percent",
          percentBp: 9999,
          reasonId: venue.reasonId.staffMeal,
          approver: MANAGER_PIN(),
        },
        "adjustment.free_not_allowed",
      );
    });

    it("90% under Crew meal goes on to the floor check, which asks", async () => {
      const { billId } = await bill([{ name: "Burger" }]);
      const ask: Ask = {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_percent",
        percentBp: 9000,
        reasonId: venue.reasonId.staffMeal,
        operatorId: venue.staffId,
      };
      expect(await preview(billId, ask)).toMatchObject({
        needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
      });
    });
  });

  it("lets staff take Crew meal 50% off one of two Burgers on one line, then 50% off the other, both straight through", async () => {
    const { billId } = await bill([{ name: "Burger", quantity: "2" }]);
    const half = async (quantity?: string, target?: { lineId: string }) => ({
      ...(target ?? (await todayLine(venue, billId, 1))),
      action: "discount_percent" as const,
      percentBp: 5000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
      ...(quantity === undefined ? {} : { quantity }),
    });
    await adjust(billId, await half("1"));
    // The first 50% is held on the row's last portion, so the till names the other one on its own.
    const other = { lineId: await lineIdOf(venue, billId, 1) };
    expect(await preview(billId, await half(undefined, other))).toMatchObject({
      needsApproval: null,
    });

    await adjust(billId, await half(undefined, other));
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "6.00", "12.00", "6.00"],
      ["Burger", "1.000", "6.00", "12.00", "6.00"],
    ]);
  });

  it("counts a discount on the whole bill on each row it changes: 40% straight through, 60% asks", async () => {
    const { billId } = await bill([{ name: "Salad" }, { name: "Burger" }]);
    const off = (percentBp: number): Ask => ({
      action: "discount_percent",
      percentBp,
      reasonId: venue.reasonId.staffMeal,
    });
    expect(await preview(billId, off(4000))).toMatchObject({ needsApproval: null });
    await refusedWith(billId, off(6000), "adjustment.approval_required", { approval: "limit" });
  });

  it("counts a discount on the whole bill once on a dish with extras: 30% off the bill, then 10% on the pizza goes straight through for staff, while 30% asks", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);
    await adjust(billId, {
      action: "discount_percent",
      percentBp: 3000,
      reasonId: venue.reasonId.staffMeal,
    });
    const ask: Ask = {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
    };
    expect(await preview(billId, { ...ask, percentBp: 3000 })).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
    expect(await preview(billId, ask)).toMatchObject({ needsApproval: null });

    await adjust(billId, ask);

    expect((await heldTaking(billId)).held.map(([, , approvedBy]) => approvedBy)).toEqual([
      null,
      null,
    ]);
  });

  it("counts each row's earlier discount in its floor on a discount of the whole bill: 40% then 20% asks, 20% then 20% goes through", async () => {
    const twice = async (first: number) => {
      const { billId } = await bill([{ name: "Salad" }]);
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_percent",
        percentBp: first,
        reasonId: venue.reasonId.staffMeal,
      });
      return preview(billId, {
        action: "discount_percent",
        percentBp: 2000,
        reasonId: venue.reasonId.staffMeal,
      });
    };
    expect(await twice(4000)).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
    expect(await twice(2000)).toMatchObject({ needsApproval: null });
  });

  it("lets €6.00 off the Burger a whole-bill cent was taken from through under a 50.05% limit, at €5.99, and asks for €6.01", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.staffMeal,
          name: "Just over half",
          names: {},
          maxPercentBp: 5005,
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Burger" }, { name: "Burger" }]);
    await adjust(billId, {
      action: "discount_amount",
      amount: "0.01",
      reasonId,
      operatorId: venue.staffId,
    });
    expect(await heldTaking(billId)).toEqual({
      held: [["discount_amount", 1, null, 1]],
      shown: "23.99",
    });
    await crystallise(billId);
    const sixOff = async (lineNo: number): Promise<Ask> => ({
      ...(await todayLine(venue, billId, lineNo)),
      action: "discount_amount",
      amount: "6.00",
      reasonId,
      operatorId: venue.staffId,
    });
    expect(await preview(billId, await sixOff(2))).toMatchObject({ needsApproval: null });

    // Off the €12.00 Burger in all: €6.01 is under its €6.006 share plus one cent; €6.02 is not.
    expect(await preview(billId, await sixOff(1))).toMatchObject({ needsApproval: null });
    await refusedWith(
      billId,
      { ...(await sixOff(1)), amount: "6.01" },
      "adjustment.approval_required",
      { approval: "limit" },
    );
  });

  it("lets 10% off a pizza straight through after another reason gave its olives away and €1.50 came off the bill", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }, { name: "Burger" }]);
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });
    await adjust(billId, {
      action: "discount_amount",
      amount: "1.50",
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
    });
    expect(await heldTaking(billId)).toEqual({
      held: [["discount_amount", 150, null, 150]],
      shown: "19.50",
    });

    // The €10.50 pizza and its olives are left at €7.52, above their €5.25 floor.
    expect(
      await preview(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_percent",
        percentBp: 1000,
        reasonId: venue.reasonId.staffMeal,
        operatorId: venue.staffId,
      }),
    ).toMatchObject({ needsApproval: null });
  });

  it("counts every discount on a pizza and its olives in its floor, the olives another reason gave away among them: €3.72 more goes through, €3.73 asks", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.staffMeal,
          name: "Just over half, olives",
          names: {},
          maxPercentBp: 5005,
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Pizza", olives: 1 }, { name: "Burger" }]);
    await adjustWritten(billId, {
      action: "discount_amount",
      amount: "0.13",
      reasonId,
      operatorId: venue.staffId,
    });
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });
    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "8.95", "9.00", "8.95"],
      ["Olives", "1.000", "0.00", "1.50", "0.00"],
      ["Burger", "1.000", "11.93", "12.00", "11.93"],
    ]);
    const off = async (amount: string): Promise<Ask> => ({
      ...(await todayLine(venue, billId, 1)),
      action: "discount_amount",
      amount,
      reasonId,
      operatorId: venue.staffId,
    });

    // €1.55 is off the €10.50 dish; its share is €5.25525 and its allowance two cents.
    expect(await preview(billId, await off("3.72"))).toMatchObject({ needsApproval: null });
    expect(await preview(billId, await off("3.73"))).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
  });

  it("counts another reason's 10%, taken while there were two of the Burger, in its floor: €6.00 more asks", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.staffMeal,
          name: "Just over half, one of two",
          names: {},
          maxPercentBp: 5005,
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Burger", quantity: "2" }, { name: "Salad" }]);
    await adjustWritten(billId, {
      action: "discount_amount",
      amount: "0.03",
      reasonId,
      operatorId: venue.staffId,
    });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
      reasonId: venue.reasonId.complaint,
    });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "1",
    });
    expect(await heldTaking(billId)).toEqual({
      held: [["discount_percent", 1000, null, 120]],
      shown: "20.78",
    });

    // €6.00 more leaves the €12.00 Burger at €4.79, below its floor.
    expect(
      await preview(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_amount",
        amount: "6.00",
        reasonId,
        operatorId: venue.staffId,
      }),
    ).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
    await crystallise(billId);
    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "10.79", "12.00", "10.79"],
      ["Salad", "1.000", "9.99", "10.00", "9.99"],
    ]);
  });

  it("counts what a bill discount took off a dish's extras in the dish's floor: €5.23 more goes through, €5.24 asks", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.staffMeal,
          name: "Just over half, extras",
          names: {},
          maxPercentBp: 5005,
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);
    await adjust(billId, {
      action: "discount_amount",
      amount: "0.04",
      reasonId,
      operatorId: venue.staffId,
    });
    expect(await heldTaking(billId)).toEqual({
      held: [["discount_amount", 4, null, 4]],
      shown: "10.46",
    });

    // €0.04 is off the €10.50 dish; its share is €5.25525 and its allowance two cents.
    const off = async (amount: string) =>
      preview(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_amount",
        amount,
        reasonId,
        operatorId: venue.staffId,
      });
    expect(await off("5.23")).toMatchObject({ needsApproval: null });
    expect(await off("5.24")).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
  });

  it("does not count a discount on the whole bill against a Burger added after it", async () => {
    const { billId } = await bill([{ name: "Burger" }]);
    await adjustWritten(billId, {
      action: "discount_percent",
      percentBp: 4000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
    });
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [{ menuItemId: venue.item("Burger"), quantity: "1" }]),
    );
    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "7.20", "12.00", "7.20"],
      ["Burger", "1.000", "12.00", null, "12.00"],
    ]);
    const half = async (lineNo: number): Promise<Ask> => ({
      ...(await todayLine(venue, billId, lineNo)),
      action: "discount_percent",
      percentBp: 5000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.staffId,
    });

    expect(await preview(billId, await half(2))).toMatchObject({ needsApproval: null });
    expect(await preview(billId, await half(1))).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
  });

  it("counts a line's earlier discount in the floor of the row a bill discount split off it", async () => {
    const { billId } = await bill([{ name: "Bottle", quantity: "3" }]);
    const bottles = await todayLine(venue, billId, 1);
    await adjust(billId, {
      ...bottles,
      action: "discount_percent",
      percentBp: 3000,
      reasonId: venue.reasonId.staffMeal,
    });
    await adjustWritten(billId, { action: "discount_amount", amount: "0.01" });
    expect(await priced(billId)).toEqual([
      ["Bottle", "1.000", "21.00", "30.00", "21.00"],
      ["Bottle", "1.000", "21.00", "30.00", "21.00"],
      ["Bottle", "1.000", "20.99", "30.00", "20.99"],
    ]);
    // Retargeted by hand: the bottle the cent came off is the third portion.
    const carved = { lineId: await lineIdOf(venue, billId, 3) };
    const recorded = await recordedOn(billId);
    expect(recorded.map(({ action }) => action).sort()).toEqual([
      "discount_amount",
      "discount_percent",
    ]);
    expect(recorded.find(({ action }) => action === "discount_amount")).toMatchObject({
      lineId: null,
      splits: [{ from: bottles.lineId, to: carved.lineId }],
    });

    await refusedWith(
      billId,
      {
        ...carved,
        action: "discount_percent",
        percentBp: 3000,
        reasonId: venue.reasonId.staffMeal,
      },
      "adjustment.approval_required",
      { approval: "limit" },
    );
  });
});

describe("a reason's euro limit counts what is still off the bill (owner, 2026-10-28; plan D37 rules 3 and 5)", () => {
  // Guest complaint allows €30.00 a bill and is approved by managers and admins; the supervisor
  // may apply it.
  const complaint = (lineId: string): Ask => ({
    lineId,
    action: "comp",
    reasonId: venue.reasonId.complaint,
  });
  const verdict = async (billId: string, ask: Ask) =>
    (await preview(billId, ask)).needsApproval ?? "through";
  const ASKS_REASON = {
    by: "limit",
    permission: "adjustment.approve",
    limit: { kind: "reason", amount: "30.00", percentBp: null },
  };

  it("another reason's €25 free steak does not count toward Guest complaint's €30", async () => {
    const { billId } = await bill([{ name: "Steak" }, { name: "Burger" }]);
    const steak = await lineIdOf(venue, billId, 1);
    const burger = await lineIdOf(venue, billId, 2);
    await adjust(billId, { lineId: steak, action: "comp" });

    expect(await verdict(billId, complaint(burger))).toBe("through");
  });

  it("a €25 steak given free and then cancelled no longer counts: a €12 burger free goes through", async () => {
    const { billId } = await bill([{ name: "Steak" }, { name: "Burger" }]);
    const steak = await lineIdOf(venue, billId, 1);
    const burger = await lineIdOf(venue, billId, 2);
    await adjust(billId, complaint(steak));
    expect(await verdict(billId, complaint(burger))).toEqual(ASKS_REASON);

    await adjust(billId, { lineId: steak, action: "cancel" });

    expect(await verdict(billId, complaint(burger))).toBe("through");
  });

  it("after Split bill moves the free €25 steak and a burger to a new bill, the burger left behind goes free without asking, and the one moved asks", async () => {
    const { billId } = await bill([{ name: "Steak" }, { name: "Burger" }, { name: "Burger" }]);
    const steak = await lineIdOf(venue, billId, 1);
    const moving = await lineIdOf(venue, billId, 2);
    const staying = await lineIdOf(venue, billId, 3);
    await adjust(billId, complaint(steak));
    expect(await verdict(billId, complaint(staying))).toEqual(ASKS_REASON);
    const [party] = await inTx(venue, (tx) =>
      tx
        .select({ revision: parties.revision })
        .from(workingOrders)
        .innerJoin(parties, eq(parties.id, workingOrders.partyId))
        .where(eq(workingOrders.id, billId)),
    );
    const moved = (
      await inTx(venue, (tx) =>
        splitBill(tx, venue.cfg, billId, [{ lineNo: 1 }, { lineNo: 2 }], {
          operatorId: venue.staffId,
          expectedPartyRevision: party!.revision,
        }),
      )
    ).billId;

    expect(await verdict(billId, complaint(staying))).toBe("through");
    expect(await verdict(moved, complaint(moving))).toEqual(ASKS_REASON);
  });

  it("a whole-bill €10 discount's share on a dish moved away leaves the bill it left", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.house,
          name: "Eleven a bill",
          names: {},
          maxAmount: decimal("11.00"),
        })
      ).id;
    });
    const { billId } = await bill([{ name: "Steak" }, { name: "Burger" }, { name: "Burger" }]);
    const staying = await lineIdOf(venue, billId, 3);
    const euroOff: Ask = { lineId: staying, action: "discount_amount", amount: "1.01", reasonId };
    await adjust(billId, { action: "discount_amount", amount: "10.00", reasonId });
    expect(await verdict(billId, euroOff)).toEqual({
      ...ASKS_REASON,
      limit: { kind: "reason", amount: "11.00", percentBp: null },
    });
    const [party] = await inTx(venue, (tx) =>
      tx
        .select({ revision: parties.revision })
        .from(workingOrders)
        .innerJoin(parties, eq(parties.id, workingOrders.partyId))
        .where(eq(workingOrders.id, billId)),
    );

    await inTx(venue, (tx) =>
      splitBill(tx, venue.cfg, billId, [{ lineNo: 1 }], {
        operatorId: venue.staffId,
        expectedPartyRevision: party!.revision,
      }),
    );

    // The two burgers' shares of the €10.00 stay, under €9.99; the steak's left with it.
    expect(await verdict(billId, euroOff)).toBe("through");
  });
});

describe("the bill's comp limit", () => {
  // The venue is shared by every case in the file, so each case sets the limit it needs.
  const setLimit = (maxBillComp: string | null) =>
    inTx(venue, async (tx) =>
      saveAdjustmentSettings(
        tx,
        {
          maxBillComp: maxBillComp === null ? null : decimal(maxBillComp),
        },
        { expectedRevision: (await readAdjustmentSettings(tx)).revision, personId: null },
      ),
    );
  afterEach(() => setLimit(null));

  const MANAGER_PIN = () => approverPin(venue.managerId, PINS.manager);
  const SUPERVISOR_PIN = () => approverPin(venue.supervisorId, PINS.supervisor);
  const byStaff = () => ({ operatorId: venue.staffId });
  const billOff = (amount: string, extra: Partial<Ask> = {}): Ask => ({
    action: "discount_amount",
    amount,
    ...byStaff(),
    ...extra,
  });
  const PAST_BILL = { approval: "limit" };
  const askedOfBill = () => ({
    needsApproval: {
      by: "limit",
      permission: "adjustment.approve",
      limit: { kind: "bill", amount: "40.00", percentBp: null },
    },
  });
  const approvals = async (billId: string) =>
    (await recordedOn(billId)).map((row) => [row.action, row.reduction, row.approvedBy]);

  it("reaching €40.00 exactly goes through; one cent past asks the bill's approvers", async () => {
    await setLimit("40.00");
    const { billId } = await bill([{ name: "Salad", quantity: "10" }]);

    expect(await preview(billId, billOff("40.01"))).toMatchObject({
      reduction: "40.01",
      ...askedOfBill(),
    });
    expect(await preview(billId, billOff("40.00"))).toMatchObject({ needsApproval: null });
    await adjust(billId, billOff("40.00"));

    expect((await heldOn(billId))[0]!.policySnapshot.maxBillComp).toBe("40.00");

    await refusedWith(billId, billOff("0.01"), "adjustment.approval_required", PAST_BILL);
    await adjust(billId, billOff("0.01", { approver: MANAGER_PIN() }));
    expect((await heldTaking(billId)).held).toEqual([
      ["discount_amount", 4000, null, 4000],
      ["discount_amount", 1, venue.managerId, 1],
    ]);
  });

  it("a free item counts toward it", async () => {
    await setLimit("40.00");
    // The €12.00 burger given away leaves €28.00 of the limit.
    const { billId } = await bill([{ name: "Burger" }, { name: "Salad", quantity: "10" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      ...byStaff(),
    });

    expect(await preview(billId, billOff("28.01"))).toMatchObject(askedOfBill());
    await refusedWith(billId, billOff("28.01"), "adjustment.approval_required", PAST_BILL);
    await adjustWritten(billId, billOff("28.00"));
    expect(await approvals(billId)).toEqual([
      ["comp", 1200, null],
      ["discount_amount", 2800, null],
    ]);
  });

  it("a comp on the whole bill counts", async () => {
    await setLimit("40.00");
    // 20% off €130.00 is €26.00, leaving €14.00 of the limit for a dish.
    const { billId } = await bill([{ name: "Salad", quantity: "10" }, { name: "Bottle" }]);
    await adjust(billId, { action: "discount_percent", percentBp: 2000, ...byStaff() });
    expect(await heldTaking(billId)).toEqual({
      held: [["discount_percent", 2000, null, 2600]],
      shown: "104.00",
    });
    const bottle = await todayLine(venue, billId, 2);
    const onBottle = (amount: string): Ask => ({ ...bottle, ...billOff(amount) });

    expect(await preview(billId, onBottle("14.01"))).toMatchObject(askedOfBill());
    await refusedWith(billId, onBottle("14.01"), "adjustment.approval_required", PAST_BILL);
    await adjust(billId, onBottle("14.00"));
    // Spec 7.2: a percentage off the whole bill is worked out after the dishes' own discounts, so
    // the held 20% now takes 20% of the 116.00 left after the Bottle's 14.00.
    expect(await heldTaking(billId)).toEqual({
      held: [
        ["discount_percent", 2000, null, 2320],
        ["discount_amount", 1400, null, 1400],
      ],
      shown: "92.80",
    });

    const paid = await cashPayment(venue, venue.cookie.staff, billId, "92.80");
    expect(paid.status).toBe(200);
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    expect(sale).toEqual({ total: 9280 });
    expect((await approvals(billId)).sort()).toEqual([
      ["discount_amount", 1400, null],
      ["discount_percent", 2320, null],
    ]);
  });

  it("a cancelled item's comp leaves the count", async () => {
    await setLimit("40.00");
    const { billId } = await bill([{ name: "Salad", quantity: "10" }, { name: "Bottle" }]);
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "comp",
      ...byStaff(),
    });
    // With the €30.00 bottle given away, €10.01 more is past the limit.
    expect(await preview(billId, billOff("10.01"))).toMatchObject(askedOfBill());

    // A supervisor holds Approve discounts, which a sent dish's cancel needs.
    await adjust(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "cancel",
      operatorId: venue.supervisorId,
    });
    expect(await preview(billId, billOff("40.00"))).toMatchObject({ needsApproval: null });
    await adjustWritten(billId, billOff("40.00"));
    expect(await approvals(billId)).toEqual([
      ["comp", 3000, null],
      ["cancel", 0, null],
      ["discount_amount", 4000, null],
    ]);
  });

  it("a cancel never asks for the bill's approvers", async () => {
    await setLimit("40.00");
    // Held, so a staff member's cancel needs nobody's approval.
    const { billId } = await bill([{ name: "Salad", quantity: "10" }, { name: "Bread" }], {
      release: "hold",
    });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      ...billOff("50.00", { operatorId: venue.managerId }),
    });
    expect(await preview(billId, billOff("0.01"))).toMatchObject(askedOfBill());
    const cancel: Ask = {
      ...(await todayLine(venue, billId, 2)),
      action: "cancel",
      ...byStaff(),
    };

    expect(await preview(billId, cancel)).toMatchObject({ needsApproval: null });
    await adjust(billId, cancel);
    await crystallise(billId);
    expect(
      (await recordedOn(billId)).find((row) => row.action === "cancel")!.policySnapshot!
        .maxBillComp,
    ).toBeNull();
    expect((await recordedOn(billId)).map((row) => [row.action, row.approvedBy]).sort()).toEqual([
      ["cancel", null],
      ["discount_amount", null],
    ]);
  });

  it("past both reason and bill limits, one supervisor PIN approves the comp", async () => {
    await setLimit("40.00");
    const { billId } = await bill([{ name: "Salad", quantity: "10" }]);
    const complaint = (extra: Partial<Ask> = {}) =>
      billOff("50.00", { reasonId: venue.reasonId.complaint, ...extra });
    expect(await preview(billId, complaint())).toMatchObject(askedOfBill());
    await refusedWith(billId, complaint(), "adjustment.approval_required", PAST_BILL);
    await adjustWritten(billId, complaint({ approver: SUPERVISOR_PIN() }));
    expect(await approvals(billId)).toEqual([["discount_amount", 5000, venue.supervisorId]]);
  });

  it("a supervisor who can approve passes the bill limit without another PIN", async () => {
    await setLimit("40.00");
    const { billId } = await bill([{ name: "Salad", quantity: "10" }]);
    const ask = billOff("50.00", {
      reasonId: venue.reasonId.complaint,
      operatorId: venue.supervisorId,
    });
    expect(await preview(billId, ask)).toMatchObject({ needsApproval: null });
    await adjustWritten(billId, ask);
    expect(await approvals(billId)).toEqual([["discount_amount", 5000, null]]);
  });

  it("a PIN without approval permission is refused past the bill limit", async () => {
    await setLimit("40.00");
    const { billId } = await bill([{ name: "Salad", quantity: "10" }]);
    await refusedWith(
      billId,
      billOff("50.00", { approver: approverPin(venue.staffId, PINS.staff) }),
      "adjustment.approval_required",
      PAST_BILL,
    );
    await adjustWritten(billId, billOff("50.00", { approver: MANAGER_PIN() }));
    expect(await approvals(billId)).toEqual([["discount_amount", 5000, venue.managerId]]);
  });

  it("a comp on a bill moved from another bill counts on the bill it is on", async () => {
    await setLimit("40.00");
    const { billId } = await bill([
      { name: "Burger" },
      { name: "Salad", quantity: "10" },
      { name: "Bottle" },
    ]);
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      ...byStaff(),
    });
    const [party] = await inTx(venue, (tx) =>
      tx
        .select({ revision: parties.revision })
        .from(workingOrders)
        .innerJoin(parties, eq(parties.id, workingOrders.partyId))
        .where(eq(workingOrders.id, billId)),
    );
    const leaving = [
      ...(await todayLineNos(venue, billId, 1)),
      ...(await todayLineNos(venue, billId, 2)),
    ].map((lineNo) => ({ lineNo }));
    const moved = (
      await inTx(venue, (tx) =>
        splitBill(tx, venue.cfg, billId, leaving, {
          ...byStaff(),
          expectedPartyRevision: party!.revision,
        }),
      )
    ).billId;

    // The given-away burger came along, leaving €28.00 of the limit on the new bill.
    expect(await preview(moved, billOff("28.01"))).toMatchObject(askedOfBill());
    await refusedWith(moved, billOff("28.01"), "adjustment.approval_required", PAST_BILL);
    await adjustWritten(moved, billOff("28.00"));
    expect(await approvals(moved)).toEqual([["discount_amount", 2800, null]]);
  });

  it("a row priced above its list price counts as no comp, not as one taken back", async () => {
    await setLimit("40.00");
    const aboveList = async () => {
      const { billId } = await bill([{ name: "Salad", quantity: "10" }, { name: "Bottle" }]);
      // Written by hand: no product path is known to price a row above its list price.
      const bottle = await todayLine(venue, billId, 2);
      await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ listUnitPriceGross: 2000 })
          .where(inArray(workingOrderLines.id, bottle.lineIds ?? [bottle.lineId])),
      );
      return billId;
    };

    const untouched = await aboveList();
    expect(await preview(untouched, billOff("10.00"))).toMatchObject({ needsApproval: null });

    // €15.00 off the salads leaves €25.00 of the limit; the bottle's €10.00 above its list price
    // gives none of it back.
    const billId = await aboveList();
    const salads = await todayLine(venue, billId, 1);
    const onSalads = (amount: string): Ask => ({ ...salads, ...billOff(amount) });
    await adjust(billId, onSalads("15.00"));

    expect(await preview(billId, onSalads("25.01"))).toMatchObject(askedOfBill());
    await refusedWith(billId, onSalads("25.01"), "adjustment.approval_required", PAST_BILL);
    await adjust(billId, onSalads("25.00"));
    await crystallise(billId);
    expect((await approvals(billId)).sort()).toEqual([
      ["discount_amount", 1500, null],
      ["discount_amount", 2500, null],
    ]);
  });

  it("a dish given away whole counts its extras' comps too", async () => {
    await setLimit("40.00");
    // The €9.00 pizza and its €1.50 olives given away leave €29.50 of the limit.
    const { billId } = await bill([
      { name: "Pizza", olives: 1 },
      { name: "Salad", quantity: "10" },
    ]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      ...byStaff(),
    });
    const salads = await todayLine(venue, billId, 3);
    const onSalads = (amount: string): Ask => ({ ...salads, ...billOff(amount) });

    expect(await preview(billId, onSalads("29.51"))).toMatchObject(askedOfBill());
    await refusedWith(billId, onSalads("29.51"), "adjustment.approval_required", PAST_BILL);
    await adjust(billId, onSalads("29.50"));
    await crystallise(billId);
    expect((await recordedOn(billId)).map((row) => [row.action, row.approvedBy])).toEqual([
      ["comp", null],
      ["discount_amount", null],
    ]);
  });

  it("no limit asks nobody", async () => {
    await setLimit(null);
    const { billId } = await bill([{ name: "Salad", quantity: "10" }]);
    expect(await preview(billId, billOff("90.00"))).toMatchObject({ needsApproval: null });
    await adjustWritten(billId, billOff("90.00"));
    expect(await approvals(billId)).toEqual([["discount_amount", 9000, null]]);
  });
});

describe("a cancel (menus §11.5)", () => {
  it("cancels a fired, not-started Steak with a VOID notice and slip, and keeps its snapshot after the row is gone", async () => {
    const { billId } = await bill([{ name: "Steak" }, { name: "Bread" }]);
    const jobs = await printJobCount();

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      reasonId: venue.reasonId.mistake,
      note: "Wrong table",
    });

    expect(await priced(billId)).toEqual([["Bread", "1.000", "2.50", null, "2.50"]]);
    expect((await noticesAtStation()).slice(-1)).toEqual([
      { kind: "void", lineName: "RIBEYE", quantity: "1.000", wasStarted: false },
    ]);
    expect(await printJobCount()).toBe(jobs + 1);
    expect((await recordedOn(billId))[0]).toMatchObject({
      action: "cancel",
      stage: "fired",
      reduction: 2500,
      nominalValue: 2500,
      lineName: "Steak",
      lineQuantity: 1000,
      lineListUnitPrice: 2500,
      note: "Wrong table",
    });
  });

  it("records a cancel of a comped line as no reduction and its list value", async () => {
    const { billId } = await bill([{ name: "Steak" }]);
    const steak = await lineIdOf(venue, billId, 1);
    await adjustWritten(billId, { lineId: steak, action: "comp" });

    await adjust(billId, { lineId: steak, action: "cancel" });

    expect((await recordedOn(billId))[1]).toMatchObject({
      action: "cancel",
      beforeAmount: 0,
      reduction: 0,
      nominalValue: 2500,
      lineListUnitPrice: 2500,
    });
  });

  it("cancels part of a line as a void of that quantity", async () => {
    const { billId } = await bill([{ name: "Steak", quantity: "3" }]);

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "2",
    });

    expect(await priced(billId)).toEqual([["Steak", "1.000", "25.00", null, "25.00"]]);
    expect((await recordedOn(billId))[0]).toMatchObject({ quantity: 2000, reduction: 5000 });
  });

  it("cancels 1 of Pizza ×2 with two olives each: the olives follow the dish, the kitchen is told, and the bill's drop is recorded", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 2 }]);
    const pizza = await todayLine(venue, billId, 1);
    const ticket = await ticketOf(venue, billId, 1);
    const before = total(await rowsOf(venue, billId));
    const ask = { ...pizza, action: "cancel", quantity: "1" } as const;
    const previewed = await preview(billId, ask);

    await adjust(billId, ask);

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "9.00", null, "9.00"],
      ["Olives", "2.000", "1.50", null, "3.00"],
    ]);
    const [item] = await inTx(venue, (tx) =>
      tx
        .select({ quantity: ticketItems.quantity })
        .from(ticketItems)
        .where(eq(ticketItems.id, ticket.id)),
    );
    expect(item!.quantity).toBe(1000);
    expect((await noticesAtStation()).slice(-1)).toEqual([
      { kind: "void", lineName: "PIZZA", quantity: "1.000", wasStarted: false },
    ]);
    const drop = subtractDecimal(decimal(before), decimal(total(await rowsOf(venue, billId))));
    expect(drop).toBe("12.00");
    expect((await recordedOn(billId))[0]).toMatchObject({
      action: "cancel",
      quantity: 1000,
      lineQuantity: 2000,
      beforeAmount: 1200,
      afterAmount: 0,
      reduction: 1200,
      nominalValue: 1200,
    });
    expect(previewed).toMatchObject({
      reduction: "12.00",
      nominalValue: "12.00",
      lines: [{ lineId: pizza.lineId, reduction: "12.00", rows: [] }],
    });
  });

  it("records a part cancel of a discounted Pizza with olives at the dish's charge (plan D11), and its list value as nominal", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "3", olives: 1 }]);
    const pizza = await todayLine(venue, billId, 1);
    await adjust(billId, { ...pizza, action: "discount_percent", percentBp: 1000 });
    expect(await priced(billId)).toEqual(
      portions(
        3,
        ["Pizza", "1.000", "9.00", null, "9.00"],
        ["Olives", "1.000", "1.50", null, "1.50"],
      ),
    );
    expect((await heldTaking(billId)).shown).toBe("28.35");
    const ask = { ...pizza, action: "cancel", quantity: "1" } as const;
    const previewed = await preview(billId, ask);

    await adjust(billId, ask);

    expect(await priced(billId)).toEqual(
      portions(
        2,
        ["Pizza", "1.000", "9.00", null, "9.00"],
        ["Olives", "1.000", "1.50", null, "1.50"],
      ),
    );
    expect(await heldTaking(billId)).toEqual({
      held: [
        ["discount_percent", 1000, null, 105],
        ["discount_percent", 1000, null, 105],
      ],
      shown: "18.90",
    });
    expect(await recordedOn(billId)).toMatchObject([
      {
        action: "cancel",
        quantity: 1000,
        beforeAmount: 1050,
        afterAmount: 0,
        reduction: 1050,
        nominalValue: 1050,
      },
    ]);
    expect(previewed).toMatchObject({ reduction: "10.50", nominalValue: "10.50" });

    await crystallise(billId);
    expect(
      (await recordedOn(billId))
        .filter((row) => row.action === "discount_percent")
        .map((row) => [row.beforeAmount, row.afterAmount, row.reduction]),
    ).toEqual([[2100, 1890, 210]]);
    expect(total(await rowsOf(venue, billId))).toBe("18.90");
  });
});

describe("an extra on its own (B11d)", () => {
  it("comps the olives alone: the bill drops by their price and the pizza stays as it was", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);
    const olives = await lineIdOf(venue, billId, 2);
    const ask = { lineId: olives, action: "comp" } as const;
    const previewed = await preview(billId, ask);

    await adjustWritten(billId, ask);

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "9.00", null, "9.00"],
      ["Olives", "1.000", "0.00", "1.50", "0.00"],
    ]);
    expect(await recordedOn(billId)).toMatchObject([
      {
        lineId: olives,
        action: "comp",
        lineName: "Olives",
        lineQuantity: 1000,
        lineListUnitPrice: 150,
        creditedTo: venue.staffId,
        quantity: 1000,
        beforeAmount: 150,
        afterAmount: 0,
        reduction: 150,
        nominalValue: 150,
        stage: "fired",
        splits: [],
      },
    ]);
    expect(previewed).toEqual({
      reduction: "1.50",
      nominalValue: "1.50",
      needsApproval: null,
      billTotal: { before: "10.50", after: "9.00" },
      lines: [
        {
          lineId: olives,
          lineNo: 2,
          reduction: "1.50",
          rows: [{ quantity: "1.000", unitGross: "0.00" }],
        },
      ],
    });
  });

  it("discounts the olives of Pizza ×2 alone, leaving the pizzas at their price", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const olives = await todayLine(venue, billId, 2);
    const ask = { ...olives, action: "discount_percent", percentBp: 1000 } as const;
    const previewed = await preview(billId, ask);

    await adjustWritten(billId, ask);

    expect(await priced(billId)).toEqual(
      portions(
        2,
        ["Pizza", "1.000", "9.00", null, "9.00"],
        ["Olives", "1.000", "1.35", "1.50", "1.35"],
      ),
    );
    expect(await recordedOn(billId)).toMatchObject([
      {
        lineId: olives.lineId,
        action: "discount_percent",
        percentBp: 1000,
        quantity: 2000,
        lineQuantity: 2000,
        beforeAmount: 300,
        afterAmount: 270,
        reduction: 30,
        nominalValue: 300,
      },
    ]);
    expect(previewed).toMatchObject({ reduction: "0.30", nominalValue: "3.00" });
  });

  it("cancels the olives of a fired pizza alone: they have no kitchen item of their own, so the pizza's station gets one correction", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }, { name: "Bread" }]);
    const olives = await lineIdOf(venue, billId, 2);
    const ticket = await ticketOf(venue, billId, 1);
    const ownItems = await inTx(venue, (tx) =>
      tx.select().from(ticketItems).where(eq(ticketItems.workingOrderLineId, olives)),
    );
    expect(ownItems).toEqual([]);
    const notices = await noticesAtStation();
    const jobs = await printJobCount();
    const ask = { lineId: olives, action: "cancel" } as const;
    const previewed = await preview(billId, ask);

    await adjust(billId, ask);

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "9.00", null, "9.00"],
      ["Bread", "1.000", "2.50", null, "2.50"],
    ]);
    expect(await noticesAtStation()).toEqual([
      ...notices,
      expect.objectContaining({ kind: "changed" }),
    ]);
    expect(await printJobCount()).toBe(jobs + 1);
    const [item] = await inTx(venue, (tx) =>
      tx
        .select({ quantity: ticketItems.quantity })
        .from(ticketItems)
        .where(eq(ticketItems.id, ticket.id)),
    );
    expect(item!.quantity).toBe(1000);
    expect(await recordedOn(billId)).toMatchObject([
      {
        lineId: olives,
        action: "cancel",
        lineName: "Olives",
        quantity: 1000,
        beforeAmount: 150,
        afterAmount: 0,
        reduction: 150,
        nominalValue: 150,
        stage: "fired",
      },
    ]);
    expect(previewed).toEqual({
      reduction: "1.50",
      nominalValue: "1.50",
      needsApproval: null,
      billTotal: { before: "13.00", after: "11.50" },
      lines: [{ lineId: olives, lineNo: 2, reduction: "1.50", rows: [] }],
    });
  });

  it("records the stage of the dish the extra belongs to, not one of its own", async () => {
    const dish = await bill([{ name: "Pizza", olives: 1 }]);
    const extra = await bill([{ name: "Pizza", olives: 1 }]);

    await adjustWritten(dish.billId, {
      ...(await todayLine(venue, dish.billId, 1)),
      action: "comp",
    });
    await adjustWritten(extra.billId, {
      ...(await todayLine(venue, extra.billId, 2)),
      action: "comp",
    });

    const [dishStage, extraStage] = await Promise.all(
      [dish, extra].map(async ({ billId }) => (await recordedOn(billId))[0]!.stage),
    );
    expect(dishStage).toBe("fired");
    expect(extraStage).toBe(dishStage);
  });

  it.each([
    // A cancel names a row's olives only on one line: grouped, as an order stored before portions.
    { action: "cancel", shape: "grouped" },
    { action: "discount_percent", shape: undefined },
  ] as const)(
    "refuses a $action of part of the olives, whose quantity follows the pizza's",
    async ({ action, shape }) => {
      const { billId } = await bill(
        [{ name: "Pizza", quantity: "2", olives: 1 }],
        shape === undefined ? undefined : { shape },
      );
      const ask = {
        ...(await todayLine(venue, billId, 2)),
        action,
        quantity: "1",
        ...(action === "discount_percent" ? { percentBp: 1000 } : {}),
      };
      await expect(preview(billId, ask)).rejects.toMatchObject({
        code: "adjustment.quantity_invalid",
      });
      await refusedWith(billId, ask, "adjustment.quantity_invalid", {
        workingOrderId: billId,
        lineNo: 2,
        quantity: "1",
      });
    },
  );

  it("refuses a cancel naming the olives of a row of portions, which the till never sends: an extra is cancelled from its own line", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const olives = await todayLine(venue, billId, 2);
    expect(olives.lineIds).toHaveLength(2);
    const ask = { ...olives, action: "cancel", quantity: "1" } as const;
    await expect(preview(billId, ask)).rejects.toMatchObject({
      code: "management.request_invalid",
    });
    await refusedWith(billId, ask, "management.request_invalid", { field: "lineIds" });
  });

  it("takes all of the olives when the quantity asked is all of them", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);

    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "comp",
      quantity: "2",
    });

    expect(await priced(billId)).toEqual(
      portions(
        2,
        ["Pizza", "1.000", "9.00", null, "9.00"],
        ["Olives", "1.000", "0.00", "1.50", "0.00"],
      ),
    );
    expect((await recordedOn(billId))[0]).toMatchObject({ quantity: 2000, reduction: 300 });
  });

  it("asks the reason's approver for a staff member's comp of the olives", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);
    const ask = {
      ...(await todayLine(venue, billId, 2)),
      action: "comp" as const,
      reasonId: approvalReasonId,
      operatorId: venue.staffId,
    };

    expect(await preview(billId, ask)).toMatchObject({
      needsApproval: { by: "limit", permission: "adjustment.approve", limit: { kind: "reason" } },
    });
    await refusedWith(billId, ask, "adjustment.approval_required", { approval: "limit" });
    await adjustWritten(billId, { ...ask, approver: approverPin(venue.managerId, PINS.manager) });
    expect((await recordedOn(billId))[0]).toMatchObject({
      requestedBy: venue.staffId,
      approvedBy: venue.managerId,
      reduction: 150,
    });
  });

  // Crew meal takes at most 50% off one item before it asks.
  const percent = (percentBp: number) => ({
    action: "discount_percent" as const,
    percentBp,
    reasonId: venue.reasonId.staffMeal,
  });

  it("checks olives discounted after their pizza against the pizza's floor: 30% then 30% goes through, 50% then 10% asks", async () => {
    const thirty = await bill([{ name: "Pizza", olives: 1 }]);
    await adjust(thirty.billId, {
      ...(await todayLine(venue, thirty.billId, 1)),
      ...percent(3000),
    });
    await adjust(thirty.billId, {
      ...(await todayLine(venue, thirty.billId, 2)),
      ...percent(3000),
    });

    const half = await bill([{ name: "Pizza", olives: 1 }]);
    await adjust(half.billId, { ...(await todayLine(venue, half.billId, 1)), ...percent(5000) });
    await refusedWith(
      half.billId,
      { ...(await todayLine(venue, half.billId, 2)), ...percent(1000) },
      "adjustment.approval_required",
      { approval: "limit" },
    );
  });

  it("checks a pizza discounted after its olives against the pizza's floor: 30% then 30% goes through", async () => {
    const { billId } = await bill([{ name: "Pizza", olives: 1 }]);
    await adjust(billId, { ...(await todayLine(venue, billId, 2)), ...percent(3000) });
    const pizza = await lineIdOf(venue, billId, 1);

    expect(await preview(billId, { lineId: pizza, ...percent(3000) })).toMatchObject({
      needsApproval: null,
    });
    await adjust(billId, { lineId: pizza, ...percent(3000) });
  });
});

describe("part of a dish with extras (B11d)", () => {
  /** The bill's rows as `[name, quantity, total]`, each extra with the line number of its dish. */
  async function families(billId: string) {
    const rows = await rowsOf(venue, billId);
    const lineNoOf = new Map(rows.map((row) => [row.id, row.lineNo]));
    return rows.map((row) => [
      row.lineNo,
      row.name,
      row.quantity,
      row.lineTotal,
      row.parentLineId === null ? null : lineNoOf.get(row.parentLineId),
    ]);
  }

  it("comps 1 of Pizza ×2 with an olive each: the carved pizza and its olive at €0.00, the other at full price", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const row = await todayLine(venue, billId, 1);
    const pizza = row.lineId;
    const olives = (await todayLine(venue, billId, 2)).lineId;
    const ask = { ...row, action: "comp", quantity: "1" } as const;
    const previewed = await preview(billId, ask);

    await adjustWritten(billId, ask);

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "9.00", null, "9.00"],
      ["Olives", "1.000", "1.50", null, "1.50"],
      ["Pizza", "1.000", "0.00", "9.00", "0.00"],
      ["Olives", "1.000", "0.00", "1.50", "0.00"],
    ]);
    expect(await families(billId)).toEqual([
      [1, "Pizza", "1.000", "9.00", null],
      [2, "Olives", "1.000", "1.50", 1],
      [3, "Pizza", "1.000", "0.00", null],
      [4, "Olives", "1.000", "0.00", 3],
    ]);
    const [carvedPizza, carvedOlives] = [3, 4].map(
      async (lineNo) => (await todayLine(venue, billId, lineNo)).lineId,
    );
    expect(await recordedOn(billId)).toMatchObject([
      {
        lineId: await carvedPizza,
        action: "comp",
        quantity: 1000,
        lineQuantity: 1000,
        beforeAmount: 1050,
        afterAmount: 0,
        reduction: 1050,
        nominalValue: 1050,
        splits: [
          { from: pizza, to: await carvedPizza },
          { from: olives, to: await carvedOlives },
        ],
      },
    ]);
    expect(previewed).toEqual({
      reduction: "10.50",
      nominalValue: "10.50",
      needsApproval: null,
      billTotal: { before: "21.00", after: "10.50" },
      lines: [
        {
          lineId: pizza,
          lineNo: 1,
          reduction: "9.00",
          rows: [{ quantity: "1.000", unitGross: "0.00" }],
        },
        {
          lineId: olives,
          lineNo: 2,
          reduction: "1.50",
          rows: [{ quantity: "1.000", unitGross: "0.00" }],
        },
      ],
    });
    // The kitchen still makes two pizzas: one ticket item each.
    const items = await inTx(venue, (tx) =>
      tx
        .select({ lineId: ticketItems.workingOrderLineId, quantity: ticketItems.quantity })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
    expect(items).toEqual(
      expect.arrayContaining([
        { lineId: pizza, quantity: 1000 },
        { lineId: await carvedPizza, quantity: 1000 },
      ]),
    );
    expect(items).toHaveLength(2);
  });

  it("discounts 10% off 1 of Pizza ×3 with two olives each: the carved pizza and its two olives take it", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "3", olives: 2 }]);
    const ask = {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
      quantity: "1",
    } as const;
    const previewed = await preview(billId, ask);

    await adjust(billId, ask);
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ...portions(
        2,
        ["Pizza", "1.000", "9.00", null, "9.00"],
        ["Olives", "2.000", "1.50", null, "3.00"],
      ),
      ["Pizza", "1.000", "8.10", "9.00", "8.10"],
      ["Olives", "2.000", "1.35", "1.50", "2.70"],
    ]);
    expect((await families(billId)).map((row) => row[4])).toEqual([null, 1, null, 3, null, 5]);
    expect(await recordedOn(billId)).toMatchObject([
      {
        action: "discount_percent",
        quantity: 1000,
        lineQuantity: 1000,
        beforeAmount: 1200,
        afterAmount: 1080,
        reduction: 120,
        nominalValue: 1200,
      },
    ]);
    expect(previewed).toMatchObject({ reduction: "1.20", nominalValue: "12.00" });
  });

  // An extra's quantity is its dish's times a whole count a dish on every path known to store one,
  // so a part of whole dishes carries whole extras and the carved and kept rows add up to the rows
  // they came from.
  it.each([
    { what: "comp", ask: { action: "comp" } },
    { what: "€1.00 off", ask: { action: "discount_amount", amount: "1.00" } },
  ] as const)(
    "keeps the bill exact to the cent with a $what of 1 of Pizza ×3 with an olive each",
    async ({ ask }) => {
      const { billId } = await bill([{ name: "Pizza", quantity: "3", olives: 1 }]);
      const before = total(await rowsOf(venue, billId));
      expect(before).toBe("31.50");
      const full = { ...(await todayLine(venue, billId, 1)), quantity: "1", ...ask };
      const previewed = await preview(billId, full);

      await adjust(billId, full);
      await crystallise(billId);

      const rows = await rowsOf(venue, billId);
      expect(rows.map((row) => [row.name, row.quantity])).toEqual(
        portions(3, ["Pizza", "1.000"], ["Olives", "1.000"]),
      );
      expect(rows.slice(0, 4).map((row) => row.lineTotal)).toEqual([
        "9.00",
        "1.50",
        "9.00",
        "1.50",
      ]);
      const [recorded] = await recordedOn(billId);
      const reduction = toScale(decimal(String(recorded!.reduction / 100)), 2);
      expect(previewed.reduction).toBe(reduction);
      expect(total(rows)).toBe(toScale(subtractDecimal(decimal(before), decimal(reduction)), 2));
      expect(total(rows.slice(4))).toBe(
        toScale(subtractDecimal(decimal("10.50"), decimal(reduction)), 2),
      );
    },
  );

  /** Pizza ×3 with 2 olives, written by hand: no product path is known to store an extra that is
   * not a whole count a dish. Grouped, as an order stored before portions: a portion's olives are
   * its own. */
  async function unevenOlives() {
    const { billId } = await bill([{ name: "Pizza", quantity: "3", olives: 1 }], {
      shape: "grouped",
    });
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ quantity: 2000, lineTotal: 300 })
        .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, 2))),
    );
    expect(total(await rowsOf(venue, billId))).toBe("30.00");
    return billId;
  }

  it("refuses part of a dish whose extra is not a whole count a dish, rather than let the bill drift", async () => {
    const billId = await unevenOlives();
    const ask = {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
      quantity: "1",
    } as const;
    const refusal = { workingOrderId: billId, lineNo: 1, quantity: "1" };

    await expect(preview(billId, ask)).rejects.toMatchObject({
      code: "adjustment.quantity_invalid",
      params: refusal,
    });
    await refusedWith(billId, ask, "adjustment.quantity_invalid", refusal);
  });

  it("has splitLinesWithinOrder refuse the same split, for a caller that did not check first", async () => {
    const billId = await unevenOlives();
    const before = await stateOf(billId);

    await expect(
      inTx(venue, (tx) =>
        splitLinesWithinOrder(tx, venue.cfg, billId, [{ lineNo: 1, quantity: "1" }], {
          splitExtras: true,
        }),
      ),
    ).rejects.toMatchObject({
      code: "tab.transfer_modifier_line",
      params: { tabId: billId, lineNo: 1 },
    });
    expect(await stateOf(billId)).toEqual(before);
  });

  it("prints the carved pizza's olives on the VOID slip when the carved pizza is cancelled", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      quantity: "1",
    });
    const jobs = await printJobCount();

    await adjust(billId, { ...(await todayLine(venue, billId, 3)), action: "cancel" });

    expect(await priced(billId)).toEqual([
      ["Pizza", "1.000", "9.00", null, "9.00"],
      ["Olives", "1.000", "1.50", null, "1.50"],
    ]);
    expect((await noticesAtStation()).slice(-1)).toEqual([
      { kind: "void", lineName: "PIZZA", quantity: "1.000", wasStarted: false },
    ]);
    expect(await printJobCount()).toBe(jobs + 1);
    const slip = await lastKitchenSlip();
    const dish = slip.indexOf("PIZZA × 1");
    expect(slip).toContain(`*** ${kitchenTicketWords("es").void} ***`);
    expect(dish).toBeGreaterThanOrEqual(0);
    expect(slip[dish + 1]).toBe("  + OLIV");
  });

  it("prints the comp beneath the carved pizza on the receipt, the other pizza and olive as sold", async () => {
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      quantity: "1",
    });

    const ticket = await payAdjustedBill(billId, "10.50");

    expect(
      ticket.lines.map((line) => [line.gross, line.listGross, line.adjustments, line.parentLineNo]),
    ).toEqual([
      ["9.00", undefined, undefined, null],
      ["1.50", undefined, undefined, 1],
      ["0.00", "9.00", [{ kind: "comp", amount: "10.50" }], null],
      ["0.00", "1.50", undefined, 3],
    ]);
  });

  it("leaves each person's sales in the adjustment report as they were, and counts the comp once", async () => {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const report = () =>
      inTx(venue, (tx) =>
        computeAdjustmentReport(tx, {
          cutoverChanges: [],
          fromBusinessDay: day(-2),
          toBusinessDay: day(2),
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
        }),
      );
    const staffOf = (answer: Awaited<ReturnType<typeof report>>) =>
      answer.people.find((person) => person.personId === venue.staffId);
    const { billId } = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const before = await report();

    await adjustWritten(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      quantity: "1",
    });

    const after = await report();
    expect(after.overall.sales).toBe(before.overall.sales);
    expect(staffOf(after)?.sales).toBe(staffOf(before)?.sales);
    expect(after.overall.byAction.comp.count).toBe(before.overall.byAction.comp.count + 1);
    expect(
      toScale(
        subtractDecimal(
          after.overall.byAction.comp.reduction,
          before.overall.byAction.comp.reduction,
        ),
        2,
      ),
    ).toBe("10.50");
  });
});

describe("what an adjustment reads (B11d)", () => {
  /** `tx`, counting the raw statements run on it and the reads of a row's line number alone. */
  function counting(tx: Transaction) {
    const counts = { statements: 0, lineNoReads: 0 };
    const counted = new Proxy(tx, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop, target);
        if (prop === "execute") {
          return (...args: Parameters<Transaction["execute"]>) => {
            counts.statements += 1;
            return target.execute(...args);
          };
        }
        if (prop === "select") {
          return (...args: Parameters<Transaction["select"]>) => {
            const [fields] = args as unknown[];
            if (fields !== undefined && Object.keys(fields as object).join() === "lineNo") {
              counts.lineNoReads += 1;
            }
            return target.select(...args);
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return { tx: counted, counts };
  }

  async function previewCounted(billId: string, ask: Ask) {
    return inTx(venue, async (tx) => {
      const { submissionId, approver, ...args } = await argsFor(tx, billId, ask);
      void submissionId;
      void approver;
      const probe = counting(tx);
      await previewAdjustment(probe.tx, venue.cfg, args, venue.venueLocale);
      return probe.counts;
    });
  }

  async function adjustCounted(billId: string, ask: Ask) {
    return inTx(venue, async (tx) => {
      const args = await argsFor(tx, billId, ask);
      const probe = counting(tx);
      await applyAdjustment(
        probe.tx,
        venue.cfg,
        { ...args, admission: testTradingAdmission() },
        venue.venueLocale,
      );
      return probe.counts;
    });
  }

  it("reads a percentage's priors for a dish with an extra in as many statements as for one without", async () => {
    const burger = await bill([{ name: "Burger" }]);
    const pizza = await bill([{ name: "Pizza", olives: 1 }]);
    const ask = async (billId: string) => ({
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent" as const,
      percentBp: 1000,
    });

    const plain = await previewCounted(burger.billId, await ask(burger.billId));
    const withExtra = await previewCounted(pizza.billId, await ask(pizza.billId));

    expect(withExtra.statements).toBe(plain.statements);
  });

  it("looks up no line number for the rows it carves off a dish, however many extras go with it", async () => {
    const steak = await bill([{ name: "Steak", quantity: "2" }]);
    const pizza = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const ask = async (billId: string) => ({
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent" as const,
      percentBp: 1000,
      quantity: "1",
    });

    const plain = await adjustCounted(steak.billId, await ask(steak.billId));
    const withExtra = await adjustCounted(pizza.billId, await ask(pizza.billId));

    expect([plain.lineNoReads, withExtra.lineNoReads]).toEqual([0, 0]);
  });
});

it("refuses a partial comp or discount on a whole-number measure and comps the whole dish", async () => {
  const offer = await inTx(venue, async (tx) => {
    const unit = await createUnit(
      tx,
      {
        staffName: "Millilitre",
        staffAbbreviation: "ml",
        name: {},
        abbreviation: {},
        precision: 0,
        measure: true,
      },
      venue.venueLocale,
    );
    const category = await createCategory(tx, { name: "Juice" });
    const product = await createProduct(tx, {
      categoryId: category.id,
      name: "Orange juice",
      customerName: { es: "Fresh orange juice" },
      kitchenName: "ORANGE",
      unitId: unit.id,
      unitPrice: "0.02",
    });
    const offers = await offerProducts(tx, {
      zone: { zoneId: venue.tables.zoneId },
      orderStart: "table",
      productIds: [product.id],
    });
    return offers.offerFor(product.id);
  });
  const { billId } = await billWith({ ...venue, item: () => offer }, [
    { name: "Orange juice", quantity: "250" },
  ]);
  const target = await todayLine(venue, billId, 1);
  const comp = { ...target, action: "comp" } as const;
  for (const ask of [comp, { ...target, action: "discount_percent", percentBp: 1000 }] as const) {
    const partial = { ...ask, quantity: "100" };
    const params = { workingOrderId: billId, lineNo: 1 };
    await expect(preview(billId, partial)).rejects.toMatchObject({
      code: "adjustment.weighed_partial",
      params,
    });
    await refusedWith(billId, partial, "adjustment.weighed_partial", params);
  }
  expect((await preview(billId, comp)).reduction).toBe("5.00");
  await adjustWritten(billId, comp);
  expect(total(await rowsOf(venue, billId))).toBe("0.00");
});

describe("a weighed line (B11d)", () => {
  it.each([
    { action: "discount_percent", percentBp: 1000 },
    { action: "discount_amount", amount: "1.00" },
  ] as const)("refuses $action of part of it as adjustment.weighed_partial", async (ask) => {
    const { billId } = await bill([{ name: "Ham", quantity: "0.333" }]);
    const full = { ...(await todayLine(venue, billId, 1)), quantity: "0.100", ...ask };

    await expect(preview(billId, full)).rejects.toMatchObject({
      code: "adjustment.weighed_partial",
    });
    await refusedWith(billId, full, "adjustment.weighed_partial", {
      workingOrderId: billId,
      lineNo: 1,
    });
  });

  it("discounts the whole of it", async () => {
    const { billId } = await bill([{ name: "Ham", quantity: "0.333" }]);
    const before = total(await rowsOf(venue, billId));
    const ask = {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    } as const;
    const previewed = await preview(billId, ask);

    await adjust(billId, ask);
    await crystallise(billId);

    expect(before).toBe("7.99");
    expect(previewed.reduction).toBe("0.80");
    expect(total(await rowsOf(venue, billId))).toBe("7.19");
    expect((await recordedOn(billId))[0]).toMatchObject({ quantity: 333, reduction: 80 });
  });

  it("cancels part of it", async () => {
    const { billId } = await bill([{ name: "Ham", quantity: "0.333" }]);

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "0.100",
    });

    expect((await rowsOf(venue, billId)).map((row) => row.quantity)).toEqual(["0.233"]);
    expect((await recordedOn(billId))[0]).toMatchObject({ action: "cancel", quantity: 100 });
  });
});

describe("the bill's own rules", () => {
  it("moves the bill's revision on once per adjustment and answers it", async () => {
    const { billId, revision } = await bill([{ name: "Bottle" }]);

    const applied = await adjust(billId, { action: "discount_amount", amount: "1.00" });

    expect(applied.revision).toBe(revision + 1);
    expect((await stateOf(billId)).order!.revision).toBe(revision + 1);
  });

  it("refuses while a card payment of the bill is in flight", async () => {
    const { billId } = await bill([{ name: "Bottle" }]);
    await inTx(venue, (tx) => seedPendingCardPayment(tx, billId));
    await refusedWith(
      billId,
      { action: "discount_amount", amount: "1.00" },
      "order.payment_in_flight",
    );
  });

  it("refuses a give-away on a settled bill", async () => {
    const { billId } = await bill([{ name: "Bottle" }]);
    const line = await lineIdOf(venue, billId, 1);
    await payAll(billId);
    await refusedWith(billId, { lineId: line, action: "comp" }, "tab.not_open", { tabId: billId });
  });
});

describe("a give-away or a discount that takes nothing off", () => {
  const comped = async (billId: string) =>
    adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
  const onLine =
    (lineNo: number, ask: Ask) =>
    async (billId: string): Promise<Ask> => ({
      ...ask,
      ...(await todayLine(venue, billId, lineNo)),
    });
  const onBill = (ask: Ask) => (): Promise<Ask> => Promise.resolve(ask);

  it.each([
    {
      what: "a give-away of a dish already given away",
      lines: [{ name: "Steak" }],
      before: comped,
      ask: onLine(1, { action: "comp" }),
    },
    {
      what: "a discount of a dish already given away",
      lines: [{ name: "Steak" }],
      before: comped,
      ask: onLine(1, { action: "discount_percent", percentBp: 1000 }),
    },
    {
      what: "a discount of a bill whose only dish is given away",
      lines: [{ name: "Steak" }],
      before: comped,
      ask: onBill({ action: "discount_percent", percentBp: 1000 }),
    },
    {
      what: "0.01% off a €12.00 dish, which rounds to nothing",
      lines: [{ name: "Burger" }],
      ask: onLine(1, { action: "discount_percent", percentBp: 1 }),
    },
    {
      what: "0.01% off a €14.50 bill, which rounds to nothing",
      lines: [{ name: "Burger" }, { name: "Bread" }],
      ask: onBill({ action: "discount_percent", percentBp: 1 }),
    },
    {
      what: "€0.01 off a bill of 2.5 kg of fish, whose price moves the total by more",
      lines: [{ name: "Fish", quantity: "2.5" }],
      ask: onBill({ action: "discount_amount", amount: "0.01" }),
    },
  ] satisfies {
    what: string;
    lines: RoundLine[];
    before?: (billId: string) => Promise<unknown>;
    ask: (billId: string) => Promise<Ask>;
  }[])("refuses $what, in the preview too, recording nothing", async (shape) => {
    const { billId } = await bill(shape.lines);
    if (shape.before !== undefined) await shape.before(billId);
    const ask = await shape.ask(billId);

    await expect(preview(billId, ask)).rejects.toMatchObject({
      code: "adjustment.no_reduction",
      params: { workingOrderId: billId },
    });
    await refusedWith(billId, ask, "adjustment.no_reduction", { workingOrderId: billId });
  });

  it("still records a cancel of a dish already given away, which takes nothing off the bill", async () => {
    const { billId } = await bill([{ name: "Steak" }]);
    await comped(billId);
    await crystallise(billId);

    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "cancel" });

    expect((await recordedOn(billId)).map((row) => [row.action, row.reduction])).toEqual([
      ["comp", 2500],
      ["cancel", 0],
    ]);
  });
});

describe("refusals change nothing", () => {
  it.each([
    [
      "part of an extras row, whose quantity follows its dish",
      { olives: 1, quantity: "2", lineNo: 2 },
      { action: "comp", quantity: "1" },
      "adjustment.quantity_invalid",
    ],
    [
      "more than the line holds",
      {},
      { action: "comp", quantity: "3" },
      "adjustment.quantity_invalid",
    ],
    [
      "a quantity finer than the unit",
      {},
      { action: "comp", quantity: "0.5" },
      "adjustment.quantity_invalid",
    ],
    [
      "an action the reason does not allow",
      {},
      { action: "cancel", reason: "complaint" },
      "adjustment.action_not_allowed",
    ],
    [
      "a reason needing a note, with none",
      {},
      { action: "cancel", reason: "mistake" },
      "adjustment.note_required",
    ],
    ["no percentage", {}, { action: "discount_percent" }, "management.request_invalid"],
    ["an amount on a comp", {}, { action: "comp", amount: "1.00" }, "management.request_invalid"],
    [
      "a percentage on a comp",
      {},
      { action: "comp", percentBp: 1000 },
      "management.request_invalid",
    ],
    [
      "an amount on a percentage",
      {},
      { action: "discount_percent", percentBp: 1000, amount: "1.00" },
      "management.request_invalid",
    ],
    [
      "a percentage on an amount",
      {},
      { action: "discount_amount", amount: "1.00", percentBp: 1000 },
      "management.request_invalid",
    ],
    ["no amount", {}, { action: "discount_amount" }, "management.request_invalid"],
    [
      "a part-cent amount",
      {},
      { action: "discount_amount", amount: "0.005" },
      "management.request_invalid",
    ],
    [
      "a percentage on a cancel",
      {},
      { action: "cancel", percentBp: 1000 },
      "management.request_invalid",
    ],
    [
      "an amount on a cancel",
      {},
      { action: "cancel", amount: "1.00" },
      "management.request_invalid",
    ],
  ] as const)("refuses %s", async (_what, shape, ask, code) => {
    const pizza = "olives" in shape;
    const { billId } = await bill([
      pizza
        ? {
            name: "Pizza",
            olives: shape.olives,
            quantity: "quantity" in shape ? shape.quantity : "1",
          }
        : { name: "Steak", quantity: "2" },
    ]);
    const { reason, ...rest } = { reason: "house", ...ask } as Ask & {
      reason: keyof typeof REASONS;
    };
    await refusedWith(
      billId,
      {
        ...rest,
        ...(await todayLine(venue, billId, "lineNo" in shape ? shape.lineNo : 1)),
        reasonId: venue.reasonId[reason],
      },
      code,
    );
  });

  it("refuses part of a weighed line for a comp", async () => {
    const { billId } = await bill([{ name: "Ham", quantity: "0.333" }]);
    await refusedWith(
      billId,
      { ...(await todayLine(venue, billId, 1)), action: "comp", quantity: "0.100" },
      "adjustment.weighed_partial",
      { workingOrderId: billId, lineNo: 1 },
    );
  });

  it("refuses a comp or a cancel of the whole bill", async () => {
    const { billId } = await bill([{ name: "Steak" }]);
    await refusedWith(billId, { action: "comp" }, "management.request_invalid", {
      field: "lineId",
    });
    await refusedWith(
      billId,
      { action: "discount_amount", amount: "1.00", quantity: "1" },
      "management.request_invalid",
      {
        field: "quantity",
      },
    );
  });

  it("refuses an operator who is nobody", async () => {
    const { billId } = await bill([{ name: "Steak" }]);
    const nobody = randomUUID();
    await refusedWith(
      billId,
      { ...(await todayLine(venue, billId, 1)), action: "comp", operatorId: nobody },
      "person.not_found",
      { personId: nobody },
    );
  });

  it("refuses a line or a reason that does not exist", async () => {
    const { billId } = await bill([{ name: "Steak" }]);
    const missing = randomUUID();
    await refusedWith(billId, { lineId: missing, action: "comp" }, "tab.line_not_found", {
      tabId: billId,
      lineId: missing,
    });
    await refusedWith(
      billId,
      { ...(await todayLine(venue, billId, 1)), action: "comp", reasonId: missing },
      "adjustment_reason.not_found",
      { reasonId: missing },
    );
  });
});

async function partyRevision(partyId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.revision;
}

async function noticesAtStation() {
  return (await inTx(venue, (tx) => listStationNotices(tx, venue.stationId))).map((notice) => ({
    kind: notice.kind,
    lineName: notice.lineName,
    quantity: notice.quantity,
    wasStarted: notice.wasStarted,
  }));
}

async function printJobCount(): Promise<number> {
  const rows = await inTx(venue, (tx) => tx.select({ id: printJobs.id }).from(printJobs));
  return rows.length;
}

async function ticketItemCount(billId: string): Promise<number> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ id: ticketItems.id })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
  return rows.length;
}

function decimalDifference(a: string, b: string): Decimal {
  return toScale(subtractDecimal(decimal(a), decimal(b)), 2);
}

describe("a counter order (B11c)", () => {
  /** A counter zone of its own, paying before the order is sent. */
  let counterZone: string;
  /** A counter zone whose orders are placed with a ticket and paid after. */
  let ticketZone: string;

  async function counterZoneNamed(name: string) {
    return inTx(venue, async (tx) => {
      const [zone] = [await seedZone(tx, { name })];
      return (
        await offerProducts(tx, {
          zone: { zoneId: zone!.id },
          orderStart: "counter",
        })
      ).zoneId;
    });
  }

  beforeAll(async () => {
    counterZone = await counterZoneNamed("Counter B11c");
    ticketZone = await counterZoneNamed("Counter ticket B11c");
  });

  /** A table's bill with `lines` sent to the kitchen, then moved to the counter. */
  async function movedToCounter(lines: RoundLine[]): Promise<string> {
    const { billId, partyId } = await bill(lines);
    const expectedPartyRevision = await partyRevision(partyId);
    await inTx(venue, (tx) =>
      moveBill(
        tx,
        venue.cfg,
        billId,
        { counter: { zoneId: counterZone } },
        { partyId, expectedPartyRevision, operatorId: venue.staffId },
      ),
    );
    return billId;
  }

  /** An order parked at the counter, nothing sent. */
  async function parked(zoneId: string, ...names: string[]): Promise<string> {
    const id = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id,
      zoneId,
      lines: names.map((name) => ({ menuItemId: venue.item(name), quantity: "1" })),
      operatorId: venue.staffId,
    });
    return id;
  }

  /** Everything an adjustment could change on an order of no party. */
  async function counterStateOf(orderId: string) {
    const [order] = await inTx(venue, (tx) =>
      tx
        .select({
          revision: workingOrders.revision,
          status: workingOrders.status,
          partyId: workingOrders.partyId,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, orderId)),
    );
    return { order, recorded: await recordedOn(orderId), rows: await rowsOf(venue, orderId) };
  }

  it("is a table's bill moved to the counter: open, of no party, its dishes sent", async () => {
    const billId = await movedToCounter([{ name: "Burger" }]);

    expect((await counterStateOf(billId)).order).toMatchObject({ status: "open", partyId: null });
    expect(await ticketOf(venue, billId, 1)).toMatchObject({ stationId: venue.stationId });
  });

  it("comps a sent dish, recorded once under its reason, and moves the order's revision on", async () => {
    const billId = await movedToCounter([{ name: "Burger" }, { name: "Bread" }]);
    const before = await counterStateOf(billId);

    const applied = await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });
    expect(applied.revision).toBe(before.order!.revision + 1);
    expect((await counterStateOf(billId)).order!.revision).toBe(before.order!.revision + 1);
    await crystallise(billId);

    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "0.00", "12.00", "0.00"],
      ["Bread", "1.000", "2.50", null, "2.50"],
    ]);
    const recorded = await recordedOn(billId);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      action: "comp",
      reasonId: venue.reasonId.complaint,
      stage: "fired",
      reduction: 1200,
    });
  });

  it("discounts a sent dish", async () => {
    const billId = await movedToCounter([{ name: "Bottle" }]);

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await crystallise(billId);

    expect(await priced(billId)).toEqual([["Bottle", "1.000", "27.00", "30.00", "27.00"]]);
    expect(await recordedOn(billId)).toMatchObject([
      { action: "discount_percent", reasonId: venue.reasonId.house, reduction: 300 },
    ]);
  });

  it("discounts the whole order", async () => {
    const billId = await movedToCounter([{ name: "Bottle" }, { name: "Salad" }]);

    await adjustWritten(billId, { action: "discount_amount", amount: "4.00" });

    expect(total(await rowsOf(venue, billId))).toBe("36.00");
    expect(await recordedOn(billId)).toMatchObject([
      { action: "discount_amount", lineName: null, reduction: 400 },
    ]);
  });

  it("cancels a sent dish whole, telling the kitchen with a VOID slip", async () => {
    const billId = await movedToCounter([{ name: "Steak" }, { name: "Bread" }]);
    const jobs = await printJobCount();

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      reasonId: venue.reasonId.mistake,
      note: "Wrong order",
    });

    expect(await priced(billId)).toEqual([["Bread", "1.000", "2.50", null, "2.50"]]);
    expect((await noticesAtStation()).slice(-1)).toEqual([
      { kind: "void", lineName: "RIBEYE", quantity: "1.000", wasStarted: false },
    ]);
    expect(await printJobCount()).toBe(jobs + 1);
    expect(await lastKitchenSlip()).toEqual(
      expect.arrayContaining([`*** ${kitchenTicketWords("es").void} ***`, "RIBEYE × 1"]),
    );
    expect(await recordedOn(billId)).toMatchObject([
      {
        action: "cancel",
        reasonId: venue.reasonId.mistake,
        reduction: 2500,
        lineName: "Steak",
        note: "Wrong order",
      },
    ]);
  });

  it("cancels 1 of 2 sent Steaks, telling the kitchen with a VOID slip of one", async () => {
    const billId = await movedToCounter([{ name: "Steak", quantity: "2" }]);
    const jobs = await printJobCount();

    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "1",
    });

    expect(await priced(billId)).toEqual([["Steak", "1.000", "25.00", null, "25.00"]]);
    expect((await noticesAtStation()).slice(-1)).toEqual([
      { kind: "void", lineName: "RIBEYE", quantity: "1.000", wasStarted: false },
    ]);
    expect(await printJobCount()).toBe(jobs + 1);
    expect(await lastKitchenSlip()).toEqual(
      expect.arrayContaining([`*** ${kitchenTicketWords("es").void} ***`, "RIBEYE × 1"]),
    );
    expect(await recordedOn(billId)).toMatchObject([
      { action: "cancel", quantity: 1000, reduction: 2500 },
    ]);
  });

  it("asks for the reason's approver: refused without a PIN, applied with a manager's", async () => {
    const billId = await movedToCounter([{ name: "Burger" }]);
    const comp = async (approver?: AdjustmentArgs["approver"]): Promise<Ask> => ({
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      reasonId: approvalReasonId,
      operatorId: venue.staffId,
      ...(approver === undefined ? {} : { approver }),
    });
    const before = await counterStateOf(billId);

    await expect(adjust(billId, await comp())).rejects.toMatchObject({
      code: "adjustment.approval_required",
      params: { approval: "limit" },
    });
    expect(await counterStateOf(billId)).toEqual(before);

    await adjustWritten(billId, await comp(approverPin(venue.managerId, PINS.manager)));
    expect(await recordedOn(billId)).toMatchObject([
      { requestedBy: venue.staffId, approvedBy: venue.managerId },
    ]);
  });

  describe("the bill's comp limit", () => {
    const setLimit = (maxBillComp: string | null) =>
      inTx(venue, async (tx) =>
        saveAdjustmentSettings(
          tx,
          {
            maxBillComp: maxBillComp === null ? null : decimal(maxBillComp),
          },
          { expectedRevision: (await readAdjustmentSettings(tx)).revision, personId: null },
        ),
      );
    afterEach(() => setLimit(null));

    it("asks the bill's approvers one cent past €40.00 of comps at a counter order", async () => {
      await setLimit("40.00");
      const billId = await movedToCounter([{ name: "Salad", quantity: "10" }]);
      const off = (amount: string, extra: Partial<Ask> = {}): Ask => ({
        action: "discount_amount",
        amount,
        operatorId: venue.staffId,
        ...extra,
      });
      await adjust(billId, off("30.00"));
      const before = await counterStateOf(billId);

      expect(await preview(billId, off("10.01"))).toMatchObject({
        needsApproval: {
          by: "limit",
          permission: "adjustment.approve",
          limit: { kind: "bill", amount: "40.00", percentBp: null },
        },
      });
      await expect(adjust(billId, off("10.01"))).rejects.toMatchObject({
        code: "adjustment.approval_required",
        params: { approval: "limit" },
      });
      expect(await counterStateOf(billId)).toEqual(before);

      await adjust(billId, off("10.01", { approver: approverPin(venue.managerId, PINS.manager) }));
      expect(
        (await heldTaking(billId)).held.map(([, , approvedBy, takes]) => [takes, approvedBy]),
      ).toEqual([
        [3000, null],
        [1001, venue.managerId],
      ]);
    });
  });

  it("applies a resent adjustment once, under the order's own command scope", async () => {
    const billId = await movedToCounter([{ name: "Bottle" }]);
    const args = await inTx(venue, (tx) =>
      argsFor(tx, billId, { lineId: null, action: "discount_amount", amount: "5.00" }),
    );

    const first = await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...args, admission: testTradingAdmission() },
        venue.venueLocale,
      ),
    );
    const again = await inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...args, admission: testTradingAdmission() },
        venue.venueLocale,
      ),
    );

    expect(again).toEqual(first);
    expect(await heldOn(billId)).toMatchObject([{ action: "discount_amount", amount: 500 }]);
    expect(await givenEntries(billId)).toHaveLength(1);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, billId))).toBe("25.00");
    await crystallise(billId);
    expect(await recordedOn(billId)).toHaveLength(1);
    expect(await priced(billId)).toEqual([["Bottle", "1.000", "25.00", "30.00", "25.00"]]);
    const commands = await inTx(venue, (tx) =>
      tx
        .select({ scopeKind: serviceCommands.scopeKind })
        .from(serviceCommands)
        .where(eq(serviceCommands.scopeId, billId)),
    );
    expect(commands).toEqual([{ scopeKind: "bill" }]);
  });

  it("comps a dish down to exactly what was received, on a part-paid bill at the counter", async () => {
    const { billId, partyId } = await bill([{ name: "Burger" }, { name: "Steak" }]);
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        tip: "0.00",
        kind: "contribution",
        amount: "25.00",
        method: "cash",
        tendered: "25.00",
        applied: "25.00",
      },
    );
    expect(paid.status).toBe(200);
    const expectedPartyRevision = await partyRevision(partyId);
    await inTx(venue, (tx) =>
      moveBill(
        tx,
        venue.cfg,
        billId,
        { counter: { zoneId: counterZone } },
        { partyId, expectedPartyRevision, operatorId: venue.staffId },
      ),
    );
    const before = await counterStateOf(billId);
    expect(before.order).toMatchObject({ status: "open", partyId: null });

    await adjustWritten(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
    expect(await priced(billId)).toEqual([
      ["Burger", "1.000", "0.00", "12.00", "0.00"],
      ["Steak", "1.000", "25.00", null, "25.00"],
    ]);
    expect(await recordedOn(billId)).toMatchObject([{ action: "comp", reduction: 1200 }]);
  });

  it("charges the discounted price when paying a parked order", async () => {
    const orderId = await parked(counterZone, "Bottle");

    await adjust(orderId, { action: "discount_percent", percentBp: 1000 });
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      `/api/working-orders/${orderId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "27.00",
        applied: "27.00",
        tip: "0.00",
      },
    );

    expect(paid.status).toBe(200);
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, orderId)),
    );
    expect(sale).toEqual({ total: 2700 });
  });

  it("keeps a comped dish at €0.00 when a held-order edit adds another dish", async () => {
    const orderId = await parked(counterZone, "Burger");
    const [burger] = await rowsOf(venue, orderId);
    await adjustWritten(orderId, { lineId: burger!.id, action: "comp" });

    await updateHeldOrder({ admission: testTradingAdmission(), db: venue.db }, venue.cfg, orderId, {
      revision: (await counterStateOf(orderId)).order!.revision,
      lines: [
        { workingOrderLineId: burger!.id, menuItemId: venue.item("Burger"), quantity: "1" },
        { menuItemId: venue.item("Bread"), quantity: "1" },
      ],
      operatorId: venue.staffId,
    });

    expect(await priced(orderId)).toEqual([
      ["Burger", "1.000", "0.00", "12.00", "0.00"],
      ["Bread", "1.000", "2.50", null, "2.50"],
    ]);
  });

  it("refuses a placed counter order as tab.not_open, writing nothing", async () => {
    const orderId = await parked(ticketZone, "Burger");
    await placeOrder(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      orderId,
      venue.staffId,
    );
    const before = await counterStateOf(orderId);
    expect(before.order).toMatchObject({ status: "placed", partyId: null });

    await expect(
      adjust(orderId, { lineId: before.rows[0]!.id, action: "comp" }),
    ).rejects.toMatchObject({ code: "tab.not_open", params: { tabId: orderId } });
    expect(await counterStateOf(orderId)).toEqual(before);
  });
});

/** The kitchen printer's newest job, as its non-blank lines. */
async function lastKitchenSlip(): Promise<string[]> {
  const [job] = await inTx(venue, (tx) =>
    tx
      .select({ payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.printerId, venue.printerId))
      .orderBy(sql`rowid desc`)
      .limit(1),
  );
  return printedLines(job!.payload).filter((line) => line.trim() !== "");
}

const send = observedPaymentSender(() => venue.db, rawPaymentSend);
