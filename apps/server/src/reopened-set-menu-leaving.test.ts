import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { recordCustomerReissue, recordReissue, recordReplacement } from "@waitron/core";
import {
  readLiveSeriesIdTx,
  saleLines,
  sales,
  taxpayer,
  type Transaction,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { closeReopenedBill } from "./bill-reopen-close.js";
import {
  moveItemsToNewBill,
  payForItems,
  previewPayForItems,
  type ItemPick,
} from "./pay-for-items.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { readOrderRevision } from "./working-order-context.js";
import { splitLinesWithinOrder } from "./working-order-transfer.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { reopenBillAsTill } from "./testing/reopen-bill.js";
import {
  addSpecDish,
  addSpecDishesToFullMenu,
  compSpecLine,
  discountSpecLine,
  makeSpecRowOfTwo,
  printSpecBill,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specLineId,
  specPayRequest,
  type SpecDish,
  type SpecExtra,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { expectCorrectedRowsAddUp, expectCorrectionsAddUp } from "./testing/corrected-rows.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import { expectNoDishOnTwoLiveReceipts } from "./testing/live-receipts.js";
import { expectZeroSubstitution } from "./testing/zero-substitution.js";
import "./errors.js";

let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let ham: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    ham = await addSpecDish(spec, "Ham", "12.00", 300);
    await db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
  },
});

type Bill = { partyId: string; tabId: string };

const HARBOUR = {
  taxId: "B12345674",
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

/** A bill at a fresh table holding `dishes` from the full menu and `items` by name, each ordered as
 * one line of `quantity`, unprinted. */
async function billWith(
  dishes: (SpecDish | "Ham")[],
  items: string[] = [],
  soupExtras: SpecExtra[] = [],
  quantity = "1",
): Promise<Bill> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: [
            ...dishes.map((dish) => ({
              menuItemId: dish === "Ham" ? ham : ordinary[dish],
              ...(dish === "Soup" && soupExtras.length > 0 ? { extras: soupExtras } : {}),
            })),
            ...items.map((name) => ({ menuItemId: venue.item(name) })),
          ].map((line) => ({ ...line, quantity })),
          release: "fire",
        },
      ],
    }),
  );
  return bill;
}

async function served(bill: Bill): Promise<Bill> {
  await serveSpecBill(spec, bill.partyId, bill.tabId);
  return bill;
}

/** Prints the bill; answers its receipt. */
async function printed(bill: Bill): Promise<string> {
  return (await printSpecBill(spec, bill.partyId, bill.tabId)).saleId;
}

/** The bill's first dish line of each name. */
function linesOf(bill: Bill, names: string[]): Promise<string[]> {
  return Promise.all(names.map((name) => specLineId(spec, bill.tabId, name)));
}

async function ticketOf(saleId: string, correcting: boolean) {
  const [own] = correcting
    ? await venue.db.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, saleId))
    : [{ id: saleId }];
  return inTx(venue, (tx) => readTransactionReceipt(venue.backend, tx, venue.cfg, own!.id));
}

/** What the receipt `saleId` prints, row by row: name, quantity, gross and adjustment kinds; for the
 * correction of the receipt `correcting` when that is given, with its base and unit price before VAT
 * for `net`. */
async function printedRows(saleId: string, correcting = false, net?: "net") {
  const ticket = await ticketOf(saleId, correcting);
  return ticket.lines.map((row) => [
    Object.values(row.descriptions)[0],
    row.quantity,
    row.gross,
    ...(net === undefined ? [] : [row.net?.base, row.net?.unitPrice]),
    ...(row.adjustments ?? []).map(({ kind, amount }) => `${kind} ${amount}`),
  ]);
}

/** Chooses a full invoice naming HARBOUR for the unprinted bill. */
async function chooseFullInvoice(bill: Bill): Promise<void> {
  await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, bill.tabId, {
    revision: await inTx(venue, (tx) => readOrderRevision(tx, bill.tabId)),
    invoiceType: "F1",
    recipient: HARBOUR,
  });
}

/** Reopens the printed bill. */
async function reopened(bill: Bill): Promise<void> {
  const [{ revision }] = await venue.db
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, bill.tabId));
  await inTx(venue, (tx) =>
    reopenBillAsTill(tx, specDeps(spec), venue.cfg, bill.tabId, revision!, {
      personId: venue.operator.personId,
      sessionId: randomUUID(),
    }),
  );
}

/** Moves `names` off the reopened bill to a new bill and prints that bill. */
async function movedAndPrinted(bill: Bill, names: string[]): Promise<string> {
  const lineIds = await linesOf(bill, names);
  const command = await commandFor(venue, bill.partyId);
  const { billId } = await inTx(venue, (tx) =>
    moveDishes(tx, venue.cfg, bill.tabId, null, lineIds, command),
  );
  await printSpecBill(spec, bill.partyId, billId);
  return billId;
}

const ROUTES = {
  /** Pay for items of `names` on the printed bill, in cash. */
  "Pay for items": async (bill: Bill, names: string[], quantity?: string) => {
    const picks: ItemPick[] = (await linesOf(bill, names)).map((lineId) => ({
      lineId,
      ...(quantity === undefined ? {} : { quantity }),
    }));
    const { total } = await previewPayForItems(
      specDeps(spec),
      venue.cfg,
      bill.tabId,
      { picks, method: "cash", tendered: "100.00" },
      venue.operator,
      null,
    );
    const paid = await payForItems(
      specDeps(spec),
      venue.cfg,
      bill.tabId,
      await specPayRequest(spec, bill, picks, {
        method: "cash",
        applied: total,
        tendered: total,
      }),
      venue.operator,
      null,
    );
    return paid.billId;
  },
  /** Reopens the printed bill, moves `names` to a new bill and prints that bill. */
  "a plain move": async (bill: Bill, names: string[]) => {
    await reopened(bill);
    return movedAndPrinted(bill, names);
  },
} as const;

describe.each(Object.keys(ROUTES) as (keyof typeof ROUTES)[])(
  "a set-menu dish leaving a printed bill at an unchanged price, by %s",
  (route) => {
    const leave = ROUTES[route];

    it("files a 0.00 substitution naming the Soup row before the new bill's receipt", async () => {
      const bill = await served(await billWith(["Soup", "Hake"]));
      const receipt = await printed(bill);

      const newBill = await leave(bill, ["Soup"]);

      expect(await inTx(venue, (tx) => storedOrderTotal(tx, newBill))).toBe("6.00");
      await expectZeroSubstitution(venue.db, receipt, newBill, [["Soup", 1000]]);
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect(await printedRows(receipt, true)).toEqual([
        ["Hake", "1", "0.00"],
        ["Daily menu", "1", "14.00"],
      ]);
    });

    it("files an R4 substitution of a full invoice with its own figures when the Soup leaves", async () => {
      const bill = await served(await billWith(["Soup", "Hake"]));
      await chooseFullInvoice(bill);
      const invoice = await printed(bill);

      const newBill = await leave(bill, ["Soup"]);

      await expectZeroSubstitution(venue.db, invoice, newBill, [["Soup", 1000]], {
        record: { type: "R4", purpose: "full_corrective", customer: HARBOUR.taxId },
      });
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      const [corrective] = await venue.db
        .select({ reason: sales.correctionReason })
        .from(sales)
        .where(eq(sales.correctsSaleId, invoice));
      expect(corrective).toEqual({ reason: "other" });
    });

    it("files a 0.00 line for a comped dish moved off, beside the Water it is paid with", async () => {
      const bill = await billWith(["Soup", "Sirloin"], ["Water"]);
      await compSpecLine(spec, bill.tabId, await specLineId(spec, bill.tabId, "Sirloin"));
      const receipt = await printed(await served(bill));

      const newBill = await leave(bill, ["Sirloin", "Water"]);

      await expectZeroSubstitution(venue.db, receipt, newBill, [
        ["Sirloin", 1000],
        ["Water", 1000, -200],
      ]);
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect(await printedRows(receipt)).toEqual([
        ["Soup", "1", "6.00"],
        ["Sirloin", "1", "0.00", "comp 24.00"],
        ["Agua mineral", "1", "2.00"],
      ]);
      expect(await printedRows(receipt, true)).toEqual([["Soup", "1", "6.00"]]);
    });

    it("prints the corrected receipt's rows as the receipt's, less the Soup, when the Soup of a Daily with a supplement leaves", async () => {
      const bill = await served(await billWith(["Soup", "Sirloin"], ["Water"]));
      const receipt = await printed(bill);

      await leave(bill, ["Soup"]);

      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      const rows = [
        ["Sirloin", "1", "5.00"],
        ["Agua mineral", "1", "2.00"],
        ["Daily menu", "1", "14.00"],
      ];
      expect(await printedRows(receipt)).toEqual([["Soup", "1", "0.00"], ...rows]);
      expect(await printedRows(receipt, true)).toEqual(rows);
    });

    it("takes a whole Daily that moved off off the receipt", async () => {
      const bill = await served(await billWith(["Soup", "Hake"], ["Water"]));
      const receipt = await printed(bill);

      const newBill = await leave(bill, ["Soup", "Hake"]);

      await expectZeroSubstitution(venue.db, receipt, newBill, [
        ["Soup", 1000],
        ["Hake", 1000],
        ["Daily menu", 1000, -1400],
      ]);
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect(await printedRows(receipt, true)).toEqual([["Agua mineral", "1", "2.00"]]);
    });

    it("takes one of two Dailies' Soups off, one row of the two", async () => {
      const bill = await served(await billWith(["Soup", "Hake", "Soup", "Hake"]));
      const receipt = await printed(bill);

      expect(
        await venue.db
          .select({ quantity: saleLines.quantity, gross: saleLines.lineGross })
          .from(saleLines)
          .where(and(eq(saleLines.saleId, receipt), eq(saleLines.name, "Soup"))),
      ).toEqual([
        { quantity: 1000, gross: 0 },
        { quantity: 1000, gross: 0 },
      ]);

      const newBill = await leave(bill, ["Soup"]);

      await expectZeroSubstitution(venue.db, receipt, newBill, [["Soup", 1000]]);
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect(await printedRows(receipt, true)).toEqual([
        ["Hake", "1", "0.00"],
        ["Soup", "1", "0.00"],
        ["Hake", "1", "0.00"],
        ["Daily menu", "1", "14.00"],
        ["Daily menu", "1", "14.00"],
      ]);
    });
  },
);

const PART_ROUTES = {
  /** Pay for items of one of the named row's portions on the printed bill, in cash. */
  "Pay for items": (bill: Bill, name: string) => ROUTES["Pay for items"](bill, [name], "1"),
  /** Reopens the printed bill, moves one of the named row's portions to a new bill and prints it. */
  "a plain move": async (bill: Bill, name: string) => {
    await reopened(bill);
    const [line] = await venue.db
      .select({ lineNo: workingOrderLines.lineNo })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, await specLineId(spec, bill.tabId, name)));
    const command = await commandFor(venue, bill.partyId);
    const { billId } = await inTx(venue, async (tx) => {
      const split = await splitLinesWithinOrder(
        tx,
        venue.cfg,
        bill.tabId,
        [{ lineNo: line!.lineNo, quantity: "1" }],
        { splitExtras: true },
      );
      return moveDishes(tx, venue.cfg, bill.tabId, null, [[...split.values()][0]!.id], command);
    });
    await printSpecBill(spec, bill.partyId, billId);
    return billId;
  },
} as const;

describe.each(Object.keys(PART_ROUTES) as (keyof typeof PART_ROUTES)[])(
  "one portion of a receipt row of two leaving the printed bill, by %s",
  (route) => {
    const leave = PART_ROUTES[route];

    it("takes one Soup off a 0.00 row of two before the new bill's receipt", async () => {
      const bill = await billWith(["Soup", "Hake", "Hake"]);
      const soup = await specLineId(spec, bill.tabId, "Soup");
      await makeSpecRowOfTwo(spec, soup, 0);
      const receipt = await printed(await served(bill));
      expect(
        await venue.db
          .select({ quantity: saleLines.quantity, gross: saleLines.lineGross })
          .from(saleLines)
          .where(and(eq(saleLines.saleId, receipt), eq(saleLines.name, "Soup"))),
      ).toEqual([{ quantity: 2000, gross: 0 }]);

      const newBill = await leave(bill, "Soup");

      await expectZeroSubstitution(venue.db, receipt, newBill, [["Soup", 1000]]);
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect((await printedRows(receipt)).find(([name]) => name === "Soup")).toEqual([
        "Soup",
        "2",
        "0.00",
      ]);
      expect((await printedRows(receipt, true)).find(([name]) => name === "Soup")).toEqual([
        "Soup",
        "1",
        "0.00",
      ]);
    });

    it("takes one Water off a charged row of two before the new bill's receipt", async () => {
      const bill = await billWith(["Soup", "Hake"], ["Water"]);
      await makeSpecRowOfTwo(spec, await specLineId(spec, bill.tabId, "Water"), 400);
      const receipt = await printed(await served(bill));

      const newBill = await leave(bill, "Water");

      // A line taking money off a row carries the row's own quantity.
      await expectZeroSubstitution(venue.db, receipt, newBill, [["Water", 2000, -200]]);
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect((await printedRows(receipt, true)).find(([name]) => name === "Agua mineral")).toEqual([
        "Agua mineral",
        "1",
        "2.00",
      ]);
    });
  },
);

it("takes the second Soup of a 0.00 row of two off when a later reopening pays for it", async () => {
  const bill = await billWith(["Soup", "Hake", "Hake"]);
  await makeSpecRowOfTwo(spec, await specLineId(spec, bill.tabId, "Soup"), 0);
  const receipt = await printed(await served(bill));
  const first = await ROUTES["Pay for items"](bill, ["Soup"], "1");

  const second = await ROUTES["Pay for items"](bill, ["Soup"]);

  expect(await inTx(venue, (tx) => storedOrderTotal(tx, second))).toBe("6.00");
  const filed = venue.db.all<{ id: string; corrects: string | null; bill: string | null }>(
    sql`select id, corrects_sale_id as corrects, working_order_id as bill from sales
      where corrects_sale_id = ${receipt} or working_order_id = ${second} order by rowid`,
  );
  expect(filed.map(({ corrects, bill: of }) => [corrects, of])).toEqual([
    [receipt, null],
    [receipt, null],
    [null, second],
  ]);
  expect(
    await venue.db
      .select({
        of: saleLines.correctsLineId,
        quantity: saleLines.quantity,
        gross: saleLines.lineGross,
      })
      .from(saleLines)
      .where(eq(saleLines.saleId, filed[1]!.id)),
  ).toEqual([
    {
      of: (
        await venue.db
          .select({ id: saleLines.id })
          .from(saleLines)
          .where(and(eq(saleLines.saleId, receipt), eq(saleLines.name, "Soup")))
      )[0]!.id,
      quantity: -1000,
      gross: 0,
    },
  ]);
  await withTransaction(venue.db, (tx) =>
    expectNoDishOnTwoLiveReceipts(tx, bill.tabId, first, second),
  );
  expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(2);
});

it("keeps a dish comped whole while the bill was reopened on the corrected receipt, with its comp", async () => {
  const bill = await billWith(["Soup", "Sirloin"], ["Water"]);
  const receipt = await printed(await served(bill));
  await reopened(bill);
  await compSpecLine(spec, bill.tabId, await specLineId(spec, bill.tabId, "Water"));
  await inTx(venue, (tx) =>
    closeReopenedBill(tx, specDeps(spec), venue.cfg, bill.tabId, "printed", {
      personId: venue.operator.personId,
    }),
  );

  expect((await printedRows(receipt, true)).find(([name]) => name === "Agua mineral")).toEqual([
    "Agua mineral",
    "1",
    "0.00",
    "comp 2.00",
  ]);
});

it("keeps a Daily comped whole while the bill was reopened on the corrected receipt, with its comp", async () => {
  const bill = await served(await billWith(["Soup", "Hake"], ["Water"]));
  await printed(bill);
  await reopened(bill);
  await compSpecLine(spec, bill.tabId, await specLineId(spec, bill.tabId, "Daily menu"));
  await inTx(venue, (tx) =>
    closeReopenedBill(tx, specDeps(spec), venue.cfg, bill.tabId, "printed", {
      personId: venue.operator.personId,
    }),
  );

  expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
  const [{ receipt }] = venue.db.all<{ receipt: string }>(
    sql`select id as receipt from sales where working_order_id = ${bill.tabId}`,
  );
  expect((await printedRows(receipt!, true)).find(([name]) => name === "Daily menu")).toEqual([
    "Daily menu",
    "1",
    "0.00",
    "comp 14.00",
  ]);
});

/** The correction of the receipt `receipt`: its filed lines, total and VAT. */
async function filedCorrection(receipt: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.correctsSaleId, receipt));
  const lines = await venue.db
    .select({
      name: saleLines.name,
      quantity: saleLines.quantity,
      gross: saleLines.lineGross,
      base: saleLines.lineTotal,
      names: sql<number>`${saleLines.correctsLineId} is not null`,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, sale!.id))
    .orderBy(saleLines.lineNo);
  return {
    total: sale!.total,
    vat: sale!.vatBreakdown,
    restatedTotal: sale!.restatedTotal,
    restatedVat: sale!.restatedVatBreakdown,
    lines: lines.map(({ name, ...figures }) => [name, ...Object.values(figures)]),
  };
}

describe.each(Object.keys(ROUTES) as (keyof typeof ROUTES)[])(
  "a dish left behind when its eat-in Daily breaks up, by %s",
  (route) => {
    const leave = ROUTES[route];

    it("takes the Daily off the receipt and charges the Ham the rest of its own price", async () => {
      const bill = await served(await billWith(["Soup", "Ham"], ["Water"]));
      const receipt = await printed(bill);
      expect(await printedRows(receipt)).toContainEqual(["Ham", "1", "3.00"]);

      await leave(bill, ["Soup"]);

      expect(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId))).toBe("14.00");
      expect(await filedCorrection(receipt)).toEqual({
        total: -500,
        vat: [{ rate: "10.00", base: "-4.55", tax: "-0.45" }],
        restatedTotal: 1400,
        restatedVat: [{ rate: "10.00", base: "12.73", tax: "1.27" }],
        lines: [
          ["Soup", -1000, 0, 0, 1],
          ["Daily menu", -1000, -1400, -1273, 1],
          ["Ham", 1000, 900, 818, 0],
        ],
      });
      expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
      expect(await printedRows(receipt, true)).toEqual([
        ["Ham", "1", "12.00"],
        ["Agua mineral", "1", "2.00"],
      ]);
    });
  },
);

describe("a dish left behind when its eat-in Daily breaks up", () => {
  const leave = ROUTES["Pay for items"];

  it("takes the Daily off the full invoice and charges the Ham the rest of its own price", async () => {
    const bill = await served(await billWith(["Soup", "Ham"], ["Water"]));
    await chooseFullInvoice(bill);
    const invoice = await printed(bill);

    await leave(bill, ["Soup"]);

    expect(await filedCorrection(invoice)).toEqual({
      total: -500,
      vat: [{ rate: "10.00", base: "-4.55", tax: "-0.45" }],
      restatedTotal: 1400,
      restatedVat: [{ rate: "10.00", base: "12.73", tax: "1.27" }],
      lines: [
        ["Soup", -1000, 0, 0, 1],
        ["Daily menu", -1000, -1400, -1273, 1],
        ["Ham", 1000, 900, 818, 0],
      ],
    });
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(1);
    expect(await printedRows(invoice, true, "net")).toEqual([
      ["Ham", "1", "12.00", "10.91", "10.91"],
      ["Agua mineral", "1", "2.00", "1.82", "1.82"],
    ]);
  });
});

/** What a new invoice for the box's venue is written with. */
async function invoicing(tx: Transaction, series: "corrective" | "full" | "full_corrective") {
  const { origin, nodeId } = venue.cfg;
  return {
    origin,
    nodeId,
    clock: venue.clock,
    operationDescription: "Restaurante",
    seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, nodeId, series)),
  };
}

const { address: HARBOUR_ADDRESS, ...HARBOUR_COUNTERPARTY } = HARBOUR;

/** Makes the receipt `receipt` a full invoice naming HARBOUR; that invoice. */
function madeFullInvoice(receipt: string): Promise<string> {
  return inTx(venue, async (tx) => {
    const { seriesId: fullSeriesId, ...invoice } = await invoicing(tx, "full");
    const { invoiceSaleId } = await recordReissue(tx, venue.backend, {
      ...invoice,
      fullSeriesId,
      receiptSaleId: brandSaleId(receipt),
      receiptSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "standard")),
      counterparty: HARBOUR_COUNTERPARTY,
      recipientAddress: HARBOUR_ADDRESS,
      operatorId: venue.operator.personId,
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
    });
    return invoiceSaleId;
  });
}

/** Moves the full invoice `invoice` to another customer, as Change customer does; the new invoice. */
function movedToAnotherCustomer(invoice: string): Promise<string> {
  return inTx(venue, async (tx) => {
    const { seriesId: fullSeriesId, ...reissue } = await invoicing(tx, "full");
    const { invoiceSaleId } = await recordCustomerReissue(tx, venue.backend, {
      ...reissue,
      fullSeriesId,
      correctiveSeriesId: (await invoicing(tx, "full_corrective")).seriesId,
      originalSaleId: brandSaleId(invoice),
      counterparty: LIGHTHOUSE,
      recipientAddress: HARBOUR_ADDRESS,
      operatorId: venue.operator.personId,
      authz: { sessionId: venue.operator.sessionId },
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
    });
    return invoiceSaleId;
  });
}

/** Replaces the full invoice `invoice`, which AEAT refused; the replacement. */
function replaced(invoice: string): Promise<string> {
  return inTx(venue, async (tx) => {
    await refusedByAeat(tx, invoice);
    const { saleId } = await recordReplacement(tx, venue.backend, {
      ...(await invoicing(tx, "full_corrective")),
      correctsSaleId: brandSaleId(invoice),
      authz: { sessionId: venue.operator.sessionId },
    });
    return saleId;
  });
}

/** The corrections of the receipt `receipt`, oldest first. */
async function correctionsOf(receipt: string): Promise<string[]> {
  return venue.db
    .all<{ id: string }>(
      sql`select id from sales where corrects_sale_id = ${receipt} order by rowid`,
    )
    .map(({ id }) => id);
}

describe("a copy of an earlier correction, drawn after a later one", () => {
  it.each([
    [
      "the other Hake of two Dailies leaves",
      () => billWith(["Soup", "Hake", "Soup", "Hake"]),
      ["Hake", "Hake"],
    ],
    ["the Ham its Daily left leaves", () => billWith(["Soup", "Ham"], ["Water"]), ["Soup", "Ham"]],
    [
      "a dish of no set menu leaves",
      () => billWith(["Soup", "Sirloin"], ["Water", "Tarta"]),
      ["Water", "Tarta"],
    ],
    [
      "the second Water of a row of two leaves",
      () => billWith(["Sirloin"], ["Water"], [], "2"),
      ["Water", "Water"],
    ],
  ])("prints as it was first printed once %s", async (_, order, leaving) => {
    const bill = await served(await order());
    const receipt = await printed(bill);
    await ROUTES["Pay for items"](bill, [leaving[0]!]);
    const [first] = await correctionsOf(receipt);
    const asFiled = await printedRows(first!);

    await ROUTES["Pay for items"](bill, [leaving[1]!]);

    expect(await printedRows(first!)).toEqual(asFiled);
    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(2);
  });
});

describe("a corrected paper's rows, as drawn with their discounts, add up to its total", () => {
  const payFor =
    (...names: string[][]) =>
    async (bill: Bill) => {
      for (const taken of names) await ROUTES["Pay for items"](bill, taken);
    };
  const tenOff = async (bill: Bill, name?: string) =>
    discountSpecLine(
      spec,
      bill.tabId,
      name === undefined ? null : await specLineId(spec, bill.tabId, name),
      1000,
    );
  const asOrdered = async () => undefined;

  it.each<{
    leaving: string;
    order: () => Promise<Bill>;
    before?: (bill: Bill) => Promise<unknown>;
    leave: (bill: Bill) => Promise<unknown>;
    corrections: number;
  }>([
    {
      leaving: "one of two Dailies' Soups",
      order: () => billWith(["Soup", "Ham", "Soup", "Ham"]),
      leave: payFor(["Soup"]),
      corrections: 1,
    },
    {
      leaving: "a Soup, with 10% off the bill",
      order: () => billWith(["Soup", "Ham"], ["Water"]),
      before: (bill) => tenOff(bill),
      leave: payFor(["Soup"]),
      corrections: 1,
    },
    {
      leaving: "the Hake beside a Soup with Bread",
      order: () => billWith(["Soup", "Hake"], [], [spec.bread]),
      leave: payFor(["Hake"]),
      corrections: 1,
    },
    {
      leaving: "one of two Soups with Bread, with 10% off the bill",
      order: () => billWith(["Soup"], ["Water"], [spec.bread], "2"),
      before: (bill) => tenOff(bill),
      leave: (bill) => ROUTES["Pay for items"](bill, ["Soup"], "1"),
      corrections: 1,
    },
    {
      leaving: "two Soups ordered as one row, one after the other",
      order: () => billWith(["Soup", "Ham"], [], [], "2"),
      leave: payFor(["Soup"], ["Soup"]),
      corrections: 2,
    },
    {
      leaving: "one of two Hams ordered as one row",
      order: () => billWith(["Soup", "Ham"], [], [], "2"),
      leave: payFor(["Ham"]),
      corrections: 1,
    },
    {
      leaving: "one of two Soups ordered as one row, with 10% off the bill",
      order: () => billWith(["Soup", "Ham"], [], [], "2"),
      before: (bill) => tenOff(bill),
      leave: payFor(["Soup"]),
      corrections: 1,
    },
    {
      leaving: "one of two Soups ordered as one row, on a full invoice",
      order: () => billWith(["Soup", "Ham"], [], [], "2"),
      before: chooseFullInvoice,
      leave: payFor(["Soup"]),
      corrections: 1,
    },
    {
      leaving: "a Soup moved off the reopened bill, the Ham left then given 10% off",
      order: () => billWith(["Soup", "Ham"], ["Water"]),
      leave: async (bill) => {
        await reopened(bill);
        const lineIds = await linesOf(bill, ["Soup"]);
        const command = await commandFor(venue, bill.partyId);
        const { billId } = await inTx(venue, (tx) =>
          moveDishes(tx, venue.cfg, bill.tabId, null, lineIds, command),
        );
        await tenOff(bill, "Ham");
        await printSpecBill(spec, bill.partyId, billId);
      },
      corrections: 1,
    },
    {
      leaving: "a Soup moved off the reopened bill after 10% was given on it",
      order: () => billWith(["Soup", "Ham"], [], [], "2"),
      leave: async (bill) => {
        await reopened(bill);
        await tenOff(bill);
        await movedAndPrinted(bill, ["Soup"]);
      },
      corrections: 1,
    },
  ])("$leaving", async ({ order, before = asOrdered, leave, corrections }) => {
    const bill = await order();
    await before(bill);
    await printed(await served(bill));

    await leave(bill);

    expect(await expectCorrectedRowsAddUp(venue, bill.tabId)).toBe(corrections);
  });

  it.each<[string, "F1" | "F2", (first: string) => Promise<string>]>([
    ["the receipt was made a full invoice", "F2", madeFullInvoice],
    [
      "that full invoice was replaced",
      "F2",
      async (receipt) => replaced(await madeFullInvoice(receipt)),
    ],
    ["the bill's full invoice was replaced", "F1", replaced],
    ["it was moved to another customer", "F1", movedToAnotherCustomer],
  ])("the Soup of a full invoice copied from another: %s", async (_, type, copied) => {
    const bill = await served(await billWith(["Soup", "Ham"], ["Water"]));
    if (type === "F1") await chooseFullInvoice(bill);
    const invoice = await copied(await printed(bill));

    await ROUTES["Pay for items"](bill, ["Soup"]);

    expect(await expectCorrectionsAddUp(venue, invoice)).toBe(1);
  });

  it("the Paella of a full invoice made from a receipt already corrected", async () => {
    const bill = await served(await billWith(["Soup", "Ham"], ["Water", "Paella"]));
    const receipt = await printed(bill);
    await ROUTES["Pay for items"](bill, ["Soup"]);
    const invoice = await madeFullInvoice(receipt);

    await ROUTES["Pay for items"](bill, ["Paella"]);

    expect(await expectCorrectionsAddUp(venue, invoice)).toBe(1);
  });
});

describe("a full invoice made from a receipt already corrected names only what leaves it since", () => {
  const leave = ROUTES["Pay for items"];
  const DISHES = ["Water", "Paella", "Tarta"];

  /** The names and quantities of the lines of the corrections filed against `invoice`. */
  const namedOff = (invoice: string) =>
    venue.db
      .all<{ name: string; quantity: number }>(
        sql`select name, quantity from sale_lines where sale_id in
          (select id from sales where corrects_sale_id = ${invoice} and replaces_original = 0)
          order by rowid`,
      )
      .map(({ name, quantity }) => [name, quantity]);

  it.each([
    ["the Paella, once the Soup charged 0.00 had left", "Soup", "Paella", "Paella"],
    ["the Soup charged 0.00, once the Water had left", "Water", "Soup", "Soup"],
  ])("%s", async (_, before, after, named) => {
    const bill = await served(await billWith(["Soup", "Hake"], DISHES));
    const receipt = await printed(bill);
    await leave(bill, [before]);
    const invoice = await madeFullInvoice(receipt);

    await leave(bill, [after]);

    expect(namedOff(invoice)).toEqual([[named, -1000]]);
  });

  it("the second Soup of a 0.00 row of two, once the first had left", async () => {
    const bill = await billWith(["Soup", "Hake", "Hake"], DISHES);
    await makeSpecRowOfTwo(spec, await specLineId(spec, bill.tabId, "Soup"), 0);
    const receipt = await printed(await served(bill));
    await leave(bill, ["Soup"], "1");
    const invoice = await madeFullInvoice(receipt);

    await leave(bill, ["Soup"]);

    expect(namedOff(invoice)).toEqual([["Soup", -1000]]);
  });

  it("the second Soup of a 0.00 row of two, once the first had left the invoice since replaced", async () => {
    const bill = await billWith(["Soup", "Hake", "Hake"], DISHES);
    await makeSpecRowOfTwo(spec, await specLineId(spec, bill.tabId, "Soup"), 0);
    await chooseFullInvoice(await served(bill));
    const issued = await printed(bill);
    await leave(bill, ["Soup"], "1");
    const invoice = await replaced(issued);

    await leave(bill, ["Soup"]);

    expect(namedOff(invoice)).toEqual([["Soup", -1000]]);
  });

  it("each Soup of a 0.00 row of two in turn, when both left since", async () => {
    const bill = await billWith(["Soup", "Hake", "Hake"], DISHES);
    await makeSpecRowOfTwo(spec, await specLineId(spec, bill.tabId, "Soup"), 0);
    const invoice = await madeFullInvoice(await printed(await served(bill)));

    await leave(bill, ["Soup"], "1");
    await leave(bill, ["Soup"]);

    expect(namedOff(invoice)).toEqual([
      ["Soup", -1000],
      ["Soup", -1000],
    ]);
  });

  it.each([
    ["a receipt made a full invoice", "F2", madeFullInvoice],
    [
      "a receipt made a full invoice, replaced after AEAT refused it",
      "F2",
      async (receipt: string) => replaced(await madeFullInvoice(receipt)),
    ],
    ["a full invoice moved to another customer", "F1", movedToAnotherCustomer],
  ])("the Paella of %s, once the Water and the Soup had left", async (_, type, copied) => {
    const bill = await served(await billWith(["Soup", "Hake"], DISHES));
    if (type === "F1") await chooseFullInvoice(bill);
    const issued = await printed(bill);
    await leave(bill, ["Water"]);
    await leave(bill, ["Soup"]);
    const invoice = await copied(issued);

    await leave(bill, ["Paella"]);

    expect(namedOff(invoice)).toEqual([["Paella", -1000]]);
  });
});

describe("Pay for items of a dish that joined a set menu while its printed bill was reopened", () => {
  /** Soup, Water and Tarta printed; reopened, a Ham moved on that makes a Daily with the Soup, and
   * closed again: 6.00 off for the Soup, 17.00 on for the Daily and the Ham's supplement. */
  async function soupJoinedADaily() {
    const bill = await billWith(["Soup", "Ham"], ["Water", "Tarta"]);
    const move = async (from: string, to: string | null) => {
      const lineId = await specLineId(spec, from, "Ham");
      const command = await commandFor(venue, bill.partyId);
      return inTx(venue, (tx) => moveDishes(tx, venue.cfg, from, to, [lineId], command));
    };
    const { billId: hamBill } = await move(bill.tabId, null);
    const receipt = await printed(await served(bill));
    await reopened(bill);
    await move(hamBill, bill.tabId);
    await closed(bill);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId))).toBe("34.00");
    return { bill, receipt };
  }

  const closed = (bill: Bill) =>
    inTx(venue, (tx) =>
      closeReopenedBill(tx, specDeps(spec), venue.cfg, bill.tabId, "printed", {
        personId: venue.operator.personId,
      }),
    );

  const lastRow = () =>
    venue.db.all<{ last: number }>(sql`select max(rowid) as last from sales`)[0]!.last;

  /** The bill, the sale corrected and the total of each sale filed after `row`, oldest first. */
  const filedSince = (row: number) =>
    venue.db
      .all<{ bill: string | null; of: string | null; total: number }>(
        sql`select working_order_id as bill, corrects_sale_id as "of", total from sales
          where rowid > ${row} order by rowid`,
      )
      .map(({ bill, of, total }) => [bill, of, total]);

  /** What the live document `saleId` stands at with its corrections, in cents. */
  const standing = (saleId: string) =>
    venue.db.all<{ total: number }>(
      sql`select sum(total) as total from sales where id = ${saleId} or corrects_sale_id = ${saleId}`,
    )[0]!.total;

  const openReopenings = (bill: Bill) =>
    venue.db.all(sql`select id from bill_reopenings
      where working_order_id = ${bill.tabId} and closed_at is null`);

  it.each([
    ["the receipt", async (receipt: string) => receipt],
    ["the full invoice the receipt was made", madeFullInvoice],
  ])("corrects %s by -5.00 before the Soup's receipt is filed", async (_, made) => {
    const { bill, receipt } = await soupJoinedADaily();
    const live = await made(receipt);
    expect(standing(live)).toBe(3400);
    const before = lastRow();

    const newBill = await ROUTES["Pay for items"](bill, ["Soup"]);

    expect(filedSince(before)).toEqual([
      [null, live, -500],
      [newBill, null, 600],
    ]);
    expect(openReopenings(bill)).toEqual([]);
    // Ham 12.00, Water 2.00, Tarta 15.00.
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId))).toBe("29.00");
    expect(standing(live)).toBe(2900);
  });

  it("previews the Soup writing nothing", async () => {
    const { bill } = await soupJoinedADaily();
    const state = async () =>
      venue.db.all(sql`select (select count(*) from sales) as sales,
        (select count(*) from bill_reopenings) as reopenings,
        (select count(*) from working_orders) as bills`);
    const before = await state();

    const { total } = await previewPayForItems(
      specDeps(spec),
      venue.cfg,
      bill.tabId,
      { picks: await soupPick(bill), method: "cash", tendered: "100.00" },
      venue.operator,
      null,
    );

    expect(total).toBe("6.00");
    expect(await state()).toEqual(before);
  });

  const soupPick = async (bill: Bill): Promise<ItemPick[]> => [
    { lineId: await specLineId(spec, bill.tabId, "Soup") },
  ];

  /** Pays for the Soup by a card reader that ends as `simulationOutcome`. */
  const paidAtReader = async (bill: Bill, simulationOutcome: "captured" | "declined") =>
    payForItems(
      { ...specDeps(spec), provider: new SimulatorPaymentProvider(venue.db) },
      venue.cfg,
      bill.tabId,
      await specPayRequest(spec, bill, await soupPick(bill), {
        method: "card",
        entry: "reader",
        applied: "6.00",
        simulationOutcome,
      }),
      venue.operator,
      null,
    );

  it("corrects the receipt first when a reader takes the money", async () => {
    const { bill, receipt } = await soupJoinedADaily();
    const before = lastRow();

    const { billId, payment } = await paidAtReader(bill, "captured");

    expect(payment.outcome).toBe("received");
    expect(filedSince(before)).toEqual([
      [null, receipt, -500],
      [billId, null, 600],
    ]);
    expect(openReopenings(bill)).toEqual([]);
  });

  it("files nothing and leaves the bill reopened when the reader declines", async () => {
    const { bill } = await soupJoinedADaily();
    const before = lastRow();

    const { payment } = await paidAtReader(bill, "declined");

    expect(payment.outcome).toBe("declined");
    expect(filedSince(before)).toEqual([]);
    expect(openReopenings(bill)).toHaveLength(1);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId))).toBe("34.00");
  });

  /** The Soup on its own bill, unpaid, as a declined card that cannot put it back leaves it. */
  async function soupKeptOnItsOwnBill() {
    const { bill, receipt } = await soupJoinedADaily();
    await reopened(bill);
    const picks = await soupPick(bill);
    const command = {
      ...(await commandFor(venue, bill.partyId)),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, bill.tabId))],
      admission: specDeps(spec).admission,
    };
    const { billId } = await inTx(venue, (tx) =>
      moveItemsToNewBill(
        tx,
        venue.cfg,
        bill.tabId,
        picks,
        command,
        { deps: specDeps(spec), cfg: venue.cfg },
        { holdSourceInvoice: true },
      ),
    );
    return { bill, receipt, soupBill: billId };
  }

  const paidInCash = (billId: string, amount: string) =>
    takeBillPayment(
      specDeps(spec),
      venue.cfg,
      billId,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        method: "cash",
        tendered: amount,
        applied: amount,
        tip: "0.00",
      },
      venue.operator,
    );

  it("closes the bill only when a payment covers the Soup's bill, not at a part payment", async () => {
    const { bill, receipt, soupBill } = await soupKeptOnItsOwnBill();
    const before = lastRow();

    await paidInCash(soupBill, "2.00");
    expect(filedSince(before)).toEqual([]);
    expect(openReopenings(bill)).toHaveLength(1);

    await paidInCash(soupBill, "4.00");
    expect(filedSince(before)).toEqual([
      [null, receipt, -500],
      [soupBill, null, 600],
    ]);
    expect(openReopenings(bill)).toEqual([]);
  });

  it("corrects the receipt first when the Soup's bill is printed", async () => {
    const { bill, receipt, soupBill } = await soupKeptOnItsOwnBill();
    const before = lastRow();

    await printSpecBill(spec, bill.partyId, soupBill);

    expect(filedSince(before)).toEqual([
      [null, receipt, -500],
      [soupBill, null, 600],
    ]);
    expect(openReopenings(bill)).toEqual([]);
  });

  it("files only the Soup's receipt when the bill was closed before the Soup is paid for", async () => {
    const { bill, soupBill } = await soupKeptOnItsOwnBill();
    await closed(bill);
    const before = lastRow();

    await paidInCash(soupBill, "6.00");

    expect(filedSince(before)).toEqual([[soupBill, null, 600]]);
  });

  it("leaves the bill reopened again when the Soup's paid bill is itself reopened and closed", async () => {
    const { bill } = await soupJoinedADaily();
    const soupBill = await ROUTES["Pay for items"](bill, ["Soup"]);
    const paidFor = { partyId: bill.partyId, tabId: soupBill };
    await reopened(bill);
    await reopened(paidFor);
    const before = lastRow();

    await closed(paidFor);

    expect(filedSince(before)).toEqual([]);
    expect(openReopenings(bill)).toHaveLength(1);
    expect(openReopenings(paidFor)).toEqual([]);
  });
});

describe("a dish taken off a reopened bill at 0.00 beside a Daily", () => {
  /** A Daily of Soup and Hake (14.00), a Flan (5.00) and a Water printed and reopened, the Water
   * taken off and kept at no charge. */
  async function withoutWater(): Promise<Bill> {
    const bill = await served(await billWith(["Soup", "Hake"], ["Flan", "Water"]));
    await printed(bill);
    await reopened(bill);
    const [water] = await venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, await specLineId(spec, bill.tabId, "Water")));
    await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, bill.tabId, water!.lineNo));
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId))).toBe("19.00");
    return bill;
  }

  const payWhole = (billId: string, amount: string) =>
    takeBillPayment(
      specDeps(spec),
      venue.cfg,
      billId,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: amount,
        applied: amount,
        tip: "0.00",
      },
      venue.operator,
    );

  const statusOf = async (billId: string) =>
    (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!.status;

  it("the whole bill is the Daily and the Flan, paid once", async () => {
    const bill = await withoutWater();
    await payWhole(bill.tabId, "19.00");
    expect(await statusOf(bill.tabId)).toBe("settled");
    await expect(payWhole(bill.tabId, "19.00")).rejects.toMatchObject({
      code: "working_order.not_open",
    });
  });

  it("the Daily's dishes paid for leave exactly the Flan", async () => {
    const bill = await withoutWater();
    const newBill = await ROUTES["Pay for items"](bill, ["Soup", "Hake"]);
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, newBill))).toBe("14.00");
    expect(await inTx(venue, (tx) => storedOrderTotal(tx, bill.tabId))).toBe("5.00");
    await payWhole(bill.tabId, "5.00");
    expect(await statusOf(bill.tabId)).toBe("settled");
  });
});
