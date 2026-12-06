import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { recordReplacement } from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import {
  billAdvances,
  parties,
  readLiveSeriesIdTx,
  refunds,
  saleLines,
  sales,
  tenders,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  filedInvoiceOf,
  filedInvoicesOf,
  filedRecipientsOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import {
  advanceBills,
  ownFigures,
  printed,
  provisionAdvanceVenue,
  spanish,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  ask,
  CUSTOMER_TAX_ID,
  giveBackBody,
  makeFullInvoice,
} from "./testing/full-invoice-give-back.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { storedAndFiledFigures } from "./testing/stored-and-filed-figures.js";
import {
  linkPaymentsOnAccount,
  listAccountantExport,
  partPaymentsAmong,
  readAccountantInvoices,
} from "./accountant-export.js";
import { advancesTakenOff } from "./advance-taken-off.js";
import { readInvoiceDocument, readReceiptEmailDocument } from "./invoice-document.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import "./errors.js";

// A payment on account whose payer had its receipt made a full invoice. The advance is paid on
// 19 November 2026 and swapped on 25 November, so a paper naming the advance's own date, or the
// full invoice's date of operation (the receipt's day), names 19/11/2026 rather than the full
// invoice's issue day.
let advanceVenue: AdvanceVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    adminCookie = await inTx(advanceVenue.venue, (tx) => adminTillCookie(tx, advanceVenue.venue));
  },
});

const venue = () => advanceVenue.venue;
const {
  seated,
  seatedTakeaway,
  cash,
  advance,
  payRest,
  restId,
  advanceFacts,
  caption,
  readTicket,
  recordBreakdown: filedBreakdown,
} = advanceBills(() => advanceVenue);

// Europe/Madrid, UTC+1 in November.
const ADVANCE_DAY = "2026-11-19T12:00:00.000Z";
const GIVE_BACK_DAY = "2026-11-22T12:00:00.000Z";
const SWAP_DAY = "2026-11-25T12:00:00.000Z";

/** A €30.00 cash advance on `billId`, paid on 19 November with its own receipt; its sale's id. */
function advanceOn19November(billId: string): Promise<string> {
  return advance(billId, "30.00", venue().appAt(clockAtIso(ADVANCE_DAY)));
}

/** Makes the receipt `saleId` a full invoice on 25 November: the credit's and the full invoice's
 * ids, and the full invoice's number. */
async function swappedOn25November(
  saleId: string,
): Promise<{ creditSaleId: string; invoiceSaleId: string; invoiceNumber: string }> {
  const { creditSaleId, invoiceSaleId } = await makeFullInvoice(
    venue().appAt(clockAtIso(SWAP_DAY)),
    adminCookie,
    saleId,
  );
  return {
    creditSaleId,
    invoiceSaleId,
    invoiceNumber: (await advanceFacts(invoiceSaleId)).invoiceNumber,
  };
}

/** Gives `gross` of the invoice `saleId` back in cash through Correct invoice, on `day`. */
async function giveBack(
  saleId: string,
  correction: {
    gross: string;
    note: string;
    expectedSplit: { rate: string; base: string; tax: string }[];
    lineIds?: string[];
  },
  day = GIVE_BACK_DAY,
): Promise<void> {
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  const supervisor = { personId: venue().adminId, pin: "1234" };
  const correctionId = await openedCorrection(
    { ...venue(), clock: clockAtIso(day) },
    saleId,
    { submissionId: randomUUID(), reasonId: reason!.id, override: supervisor, ...correction },
    venue().cookie,
  );
  const given = await send(
    venue().appAt(clockAtIso(day)),
    venue().cookie,
    "POST",
    `/api/invoice-corrections/${correctionId}/cash`,
    { submissionId: randomUUID(), amount: correction.gross, override: supervisor },
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

/** Gives €5.00 of the advance `saleId` back in cash, on 22 November unless `day` says otherwise. */
async function giveBackFive(saleId: string, day = GIVE_BACK_DAY): Promise<void> {
  await giveBack(
    saleId,
    {
      gross: "5.00",
      note: "Paid too much",
      expectedSplit: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
    },
    day,
  );
}

type PayWindowPayment = {
  saleId?: unknown;
  fullInvoiceSaleId?: unknown;
  ticket?: unknown;
  left?: unknown;
  takenOffBy?: unknown;
};
/** The advance's payment as the Pay window lists it on the bill's payments. */
async function payWindowAdvance(billId: string): Promise<PayWindowPayment> {
  const read = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  const advances = (read.json.payments as PayWindowPayment[]).filter(
    (payment) => payment.ticket !== undefined,
  );
  expect(advances).toHaveLength(1);
  return advances[0]!;
}

async function storedBreakdown(saleId: string) {
  const [sale] = await inTx(venue(), (tx) =>
    tx
      .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
      .from(sales)
      .where(eq(sales.id, saleId)),
  );
  return sale;
}

describe("an advance made a full invoice before the table's bill is printed", () => {
  it("the €120.00 bill takes off the full invoice by its number and issue day, −30.00, total 90.00, filed as without the swap", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId, invoiceNumber: fullInvoice } = await swappedOn25November(advanceId);

    const invoice = await payRest(billId, "90.00");

    const lines = printed(invoice);
    const words = await caption(invoiceSaleId);
    expect(words).toContain(`${fullInvoice}, 25/11/2026`);
    expect(lines).toContain(`1 ${words} -30,00`);
    expect(lines.some((line) => line.includes("19/11/2026"))).toBe(false);
    expect(invoice.lines.at(-1)).toMatchObject({
      gross: "-30.00",
      advance: { invoiceNumber: fullInvoice, issuedOn: "2026-11-25" },
    });
    expect(invoice.total).toBe("90.00");
    expect(lines).toContain("10% 81,82 8,18 90,00");
    const rest = await restId(billId);
    expect(await storedBreakdown(rest)).toEqual({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(filedBreakdown(rest)).toEqual([["10.00", "81.82", "8.18"]]);
  });

  it("control: the same bill without the swap names the advance's receipt and 19/11/2026, filed the same", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const receipt = (await advanceFacts(advanceId)).invoiceNumber;

    const invoice = await payRest(billId, "90.00");

    const words = await caption(advanceId);
    expect(words).toContain(`${receipt}, 19/11/2026`);
    expect(printed(invoice)).toContain(`1 ${words} -30,00`);
    const rest = await restId(billId);
    expect(await storedBreakdown(rest)).toEqual({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(filedBreakdown(rest)).toEqual([["10.00", "81.82", "8.18"]]);
  });

  it("the Pay window lists the full invoice, 25/11/2026, €30.00, and names its sale beside the receipt's", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceNumber: fullInvoice, invoiceSaleId } = await swappedOn25November(advanceId);

    const advance = await payWindowAdvance(billId);

    expect(advance.ticket).toMatchObject({
      invoiceNumber: fullInvoice,
      issuedOn: "2026-11-25",
      total: "30.00",
      vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
    });
    expect([advance.saleId, advance.fullInvoiceSaleId]).toEqual([advanceId, invoiceSaleId]);
  });

  it("control: without the swap the Pay window names only the receipt's sale", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);

    const advance = await payWindowAdvance(billId);

    expect(advance.saleId).toBe(advanceId);
    expect(advance).not.toHaveProperty("fullInvoiceSaleId");
  });

  it("with €5.00 given back on the receipt before the swap, the Pay window lists the full invoice at €25.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    await giveBackFive(advanceId);
    const { invoiceNumber: fullInvoice } = await swappedOn25November(advanceId);

    expect((await payWindowAdvance(billId)).ticket).toMatchObject({
      invoiceNumber: fullInvoice,
      issuedOn: "2026-11-25",
      total: "25.00",
      vatBreakdown: [{ rate: "10.00", base: "22.72", tax: "2.28" }],
    });
  });
});

/** The heading the advance on `billId` was issued under, frozen in `bill_advances`. */
async function frozenLabel(billId: string): Promise<string> {
  const [advance] = await inTx(venue(), (tx) =>
    tx
      .select({ orderLabel: billAdvances.orderLabel })
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, billId)),
  );
  expect(advance!.orderLabel).not.toBeNull();
  return advance!.orderLabel!;
}

/** Renames the party on `billId` «Terraza 2», so its live heading changes. */
async function renameBill(billId: string): Promise<void> {
  await inTx(venue(), async (tx) => {
    const [order] = await tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    await tx.update(parties).set({ name: "Terraza 2" }).where(eq(parties.id, order!.partyId!));
  });
}

/** The A4 page's header texts after the order caption: the bill's heading and its order number
 * as drawn, or nothing when the page draws no order pair. */
function a4OrderPair(document: ReceiptDocumentInput): string[] {
  const texts = layoutA4Invoice(document)[0]!.elements.flatMap((element) =>
    element.kind === "text" ? [element.text] : [],
  );
  const at = texts.indexOf(receiptLabelsFor(document.invoiceLocale).order);
  return at === -1 ? [] : [texts[at - 1]!, texts[at + 1]!];
}

describe("an advance made a full invoice: the receipt note, the heading and the workbook", () => {
  it("opening the full invoice after the table's invoice took the advance off names that invoice", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(advanceId);
    await payRest(billId, "90.00");
    const finalSaleId = await restId(billId);

    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${invoiceSaleId}/receipt`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.takenOffBy).toEqual({
      saleId: finalSaleId,
      invoiceNumber: (await advanceFacts(finalSaleId)).invoiceNumber,
    });
  });

  it("the full invoice, its credit and an R1 of it keep the heading the advance was issued under after the bill is renamed", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const label = await frozenLabel(billId);
    const { creditSaleId, invoiceSaleId } = await swappedOn25November(advanceId);
    // Opened from the receipt, which holds the money; it files an R1 of the full invoice.
    await giveBackFive(advanceId, "2026-11-26T12:00:00.000Z");
    const [r1] = await inTx(venue(), (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, invoiceSaleId)),
    );
    await renameBill(billId);
    expect(label).not.toContain("Terraza 2");

    for (const saleId of [invoiceSaleId, creditSaleId, r1!.id])
      expect((await readTicket(saleId)).orderLabel, saleId).toBe(label);
    const a4 = await inTx(venue(), (tx) =>
      readInvoiceDocument(venue().backend, tx, venue().cfg, invoiceSaleId),
    );
    expect(a4.result.orderLabel).toBe(label);
    const creditCopy = await inTx(venue(), (tx) =>
      readReceiptEmailDocument(venue().backend, tx, venue().cfg, creditSaleId),
    );
    expect(creditCopy.result.orderLabel).toBe(label);
  });

  it("an R1 of the full invoice's R4 replacement keeps the heading the advance was issued under, on screen and on its A4 copy, after the bill is renamed", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const label = await frozenLabel(billId);
    const { invoiceSaleId } = await swappedOn25November(advanceId);
    const replacement = await inTx(venue(), async (tx) => {
      await refusedByAeat(tx, invoiceSaleId);
      const session = await loginWithPin(tx, {
        deviceId: venue().deviceId,
        personId: venue().adminId,
        pin: "1234",
      });
      return recordReplacement(tx, venue().backend, {
        operationDescription: "Restaurante",
        origin: venue().cfg.origin,
        nodeId: venue().cfg.nodeId,
        seriesId: brandSeriesId(
          await readLiveSeriesIdTx(tx, venue().cfg.nodeId, "full_corrective"),
        ),
        correctsSaleId: brandSaleId(invoiceSaleId),
        authz: { sessionId: session.id },
        clock: venue().clock,
      });
    });
    const given = await giveBackFrom(advanceId, "10.00");
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const [r1, ...more] = await salesCorrecting(replacement.saleId);
    expect(more).toEqual([]);
    const [bill] = await inTx(venue(), (tx) =>
      tx
        .select({ orderNumber: workingOrders.orderNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    await renameBill(billId);

    for (const saleId of [replacement.saleId, r1!]) {
      const screen = await readTicket(saleId);
      expect([screen.orderLabel, screen.orderNumber], saleId).toEqual([label, bill!.orderNumber]);
      const a4 = await inTx(venue(), (tx) =>
        readInvoiceDocument(venue().backend, tx, venue().cfg, saleId),
      );
      expect([a4.result.orderLabel, a4.result.orderNumber], saleId).toEqual([
        label,
        bill!.orderNumber,
      ]);
      expect(a4OrderPair(a4), saleId).toEqual([label, String(bill!.orderNumber)]);
    }
  });

  it("the A4 copy of the advance's receipt, its full invoice and its credit names the bill's heading and order number, as the screen does", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const label = await frozenLabel(billId);
    const { creditSaleId, invoiceSaleId } = await swappedOn25November(advanceId);
    const [bill] = await inTx(venue(), (tx) =>
      tx
        .select({ orderNumber: workingOrders.orderNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(bill!.orderNumber).not.toBe(0);

    const copies = await inTx(venue(), async (tx) => ({
      [advanceId]: await readReceiptEmailDocument(venue().backend, tx, venue().cfg, advanceId),
      [invoiceSaleId]: await readInvoiceDocument(venue().backend, tx, venue().cfg, invoiceSaleId),
      [creditSaleId]: await readReceiptEmailDocument(
        venue().backend,
        tx,
        venue().cfg,
        creditSaleId,
      ),
    }));
    for (const [saleId, copy] of Object.entries(copies)) {
      const screen = await readTicket(saleId);
      expect([screen.orderLabel, screen.orderNumber], saleId).toEqual([label, bill!.orderNumber]);
      expect([copy.result.orderLabel, copy.result.orderNumber], saleId).toEqual([
        label,
        bill!.orderNumber,
      ]);
      expect(a4OrderPair(copy), saleId).toEqual([label, String(bill!.orderNumber)]);
    }
  });

  it("the A4 copy of an advance's receipt on a takeaway bill says takeaway, as the screen does", async () => {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advanceOn19November(billId);

    const copy = await inTx(venue(), (tx) =>
      readReceiptEmailDocument(venue().backend, tx, venue().cfg, advanceId),
    );
    expect((await readTicket(advanceId)).takeAway).toBe(true);
    expect(copy.result.takeAway).toBe(true);
  });

  it("the workbook's table invoice takes off the full invoice, whose row is paid by cash and taken off by the table's invoice", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId, invoiceNumber } = await swappedOn25November(advanceId);
    await payRest(billId, "90.00");
    const finalSaleId = await restId(billId);
    const final = (await advanceFacts(finalSaleId)).invoiceNumber;

    const exported = await inTx(venue(), (tx) =>
      listAccountantExport(tx, { from: "2000-01-01", to: "2999-12-31" }),
    );
    const byId = new Map(exported.invoices.map((invoice) => [invoice.id, invoice]));
    expect(byId.get(finalSaleId)).toMatchObject({ takesOff: [invoiceNumber] });
    for (const saleId of [invoiceSaleId, advanceId])
      expect(byId.get(saleId), saleId).toMatchObject({
        advance: { paidBy: "cash", takenOffBy: final },
      });
  });

  it("read in three batches, the receipt's, the full invoice's and the table invoice's, the table invoice takes off the full invoice once", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId, invoiceNumber } = await swappedOn25November(advanceId);
    await payRest(billId, "90.00");
    const finalSaleId = await restId(billId);

    const linked = await inTx(venue(), async (tx) => {
      const rows = [];
      for (const saleId of [advanceId, invoiceSaleId, finalSaleId])
        rows.push(...(await partPaymentsAmong(tx, [saleId])));
      expect(rows.map((row) => row.saleId)).toEqual([advanceId, advanceId, advanceId]);
      return linkPaymentsOnAccount(rows, await advancesTakenOff(tx, [advanceId]));
    });

    expect(linked.takesOff.get(finalSaleId)).toEqual([invoiceNumber]);
  });

  it("a workbook read of the full invoice without the advance's receipt still gives the full invoice's row its payment-on-account cell", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(advanceId);

    // A range lists the full invoice under the receipt's day of operation, with the receipt (the
    // last check); reading by sale ids, as the old box's workbook does, can leave the receipt out.
    const invoices = await inTx(venue(), (tx) =>
      readAccountantInvoices(tx, { saleIds: [invoiceSaleId] }),
    );
    expect(invoices.map((invoice) => invoice.id)).toEqual([invoiceSaleId]);
    expect(invoices[0]).toMatchObject({ advance: { paidBy: "cash", takenOffBy: null } });
    const listed = await inTx(venue(), (tx) =>
      listAccountantExport(tx, { from: "2026-11-19", to: "2026-11-19" }),
    );
    expect(listed.invoices.map((invoice) => invoice.id)).toEqual(
      expect.arrayContaining([advanceId, invoiceSaleId]),
    );
  });
});

/** Gives `amount` back in cash as goodwill through Give money back opened on `saleId`, on the
 * administrator's till; the press's answer. */
async function giveBackFrom(saleId: string, amount: string) {
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  const body = await giveBackBody(
    venue(),
    adminCookie,
    saleId,
    ask("goodwill", amount),
    reason!.id,
  );
  return send(venue().app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, body);
}

/** The sales correcting `saleId`, oldest first. */
async function salesCorrecting(saleId: string): Promise<string[]> {
  const rows = await inTx(venue(), (tx) =>
    tx
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId))
      .orderBy(sales.invoiceNumber),
  );
  return rows.map((row) => row.id);
}

/** The R1 restating the advance's 30.00 full invoice at 20.00: 30.00 at 10% is 27.27 and 2.73;
 * less the 10.00 (9.09 and 0.91) given back, 18.18 and 1.82. */
const advanceRestatedAt20 = {
  stored: {
    total: -1000,
    vatBreakdown: [{ rate: "10.00", base: "-9.09", tax: "-0.91" }],
    restatedTotal: 2000,
    restatedVatBreakdown: [{ rate: "10.00", base: "18.18", tax: "1.82" }],
  },
  filed: {
    kind: "R1",
    correctionKind: "S",
    total: "20.00",
    breakdown: [["10.00", "18.18", "1.82"]],
    rectification: { base: "27.27", vat: "2.73" },
    errors: [],
  },
};

describe("money back on an advance made a full invoice", () => {
  it("€10.00 given back from the full invoice before the bill is printed files an R1 of the full invoice, and the bill takes off €20.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(advanceId);

    const given = await giveBackFrom(invoiceSaleId, "10.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const [r1, ...more] = await salesCorrecting(invoiceSaleId);
    expect(more).toEqual([]);
    expect(await salesCorrecting(advanceId)).toEqual([]);
    expect(await storedAndFiledFigures(venue().db, r1!)).toEqual(advanceRestatedAt20);

    const invoice = await payRest(billId, "100.00");

    expect(invoice.lines.at(-1)).toMatchObject({ gross: "-20.00" });
    expect(invoice.total).toBe("100.00");
    expect(filedBreakdown(await restId(billId))).toEqual([["10.00", "90.91", "9.09"]]);
  });

  it("€10.00 given back from the advance's receipt after the swap files an R1 of the full invoice, and the bill takes off €20.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(advanceId);

    const given = await giveBackFrom(advanceId, "10.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const [r1, ...more] = await salesCorrecting(invoiceSaleId);
    expect(more).toEqual([]);
    expect(await salesCorrecting(advanceId)).toEqual([]);
    expect(await storedAndFiledFigures(venue().db, r1!)).toEqual(advanceRestatedAt20);

    const invoice = await payRest(billId, "100.00");

    expect(invoice.lines.at(-1)).toMatchObject({ gross: "-20.00" });
    expect(invoice.total).toBe("100.00");
    expect(filedBreakdown(await restId(billId))).toEqual([["10.00", "90.91", "9.09"]]);
  });

  it("an R1 of the full invoice leaves the Pay window's ticket at the full invoice's €30.00 while what is left drops to €20.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId, invoiceNumber } = await swappedOn25November(advanceId);

    const given = await giveBackFrom(invoiceSaleId, "10.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await payWindowAdvance(billId)).toMatchObject({
      left: "20.00",
      ticket: {
        invoiceNumber,
        total: "30.00",
        vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
      },
    });
  });

  it("once the table's invoice took it off, Refund on the advance's payment and Give money back from the full invoice are refused, naming that invoice", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(advanceId);
    await payRest(billId, "90.00");
    const finalSaleId = await restId(billId);
    const [row] = await inTx(venue(), (tx) =>
      tx
        .select({ paymentId: billAdvances.billPaymentId, tenderId: tenders.id })
        .from(billAdvances)
        .innerJoin(tenders, eq(tenders.saleId, billAdvances.advanceSaleId))
        .where(eq(billAdvances.advanceSaleId, advanceId)),
    );
    const supervisor = { personId: venue().adminId, pin: "1234" };
    const refusal = {
      code: "advance.taken_off_final_invoice",
      params: {
        saleId: advanceId,
        finalSaleId,
        invoiceNumber: (await advanceFacts(finalSaleId)).invoiceNumber,
        finalMoneyLeft: "90.00",
      },
    };

    const billRefund = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${row!.paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: supervisor,
      },
    );
    const tenderRefund = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: row!.tenderId,
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: supervisor,
      },
    );
    const giveBackPreview = await send(
      venue().app,
      adminCookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/give-back/preview`,
      ask("goodwill", "10.00"),
    );

    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const giveBackPress = await send(
      venue().app,
      adminCookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/give-back`,
      {
        ...ask("goodwill", "10.00"),
        reasonId: reason!.id,
        note: "Cold",
        submissionIds: {
          refund: randomUUID(),
          extra: randomUUID(),
          correction: randomUUID(),
          leg: randomUUID(),
        },
        expected: [{ kind: "correction", amount: "10.00", way: "cash", lineIds: [] }],
      },
    );

    for (const refused of [billRefund, tenderRefund, giveBackPreview, giveBackPress]) {
      expect(refused.status, JSON.stringify(refused.json)).toBe(409);
      expect(refused.json).toEqual(refusal);
    }
    expect(
      await inTx(venue(), (tx) => tx.select().from(refunds).where(eq(refunds.saleId, advanceId))),
    ).toEqual([]);
    expect(await salesCorrecting(invoiceSaleId)).toEqual([]);
    expect(await salesCorrecting(advanceId)).toEqual([]);
  });

  it("once the table's invoice is given back in full, a plain €20.00 refund from the full invoice is refused, writing nothing, and €10.00 given back from it files an R1 by differences to its customer, sent as the full invoice was set to go", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const { invoiceSaleId, invoiceNumber } = await swappedOn25November(advanceId);
    await payRest(billId, "90.00");
    const finalSaleId = await restId(billId);
    const tableGiven = await giveBackFrom(finalSaleId, "90.00");
    expect(tableGiven.status, JSON.stringify(tableGiven.json)).toBe(200);
    const [row] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId)),
    );
    const advanceRefunds = () =>
      inTx(venue(), (tx) =>
        tx
          .select({ appliedAmount: refunds.appliedAmount, state: refunds.state })
          .from(refunds)
          .where(eq(refunds.saleId, advanceId)),
      );

    const refunded = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${invoiceSaleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: row!.id,
        appliedAmount: "20.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: { personId: venue().adminId, pin: "1234" },
      },
    );

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(409);
    expect(refunded.json).toEqual({
      code: "tender.refund_of_advance",
      params: {
        tenderId: row!.id,
        saleId: advanceId,
        invoiceNumber: (await advanceFacts(advanceId)).invoiceNumber,
      },
    });
    expect(await advanceRefunds()).toEqual([]);
    expect(await salesCorrecting(invoiceSaleId)).toEqual([]);
    expect(await salesCorrecting(advanceId)).toEqual([]);

    const given = await giveBackFrom(invoiceSaleId, "10.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({
      parts: [
        {
          kind: "correction",
          state: "completed",
          corrective: {
            customerName: "Acme SL",
            amount: "10.00",
            delivery: { medium: "receipt", designation: "original" },
          },
        },
      ],
    });
    const [r1, ...more] = await salesCorrecting(invoiceSaleId);
    expect(more).toEqual([]);
    expect(await salesCorrecting(advanceId)).toEqual([]);
    const filed = filedInvoiceOf(venue().db, r1!);
    expect(filed).toMatchObject({ kind: "R1", correctionKind: "I", total: "-10.00" });
    expect(filed.corrects.map((invoice) => invoice.number)).toEqual([invoiceNumber]);
    expect(filedRecipientsOf(venue().db, r1!)).toEqual([
      { name: "Acme SL", taxId: CUSTOMER_TAX_ID },
    ]);
    const [record] = filedInvoicesOf(venue().db, r1!, new Date());
    expect(record!.errors).toEqual([]);
    expect(filedBreakdown(r1!)).toEqual([["10.00", "-9.09", "-0.91"]]);
    expect(await advanceRefunds()).toEqual([{ appliedAmount: 1000, state: "completed" }]);
  });
});

/** Pays the rest of `billId`, €90.00 in cash, on the evening of 19 November: the table's invoice,
 * taking the advance off; its sale's id. */
async function paidOn19November(billId: string): Promise<string> {
  const paid = await cash(
    billId,
    "90.00",
    {},
    venue().appAt(clockAtIso("2026-11-19T20:00:00.000Z")),
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  return restId(billId);
}

/** The texts the A4 copy of `saleId` draws on the row whose first cell is `name`, left to right. */
async function a4Row(saleId: string, name: string): Promise<string[]> {
  const copy = await inTx(venue(), (tx) =>
    readReceiptEmailDocument(venue().backend, tx, venue().cfg, saleId),
  );
  const texts = layoutA4Invoice(copy)
    .flatMap((page) => page.elements)
    .flatMap((element) => (element.kind === "text" ? [element] : []));
  const cell = texts.filter((text) => text.text === name);
  expect(cell, name).toHaveLength(1);
  return texts
    .filter((text) => text.y === cell[0]!.y)
    .sort((one, other) => one.x - other.x)
    .map((text) => text.text);
}

describe("the table's invoice that took an advance off made a full invoice", () => {
  it("the full invoice prints the dish and the advance's line naming its number and 19/11/2026, −27.27 without VAT on the roll and −30.00 with VAT on A4, total 90.00; the credit prints that line at +30.00, total −90.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { creditSaleId, invoiceSaleId } = await swappedOn25November(finalSaleId);
    const words = await caption(advanceId);
    const advanceNumber = (await advanceFacts(advanceId)).invoiceNumber;
    expect(words).toBe(
      spanish.advanceTakenOff
        .replace("{paymentOnAccount}", spanish.paymentOnAccount)
        .replace("{number}", advanceNumber)
        .replace("{date}", "19/11/2026"),
    );

    const full = await readTicket(invoiceSaleId);
    expect(full.total).toBe("90.00");
    const fullLines = printed(full);
    expect(fullLines).toContain("1 Tasting menu (customer) 109,09 109,09");
    // The full invoice's roll prints prices without VAT, and wraps the date onto its own line.
    const at = fullLines.indexOf(`1 ${words.replace(" 19/11/2026", "")} -27,27 -27,27`);
    expect(at, JSON.stringify(fullLines)).not.toBe(-1);
    expect(fullLines[at + 1]).toBe("19/11/2026");
    expect(fullLines).toContain("TOTAL 90,00 €");
    expect(await a4Row(invoiceSaleId, "Tasting menu (customer)")).toEqual([
      "Tasting menu (customer)",
      "1",
      "109,09 €",
      "109,09 €",
      "10%",
      "120,00 €",
    ]);
    expect(await a4Row(invoiceSaleId, words)).toEqual([
      words,
      "1",
      "-27,27 €",
      "-27,27 €",
      "10%",
      "-30,00 €",
    ]);

    const credit = await readTicket(creditSaleId);
    expect(credit.total).toBe("-90.00");
    const creditLines = printed(credit);
    // One line for the meal, then the advance's line with its own figures beneath it.
    const meal = creditLines.indexOf(`${spanish.restaurantService} -120,00`);
    expect(meal, JSON.stringify(creditLines)).not.toBe(-1);
    expect(creditLines.slice(meal, meal + 4)).toEqual([
      `${spanish.restaurantService} -120,00`,
      `-1 ${words} 30,00`,
      ownFigures("27,27", "10%", "2,73"),
      "TOTAL -90,00 €",
    ]);
    expect(creditLines.join("\n")).not.toContain("Tasting menu");
    expect(await a4Row(creditSaleId, words)).toEqual([words, "-1", "30,00 €"]);
    expect(await a4Row(creditSaleId, spanish.restaurantService)).toEqual([
      spanish.restaurantService,
      "-120,00 €",
    ]);
  });

  it("opening the advance names the full invoice as what took it off, and so does the bill's Pay window, beside the table's invoice's sale", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { invoiceSaleId, invoiceNumber } = await swappedOn25November(finalSaleId);
    const named = { saleId: finalSaleId, invoiceNumber, reissuedAs: invoiceSaleId };

    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${advanceId}/receipt`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.takenOffBy).toEqual(named);
    expect((await payWindowAdvance(billId)).takenOffBy).toEqual(named);
  });

  it("control: without the swap, opening the advance and the Pay window name the table's invoice", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const named = {
      saleId: finalSaleId,
      invoiceNumber: (await advanceFacts(finalSaleId)).invoiceNumber,
    };

    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${advanceId}/receipt`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.takenOffBy).toEqual(named);
    expect((await payWindowAdvance(billId)).takenOffBy).toEqual(named);
  });

  it("Refund on the advance's payment is refused, naming the full invoice with €90.00 left to give back on the table's invoice", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { invoiceNumber } = await swappedOn25November(finalSaleId);
    const [row] = await inTx(venue(), (tx) =>
      tx
        .select({ paymentId: billAdvances.billPaymentId, tenderId: tenders.id })
        .from(billAdvances)
        .innerJoin(tenders, eq(tenders.saleId, billAdvances.advanceSaleId))
        .where(eq(billAdvances.advanceSaleId, advanceId)),
    );
    const supervisor = { personId: venue().adminId, pin: "1234" };

    const billRefund = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${row!.paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: supervisor,
      },
    );
    const tenderRefund = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: row!.tenderId,
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: supervisor,
      },
    );

    for (const refused of [billRefund, tenderRefund]) {
      expect(refused.status, JSON.stringify(refused.json)).toBe(409);
      expect(refused.json).toEqual({
        code: "advance.taken_off_final_invoice",
        params: { saleId: advanceId, finalSaleId, invoiceNumber, finalMoneyLeft: "90.00" },
      });
    }
    expect(
      await inTx(venue(), (tx) => tx.select().from(refunds).where(eq(refunds.saleId, advanceId))),
    ).toEqual([]);
  });

  it("once the full invoice's €90.00 is given back, Refund on the advance's own ticket is refused and Give money back on it gives its €30.00 back, filing its R5 to zero", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(finalSaleId);
    const fullGiven = await giveBackFrom(invoiceSaleId, "90.00");
    expect(fullGiven.status, JSON.stringify(fullGiven.json)).toBe(200);
    const [r1, ...more] = await salesCorrecting(invoiceSaleId);
    expect(more).toEqual([]);
    expect(filedBreakdown(r1!)).toEqual([["10.00", "-81.82", "-8.18"]]);
    const refundsOf = (saleId: string) =>
      inTx(venue(), (tx) =>
        tx
          .select({
            tenderId: refunds.tenderId,
            appliedAmount: refunds.appliedAmount,
            state: refunds.state,
          })
          .from(refunds)
          .where(eq(refunds.saleId, saleId)),
      );
    const tenderOf = async (saleId: string) => {
      const [tender] = await inTx(venue(), (tx) =>
        tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, saleId)),
      );
      return tender!.id;
    };
    expect(await refundsOf(finalSaleId)).toEqual([
      { tenderId: await tenderOf(finalSaleId), appliedAmount: 9000, state: "completed" },
    ]);
    const advanceTender = await tenderOf(advanceId);

    const refunded = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: advanceTender,
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: { personId: venue().adminId, pin: "1234" },
      },
    );

    expect(refunded).toEqual({
      status: 409,
      json: {
        code: "tender.refund_of_advance",
        params: {
          tenderId: advanceTender,
          saleId: advanceId,
          invoiceNumber: (await advanceFacts(advanceId)).invoiceNumber,
        },
      },
    });
    expect(await refundsOf(advanceId)).toEqual([]);
    expect(await salesCorrecting(advanceId)).toEqual([]);

    const given = await giveBackFrom(advanceId, "30.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(await refundsOf(advanceId)).toEqual([
      { tenderId: advanceTender, appliedAmount: 3000, state: "completed" },
    ]);
    const [r5, ...others] = await salesCorrecting(advanceId);
    expect(others).toEqual([]);
    expect(filedInvoiceOf(venue().db, r5!)).toMatchObject({
      kind: "R5",
      correctionKind: "I",
      total: "-30.00",
    });
    const [record] = filedInvoicesOf(venue().db, r5!, new Date());
    expect(record!.errors).toEqual([]);
    expect(filedBreakdown(r5!)).toEqual([["10.00", "-27.27", "-2.73"]]);
    expect(await salesCorrecting(finalSaleId)).toEqual([]);
    expect(await salesCorrecting(invoiceSaleId)).toEqual([r1]);
  });

  it("made a full invoice with the clock set back an hour before the table's invoice, opening the advance still names the full invoice, and Refund on its payment is refused", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { invoiceSaleId } = await makeFullInvoice(
      venue().appAt(clockAtIso("2026-11-19T19:00:00.000Z")),
      adminCookie,
      finalSaleId,
    );
    const invoiceNumber = (await advanceFacts(invoiceSaleId)).invoiceNumber;

    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${advanceId}/receipt`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.takenOffBy).toEqual({
      saleId: finalSaleId,
      invoiceNumber,
      reissuedAs: invoiceSaleId,
    });

    const [tender] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId)),
    );
    const refused = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: tender!.id,
        appliedAmount: "30.00",
        tipAmount: "0.00",
        reason: "Paid too much",
        override: { personId: venue().adminId, pin: "1234" },
      },
    );
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toEqual({
      code: "advance.taken_off_final_invoice",
      params: { saleId: advanceId, finalSaleId, invoiceNumber, finalMoneyLeft: "90.00" },
    });
    expect(
      await inTx(venue(), (tx) => tx.select().from(refunds).where(eq(refunds.saleId, advanceId))),
    ).toEqual([]);
  });

  it("€10.00 given back from the full invoice files an R1 of it whose lines are dishes only, and the Pay window still lists the advance at €30.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { invoiceSaleId } = await swappedOn25November(finalSaleId);

    const given = await giveBackFrom(invoiceSaleId, "10.00");

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const [r1, ...more] = await salesCorrecting(invoiceSaleId);
    expect(more).toEqual([]);
    // The final full invoice is the 120.00 meal less the 30.00 advance: 90.00 at 10%, 81.82 and
    // 8.18. Less the 10.00 (9.09 and 0.91) given back, the R1 restates it at 80.00, 72.73 and 7.27.
    expect(filedBreakdown(invoiceSaleId)).toEqual([["10.00", "81.82", "8.18"]]);
    expect(await storedAndFiledFigures(venue().db, r1!)).toEqual({
      stored: {
        total: -1000,
        vatBreakdown: [{ rate: "10.00", base: "-9.09", tax: "-0.91" }],
        restatedTotal: 8000,
        restatedVatBreakdown: [{ rate: "10.00", base: "72.73", tax: "7.27" }],
      },
      filed: {
        kind: "R1",
        correctionKind: "S",
        total: "80.00",
        breakdown: [["10.00", "72.73", "7.27"]],
        rectification: { base: "81.82", vat: "8.18" },
        errors: [],
      },
    });
    expect(
      await inTx(venue(), (tx) =>
        tx
          .select({
            lineGross: saleLines.lineGross,
            advanceRole: saleLines.advanceRole,
            deductsSaleId: saleLines.deductsSaleId,
          })
          .from(saleLines)
          .where(eq(saleLines.saleId, r1!)),
      ),
    ).toEqual([{ lineGross: -1000, advanceRole: null, deductsSaleId: null }]);
    expect(await payWindowAdvance(billId)).toMatchObject({
      saleId: advanceId,
      left: "30.00",
      ticket: { total: "30.00" },
    });
  });

  it("the workbook: the table's invoice and its full invoice take the advance off, the advance is taken off by the full invoice, the credit carries no cell", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const finalSaleId = await paidOn19November(billId);
    const { creditSaleId, invoiceSaleId, invoiceNumber } = await swappedOn25November(finalSaleId);
    const advanceNumber = (await advanceFacts(advanceId)).invoiceNumber;

    const exported = await inTx(venue(), (tx) =>
      listAccountantExport(tx, { from: "2000-01-01", to: "2999-12-31" }),
    );

    const byId = new Map(exported.invoices.map((invoice) => [invoice.id, invoice]));
    for (const saleId of [finalSaleId, invoiceSaleId])
      expect(byId.get(saleId)?.takesOff, saleId).toEqual([advanceNumber]);
    expect(byId.get(advanceId)?.advance).toEqual({ paidBy: "cash", takenOffBy: invoiceNumber });
    expect(byId.get(creditSaleId)).toBeDefined();
    expect(byId.get(creditSaleId)).not.toHaveProperty("advance");
    expect(byId.get(creditSaleId)).not.toHaveProperty("takesOff");
  });

  it("a takeaway bill whose 10% salad a refund took down to the €10.00 advance keeps a 10.00 / 0.00 / 0.00 group beside the 21% wine on the credit and the full invoice, stored and filed", async () => {
    const billId = await seatedTakeaway("Salad bowl", "Wine case");
    const advanceId = await advance(billId, "10.00", venue().appAt(clockAtIso(ADVANCE_DAY)));
    const finalSaleId = await paidOn19November(billId);
    const [salad] = await inTx(venue(), (tx) =>
      tx
        .select({ id: saleLines.id })
        .from(saleLines)
        .where(eq(saleLines.saleId, finalSaleId))
        .orderBy(saleLines.lineNo),
    );
    await giveBack(finalSaleId, {
      gross: "10.00",
      lineIds: [salad!.id],
      note: "Sent back",
      expectedSplit: [{ rate: "10.00", base: "9.09", tax: "0.91" }],
    });

    const { creditSaleId, invoiceSaleId } = await swappedOn25November(finalSaleId);

    for (const [saleId, sign] of [
      [invoiceSaleId, 1],
      [creditSaleId, -1],
    ] as const) {
      expect(await storedBreakdown(saleId)).toEqual({
        total: sign * 8000,
        vatBreakdown: [
          { rate: "10.00", base: "0.00", tax: "0.00" },
          { rate: "21.00", base: (sign * 66.12).toFixed(2), tax: (sign * 13.88).toFixed(2) },
        ],
      });
      expect(
        await inTx(venue(), (tx) =>
          tx
            .select({
              vatRate: saleLines.vatRate,
              lineTotal: saleLines.lineTotal,
              lineGross: saleLines.lineGross,
              advanceRole: saleLines.advanceRole,
              deductsSaleId: saleLines.deductsSaleId,
            })
            .from(saleLines)
            .where(eq(saleLines.saleId, saleId))
            .orderBy(saleLines.lineNo),
        ),
        saleId,
      ).toEqual([
        {
          vatRate: 1000,
          lineTotal: sign * 909,
          lineGross: sign * 1000,
          advanceRole: null,
          deductsSaleId: null,
        },
        {
          vatRate: 2100,
          lineTotal: sign * 6612,
          lineGross: sign * 8000,
          advanceRole: null,
          deductsSaleId: null,
        },
        {
          vatRate: 1000,
          lineTotal: sign * -909,
          lineGross: sign * -1000,
          advanceRole: "deduction",
          deductsSaleId: advanceId,
        },
      ]);
    }
    expect(filedBreakdown(invoiceSaleId)).toEqual([
      ["10.00", "0.00", "0.00"],
      ["21.00", "66.12", "13.88"],
    ]);
    expect(filedBreakdown(creditSaleId)).toEqual([
      ["10.00", "0.00", "0.00"],
      ["21.00", "-66.12", "-13.88"],
    ]);
  });
});
