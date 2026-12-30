import { pressClose } from "./testing/exactly-paid-fixture.js";
import { randomUUID } from "node:crypto";
import { unzipSync } from "fflate";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS, bookings } from "@waitron/bookings";
import { sales, saleVoids } from "@waitron/db";
import { issueClockIn } from "@waitron/fiscal";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { addDay, saleId as brandSaleId } from "@waitron/shared";
import { listAccountantExport, renderAccountantWorkbook } from "./accountant-export.js";
import type { BillBalance } from "./bill-balance.js";
import { ACCOUNTANT_EXPORT_WORDS } from "./i18n/accountant-export.js";
import type { OutputLanguage } from "./i18n/output-language.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import {
  bookedParty,
  issueBookingPayment,
  provisionBookingVenue,
  venueToday,
} from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { sheetNamed, worksheetRows } from "./testing/xlsx-rows.js";
import "./errors.js";

// The accountant workbook's three columns for a booking payment's corrective: what the venue kept,
// what it refunded, and the VAT the customer could ask back. Worked examples K1, K3, K4 and K6.
registerModulePermissions(BOOKINGS_PERMISSIONS);

let at: AdvanceVenue;
let adminSession: string;

beforeAll(() => {
  vi.setSystemTime(new Date("2026-12-21T23:30:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
    adminSession = (
      await inTx(at.venue, (tx) =>
        startManagementSession(tx, { method: "password", personId: at.venue.adminId }),
      )
    ).token;
  },
});

const venue = () => at.venue;
const steps = settledBillSteps(venue);
// fileCorrectiveOf calls the writer directly, so supply the venue offset the till prepares.
const till = () => ({ ...venue(), clock: issueClockIn("Europe/Madrid", venue().clock) });
const { credit } = bookingPaymentCredit(venue, () => adminSession);

const FIRST_FIGURE = 21;
const today = () => ({ from: venueToday(), to: venueToday() });

/** The issued invoices sheet of `range`'s workbook in `language`, heading row first. */
async function invoiceSheet(
  range: { from: string; to: string },
  language: OutputLanguage = "en",
): Promise<string[][]> {
  const data = await inTx(venue(), (tx) => listAccountantExport(tx, range));
  const files = unzipSync(await renderAccountantWorkbook(data, language));
  return worksheetRows(sheetNamed(files, ACCOUNTANT_EXPORT_WORDS[language].invoiceSheet)!);
}

/** The lines of `saleId` in `sheet`, its minus row's left out unless `minus`. */
function linesOf(sheet: string[][], saleId: string, minus = false): string[][] {
  const voided = ACCOUNTANT_EXPORT_WORDS.en.void;
  return sheet.filter(
    (line) =>
      line[0] === saleId && (line[3] === voided.receipt || line[3] === voided.invoice) === minus,
  );
}

/** Kept as compensation, Refunded to the customer and VAT the customer could ask back on the one
 * line of `saleId`, an empty cell as "". */
function figuresOf(sheet: string[][], saleId: string): string[] {
  const lines = linesOf(sheet, saleId);
  expect(lines).toHaveLength(1);
  return [0, 1, 2].map((offset) => lines[0]![FIRST_FIGURE + offset] ?? "");
}

describe("the accountant workbook's booking payment columns", () => {
  it("K1 kept: the corrective's row reads 36.36, empty, 3.64 under the three English headings", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    const [credited] = await credit([party.advanceSaleId]);

    const sheet = await invoiceSheet(today());
    expect(sheet[0]!.slice(FIRST_FIGURE)).toEqual([
      "Kept as compensation (EUR)",
      "Refunded to the customer (EUR)",
      "VAT the customer could ask back (EUR)",
    ]);
    expect(figuresOf(sheet, credited!.correctiveSaleId)).toEqual(["36.36", "", "3.64"]);
  });

  it("K1 refunded outside Waitron appears only on the corrective", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    const [credited] = await credit([party.advanceSaleId], { outcome: "given_back" });

    const sheet = await invoiceSheet(today());
    expect(figuresOf(sheet, credited!.correctiveSaleId)).toEqual(["", "40.00", ""]);
    expect(figuresOf(sheet, party.advanceSaleId)).toEqual(["", "", ""]);
    const data = await inTx(venue(), (tx) => listAccountantExport(tx, today()));
    expect(
      data.refundsWithoutCorrective.filter((row) => row.saleId === party.advanceSaleId),
    ).toEqual([]);
    expect(linesOf(sheet, credited!.correctiveSaleId)[0]).toHaveLength(FIRST_FIGURE + 2);
  });

  it("K3 kept: Acme SL's R1 reads 909.09, empty, 90.91", async () => {
    const party = await bookedParty(at, "Set dinner");

    const [credited] = await credit([party.advanceSaleId]);

    expect(figuresOf(await invoiceSheet(today()), credited!.correctiveSaleId)).toEqual([
      "909.09",
      "",
      "90.91",
    ]);
  });

  it("K4: each corrective reads its own payment's figures", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "60.00" },
    );

    const credited = await credit([party.advanceSaleId, second]);

    const sheet = await invoiceSheet(today());
    expect(credited.map(({ correctiveSaleId }) => figuresOf(sheet, correctiveSaleId))).toEqual([
      ["36.36", "", "3.64"],
      ["54.55", "", "5.45"],
    ]);
  });

  it("K6: a completed booking's €1,000.00 payment refunded reads 1000.00 refunded on its R1", async () => {
    const party = await bookedParty(at, "Set dinner");
    await inTx(venue(), (tx) =>
      tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, party.bookingId)),
    );

    const [credited] = await credit([party.advanceSaleId], { outcome: "given_back" });

    expect(figuresOf(await invoiceSheet(today()), credited!.correctiveSaleId)).toEqual([
      "",
      "1000.00",
      "",
    ]);
  });

  it("part of a used €35.00 payment refunded at the till reads 8.00 refunded on its corrective", async () => {
    const party = await bookedParty(at, "Set dinner", { quantity: "1", amount: "35.00" });
    const { billId, advanceSaleId } = party;
    const path = `/api/working-orders/${billId}/booking-payments`;
    const ask = { submissionId: randomUUID(), advanceSaleId };
    const taken = await send(venue().app, venue().cookie, "POST", path, ask);
    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    const { id } = (taken.json as unknown as BillBalance).payments[0]!;
    expect((await pressClose(venue(), venue().cookie, billId)).status).toBe(200);
    expect((await reopenInPlace(venue(), billId)).status).toBe(200);
    expect((await steps.billDiscount(billId, "8.00")).status).toBe(200);

    const refunded = await steps.refund(billId, id, "8.00", { overpaid: true });

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    await steps.closeReopenedByPrint(billId);
    const [corrective] = await venue()
      .db.select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, brandSaleId(advanceSaleId)));
    expect(figuresOf(await invoiceSheet(today()), corrective!.id)).toEqual(["", "8.00", ""]);
  });

  it("the payment's own receipt, a till corrective and a void's minus row carry none, and each ends at its notes cell", async () => {
    const kept = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [credited] = await credit([kept.advanceSaleId]);
    await inTx(venue(), (tx) =>
      tx.insert(saleVoids).values({
        saleId: credited!.correctiveSaleId,
        reason: "test void",
        voidedAt: new Date().toISOString(),
      }),
    );
    const corrected = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const tillCorrective = await fileCorrectiveOf(
      till(),
      brandSaleId(corrected.advanceSaleId),
      "15.00",
      await adminSessionOf(venue()),
    );

    const sheet = await invoiceSheet(today());

    const bare = [
      ...linesOf(sheet, kept.advanceSaleId),
      ...linesOf(sheet, tillCorrective),
      ...linesOf(sheet, credited!.correctiveSaleId, true),
    ];
    expect(bare).toHaveLength(3);
    for (const line of bare) expect(line).toHaveLength(FIRST_FIGURE - 2);
  });

  it("the Spanish, Catalan, Valencian and Galician headings", async () => {
    for (const language of ["es", "ca-ES", "ca-ES-valencia", "gl-ES"] as const) {
      const words = ACCOUNTANT_EXPORT_WORDS[language];
      expect(words.bookingPaymentColumns).not.toEqual(
        ACCOUNTANT_EXPORT_WORDS.en.bookingPaymentColumns,
      );
      expect((await invoiceSheet(today(), language))[0]!.slice(FIRST_FIGURE)).toEqual(
        words.bookingPaymentColumns,
      );
    }
  });

  it("partly corrected, then kept: the €40.00 ticket brought to €25.00 reads 22.72, empty, 2.28, the VAT its corrective took off", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await fileCorrectiveOf(
      till(),
      brandSaleId(party.advanceSaleId),
      "15.00",
      await adminSessionOf(venue()),
    );

    const [credited] = await credit([party.advanceSaleId]);

    const sheet = await invoiceSheet(today());
    expect(linesOf(sheet, credited!.correctiveSaleId)[0]!.slice(11, 15)).toEqual([
      "10.00",
      "-22.72",
      "-2.28",
      "-25.00",
    ]);
    expect(figuresOf(sheet, credited!.correctiveSaleId)).toEqual(["22.72", "", "2.28"]);
  });

  it("one booking's €60.00 payment refunded alone, then its €40.00 kept: each corrective reads its own", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "60.00" },
    );

    const [refunded] = await credit([second], { outcome: "given_back" });
    const [kept] = await credit([party.advanceSaleId]);

    const sheet = await invoiceSheet(today());
    expect(figuresOf(sheet, refunded!.correctiveSaleId)).toEqual(["", "60.00", ""]);
    expect(figuresOf(sheet, kept!.correctiveSaleId)).toEqual(["36.36", "", "3.64"]);
  });

  it("months (D2): a payment issued last month, kept this month: last month's workbook shows the payment with none, this month's the corrective with them", async () => {
    const thisMonth = `${venueToday().slice(0, 7)}-01`;
    const lastMonth = `${addDay(thisMonth, -1).slice(0, 7)}-01`;
    const issued = `${lastMonth.slice(0, 7)}-15`;
    const daysAgo = Math.round((Date.parse(venueToday()) - Date.parse(issued)) / 86_400_000);
    const party = await bookedParty(
      { ...at, venue: { ...venue(), clock: clockAtIso(`${issued}T12:00:00Z`) } },
      "Set dinner",
      { invoice: "ticket", amount: "40.00", daysAgo },
    );

    const [credited] = await credit([party.advanceSaleId]);

    const before = await invoiceSheet({ from: lastMonth, to: addDay(thisMonth, -1) });
    expect(linesOf(before, party.advanceSaleId)).toHaveLength(1);
    expect(linesOf(before, party.advanceSaleId)[0]!.length).toBeLessThanOrEqual(FIRST_FIGURE);
    expect(linesOf(before, credited!.correctiveSaleId)).toEqual([]);
    const after = await invoiceSheet({ from: thisMonth, to: venueToday() });
    expect(linesOf(after, party.advanceSaleId)).toEqual([]);
    expect(figuresOf(after, credited!.correctiveSaleId)).toEqual(["36.36", "", "3.64"]);
  });
});
