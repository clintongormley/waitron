import { openTillSession } from "./testing/session-device.js";
import { paySavedBillInCash } from "./testing/bill-payment-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  adjustmentLines,
  adjustmentRefunds,
  adjustments,
  createAdjustmentReason,
  type AdjustmentAction,
} from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  billPayments,
  lineServiceCancellations,
  orderEvents,
  parties,
  printJobs,
  products,
  saleLines,
  sales,
  taxpayer,
  tenders,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createExtraList, createProduct, writeProductModifiers } from "@waitron/menu";
import {
  centsToDecimal,
  decimal,
  decimalToCents,
  sumDecimals,
  thousandthsToDecimal,
  toScale,
} from "@waitron/shared";
import { listStationNotices, writePartyAllergy } from "@waitron/venue-service";
import { applyAdjustment, previewAdjustment, type AdjustmentArgs } from "./adjustments-apply.js";
import { approverToCheck } from "./adjustments-api.js";
import { mergeCheckedBills } from "./bill-actions.js";
import { cutParts } from "./testing/bill-action-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { partyRevision, partyRevisionOfOrder, seatTable } from "./parties.js";
import { createCourse } from "./kitchen.js";
import { finishPartyService, type UnservedDish } from "./finish-party-service.js";
import { cancelItem, type CancelItemAsk } from "./line-cancel.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { moveLinesToGroup, splitHeldLineIntoUnits } from "./order-group-edits.js";
import { printHoldTickets } from "./order-group-hold-paper.js";
import { startGroup } from "./order-group-records.js";
import { formatReceipt } from "./receipt-ticket.js";
import {
  inTx,
  PINS,
  provisionAdjustmentVenue,
  takeawayRates,
  REASONS,
  rowsOf,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { send } from "./testing/bill-venue.js";
import { crystallised, discountRowsHeldOn } from "./testing/bill-discounts.js";
import { printedLines } from "./testing/decode-ticket.js";
import { createTable } from "./testing/live-table.js";
import { addPortionRound } from "./testing/portion-bill.js";
import { offerProducts } from "./testing/zone-offers.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { setStationPrinting } from "./testing/station-printing.js";
import { updateOrderLine } from "./working-order-held-write.js";
import { bumpRevision } from "./working-order-edit-state.js";
import { insertTabRound, priceTabRound, type TabRoundLine } from "./working-order-open.js";
import { fireableLineColumns, fireLines } from "./working-order-kitchen-fire.js";
import { readStoredOrder } from "./stored-order-lines.js";
import { markServed } from "./working-order-serving.js";
import { readOrderRevision } from "./working-order-context.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";
import "./errors.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// A803 slice 1, Tasks 25a-1 to 25f: a discount or a comp on a row of identical portions acts as
// today's one line of the same count does. Every comparison builds the same bill twice — today's
// grouped shape, one line of n, and portions, n bound lines of one — applies the same request, and
// compares the money, the record, the filed rows and the receipt, except the exact-discount describe
// below, whose cases check what each discount takes rather than that the two shapes agree.
let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

function roundOf(lines: RoundLine[]): TabRoundLine[] {
  return lines.map((line) => ({
    menuItemId: venue.item(line.name),
    quantity: line.quantity ?? "1",
    ...(line.olives === undefined
      ? {}
      : {
          extras: [
            {
              listId: venue.pizzaExtras,
              picks: [{ productId: venue.olivesId, quantity: line.olives }],
            },
          ],
        }),
  }));
}

/** Split bill of these items onto a new bill, a part first cut off its line inside the bill. */
async function splitCut(
  tx: Transaction,
  billId: string,
  transfers: { lineNo: number; quantity?: string }[],
): Promise<{ billId: string }> {
  return splitPartyBill(tx, venue.cfg, billId, await cutParts(tx, venue.cfg, billId, transfers));
}

async function seated(
  tx: Transaction,
  dining?: "takeaway",
): Promise<{ billId: string; partyId: string }> {
  const table = await createTable(tx, {
    label: `R-${randomUUID().slice(0, 8)}`,
    zoneId: venue.tables.zoneId,
  });
  const party = await seatTable(tx, venue.cfg, {
    tableId: table.id,
    guestCount: null,
    operatorId: venue.staffId,
  });
  await writePartyAllergy(tx, party.partyId, { answer: "none", guests: [] }, venue.staffId);
  if (dining !== undefined) {
    await tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, party.tabId));
  }
  return { billId: party.tabId, partyId: party.partyId };
}

interface Bill {
  billId: string;
  partyId: string;
}

/** Today's shape: each request line one stored line of its count, fired. */
function groupedBill(lines: RoundLine[], dining?: "takeaway"): Promise<Bill> {
  return inTx(venue, async (tx) => {
    const bill = await seated(tx, dining);
    const round = await priceTabRound(tx, venue.cfg, bill.billId, roundOf(lines), "checked");
    await insertTabRound(tx, venue.cfg, round, round.rows);
    const stored = await tx
      .select(fireableLineColumns)
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, bill.billId))
      .orderBy(workingOrderLines.lineNo);
    await fireLines(tx, venue.cfg, bill.billId, stored);
    await bumpRevision(tx, [bill.billId]);
    return bill;
  });
}

/** The same lines as bound portions, one dish per line, fired. */
function portionsBill(lines: RoundLine[], dining?: "takeaway"): Promise<Bill> {
  return inTx(venue, async (tx) => {
    const bill = await seated(tx, dining);
    await addPortionRound(tx, venue.cfg, bill.billId, roundOf(lines), { fire: true });
    return bill;
  });
}

/** The ids of the bill's dish lines named `name`, in line order. */
async function dishesNamed(billId: string, name: string): Promise<string[]> {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.workingOrderId, billId),
          eq(workingOrderLines.name, name),
          isNull(workingOrderLines.parentLineId),
        ),
      )
      .orderBy(asc(workingOrderLines.lineNo)),
  );
  return rows.map((row) => row.id);
}

type Ask = Partial<Omit<AdjustmentArgs, "amount">> & {
  action: AdjustmentAction;
  amount?: string;
};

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
    operatorId: venue.supervisorId,
    ...rest,
    ...(amount === undefined ? {} : { amount: decimal(amount) }),
  };
}

function adjust(billId: string, ask: Ask) {
  return inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...(await argsFor(tx, billId, ask)), admission: testTradingAdmission() },
      venue.venueLocale,
    ),
  );
}

/** Each working line by id, as `name unit-price`: what a recorded id stands for. */
async function describeIds(billId: string): Promise<Map<string, string>> {
  return new Map(
    (await rowsOf(venue, billId)).map((row) => [row.id, `${row.name} ${row.unitPriceGross}`]),
  );
}

function recordsOn(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select()
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId))
      .orderBy(asc(adjustments.createdAt), asc(adjustments.id)),
  );
}

/** The bill's records once the discounts it holds are written, as its invoice writes them. */
async function recordedOn(billId: string) {
  await crystallised(venue, billId);
  return recordsOn(billId);
}

/** The printed receipt's goods, from the first goods row to the rule under them: each row with the
 * adjustment lines indented under it, as one block. */
function goodsBlocks(printed: string[], invoiceNumber: string): string[][] {
  const start = printed.findIndex((line) => line.startsWith(`${invoiceNumber} `)) + 2;
  const rule = printed.findIndex((line, at) => at > start && /^-+$/.test(line));
  const blocks: string[][] = [];
  for (const line of printed.slice(start, rule)) {
    if (line.startsWith(" ") && blocks.length > 0) blocks.at(-1)!.push(line);
    else blocks.push([line]);
  }
  return blocks;
}

const sortedJson = (values: readonly unknown[]) => values.map((v) => JSON.stringify(v)).sort();

/**
 * Everything the request changed that a person or the tax agency sees: the bill's rows' money, the
 * recorded adjustment (ids as what they stand for), the filed rows and VAT, and the receipt. The
 * bill is paid in cash to file it.
 */
async function outcomeOf(billId: string) {
  await crystallised(venue, billId);
  const ids = await describeIds(billId);
  const [record, ...more] = await recordedOn(billId);
  expect(more).toEqual([]);
  const rows = await rowsOf(venue, billId);
  const due = toScale(sumDecimals(rows.map((row) => decimal(row.lineTotal))), 2);
  const result = await paySavedBillInCash(
    { admission: testTradingAdmission(), db: venue.db, backend: venue.backend, clock: venue.clock },
    venue.cfg,
    {
      personId: venue.staffId,
      sessionId: await openTillSession(venue.db, {
        deviceId: venue.cfg.origin.deviceId,
        personId: venue.staffId,
      }),
    },
    billId,
    due,
  );
  const [sale] = await inTx(venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  const filed = await inTx(venue, (tx) =>
    tx
      .select({
        id: saleLines.id,
        name: saleLines.name,
        quantity: saleLines.quantity,
        unit: saleLines.unitPrice,
        base: saleLines.lineTotal,
        gross: saleLines.lineGross,
        listGross: saleLines.listGross,
        listUnit: saleLines.listUnitPriceGross,
        parent: saleLines.parentLineId,
      })
      .from(saleLines)
      .where(eq(saleLines.saleId, sale!.id)),
  );
  const printed = printedLines(
    formatReceipt({
      result,
      issuer: { venueName: "Ajustes SL", nif: "62000003K" },
      receipt: {},
      invoiceLocale: "es-ES",
      printer: { paperWidth: "80mm", resolution: "180dpi" },
    }),
  );
  const blocks = goodsBlocks(printed, result.invoiceNumber);
  return {
    due,
    record: {
      lineId: record!.lineId === null ? null : ids.get(record!.lineId),
      action: record!.action,
      quantity: record!.quantity,
      lineQuantity: record!.lineQuantity,
      reduction: record!.reduction,
      nominalValue: record!.nominalValue,
      beforeAmount: record!.beforeAmount,
      afterAmount: record!.afterAmount,
      stage: record!.stage,
      lineName: record!.lineName,
      lineListUnitPrice: record!.lineListUnitPrice,
      splits: sortedJson(
        (record!.splits ?? []).map(({ from, to }) => ({ from: ids.get(from), to: ids.get(to) })),
      ),
    },
    filed: sortedJson(
      filed.map(({ id, parent, ...row }) => {
        void id;
        const dish = filed.find((other) => other.id === parent);
        return { ...row, under: dish === undefined ? null : `${dish.name} ${dish.unit}` };
      }),
    ),
    total: sale!.total,
    vat: sale!.vatBreakdown,
    // Each extra names its dish by what it shows, not by its position (stated difference 1).
    receiptLines: sortedJson(
      result.lines.map(({ parentLineNo, ...line }) => {
        const dish = parentLineNo == null ? undefined : result.lines[parentLineNo - 1];
        return {
          ...line,
          under: dish === undefined ? null : `${dish.descriptions["es-ES"]} ${dish.gross}`,
        };
      }),
    ),
    billAdjustments: result.billAdjustments ?? null,
    printed: sortedJson(blocks),
    printedTotal: printed.find((line) => line.startsWith("TOTAL")),
    blocks,
  };
}

/**
 * Applies `ask` to the dishes named `target` on both shapes — today's one line, and every portion
 * of the row named in `lineIds` — and answers both outcomes.
 */
async function bothShapes(lines: RoundLine[], target: string, ask: Ask, dining?: "takeaway") {
  const grouped = await groupedBill(lines, dining);
  const portions = await portionsBill(lines, dining);
  const [line] = await dishesNamed(grouped.billId, target);
  const members = await dishesNamed(portions.billId, target);
  await adjust(grouped.billId, { ...ask, lineId: line! });
  await adjust(portions.billId, { ...ask, lineId: members[0]!, lineIds: members });
  return {
    grouped: await outcomeOf(grouped.billId),
    portions: await outcomeOf(portions.billId),
    groupedBill: grouped,
    portionsBill: portions,
  };
}

/** Compare the two outcomes independently of the receipt's row order. */
function expectSameMoney(
  grouped: Awaited<ReturnType<typeof outcomeOf>>,
  portions: Awaited<ReturnType<typeof outcomeOf>>,
) {
  const strip = ({ blocks, ...rest }: typeof grouped) => {
    void blocks;
    return rest;
  };
  expect(strip(portions)).toEqual(strip(grouped));
}

type Outcome = Awaited<ReturnType<typeof outcomeOf>>;

/**
 * As {@link expectSameMoney}, but for the fields `apart` names, each pinned as `[one line's, the
 * row's]`: a row's percentage is worked out on each portion and an amount shared over them, the
 * cents left over to the earlier portion (spec 6.1, 7.1 step 2; plan D10), so the two shapes can
 * differ. Receipt lines are pinned as `[count, gross, adjustments]`.
 */
function expectSameMoneyBut(
  grouped: Outcome,
  portions: Outcome,
  apart: Partial<Record<keyof Outcome, [unknown, unknown]>>,
) {
  const keys = Object.keys(apart) as (keyof Outcome)[];
  const view = (outcome: Outcome, key: keyof Outcome) =>
    key === "receiptLines"
      ? outcome.receiptLines.map((line) => {
          const { quantity, gross, adjustments } = JSON.parse(line) as Record<string, unknown>;
          return [quantity, gross, adjustments ?? []];
        })
      : outcome[key];
  expect(
    Object.fromEntries(keys.map((key) => [key, [view(grouped, key), view(portions, key)]])),
  ).toEqual(apart);
  const rest = (outcome: Outcome) =>
    Object.fromEntries(
      Object.entries(outcome).filter(
        ([key]) => key !== "blocks" && !keys.includes(key as keyof Outcome),
      ),
    );
  expect(rest(portions)).toEqual(rest(grouped));
}

const bread: RoundLine = { name: "Bread" };

describe("A803 portions: a discount or comp on a whole row of identical portions", () => {
  it("A803 portions: 10% off a row of three €3.33 croquettes takes 10% of each portion, filing 3 × €3.00 where one line of three files 2 × €3.00 and 1 × €2.99, and prints one 10% line under the row", async () => {
    // Taken away, so the Croquettes' 21% and the Bread's 10% print two rate letters.
    await takeawayRates(venue, { Croquettes: "21.00" });
    const {
      grouped,
      portions,
      portionsBill: bill,
    } = await bothShapes(
      [{ name: "Croquettes", quantity: "3" }, bread],
      "Croquettes",
      { action: "discount_percent", percentBp: 1000 },
      "takeaway",
    );

    expect(grouped.record.reduction).toBe(100);
    expect(grouped.due).toBe("11.49");
    expectSameMoneyBut(grouped, portions, {
      due: ["11.49", "11.50"],
      record: [
        {
          lineId: "Croquettes 3.00",
          action: "discount_percent",
          quantity: 3000,
          lineQuantity: 3000,
          reduction: 100,
          nominalValue: 999,
          beforeAmount: 999,
          afterAmount: 899,
          stage: "fired",
          lineName: "Croquettes",
          lineListUnitPrice: 333,
          splits: ['{"from":"Croquettes 3.00","to":"Croquettes 2.99"}'],
        },
        {
          lineId: "Croquettes 3.00",
          action: "discount_percent",
          quantity: 3000,
          lineQuantity: 3000,
          reduction: 99,
          nominalValue: 999,
          beforeAmount: 999,
          afterAmount: 900,
          stage: "fired",
          lineName: "Croquettes",
          lineListUnitPrice: 333,
          splits: [],
        },
      ],
      filed: [
        [
          '{"name":"Bread","quantity":1000,"unit":227,"base":227,"gross":250,"listGross":null,"listUnit":null,"under":null}',
          '{"name":"Croquettes","quantity":1000,"unit":247,"base":247,"gross":299,"listGross":333,"listUnit":333,"under":null}',
          '{"name":"Croquettes","quantity":2000,"unit":248,"base":496,"gross":600,"listGross":666,"listUnit":333,"under":null}',
        ],
        [
          '{"name":"Bread","quantity":1000,"unit":227,"base":227,"gross":250,"listGross":null,"listUnit":null,"under":null}',
          '{"name":"Croquettes","quantity":3000,"unit":248,"base":744,"gross":900,"listGross":999,"listUnit":333,"under":null}',
        ],
      ],
      total: [1149, 1150],
      vat: [
        [
          { rate: "21.00", base: "7.43", tax: "1.56" },
          { rate: "10.00", base: "2.27", tax: "0.23" },
        ],
        [
          { rate: "21.00", base: "7.44", tax: "1.56" },
          { rate: "10.00", base: "2.27", tax: "0.23" },
        ],
      ],
      receiptLines: [
        [
          ["1", "2.50", []],
          ["1", "2.99", []],
          ["2", "6.00", [{ kind: "discount", percentBp: 1000, amount: "1.00" }]],
        ],
        [
          ["1", "2.50", []],
          ["3", "9.00", [{ kind: "discount", percentBp: 1000, amount: "0.99" }]],
        ],
      ],
      printed: [
        [
          '["1 × Country bread                   2,50 B"]',
          '["1 × Ham croquettes                  3,33 A"]',
          '["2 × Ham croquettes                  6,66 A","    3,33 € por unidad","  Descuento 10 %                   -1,00 A"]',
        ],
        [
          '["1 × Country bread                   2,50 B"]',
          '["3 × Ham croquettes                  9,99 A","    3,33 € por unidad","  Descuento 10 %                   -0,99 A"]',
        ],
      ],
      printedTotal: ["TOTAL         11,49 €", "TOTAL         11,50 €"],
    });
    // Each portion takes 10% of its own €3.33, €0.33 rounded half up; the Bread keeps its own.
    expect(
      (await rowsOf(venue, bill.billId)).map((row) => [
        row.name,
        row.unitPriceGross,
        row.listUnitPriceGross,
      ]),
    ).toEqual([
      ["Croquettes", "3.00", "3.33"],
      ["Croquettes", "3.00", "3.33"],
      ["Croquettes", "3.00", "3.33"],
      ["Bread", "2.50", null],
    ]);
    // One line's cheaper part is numbered, and printed, after the Bread. Each goods row as its count,
    // its amount before the discount line under it, and its rate's letter: the 21% Croquettes are
    // filed first, so take A, and the 10% Bread B.
    const countAndAmount = (blocks: string[][]) =>
      blocks.map((block) => {
        const words = block[0]!.split(" ");
        return [words[0], words.at(-2), words.at(-1)];
      });
    expect(countAndAmount(grouped.blocks)).toEqual([
      ["2", "6,66", "A"],
      ["1", "2,50", "B"],
      ["1", "3,33", "A"],
    ]);
    expect(countAndAmount(portions.blocks)).toEqual([
      ["3", "9,99", "A"],
      ["1", "2,50", "B"],
    ]);
  });

  it("A803 portions: €1.00 off a row of seven croquettes prices five at €3.19 and two at €3.18, as one line of seven", async () => {
    const { grouped, portions } = await bothShapes(
      [{ name: "Croquettes", quantity: "7" }, bread],
      "Croquettes",
      { action: "discount_amount", amount: "1.00" },
    );

    expect(grouped.record.reduction).toBe(100);
    expect(grouped.due).toBe("24.81");
    expectSameMoneyBut(grouped, portions, {
      record: [
        {
          lineId: "Croquettes 3.19",
          action: "discount_amount",
          quantity: 7000,
          lineQuantity: 7000,
          reduction: 100,
          nominalValue: 2331,
          beforeAmount: 2331,
          afterAmount: 2231,
          stage: "fired",
          lineName: "Croquettes",
          lineListUnitPrice: 333,
          splits: ['{"from":"Croquettes 3.19","to":"Croquettes 3.18"}'],
        },
        {
          lineId: "Croquettes 3.18",
          action: "discount_amount",
          quantity: 7000,
          lineQuantity: 7000,
          reduction: 100,
          nominalValue: 2331,
          beforeAmount: 2331,
          afterAmount: 2231,
          stage: "fired",
          lineName: "Croquettes",
          lineListUnitPrice: 333,
          splits: [],
        },
      ],
      receiptLines: [
        [
          ["1", "2.50", []],
          ["2", "6.36", []],
          ["5", "15.95", [{ kind: "discount", percentBp: 429, amount: "1.00" }]],
        ],
        [
          ["1", "2.50", []],
          ["2", "6.36", [{ kind: "discount", percentBp: 429, amount: "1.00" }]],
          ["5", "15.95", []],
        ],
      ],
      printed: [
        [
          '["1 × Country bread                     2,50"]',
          '["2 × Ham croquettes                    6,66","    3,33 € por unidad"]',
          '["5 × Ham croquettes                   16,65","    3,33 € por unidad","  Descuento 4,29 %                   -1,00"]',
        ],
        [
          '["1 × Country bread                     2,50"]',
          '["2 × Ham croquettes                    6,66","    3,33 € por unidad","  Descuento 4,29 %                   -1,00"]',
          '["5 × Ham croquettes                   16,65","    3,33 € por unidad"]',
        ],
      ],
    });
  });

  it("A803 portions: 10% off a row of three pizzas with two olives each takes €3.60 off €36.00, as one line of three does", async () => {
    const { grouped, portions } = await bothShapes(
      [{ name: "Pizza", quantity: "3", olives: 2 }, bread],
      "Pizza",
      { action: "discount_percent", percentBp: 1000 },
    );

    expect(grouped.record.reduction).toBe(360);
    expectSameMoney(grouped, portions);
  });

  it("A803 portions: €0.02 off a row of two pizzas with two olives each breaks the cent's tie on the pizza, as one line of two does", async () => {
    const { grouped, portions } = await bothShapes(
      [{ name: "Pizza", quantity: "2", olives: 2 }, bread],
      "Pizza",
      { action: "discount_amount", amount: "0.02" },
    );

    expectSameMoney(grouped, portions);
  });

  it("A803 portions: a comp of a row of three croquettes zeroes all three and prints one comp under the row", async () => {
    const {
      grouped,
      portions,
      portionsBill: bill,
    } = await bothShapes([{ name: "Croquettes", quantity: "3" }, bread], "Croquettes", {
      action: "comp",
      reasonId: venue.reasonId.complaint,
    });

    expect(grouped.record.reduction).toBe(999);
    expectSameMoney(grouped, portions);
    expect((await rowsOf(venue, bill.billId)).map((row) => [row.name, row.unitPriceGross])).toEqual(
      [
        ["Croquettes", "0.00"],
        ["Croquettes", "0.00"],
        ["Croquettes", "0.00"],
        ["Bread", "2.50"],
      ],
    );
  });

  it("A803 portions: a comp of a row of two pizzas lowers both olives with the pizzas", async () => {
    const { grouped, portions, groupedBill, portionsBill } = await bothShapes(
      [{ name: "Pizza", quantity: "2", olives: 1 }, bread],
      "Pizza",
      { action: "comp", reasonId: venue.reasonId.complaint },
    );

    expectSameMoney(grouped, portions);
    const groupedExtras = (await takenOn(groupedBill.billId))[0]!.filter((line) =>
      line.startsWith("Olives "),
    );
    const portionExtras = (await takenOn(portionsBill.billId))[0]!.filter((line) =>
      line.startsWith("Olives "),
    );
    expect(groupedExtras).toEqual(["Olives 0.00 off 3.00 of 2.000"]);
    expect(portionExtras).toEqual([
      "Olives 0.00 off 1.50 of 1.000",
      "Olives 0.00 off 1.50 of 1.000",
    ]);
  });
});

/** Files the bill as a full invoice to a business, paid by card, and answers the invoice's lines. */
async function invoiceOf(billId: string) {
  await crystallised(venue, billId);
  const [taxpayerRow] = await inTx(venue, (tx) => tx.select().from(taxpayer));
  try {
    await inTx(venue, (tx) =>
      tx
        .update(taxpayer)
        .set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" })
        .where(eq(taxpayer.id, 1)),
    );
    const [order] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, billId, {
      revision: order!.revision,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "Calle Mayor 2, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    return await inTx(venue, async (tx) => {
      const stored = await readStoredOrder(tx, billId);
      const [payment] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: billId,
          submissionId: randomUUID(),
          fingerprint: `a803-portions-f1-${billId}`,
          kind: "contribution",
          method: "card",
          applied: decimalToCents(sumDecimals(stored.gross.lines.map((line) => line.lineGross))),
          state: "pending",
          requestedBy: venue.supervisorId,
          source: venue.cfg.origin.source,
          deviceId: venue.cfg.origin.deviceId,
        })
        .returning();
      return (
        await completeBillPayment(
          tx,
          { ...venue, admission: testTradingAdmission() },
          venue.cfg,
          payment!.id,
          new Date(),
        )
      ).invoice!.lines;
    });
  } finally {
    await inTx(venue, (tx) =>
      tx
        .update(taxpayer)
        .set({ taxpayerDomicile: taxpayerRow!.taxpayerDomicile })
        .where(eq(taxpayer.id, 1)),
    );
  }
}

/** A full invoice's lines as `[name, quantity, gross, family, entries]`, as a set. */
const invoiceRows = (lines: Awaited<ReturnType<typeof invoiceOf>>) =>
  sortedJson(
    lines.map((line) => [
      line.descriptions["es-ES"],
      line.quantity,
      line.gross,
      line.dishFamily ?? null,
      line.adjustments ?? [],
    ]),
  );

/** Each working line as `[name, unit price, list price]`, in line order. */
const pricesOf = async (billId: string) =>
  (await rowsOf(venue, billId)).map((row) => [
    row.name,
    row.unitPriceGross,
    row.listUnitPriceGross,
  ]);

/** A bill of three portions of a new dish at `price` offering the Pizza's extras, an olive on each,
 * and the dish's name. */
async function threeWithAnOliveAt(price: string): Promise<Bill & { dish: string }> {
  return inTx(venue, async (tx) => {
    const [pizza] = await tx
      .select({ categoryId: products.categoryId })
      .from(products)
      .where(eq(products.name, "Pizza"));
    const dish = `Pizza ${randomUUID()}`;
    const product = await createProduct(tx, {
      categoryId: pizza!.categoryId,
      name: dish,
      pricingUnit: "each",
      unitPrice: price,
    });
    await writeProductModifiers(tx, product.id, [{ kind: "extras", id: venue.pizzaExtras }]);
    const offers = await offerProducts(tx, { zone: "tables" });
    const bill = await seated(tx);
    await addPortionRound(
      tx,
      venue.cfg,
      bill.billId,
      [
        {
          menuItemId: offers.offerFor(product.id),
          quantity: "3",
          extras: [
            { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 1 }] },
          ],
        },
      ],
      { fire: true },
    );
    return { ...bill, dish };
  });
}

describe("A803 portions: a discount on portions takes exactly what was typed (owner, 2026-11-12, R6-4)", () => {
  it("A803 portions: €0.05 off a row of three pizzas with an olive each takes exactly €0.05, where one line of three, which can take only €0.03, is refused (a stated difference)", async () => {
    const lines = [{ name: "Pizza", quantity: "3", olives: 1 }, bread];
    const ask = { action: "discount_amount", amount: "0.05" } as const;
    const grouped = await groupedBill(lines);
    const [line] = await dishesNamed(grouped.billId, "Pizza");
    // A held amount its dish cannot take whole is refused when given (plan PR 7a).
    await refusedWith(grouped.billId, { ...ask, lineId: line! }, "adjustment.exceeds_amount", {
      requested: "0.05",
      available: "0.03",
    });
    const bill = await portionsBill(lines);
    const members = await dishesNamed(bill.billId, "Pizza");
    await adjust(bill.billId, { ...ask, lineId: members[0]!, lineIds: members });
    const portions = await outcomeOf(bill.billId);

    expect(portions.record.reduction).toBe(5);
    expect(portions.due).toBe("33.95");
    // The cent left over falls to the earlier portion (plan D10).
    expect(await pricesOf(bill.billId)).toEqual([
      ["Pizza", "8.98", "9.00"],
      ["Olives", "1.50", null],
      ["Pizza", "8.98", "9.00"],
      ["Olives", "1.50", null],
      ["Pizza", "8.99", "9.00"],
      ["Olives", "1.50", null],
      ["Bread", "2.50", null],
    ]);
  });

  it("A803 portions: €1.00 off a row of three pizzas with an olive each takes exactly €1.00, the olives at one price and one pizza a cent cheaper", async () => {
    const bill = await portionsBill([{ name: "Pizza", quantity: "3", olives: 1 }, bread]);
    const members = await dishesNamed(bill.billId, "Pizza");
    await adjust(bill.billId, {
      action: "discount_amount",
      amount: "1.00",
      lineId: members[0]!,
      lineIds: members,
    });

    expect((await recordedOn(bill.billId))[0]!.reduction).toBe(100);
    // The cent left over falls to the earlier portion (plan D10).
    expect(await pricesOf(bill.billId)).toEqual([
      ["Pizza", "8.71", "9.00"],
      ["Olives", "1.45", "1.50"],
      ["Pizza", "8.72", "9.00"],
      ["Olives", "1.45", "1.50"],
      ["Pizza", "8.72", "9.00"],
      ["Olives", "1.45", "1.50"],
      ["Bread", "2.50", null],
    ]);
  });

  it("A803 portions: €1.00 off the whole bill of three pizzas with an olive each takes exactly €1.00, the olives at one price and one pizza a cent cheaper", async () => {
    const bill = await portionsBill([{ name: "Pizza", quantity: "3", olives: 1 }]);
    await adjust(bill.billId, { action: "discount_amount", amount: "1.00" });
    await crystallised(venue, bill.billId);

    expect((await recordedOn(bill.billId))[0]!.reduction).toBe(100);
    expect(await pricesOf(bill.billId)).toEqual([
      ["Pizza", "8.72", "9.00"],
      ["Olives", "1.45", "1.50"],
      ["Pizza", "8.72", "9.00"],
      ["Olives", "1.45", "1.50"],
      ["Pizza", "8.71", "9.00"],
      ["Olives", "1.45", "1.50"],
    ]);
  });

  // A free dish has nothing to give, so its one-olive portions take the exact share, a cent apart:
  // on a row, the cent left over to the earlier portion (plan D10).
  it.each([
    ["0.01", "row", ["1.49", "1.50", "1.50"]],
    ["0.02", "row", ["1.49", "1.49", "1.50"]],
    ["0.01", "bill", ["1.50", "1.50", "1.49"]],
    ["0.02", "bill", ["1.50", "1.49", "1.49"]],
  ] as const)(
    "A803 portions: €%s off the %s of three free pizzas with a €1.50 olive each takes exactly that off the olives",
    async (amount, on, olives) => {
      const bill = await threeWithAnOliveAt("0.00");
      const members = await dishesNamed(bill.billId, bill.dish);
      await adjust(bill.billId, {
        action: "discount_amount",
        amount,
        ...(on === "row" ? { lineId: members[0]!, lineIds: members } : {}),
      });
      if (on === "bill") await crystallised(venue, bill.billId);

      expect((await recordedOn(bill.billId))[0]!.reduction).toBe(decimalToCents(decimal(amount)));
      expect(await pricesOf(bill.billId)).toEqual(
        olives.flatMap((price) => [
          [bill.dish, "0.00", null],
          // Only the portions a discount took from are stamped, on a row as on the bill.
          ["Olives", price, price !== "1.50" ? "1.50" : null],
        ]),
      );
    },
  );

  it("A803 portions: €0.02 off a row of three €0.01 pizzas with an olive each takes exactly €0.02 off the olives, which the pizzas' one cent each could not make up", async () => {
    const bill = await threeWithAnOliveAt("0.01");
    const members = await dishesNamed(bill.billId, bill.dish);
    await adjust(bill.billId, {
      action: "discount_amount",
      amount: "0.02",
      lineId: members[0]!,
      lineIds: members,
    });

    expect((await recordedOn(bill.billId))[0]!.reduction).toBe(2);
    expect(await pricesOf(bill.billId)).toEqual([
      [bill.dish, "0.01", null],
      ["Olives", "1.49", "1.50"],
      [bill.dish, "0.01", null],
      ["Olives", "1.49", "1.50"],
      [bill.dish, "0.01", null],
      ["Olives", "1.50", null],
    ]);
  });

  it("A803 portions: €0.03 off one pizza with two olives, named without a row, takes exactly €0.03 off the pizza", async () => {
    const bill = await portionsBill([{ name: "Pizza", olives: 2 }]);
    const [pizza] = await dishesNamed(bill.billId, "Pizza");
    await adjust(bill.billId, { action: "discount_amount", amount: "0.03", lineId: pizza! });

    expect((await recordedOn(bill.billId))[0]!.reduction).toBe(3);
    expect(await pricesOf(bill.billId)).toEqual([
      ["Pizza", "8.97", "9.00"],
      ["Olives", "1.50", null],
    ]);
  });

  it.each(["line", "bill"])(
    "A803 portions: €0.03 off the %s of one pizza whose olives are one line of two takes exactly €0.03 off the pizza",
    async (on) => {
      const bill = await groupedBill([{ name: "Pizza", olives: 2 }]);
      const [pizza] = await dishesNamed(bill.billId, "Pizza");
      await adjust(bill.billId, {
        action: "discount_amount",
        amount: "0.03",
        ...(on === "line" ? { lineId: pizza! } : {}),
      });
      if (on === "bill") await crystallised(venue, bill.billId);

      expect((await recordedOn(bill.billId))[0]!.reduction).toBe(3);
      expect(await pricesOf(bill.billId)).toEqual([
        ["Pizza", "8.97", "9.00"],
        ["Olives", "1.50", null],
      ]);
    },
  );

  const plain: RoundLine[] = [{ name: "Pizza", quantity: "3" }];
  const olive: RoundLine[] = [{ name: "Pizza", quantity: "3", olives: 1 }];
  // On the bill, 1.5% of €27.00 is €0.405, rounded to €0.41, and 1% of €31.50 is €0.315, rounded to
  // €0.32. A row's percentage is worked out on each portion (spec 6.1, 7.1 step 2): 1.5% of €9.00
  // is €0.135, rounded to €0.14, three times; 1% of €10.50 is €0.105, rounded to €0.11, three times.
  it.each([
    ["1.5% off the row of three plain pizzas takes €0.42", "row", plain, 150, 42],
    ["1.5% off the bill of three plain pizzas takes €0.41", "bill", plain, 150, 41],
    ["1% off the row of three pizzas with an olive each takes €0.33", "row", olive, 100, 33],
    ["1% off the bill of three pizzas with an olive each takes €0.32", "bill", olive, 100, 32],
  ] satisfies [string, string, RoundLine[], number, number][])(
    "A803 portions: %s, the percentage rounded to the cent, exactly with extras as without",
    async (_what, on, lines, percentBp, taken) => {
      const bill = await portionsBill(lines);
      const members = await dishesNamed(bill.billId, "Pizza");
      await adjust(bill.billId, {
        action: "discount_percent",
        percentBp,
        ...(on === "row" ? { lineId: members[0]!, lineIds: members } : {}),
      });
      if (on === "bill") await crystallised(venue, bill.billId);

      expect((await recordedOn(bill.billId))[0]!.reduction).toBe(taken);
    },
  );
});

describe("A803 portions: part of a row, and a row's extras", () => {
  it("A803 portions: 10% off 1 of a row of three takes the last portion, keeps the other two at €3.33, and records it on the portion taken, as one line records it on the part split off", async () => {
    const lines = [{ name: "Croquettes", quantity: "3" }, bread];
    const ask = { ...tenOff, quantity: "1" };
    const { grouped, portions, portionsBill: bill } = await bothShapes(lines, "Croquettes", ask);

    // The part is split off one line when the discount is given, and held there (plan PR 7c).
    expect(grouped.record).toMatchObject({ reduction: 33, quantity: 1000, lineQuantity: 1000 });
    expectSameMoney(grouped, portions);
    expect(await pricesOf(bill.billId)).toEqual([
      ["Croquettes", "3.33", null],
      ["Croquettes", "3.33", null],
      ["Croquettes", "3.00", "3.33"],
      ["Bread", "2.50", null],
    ]);
    const members = await dishesNamed(bill.billId, "Croquettes");
    expect(await recordedOn(bill.billId)).toMatchObject([
      { lineId: members[2], splits: [{ from: members[0], to: members[2] }] },
    ]);

    // A full invoice places the entry under the portion taken and marks the family, as today.
    const groupedF1 = await groupedBill(lines);
    const portionsF1 = await portionsBill(lines);
    const [line] = await dishesNamed(groupedF1.billId, "Croquettes");
    const row = await dishesNamed(portionsF1.billId, "Croquettes");
    await adjust(groupedF1.billId, { ...ask, lineId: line! });
    await adjust(portionsF1.billId, { ...ask, lineId: row[0]!, lineIds: row });
    const today = await invoiceOf(groupedF1.billId);
    expect(today.some((one) => one.dishFamily === 0)).toBe(true);
    expect(invoiceRows(await invoiceOf(portionsF1.billId))).toEqual(invoiceRows(today));
  });

  it("A803 portions: 10% off 2 of a row of three croquettes prices each €3.00, 10% of each portion, where one line prices them €3.00 and €2.99 with a second-price split", async () => {
    const {
      grouped,
      portions,
      portionsBill: bill,
    } = await bothShapes([{ name: "Croquettes", quantity: "3" }, bread], "Croquettes", {
      ...tenOff,
      quantity: "2",
    });

    expectSameMoneyBut(grouped, portions, {
      due: ["11.82", "11.83"],
      record: [
        {
          lineId: "Croquettes 3.00",
          action: "discount_percent",
          quantity: 2000,
          lineQuantity: 2000,
          reduction: 67,
          nominalValue: 666,
          beforeAmount: 666,
          afterAmount: 599,
          stage: "fired",
          lineName: "Croquettes",
          lineListUnitPrice: 333,
          splits: [
            '{"from":"Croquettes 3.00","to":"Croquettes 2.99"}',
            '{"from":"Croquettes 3.33","to":"Croquettes 3.00"}',
          ],
        },
        {
          lineId: "Croquettes 3.00",
          action: "discount_percent",
          quantity: 2000,
          lineQuantity: 2000,
          reduction: 66,
          nominalValue: 666,
          beforeAmount: 666,
          afterAmount: 600,
          stage: "fired",
          lineName: "Croquettes",
          lineListUnitPrice: 333,
          splits: ['{"from":"Croquettes 3.33","to":"Croquettes 3.00"}'],
        },
      ],
      filed: [
        [
          '{"name":"Bread","quantity":1000,"unit":227,"base":227,"gross":250,"listGross":null,"listUnit":null,"under":null}',
          '{"name":"Croquettes","quantity":1000,"unit":272,"base":272,"gross":299,"listGross":333,"listUnit":333,"under":null}',
          '{"name":"Croquettes","quantity":1000,"unit":273,"base":273,"gross":300,"listGross":333,"listUnit":333,"under":null}',
          '{"name":"Croquettes","quantity":1000,"unit":303,"base":303,"gross":333,"listGross":null,"listUnit":null,"under":null}',
        ],
        [
          '{"name":"Bread","quantity":1000,"unit":227,"base":227,"gross":250,"listGross":null,"listUnit":null,"under":null}',
          '{"name":"Croquettes","quantity":1000,"unit":303,"base":303,"gross":333,"listGross":null,"listUnit":null,"under":null}',
          '{"name":"Croquettes","quantity":2000,"unit":273,"base":545,"gross":600,"listGross":666,"listUnit":333,"under":null}',
        ],
      ],
      total: [1182, 1183],
      vat: [
        [{ rate: "10.00", base: "10.75", tax: "1.07" }],
        [{ rate: "10.00", base: "10.75", tax: "1.08" }],
      ],
      receiptLines: [
        [
          ["1", "2.50", []],
          ["1", "2.99", []],
          ["1", "3.00", [{ kind: "discount", percentBp: 1000, amount: "0.67" }]],
          ["1", "3.33", []],
        ],
        [
          ["1", "2.50", []],
          ["1", "3.33", []],
          ["2", "6.00", [{ kind: "discount", percentBp: 1000, amount: "0.66" }]],
        ],
      ],
      printed: [
        [
          '["1 × Country bread                     2,50"]',
          '["1 × Ham croquettes                    3,33","  Descuento 10 %                     -0,67"]',
          '["1 × Ham croquettes                    3,33"]',
          '["1 × Ham croquettes                    3,33"]',
        ],
        [
          '["1 × Country bread                     2,50"]',
          '["1 × Ham croquettes                    3,33"]',
          '["2 × Ham croquettes                    6,66","    3,33 € por unidad","  Descuento 10 %                     -0,66"]',
        ],
      ],
      printedTotal: ["TOTAL         11,82 €", "TOTAL         11,83 €"],
    });
    // The part is split off one line when given; its record names the second price's split and the
    // split the give made, as the row's names the portion it was taken from.
    expect(grouped.record.splits).toHaveLength(2);
    const members = await dishesNamed(bill.billId, "Croquettes");
    expect((await pricesOf(bill.billId)).map(([, unit]) => unit)).toEqual([
      "3.33",
      "3.00",
      "3.00",
      "2.50",
    ]);
    const [record, ...more] = await recordedOn(bill.billId);
    expect(more).toEqual([]);
    expect({ lineId: record!.lineId, splits: record!.splits ?? [] }).toEqual({
      lineId: members[1],
      splits: [{ from: members[0], to: members[1] }],
    });
  });

  it("A803 portions: €0.01 off 2 of a row of three breads files the full-price bread taken with the one not taken, as one row (a stated difference from today's three rows)", async () => {
    const { grouped, portions } = await bothShapes([{ name: "Bread", quantity: "3" }], "Bread", {
      action: "discount_amount",
      amount: "0.01",
      quantity: "2",
    });
    // Each filed row as [quantity, base, gross], in thousandths and cents.
    const shape = (filed: string[]) =>
      filed
        .map((row) => {
          const { quantity, base, gross } = JSON.parse(row) as Record<string, number>;
          return [quantity, base, gross];
        })
        .sort((x, y) => x[0]! - y[0]! || x[2]! - y[2]!);

    expect(portions.total).toBe(grouped.total);
    // The cent is shared over the two portions, all of it to the earlier one (plan D10), so the
    // record names that portion alone; one line records the part split off, with its split.
    const taken = ({
      lineId,
      quantity,
      lineQuantity,
      nominalValue,
      beforeAmount,
      afterAmount,
      splits,
    }: Outcome["record"]) => ({
      lineId,
      quantity,
      lineQuantity,
      nominalValue,
      beforeAmount,
      afterAmount,
      splits,
    });
    expect({ ...portions.record, ...taken(grouped.record) }).toEqual(grouped.record);
    expect(taken(grouped.record)).toEqual({
      lineId: "Bread 2.50",
      quantity: 2000,
      lineQuantity: 2000,
      nominalValue: 500,
      beforeAmount: 500,
      afterAmount: 499,
      splits: [
        '{"from":"Bread 2.50","to":"Bread 2.49"}',
        '{"from":"Bread 2.50","to":"Bread 2.50"}',
      ],
    });
    expect(taken(portions.record)).toEqual({
      lineId: "Bread 2.49",
      quantity: 1000,
      lineQuantity: 1000,
      nominalValue: 250,
      beforeAmount: 250,
      afterAmount: 249,
      splits: ['{"from":"Bread 2.50","to":"Bread 2.49"}'],
    });
    expect(shape(grouped.filed)).toEqual([
      [1000, 226, 249],
      [1000, 227, 250],
      [1000, 227, 250],
    ]);
    expect(shape(portions.filed)).toEqual([
      [1000, 226, 249],
      [2000, 455, 500],
    ]);
  });

  it("A803 portions: a comp of 1 of a row of two pizzas with an olive each takes the last pizza and its olive, with a split for each", async () => {
    const {
      grouped,
      portions,
      portionsBill: bill,
    } = await bothShapes([{ name: "Pizza", quantity: "2", olives: 1 }, bread], "Pizza", {
      action: "comp",
      reasonId: venue.reasonId.complaint,
      quantity: "1",
    });

    expect(grouped.record).toMatchObject({ reduction: 1050, quantity: 1000, lineQuantity: 1000 });
    expectSameMoney(grouped, portions);
    expect(await pricesOf(bill.billId)).toEqual([
      ["Pizza", "9.00", null],
      ["Olives", "1.50", null],
      ["Pizza", "0.00", "9.00"],
      ["Olives", "0.00", "1.50"],
      ["Bread", "2.50", null],
    ]);
    const ids = (await rowsOf(venue, bill.billId)).map((row) => row.id);
    expect(await recordedOn(bill.billId)).toMatchObject([
      {
        lineId: ids[2],
        splits: [
          { from: ids[0], to: ids[2] },
          { from: ids[1], to: ids[3] },
        ],
      },
    ]);
  });

  /** The olives of the bill's pizzas: today's one line, or every portion's, in line order. */
  const olivesOf = async (billId: string) =>
    (await rowsOf(venue, billId)).filter((row) => row.name === "Olives").map((row) => row.id);

  it("A803 portions: the olives of a row of two pizzas, named together, are refused an amount they cannot take whole, which one olives line takes a cent an olive (a stated difference)", async () => {
    const lines = [{ name: "Pizza", quantity: "2", olives: 2 }, bread];
    const grouped = await groupedBill(lines);
    const portions = await portionsBill(lines);
    const [line] = await olivesOf(grouped.billId);
    const members = await olivesOf(portions.billId);
    expect(members).toHaveLength(2);
    const ask = { action: "discount_amount", amount: "0.03" } as const;
    await adjust(grouped.billId, { ...ask, lineId: line! });
    await crystallised(venue, grouped.billId);

    const today = await outcomeOf(grouped.billId);
    // Today's olives line takes a whole cent off each olive.
    expect(today.record).toMatchObject({ reduction: 4, lineQuantity: 4000 });
    // Shared over the two olives lines, 0.02 and 0.01, the second cannot come off two olives whole.
    await refusedWith(
      portions.billId,
      { ...ask, lineId: members[1]!, lineIds: members },
      "adjustment.exceeds_amount",
      { requested: "0.03", available: "0.02" },
    );
  });

  it("A803 portions: part of a row takes the last portion not already cancelled", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    const members = await dishesNamed(billId, "Croquettes");
    await inTx(venue, (tx) =>
      tx.insert(lineServiceCancellations).values({
        lineId: members[2]!,
        quantity: 1000,
        cancelledAt: new Date().toISOString(),
        wasStarted: true,
        actorId: venue.staffId,
      }),
    );

    await adjust(billId, { ...tenOff, lineId: members[0]!, lineIds: members, quantity: "1" });
    await crystallised(venue, billId);

    expect((await pricesOf(billId)).map(([, unit]) => unit)).toEqual(["3.33", "3.00", "3.33"]);
  });

  it("A803 portions: part of a row larger than its portions not already cancelled is refused adjustment.quantity_invalid, changing nothing", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    const members = await dishesNamed(billId, "Croquettes");
    await inTx(venue, (tx) =>
      tx.insert(lineServiceCancellations).values(
        members.slice(1).map((lineId) => ({
          lineId,
          quantity: 1000,
          cancelledAt: new Date().toISOString(),
          wasStarted: true,
          actorId: venue.staffId,
        })),
      ),
    );

    await refusedWith(
      billId,
      { ...tenOff, lineId: members[0]!, lineIds: members, quantity: "2" },
      "adjustment.quantity_invalid",
      { workingOrderId: billId, lineNo: 1, quantity: "2.000" },
    );
  });

  it("A803 portions: half a portion of a row is refused adjustment.quantity_invalid", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    const members = await dishesNamed(billId, "Croquettes");

    await refusedWith(
      billId,
      { ...tenOff, lineId: members[0]!, lineIds: members, quantity: "1.5" },
      "adjustment.quantity_invalid",
    );
  });

  it("A803 portions: part of a row's olives is refused adjustment.quantity_invalid, changing nothing", async () => {
    const { billId } = await portionsBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const members = await olivesOf(billId);

    await refusedWith(
      billId,
      { ...tenOff, lineId: members[0]!, lineIds: members, quantity: "1" },
      "adjustment.quantity_invalid",
    );
  });
});

/** Everything an adjustment could change on a bill, to show that a refused one changed nothing. */
async function stateOf(billId: string) {
  const state = await inTx(venue, async (tx) => {
    const [order] = await tx
      .select({ revision: workingOrders.revision, party: parties.revision })
      .from(workingOrders)
      .innerJoin(parties, eq(parties.id, workingOrders.partyId))
      .where(eq(workingOrders.id, billId));
    return { order };
  });
  return {
    ...state,
    recorded: await recordsOn(billId),
    held: await inTx(venue, (tx) => discountRowsHeldOn(tx, billId)),
    rows: await rowsOf(venue, billId),
  };
}

/** `ask` is refused with `code` (and `params`, when given), changing nothing. */
async function refusedWith(billId: string, ask: Ask, code: string, params?: object) {
  const before = await stateOf(billId);
  await expect(adjust(billId, ask)).rejects.toMatchObject({
    code,
    ...(params === undefined ? {} : { params }),
  });
  expect(await stateOf(billId)).toEqual(before);
}

/** What refused `ask`, or null when it went through. */
async function refusalOf(billId: string, ask: Ask): Promise<unknown> {
  try {
    await adjust(billId, ask);
    return null;
  } catch (error) {
    return { code: (error as { code?: string }).code };
  }
}

const tenOff = { action: "discount_percent", percentBp: 1000 } as const;
const fieldLineIds = { field: "lineIds" };

describe("A803 portions: refusing a row the till could not have drawn", () => {
  it("A803 portions: portions of two different rows, one already discounted, are refused management.request_invalid on lineIds", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "2" }]);
    const [first, second] = await dishesNamed(billId, "Croquettes");
    await adjust(billId, { ...tenOff, lineId: first! });

    await refusedWith(
      billId,
      { ...tenOff, lineId: first!, lineIds: [first!, second!] },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  it("A803 portions: a line not on the bill is refused the same way", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "2" }]);
    const [first] = await dishesNamed(billId, "Croquettes");

    await refusedWith(
      billId,
      { ...tenOff, lineId: first!, lineIds: [first!, randomUUID()] },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  it("A803 portions: two measured portions are refused the same way", async () => {
    const { billId } = await portionsBill([
      { name: "Ham", quantity: "0.250" },
      { name: "Ham", quantity: "0.250" },
    ]);
    const hams = await dishesNamed(billId, "Ham");
    expect(hams).toHaveLength(2);

    await refusedWith(
      billId,
      { ...tenOff, lineId: hams[0]!, lineIds: hams },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  it("A803 portions: one id twice is refused the same way", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "2" }]);
    const [first] = await dishesNamed(billId, "Croquettes");

    await refusedWith(
      billId,
      { ...tenOff, lineId: first!, lineIds: [first!, first!] },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  it("A803 portions: an extra named among a row's dishes is refused the same way", async () => {
    const { billId } = await portionsBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const [first] = await dishesNamed(billId, "Pizza");
    const olives = (await rowsOf(venue, billId)).find((row) => row.parentLineId === first)!;

    await refusedWith(
      billId,
      { ...tenOff, lineId: first!, lineIds: [first!, olives.id] },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  it("A803 portions: two croquette rows from two rounds, one with a kitchen note, are refused the same way", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "2" }]);
    await inTx(venue, (tx) =>
      addPortionRound(tx, venue.cfg, billId, [
        { ...roundOf([{ name: "Croquettes", quantity: "2" }])[0]!, note: "no salt" },
      ]),
    );
    const croquetteLineIds = await dishesNamed(billId, "Croquettes");
    expect(croquetteLineIds).toHaveLength(4);

    await refusedWith(
      billId,
      { ...tenOff, lineId: croquetteLineIds[0]!, lineIds: croquetteLineIds },
      "management.request_invalid",
      fieldLineIds,
    );
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ note: null })
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
    await adjust(billId, { ...tenOff, lineId: croquetteLineIds[0]!, lineIds: croquetteLineIds });
    expect((await recordedOn(billId)).map((row) => row.action)).toEqual(["discount_percent"]);
  });

  it("A803 portions: two croquette rows from two rounds, one in a course, are refused the same way", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "2" }]);
    await inTx(venue, async (tx) => {
      const course = await createCourse(tx, { name: "Starters", displayOrder: 90 });
      await addPortionRound(tx, venue.cfg, billId, [
        { ...roundOf([{ name: "Croquettes", quantity: "2" }])[0]!, courseId: course.id },
      ]);
    });
    const croquetteLineIds = await dishesNamed(billId, "Croquettes");
    expect(croquetteLineIds).toHaveLength(4);

    await refusedWith(
      billId,
      { ...tenOff, lineId: croquetteLineIds[0]!, lineIds: croquetteLineIds },
      "management.request_invalid",
      fieldLineIds,
    );
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ courseId: null })
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
    await adjust(billId, { ...tenOff, lineId: croquetteLineIds[0]!, lineIds: croquetteLineIds });
    expect((await recordedOn(billId)).map((row) => row.action)).toEqual(["discount_percent"]);
  });

  it.each([
    ["eaten in", undefined],
    ["taken away", "takeaway"],
  ] as const)(
    "%s, two croquette rows from two rounds with no note or course between them adjust as one row",
    async (_dining, dining) => {
      const { billId } = await portionsBill([{ name: "Croquettes", quantity: "2" }], dining);
      await inTx(venue, (tx) =>
        addPortionRound(tx, venue.cfg, billId, roundOf([{ name: "Croquettes", quantity: "2" }])),
      );
      const croquetteLineIds = await dishesNamed(billId, "Croquettes");
      expect(croquetteLineIds).toHaveLength(4);

      await adjust(billId, { ...tenOff, lineId: croquetteLineIds[0]!, lineIds: croquetteLineIds });
      expect((await recordedOn(billId)).map((row) => row.action)).toEqual(["discount_percent"]);
    },
  );

  it("A803 portions: two identical unbound one-unit lines named together are refused the same way", async () => {
    const { billId } = await groupedBill([{ name: "Burger" }, { name: "Burger" }]);
    const burgers = await dishesNamed(billId, "Burger");
    expect(burgers).toHaveLength(2);

    await refusedWith(
      billId,
      { ...tenOff, lineId: burgers[0]!, lineIds: burgers },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  it("A803 portions: more of a row than it holds is refused adjustment.quantity_invalid", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    const members = await dishesNamed(billId, "Croquettes");

    await refusedWith(
      billId,
      { ...tenOff, lineId: members[0]!, lineIds: members, quantity: "4" },
      "adjustment.quantity_invalid",
    );
  });

  it("A803 portions: olives of two different rows' pizzas named together are refused management.request_invalid on lineIds", async () => {
    const { billId } = await portionsBill([{ name: "Pizza", olives: 1 }]);
    await inTx(venue, (tx) =>
      addPortionRound(tx, venue.cfg, billId, [
        { ...roundOf([{ name: "Pizza", olives: 1 }])[0]!, note: "well done" },
      ]),
    );
    const olives = (await rowsOf(venue, billId))
      .filter((row) => row.parentLineId !== null)
      .map((row) => row.id);
    expect(olives).toHaveLength(2);

    await refusedWith(
      billId,
      { ...tenOff, lineId: olives[0]!, lineIds: olives },
      "management.request_invalid",
      fieldLineIds,
    );
  });

  describe("A803 portions: a row's pizzas each holding olives and capers", () => {
    /** A row of two pizzas, each with its olive and, copied from it, a second extra named Capers;
     * answers each pizza's `[olives, capers]` ids. */
    async function twoExtras(billId: string): Promise<string[][]> {
      return inTx(venue, async (tx) => {
        const rows = await tx
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId))
          .orderBy(workingOrderLines.lineNo);
        let lineNo = Math.max(...rows.map((row) => row.lineNo));
        const olives = rows.filter((row) => row.parentLineId !== null);
        const pairs: string[][] = [];
        for (const olive of olives) {
          const capers = { ...olive, id: randomUUID(), lineNo: ++lineNo, name: "Capers" };
          await tx.insert(workingOrderLines).values(capers);
          pairs.push([olive.id, capers.id]);
        }
        return pairs;
      });
    }

    it("A803 portions: two extras of one pizza named together are refused management.request_invalid on lineIds", async () => {
      const { billId } = await portionsBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
      const [[olives, capers]] = await twoExtras(billId);
      // The control: the capers of both pizzas are a row's extras.
      const control = await portionsBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
      const [[, first], [, second]] = await twoExtras(control.billId);
      expect(
        await refusalOf(control.billId, { ...tenOff, lineId: first!, lineIds: [first!, second!] }),
      ).toBeNull();

      await refusedWith(
        billId,
        { ...tenOff, lineId: olives!, lineIds: [olives!, capers!] },
        "management.request_invalid",
        fieldLineIds,
      );
    });

    it("A803 portions: the olives of one pizza and the capers of the other are refused the same way", async () => {
      const { billId } = await portionsBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
      const [[olives], [, capers]] = await twoExtras(billId);

      await refusedWith(
        billId,
        { ...tenOff, lineId: olives!, lineIds: [olives!, capers!] },
        "management.request_invalid",
        fieldLineIds,
      );
    });
  });
});

describe("A803 portions: a replayed row request", () => {
  it("A803 portions: a replayed request with the same submission id records one adjustment", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    const members = await dishesNamed(billId, "Croquettes");
    const args = await inTx(venue, (tx) =>
      argsFor(tx, billId, { ...tenOff, lineId: members[0]!, lineIds: members }),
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
    // 10% of each €3.33 portion, €0.33 rounded half up (spec 6.1, 7.1 step 2).
    expect(await recordedOn(billId)).toMatchObject([{ reduction: 99, lineQuantity: 3000 }]);
  });
});

describe("A803 portions: the adjustment routes name a row", () => {
  async function post(billId: string, body: Record<string, unknown>, path = "") {
    const [order] = await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    return send(
      venue.app,
      venue.cookie.supervisor,
      "POST",
      `/api/working-orders/${billId}/adjustments${path}`,
      {
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        reasonId: venue.reasonId.house,
        note: null,
        ...body,
      },
    );
  }

  it("A803 portions: 10% off a row through the route takes €0.99 off the three, 10% of each portion, and its preview names the row's first portion", async () => {
    const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    const members = await dishesNamed(billId, "Croquettes");
    const body = { ...tenOff, lineId: members[1], lineIds: [members[1], members[0], members[2]] };

    const preview = await post(billId, body, "/preview");
    expect(preview.status, JSON.stringify(preview.json)).toBe(200);
    expect(preview.json).toMatchObject({
      reduction: "0.99",
      billTotal: { before: "9.99", after: "9.00" },
      lines: [
        {
          lineId: members[0],
          lineNo: 1,
          reduction: "0.99",
          rows: [{ quantity: "3.000", unitGross: "3.00" }],
        },
      ],
    });
    expect((preview.json as { lines: unknown[] }).lines).toHaveLength(1);
    const applied = await post(billId, body);
    expect(applied.status, JSON.stringify(applied.json)).toBe(200);
    expect(await recordedOn(billId)).toMatchObject([
      { lineId: members[0], reduction: 99, quantity: 3000, lineQuantity: 3000 },
    ]);
  });

  it.each([
    ["not a list", () => "x"],
    ["one line", (ids: string[]) => [ids[0]]],
    ["a line that is not an id", (ids: string[]) => [ids[0], "nope"]],
    ["without the line named", (ids: string[]) => [ids[1], ids[2]]],
    ["one line twice", (ids: string[]) => [ids[0], ids[0]]],
  ])(
    "A803 portions: lineIds %s is refused management.request_invalid on lineIds",
    async (_, of) => {
      const { billId } = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
      const members = await dishesNamed(billId, "Croquettes");

      const answer = await post(billId, { ...tenOff, lineId: members[0], lineIds: of(members) });

      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "lineIds" },
      });
      expect(await recordedOn(billId)).toEqual([]);
    },
  );
});

/** What a request names: one line, or a till row's lines with the first among them. */
type Target = { lineId: string; lineIds?: string[] };

const rowOf = (ids: readonly string[]): Target =>
  ids.length === 1 ? { lineId: ids[0]! } : { lineId: ids[0]!, lineIds: [...ids] };

/** Crew meal (50% an item) at `percentBp`, by a manager, who is never asked, so a history never
 * stops; the ask a case judges is a member of staff's. */
const crew = (target: Target, quantity?: string, percentBp = 5000): Ask => ({
  ...target,
  action: "discount_percent",
  percentBp,
  reasonId: venue.reasonId.staffMeal,
  operatorId: venue.managerId,
  ...(quantity === undefined ? {} : { quantity }),
});

/** Whether staff asking `ask` would need approval, leaving the bill as it was. */
async function asked(billId: string, ask: Ask) {
  const preview = await inTx(venue, async (tx) =>
    previewAdjustment(
      tx,
      venue.cfg,
      await argsFor(tx, billId, { ...ask, operatorId: venue.staffId }),
      venue.venueLocale,
    ),
  );
  return preview.needsApproval;
}

const ASKS = {
  by: "limit",
  permission: "adjustment.approve",
  limit: { kind: "reason", amount: null, percentBp: 5000 },
};

/** Marks `quantity` of the line served, as the till's serve does. */
function serve(billId: string, lineId: string, quantity = "1.000") {
  return inTx(venue, async (tx) => {
    const party = await partyRevisionOfOrder(tx, billId);
    return markServed(tx, venue.cfg, party!.id, [{ lineId, quantity }], {
      submissionId: randomUUID(),
      expectedPartyRevision: party!.revision,
      operatorId: venue.staffId,
    });
  });
}

const burgers = (quantity: string): RoundLine[] => [{ name: "Burger", quantity }, bread];

describe("A803 portions: the lines a comp or discount covered", () => {
  it("A803 portions: a whole row records its portions, a part the portions taken, a row's olives the olives named, and one portion itself", async () => {
    const { billId } = await portionsBill([
      { name: "Croquettes", quantity: "3" },
      { name: "Pizza", quantity: "2", olives: 1 },
      { name: "Burger", quantity: "2" },
    ]);
    const croquetteLineIds = await dishesNamed(billId, "Croquettes");
    const olives = (await rowsOf(venue, billId))
      .filter((row) => row.name === "Olives")
      .map((row) => row.id);
    const burger = await dishesNamed(billId, "Burger");
    await adjust(billId, { ...tenOff, ...rowOf(croquetteLineIds), quantity: "2" });
    await adjust(billId, { ...tenOff, ...rowOf(olives) });
    await adjust(billId, { ...tenOff, lineId: burger[0]! });
    await adjust(billId, { ...tenOff, ...rowOf([croquetteLineIds[0]!]) });

    const records = await recordedOn(billId);
    const rows = await inTx(venue, (tx) => tx.select().from(adjustmentLines));
    const covered = records.map((record) =>
      rows
        .filter((row) => row.adjustmentId === record.id)
        .map((row) => row.lineId)
        .sort(),
    );
    // Written together at the invoice, the records' order is the working-out's, not the giving's.
    expect(sortedJson(covered)).toEqual(
      sortedJson([
        [croquetteLineIds[1]!, croquetteLineIds[2]!].sort(),
        [...olives].sort(),
        [burger[0]!],
        [croquetteLineIds[0]!],
      ]),
    );
  });

  it("A803 portions: a discount of the whole bill, and one on an unbound line, record what they took off each line", async () => {
    const portions = await portionsBill([{ name: "Croquettes", quantity: "3" }]);
    await adjust(portions.billId, tenOff);
    await crystallised(venue, portions.billId);
    const grouped = await groupedBill([{ name: "Croquettes", quantity: "3" }]);
    const [line] = await dishesNamed(grouped.billId, "Croquettes");
    await adjust(grouped.billId, { ...tenOff, lineId: line!, quantity: "1" });

    expect(await takenOn(portions.billId)).toEqual([
      [
        "Croquettes 2.99 off 0.34 of 1.000",
        "Croquettes 3.00 off 0.33 of 1.000",
        "Croquettes 3.00 off 0.33 of 1.000",
      ],
    ]);
    expect(await takenOn(grouped.billId)).toEqual([["Croquettes 3.00 off 0.33 of 1.000"]]);
  });
});

/** What each of the bill's comps and discounts took off each line, as `name unit-price off amount
 * of quantity`, in record order; and, unless `copied` (a copy carries its original's rows), that
 * each record's rows, each prorated by the quantity its line holds now, add up to its reduction.
 * The sum cannot see a row's amount and quantity scaled alike; the strings do. */
async function takenOn(billId: string, copied = false): Promise<string[][]> {
  const records = await recordedOn(billId);
  const ids = await describeIds(billId);
  const quantityNow = new Map(
    (await rowsOf(venue, billId)).map((row) => [row.id, Number(row.quantity) * 1000]),
  );
  const rows = await inTx(venue, (tx) => tx.select().from(adjustmentLines));
  return records.map((record) => {
    const own = rows.filter((row) => row.adjustmentId === record.id);
    if (!copied)
      expect(
        own.reduce(
          (sum, row) => sum + (row.reduction * (quantityNow.get(row.lineId) ?? 0)) / row.quantity,
          0,
        ),
      ).toBeCloseTo(record.reduction, 6);
    return own
      .map(
        (row) =>
          `${ids.get(row.lineId) ?? row.lineId} off ${centsToDecimal(row.reduction)} of ${thousandthsToDecimal(row.quantity)}`,
      )
      .sort();
  });
}

describe("A803 portions: what each comp or discount took off each line (plan D37)", () => {
  it("A803 portions: 10% off a pizza with olives records what it took off the pizza and off the olives, with each line's quantity", async () => {
    const { billId } = await portionsBill([{ name: "Pizza", quantity: "1", olives: 2 }]);
    const [pizzaLine] = await dishesNamed(billId, "Pizza");
    await adjust(billId, { ...tenOff, lineId: pizzaLine! });

    expect(await takenOn(billId)).toEqual([
      ["Olives 1.35 off 0.30 of 2.000", "Pizza 8.10 off 0.90 of 1.000"],
    ]);
  });

  it("A803 portions: a whole-bill discount records its share on every line it changed", async () => {
    const { billId } = await portionsBill([{ name: "Burger", quantity: "2" }, bread]);
    await adjust(billId, tenOff);
    await crystallised(venue, billId);

    expect(await takenOn(billId)).toEqual([
      [
        "Bread 2.25 off 0.25 of 1.000",
        "Burger 10.80 off 1.20 of 1.000",
        "Burger 10.80 off 1.20 of 1.000",
      ],
    ]);
  });

  it("A803 portions: a whole-bill discount that leaves an unbound line beside bound portions at two prices records a row on each line it leaves", async () => {
    const billId = await inTx(venue, async (tx) => {
      const bill = await seated(tx);
      await addPortionRound(tx, venue.cfg, bill.billId, roundOf([{ name: "Burger" }]), {
        fire: true,
      });
      const round = await priceTabRound(
        tx,
        venue.cfg,
        bill.billId,
        roundOf([{ name: "Croquettes", quantity: "3" }]),
        "checked",
      );
      await insertTabRound(tx, venue.cfg, round, round.rows);
      await bumpRevision(tx, [bill.billId]);
      return bill.billId;
    });
    await adjust(billId, tenOff);
    await crystallised(venue, billId);

    expect(await dishesNamed(billId, "Croquettes")).toHaveLength(2);
    expect(await takenOn(billId)).toEqual([
      [
        "Burger 10.80 off 1.20 of 1.000",
        "Croquettes 2.99 off 0.34 of 1.000",
        "Croquettes 3.00 off 0.66 of 2.000",
      ],
    ]);
  });

  it("A803 portions: a discount on an unbound line of three records one row", async () => {
    const { billId } = await groupedBill([{ name: "Burger", quantity: "3" }]);
    const [line] = await dishesNamed(billId, "Burger");
    await adjust(billId, { ...tenOff, lineId: line! });

    expect(await takenOn(billId)).toEqual([["Burger 10.80 off 3.60 of 3.000"]]);
  });

  it("A803 portions: a discount that leaves an unbound line at two prices records a row on each line it leaves", async () => {
    const { billId } = await groupedBill([{ name: "Croquettes", quantity: "3" }]);
    const [line] = await dishesNamed(billId, "Croquettes");
    await adjust(billId, { ...tenOff, lineId: line! });

    expect(await takenOn(billId)).toEqual([
      ["Croquettes 2.99 off 0.34 of 1.000", "Croquettes 3.00 off 0.66 of 2.000"],
    ]);
    expect(await dishesNamed(billId, "Croquettes")).toHaveLength(2);
  });

  it("A803 portions: a part of an unbound line records its row on the part carved off", async () => {
    const { billId } = await groupedBill([{ name: "Burger", quantity: "3" }]);
    const [line] = await dishesNamed(billId, "Burger");
    await adjust(billId, { ...tenOff, lineId: line!, quantity: "1" });

    expect(await takenOn(billId)).toEqual([["Burger 10.80 off 1.20 of 1.000"]]);
  });

  it("A803 portions: €0.01 off 2 of a row of three breads records a row only on the bread it took the cent off", async () => {
    const { billId } = await portionsBill([{ name: "Bread", quantity: "3" }]);
    const breads = await dishesNamed(billId, "Bread");
    await adjust(billId, {
      action: "discount_amount",
      amount: "0.01",
      ...rowOf(breads),
      quantity: "2",
    });

    expect(await takenOn(billId)).toEqual([["Bread 2.49 off 0.01 of 1.000"]]);
  });

  it("A803 portions: a comp of a pizza records the pizza and its olives at their whole price", async () => {
    const { billId } = await groupedBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const [pizzaLine] = await dishesNamed(billId, "Pizza");
    await adjust(billId, { action: "comp", lineId: pizzaLine! });

    expect(await takenOn(billId)).toEqual([
      ["Olives 0.00 off 3.00 of 2.000", "Pizza 0.00 off 18.00 of 2.000"],
    ]);
  });
});

describe("A803 portions: a row's approval verdicts are one line's", () => {
  it("A803 portions: a second 50% Crew meal on the same row asks, as a second one on one line does", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew(rowOf(row)));

    const today = await asked(grouped.billId, crew({ lineId: line! }));
    expect(today).toMatchObject(ASKS);
    expect(await asked(portions.billId, crew(rowOf(row)))).toEqual(today);
  });

  it("A803 portions: S2 — Crew meal 50% off one of two burgers, then 50% off the other, goes straight through", async () => {
    const grouped = await groupedBill(burgers("2"));
    const portions = await portionsBill(burgers("2"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }, "1"));
    await adjust(portions.billId, crew(rowOf(row), "1"));

    const today = await asked(grouped.billId, crew({ lineId: line! }));
    expect(today).toBeNull();
    // The part took the last portion; the first is left alone.
    expect(await asked(portions.billId, crew({ lineId: row[0]! }))).toEqual(today);
  });

  it("A803 portions: S1 — 50% off a row of three, the first served, then 50% off the remaining two asks", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew(rowOf(row)));
    await serve(grouped.billId, line!);
    await serve(portions.billId, row[0]!);

    const today = await asked(grouped.billId, crew({ lineId: line! }, "2"));
    expect(today).toMatchObject(ASKS);
    expect(await asked(portions.billId, crew(rowOf(row.slice(1))))).toEqual(today);
  });

  it("A803 portions: S3 — 50% off 2 of a row of three, one of those served, then 50% off the last asks, and the one not taken does not", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }, "2"));
    await adjust(portions.billId, crew(rowOf(row), "2"));
    const [kept, carved] = await dishesNamed(grouped.billId, "Burger");
    await serve(grouped.billId, carved!);
    await serve(portions.billId, row[1]!);

    const last = await asked(grouped.billId, crew({ lineId: carved! }, "1"));
    expect(last).toMatchObject(ASKS);
    expect(await asked(portions.billId, crew({ lineId: row[2]! }))).toEqual(last);
    const untaken = await asked(grouped.billId, crew({ lineId: kept! }));
    expect(untaken).toBeNull();
    expect(await asked(portions.billId, crew({ lineId: row[0]! }))).toEqual(untaken);
  });

  for (const [history, other] of [
    ["S6 — comped", { action: "comp", reasonId: "complaint" }],
    ["S6b — given 10%", { action: "discount_percent", percentBp: 1000, reasonId: "complaint" }],
  ] as const) {
    it(`A803 portions: ${history} by another reason after being served, the first of a 50%-off row leaves 50% off the remaining two asking`, async () => {
      const grouped = await groupedBill(burgers("3"));
      const portions = await portionsBill(burgers("3"));
      const [line] = await dishesNamed(grouped.billId, "Burger");
      const row = await dishesNamed(portions.billId, "Burger");
      await adjust(grouped.billId, crew({ lineId: line! }));
      await adjust(portions.billId, crew(rowOf(row)));
      await serve(grouped.billId, line!);
      await serve(portions.billId, row[0]!);
      const byOther = { ...other, reasonId: venue.reasonId[other.reasonId] };
      await adjust(grouped.billId, { ...byOther, lineId: line!, quantity: "1" });
      await adjust(portions.billId, { ...byOther, lineId: row[0]! });

      const [rest] = await dishesNamed(grouped.billId, "Burger");
      const today = await asked(grouped.billId, crew({ lineId: rest! }, "2"));
      expect(today).toMatchObject(ASKS);
      expect(await asked(portions.billId, crew(rowOf(row.slice(1))))).toEqual(today);
    });
  }

  it("A803 portions: S9 — 50% off a row of three, Split bill moves two to another bill, and 50% off those two there asks: each is already at its floor", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew(rowOf(row)));
    const groupedB = await inTx(venue, (tx) =>
      splitCut(tx, grouped.billId, [{ lineNo: 1, quantity: "2" }]),
    );
    const portionsB = await inTx(venue, (tx) =>
      splitPartyBill(tx, venue.cfg, portions.billId, [{ lineNo: 1 }, { lineNo: 2 }]),
    );

    const [moved] = await dishesNamed(groupedB.billId, "Burger");
    const today = await asked(groupedB.billId, crew({ lineId: moved! }));
    expect(today).toMatchObject(ASKS);
    const there = await dishesNamed(portionsB.billId, "Burger");
    expect(there).toEqual(row.slice(0, 2));
    expect(await asked(portionsB.billId, crew(rowOf(there)))).toEqual(today);
  });

  it("A803 portions: S5 — 50% off a row of three, Split bill moves the first two to a new bill, then 50% off the one left asks, and the staying bill files and prints as one line's", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew(rowOf(row)));
    await inTx(venue, (tx) => splitCut(tx, grouped.billId, [{ lineNo: 1, quantity: "2" }]));
    await inTx(venue, (tx) =>
      splitPartyBill(tx, venue.cfg, portions.billId, [{ lineNo: 1 }, { lineNo: 2 }]),
    );

    const [left] = await dishesNamed(grouped.billId, "Burger");
    expect(await dishesNamed(portions.billId, "Burger")).toEqual([row[2]]);
    const today = await asked(grouped.billId, crew({ lineId: left! }));
    expect(today).toMatchObject(ASKS);
    expect(await asked(portions.billId, crew({ lineId: row[2]! }))).toEqual(today);

    // The record names a line that left the bill on portions and one that stayed today.
    const filedAndPrinted = ({ record, ...rest }: Awaited<ReturnType<typeof outcomeOf>>) => {
      const { lineId, ...kept } = record;
      void lineId;
      return { ...rest, record: kept };
    };
    expect(filedAndPrinted(await outcomeOf(portions.billId))).toEqual(
      filedAndPrinted(await outcomeOf(grouped.billId)),
    );
  });

  it("A803 portions: a reason's 50% off a row and its discount of the whole bill, the first portion served, then each discount of the remaining two gets one line's verdict", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }, undefined, 2000));
    await adjust(portions.billId, crew(rowOf(row), undefined, 2000));
    const wholeBill: Ask = {
      action: "discount_percent",
      percentBp: 1000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.managerId,
    };
    await adjust(grouped.billId, wholeBill);
    await adjust(portions.billId, wholeBill);
    await serve(grouped.billId, line!);
    await serve(portions.billId, row[0]!);

    // Every quarter step from 5% to 40%, which crosses the dishes' floor.
    for (let percentBp = 500; percentBp <= 4000; percentBp += 250) {
      const today = await asked(grouped.billId, crew({ lineId: line! }, "2", percentBp));
      expect(await asked(portions.billId, crew(rowOf(row.slice(1)), undefined, percentBp))).toEqual(
        today,
      );
    }
  });

  it("A803 portions: another reason's 10% off the row counts toward Crew meal's floor: 50% more asks, as on one line", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    const byOther: Ask = { ...tenOff, reasonId: venue.reasonId.complaint };
    await adjust(grouped.billId, { ...byOther, lineId: line! });
    await adjust(portions.billId, { ...byOther, ...rowOf(row) });

    const today = await asked(grouped.billId, crew({ lineId: line! }));
    expect(today).toMatchObject(ASKS);
    expect(await asked(portions.billId, crew(rowOf(row)))).toEqual(today);
  });

  it("A803 portions: a row priced at two prices by a reason, beside its discount of the whole bill, gets one line's verdicts", async () => {
    const lines = [{ name: "Croquettes", quantity: "3" }, bread];
    const grouped = await groupedBill(lines);
    const portions = await portionsBill(lines);
    const [line] = await dishesNamed(grouped.billId, "Croquettes");
    const row = await dishesNamed(portions.billId, "Croquettes");
    await adjust(grouped.billId, crew({ lineId: line! }, undefined, 1000));
    await adjust(portions.billId, crew(rowOf(row), undefined, 1000));
    const wholeBill: Ask = {
      action: "discount_percent",
      percentBp: 1000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.managerId,
    };
    await adjust(grouped.billId, wholeBill);
    await adjust(portions.billId, wholeBill);
    // The first two still share a price, so the till draws them as one row.
    const [one, two] = await pricesOf(portions.billId);
    expect(one).toEqual(two);

    const verdicts = async (billId: string, target: Target) => {
      const out = [];
      for (let percentBp = 500; percentBp <= 4000; percentBp += 250) {
        out.push([percentBp, await asked(billId, crew(target, undefined, percentBp))]);
      }
      return out;
    };
    const [first] = await dishesNamed(grouped.billId, "Croquettes");
    const today = await verdicts(grouped.billId, { lineId: first! });
    expect(today.some(([, verdict]) => verdict === null)).toBe(true);
    expect(today.some(([, verdict]) => verdict !== null)).toBe(true);
    expect(await verdicts(portions.billId, rowOf(row.slice(0, 2)))).toEqual(today);
  });

  describe("A803 portions: an unbound line of three gets the floor's verdicts and records what each discount took", () => {
    // 25% steps, then 20%: a burger 25% off stays above its floor after 20% more, one 25% off twice
    // does not.
    const quarter = (target: Target, quantity?: string) => crew(target, quantity, 2500);
    const fifth = (lineId: string) => crew({ lineId }, undefined, 2000);

    it("A803 portions: H1 and H1b — 25% off the whole line, then 1 of it: 20% on the rest goes through, on the part asks", async () => {
      const { billId } = await groupedBill(burgers("3"));
      const [line] = await dishesNamed(billId, "Burger");
      await adjust(billId, quarter({ lineId: line! }));
      await adjust(billId, quarter({ lineId: line! }, "1"));
      const [rest, part] = await dishesNamed(billId, "Burger");

      expect(await asked(billId, fifth(rest!))).toBeNull();
      expect(await asked(billId, fifth(part!))).toMatchObject(ASKS);
      // The first 25% is held on the line and copied to the part split off it (plan D10), so its
      // record takes from each part what it holds there.
      // Both written at the invoice, often in one millisecond, so in either order.
      expect(sortedJson(await takenOn(billId))).toEqual(
        sortedJson([
          ["Burger 6.75 off 3.00 of 1.000", "Burger 9.00 off 6.00 of 2.000"],
          ["Burger 6.75 off 2.25 of 1.000"],
        ]),
      );
    });

    it("A803 portions: H1c — 25% off 2 of 3, then 1 of that part: 20% on the last part asks", async () => {
      const { billId } = await groupedBill(burgers("3"));
      const [line] = await dishesNamed(billId, "Burger");
      await adjust(billId, quarter({ lineId: line! }, "2"));
      const [, part] = await dishesNamed(billId, "Burger");
      await adjust(billId, quarter({ lineId: part! }, "1"));
      const [, , last] = await dishesNamed(billId, "Burger");

      expect(await asked(billId, fifth(last!))).toMatchObject(ASKS);
      // Both written at the invoice, often in one millisecond, so in either order.
      expect(sortedJson(await takenOn(billId))).toEqual(
        sortedJson([
          ["Burger 6.75 off 3.00 of 1.000", "Burger 9.00 off 3.00 of 1.000"],
          ["Burger 6.75 off 2.25 of 1.000"],
        ]),
      );
    });
  });

  it("A803 portions: a row of unserved portions beside a served one records stage fired, as does today's partly served line once its unserved part is split off, and a comp on it gets one line's verdict", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await serve(grouped.billId, line!);
    await serve(portions.billId, row[0]!);
    const comp: Ask = { action: "comp", reasonId: venue.reasonId.complaint };

    const today = await asked(grouped.billId, { ...comp, lineId: line!, quantity: "2" });
    expect(await asked(portions.billId, { ...comp, ...rowOf(row.slice(1)) })).toEqual(today);
    await adjust(grouped.billId, { ...comp, lineId: line!, quantity: "2" });
    await adjust(portions.billId, { ...comp, ...rowOf(row.slice(1)) });

    // The record names the two unserved Burgers split off for the comp, not the line before it.
    expect((await recordedOn(grouped.billId)).map((record) => record.stage)).toEqual(["fired"]);
    expect((await recordedOn(portions.billId)).map((record) => record.stage)).toEqual(["fired"]);
  });

  it("A803 portions: a comp of the unserved part of a partly served line records the stage that part had when given, though it is served before the invoice", async () => {
    const { billId } = await groupedBill(burgers("3"));
    const [line] = await dishesNamed(billId, "Burger");
    await serve(billId, line!);
    await adjust(billId, {
      action: "comp",
      reasonId: venue.reasonId.complaint,
      lineId: line!,
      quantity: "2",
    });
    const [, part] = await dishesNamed(billId, "Burger");
    await serve(billId, part!, "2.000");

    expect((await recordedOn(billId)).map((record) => record.stage)).toEqual(["fired"]);
  });
});

describe("A803 portions: a row of two sends", () => {
  it("A803 portions: 10% off a row of four croquettes from two sends takes what one line of four does, each send filed as its own rows", async () => {
    const twoSends = await inTx(venue, async (tx) => {
      const bill = await seated(tx);
      for (let send = 0; send < 2; send++) {
        await addPortionRound(
          tx,
          venue.cfg,
          bill.billId,
          roundOf([{ name: "Croquettes", quantity: "2" }]),
          {
            fire: true,
          },
        );
      }
      return bill;
    });
    const row = await dishesNamed(twoSends.billId, "Croquettes");
    expect(row).toHaveLength(4);
    const today = await groupedBill([{ name: "Croquettes", quantity: "4" }]);
    const [line] = await dishesNamed(today.billId, "Croquettes");
    await adjust(today.billId, { ...tenOff, lineId: line! });
    await adjust(twoSends.billId, { ...tenOff, ...rowOf(row) });

    const one = await outcomeOf(today.billId);
    const sends = await outcomeOf(twoSends.billId);
    // One line: €13.32 less €1.33, three at €3.00 and one at €2.99. The row: 10% of each portion,
    // €0.33 rounded half up, four at €3.00 (spec 6.1, 7.1 step 2).
    const taken = ({ reduction, afterAmount, splits }: Outcome["record"]) => ({
      reduction,
      afterAmount,
      splits,
    });
    expect({ ...sends.record, ...taken(one.record) }).toEqual(one.record);
    expect(taken(one.record)).toEqual({
      reduction: 133,
      afterAmount: 1199,
      splits: ['{"from":"Croquettes 3.00","to":"Croquettes 2.99"}'],
    });
    expect(taken(sends.record)).toEqual({ reduction: 132, afterAmount: 1200, splits: [] });
    expect(one.total).toBe(1199);
    expect(sends.total).toBe(1200);
    // One line files two rows; each send's portions are filed apart.
    const shape = (filed: string[]) =>
      filed
        .map((row) => {
          const { quantity, gross } = JSON.parse(row) as Record<string, number>;
          return [quantity, gross];
        })
        .sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!);
    expect(shape(one.filed)).toEqual([
      [1000, 299],
      [3000, 900],
    ]);
    expect(shape(sends.filed)).toEqual([
      [2000, 600],
      [2000, 600],
    ]);
  });
});

describe("A803 portions: approval differences no single line can show", () => {
  it("A803 portions: a reason's 20% off the two unserved burgers of three, then its 10% off the whole bill: 30% more on the two goes through and 32.5% asks, on one line and on portions", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await serve(grouped.billId, line!);
    await serve(portions.billId, row[0]!);
    // Today the 20% is part of a line of three; on portions it covers the whole two-burger row.
    await adjust(grouped.billId, crew({ lineId: line! }, "2", 2000));
    await adjust(portions.billId, crew(rowOf(row.slice(1)), undefined, 2000));
    const wholeBill: Ask = {
      action: "discount_percent",
      percentBp: 1000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.managerId,
    };
    await adjust(grouped.billId, wholeBill);
    await adjust(portions.billId, wholeBill);

    const [, carved] = await dishesNamed(grouped.billId, "Burger");
    for (const [percentBp, verdict] of [
      [3000, null],
      [3250, ASKS],
    ] as const) {
      const today = await asked(grouped.billId, crew({ lineId: carved! }, undefined, percentBp));
      expect(today).toEqual(verdict === null ? null : expect.objectContaining(verdict));
      expect(await asked(portions.billId, crew(rowOf(row.slice(1)), undefined, percentBp))).toEqual(
        today,
      );
    }
  });

  it("A803 portions: S7 — two portions of one row given 50% by different reasons are two rows, and Crew meal's 10% more asks on the portion the other reason took to its floor", async () => {
    const { billId } = await portionsBill(burgers("3"));
    const row = await dishesNamed(billId, "Burger");
    await adjust(billId, crew(rowOf(row), "1"));
    await adjust(billId, {
      ...crew(rowOf(row.slice(0, 2)), "1"),
      reasonId: venue.reasonId.complaint,
    });

    // Each portion holds its own reason's discount, so the till draws them apart (standInRow).
    expect(await refusalOf(billId, crew(rowOf(row.slice(1)), undefined, 1000))).toEqual({
      code: "management.request_invalid",
    });
    expect(await asked(billId, crew({ lineId: row[1]! }, undefined, 1000))).toMatchObject(ASKS);
    await crystallised(venue, billId);
    expect((await pricesOf(billId)).map(([, unit]) => unit)).toEqual([
      "12.00",
      "6.00",
      "6.00",
      "2.50",
    ]);
  });
  it("A803 portions: S5 with a bill discount — a reason's 20% off a row of three and its 10% off the whole bill, Split bill moving the first two away: 30% more on the one left goes through and 32.5% asks, on one line and on portions", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }, undefined, 2000));
    await adjust(portions.billId, crew(rowOf(row), undefined, 2000));
    const wholeBill: Ask = {
      action: "discount_percent",
      percentBp: 1000,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.managerId,
    };
    await adjust(grouped.billId, wholeBill);
    await adjust(portions.billId, wholeBill);
    await inTx(venue, (tx) => splitCut(tx, grouped.billId, [{ lineNo: 1, quantity: "2" }]));
    await inTx(venue, (tx) =>
      splitPartyBill(tx, venue.cfg, portions.billId, [{ lineNo: 1 }, { lineNo: 2 }]),
    );

    const [left] = await dishesNamed(grouped.billId, "Burger");
    for (const [percentBp, verdict] of [
      [3000, null],
      [3250, ASKS],
    ] as const) {
      const today = await asked(grouped.billId, crew({ lineId: left! }, undefined, percentBp));
      expect(today).toEqual(verdict === null ? null : expect.objectContaining(verdict));
      expect(await asked(portions.billId, crew({ lineId: row[2]! }, undefined, percentBp))).toEqual(
        today,
      );
    }
  });

  /** A bill whose lines wait in one held group of its party: as portions, or today's grouped lines. */
  function heldBill(lines: RoundLine[], bound: boolean): Promise<Bill> {
    return inTx(venue, async (tx) => {
      const bill = await seated(tx);
      if (bound) await addPortionRound(tx, venue.cfg, bill.billId, roundOf(lines));
      else {
        const round = await priceTabRound(tx, venue.cfg, bill.billId, roundOf(lines), "checked");
        await insertTabRound(tx, venue.cfg, round, round.rows);
      }
      const groupId = await startGroup(tx, bill.partyId, "hold", venue.staffId, "next_course");
      await tx
        .update(workingOrderLines)
        .set({ groupId })
        .where(eq(workingOrderLines.workingOrderId, bill.billId));
      await bumpRevision(tx, [bill.billId]);
      return bill;
    });
  }

  function toNewGroup(bill: Bill, lineId: string, quantity: string) {
    return inTx(venue, async (tx) =>
      moveLinesToGroup(tx, venue.cfg, bill.partyId, [{ lineId, quantity }], "new", {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(tx, bill.partyId),
        operatorId: venue.managerId,
        expectedEdits: [await readBillEditState(tx, bill.billId)],
      }),
    );
  }

  it("A803 portions: S10 — a portion of a held row 50% off, moved to another group, asks for 50% more, as today's split-off unit does", async () => {
    const grouped = await heldBill(burgers("3"), false);
    const portions = await heldBill(burgers("3"), true);
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew(rowOf(row)));
    await toNewGroup(grouped, line!, "1.000");
    await toNewGroup(portions, row[2]!, "1.000");

    const [, unit] = await dishesNamed(grouped.billId, "Burger");
    expect(unit).toBeDefined();
    const today = await asked(grouped.billId, crew({ lineId: unit! }));
    expect(today).toMatchObject(ASKS);
    expect(await asked(portions.billId, crew({ lineId: row[2]! }))).toEqual(today);
  });

  it("A803 portions: S11 — a portion of a row 50% off, moved to another bill and back, asks for 50% more, as today's part moved back does", async () => {
    const grouped = await groupedBill(burgers("3"));
    const portions = await portionsBill(burgers("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const row = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew(rowOf(row)));
    for (const [bill, transfers] of [
      [grouped, [{ lineNo: 1, quantity: "1" }]],
      [portions, [{ lineNo: 3 }]],
    ] as const) {
      const other = await inTx(venue, (tx) => splitCut(tx, bill.billId, [...transfers]));
      await inTx(venue, async (tx) => {
        const expectedEdits = [];
        for (const id of [bill.billId, other.billId].sort())
          expectedEdits.push(await readBillEditState(tx, id));
        await mergeCheckedBills(tx, venue.cfg, bill.billId, other.billId, {
          operatorId: venue.managerId,
          expectedEdits,
          invoiceChoice: undefined,
        });
      });
    }

    const back = (await dishesNamed(grouped.billId, "Burger")).find((id) => id !== line);
    expect(back).toBeDefined();
    const today = await asked(grouped.billId, crew({ lineId: back! }));
    expect(today).toMatchObject(ASKS);
    expect(await dishesNamed(portions.billId, "Burger")).toEqual(row);
    expect(await asked(portions.billId, crew({ lineId: row[2]! }))).toEqual(today);
  });
});

describe("A803 portions: a copy of a portion keeps the lines its discounts covered", () => {
  /** A bill holding `lines`, not sent: as portions, or (`bound: false`) as today's grouped lines. */
  function unsentBill(lines: RoundLine[], bound: boolean): Promise<Bill> {
    return inTx(venue, async (tx) => {
      const bill = await seated(tx);
      if (bound) await addPortionRound(tx, venue.cfg, bill.billId, roundOf(lines));
      else {
        const round = await priceTabRound(tx, venue.cfg, bill.billId, roundOf(lines), "checked");
        await insertTabRound(tx, venue.cfg, round, round.rows);
      }
      await bumpRevision(tx, [bill.billId]);
      return bill;
    });
  }

  /** Raise the bill's line `lineNo` to `quantity` through an order edit. */
  function raise(billId: string, lineNo: number, quantity: string) {
    return inTx(venue, async (tx) =>
      updateOrderLine(
        tx,
        venue.cfg,
        billId,
        lineNo,
        { portionLineNos: [], quantity },
        await readOrderRevision(tx, billId),
        {
          admission: testTradingAdmission(),
          operatorId: venue.managerId,
          expectedEdit: await readBillEditState(tx, billId),
        },
      ),
    );
  }

  const olivesOf = async (billId: string) =>
    (await rowsOf(venue, billId)).filter((row) => row.name === "Olives").map((row) => row.id);

  const pizza: RoundLine[] = [{ name: "Pizza", quantity: "1", olives: 1 }, bread];

  it("A803 portions: 50% off an unsent pizza's olive, the pizza raised to two by an edit: the copy's olive takes none of it, and 50% off it goes through, as on today's widened olives line, the pizza staying above its floor", async () => {
    const grouped = await unsentBill(pizza, false);
    const portions = await unsentBill(pizza, true);
    const [olive] = await olivesOf(grouped.billId);
    const [portionOlive] = await olivesOf(portions.billId);
    await adjust(grouped.billId, crew({ lineId: olive! }));
    await adjust(portions.billId, crew({ lineId: portionOlive! }));
    await raise(grouped.billId, 1, "2");
    await raise(portions.billId, 1, "2");

    expect(await dishesNamed(portions.billId, "Pizza")).toHaveLength(2);
    const copyOlive = (await olivesOf(portions.billId)).find((id) => id !== portionOlive);
    expect(copyOlive).toBeDefined();
    // Today an olives line is discounted only whole.
    const today = await asked(grouped.billId, crew({ lineId: olive! }));
    expect(today).toBeNull();
    expect(await asked(portions.billId, crew({ lineId: copyOlive! }))).toEqual(today);
    // Units added to a dish holding a discount go on a line of their own (PR 5), extras included.
    expect(await takenOn(portions.billId, true)).toEqual([["Olives 0.75 off 0.75 of 1.000"]]);
  });

  it("A803 portions: 50% off an unsent burger, raised to two by an edit, adds a burger at a fresh price that takes 50% off without asking, as today's separately priced line does", async () => {
    const grouped = await unsentBill(burgers("1"), false);
    const portions = await unsentBill(burgers("1"), true);
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const [burger] = await dishesNamed(portions.billId, "Burger");
    await adjust(grouped.billId, crew({ lineId: line! }));
    await adjust(portions.billId, crew({ lineId: burger! }));
    await raise(grouped.billId, 1, "2");
    await raise(portions.billId, 1, "2");

    const [, added] = await dishesNamed(grouped.billId, "Burger");
    const [, portionAdded] = await dishesNamed(portions.billId, "Burger");
    expect((await pricesOf(portions.billId)).map(([, unit]) => unit)).toEqual(
      (await pricesOf(grouped.billId)).map(([, unit]) => unit),
    );
    const today = await asked(grouped.billId, crew({ lineId: added! }));
    expect(today).toBeNull();
    expect(await asked(portions.billId, crew({ lineId: portionAdded! }))).toEqual(today);
    expect(await takenOn(portions.billId)).toEqual([["Burger 6.00 off 6.00 of 1.000"]]);
  });

  it("A803 portions: an undiscounted unsent burger raised to two by an edit copies no covered lines", async () => {
    const portions = await unsentBill(burgers("1"), true);
    await raise(portions.billId, 1, "2");

    expect(await dishesNamed(portions.billId, "Burger")).toHaveLength(2);
    expect(await inTx(venue, (tx) => tx.select().from(adjustmentLines))).not.toContainEqual(
      expect.objectContaining({
        lineId: expect.toBeOneOf(await dishesNamed(portions.billId, "Burger")),
      }),
    );
  });
});

const complaint = (target: Target, rest: Partial<Ask> = {}): Ask => ({
  ...target,
  action: "comp",
  reasonId: venue.reasonId.complaint,
  ...rest,
});

async function steakOff(billId: string, amount: string) {
  const [steak] = await dishesNamed(billId, "Steak");
  const preview = await inTx(venue, async (tx) =>
    previewAdjustment(
      tx,
      venue.cfg,
      await argsFor(
        tx,
        billId,
        complaint(
          { lineId: steak! },
          { action: "discount_amount", amount, operatorId: venue.staffId },
        ),
      ),
      venue.venueLocale,
    ),
  );
  return preview.needsApproval ?? "through";
}

describe("A803 portions: a reason's euro limit counts what is still off the bill (owner, 2026-10-28; plan D37 rules 3 and 5)", () => {
  const steak: RoundLine = { name: "Steak", quantity: "1" };

  it("A803 portions: on a row of two €12.00 burgers, 50% off the row, then one cancelled: the reason has €6.00 off, not €12.00", async () => {
    for (const shape of ["grouped", "portions"] as const) {
      const lines = [{ name: "Burger", quantity: "2" }, steak];
      const { billId } = await (shape === "grouped" ? groupedBill(lines) : portionsBill(lines));
      const burgers = await dishesNamed(billId, "Burger");
      await adjust(
        billId,
        complaint(rowOf(burgers), { action: "discount_percent", percentBp: 5000 }),
      );
      expect(await steakOff(billId, "18.01"), shape).toEqual({
        ...ASKS,
        limit: { kind: "reason", amount: "30.00", percentBp: null },
      });

      await adjust(
        billId,
        shape === "grouped"
          ? { lineId: burgers[0]!, action: "cancel", quantity: "1" }
          : { lineId: burgers[1]!, action: "cancel" },
      );

      expect(await steakOff(billId, "24.00"), shape).toBe("through");
      expect(await steakOff(billId, "24.01"), shape).toEqual({
        ...ASKS,
        limit: { kind: "reason", amount: "30.00", percentBp: null },
      });
    }
  });
});

describe("A803 portions: the per-dish floor (plan D36)", () => {
  /** `amount` off under Crew meal (50% an item) unless `reasonId` says otherwise, by a manager. */
  const off = (target: Target, amount: string, reasonId = venue.reasonId.staffMeal): Ask => ({
    ...target,
    action: "discount_amount",
    amount,
    reasonId,
    operatorId: venue.managerId,
  });
  const wholeBill = (percentBp: number, reasonId: string): Ask => ({
    action: "discount_percent",
    percentBp,
    reasonId,
    operatorId: venue.managerId,
  });
  const oliveOf = async (billId: string): Promise<Target> => ({
    lineId: (await rowsOf(venue, billId)).find((row) => row.name === "Olives")!.id,
  });

  type Step = (billId: string, dish: Target) => Promise<Ask>;

  /**
   * Builds `lines` as today's one line of each and as portions, runs each of `before` on both (by a
   * manager, who is never asked), and answers whether staff asking `ask` would need approval: one
   * verdict, the same on both shapes (plan D36 reading 1). `free` names lines whose price is set to
   * €0.00 first.
   */
  async function oneVerdict(
    lines: RoundLine[],
    dish: string,
    ask: Step,
    before: Step[] = [],
    free?: string,
  ) {
    const verdicts = [];
    for (const bound of [false, true]) {
      const { billId } = bound ? await portionsBill(lines) : await groupedBill(lines);
      if (free !== undefined) {
        await inTx(venue, (tx) =>
          tx
            .update(workingOrderLines)
            .set({ unitPriceGross: 0, lineTotal: 0 })
            .where(
              and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.name, free)),
            ),
        );
      }
      const ids = await dishesNamed(billId, dish);
      const target = bound ? rowOf(ids) : { lineId: ids[0]! };
      for (const step of before) await adjust(billId, await step(billId, target));
      verdicts.push(await asked(billId, await ask(billId, target)));
    }
    expect(verdicts[1]).toEqual(verdicts[0]);
    return verdicts[0];
  }

  const reasonAllowing = (maxPercentBp: number) =>
    inTx(
      venue,
      async (tx) =>
        (
          await createAdjustmentReason(tx, {
            ...REASONS.staffMeal,
            name: `Up to ${maxPercentBp}`,
            names: {},
            maxPercentBp,
          })
        ).id,
    );

  it("A803 portions: Crew meal's €6.00 off one €12.00 burger goes through and €6.01 asks", async () => {
    const burger = burgers("1");
    expect(await oneVerdict(burger, "Burger", async (_, dish) => off(dish, "6.00"))).toBeNull();
    expect(await oneVerdict(burger, "Burger", async (_, dish) => off(dish, "6.01"))).toMatchObject(
      ASKS,
    );
  });

  it("A803 portions: another reason's discount counts: Complaint's 10% off a row of three, then Crew meal 42.5% goes through and 45% asks", async () => {
    const complaint = async (_: string, dish: Target): Promise<Ask> => ({
      ...tenOff,
      ...dish,
      reasonId: venue.reasonId.complaint,
      operatorId: venue.managerId,
    });
    const crewAt = (percentBp: number) => async (_: string, dish: Target) =>
      crew(dish, undefined, percentBp);
    expect(await oneVerdict(burgers("3"), "Burger", crewAt(4250), [complaint])).toBeNull();
    expect(await oneVerdict(burgers("3"), "Burger", crewAt(4500), [complaint])).toMatchObject(ASKS);
  });

  it("A803 portions: a whole-bill discount counts whoever gave it: Complaint's 10% off the whole bill, then Crew meal 42.5% off the burger goes through and 45% asks", async () => {
    const complaint = async () => wholeBill(1000, venue.reasonId.complaint);
    const crewAt = (percentBp: number) => async (_: string, dish: Target) =>
      crew(dish, undefined, percentBp);
    expect(await oneVerdict(burgers("1"), "Burger", crewAt(4250), [complaint])).toBeNull();
    expect(await oneVerdict(burgers("1"), "Burger", crewAt(4500), [complaint])).toMatchObject(ASKS);
  });

  it("A803 portions: a held whole-bill discount counts what it will take off the part asked for: Complaint's 10% off the whole bill, then Crew meal 42.5% off 1 of three burgers goes through and 45% asks, as the invoice leaves that burger at €6.21 and €5.94", async () => {
    const complaint = async () => wholeBill(1000, venue.reasonId.complaint);
    const crewAt = (percentBp: number) => async (_: string, dish: Target) =>
      crew(dish, "1", percentBp);
    expect(await oneVerdict(burgers("3"), "Burger", crewAt(4250), [complaint])).toBeNull();
    expect(await oneVerdict(burgers("3"), "Burger", crewAt(4500), [complaint])).toMatchObject(ASKS);
    for (const [percentBp, price] of [
      [4250, "6.21"],
      [4500, "5.94"],
    ] as const) {
      const { billId } = await groupedBill(burgers("3"));
      const [line] = await dishesNamed(billId, "Burger");
      await adjust(billId, await complaint());
      await adjust(billId, crew({ lineId: line! }, "1", percentBp));
      await crystallised(venue, billId);
      expect(await pricesOf(billId)).toEqual([
        ["Burger", "10.80", "12.00"],
        ["Bread", "2.25", "2.50"],
        ["Burger", price, "12.00"],
      ]);
    }
  });

  it("A803 portions: a held whole-bill discount that leaves the part asked for at two prices is judged at each: Complaint's 10% and House's €5.00 off three burgers and a bread, then Crew meal €7.73 off 2 of the burgers goes through and €7.74 asks, as the invoice leaves them at €6.00 and €6.00, then €6.00 and €5.99", async () => {
    const held: Step[] = [
      async () => wholeBill(1000, venue.reasonId.complaint),
      async () => ({
        action: "discount_amount",
        amount: "5.00",
        reasonId: venue.reasonId.house,
        operatorId: venue.managerId,
      }),
    ];
    const twoOff = (amount: string) => async (_: string, dish: Target) => ({
      ...off(dish, amount),
      quantity: "2",
    });
    expect(await oneVerdict(burgers("3"), "Burger", twoOff("7.73"), held)).toBeNull();
    expect(await oneVerdict(burgers("3"), "Burger", twoOff("7.74"), held)).toMatchObject(ASKS);
    for (const bill of [await groupedBill(burgers("3")), await portionsBill(burgers("3"))]) {
      const ids = await dishesNamed(bill.billId, "Burger");
      const target = ids.length === 1 ? { lineId: ids[0]! } : rowOf(ids);
      for (const step of held) await adjust(bill.billId, await step(bill.billId, target));
      await adjust(bill.billId, await twoOff("7.73")(bill.billId, target));
      await crystallised(venue, bill.billId);
      const each = (await rowsOf(venue, bill.billId))
        .filter(({ name }) => name === "Burger")
        .flatMap((row) => Array<string>(Number(row.quantity)).fill(row.unitPriceGross));
      expect(each.sort()).toEqual(["6.00", "6.00", "8.85"]);
    }
  });

  it("A803 portions: `previewAdjustment` in a transaction that commits commits nothing where no held discount can move a dish's floor: with none held, or under House, which has no percentage limit; under Crew meal on a bill holding Complaint's 10% it commits the write it undid", async () => {
    const commitsOf = async (billId: string, ask: Ask) => {
      let heard = 0;
      const stop = venue.db.onCommit(() => (heard += 1));
      try {
        await asked(billId, ask);
      } finally {
        stop();
      }
      return heard;
    };
    const plain = await groupedBill(burgers("3"));
    const [burger] = await dishesNamed(plain.billId, "Burger");
    expect(await commitsOf(plain.billId, crew({ lineId: burger! }, "1", 4000))).toBe(0);

    const { billId } = await groupedBill(burgers("3"));
    const [line] = await dishesNamed(billId, "Burger");
    await adjust(billId, wholeBill(1000, venue.reasonId.complaint));
    expect(await commitsOf(billId, off({ lineId: line! }, "1.00", venue.reasonId.house))).toBe(0);
    expect(await commitsOf(billId, crew({ lineId: line! }, "1", 4000))).toBe(1);
  });

  it("A803 portions: a PIN sent with a dish discount under a percentage limit, on a bill holding a discount, is checked before the transaction even where the lines as they stand need no approval; without the held discount, or under House, it is not", async () => {
    const pin = { personId: venue.managerId, pin: "0000" };
    const toCheck = async (billId: string, ask: Ask) =>
      approverToCheck(
        venue.db,
        await inTx(venue, (tx) => argsFor(tx, billId, { ...ask, operatorId: venue.staffId })),
        pin,
        venue.venueLocale,
      );
    const plain = await groupedBill(burgers("3"));
    const [burger] = await dishesNamed(plain.billId, "Burger");
    expect(await toCheck(plain.billId, crew({ lineId: burger! }, "1", 4000))).toBeUndefined();

    const { billId } = await groupedBill(burgers("3"));
    const [line] = await dishesNamed(billId, "Burger");
    await adjust(billId, wholeBill(1000, venue.reasonId.complaint));
    expect(await asked(billId, crew({ lineId: line! }, "1", 4000))).toBeNull();
    expect(await toCheck(billId, crew({ lineId: line! }, "1", 4000))).toBe(pin);
    expect(
      await toCheck(billId, off({ lineId: line! }, "1.00", venue.reasonId.house)),
    ).toBeUndefined();
  });

  it("A803 portions: a whole-bill discount that leaves a line at two prices is judged at each: Crew meal €19.25 off three burgers and a bread goes through and €19.26 asks, as the invoice leaves the burgers at €6.00, then one at €5.99", async () => {
    const wholeOff = (amount: string) => async (): Promise<Ask> => ({
      action: "discount_amount",
      amount,
      reasonId: venue.reasonId.staffMeal,
      operatorId: venue.managerId,
    });
    expect(await oneVerdict(burgers("3"), "Burger", wholeOff("19.25"))).toBeNull();
    expect(await oneVerdict(burgers("3"), "Burger", wholeOff("19.26"))).toMatchObject(ASKS);
    for (const [amount, prices] of [
      ["19.25", ["6.00", "6.00", "6.00"]],
      ["19.26", ["5.99", "6.00", "6.00"]],
    ] as const) {
      for (const { billId } of [
        await groupedBill(burgers("3")),
        await portionsBill(burgers("3")),
      ]) {
        await adjust(billId, await wholeOff(amount)());
        await crystallised(venue, billId);
        const each = (await rowsOf(venue, billId))
          .filter(({ name }) => name === "Burger")
          .flatMap((row) => Array<string>(Number(row.quantity)).fill(row.unitPriceGross));
        expect(each.sort()).toEqual(prices);
      }
    }
  });

  it("A803 portions: a whole-bill discount a merge left held on the lines counts on the part of a line asked for: Complaint's 10% off three burgers and a bread, merged into a steak's bill, then Crew meal €4.80 off 1 burger goes through and €4.81 and €6.00 ask, as the invoice leaves that burger at €6.00", async () => {
    const from = await groupedBill(burgers("3"));
    await adjust(from.billId, wholeBill(1000, venue.reasonId.complaint));
    const { billId } = await groupedBill([{ name: "Steak", quantity: "1" }]);
    await inTx(venue, async (tx) => {
      const expectedEdits = [];
      for (const id of [billId, from.billId].sort())
        expectedEdits.push(await readBillEditState(tx, id));
      await mergeCheckedBills(tx, venue.cfg, billId, from.billId, {
        operatorId: venue.managerId,
        expectedEdits,
        invoiceChoice: undefined,
      });
    });
    const [line] = await dishesNamed(billId, "Burger");
    const oneBurger = (amount: string): Ask => ({
      ...off({ lineId: line! }, amount),
      quantity: "1",
    });

    expect(await asked(billId, oneBurger("4.80"))).toBeNull();
    expect(await asked(billId, oneBurger("4.81"))).toMatchObject(ASKS);
    expect(await asked(billId, oneBurger("6.00"))).toMatchObject(ASKS);

    await adjust(billId, oneBurger("4.80"));
    await crystallised(venue, billId);
    expect((await pricesOf(billId)).filter(([name]) => name === "Burger")).toEqual([
      ["Burger", "10.80", "12.00"],
      ["Burger", "6.00", "12.00"],
    ]);
  });

  it("A803 portions: a pizza with its olives is one dish: Crew meal 30% off a €9.00 pizza with €1.50 olives, then 30% off its olives alone, goes through; 50% off the pizza, then 10% off its olives alone, asks; 90% off the olives alone goes through", async () => {
    const pizza: RoundLine[] = [{ name: "Pizza", quantity: "1", olives: 1 }, bread];
    const onPizza = (percentBp: number) => async (_: string, dish: Target) =>
      crew(dish, undefined, percentBp);
    const onOlives = (percentBp: number) => async (billId: string) =>
      crew(await oliveOf(billId), undefined, percentBp);
    expect(await oneVerdict(pizza, "Pizza", onOlives(3000), [onPizza(3000)])).toBeNull();
    expect(await oneVerdict(pizza, "Pizza", onOlives(1000), [onPizza(5000)])).toMatchObject(ASKS);
    expect(await oneVerdict(pizza, "Pizza", onOlives(9000))).toBeNull();
  });

  it("A803 portions: exactly 50% never asks on rounding: 50% off one €3.33 croquette (€1.66 left) and 50% off a row of three (€4.99 left) go through, as €1.67 off one does; €1.68 off one asks", async () => {
    const croquetteRound = (quantity: string): RoundLine[] => [
      { name: "Croquettes", quantity },
      bread,
    ];
    const half = async (_: string, dish: Target) => crew(dish);
    expect(await oneVerdict(croquetteRound("1"), "Croquettes", half)).toBeNull();
    expect(await oneVerdict(croquetteRound("3"), "Croquettes", half)).toBeNull();
    const amount = (value: string) => async (_: string, dish: Target) => off(dish, value);
    expect(await oneVerdict(croquetteRound("1"), "Croquettes", amount("1.67"))).toBeNull();
    expect(await oneVerdict(croquetteRound("1"), "Croquettes", amount("1.68"))).toMatchObject(ASKS);
  });

  it("A803 portions: each portion of a row is checked: €5.01 off three €3.33 croquettes leaves each at €1.66 and goes through; €5.02 leaves one at €1.65 and asks", async () => {
    const three: RoundLine[] = [{ name: "Croquettes", quantity: "3" }, bread];
    const amount = (value: string) => async (_: string, dish: Target) => off(dish, value);
    expect(await oneVerdict(three, "Croquettes", amount("5.01"))).toBeNull();
    expect(await oneVerdict(three, "Croquettes", amount("5.02"))).toMatchObject(ASKS);
  });

  it("A803 portions: 50% off 3 kg of €12.99 Fish under Crew meal goes through (it takes €19.50 against an exact €19.485); €19.53 off asks", async () => {
    const fish: RoundLine[] = [{ name: "Fish", quantity: "3" }, bread];
    expect(await oneVerdict(fish, "Fish", async (_, dish) => crew(dish))).toBeNull();
    expect(await oneVerdict(fish, "Fish", async (_, dish) => off(dish, "19.53"))).toMatchObject(
      ASKS,
    );
  });

  it("A803 portions: three pizzas with two olives each, under reasons allowing exactly 34.41% and 63.82%: each limit's own percentage goes through", async () => {
    const pizzas: RoundLine[] = [{ name: "Pizza", quantity: "3", olives: 2 }, bread];
    for (const percentBp of [3441, 6382]) {
      const reasonId = await reasonAllowing(percentBp);
      const ask = async (_: string, dish: Target) => ({
        ...crew(dish, undefined, percentBp),
        reasonId,
      });
      expect(await oneVerdict(pizzas, "Pizza", ask)).toBeNull();
    }
  });

  it("A803 portions: part of a dish with extras: €5.26 off one of three pizzas with an olive each goes through and €5.27 asks", async () => {
    const pizzas: RoundLine[] = [{ name: "Pizza", quantity: "3", olives: 1 }, bread];
    const ofOne = (value: string) => async (_: string, dish: Target) => ({
      ...off(dish, value),
      quantity: "1",
    });
    expect(await oneVerdict(pizzas, "Pizza", ofOne("5.26"))).toBeNull();
    expect(await oneVerdict(pizzas, "Pizza", ofOne("5.27"))).toMatchObject(ASKS);
  });

  it("A803 portions: a free pizza with a €1.50 olive is checked on the part asked for: €0.76 off one of three goes through and €0.77 asks", async () => {
    const pizzas: RoundLine[] = [{ name: "Pizza", quantity: "3", olives: 1 }, bread];
    const ofOne = (value: string) => async (_: string, dish: Target) => ({
      ...off(dish, value),
      quantity: "1",
    });
    expect(await oneVerdict(pizzas, "Pizza", ofOne("0.76"), [], "Pizza")).toBeNull();
    expect(await oneVerdict(pizzas, "Pizza", ofOne("0.77"), [], "Pizza")).toMatchObject(ASKS);
  });
  it("A803 portions: Crew meal 50% off 0.350 kg of Ham goes through and 60% asks", async () => {
    const ham: RoundLine[] = [{ name: "Ham", quantity: "0.350" }, bread];
    const crewAt = (percentBp: number) => async (_: string, dish: Target) =>
      crew(dish, undefined, percentBp);
    expect(await oneVerdict(ham, "Ham", crewAt(5000))).toBeNull();
    expect(await oneVerdict(ham, "Ham", crewAt(6000))).toMatchObject(ASKS);
  });

  it("A803 portions: a reason allowing 80% takes 40% off a burger (€7.20); Crew meal 20% more (€5.76) asks and the 80% reason's 30% more (€5.04) goes through", async () => {
    const reasonId = await reasonAllowing(8000);
    const generous = (percentBp: number) => async (_: string, dish: Target) => ({
      ...crew(dish, undefined, percentBp),
      reasonId,
    });
    const crewAt = (percentBp: number) => async (_: string, dish: Target) =>
      crew(dish, undefined, percentBp);
    expect(await oneVerdict(burgers("1"), "Burger", crewAt(2000), [generous(4000)])).toMatchObject(
      ASKS,
    );
    expect(await oneVerdict(burgers("1"), "Burger", generous(3000), [generous(4000)])).toBeNull();
  });

  it("A803 portions: Crew meal's 10% off the whole bill asks where it would take a burger Crew meal already took 50% off to €5.40, and goes through on a bill none of whose dishes is at its floor", async () => {
    const tenOffBill = async () => wholeBill(1000, venue.reasonId.staffMeal);
    const half = async (_: string, dish: Target) => crew(dish);
    expect(await oneVerdict(burgers("1"), "Burger", tenOffBill, [half])).toMatchObject(ASKS);
    expect(await oneVerdict(burgers("1"), "Burger", tenOffBill)).toBeNull();
  });

  it("A803 portions: a free dish takes nothing of a whole-bill discount and is not checked: a burger given free, then Crew meal's 10% off the whole bill goes through", async () => {
    const free = async (_: string, dish: Target): Promise<Ask> => ({
      ...dish,
      action: "comp",
      reasonId: venue.reasonId.complaint,
      operatorId: venue.managerId,
    });
    const tenOffBill = async () => wholeBill(1000, venue.reasonId.staffMeal);
    expect(await oneVerdict(burgers("1"), "Burger", tenOffBill, [free])).toBeNull();
  });
});

describe("A803 portions: what a comp or discount took follows each line it is split into (plan D37)", () => {
  /** Every row naming a line of these bills, as `B<n> name unit-price off amount of quantity`, `n`
   * the bill's place in `billIds`. */
  async function takenAcross(billIds: readonly string[]): Promise<string[]> {
    const ids = new Map<string, string>();
    for (const [index, billId] of billIds.entries())
      for (const row of await rowsOf(venue, billId))
        ids.set(row.id, `B${index + 1} ${row.name} ${row.unitPriceGross}`);
    const rows = await inTx(venue, (tx) => tx.select().from(adjustmentLines));
    return rows
      .filter((row) => ids.has(row.lineId))
      .map(
        (row) =>
          `${ids.get(row.lineId)} off ${centsToDecimal(row.reduction)} of ${thousandthsToDecimal(row.quantity)}`,
      )
      .sort();
  }

  /** 10% off the bill's line of three burgers, as one unbound line, written as its invoice writes
   * it; answers its id. */
  async function tenOffThreeBurgers(bill: Bill): Promise<string> {
    const [line] = await dishesNamed(bill.billId, "Burger");
    await adjust(bill.billId, { ...tenOff, lineId: line! });
    await crystallised(venue, bill.billId);
    return line!;
  }

  const takenFromThree = "Burger 10.80 off 3.60 of 3.000";

  /** Three burgers as one unbound line waiting in a held group, 10% off. */
  async function heldThree(): Promise<Bill & { line: string }> {
    const bill = await inTx(venue, async (tx) => {
      const seatedBill = await seated(tx);
      const round = await priceTabRound(
        tx,
        venue.cfg,
        seatedBill.billId,
        roundOf(burgers("3")),
        "checked",
      );
      await insertTabRound(tx, venue.cfg, round, round.rows);
      const groupId = await startGroup(
        tx,
        seatedBill.partyId,
        "hold",
        venue.staffId,
        "next_course",
      );
      await tx
        .update(workingOrderLines)
        .set({ groupId })
        .where(eq(workingOrderLines.workingOrderId, seatedBill.billId));
      await bumpRevision(tx, [seatedBill.billId]);
      return seatedBill;
    });
    return { ...bill, line: await tenOffThreeBurgers(bill) };
  }

  it("A803 portions: a course move of one unit carries its row to the unit moved", async () => {
    const bill = await heldThree();
    await inTx(venue, async (tx) =>
      moveLinesToGroup(
        tx,
        venue.cfg,
        bill.partyId,
        [{ lineId: bill.line, quantity: "1.000" }],
        "new",
        {
          submissionId: randomUUID(),
          expectedPartyRevision: await partyRevision(tx, bill.partyId),
          operatorId: venue.managerId,
          expectedEdits: [await readBillEditState(tx, bill.billId)],
        },
      ),
    );

    expect(await dishesNamed(bill.billId, "Burger")).toHaveLength(2);
    expect(await takenAcross([bill.billId])).toEqual([
      `B1 ${takenFromThree}`,
      `B1 ${takenFromThree}`,
    ]);
  });

  it("A803 portions: a held line split into its units carries its row to every unit", async () => {
    const bill = await heldThree();
    await inTx(venue, async (tx) =>
      splitHeldLineIntoUnits(tx, venue.cfg, bill.partyId, bill.line, {
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(tx, bill.partyId),
        operatorId: venue.managerId,
        expectedEdit: await readBillEditState(tx, bill.billId),
      }),
    );

    expect(await dishesNamed(bill.billId, "Burger")).toHaveLength(3);
    expect(await takenAcross([bill.billId])).toEqual(Array(3).fill(`B1 ${takenFromThree}`));
  });

  it("A803 portions: a discount on part of a pizza line carries the earlier discount's rows to the pizza and the olives it carves off", async () => {
    const { billId } = await groupedBill([{ name: "Pizza", quantity: "2", olives: 1 }]);
    const [line] = await dishesNamed(billId, "Pizza");
    await adjust(billId, { ...tenOff, lineId: line! });
    await crystallised(venue, billId);
    await adjust(billId, { ...tenOff, lineId: line!, quantity: "1" });

    expect(await takenOn(billId)).toEqual([
      [
        "Olives 1.21 off 0.30 of 2.000",
        "Olives 1.35 off 0.30 of 2.000",
        "Pizza 7.29 off 1.80 of 2.000",
        "Pizza 8.10 off 1.80 of 2.000",
      ],
      ["Olives 1.21 off 0.14 of 1.000", "Pizza 7.29 off 0.81 of 1.000"],
    ]);
  });

  it("A803 portions: a second carve off the same line carries the original's row again, so the three parts' rows each read one third of it at their quantity", async () => {
    const bill = await groupedBill(burgers("3"));
    await tenOffThreeBurgers(bill);
    const second = await inTx(venue, (tx) =>
      splitCut(tx, bill.billId, [{ lineNo: 1, quantity: "1" }]),
    );
    const third = await inTx(venue, (tx) =>
      splitCut(tx, bill.billId, [{ lineNo: 1, quantity: "1" }]),
    );
    const billIds = [bill.billId, second.billId, third.billId];

    expect(await takenAcross(billIds)).toEqual([
      `B1 ${takenFromThree}`,
      `B2 ${takenFromThree}`,
      `B3 ${takenFromThree}`,
    ]);
    // Each row prorated by its line's quantity now.
    const quantityNow = new Map<string, number>();
    for (const billId of billIds)
      for (const row of await rowsOf(venue, billId))
        quantityNow.set(row.id, Number(row.quantity) * 1000);
    const rows = await inTx(venue, (tx) => tx.select().from(adjustmentLines));
    const standing = rows
      .filter((row) => quantityNow.has(row.lineId))
      .map((row) => (row.reduction * quantityNow.get(row.lineId)!) / row.quantity);
    expect(standing).toEqual([120, 120, 120]);
  });
});

describe("A803 portions: a cancel on a row of identical portions", () => {
  const burgerRow = (quantity: string): RoundLine[] => [{ name: "Burger", quantity }, bread];

  async function newJobs<T>(work: () => Promise<T>): Promise<{ result: T; jobs: string[][] }> {
    const before = new Set(
      (await inTx(venue, (tx) => tx.select({ id: printJobs.id }).from(printJobs))).map(
        ({ id }) => id,
      ),
    );
    const result = await work();
    const jobs = (await inTx(venue, (tx) => tx.select().from(printJobs)))
      .filter((job) => !before.has(job.id))
      .map((job) => printedLines(job.payload).filter((line) => / × /.test(line)));
    return { result, jobs };
  }

  type CancelAsk = Pick<CancelItemAsk, "quantity" | "outcome"> &
    Partial<Pick<CancelItemAsk, "refundHandoff" | "preparationStarted" | "lineIds">>;

  function cancelOn(bill: Bill, lineId: string, ask: CancelAsk) {
    return inTx(venue, async (tx) => {
      const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
      const [order] = await tx
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.billId));
      return cancelItem(
        tx,
        venue.cfg,
        bill.partyId,
        lineId,
        {
          admission: testTradingAdmission(),
          expectedEdit: await readBillEditState(tx, bill.billId),
          reasonId: venue.reasonId.houseVoid,
          expectedPartyRevision: party!.revision,
          expectedBillRevision: order!.revision,
          expectedContext: await readCancellationContext(tx, bill.partyId, lineId, ask.lineIds),
          submissionId: randomUUID(),
          ...ask,
        },
        venue.managerId,
      );
    });
  }

  async function paid(bill: Bill) {
    const rows = await rowsOf(venue, bill.billId);
    const due = toScale(sumDecimals(rows.map((row) => decimal(row.lineTotal))), 2);
    await paySavedBillInCash(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      {
        personId: venue.staffId,
        sessionId: await openTillSession(venue.db, {
          deviceId: venue.cfg.origin.deviceId,
          personId: venue.staffId,
        }),
      },
      bill.billId,
      due,
    );
    const [sale] = await inTx(venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, bill.billId)),
    );
    const [tender] = await inTx(venue, (tx) =>
      tx.select().from(tenders).where(eq(tenders.saleId, sale!.id)),
    );
    return { saleId: sale!.id, tenderId: tender!.id };
  }

  async function capOf(adjustmentId: string) {
    const [row] = await inTx(venue, (tx) =>
      tx.select().from(adjustments).where(eq(adjustments.id, adjustmentId)),
    );
    return row!.refundValue;
  }

  async function refundLinked(
    sale: { saleId: string; tenderId: string },
    appliedAmount: string,
    cancellationIds: string[],
  ) {
    const answer = await send(
      venue.app,
      venue.cookie.manager,
      "POST",
      `/api/transactions/${sale.saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: sale.tenderId,
        appliedAmount,
        tipAmount: "0.00",
        reason: "Dish never served",
        cancellationIds,
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const links = await inTx(venue, (tx) =>
      tx
        .select()
        .from(adjustmentRefunds)
        .where(eq(adjustmentRefunds.refundId, (answer.json as { id: string }).id)),
    );
    return links.map((row) => ({ adjustmentId: row.adjustmentId, amount: row.amount }));
  }

  const cancelledOf = (lineIds: readonly string[]) =>
    inTx(venue, async (tx) =>
      Object.fromEntries(
        (await tx.select().from(lineServiceCancellations))
          .filter((row) => lineIds.includes(row.lineId))
          .map((row) => [row.lineId, row.quantity]),
      ),
    );

  /** The cancel the bill recorded, its line named by position in `members`. */
  async function cancelRecord(billId: string, members: readonly string[]) {
    const records = (await recordedOn(billId)).filter((row) => row.action === "cancel");
    expect(records).toHaveLength(1);
    const [record] = records;
    return {
      line: members.indexOf(record!.lineId!),
      quantity: record!.quantity,
      lineQuantity: record!.lineQuantity,
      reduction: record!.reduction,
      nominalValue: record!.nominalValue,
      stage: record!.stage,
    };
  }

  it("A803 portions: cancelling 2 of a row of three fired burgers removes the last two, records one cancel of 2 on the row's first portion, and prints one VOID 2 × BURG slip, as one line of three does", async () => {
    const grouped = await groupedBill(burgerRow("3"));
    const portions = await portionsBill(burgerRow("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const members = await dishesNamed(portions.billId, "Burger");

    const today = await newJobs(() =>
      adjust(grouped.billId, { lineId: line!, action: "cancel", quantity: "2" }),
    );
    const row = await newJobs(() =>
      adjust(portions.billId, {
        lineId: members[0]!,
        lineIds: members,
        action: "cancel",
        quantity: "2",
      }),
    );

    expect(today.jobs).toHaveLength(1);
    expect(today.jobs[0]!.join("\n")).toContain("2 × BURG");
    expect(row.jobs).toEqual(today.jobs);
    expect(await dishesNamed(portions.billId, "Burger")).toEqual([members[0]]);
    expect(await cancelRecord(portions.billId, members)).toEqual({
      ...(await cancelRecord(grouped.billId, [line!])),
      line: 0,
    });
    expect((await rowsOf(venue, portions.billId)).map((r) => r.lineTotal)).toEqual(
      (await rowsOf(venue, grouped.billId)).map((r) => r.lineTotal),
    );
  });

  /** A bill whose lines wait in one held group whose HOLD paper printed. */
  function heldPrinted(lines: RoundLine[], bound: boolean): Promise<Bill> {
    return inTx(venue, async (tx) => {
      const bill = await seated(tx);
      if (bound) await addPortionRound(tx, venue.cfg, bill.billId, roundOf(lines));
      else {
        const round = await priceTabRound(tx, venue.cfg, bill.billId, roundOf(lines), "checked");
        await insertTabRound(tx, venue.cfg, round, round.rows);
      }
      const groupId = await startGroup(tx, bill.partyId, "hold", venue.staffId, "next_course");
      const stored = await tx
        .update(workingOrderLines)
        .set({ groupId })
        .where(eq(workingOrderLines.workingOrderId, bill.billId))
        .returning({ ...fireableLineColumns, groupId: workingOrderLines.groupId });
      await fireLines(
        tx,
        venue.cfg,
        bill.billId,
        stored.map((row) => ({ ...row, hold: true, release: false })),
      );
      await printHoldTickets(tx, venue.cfg, [groupId]);
      await bumpRevision(tx, [bill.billId]);
      return bill;
    });
  }

  it("A803 portions: a not-started cancel of 2 of a held row of three prints one HOLD LIFTED of 2 and records two cancelled portion events", async () => {
    await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: true }));
    try {
      const grouped = await heldPrinted(burgerRow("3"), false);
      const portions = await heldPrinted(burgerRow("3"), true);
      const [line] = await dishesNamed(grouped.billId, "Burger");
      const members = await dishesNamed(portions.billId, "Burger");

      const today = await newJobs(() =>
        cancelOn(grouped, line!, { quantity: "2", outcome: "remove_charge" }),
      );
      const row = await newJobs(() =>
        cancelOn(portions, members[0]!, {
          quantity: "2",
          outcome: "remove_charge",
          lineIds: members,
        }),
      );

      expect(today.jobs).toHaveLength(1);
      expect(today.jobs[0]!.join("\n")).toContain("2 × BURG");
      expect(row.jobs).toEqual(today.jobs);
      expect(await dishesNamed(portions.billId, "Burger")).toEqual([members[0]]);
      const events = await inTx(venue, (tx) =>
        tx
          .select({ kind: orderEvents.kind })
          .from(orderEvents)
          .where(eq(orderEvents.fromOrderId, portions.billId)),
      );
      expect(events).toEqual([{ kind: "dish.cancelled" }, { kind: "dish.cancelled" }]);
    } finally {
      await inTx(venue, (tx) => setStationPrinting(tx, { printHeldWork: false }));
    }
  });

  it("A803 portions: a started cancel of 2 of a fired row of three passes the row on: it removes the last two and records one cancel of 2 on the row's first portion", async () => {
    const grouped = await groupedBill(burgerRow("3"));
    const portions = await portionsBill(burgerRow("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const members = await dishesNamed(portions.billId, "Burger");
    const ask = { quantity: "2", outcome: "remove_charge", preparationStarted: true } as const;

    await cancelOn(grouped, line!, ask);
    await cancelOn(portions, members[0]!, { ...ask, lineIds: members });

    expect(await dishesNamed(portions.billId, "Burger")).toEqual([members[0]]);
    const voids = async (billId: string) =>
      (await inTx(venue, (tx) => listStationNotices(tx, venue.stationId)))
        .filter((notice) => notice.workingOrderId === billId)
        .map(({ kind, lineName, quantity, wasStarted }) => ({
          kind,
          lineName,
          quantity,
          wasStarted,
        }));
    expect(await voids(grouped.billId)).toEqual([
      { kind: "void", lineName: "BURG", quantity: "2.000", wasStarted: true },
    ]);
    expect(await voids(portions.billId)).toEqual(await voids(grouped.billId));
    expect(await cancelRecord(portions.billId, members)).toEqual({
      ...(await cancelRecord(grouped.billId, [line!])),
      line: 0,
    });
  });

  it("A803 portions: a keep-charge cancel of 1 of a paid row of three burgers, refund ticked, caps €12.00 and links the row's first portion; a second one naming the two not cancelled caps €12.00 too; a €20.00 refund naming both links 1200 and 800", async () => {
    const bill = await portionsBill(burgerRow("3"));
    const members = await dishesNamed(bill.billId, "Burger");
    const sale = await paid(bill);

    const first = await cancelOn(bill, members[0]!, {
      quantity: "1",
      outcome: "keep_charge",
      refundHandoff: true,
      lineIds: members,
    });
    expect(first.refundLinks).toEqual([{ lineId: members[0], adjustmentId: expect.any(String) }]);
    const one = first.refundLinks![0]!.adjustmentId;
    expect(await cancelledOf(members)).toEqual({ [members[2]!]: 1000 });

    const second = await cancelOn(bill, members[0]!, {
      quantity: "1",
      outcome: "keep_charge",
      refundHandoff: true,
      lineIds: members.slice(0, 2),
    });
    const two = second.refundLinks![0]!.adjustmentId;
    expect(await cancelledOf(members)).toEqual({ [members[1]!]: 1000, [members[2]!]: 1000 });

    expect([await capOf(one), await capOf(two)]).toEqual([1200, 1200]);
    expect(await refundLinked(sale, "20.00", [one, two])).toEqual([
      { adjustmentId: one, amount: 1200 },
      { adjustmentId: two, amount: 800 },
    ]);
  });

  it("A803 portions: a keep-charge cancel of 1 of a row of three records one cancel on the row's first portion with the row's count, as one line of three does", async () => {
    const grouped = await groupedBill(burgerRow("3"));
    const portions = await portionsBill(burgerRow("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const members = await dishesNamed(portions.billId, "Burger");
    const ask = { quantity: "1", outcome: "keep_charge", preparationStarted: true } as const;

    await cancelOn(grouped, line!, ask);
    await cancelOn(portions, members[0]!, { ...ask, lineIds: members });

    expect(await cancelRecord(portions.billId, members)).toEqual({
      ...(await cancelRecord(grouped.billId, [line!])),
      line: 0,
    });
  });

  it("A803 portions: after a don't-charge cancel of 1 of a row of seven, a keep-charge cancel of 1 is valued €12.00 and a €12.00 refund links 1200", async () => {
    const bill = await portionsBill(burgerRow("7"));
    const members = await dishesNamed(bill.billId, "Burger");
    await cancelOn(bill, members[0]!, {
      quantity: "1",
      outcome: "remove_charge",
      lineIds: members,
    });
    const left = await dishesNamed(bill.billId, "Burger");
    expect(left).toEqual(members.slice(0, 6));
    const sale = await paid(bill);

    const answer = await cancelOn(bill, left[0]!, {
      quantity: "1",
      outcome: "keep_charge",
      refundHandoff: true,
      lineIds: left,
    });
    const id = answer.refundLinks![0]!.adjustmentId;
    expect(await capOf(id)).toBe(1200);
    expect(await refundLinked(sale, "12.00", [id])).toEqual([{ adjustmentId: id, amount: 1200 }]);
  });

  it("A803 portions: a request whose lineIds still name an already cancelled portion takes the last one still active", async () => {
    const bill = await portionsBill(burgerRow("3"));
    const members = await dishesNamed(bill.billId, "Burger");
    await paid(bill);
    const ask = { quantity: "1", outcome: "keep_charge", refundHandoff: true } as const;

    await cancelOn(bill, members[0]!, { ...ask, lineIds: members });
    const again = await cancelOn(bill, members[0]!, { ...ask, lineIds: members });

    expect(await cancelledOf(members)).toEqual({ [members[1]!]: 1000, [members[2]!]: 1000 });
    expect(await capOf(again.refundLinks![0]!.adjustmentId)).toBe(1200);
    await expect(
      cancelOn(bill, members[0]!, { quantity: "2", outcome: "keep_charge", lineIds: members }),
    ).rejects.toMatchObject({ code: "adjustment.quantity_invalid" });
  });

  it("A803 portions: a keep-charge cancel of 1 of a row of three discounted 10% caps the refund as one line of three does", async () => {
    const caps = [];
    for (const shape of ["grouped", "portions"] as const) {
      const bill = await (shape === "grouped" ? groupedBill : portionsBill)(burgerRow("3"));
      const members = await dishesNamed(bill.billId, "Burger");
      await adjust(bill.billId, { ...rowOf(members), action: "discount_percent", percentBp: 1000 });
      await paid(bill);
      const answer = await cancelOn(bill, members[0]!, {
        quantity: "1",
        outcome: "keep_charge",
        refundHandoff: true,
        ...(shape === "portions" ? { lineIds: members } : {}),
      });
      caps.push(await capOf(answer.refundLinks![0]!.adjustmentId));
    }
    expect(caps[0]).toBe(1080);
    expect(caps[1]).toBe(caps[0]);
  });

  async function postCancel(
    bill: Bill,
    lineId: string,
    body: Record<string, unknown>,
    cookie = venue.cookie.manager,
  ) {
    const row =
      Array.isArray(body.lineIds) && body.lineIds.every((id) => typeof id === "string")
        ? (body.lineIds as string[])
        : undefined;
    const ask = await inTx(venue, async (tx) => {
      const [party] = await tx.select().from(parties).where(eq(parties.id, bill.partyId));
      const [order] = await tx
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.billId));
      return {
        expectedEdit: await readBillEditState(tx, bill.billId),
        reasonId: venue.reasonId.houseVoid,
        expectedPartyRevision: party!.revision,
        expectedBillRevision: order!.revision,
        expectedContext: await readCancellationContext(tx, bill.partyId, lineId, row),
        submissionId: randomUUID(),
      };
    });
    return send(
      venue.app,
      cookie,
      "POST",
      `/api/parties/${bill.partyId}/lines/${lineId}/cancel-item`,
      { ...ask, ...body },
    );
  }

  it("A803 portions: the cancel-item route takes the row: a started cancel of 2 of a row of three removes the last two", async () => {
    const bill = await portionsBill(burgerRow("3"));
    const members = await dishesNamed(bill.billId, "Burger");
    const answer = await postCancel(bill, members[0]!, {
      quantity: "2",
      outcome: "remove_charge",
      preparationStarted: true,
      lineIds: members,
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await dishesNamed(bill.billId, "Burger")).toEqual([members[0]]);
  });

  it("A803 portions: the cancel-item route checks the approver's PIN for the row before the write lock: a staff member's started cancel of 2 of a row of three under a manager's reason goes through with the manager's PIN", async () => {
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, {
        name: `Manager cancel ${randomUUID()}`,
        names: { en: "Manager cancel" },
        kind: "void",
        actions: ["cancel"],
        maxPercentBp: null,
        maxAmount: null,

        noteRequired: false,
      }),
    );
    const bill = await portionsBill(burgerRow("3"));
    const members = await dishesNamed(bill.billId, "Burger");
    watchDerivationsAndLock(venue.db, PINS.manager);
    const answer = await postCancel(
      bill,
      members[0]!,
      {
        quantity: "2",
        outcome: "remove_charge",
        preparationStarted: true,
        reasonId: reason.id,
        lineIds: members,
        approver: { personId: venue.managerId, pin: PINS.manager },
      },
      venue.cookie.staff,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(watchedDerivationCount()).toBe(1);
    expect(await watchedOrder()).toEqual([]);
    expect(await dishesNamed(bill.billId, "Burger")).toEqual([members[0]]);
    const [record] = (await recordedOn(bill.billId)).filter((row) => row.action === "cancel");
    expect(record).toMatchObject({ approvedBy: venue.managerId, requestedBy: venue.staffId });
  });

  it.each([["a string"], [[1, 2]]])(
    "A803 portions: the cancel-item route refuses lineIds %j management.request_invalid on lineIds",
    async (lineIds) => {
      const bill = await portionsBill(burgerRow("2"));
      const members = await dishesNamed(bill.billId, "Burger");
      const answer = await postCancel(bill, members[0]!, {
        quantity: "1",
        outcome: "remove_charge",
        lineIds,
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toEqual({
        code: "management.request_invalid",
        params: { field: "lineIds" },
      });
    },
  );

  it("A803 portions: a cancel naming a row's olives together is refused management.request_invalid on lineIds, changing nothing", async () => {
    const bill = await portionsBill([{ name: "Pizza", quantity: "3", olives: 1 }]);
    const pizzas = await dishesNamed(bill.billId, "Pizza");
    const olives = (await rowsOf(venue, bill.billId))
      .filter((row) => row.parentLineId !== null)
      .map((row) => row.id);
    expect(olives).toHaveLength(3);
    const before = await rowsOf(venue, bill.billId);
    await expect(
      adjust(bill.billId, { lineId: olives[0]!, lineIds: olives, action: "cancel" }),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "lineIds" } });
    expect(await rowsOf(venue, bill.billId)).toEqual(before);
    expect(pizzas).toHaveLength(3);
  });

  it("A803 portions: a keep-charge cancel sent on the row's second portion records the cancel and the refund link on its first", async () => {
    const bill = await portionsBill(burgerRow("3"));
    const members = await dishesNamed(bill.billId, "Burger");
    await paid(bill);
    const answer = await cancelOn(bill, members[1]!, {
      quantity: "1",
      outcome: "keep_charge",
      refundHandoff: true,
      lineIds: members,
    });
    expect(answer.refundLinks).toEqual([{ lineId: members[0], adjustmentId: expect.any(String) }]);
    expect((await cancelRecord(bill.billId, members)).line).toBe(0);
    expect(await cancelledOf(members)).toEqual({ [members[2]!]: 1000 });
  });

  it("A803 portions: a cancel naming portions of two different rows is refused management.request_invalid on lineIds, changing nothing", async () => {
    const bill = await portionsBill([
      { name: "Burger", quantity: "2" },
      { name: "Croquettes", quantity: "2" },
    ]);
    const burgersHere = await dishesNamed(bill.billId, "Burger");
    const croquetteLineIds = await dishesNamed(bill.billId, "Croquettes");
    const before = await rowsOf(venue, bill.billId);
    for (const outcome of ["remove_charge", "keep_charge"] as const) {
      await expect(
        cancelOn(bill, burgersHere[0]!, {
          quantity: "1",
          outcome,
          preparationStarted: true,
          lineIds: [burgersHere[0]!, croquetteLineIds[0]!],
        }),
      ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "lineIds" } });
    }
    expect(await rowsOf(venue, bill.billId)).toEqual(before);
    for (const [lineIds, outcome] of [
      [burgersHere, "remove_charge"],
      [croquetteLineIds, "keep_charge"],
    ] as const) {
      await cancelOn(bill, lineIds[0]!, {
        quantity: "1",
        outcome,
        preparationStarted: true,
        lineIds,
      });
    }
    expect((await recordedOn(bill.billId)).map((row) => row.action)).toEqual(["cancel", "cancel"]);
    expect(await cancelledOf(croquetteLineIds)).toEqual({ [croquetteLineIds[1]!]: 1000 });
  });

  /** The till's cancellation read, naming the row's portions when `lineIds` is given. */
  async function cancellationRead(bill: Bill, lineId: string, lineIds?: readonly string[]) {
    const query = (lineIds ?? []).map((id) => `lineIds=${id}`).join("&");
    const answer = await send(
      venue.app,
      venue.cookie.manager,
      "GET",
      `/api/parties/${bill.partyId}/lines/${lineId}/cancellation${query === "" ? "" : `?${query}`}`,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer.json as {
      context: { stage: string; components: { lineId: string; id: string | null }[] };
      refundValue?: { quantity: string; gross: string };
    };
  }

  it("A803 portions: the cancellation read for a row lists every portion's components and the row's refund value, its count and summed gross, as one line of three's", async () => {
    const grouped = await groupedBill(burgerRow("3"));
    const portions = await portionsBill(burgerRow("3"));
    const [line] = await dishesNamed(grouped.billId, "Burger");
    const members = await dishesNamed(portions.billId, "Burger");
    await paid(grouped);
    await paid(portions);

    const today = await cancellationRead(grouped, line!);
    const row = await cancellationRead(portions, members[1]!, members);

    expect(row.context.components.map((component) => component.lineId).sort()).toEqual(
      [...members].sort(),
    );
    expect(row.context.components.every((component) => component.id !== null)).toBe(true);
    expect(row.context.stage).toBe(today.context.stage);
    expect(today.refundValue).toEqual({ quantity: "3.000", gross: "36.00" });
    expect(row.refundValue).toEqual(today.refundValue);
  });

  it("A803 portions: a cancel against a row's stale cancellation read is refused tab.cancel_context_changed, changing nothing", async () => {
    const bill = await portionsBill(burgerRow("3"));
    const members = await dishesNamed(bill.billId, "Burger");
    const read = await cancellationRead(bill, members[0]!, members);
    await serve(bill.billId, members[2]!);
    const before = await rowsOf(venue, bill.billId);

    const answer = await postCancel(bill, members[0]!, {
      quantity: "1",
      outcome: "remove_charge",
      preparationStarted: true,
      lineIds: members,
      expectedContext: read.context,
    });

    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toMatchObject({ code: "tab.cancel_context_changed" });
    expect(await rowsOf(venue, bill.billId)).toEqual(before);
  });

  it.each([
    { ticketGrouping: "combined", hold: false, burgerLines: ["3 × BURG"] },
    { ticketGrouping: "separate", hold: false, burgerLines: ["1 × BURG", "1 × BURG", "1 × BURG"] },
    { ticketGrouping: "separate", hold: true, burgerLines: ["1 × BURG", "1 × BURG", "1 × BURG"] },
  ] as const)(
    "Finish table keeps per-dish cancellations and prints one $ticketGrouping slip (held=$hold)",
    async ({ ticketGrouping, hold, burgerLines }) => {
      await inTx(venue, (tx) => setStationPrinting(tx, { ticketGrouping, printHeldWork: hold }));
      onTestFinished(() =>
        inTx(venue, (tx) =>
          setStationPrinting(tx, { ticketGrouping: "combined", printHeldWork: false }),
        ),
      );
      const bill = hold
        ? await heldPrinted(burgerRow("3"), true)
        : await portionsBill(burgerRow("3"));
      const members = await dishesNamed(bill.billId, "Burger");
      await paid(bill);
      const args = async () => ({
        partyId: bill.partyId,
        expectedPartyRevision: await inTx(venue, (tx) => partyRevision(tx, bill.partyId)),
        operatorId: venue.managerId,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, bill.billId))],
        submissionId: randomUUID(),
      });
      const first = await args();
      const listed = await inTx(venue, (tx) =>
        finishPartyService(tx, venue.cfg, { ...first, admission: testTradingAdmission() }),
      ).then(
        () => [],
        (error: { code: string; params: { dishes: UnservedDish[] } }) => {
          expect(error.code).toBe("party.unserved_dishes");
          return error.params.dishes;
        },
      );
      const burgersListed = listed.filter((dish) => members.includes(dish.lineId));
      expect(burgersListed.map((dish) => [dish.lineId, dish.quantity])).toEqual(
        members.map((id) => [id, "1.000"]),
      );

      const confirmed = await args();
      const { jobs } = await newJobs(() =>
        inTx(venue, (tx) =>
          finishPartyService(tx, venue.cfg, {
            admission: testTradingAdmission(),
            ...confirmed,
            cancellations: listed.map((dish) => ({
              lineId: dish.lineId,
              quantity: dish.quantity,
              expectedBillRevision: dish.billRevision,
              expectedContext: dish.context,
              preparationStarted: !hold && dish.lineId === members[1],
              reasonId: venue.reasonId.houseVoid,
            })),
          }),
        ),
      );

      const cancels = (await recordedOn(bill.billId)).filter(
        (record) => record.action === "cancel",
      );
      expect(
        cancels
          .filter((record) => members.includes(record.lineId!))
          .map((record) => [members.indexOf(record.lineId!), record.quantity]),
      ).toEqual([
        [0, 1000],
        [1, 1000],
        [2, 1000],
      ]);
      expect(
        jobs
          .map((job) => job.filter((printed) => printed.includes("BURG")))
          .filter((job) => job.length > 0),
      ).toEqual([burgerLines]);
      if (!hold) {
        const notices = await inTx(venue, (tx) => listStationNotices(tx, venue.stationId));
        expect(
          notices
            .filter(
              (notice) =>
                notice.workingOrderId === bill.billId &&
                notice.kind === "void" &&
                notice.lineName === "BURG",
            )
            .map(({ quantity, wasStarted }) => [quantity, wasStarted])
            .sort(),
        ).toEqual([
          ["1.000", true],
          ["2.000", false],
        ]);
      }
    },
  );
});

describe("A803 portions: a whole-bill discount that prices a row two ways records today's split (plan D33)", () => {
  it("A803 portions: S4 — 30% off a row of three bottles, then €0.01 off the bill leaves them at two prices and records the split; 30% more on the cheaper bottle asks, as today", async () => {
    const lines = [{ name: "Bottle", quantity: "3" }];
    const grouped = await groupedBill(lines);
    const portions = await portionsBill(lines);
    const [line] = await dishesNamed(grouped.billId, "Bottle");
    const row = await dishesNamed(portions.billId, "Bottle");
    await adjust(grouped.billId, crew({ lineId: line! }, undefined, 3000));
    await adjust(portions.billId, crew(rowOf(row), undefined, 3000));
    const cent: Ask = { action: "discount_amount", amount: "0.01" };
    await adjust(grouped.billId, cent);
    await adjust(portions.billId, cent);
    await crystallised(venue, grouped.billId);
    await crystallised(venue, portions.billId);

    expect(await pricesOf(portions.billId)).toEqual([
      ["Bottle", "21.00", "30.00"],
      ["Bottle", "21.00", "30.00"],
      ["Bottle", "20.99", "30.00"],
    ]);
    const [carved] = (await dishesNamed(grouped.billId, "Bottle")).slice(1);
    // Written in one transaction, often in one millisecond, so found by what they name.
    const onBill = async (billId: string) => {
      const records = await recordedOn(billId);
      expect(records.map((record) => record.lineId === null).sort()).toEqual([false, true]);
      return records.find((record) => record.lineId === null);
    };
    expect(await onBill(grouped.billId)).toMatchObject({
      splits: [{ from: line, to: carved }],
    });
    expect(await onBill(portions.billId)).toMatchObject({
      splits: [{ from: row[0], to: row[2] }],
    });

    const today = await asked(grouped.billId, crew({ lineId: carved! }, undefined, 3000));
    expect(today).toEqual(ASKS);
    expect(await asked(portions.billId, crew({ lineId: row[2]! }, undefined, 3000))).toEqual(today);
  });

  it("A803 portions: a full invoice marks the croquettes a bill discount split as one family, and not a dish only its own discount touched", async () => {
    const lines = [{ name: "Burger" }, { name: "Croquettes", quantity: "3" }];
    const outcome = async (bill: Bill) => {
      const [burger] = await dishesNamed(bill.billId, "Burger");
      await adjust(bill.billId, { ...tenOff, lineId: burger! });
      await adjust(bill.billId, tenOff);
      await crystallised(venue, bill.billId);
      return invoiceOf(bill.billId);
    };
    const today = await outcome(await groupedBill(lines));
    expect(today.map((one) => [one.descriptions["es-ES"], one.dishFamily])).toEqual([
      ["Beef burger", undefined],
      ["Ham croquettes", 1],
      ["Ham croquettes", 1],
    ]);

    expect(invoiceRows(await outcome(await portionsBill(lines)))).toEqual(invoiceRows(today));
  });
});

describe("A803 portions: the extras of a row of identical portions", () => {
  /** A Focaccia offering the Olives, at one price, from two extras lists, and the two lists. */
  async function focacciaWithTwoLists() {
    return inTx(venue, async (tx) => {
      const [pizza] = await tx
        .select({ categoryId: products.categoryId })
        .from(products)
        .where(eq(products.name, "Pizza"));
      const focaccia = await createProduct(tx, {
        categoryId: pizza!.categoryId,
        name: `Focaccia ${randomUUID()}`,
        pricingUnit: "each",
        unitPrice: "6.00",
      });
      const list = (name: string) =>
        createExtraList(
          tx,
          {
            name,
            customerName: null,
            kitchenName: null,
            minPicks: 0,
            maxPicks: null,
            active: true,
            items: [
              { productId: venue.olivesId, maxQuantity: 2, preselected: false, price: "1.50" },
            ],
          },
          venue.cfg.locale,
        );
      const toppings = await list(`Toppings ${randomUUID()}`);
      const sides = await list(`Sides ${randomUUID()}`);
      await writeProductModifiers(tx, focaccia.id, [
        { kind: "extras", id: toppings.id },
        { kind: "extras", id: sides.id },
      ]);
      const offers = await offerProducts(tx, { zone: "tables" });
      return { menuItemId: offers.offerFor(focaccia.id), lists: [toppings.id, sides.id] };
    });
  }

  it.each([false, true])(
    "A803 portions: one list's olives on a row of two held focaccias, each with the olives of both lists, are discounted together, one focaccia's re-added=%s",
    async (readded) => {
      const { menuItemId, lists } = await focacciaWithTwoLists();
      const olives = (listIds: string[]) =>
        listIds.map((listId) => ({
          listId,
          picks: [{ productId: venue.olivesId, quantity: 1 }],
        }));
      const billId = await inTx(venue, async (tx) => {
        const bill = await seated(tx);
        await addPortionRound(tx, venue.cfg, bill.billId, [
          { menuItemId, quantity: "2", extras: olives(lists) },
        ]);
        return bill.billId;
      });
      if (readded) {
        // Taking the first list's olives off the second focaccia and putting them back stores
        // them after the other list's.
        const second = (await rowsOf(venue, billId)).filter((row) => row.parentLineId === null)[1]!;
        for (const extras of [olives([lists[1]!]), olives(lists)])
          await inTx(venue, async (tx) =>
            updateOrderLine(
              tx,
              venue.cfg,
              billId,
              second.lineNo,
              { portionLineNos: [], extras },
              await readOrderRevision(tx, billId),
              {
                admission: testTradingAdmission(),
                operatorId: venue.staffId,
                expectedEdit: await readBillEditState(tx, billId),
              },
            ),
          );
      }
      const stored = await inTx(venue, (tx) =>
        tx
          .select({ id: workingOrderLines.id, listId: workingOrderLines.extraListId })
          .from(workingOrderLines)
          .where(
            and(
              eq(workingOrderLines.workingOrderId, billId),
              eq(workingOrderLines.productId, venue.olivesId),
            ),
          )
          .orderBy(asc(workingOrderLines.lineNo)),
      );
      expect(stored.map((row) => lists.indexOf(row.listId!))).toEqual(
        readded ? [0, 1, 1, 0] : [0, 1, 0, 1],
      );
      const toppings = stored.filter((row) => row.listId === lists[0]).map((row) => row.id);

      expect(
        await refusalOf(billId, { ...tenOff, lineId: toppings[0]!, lineIds: toppings }),
      ).toBeNull();
      expect(await recordedOn(billId)).toMatchObject([{ lineId: toppings[0] }]);
    },
  );
});

describe("the preview's bill total", () => {
  const totalOf = async (billId: string) =>
    (await rowsOf(venue, billId)).reduce(
      (sum, row) => sum + Math.round(Number(row.lineTotal) * 100),
      0,
    );

  it.each<
    [
      string,
      RoundLine[],
      string,
      Omit<Ask, "lineId" | "lineIds">,
      number | { line: number; row: number },
    ]
  >([
    [
      "one of three pizzas with an olive each comped",
      [{ name: "Pizza", quantity: "3", olives: 1 }],
      "Pizza",
      { action: "comp", quantity: "1" },
      2100,
    ],
    [
      "5.26 off one of three pizzas with an olive each",
      [{ name: "Pizza", quantity: "3", olives: 1 }],
      "Pizza",
      { action: "discount_amount", amount: "5.26", quantity: "1" },
      2624,
    ],
    [
      "10% off three croquettes at 3.33",
      [{ name: "Croquettes", quantity: "3" }],
      "Croquettes",
      { action: "discount_percent", percentBp: 1000 },
      // One line takes €1.00; a row 10% of each portion, €0.33 rounded half up (spec 6.1, 7.1).
      { line: 899, row: 900 },
    ],
  ])(
    "is the total the apply leaves, today's line and portions alike: %s",
    async (_, lines, dish, ask, shapes) => {
      for (const bound of [false, true]) {
        const after = typeof shapes === "number" ? shapes : bound ? shapes.row : shapes.line;
        const { billId } = bound ? await portionsBill(lines) : await groupedBill(lines);
        const ids = await dishesNamed(billId, dish);
        const full: Ask = { ...ask, ...(bound ? rowOf(ids) : { lineId: ids[0]! }) };
        const before = await totalOf(billId);
        const preview = await inTx(venue, async (tx) =>
          previewAdjustment(tx, venue.cfg, await argsFor(tx, billId, full), venue.venueLocale),
        );
        await adjust(billId, full);
        await crystallised(venue, billId);
        expect(await totalOf(billId), `bound ${bound}`).toBe(after);
        expect(preview.billTotal, `bound ${bound}`).toEqual({
          before: (before / 100).toFixed(2),
          after: (after / 100).toFixed(2),
        });
      }
    },
  );
});
