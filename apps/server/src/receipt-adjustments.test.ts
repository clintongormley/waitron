import { testTradingAdmission } from "./testing/trading-admission.js";
import { readBillEditState } from "./bill-editing.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  billPayments,
  sales,
  saleLines,
  taxpayer,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { adjustments, type AdjustmentAction } from "@waitron/adjustments";
import { decimal, decimalToCents, workingOrderId } from "@waitron/shared";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { recordSale } from "@waitron/core";
import { prepareIssueClock } from "@waitron/fiscal";
import { applyAdjustment, type AdjustmentArgs } from "./adjustments-apply.js";
import { receiptLines } from "./receipt-adjustments.js";
import { beforeVatFigures, isFiled } from "./receipt-figures.js";
import { ticketLinesFrom, type ReceiptSource } from "./receipt-lines.js";
import { formatReceipt } from "./receipt-ticket.js";
import { printedLines } from "./testing/decode-ticket.js";
import {
  billWith,
  inTx,
  lineIdOf,
  todayLine,
  provisionAdjustmentVenue,
  takeawayRates,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { readSettledTicket } from "./till-sale.js";
import { paySavedBillInCash } from "./testing/bill-payment-fixture.js";
import { openTillSession } from "./testing/session-device.js";
import { readStoredOrder, storedOrderTotal } from "./stored-order-lines.js";
import { crystallised, discountRowsHeldOn } from "./testing/bill-discounts.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { ReceiptAdjustment } from "./till-sale.js";
import { closeZeroBill } from "./bill-payments.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import "./errors.js";

// What a receipt prints beneath a comped or discounted dish, and after the goods for a discount on
// the whole bill, read from the bill's adjustment records.
let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

type Ask = Partial<Omit<AdjustmentArgs, "amount">> & { action: AdjustmentAction; amount?: string };

async function adjust(billId: string, ask: Ask): Promise<void> {
  await inTx(venue, async (tx) => {
    const [order] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const { amount, ...rest } = ask;
    await applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        expectedEdit: await readBillEditState(tx, billId),
        orderId: billId,
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        lineId: null,
        reasonId: ask.action === "cancel" ? venue.reasonId.houseVoid : venue.reasonId.house,
        note: null,
        operatorId: venue.supervisorId,
        ...rest,
        ...(amount === undefined ? {} : { amount: decimal(amount) }),
      },
      venue.venueLocale,
    );
  });
}

async function payCash(billId: string, amount: string) {
  const personId = venue.staffId;
  const deps = {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
  };
  const operator = {
    personId,
    sessionId: await openTillSession(venue.db, { personId, deviceId: venue.cfg.origin.deviceId }),
  };
  if (amount !== "0.00") return paySavedBillInCash(deps, venue.cfg, operator, billId, amount);

  const { invoice } = await closeZeroBill(
    deps,
    venue.cfg,
    billId,
    {
      expectedEdit: await readBillEditState(venue.db, billId),
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    operator,
  );
  return invoice;
}

const bill = async (lines: RoundLine[], opts: { dining?: "takeaway" } = {}) =>
  (await billWith(venue, lines, opts)).billId;

/** The receipt's lines for the bill as it stands, with what each prints beneath it. */
function receiptOf(billId: string) {
  return inTx(venue, async (tx) => {
    const stored = await readStoredOrder(tx, billId);
    return receiptLines(tx, billId, stored.gross, stored.identities);
  });
}

/** `[name, quantity, gross, listGross, adjustments]` per line. */
function shown(receipt: Awaited<ReturnType<typeof receiptOf>>) {
  return receipt.lines.map((line) => [
    line.descriptions["es-ES"],
    line.quantity,
    line.gross,
    line.listGross,
    line.adjustments,
  ]);
}

/** Files the bill as a full invoice to a business, paid by card, and returns the invoice's lines. */
async function invoiceOf(billId: string) {
  return (await fullInvoiceOf(billId)).lines;
}

/** Files the bill as a full invoice to a business, paid by card, and returns the invoice. */
async function fullInvoiceOf(billId: string) {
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
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    return await inTx(venue, async (tx) => {
      const [payment] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: billId,
          submissionId: randomUUID(),
          fingerprint: `receipt-f1-family-${billId}`,
          kind: "contribution",
          method: "card",
          applied: decimalToCents(await storedOrderTotal(tx, billId)),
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
      ).invoice!;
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

/** `[name, quantity, dishFamily]` per line. */
const families = (
  lines: readonly { descriptions: Record<string, string>; quantity: string; dishFamily?: number }[],
) => lines.map((line) => [line.descriptions["es-ES"], line.quantity, line.dishFamily]);

describe("receiptLines", () => {
  it("keeps filed net figures with discounted and weighted F1 lines in either display order", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Ham", quantity: "0.250" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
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
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const receipt = await inTx(venue, async (tx) => {
        const [payment] = await tx
          .insert(billPayments)
          .values({
            workingOrderId: billId,
            submissionId: randomUUID(),
            fingerprint: "receipt-f1-net",
            kind: "contribution",
            method: "card",
            applied: 1680,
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
        ).invoice!;
      });
      const replay = await inTx(venue, (tx) =>
        readSettledTicket(venue.backend, tx, venue.cfg, billId),
      );
      const expected = [
        {
          quantity: "1",
          gross: "10.80",
          listGross: "12.00",
          listUnitPriceGross: "12.00",
          net: { unitPrice: "9.82", priceQuantity: "1.000", base: "9.82", rate: "10.00" },
          adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.20" }],
        },
        {
          quantity: "0.25",
          gross: "6.00",
          net: { unitPrice: "21.82", priceQuantity: "1.000", base: "5.45", rate: "10.00" },
        },
      ];
      expect(receipt.lines).toMatchObject(expected);
      expect(replay.lines).toMatchObject(expected);
      expect(receipt.lines[1]).not.toHaveProperty("listUnitPriceGross");
      expect(replay.lines[1]).not.toHaveProperty("listUnitPriceGross");
      expect(replay.vatBreakdown).toEqual([{ rate: "10.00", base: "15.27", tax: "1.53" }]);
      expect(replay.total).toBe("16.80");
      const reordered = await inTx(venue, async (tx) => {
        const stored = await readStoredOrder(tx, billId);
        const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
        return receiptLines(
          tx,
          billId,
          { lines: [...stored.gross.lines].reverse() },
          [...stored.identities].reverse(),
          sale!.id,
        );
      });
      expect(reordered.lines).toMatchObject([...expected].reverse());
      expect(receipt.lines).toMatchObject([{ net: { tax: "0.98" } }, { net: { tax: "0.55" } }]);
      expect(replay.lines).toMatchObject([{ net: { tax: "0.98" } }, { net: { tax: "0.55" } }]);
      const changedDisplay = await inTx(venue, async (tx) => {
        const stored = await readStoredOrder(tx, billId);
        const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
        return receiptLines(
          tx,
          billId,
          {
            lines: stored.gross.lines.map((line) => ({ ...line, lineGross: decimal("99.99") })),
          },
          stored.identities,
          sale!.id,
        );
      });
      expect(changedDisplay.lines).toMatchObject([
        { gross: "10.80", net: { base: "9.82", tax: "0.98" } },
        { gross: "6.00", net: { base: "5.45", tax: "0.55" } },
      ]);
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(taxpayer)
          .set({ taxpayerDomicile: taxpayerRow!.taxpayerDomicile })
          .where(eq(taxpayer.id, 1)),
      );
    }
  });

  it("reads back a weighed F1 line's stored price before its discount", async () => {
    const billId = await bill([{ name: "Ham", quantity: "0.123" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    const [line] = await invoiceOf(billId);
    expect(line).toMatchObject({
      quantity: "0.123",
      gross: "2.65",
      listGross: "2.95",
      listUnitPriceGross: "24.00",
      net: { base: "2.41", rate: "10.00" },
    });
    if (!isFiled(line!)) throw new Error("the F1 line carries no filed figures");
    expect(beforeVatFigures(line)).toEqual({ price: "21.82", amount: "2.68", discount: "0.27" });
  });

  it("replays an F1 discount from the filed list price rather than the display identity", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Ham", quantity: "0.250" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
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
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const original = await inTx(venue, async (tx) => {
        const [payment] = await tx
          .insert(billPayments)
          .values({
            workingOrderId: billId,
            submissionId: randomUUID(),
            fingerprint: "receipt-f1-list-snapshot",
            kind: "contribution",
            method: "card",
            applied: 1680,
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
        ).invoice!;
      });
      const changedIdentity = await inTx(venue, async (tx) => {
        const stored = await readStoredOrder(tx, billId);
        const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
        const saved = await tx
          .select({
            listGross: saleLines.listGross,
            listUnitPriceGross: saleLines.listUnitPriceGross,
          })
          .from(saleLines)
          .where(eq(saleLines.saleId, sale!.id))
          .orderBy(saleLines.lineNo);
        expect(saved).toEqual([
          { listGross: 1200, listUnitPriceGross: 1200 },
          { listGross: null, listUnitPriceGross: null },
        ]);
        const identities = stored.identities.map((identity) => ({
          ...identity,
          listUnitGross: decimal("99.00"),
        }));
        const preview = await receiptLines(tx, billId, stored.gross, identities);
        expect(preview.lines[0]!.listGross).toBe("99.00");
        return receiptLines(
          tx,
          billId,
          { lines: stored.gross.lines.map((line) => ({ ...line, lineGross: decimal("99.99") })) },
          identities,
          sale!.id,
        );
      });
      for (const receipt of [original, changedIdentity]) {
        expect(receipt.lines[0]).toMatchObject({
          listGross: "12.00",
          adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.20" }],
          net: { base: "9.82", tax: "0.98" },
        });
        expect(receipt.lines[1]).not.toHaveProperty("listGross");
        expect(receipt.lines[1]).not.toHaveProperty("adjustments");
      }
      const [sale] = await inTx(venue, (tx) =>
        tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
      );
      await expect(
        inTx(venue, (tx) =>
          tx.update(saleLines).set({ listGross: 9900 }).where(eq(saleLines.saleId, sale!.id)),
        ),
      ).rejects.toThrow("sale_lines is append-only");
      const replay = await inTx(venue, (tx) =>
        readSettledTicket(venue.backend, tx, venue.cfg, billId),
      );
      expect(replay.lines[0]!.listGross).toBe("12.00");
    } finally {
      await inTx(venue, (tx) =>
        tx
          .update(taxpayer)
          .set({ taxpayerDomicile: taxpayerRow!.taxpayerDomicile })
          .where(eq(taxpayer.id, 1)),
      );
    }
  });

  it("carries an Each context flag to the filed extra's display line", async () => {
    const billId = await bill([{ name: "Pizza", olives: 1 }]);
    const childId = await lineIdOf(venue, billId, 2);
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ unitName: { es: "pzas" }, unitPrecision: 0 })
        .where(eq(workingOrderLines.id, childId));
    });

    const receipt = await receiptOf(billId);
    expect(receipt.lines[1]).toMatchObject({ quantity: "1", soldInEach: true });
  });

  it("carries the Each context flag to a dish's line, and not to a dish sold by weight", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Ham", quantity: "0.350" }]);
    const dishId = await lineIdOf(venue, billId, 1);
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ unitName: { es: "pzas" }, unitPrecision: 0 })
        .where(eq(workingOrderLines.id, dishId));
    });

    const receipt = await receiptOf(billId);
    expect(receipt.lines[0]).toMatchObject({ unitName: { es: "pzas" }, soldInEach: true });
    expect(receipt.lines[1]!.unitName).not.toBeNull();
    expect(receipt.lines[1]).not.toHaveProperty("soldInEach");
  });

  it("puts a comp of one of three units under the unit it split off", async () => {
    const billId = await bill([{ name: "Burger", quantity: "3" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "comp",
      quantity: "1",
    });
    await crystallised(venue, billId);

    const receipt = await receiptOf(billId);

    expect(shown(receipt)).toEqual([
      ["Beef burger", "2", "24.00", undefined, undefined],
      ["Beef burger", "1", "0.00", "12.00", [{ kind: "comp", amount: "12.00" }]],
    ]);
    expect(receipt).not.toHaveProperty("billAdjustments");
    expect(receipt.lines[0]).not.toHaveProperty("adjustments");
  });

  it("names a line's percentage discount and what it took off", async () => {
    const billId = await bill([{ name: "Bottle" }, { name: "Bread" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await crystallised(venue, billId);

    expect(shown(await receiptOf(billId))).toEqual([
      [
        "Bottle of Rioja",
        "1",
        "27.00",
        "30.00",
        [{ kind: "discount", percentBp: 1000, amount: "3.00" }],
      ],
      ["Country bread", "1", "2.50", undefined, undefined],
    ]);
  });

  it("lists a discount on the whole bill apart from every line", async () => {
    const billId = await bill([{ name: "Bottle" }, { name: "Bread" }]);
    await adjust(billId, { action: "discount_percent", percentBp: 1000 });
    await crystallised(venue, billId);

    const receipt = await receiptOf(billId);

    expect(receipt.billAdjustments).toEqual([
      { kind: "discount", percentBp: 1000, amount: "3.25" },
    ]);
    expect(receipt.lines.map((line) => line.adjustments)).toEqual([undefined, undefined]);
  });

  it("keeps a line's comp and a later amount off the bill each where it was made", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Bottle" }]);
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
    await adjust(billId, { action: "discount_amount", amount: "5.00" });
    await crystallised(venue, billId);

    const receipt = await receiptOf(billId);

    expect(receipt.lines.map((line) => line.adjustments)).toEqual([
      [{ kind: "comp", amount: "12.00" }],
      undefined,
    ]);
    expect(receipt.billAdjustments).toEqual([
      { kind: "discount", percentBp: 1667, amount: "5.00" },
    ]);
  });

  it("falls back to what each dish lost when the records no longer add up to the bill", async () => {
    const billId = await bill([{ name: "Burger", quantity: "3" }, { name: "Bottle" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_amount",
      amount: "3.00",
    });
    await adjust(billId, { action: "discount_percent", percentBp: 1000 });
    await crystallised(venue, billId);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "1",
    });

    const receipt = await receiptOf(billId);

    expect(receipt).not.toHaveProperty("billAdjustments");
    expect(shown(receipt)).toEqual([
      ["Beef burger", "2", "19.80", "24.00", [{ kind: "discount", amount: "4.20" }]],
      ["Bottle of Rioja", "1", "27.00", "30.00", [{ kind: "discount", amount: "3.00" }]],
    ]);
  });

  it("falls back to one line per dish, its extras included, and none for an untouched dish", async () => {
    const billId = await bill([
      { name: "Burger", quantity: "3" },
      { name: "Bread" },
      { name: "Pizza", olives: 1 },
    ]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_amount",
      amount: "3.00",
    });
    await adjust(billId, { ...(await todayLine(venue, billId, 3)), action: "comp" });
    await crystallised(venue, billId);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "1",
    });

    expect(shown(await receiptOf(billId))).toEqual([
      ["Beef burger", "2", "22.00", "24.00", [{ kind: "discount", amount: "2.00" }]],
      ["Country bread", "1", "2.50", undefined, undefined],
      ["Margherita pizza", "1", "0.00", "9.00", [{ kind: "comp", amount: "10.50" }]],
      ["Marinated olives", "1", "0.00", "1.50", undefined],
    ]);
  });

  it("falls back when a record names a row that is not on this receipt, even if the sums agree", async () => {
    const billId = await bill([{ name: "Burger" }]);
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
    await crystallised(venue, billId);

    const receipt = await inTx(venue, async (tx) => {
      const stored = await readStoredOrder(tx, billId);
      // The same row under another id: the €12.00 record still adds up, but names no row here.
      const elsewhere = stored.identities.map((identity) => ({ ...identity, id: randomUUID() }));
      return receiptLines(tx, billId, stored.gross, elsewhere);
    });

    expect(shown(receipt)).toEqual([
      ["Beef burger", "1", "0.00", "12.00", [{ kind: "comp", amount: "12.00" }]],
    ]);
  });

  it("reads nothing when no line was comped or discounted", async () => {
    const billId = await bill([{ name: "Burger" }]);
    const stored = await inTx(venue, (tx) => readStoredOrder(tx, billId));
    // A line with a unit name reads whether it was sold in Each; this case is about adjustments.
    const gross = { lines: stored.gross.lines.map((line) => ({ ...line, unitName: null })) };
    const unreadable = new Proxy({} as Transaction, {
      get: () => {
        throw new Error("the bill's adjustments were read");
      },
    });

    await expect(receiptLines(unreadable, billId, gross, stored.identities)).resolves.toEqual({
      lines: ticketLinesFrom(gross, stored.identities),
    });
  });

  it("prints a paid bill's comp, percentage off a line and discount on the bill, adding up", async () => {
    // Taken away, so the 21% Burger and Bottle and the 10% Bread print two rate letters.
    await takeawayRates(venue, { Burger: "21.00", Bottle: "21.00" });
    const billId = await bill([{ name: "Burger" }, { name: "Bottle" }, { name: "Bread" }], {
      dining: "takeaway",
    });
    await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "discount_percent",
      percentBp: 2000,
    });
    await adjust(billId, { action: "discount_percent", percentBp: 1000 });
    const result = await payCash(billId, "23.85");

    const printed = printedLines(
      formatReceipt({
        result,
        issuer: { venueName: "Ajustes SL", nif: "62000003K" },
        receipt: {},
        invoiceLocale: "es-ES",
        printer: {
          paperWidth: "80mm",
          resolution: "180dpi",
        },
      }),
    );
    const start = printed.findIndex((line) => line.startsWith(`${result.invoiceNumber} `)) + 2;

    const at80 = (label: string, amount: string) =>
      label + " ".repeat(42 - label.length - amount.length) + amount;
    const rule = printed.findIndex((line, at) => at > start && /^-+$/.test(line));
    expect(printed.slice(start, rule)).toEqual([
      at80("1 × Beef burger", "12,00 A"),
      at80("  Descuento 100 %", "-12,00 A"),
      at80("1 × Bottle of Rioja", "30,00 A"),
      at80("  Descuento 20 %", "-6,00 A"),
      at80("1 × Country bread", "2,50 B"),
      at80("Descuento 10 %", "-2,65"),
    ]);
    expect(printed).toContain(`TOTAL${" ".repeat(9)}23,85 €`);
  });

  describe("a full comp", () => {
    const at80 = (label: string, amount: string) =>
      label + " ".repeat(42 - label.length - amount.length) + amount;

    /** Pays the bill in cash and returns the result and its printed goods, up to the first rule. */
    async function payAndPrint(billId: string, amount: string) {
      const result = await payCash(billId, amount);
      const printed = printedLines(
        formatReceipt({
          result,
          issuer: { venueName: "Ajustes SL", nif: "62000003K" },
          receipt: {},
          invoiceLocale: "es-ES",
          printer: { paperWidth: "80mm", resolution: "180dpi" },
        }),
      );
      const start = printed.findIndex((line) => line.startsWith(`${result.invoiceNumber} `)) + 2;
      const rule = printed.findIndex((line, at) => at > start && /^-+$/.test(line));
      return { result, goods: printed.slice(start, rule) };
    }

    it("prints an amount that took the Burger's whole price as Descuento 100 %", async () => {
      const billId = await bill([{ name: "Burger" }]);
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_amount",
        amount: "12.00",
      });

      const { result, goods } = await payAndPrint(billId, "0.00");

      expect(result.lines[0]!.adjustments).toEqual([{ kind: "comp", amount: "12.00" }]);
      expect(goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 100 %", "-12,00"),
      ]);
    });

    // Each line prints what its own step took: everything a 50% left is 100% of it, however it was
    // asked for (owner, 2026-10-28).
    it.each<[string, Ask, ReceiptAdjustment]>([
      ["Free", { action: "comp" }, { kind: "comp", amount: "6.00" }],
      [
        "100 %",
        { action: "discount_percent", percentBp: 10000 },
        { kind: "discount", percentBp: 10000, amount: "6.00" },
      ],
      [
        "€6.00 off",
        { action: "discount_amount", amount: "6.00" },
        { kind: "comp", amount: "6.00" },
      ],
    ])("prints %s after a 50% as Descuento 100 % of what was left", async (_, second, entry) => {
      const billId = await bill([{ name: "Burger" }]);
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_percent",
        percentBp: 5000,
      });
      await crystallised(venue, billId);
      await adjust(billId, { ...(await todayLine(venue, billId, 1)), ...second });

      const { result, goods } = await payAndPrint(billId, "0.00");

      expect(result.lines[0]!.adjustments).toEqual([
        { kind: "discount", percentBp: 5000, amount: "6.00" },
        entry,
      ]);
      expect(goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 50 %", "-6,00"),
        at80("  Descuento 100 %", "-6,00"),
      ]);
    });

    it("prints two €6.00 amounts off the €12.00 Burger as 50% and then 100%", async () => {
      const billId = await bill([{ name: "Burger" }]);
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_amount",
        amount: "6.00",
      });
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_amount",
        amount: "6.00",
      });

      const { goods } = await payAndPrint(billId, "0.00");

      expect(goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 50 %", "-6,00"),
        at80("  Descuento 100 %", "-6,00"),
      ]);
    });

    /** The bill's records as `[action, percentBp, reduction]`, in the order they were written. */
    async function recordsOf(billId: string) {
      const rows = await inTx(venue, (tx) =>
        tx
          .select({
            action: adjustments.action,
            percentBp: adjustments.percentBp,
            reduction: adjustments.reduction,
          })
          .from(adjustments)
          .where(eq(adjustments.workingOrderId, billId))
          .orderBy(sql`${adjustments}.rowid`),
      );
      return rows.map(({ action, percentBp, reduction }) => [action, percentBp, reduction]);
    }

    it("prints Free on a Burger already holding 10% and nothing for the 10%, which Free leaves nothing to take and is recorded with nothing off", async () => {
      const billId = await bill([{ name: "Burger" }, { name: "Bread" }]);
      const burger = await todayLine(venue, billId, 1);
      await adjust(billId, { ...burger, action: "discount_percent", percentBp: 1000 });
      await adjust(billId, { ...burger, action: "comp" });

      const { goods } = await payAndPrint(billId, "2.50");

      expect(goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 100 %", "-12,00"),
        at80("1 × Country bread", "2,50"),
      ]);
      expect(await recordsOf(billId)).toEqual([
        ["comp", null, 1200],
        ["discount_percent", 1000, 0],
      ]);
    });

    it("prints and records 10% on a Burger beside Free on the Bread, as the 10% takes 1.20", async () => {
      const billId = await bill([{ name: "Burger" }, { name: "Bread" }]);
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "discount_percent",
        percentBp: 1000,
      });
      await adjust(billId, { ...(await todayLine(venue, billId, 2)), action: "comp" });

      const { goods } = await payAndPrint(billId, "10.80");

      expect(goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 10 %", "-1,20"),
        at80("1 × Country bread", "2,50"),
        at80("  Descuento 100 %", "-2,50"),
      ]);
      expect(await recordsOf(billId)).toEqual([
        ["discount_percent", 1000, 120],
        ["comp", null, 250],
      ]);
    });

    it("prints nothing for 10% on the whole bill once Free on its one Burger leaves nothing to take, recording it with nothing off", async () => {
      const billId = await bill([{ name: "Burger" }]);
      await adjust(billId, { action: "discount_percent", percentBp: 1000 });
      await adjust(billId, { ...(await todayLine(venue, billId, 1)), action: "comp" });

      const { result, goods } = await payAndPrint(billId, "0.00");

      expect(result.billAdjustments).toBeUndefined();
      expect(goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 100 %", "-12,00"),
      ]);
      expect(await recordsOf(billId)).toEqual([
        ["comp", null, 1200],
        ["discount_percent", 1000, 0],
      ]);
    });

    it("prints an amount on the whole bill as Descuento 100 % only when it left the bill at zero", async () => {
      const whole = await bill([{ name: "Burger" }]);
      await adjust(whole, { action: "discount_amount", amount: "12.00" });
      const part = await bill([{ name: "Burger" }]);
      await adjust(part, { action: "discount_amount", amount: "5.00" });

      const wholePrinted = await payAndPrint(whole, "0.00");
      const partPrinted = await payAndPrint(part, "7.00");

      expect(wholePrinted.result.billAdjustments).toEqual([{ kind: "comp", amount: "12.00" }]);
      expect(wholePrinted.goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("Descuento 100 %", "-12,00"),
      ]);
      expect(partPrinted.result.billAdjustments).toEqual([
        { kind: "discount", percentBp: 4167, amount: "5.00" },
      ]);
      expect(partPrinted.goods).toEqual([
        at80("1 × Beef burger", "12,00"),
        at80("Descuento 41,67 %", "-5,00"),
      ]);
    });

    it("prints a Free comp of one of three Burgers beneath the Burger it carved off", async () => {
      const billId = await bill([{ name: "Burger", quantity: "3" }]);
      await adjust(billId, {
        ...(await todayLine(venue, billId, 1)),
        action: "comp",
        quantity: "1",
      });

      const { result, goods } = await payAndPrint(billId, "24.00");

      expect(result.lines.map((line) => [line.quantity, line.adjustments])).toEqual([
        ["2", undefined],
        ["1", [{ kind: "comp", amount: "12.00" }]],
      ]);
      expect(goods).toEqual([
        at80("2 × Beef burger", "24,00"),
        "    12,00 € por unidad",
        at80("1 × Beef burger", "12,00"),
        at80("  Descuento 100 %", "-12,00"),
      ]);
    });
  });

  it("stores the unit price before a discount on a bill paid at once, and nothing on an untouched line", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Bread" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await payCash(billId, "13.30");

    const saved = await inTx(venue, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
      return tx
        .select({
          listGross: saleLines.listGross,
          listUnitPriceGross: saleLines.listUnitPriceGross,
        })
        .from(saleLines)
        .where(eq(saleLines.saleId, sale!.id))
        .orderBy(saleLines.lineNo);
    });
    expect(saved).toEqual([
      { listGross: 1200, listUnitPriceGross: 1200 },
      { listGross: null, listUnitPriceGross: null },
    ]);
  });

  it("prints a whole-line discount that split the line in two beneath the line it was made on", async () => {
    // Taken away, so the 21% Croquettes and the 10% Bread print two rate letters.
    await takeawayRates(venue, { Croquettes: "21.00" });
    const billId = await bill([{ name: "Croquettes", quantity: "3" }, { name: "Bread" }], {
      dining: "takeaway",
    });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_amount",
      amount: "1.00",
    });
    const result = await payCash(billId, "11.49");

    const printed = printedLines(
      formatReceipt({
        result,
        issuer: { venueName: "Ajustes SL", nif: "62000003K" },
        receipt: {},
        invoiceLocale: "es-ES",
        printer: {
          paperWidth: "80mm",
          resolution: "180dpi",
        },
      }),
    );
    const start = printed.findIndex((line) => line.startsWith(`${result.invoiceNumber} `)) + 2;
    const at80 = (label: string, amount: string) =>
      label + " ".repeat(42 - label.length - amount.length) + amount;
    const rule = printed.findIndex((line, at) => at > start && /^-+$/.test(line));
    // The row's 1.00 is shared over its portions, the cent left over to the first (plan D10), so the
    // first portion is the one priced apart and the discount prints beneath it.
    expect(printed.slice(start, rule)).toEqual([
      at80("1 × Ham croquettes", "3,33 A"),
      at80("  Descuento 10,01 %", "-1,00 A"),
      at80("2 × Ham croquettes", "6,66 A"),
      "    3,33 € por unidad",
      at80("1 × Country bread", "2,50 B"),
    ]);
  });

  it("marks both rows of a full invoice's line its own discount split into two prices as one family", async () => {
    // Grouped, as an order stored before portions: a row of portions takes 10% of each, one price.
    const { billId } = await billWith(venue, [{ name: "Croquettes", quantity: "3" }], {
      shape: "grouped",
    });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });

    expect(families(await invoiceOf(billId))).toEqual([
      ["Ham croquettes", "2", 0],
      ["Ham croquettes", "1", 0],
    ]);
  });

  it("marks a family whose rows another dish sits between, and leaves that dish unmarked", async () => {
    // Grouped, as an order stored before portions.
    const { billId } = await billWith(
      venue,
      [{ name: "Croquettes", quantity: "3" }, { name: "Burger" }],
      { shape: "grouped" },
    );
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await adjust(billId, { action: "discount_percent", percentBp: 1000 });

    const lines = await invoiceOf(billId);
    expect(families(lines)).toEqual([
      ["Ham croquettes", "2", 0],
      ["Beef burger", "1", undefined],
      ["Ham croquettes", "1", 0],
    ]);
    expect(lines[1]).not.toHaveProperty("dishFamily");
  });

  it("joins the burger a discount carved off three only to those three, not to a burger ordered on its own", async () => {
    // Grouped, as an order stored before portions.
    const { billId } = await billWith(
      venue,
      [{ name: "Burger" }, { name: "Burger", quantity: "3" }],
      { shape: "grouped" },
    );
    await adjust(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "discount_percent",
      percentBp: 1000,
      quantity: "1",
    });

    const lines = await invoiceOf(billId);
    expect(families(lines)).toEqual([
      ["Beef burger", "1", undefined],
      ["Beef burger", "2", 1],
      ["Beef burger", "1", 1],
    ]);
    expect(lines[0]).not.toHaveProperty("dishFamily");
  });

  it("joins the burger a discount takes of a row of three only to that row, not to a burger ordered on its own", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Burger", quantity: "3" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "discount_percent",
      percentBp: 1000,
      quantity: "1",
    });

    const lines = await invoiceOf(billId);
    expect(families(lines)).toEqual([
      ["Beef burger", "1", undefined],
      ["Beef burger", "2", 1],
      ["Beef burger", "1", 1],
    ]);
  });

  it("marks a family the discount on the bill split, and not a dish only its own discount touched", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Croquettes", quantity: "3" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await adjust(billId, { action: "discount_percent", percentBp: 1000 });

    const lines = await invoiceOf(billId);
    expect(families(lines)).toEqual([
      ["Beef burger", "1", undefined],
      ["Ham croquettes", "2", 1],
      ["Ham croquettes", "1", 1],
    ]);
    expect(lines[0]).not.toHaveProperty("dishFamily");
  });

  it("marks a dish's extras rows with the family's number when a discount carves part of the dish off", async () => {
    const billId = await bill([{ name: "Pizza", quantity: "3", olives: 1 }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
      quantity: "1",
    });

    const lines = await invoiceOf(billId);
    expect(families(lines)).toEqual([
      ["Margherita pizza", "2", 0],
      ["Marinated olives", "2", 0],
      ["Margherita pizza", "1", 0],
      ["Marinated olives", "1", 0],
    ]);
  });

  it("keeps a dish family when Free on the portion a discount carved off leaves the discount nothing, printing only the Free", async () => {
    const billId = await bill([{ name: "Pizza", quantity: "3", olives: 1 }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
      quantity: "1",
    });
    const [held] = await inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
    await adjust(billId, { lineId: held!.lineId!, action: "comp" });

    const invoice = await fullInvoiceOf(billId);
    const printed = printedLines(
      formatReceipt({
        result: invoice,
        issuer: { venueName: "Ajustes SL", nif: "62000003K" },
        receipt: {},
        invoiceLocale: "es-ES",
        printer: { paperWidth: "80mm", resolution: "180dpi" },
      }),
    );
    expect(printed.filter((line) => line.includes("Descuento"))).toEqual([
      "      Descuento 100 %                -9,54",
    ]);
    expect(families(invoice.lines)).toEqual([
      ["Margherita pizza", "2", 0],
      ["Marinated olives", "2", 0],
      ["Margherita pizza", "1", 0],
      ["Marinated olives", "1", 0],
    ]);
    expect(invoice.lines.map((line) => line.adjustments)).toEqual([
      undefined,
      undefined,
      [{ kind: "comp", amount: "10.50" }],
      undefined,
    ]);
  });

  it("marks no family on a simplified receipt", async () => {
    // Grouped, as an order stored before portions: a row of portions takes 10% of each, one price.
    const { billId } = await billWith(venue, [{ name: "Croquettes", quantity: "3" }], {
      shape: "grouped",
    });
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    const result = await payCash(billId, "9.00");

    expect(result.lines).toHaveLength(2);
    for (const line of result.lines) expect(line).not.toHaveProperty("dishFamily");
  });

  it("marks no family when the records no longer add up to the bill", async () => {
    const billId = await bill([{ name: "Croquettes", quantity: "3" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "discount_percent",
      percentBp: 1000,
    });
    await crystallised(venue, billId);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 1)),
      action: "cancel",
      quantity: "1",
    });

    const lines = await invoiceOf(billId);
    expect(lines.some((line) => line.adjustments?.some((entry) => "percentBp" in entry))).toBe(
      false,
    );
    for (const line of lines) expect(line).not.toHaveProperty("dishFamily");
  });

  it("gives a full invoice's lines no price each, issued, reprinted or rebuilt", async () => {
    const billId = await bill([{ name: "Croquettes", quantity: "3" }, { name: "Burger" }]);
    await adjust(billId, {
      ...(await todayLine(venue, billId, 2)),
      action: "discount_percent",
      percentBp: 1000,
    });
    const issued = await invoiceOf(billId);
    const [sale] = await inTx(venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const reprint = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, sale!.id),
    );
    const rebuilt = await inTx(venue, async (tx) => {
      const stored = await readStoredOrder(tx, billId);
      return receiptLines(
        tx,
        billId,
        { lines: stored.gross.lines.map((line) => ({ ...line, priceQuantity: decimal("0.100") })) },
        [{ ...stored.identities[0]!, listUnitGross: decimal("4.00") }, stored.identities[1]!],
        sale!.id,
      );
    });
    for (const lines of [issued, reprint.lines, rebuilt.lines]) {
      expect(lines).toMatchObject([
        { quantity: "3", net: { priceQuantity: "1.000" } },
        { quantity: "1", listUnitPriceGross: "12.00", net: { priceQuantity: "1.000" } },
      ]);
      expect(lines[0]).not.toHaveProperty("listUnitPriceGross");
      for (const line of lines) {
        expect(line).not.toHaveProperty("unitPriceGross");
        expect(line).not.toHaveProperty("priceQuantity");
      }
    }
  });
});

describe("a receipt rebuilt from a sale's rows", () => {
  it("prints the price each the original printed, and none for a row its order line no longer matches", async () => {
    const billId = await bill([
      { name: "Ham", quantity: "0.250" },
      { name: "Croquettes", quantity: "3" },
    ]);
    const original = await payCash(billId, "20.00");
    expect(original.lines.map((line) => line.unitPriceGross)).toEqual(["24.00", "3.33"]);

    await inTx(venue, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
      const reprint = await readTransactionReceipt(venue.backend, tx, venue.cfg, sale!.id);
      expect(reprint.lines).toEqual(original.lines);

      const stored = await readStoredOrder(tx, billId);
      const rows: ReceiptSource[] = stored.gross.lines.map((line) => {
        const row: ReceiptSource = { ...line };
        delete row.grossUnitPrice;
        return row;
      });
      const rebuilt = await receiptLines(
        tx,
        billId,
        { lines: [rows[0]!, { ...rows[1]!, lineGross: decimal("9.98") }] },
        stored.identities,
        sale!.id,
      );
      expect(rebuilt.lines.map((line) => line.unitPriceGross)).toEqual(["24.00", undefined]);
    });
  });

  it("prints no price each for a row whose order line now has another quantity or price quantity", async () => {
    const billId = await bill([{ name: "Croquettes", quantity: "3" }]);
    await payCash(billId, "20.00");
    await inTx(venue, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
      const stored = await readStoredOrder(tx, billId);
      const row: ReceiptSource = { ...stored.gross.lines[0]! };
      delete row.grossUnitPrice;
      const rebuiltWith = async (changed: ReceiptSource) =>
        (await receiptLines(tx, billId, { lines: [changed] }, stored.identities, sale!.id))
          .lines[0]!.unitPriceGross;
      expect(await rebuiltWith(row)).toBe("3.33");
      expect(await rebuiltWith({ ...row, quantity: decimal("2") })).toBeUndefined();
      expect(await rebuiltWith({ ...row, priceQuantity: decimal("2") })).toBeUndefined();
    });
  });

  it("answers a reprint of a sale whose order has no lines, with no price each", async () => {
    const order = await seedWorkingOrder(venue.db, {
      ...venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
    });
    const { saleId } = await inTx(venue, async (tx) =>
      recordSale(tx, venue.backend, {
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: venue.seriesId,
        locale: "es-ES",
        invoiceLocales: ["es-ES"],
        operationDescription: "Restaurant service",
        total: "24.20",
        lines: [
          {
            lineNo: 1,
            name: "Staff dish",
            descriptions: { "es-ES": "Plato" },
            quantity: "2",
            unitPrice: "10.00",
            vatRate: "21.00",
            lineTotal: "20.00",
          },
        ],
        settlement: { kind: "deferred" },
        clock: await prepareIssueClock(tx, venue.cfg, venue.clock),
        workingOrderId: workingOrderId(order.id),
      }),
    );
    const reprint = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, saleId),
    );
    expect(reprint.invoiceType).toBe("F2");
    expect(reprint.lines).toMatchObject([{ quantity: "2", gross: "24.20" }]);
    expect(reprint.lines[0]).not.toHaveProperty("unitPriceGross");
  });
});
