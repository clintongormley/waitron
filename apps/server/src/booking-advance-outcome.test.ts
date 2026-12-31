import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS, BOOKINGS_ROUTES, bookings } from "@waitron/bookings";
import { IssuanceRefusal } from "@waitron/core";
import {
  advanceOutcomes,
  readVenueClock,
  diningTables,
  incidents,
  invoiceCorrections,
  invoiceDeliveries,
  invoiceSeries,
  sales,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ConfirmedAdvance, ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { FiscalBackend } from "@waitron/fiscal";
import { computeDailyClose } from "@waitron/reporting";
import { AppError, businessDayAt } from "@waitron/shared";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { drawerJobs } from "./testing/venue-printing.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { readDeviceProfileId } from "./document-printer-offers.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { moduleCoreServices } from "./parties.js";
import {
  deviceMayPrintReceipts,
  resolveInvoicePrinter,
  resolveReceiptPrinter,
} from "./receipt-print.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import {
  bookedParty,
  issueBookingPayment,
  provisionBookingVenue,
  venueToday,
} from "./testing/booked-party.js";
import {
  adminTillCookie,
  makeFullInvoice,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { sessionHolding } from "./testing/session-holding.js";
import { TradingAdmission } from "./trading-admission.js";
import "./errors.js";

// Worked examples K1, K3, K4 and K7: a booking's payments credited whole from the dashboard, with
// no device, through the seat the bookings module calls.
registerModulePermissions(BOOKINGS_PERMISSIONS);

vi.mock("./receipt-print.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./receipt-print.js")>();
  return {
    ...actual,
    deviceMayPrintReceipts: vi.fn(actual.deviceMayPrintReceipts),
    resolveReceiptPrinter: vi.fn(actual.resolveReceiptPrinter),
    resolveInvoicePrinter: vi.fn(actual.resolveInvoicePrinter),
  };
});
vi.mock("./document-printer-offers.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./document-printer-offers.js")>();
  return { ...actual, readDeviceProfileId: vi.fn(actual.readDeviceProfileId) };
});

let at: AdvanceVenue;
let adminSession: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
    await inTx(at.venue, (tx) => setReceiptContact(tx, "sala@example.test"));
    adminSession = (
      await inTx(at.venue, (tx) =>
        startManagementSession(tx, { method: "password", personId: at.venue.adminId }),
      )
    ).token;
  },
});

const venue = () => at.venue;

const { services, shownFor, credit } = bookingPaymentCredit(venue, () => adminSession);

function emailPayment(saleId: string, recipient: string) {
  const core = services();
  return core.withIssuance(venue().db, (tx) =>
    core.emailBookingAdvance(tx, saleId, {
      requestKey: randomUUID(),
      personId: venue().adminId,
      recipient,
    }),
  );
}

async function refusalOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as { code: string }).code;
  }
  throw new Error("not refused");
}

/** The rows a credit could write, and every money or print row it must not. */
function written() {
  return venue().db.get<Record<string, number>>(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records,
    (select count(*) from advance_outcomes) as outcomes,
    (select count(*) from invoice_deliveries) as deliveries,
    (select count(*) from refunds) as refunds,
    (select count(*) from drawer_entries) as drawer,
    (select count(*) from print_jobs) as prints`);
}

const correctiveOf = async (saleId: string) =>
  (await inTx(venue(), (tx) => tx.select().from(sales).where(eq(sales.id, saleId))))[0]!;

const outcomesOf = (advanceSaleId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({
        correctiveSaleId: advanceOutcomes.correctiveSaleId,
        outcome: advanceOutcomes.outcome,
        amount: advanceOutcomes.amount,
        recordedBy: advanceOutcomes.recordedBy,
      })
      .from(advanceOutcomes)
      .where(eq(advanceOutcomes.advanceSaleId, advanceSaleId)),
  );

const deliveriesOf = (saleId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({
        medium: invoiceDeliveries.medium,
        recipient: invoiceDeliveries.recipient,
        status: invoiceDeliveries.status,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );

async function purposeOf(saleId: string) {
  const [row] = await inTx(venue(), (tx) =>
    tx
      .select({ purpose: invoiceSeries.purpose })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(eq(sales.id, saleId)),
  );
  return row!.purpose;
}

/** Seeds an open correction of `saleId`, as an unfinished give-back leaves one. */
function openCorrectionOn(saleId: string) {
  return inTx(venue(), (tx) =>
    tx.insert(invoiceCorrections).values({
      originalSaleId: saleId,
      submissionId: randomUUID(),
      fingerprint: "seeded",
      gross: 100,
      reason: "Goodwill",
      requestedBy: venue().adminId,
      authorizedBy: venue().adminId,
      viaOverride: false,
      source: "device",
      deviceId: venue().deviceId,
      nodeId: venue().cfg.nodeId,
      state: "open",
    }),
  );
}

const devicePrinterReads = [
  deviceMayPrintReceipts,
  resolveReceiptPrinter,
  resolveInvoicePrinter,
  readDeviceProfileId,
].map((fn) => vi.mocked(fn));

beforeEach(() => {
  for (const read of devicePrinterReads) read.mockClear();
});

describe("creditBookingAdvances, from the dashboard", () => {
  it("K1: credits the €40.00 ticket whole, R5 by differences, keeps it, and moves no money and prints nothing", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const before = written();

    const credited = await credit([party.advanceSaleId]);

    expect(credited).toEqual([
      {
        saleId: party.advanceSaleId,
        correctiveSaleId: expect.any(String),
        invoiceNumber: expect.any(String),
        emailed: false,
      },
    ]);
    const correctiveId = credited[0]!.correctiveSaleId;
    const corrective = await correctiveOf(correctiveId);
    expect(credited[0]!.invoiceNumber).toBe(`R/${corrective.invoiceNumber}`);
    expect(corrective).toMatchObject({
      correctsSaleId: party.advanceSaleId,
      total: -4000,
      source: "dashboard",
      deviceId: null,
    });
    expect(corrective.vatBreakdown).toEqual([{ rate: "10.00", base: "-36.36", tax: "-3.64" }]);
    expect(await purposeOf(correctiveId)).toBe("corrective");
    expect(filedInvoiceOf(venue().db, correctiveId)).toMatchObject({
      kind: "R5",
      correctionKind: "I",
      total: "-40.00",
      vatTotal: "-3.64",
    });
    expect(await outcomesOf(party.advanceSaleId)).toEqual([
      {
        correctiveSaleId: correctiveId,
        outcome: "kept",
        amount: 4000,
        recordedBy: venue().adminId,
      },
    ]);
    expect(written()).toEqual({
      ...before,
      sales: before.sales! + 1,
      records: before.records! + 1,
      outcomes: before.outcomes! + 1,
      deliveries: before.deliveries! + 1,
    });
  });

  it("K3: credits Acme SL's €1,000.00 full invoice with R1 for article 80, naming Acme SL, emailed to billing@acme.example", async () => {
    const party = await bookedParty(at, "Set dinner");
    await emailPayment(party.advanceSaleId, "billing@acme.example");

    const [credited] = await credit([party.advanceSaleId]);

    const corrective = await correctiveOf(credited!.correctiveSaleId);
    expect(credited!.invoiceNumber).toBe(`FR/${corrective.invoiceNumber}`);
    expect(corrective).toMatchObject({
      correctsSaleId: party.advanceSaleId,
      total: -100000,
      correctionReason: "article_80",
      counterpartyLegalName: "Acme SL",
    });
    expect(corrective.vatBreakdown).toEqual([{ rate: "10.00", base: "-909.09", tax: "-90.91" }]);
    expect(await purposeOf(credited!.correctiveSaleId)).toBe("full_corrective");
    expect(filedInvoiceOf(venue().db, credited!.correctiveSaleId)).toMatchObject({
      kind: "R1",
      correctionKind: "I",
      total: "-1000.00",
    });
    expect(await deliveriesOf(credited!.correctiveSaleId)).toMatchObject([
      { medium: "email", recipient: "billing@acme.example" },
    ]);
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "kept", amount: 100000 },
    ]);
  });

  it("K4: two payments on the booking file two correctives and two kept rows", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "60.00" },
    );

    const credited = await credit([party.advanceSaleId, second]);

    expect(credited.map(({ saleId }) => saleId)).toEqual([party.advanceSaleId, second]);
    const filed = await Promise.all(credited.map((each) => correctiveOf(each.correctiveSaleId)));
    expect(credited.map(({ invoiceNumber }) => invoiceNumber)).toEqual([
      `R/${filed[0]!.invoiceNumber}`,
      `R/${filed[0]!.invoiceNumber + 1}`,
    ]);
    expect(await correctiveOf(credited[0]!.correctiveSaleId)).toMatchObject({
      correctsSaleId: party.advanceSaleId,
      total: -4000,
    });
    expect(await correctiveOf(credited[1]!.correctiveSaleId)).toMatchObject({
      correctsSaleId: second,
      total: -6000,
    });
    expect((await correctiveOf(credited[1]!.correctiveSaleId)).vatBreakdown).toEqual([
      { rate: "10.00", base: "-54.55", tax: "-5.45" },
    ]);
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "kept", amount: 4000 },
    ]);
    expect(await outcomesOf(second)).toMatchObject([{ outcome: "kept", amount: 6000 }]);
  });

  it("K4 with S/5's correction open writes nothing for S/4", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "60.00" },
    );
    await openCorrectionOn(second);
    const before = written();

    expect(await refusalOf(credit([party.advanceSaleId, second]))).toBe(
      "invoice_correction.already_open",
    );

    expect(written()).toEqual(before);
  });

  it("a correction open on the full invoice made from a booking ticket is caught", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const { invoiceSaleId } = await makeFullInvoice(venue().app, cookie, party.advanceSaleId);
    await openCorrectionOn(invoiceSaleId);
    const before = written();

    expect(await refusalOf(credit([party.advanceSaleId]))).toBe("invoice_correction.already_open");

    expect(written()).toEqual(before);
  });

  it("a booking ticket made a full invoice is corrected on the full invoice, R1", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const { invoiceSaleId } = await makeFullInvoice(venue().app, cookie, party.advanceSaleId);

    const [credited] = await credit([party.advanceSaleId]);

    expect(credited!.saleId).toBe(party.advanceSaleId);
    expect(await correctiveOf(credited!.correctiveSaleId)).toMatchObject({
      correctsSaleId: invoiceSaleId,
      total: -4000,
      counterpartyLegalName: "Acme SL",
    });
    expect(filedInvoiceOf(venue().db, credited!.correctiveSaleId)).toMatchObject({ kind: "R1" });
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "kept", amount: 4000 },
    ]);
  });

  it("K7: a payment a bill took off is skipped, before and after the bill's invoice, writing nothing", async () => {
    const party = await bookedParty(at, "Set dinner");
    const takenOff = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${party.billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId: party.advanceSaleId },
    );
    expect(takenOff.status, JSON.stringify(takenOff.json)).toBe(200);
    const beforeInvoice = written();

    expect(await credit([party.advanceSaleId])).toEqual([]);
    expect(written()).toEqual(beforeInvoice);

    const paid = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${party.billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "400.00",
        method: "card",
        entry: "manual",
        applied: "400.00",
        tip: "0.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await inTx(venue(), (tx) => readOrderInvoice(tx, party.billId))).toBeDefined();
    const afterInvoice = written();

    expect(await credit([party.advanceSaleId])).toEqual([]);
    expect(written()).toEqual(afterInvoice);
  });

  it("a payment with nothing left is skipped", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await credit([party.advanceSaleId]);
    const before = written();

    expect(await credit([party.advanceSaleId])).toEqual([]);

    expect(written()).toEqual(before);
    expect(await outcomesOf(party.advanceSaleId)).toHaveLength(1);
  });

  it("given_back writes a given_back row", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    const [credited] = await credit([party.advanceSaleId], { outcome: "given_back" });

    expect((await correctiveOf(credited!.correctiveSaleId)).correctsSaleId).toBe(
      party.advanceSaleId,
    );

    expect(await outcomesOf(party.advanceSaleId)).toEqual([
      {
        correctiveSaleId: credited!.correctiveSaleId,
        outcome: "given_back",
        amount: 4000,
        recordedBy: venue().adminId,
      },
    ]);
  });

  it("a company corrective whose payment was emailed, filed while email is unavailable, is an unsent email to that address, printing nothing", async () => {
    const party = await bookedParty(at, "Set dinner");
    await emailPayment(party.advanceSaleId, "billing@acme.example");
    const before = written();

    const [credited] = await credit([party.advanceSaleId], { email: false });

    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "email", recipient: "billing@acme.example", status: "failed" },
    ]);
    expect(written().prints).toBe(before.prints);
    for (const read of devicePrinterReads) expect(read).not.toHaveBeenCalled();
  });

  it("a ticket's corrective whose ticket was emailed, filed while email is unavailable, is an unsent email to that address, printing nothing", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(party.advanceSaleId, "ana@example.com");
    const before = written();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    let warnings: unknown[][] = [];

    const [credited] = await credit([party.advanceSaleId], { email: false }).finally(() => {
      warnings = [...warned.mock.calls];
      warned.mockRestore();
    });

    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "email", recipient: "ana@example.com", status: "failed" },
    ]);
    expect(warnings).toEqual([
      [
        "receipt.optional_document_failed",
        {
          operation: "emailCorrectiveReceipt",
          saleId: credited!.correctiveSaleId,
          code: "invoice_delivery.email_unavailable",
        },
      ],
    ]);
    expect(written().prints).toBe(before.prints);
    for (const read of devicePrinterReads) expect(read).not.toHaveBeenCalled();
  });

  describe("the answer says whether each corrective's email went", () => {
    const goes = async (saleId: string) =>
      (await inTx(venue(), (tx) => services().describeAdvances(tx, [saleId])))[0]!.correctiveGoes;

    it.each([
      ["a ticket's", { invoice: "ticket" as const, amount: "40.00" }],
      ["a company's", {}],
    ])(
      "%s corrective the confirmation said is emailed, filed after email stopped, answers not emailed",
      async (_, booked) => {
        const party = await bookedParty(at, "Set dinner", booked);
        await emailPayment(party.advanceSaleId, "billing@acme.example");
        expect(await goes(party.advanceSaleId)).toBe("email");
        const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

        const credited = await credit([party.advanceSaleId], { email: false }).finally(() =>
          warned.mockRestore(),
        );

        expect(credited).toEqual([
          {
            saleId: party.advanceSaleId,
            correctiveSaleId: expect.any(String),
            invoiceNumber: expect.stringMatching(/^F?R\/\d+$/),
            emailed: false,
          },
        ]);
        expect(await deliveriesOf(credited[0]!.correctiveSaleId)).toEqual([
          { medium: "email", recipient: "billing@acme.example", status: "failed" },
        ]);
      },
    );

    it.each([
      ["a ticket's", { invoice: "ticket" as const, amount: "40.00" }],
      ["a company's", {}],
    ])("%s corrective filed while email works answers emailed", async (_, booked) => {
      const party = await bookedParty(at, "Set dinner", booked);
      await emailPayment(party.advanceSaleId, "billing@acme.example");

      const credited = await credit([party.advanceSaleId]);

      expect(credited).toEqual([
        {
          saleId: party.advanceSaleId,
          correctiveSaleId: expect.any(String),
          invoiceNumber: expect.stringMatching(/^F?R\/\d+$/),
          emailed: true,
        },
      ]);
      expect(await deliveriesOf(credited[0]!.correctiveSaleId)).toEqual([
        { medium: "email", recipient: "billing@acme.example", status: "queued" },
      ]);
    });
  });

  describe("a company corrective whose payment was not emailed", () => {
    it("is recorded not sent, with no print job and no device read", async () => {
      const party = await bookedParty(at, "Set dinner");
      const before = written();

      const [credited] = await credit([party.advanceSaleId]);

      expect(await deliveriesOf(credited!.correctiveSaleId)).toMatchObject([
        { medium: "receipt", status: "failed" },
      ]);
      expect(written().prints).toBe(before.prints);
      for (const read of devicePrinterReads) expect(read).not.toHaveBeenCalled();
    });

    it("is listed by GET /api/transactions and emailed through POST /api/transactions/:saleId/deliveries from a till", async () => {
      const party = await bookedParty(at, "Set dinner");
      const [credited] = await credit([party.advanceSaleId]);
      const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));

      const listed = await send(app, cookie, "GET", "/api/transactions?preset=any");
      expect(listed.status, JSON.stringify(listed.json)).toBe(200);
      expect(listed.json.rows).toContainEqual(
        expect.objectContaining({ saleId: credited!.correctiveSaleId }),
      );
      const sent = await send(
        app,
        cookie,
        "POST",
        `/api/transactions/${credited!.correctiveSaleId}/deliveries`,
        { medium: "email", recipient: "billing@acme.example", requestKey: randomUUID() },
      );
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      expect(await deliveriesOf(credited!.correctiveSaleId)).toContainEqual(
        expect.objectContaining({ medium: "email", recipient: "billing@acme.example" }),
      );
    });
  });

  it("a ticket's corrective whose ticket was emailed is emailed; otherwise nothing is sent and nothing prints", async () => {
    const emailed = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(emailed.advanceSaleId, "ana@example.com");
    const quiet = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const before = written();

    const [first, second] = await credit([emailed.advanceSaleId, quiet.advanceSaleId]);

    expect(await deliveriesOf(first!.correctiveSaleId)).toMatchObject([
      { medium: "email", recipient: "ana@example.com" },
    ]);
    expect(await deliveriesOf(second!.correctiveSaleId)).toEqual([
      { medium: "receipt", recipient: null, status: "failed" },
    ]);
    expect(written().prints).toBe(before.prints);
    for (const read of devicePrinterReads) expect(read).not.toHaveBeenCalled();
  });

  it("a ticket's corrective sent nowhere is listed by GET /api/transactions", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [credited] = await credit([party.advanceSaleId]);
    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "receipt", recipient: null, status: "failed" },
    ]);
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));

    const listed = await send(venue().app, cookie, "GET", "/api/transactions?preset=any");

    expect(listed.status, JSON.stringify(listed.json)).toBe(200);
    expect(listed.json.rows).toContainEqual(
      expect.objectContaining({ saleId: credited!.correctiveSaleId }),
    );
  });

  it("before the box is admitted to trade: venue.time_zone_not_ready, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const before = written();

    expect(
      await refusalOf(credit([party.advanceSaleId], { admission: new TradingAdmission() })),
    ).toBe("venue.time_zone_not_ready");

    expect(written()).toEqual(before);
  });

  it("while the box waits for its time: clock.unconfirmed, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const before = written();

    expect(
      await refusalOf(
        credit([party.advanceSaleId], {
          backend: gateSeatOnStartClock(venue().backend, () => true),
        }),
      ),
    ).toBe("clock.unconfirmed");
    // The route check alone refusing, as a seat whose writers had not been gated would.
    const checkOnly = Object.create(venue().backend) as FiscalBackend;
    checkOnly.refuseUntilRecordable = () => Promise.reject(new AppError("clock.unconfirmed", {}));
    expect(await refusalOf(credit([party.advanceSaleId], { backend: checkOnly }))).toBe(
      "clock.unconfirmed",
    );

    expect(written()).toEqual(before);
  });

  it("without sale.rectify: authorization.not_permitted, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const { cookie, personId } = await sessionHolding(venue().db, ["booking.manage"]);
    const before = written();

    expect(
      await refusalOf(credit([party.advanceSaleId], { session: cookie.split("=")[1]!, personId })),
    ).toBe("authorization.not_permitted");

    expect(written()).toEqual(before);
  });

  it("after K1, piece 4's waiting list shows none", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const waiting = async () =>
      (
        await send(
          venue().app,
          venue().cookie,
          "GET",
          `/api/working-orders/${party.billId}/payments`,
        )
      ).json.bookingPaymentsWaiting as { saleId: string }[];
    expect((await waiting()).map(({ saleId }) => saleId)).toContain(party.advanceSaleId);

    await credit([party.advanceSaleId]);

    expect((await waiting()).map(({ saleId }) => saleId)).not.toContain(party.advanceSaleId);
  });

  it("describeAdvances reads K1 waiting with €40.00 left, and K7 not waiting", async () => {
    const k1 = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const k7 = await bookedParty(at, "Set dinner");
    const takenOff = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${k7.billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId: k7.advanceSaleId },
    );
    expect(takenOff.status, JSON.stringify(takenOff.json)).toBe(200);

    const described = await inTx(venue(), (tx) =>
      services().describeAdvances(tx, [k1.advanceSaleId, k7.advanceSaleId]),
    );

    expect(described.map(({ saleId, waiting, left }) => ({ saleId, waiting, left }))).toEqual([
      { saleId: k1.advanceSaleId, waiting: true, left: "40.00" },
      { saleId: k7.advanceSaleId, waiting: false, left: null },
    ]);
  });
});

describe("describeAdvances: what became of a payment, and how its corrective would go", () => {
  const describeNow = (saleIds: string[], opts: { email?: boolean } = {}) =>
    inTx(venue(), (tx) => services(opts).describeAdvances(tx, saleIds));

  it("reads no outcome while waiting, then kept or given_back on the venue day its corrective was issued", async () => {
    const kept = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const given = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    expect(
      (await describeNow([kept.advanceSaleId, given.advanceSaleId])).map(({ outcome }) => outcome),
    ).toEqual([null, null]);

    await credit([kept.advanceSaleId]);
    await credit([given.advanceSaleId], { outcome: "given_back" });

    const today = venueToday();
    expect(
      (await describeNow([kept.advanceSaleId, given.advanceSaleId])).map(
        ({ waiting, outcome, correctiveGoes, usedOn }) => ({
          waiting,
          outcome,
          correctiveGoes,
          usedOn,
        }),
      ),
    ).toEqual([
      { waiting: false, outcome: { kind: "kept", on: today }, correctiveGoes: null, usedOn: null },
      {
        waiting: false,
        outcome: { kind: "given_back", on: today, place: "outside_waitron" },
        correctiveGoes: null,
        usedOn: null,
      },
    ]);
  });

  it("names the table of the bill that took a payment off, with no outcome and no corrective way", async () => {
    const party = await bookedParty(at, "Set dinner");
    const [table] = await inTx(venue(), (tx) =>
      tx
        .select({ label: diningTables.label })
        .from(diningTables)
        .where(eq(diningTables.id, party.tableId)),
    );
    const takenOff = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${party.billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId: party.advanceSaleId },
    );
    expect(takenOff.status, JSON.stringify(takenOff.json)).toBe(200);

    expect(await describeNow([party.advanceSaleId])).toMatchObject([
      { waiting: false, outcome: null, correctiveGoes: null, usedOn: { table: table!.label } },
    ]);
  });

  describe("a payment taken off a bill that was then issued", () => {
    async function issuedWithPayment() {
      const party = await bookedParty(at, "Set dinner");
      const takenOff = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${party.billId}/booking-payments`,
        { submissionId: randomUUID(), advanceSaleId: party.advanceSaleId },
      );
      expect(takenOff.status, JSON.stringify(takenOff.json)).toBe(200);
      const paid = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${party.billId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "400.00",
          method: "card",
          entry: "manual",
          applied: "400.00",
          tip: "0.00",
        },
      );
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(await inTx(venue(), (tx) => readOrderInvoice(tx, party.billId))).toBeDefined();
      const [issued] = await inTx(venue(), (tx) =>
        tx
          .select({ label: workingOrders.label })
          .from(workingOrders)
          .where(eq(workingOrders.id, party.billId)),
      );
      expect(issued!.label).toEqual(expect.any(String));
      return { party, issuedAs: issued!.label! };
    }

    it("names the bill as it was issued, after its table is renamed", async () => {
      const { party, issuedAs } = await issuedWithPayment();
      await inTx(venue(), (tx) =>
        tx
          .update(diningTables)
          .set({ label: "Renamed after payment" })
          .where(eq(diningTables.id, party.tableId)),
      );

      expect((await describeNow([party.advanceSaleId]))[0]!.usedOn).toEqual({ table: issuedAs });
    });

    it("names the bill as it was issued while its table keeps its name", async () => {
      const { party, issuedAs } = await issuedWithPayment();
      const [table] = await inTx(venue(), (tx) =>
        tx
          .select({ label: diningTables.label })
          .from(diningTables)
          .where(eq(diningTables.id, party.tableId)),
      );

      expect(issuedAs).toContain(table!.label);
      expect((await describeNow([party.advanceSaleId]))[0]!.usedOn).toEqual({ table: issuedAs });
    });
  });

  it("a ticket emailed reads email, and its corrective is then queued by email", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(party.advanceSaleId, "ana@example.com");

    expect((await describeNow([party.advanceSaleId]))[0]!.correctiveGoes).toBe("email");
    const [credited] = await credit([party.advanceSaleId]);
    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "email", recipient: "ana@example.com", status: "queued" },
    ]);
  });

  it("a ticket never emailed reads none, and nothing is queued for its corrective", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    expect((await describeNow([party.advanceSaleId]))[0]!.correctiveGoes).toBe("none");
    const [credited] = await credit([party.advanceSaleId]);
    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "receipt", recipient: null, status: "failed" },
    ]);
  });

  it("a ticket emailed reads none while this box cannot email, and its corrective is then not queued", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(party.advanceSaleId, "ana@example.com");

    expect((await describeNow([party.advanceSaleId], { email: false }))[0]!.correctiveGoes).toBe(
      "none",
    );
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const [credited] = await credit([party.advanceSaleId], { email: false }).finally(() =>
      warned.mockRestore(),
    );
    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "email", recipient: "ana@example.com", status: "failed" },
    ]);
  });

  it("a ticket emailed, then made a full invoice that was never emailed, reads as its full invoice does, and the filing agrees", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(party.advanceSaleId, "ana@example.com");
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    await makeFullInvoice(venue().app, cookie, party.advanceSaleId);

    const goes = (await describeNow([party.advanceSaleId]))[0]!.correctiveGoes;
    const [credited] = await credit([party.advanceSaleId]);
    const queued = (await deliveriesOf(credited!.correctiveSaleId)).filter(
      ({ status }) => status === "queued",
    );
    expect({ goes, queued }).toEqual({ goes: "none", queued: [] });
  });

  it("a full invoice emailed reads email and its corrective is queued by email; one not emailed, or while this box cannot email, reads none and queues nothing", async () => {
    const emailed = await bookedParty(at, "Set dinner");
    await emailPayment(emailed.advanceSaleId, "billing@acme.example");
    const quiet = await bookedParty(at, "Set dinner");
    const offline = await bookedParty(at, "Set dinner");
    await emailPayment(offline.advanceSaleId, "billing@acme.example");

    expect(
      (await describeNow([emailed.advanceSaleId, quiet.advanceSaleId])).map(
        ({ correctiveGoes }) => correctiveGoes,
      ),
    ).toEqual(["email", "none"]);
    expect((await describeNow([offline.advanceSaleId], { email: false }))[0]!.correctiveGoes).toBe(
      "none",
    );

    const [first, second] = await credit([emailed.advanceSaleId, quiet.advanceSaleId]);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const [third] = await credit([offline.advanceSaleId], { email: false }).finally(() =>
      warned.mockRestore(),
    );
    expect(await deliveriesOf(first!.correctiveSaleId)).toEqual([
      { medium: "email", recipient: "billing@acme.example", status: "queued" },
    ]);
    for (const { correctiveSaleId } of [second!, third!]) {
      expect(
        (await deliveriesOf(correctiveSaleId)).filter(({ status }) => status !== "failed"),
      ).toEqual([]);
    }
  });
});

describe("No-show and Cancel through the bookings routes", () => {
  /** The bookings routes on the real core verbs, as boot mounts them, signed in as the administrator
   * unless given another session. */
  function bookingRoutes(opts: { backend?: FiscalBackend; session?: string } = {}) {
    const app = new Hono();
    const ctx: ModuleRouteContext = {
      db: venue().db,
      cfg: {},
      core: {
        ...moduleCoreServices(venue().cfg, enabledTableRemovals(ALL_MODULES), () => new Date()),
        bookingAdvances: services({ ...(opts.backend ? { backend: opts.backend } : {}) }),
      },
    };
    BOOKINGS_ROUTES.mount(app, ctx, () => {});
    return async (path: string, body?: unknown) => {
      const res = await app.request(path, {
        method: "POST",
        headers: {
          cookie: `${MANAGEMENT_COOKIE}=${opts.session ?? adminSession}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return {
        status: res.status,
        json: res.status === 204 ? null : ((await res.json()) as unknown),
      };
    };
  }

  const statusOf = async (bookingId: string) =>
    (
      await inTx(venue(), (tx) =>
        tx.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, bookingId)),
      )
    )[0]!.status;

  async function takenOffAtTheTill(party: { billId: string; advanceSaleId: string }) {
    const takenOff = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${party.billId}/booking-payments`,
      { submissionId: randomUUID(), advanceSaleId: party.advanceSaleId },
    );
    expect(takenOff.status, JSON.stringify(takenOff.json)).toBe(200);
  }

  /** A booked booking with nothing waiting: its €40.00 taken off at the till while its €20.00
   * waited, then the €20.00 given back whole by Refund…. */
  async function usedThenRefunded() {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "20.00" },
    );
    await takenOffAtTheTill(party);
    const [secondShown] = await shownFor([second]);
    const core = services();
    await core.withIssuance(venue().db, (tx) =>
      core.giveBackBookingAdvance(tx, {
        place: "outside_waitron",
        saleId: second,
        payment: secondShown!,
        authz: { managementSessionId: adminSession },
        personId: venue().adminId,
      }),
    );
    expect(await statusOf(party.bookingId)).toBe("booked");
    expect(await shownFor([party.advanceSaleId, second])).toEqual([]);
    return party;
  }

  it("K7 with a second payment still waiting: no-show and cancel file one corrective each, for the waiting payment only", async () => {
    const post = bookingRoutes();
    const noShow = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const cancelled = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const waiting = [noShow, cancelled];
    const [noShowWaiting, cancelledWaiting] = [
      await issueBookingPayment(
        at,
        { ...noShow, day: venueToday() },
        { invoice: "ticket", amount: "20.00" },
      ),
      await issueBookingPayment(
        at,
        { ...cancelled, day: venueToday() },
        { invoice: "ticket", amount: "20.00" },
      ),
    ];
    for (const party of waiting) await takenOffAtTheTill(party);
    expect(await statusOf(noShow.bookingId)).toBe("booked");
    expect(await statusOf(cancelled.bookingId)).toBe("booked");
    const before = written();

    const numberOf = async (advanceSaleId: string) => {
      const [filed] = await outcomesOf(advanceSaleId);
      return `R/${(await correctiveOf(filed!.correctiveSaleId!)).invoiceNumber}`;
    };
    const noShowAnswer = await post(`/management-api/bookings/${noShow.bookingId}/no-show`, {
      payments: await shownFor([noShow.advanceSaleId, noShowWaiting!]),
      deposit: "keep",
    });
    expect(noShowAnswer).toEqual({
      status: 200,
      json: {
        correctives: [
          { saleId: noShowWaiting, invoiceNumber: await numberOf(noShowWaiting!), emailed: false },
        ],
      },
    });
    const cancelAnswer = await post(`/management-api/bookings/${cancelled.bookingId}/cancel`, {
      payments: await shownFor([cancelled.advanceSaleId, cancelledWaiting!]),
      deposit: "keep",
    });
    expect(cancelAnswer).toEqual({
      status: 200,
      json: {
        correctives: [
          {
            saleId: cancelledWaiting,
            invoiceNumber: await numberOf(cancelledWaiting!),
            emailed: false,
          },
        ],
      },
    });

    expect(written()).toEqual({
      ...before,
      sales: before.sales! + 2,
      records: before.records! + 2,
      outcomes: before.outcomes! + 2,
      deliveries: before.deliveries! + 2,
    });
    for (const used of [noShow.advanceSaleId, cancelled.advanceSaleId]) {
      expect(await outcomesOf(used)).toEqual([]);
      expect(
        venue().db.get<{ n: number }>(
          sql`select count(*) as n from sales where corrects_sale_id = ${used}`,
        ),
      ).toEqual({ n: 0 });
    }
    expect(await outcomesOf(noShowWaiting!)).toMatchObject([{ outcome: "kept", amount: 2000 }]);
    expect(await outcomesOf(cancelledWaiting!)).toMatchObject([{ outcome: "kept", amount: 2000 }]);
    expect(await statusOf(noShow.bookingId)).toBe("no_show");
    expect(await statusOf(cancelled.bookingId)).toBe("cancelled");
  });

  it("K7 while the box waits for its time: after the take-off the booking is completed; no-show and cancel answer 409 booking.invalid_transition and write nothing", async () => {
    const post = bookingRoutes({ backend: gateSeatOnStartClock(venue().backend, () => true) });
    const noShow = await bookedParty(at, "Set dinner");
    const cancelled = await bookedParty(at, "Set dinner");
    await takenOffAtTheTill(noShow);
    await takenOffAtTheTill(cancelled);
    expect(await statusOf(noShow.bookingId)).toBe("completed");
    expect(await statusOf(cancelled.bookingId)).toBe("completed");
    const before = written();

    expect(
      await post(`/management-api/bookings/${noShow.bookingId}/no-show`, { payments: [] }),
    ).toEqual({
      status: 409,
      json: {
        error: { code: "booking.invalid_transition", params: { bookingId: noShow.bookingId } },
      },
    });
    expect(
      await post(`/management-api/bookings/${cancelled.bookingId}/cancel`, { payments: [] }),
    ).toEqual({
      status: 409,
      json: {
        error: { code: "booking.invalid_transition", params: { bookingId: cancelled.bookingId } },
      },
    });

    expect(written()).toEqual(before);
    expect(await statusOf(noShow.bookingId)).toBe("completed");
    expect(await statusOf(cancelled.bookingId)).toBe("completed");

    // A close that files nothing does not wait for the box's time.
    const nothingWaiting = [await usedThenRefunded(), await usedThenRefunded()];
    const beforeClose = written();
    expect(
      await post(`/management-api/bookings/${nothingWaiting[0]!.bookingId}/no-show`, {
        payments: [],
      }),
    ).toEqual({ status: 200, json: { correctives: [] } });
    expect(
      await post(`/management-api/bookings/${nothingWaiting[1]!.bookingId}/cancel`, {
        payments: [],
      }),
    ).toEqual({ status: 200, json: { correctives: [] } });

    expect(written()).toEqual(beforeClose);
    expect(await statusOf(nothingWaiting[0]!.bookingId)).toBe("no_show");
    expect(await statusOf(nothingWaiting[1]!.bookingId)).toBe("cancelled");
  });

  it("booking.manage without sale.rectify: K1 no-show is refused and stays booked; a no-show of a booking with no payment succeeds", async () => {
    const { cookie } = await sessionHolding(venue().db, ["booking.manage"]);
    const post = bookingRoutes({ session: cookie.split("=")[1]! });
    const k1 = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [unpaid] = await inTx(venue(), async (tx) =>
      tx
        .insert(bookings)
        .values({
          ...(await bookingSlot(tx, venueToday(), "21:00")),
          partySize: 4,
          contactName: "Ana Lopez",
          createdBy: venue().adminId,
        })
        .returning({ id: bookings.id }),
    );
    const before = written();

    expect(
      await post(`/management-api/bookings/${k1.bookingId}/no-show`, {
        payments: await shownFor([k1.advanceSaleId]),
        deposit: "keep",
      }),
    ).toMatchObject({
      status: 403,
      json: { error: { code: "authorization.not_permitted" } },
    });
    expect(await statusOf(k1.bookingId)).toBe("booked");
    expect(await post(`/management-api/bookings/${unpaid!.id}/no-show`, { payments: [] })).toEqual({
      status: 200,
      json: { correctives: [] },
    });

    expect(written()).toEqual(before);
    expect(await statusOf(unpaid!.id)).toBe("no_show");

    // A close of payments that are all used or given back files nothing, so needs no sale.rectify.
    const refunded = await usedThenRefunded();
    const beforeRefunded = written();
    expect(
      await post(`/management-api/bookings/${refunded.bookingId}/no-show`, { payments: [] }),
    ).toEqual({ status: 200, json: { correctives: [] } });
    expect(written()).toEqual(beforeRefunded);
    expect(await statusOf(refunded.bookingId)).toBe("no_show");
  });

  it("a no-show of a seated booking holding a waiting payment, while the box waits for its time, is refused booking.invalid_transition and writes nothing", async () => {
    const post = bookingRoutes({ backend: gateSeatOnStartClock(venue().backend, () => true) });
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await inTx(venue(), (tx) =>
      tx.update(bookings).set({ status: "seated" }).where(eq(bookings.id, party.bookingId)),
    );
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/no-show`, {
        payments: await shownFor([party.advanceSaleId]),
        deposit: "keep",
      }),
    ).toEqual({
      status: 409,
      json: {
        error: { code: "booking.invalid_transition", params: { bookingId: party.bookingId } },
      },
    });

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("seated");
  });

  it("keeps the cancellation note on both Outside Waitron refunds", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "20.00" },
    );
    const ids = [party.advanceSaleId, second];
    const answer = await bookingRoutes()(`/management-api/bookings/${party.bookingId}/cancel`, {
      payments: await shownFor(ids),
      deposit: "give_back",
      place: "outside_waitron",
      note: "SumUp TX123",
    });
    expect(answer.status).toBe(200);
    expect(await inTx(venue(), (tx) => services().describeAdvances(tx, ids))).toMatchObject([
      { outcome: { note: "SumUp TX123" } },
      { outcome: { note: "SumUp TX123" } },
    ]);
  });

  it("cancelling two deposits deducts both from the chosen drawer and opens it once", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "20.00" },
    );
    const [drawer] = await inTx(venue(), readRefundDrawers);
    const dashboardCash = () =>
      inTx(venue(), async (tx) => {
        const clock = await readVenueClock(tx);
        const close = await computeDailyClose(tx, {
          ...clock,
          cutoverChanges: [],
          nodeIds: [venue().cfg.nodeId],
          businessDay: businessDayAt(clock, new Date()),
        });
        return close.cash.byOrigin.find((origin) => origin.source === "dashboard")?.cashTakings;
      });
    expect(await dashboardCash()).toBe("0.00");
    const before = await drawerJobs(venue());
    const answer = await bookingRoutes()(`/management-api/bookings/${party.bookingId}/cancel`, {
      payments: await shownFor([party.advanceSaleId, second]),
      deposit: "give_back",
      place: drawer!.id,
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(
      venue().db.all(sql`select r.sale_id, d.amount from refunds r
      join drawer_entries d on d.refund_id = r.id
      where r.sale_id in (${party.advanceSaleId}, ${second}) and d.printer_id = ${drawer!.id}
      and r.method = 'cash' and r.state = 'completed' order by d.amount`),
    ).toEqual([
      { sale_id: party.advanceSaleId, amount: -4000 },
      { sale_id: second, amount: -2000 },
    ]);
    expect(await drawerJobs(venue())).toBe(before + 1);
    expect(await dashboardCash()).toBe("-60.00");
    const places = async () =>
      (
        await inTx(venue(), (tx) => services().describeAdvances(tx, [party.advanceSaleId, second]))
      ).map((payment) => payment.outcome?.place);
    const unknown = { name: drawer!.name, opening: "unknown" };
    const queued = await places();
    expect(queued).toHaveLength(2);
    expect(queued).toContainEqual(unknown);
    expect(queued).toContainEqual({ ...unknown, opening: "waiting" });
    const markFailed = (error: string) =>
      venue().db.run(sql`update print_jobs set status = 'failed', last_error = ${error}
      where kind = 'drawer' and id in (select id from refunds where sale_id in (${party.advanceSaleId}, ${second}))`);
    markFailed("print_job.drawer_outcome_unknown");
    expect(await places()).toEqual([unknown, unknown]);
    markFailed("print_job.drawer_expired");
    expect(await places()).toContainEqual({ name: drawer!.name, opening: "failed" });
  });

  it("K1: no-show files the corrective and keeps it; cancel with give_back gives it back", async () => {
    const post = bookingRoutes();
    const noShow = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const cancelled = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });

    expect(
      (
        await post(`/management-api/bookings/${noShow.bookingId}/no-show`, {
          payments: await shownFor([noShow.advanceSaleId]),
          deposit: "keep",
        })
      ).status,
    ).toBe(200);
    const answer = await post(`/management-api/bookings/${cancelled.bookingId}/cancel`, {
      payments: await shownFor([cancelled.advanceSaleId]),
      deposit: "give_back",
      place: "outside_waitron",
    });
    const [filed] = await outcomesOf(cancelled.advanceSaleId);
    const corrective = await correctiveOf(filed!.correctiveSaleId!);
    expect(answer).toEqual({
      status: 200,
      json: {
        correctives: [
          {
            saleId: cancelled.advanceSaleId,
            invoiceNumber: `R/${corrective.invoiceNumber}`,
            emailed: false,
          },
        ],
      },
    });

    expect(await outcomesOf(noShow.advanceSaleId)).toMatchObject([
      { outcome: "kept", amount: 4000, recordedBy: venue().adminId },
    ]);
    expect(await outcomesOf(cancelled.advanceSaleId)).toMatchObject([
      { outcome: "given_back", amount: 4000, recordedBy: venue().adminId },
    ]);
  });

  it("K1: no-show with give_back gives it back; without a choice it is refused field deposit and stays booked", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payments = await shownFor([party.advanceSaleId]);
    const before = written();

    expect(await post(`/management-api/bookings/${party.bookingId}/no-show`, { payments })).toEqual(
      {
        status: 400,
        json: { error: { code: "management.request_invalid", params: { field: "deposit" } } },
      },
    );
    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");

    const answer = await post(`/management-api/bookings/${party.bookingId}/no-show`, {
      payments,
      deposit: "give_back",
      place: "outside_waitron",
    });
    const [filed] = await outcomesOf(party.advanceSaleId);
    const corrective = await correctiveOf(filed!.correctiveSaleId!);
    expect(answer).toEqual({
      status: 200,
      json: {
        correctives: [
          {
            saleId: party.advanceSaleId,
            invoiceNumber: `R/${corrective.invoiceNumber}`,
            emailed: false,
          },
        ],
      },
    });
    expect(await statusOf(party.bookingId)).toBe("no_show");
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "given_back", amount: 4000, recordedBy: venue().adminId },
    ]);
  });

  it("a no-show whose filing throws IssuanceRefusal leaves it booked and records one incident", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const before = written();
    const reported = await venue().db.select({ id: incidents.id }).from(incidents);
    let filings = 0;
    const refusing = vi.spyOn(venue().backend, "recordCorrection").mockImplementation(() => {
      filings += 1;
      return Promise.reject(
        new IssuanceRefusal(new AppError("fiscal.fingerprint_mismatch", {}), {
          origin: venue().cfg.origin,
          detectedAt: new Date(),
        }),
      );
    });

    const payments = await shownFor([party.advanceSaleId]);
    const refused = await post(`/management-api/bookings/${party.bookingId}/no-show`, {
      payments,
      deposit: "keep",
    }).finally(() => refusing.mockRestore());

    expect(filings).toBe(1);
    expect(refused).toMatchObject({
      status: 409,
      json: { error: { code: "fiscal.fingerprint_mismatch" } },
    });
    expect(await statusOf(party.bookingId)).toBe("booked");
    expect(written()).toEqual(before);
    expect(
      (await venue().db.select().from(incidents)).slice(reported.length).map(({ code }) => code),
    ).toEqual(["fiscal.fingerprint_mismatch"]);
  });

  it("a second no-show is refused booking.invalid_transition and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payments = await shownFor([party.advanceSaleId]);
    expect(
      (
        await post(`/management-api/bookings/${party.bookingId}/no-show`, {
          payments,
          deposit: "keep",
        })
      ).status,
    ).toBe(200);
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/no-show`, {
        payments,
        deposit: "keep",
      }),
    ).toEqual({
      status: 409,
      json: {
        error: { code: "booking.invalid_transition", params: { bookingId: party.bookingId } },
      },
    });

    expect(written()).toEqual(before);
    expect(await outcomesOf(party.advanceSaleId)).toHaveLength(1);
  });
  const changed = {
    status: 409,
    json: { error: { code: "booking.payments_changed", params: {} } },
  };

  it("a direct no-show after a payment was recorded is refused booking.payments_changed, stays booked and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/no-show`, { payments: [] }),
    ).toEqual(changed);

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
  });

  it("Cash refund naming only the first payment, after a second was recorded, is refused and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payments = await shownFor([party.advanceSaleId]);
    await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      { invoice: "ticket", amount: "60.00" },
    );
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/cancel`, {
        payments,
        deposit: "give_back",
        place: "outside_waitron",
      }),
    ).toEqual(changed);

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
  });

  it("an amount other than what is left is refused and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [shown] = await shownFor([party.advanceSaleId]);
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/no-show`, {
        payments: [{ ...shown!, amount: "30.00" }],
        deposit: "keep",
      }),
    ).toEqual(changed);

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
  });

  it("the same payment named twice is refused and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [shown] = await shownFor([party.advanceSaleId]);
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/cancel`, {
        payments: [shown, shown],
        deposit: "keep",
      }),
    ).toEqual(changed);

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
  });

  it.each([
    ["alone", (_own: ConfirmedAdvance, other: ConfirmedAdvance) => [other]],
    ["beside the booking's own", (own: ConfirmedAdvance, other: ConfirmedAdvance) => [own, other]],
  ])("another booking's payment named %s is refused and files nothing", async (_, named) => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const elsewhere = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const [own] = await shownFor([party.advanceSaleId]);
    const [other] = await shownFor([elsewhere.advanceSaleId]);
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/no-show`, {
        payments: named(own!, other!),
        deposit: "keep",
      }),
    ).toEqual(changed);

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
    expect(await statusOf(elsewhere.bookingId)).toBe("booked");
  });

  it("a ticket made a full invoice after it was shown is refused and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payments = await shownFor([party.advanceSaleId]);
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    await makeFullInvoice(venue().app, cookie, party.advanceSaleId);
    const before = written();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/no-show`, {
        payments,
        deposit: "keep",
      }),
    ).toEqual(changed);

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
  });

  it.each([
    ["no-show", "unexpected", "body"],
    ["no-show", true, "body"],
    ["cancel", [], "body"],
    ["no-show", {}, "payments"],
    ["no-show", { payments: [{ saleId: "x" }] }, "payments"],
    ["cancel", { payments: "none" }, "payments"],
  ])(
    "%s with the body %j is refused management.request_invalid, field %s",
    async (verb, body, field) => {
      const post = bookingRoutes();
      const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
      const before = written();

      expect(await post(`/management-api/bookings/${party.bookingId}/${verb}`, body)).toEqual({
        status: 400,
        json: { error: { code: "management.request_invalid", params: { field } } },
      });

      expect(written()).toEqual(before);
      expect(await statusOf(party.bookingId)).toBe("booked");
    },
  );

  it("cancel naming payments with no deposit, or a null one, is refused field deposit and files nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payments = await shownFor([party.advanceSaleId]);
    const before = written();

    for (const body of [
      { payments },
      { payments, deposit: null },
      { payments: [], deposit: null },
    ]) {
      expect(await post(`/management-api/bookings/${party.bookingId}/cancel`, body)).toEqual({
        status: 400,
        json: { error: { code: "management.request_invalid", params: { field: "deposit" } } },
      });
    }

    expect(written()).toEqual(before);
    expect(await statusOf(party.bookingId)).toBe("booked");
  });

  it("cancel with nothing waiting refuses a null deposit, field deposit", async () => {
    const post = bookingRoutes();
    const party = await usedThenRefunded();

    expect(
      await post(`/management-api/bookings/${party.bookingId}/cancel`, {
        payments: [],
        deposit: null,
      }),
    ).toEqual({
      status: 400,
      json: { error: { code: "management.request_invalid", params: { field: "deposit" } } },
    });
    expect(await statusOf(party.bookingId)).toBe("booked");
  });
});
