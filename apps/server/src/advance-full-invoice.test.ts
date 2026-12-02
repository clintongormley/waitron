import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { billAdvances, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  advanceBills,
  printed,
  provisionAdvanceVenue,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { adminTillCookie, CUSTOMER_TAX_ID } from "./testing/full-invoice-give-back.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import "./errors.js";

// A payment on account whose payer had its receipt made a full invoice before the table's bill was
// printed (full invoice plan, Task 7.3a). The advance is paid on 19 November 2026 and swapped on
// 25 November, so a paper naming the advance's own date, or the full invoice's date of operation
// (the receipt's day), names 19/11/2026 rather than the full invoice's issue day.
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
const { seated, payRest, restId, advanceFacts } = advanceBills(() => advanceVenue);

// Europe/Madrid, UTC+1 in November.
const ADVANCE_DAY = "2026-11-19T12:00:00.000Z";
const GIVE_BACK_DAY = "2026-11-22T12:00:00.000Z";
const SWAP_DAY = "2026-11-25T12:00:00.000Z";

/** A €30.00 cash advance on `billId`, paid on 19 November with its own receipt; its sale's id. */
async function advanceOn19November(billId: string): Promise<string> {
  const paid = await send(
    venue().appAt(clockAtIso(ADVANCE_DAY)),
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "30.00",
      method: "cash",
      tendered: "30.00",
      applied: "30.00",
      tip: "0.00",
      ownReceipt: true,
    },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const [advance] = await inTx(venue(), (tx) =>
    tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
  );
  return advance!.advanceSaleId;
}

/** Makes the receipt `saleId` a full invoice on 25 November; the full invoice's number. */
async function swapOn25November(saleId: string): Promise<string> {
  const swapped = await send(
    venue().appAt(clockAtIso(SWAP_DAY)),
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/full-invoice`,
    {
      recipient: {
        taxId: CUSTOMER_TAX_ID,
        legalName: "Acme SL",
        address: "Calle Mayor 2, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    },
  );
  expect(swapped.status, JSON.stringify(swapped.json)).toBe(200);
  return (await advanceFacts((swapped.json as { invoiceSaleId: string }).invoiceSaleId))
    .invoiceNumber;
}

/** Gives €5.00 of the advance `saleId` back in cash on 22 November. */
async function giveBackFive(saleId: string): Promise<void> {
  const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
  const supervisor = { personId: venue().adminId, pin: "1234" };
  const correctionId = await openedCorrection(
    { ...venue(), clock: clockAtIso(GIVE_BACK_DAY) },
    saleId,
    {
      submissionId: randomUUID(),
      gross: "5.00",
      reasonId: reason!.id,
      note: "Paid too much",
      expectedSplit: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
      override: supervisor,
    },
    venue().cookie,
  );
  const given = await send(
    venue().appAt(clockAtIso(GIVE_BACK_DAY)),
    venue().cookie,
    "POST",
    `/api/invoice-corrections/${correctionId}/cash`,
    { submissionId: randomUUID(), amount: "5.00", override: supervisor },
  );
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

/** The advance's ticket as the Pay window lists it on the bill's payments. */
async function payWindowTicket(billId: string): Promise<unknown> {
  const read = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  const advances = (read.json.payments as { ticket?: unknown }[]).filter(
    (payment) => payment.ticket !== undefined,
  );
  expect(advances).toHaveLength(1);
  return advances[0]!.ticket;
}

/** The one filed record of `saleId`, refused by none of AEAT's checks, as rate/base/tax rows. */
function filedBreakdown(saleId: string): string[][] {
  const records = filedInvoicesOf(venue().db, saleId, new Date());
  expect(records).toHaveLength(1);
  expect(records[0]!.errors).toEqual([]);
  return records[0]!.breakdown.map((row) => [...row]);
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
    const fullInvoice = await swapOn25November(advanceId);

    const invoice = await payRest(billId, "90.00");

    const lines = printed(invoice);
    expect(lines).toContain(`1 Pago a cuenta n.º ${fullInvoice}, 25/11/2026 -30,00`);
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

    expect(printed(invoice)).toContain(`1 Pago a cuenta n.º ${receipt}, 19/11/2026 -30,00`);
    const rest = await restId(billId);
    expect(await storedBreakdown(rest)).toEqual({
      total: 9000,
      vatBreakdown: [{ rate: "10.00", base: "81.82", tax: "8.18" }],
    });
    expect(filedBreakdown(rest)).toEqual([["10.00", "81.82", "8.18"]]);
  });

  it("the Pay window lists the full invoice, 25/11/2026, €30.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    const fullInvoice = await swapOn25November(advanceId);

    expect(await payWindowTicket(billId)).toMatchObject({
      invoiceNumber: fullInvoice,
      issuedOn: "2026-11-25",
      total: "30.00",
      vatBreakdown: [{ rate: "10.00", base: "27.27", tax: "2.73" }],
    });
  });

  it("with €5.00 given back on the receipt before the swap, the Pay window lists the full invoice at €25.00", async () => {
    const billId = await seated("Tasting menu");
    const advanceId = await advanceOn19November(billId);
    await giveBackFive(advanceId);
    const fullInvoice = await swapOn25November(advanceId);

    expect(await payWindowTicket(billId)).toMatchObject({
      invoiceNumber: fullInvoice,
      issuedOn: "2026-11-25",
      total: "25.00",
      vatBreakdown: [{ rate: "10.00", base: "22.72", tax: "2.28" }],
    });
  });
});
