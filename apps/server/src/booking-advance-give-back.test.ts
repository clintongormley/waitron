import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, inArray, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BOOKINGS_CHANGE_SOURCES,
  BOOKINGS_PERMISSIONS,
  BOOKINGS_ROUTES,
  bookings,
} from "@waitron/bookings";
import { QUERY_DEPENDENCIES } from "@waitron/bookings/dashboard/live-queries";
import { IssuanceRefusal } from "@waitron/core";
import {
  advanceOutcomes,
  CORE_CHANGE_SOURCES,
  incidents,
  installChangeFeed,
  invoiceDeliveries,
  printJobs,
  removeChangeFeed,
  sales,
  subscribeToChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import type { FiscalBackend } from "@waitron/fiscal";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ConfirmedAdvance, ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { AppError, decimal, saleId as brandSaleId } from "@waitron/shared";
import { bookingAdvanceServices } from "./booking-advance.js";
import { ALL_MODULES, enabledTableRemovals } from "./modules.js";
import { moduleCoreServices } from "./parties.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty, provisionBookingVenue } from "./testing/booked-party.js";
import { setReceiptContact } from "./testing/full-invoice-give-back.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { sessionHolding } from "./testing/session-holding.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";
import "./errors.js";

// Refund… on a booking's waiting payment: the whole of what is left given back in cash, from the
// dashboard with no device, through the seat the bookings module calls.
registerModulePermissions(BOOKINGS_PERMISSIONS);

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

function services(opts: { backend?: FiscalBackend } = {}) {
  return bookingAdvanceServices(venue().cfg, {
    db: venue().db,
    admission: testTradingAdmission(),
    backend: opts.backend ?? venue().backend,
    clock: venue().clock,
    invoiceEmailAvailable: () => Promise.resolve(true),
  });
}

/** What the dashboard's Refund… dialog names for `saleId`: the payment as it waits now. */
async function shownFor(saleId: string): Promise<ConfirmedAdvance> {
  const [described] = await inTx(venue(), (tx) => services().describeAdvances(tx, [saleId]));
  expect(described!.left).not.toBeNull();
  return { saleId, amount: described!.left!, invoiceNumber: described!.invoiceNumber };
}

/** Gives `saleId` back under the administrator's session unless given another, confirming
 * `payment`. */
function giveBack(
  saleId: string,
  payment: ConfirmedAdvance,
  opts: { session?: string; personId?: string; backend?: FiscalBackend } = {},
) {
  const core = services(opts);
  return core.withIssuance(venue().db, (tx) =>
    core.giveBackBookingAdvance(tx, {
      place: "outside_waitron",
      saleId,
      payment,
      authz: { managementSessionId: opts.session ?? adminSession },
      personId: opts.personId ?? venue().adminId,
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

/** The rows a give-back could write, and every money or print row it must not. */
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

/** The booking payments piece 4's Pay lists as waiting for the bill `billId`, by sale. */
async function waitingOn(billId: string): Promise<string[]> {
  const res = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  return (res.json.bookingPaymentsWaiting as { saleId: string }[]).map(({ saleId }) => saleId);
}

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

const chooseReceiptPrinter = (receiptPrinterId: string | null) =>
  chooseVenuePrinters(venue(), { receiptPrinterId, invoicePrinterId: null });

afterEach(() => chooseReceiptPrinter(null));

describe("giveBackBookingAdvance, from the dashboard", () => {
  it("K1: gives back €40.00 whole, R5 by differences, one given_back row, refunded outside Waitron, and piece 4's waiting list no longer lists it", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payment = await shownFor(party.advanceSaleId);
    expect(payment.amount).toBe("40.00");
    expect(await waitingOn(party.billId)).toContain(party.advanceSaleId);
    const before = written();

    const credited = await giveBack(party.advanceSaleId, payment);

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
    expect(filedInvoiceOf(venue().db, correctiveId)).toMatchObject({
      kind: "R5",
      correctionKind: "I",
      total: "-40.00",
    });
    expect(await outcomesOf(party.advanceSaleId)).toEqual([
      {
        correctiveSaleId: correctiveId,
        outcome: "given_back",
        amount: 4000,
        recordedBy: venue().adminId,
      },
    ]);
    expect(written()).toEqual({
      ...before,
      sales: before.sales! + 1,
      records: before.records! + 1,
      refunds: before.refunds! + 1,
      outcomes: before.outcomes! + 1,
      deliveries: before.deliveries! + 1,
    });
    expect(
      venue().db.get(sql`select method, state, applied_amount from refunds
      where sale_id = ${party.advanceSaleId}`),
    ).toEqual({
      method: "outside_waitron",
      state: "completed",
      applied_amount: 4000,
    });
    expect(await waitingOn(party.billId)).not.toContain(party.advanceSaleId);
  });

  it("K6: R1 article_80 −1,000.00 naming Acme SL on a completed booking, given_back 1,000.00", async () => {
    const party = await bookedParty(at, "Set dinner");
    await inTx(venue(), (tx) =>
      tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, party.bookingId)),
    );
    const payment = await shownFor(party.advanceSaleId);
    expect(payment.amount).toBe("1000.00");

    const [credited] = await giveBack(party.advanceSaleId, payment);

    const corrective = await correctiveOf(credited!.correctiveSaleId);
    expect(credited!.invoiceNumber).toBe(`FR/${corrective.invoiceNumber}`);
    expect(corrective).toMatchObject({
      correctsSaleId: party.advanceSaleId,
      total: -100000,
      correctionReason: "article_80",
      counterpartyLegalName: "Acme SL",
    });
    expect(filedInvoiceOf(venue().db, credited!.correctiveSaleId)).toMatchObject({
      kind: "R1",
      correctionKind: "I",
      total: "-1000.00",
    });
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "given_back", amount: 100000 },
    ]);
    const [described] = await inTx(venue(), (tx) =>
      services().describeAdvances(tx, [party.advanceSaleId]),
    );
    expect(described).toMatchObject({
      waiting: false,
      left: null,
      outcome: { kind: "given_back" },
    });
  });

  it("K7: advance.not_waiting, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner");
    const payment = await shownFor(party.advanceSaleId);
    await takenOffAtTheTill(party);
    const before = written();

    expect(await refusalOf(giveBack(party.advanceSaleId, payment))).toBe("advance.not_waiting");

    expect(written()).toEqual(before);
  });

  it("a second press: advance.not_waiting, one corrective", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payment = await shownFor(party.advanceSaleId);
    await giveBack(party.advanceSaleId, payment);
    const before = written();

    expect(await refusalOf(giveBack(party.advanceSaleId, payment))).toBe("advance.not_waiting");

    expect(written()).toEqual(before);
    expect(await outcomesOf(party.advanceSaleId)).toHaveLength(1);
  });

  it("a refund tells every open Bookings screen to read its list again", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payment = await shownFor(party.advanceSaleId);
    await installChangeFeed(venue().db, [...CORE_CHANGE_SOURCES, ...BOOKINGS_CHANGE_SOURCES]);
    const heard: string[] = [];
    const unsubscribe = subscribeToChanges((change) =>
      heard.push(...change.resources.map((resource) => resource.type)),
    );
    try {
      await giveBack(party.advanceSaleId, payment);
    } finally {
      unsubscribe();
      await removeChangeFeed(venue().db);
    }

    expect(
      heard.filter((type) => QUERY_DEPENDENCIES.bookings.some((name) => name === type)),
    ).not.toEqual([]);
  });

  it("an amount other than what is left: booking.payments_changed, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payment = await shownFor(party.advanceSaleId);
    const before = written();

    expect(
      await refusalOf(giveBack(party.advanceSaleId, { ...payment, amount: decimal("39.00") })),
    ).toBe("booking.payments_changed");
    expect(
      await refusalOf(giveBack(party.advanceSaleId, { ...payment, invoiceNumber: "S/999" })),
    ).toBe("booking.payments_changed");

    expect(written()).toEqual(before);
  });

  it("while the box waits for its time: clock.unconfirmed, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payment = await shownFor(party.advanceSaleId);
    const before = written();

    expect(
      await refusalOf(
        giveBack(party.advanceSaleId, payment, {
          backend: gateSeatOnStartClock(venue().backend, () => true),
        }),
      ),
    ).toBe("clock.unconfirmed");
    const checkOnly = Object.create(venue().backend) as FiscalBackend;
    checkOnly.refuseUntilRecordable = () => Promise.reject(new AppError("clock.unconfirmed", {}));
    expect(await refusalOf(giveBack(party.advanceSaleId, payment, { backend: checkOnly }))).toBe(
      "clock.unconfirmed",
    );

    expect(written()).toEqual(before);
  });

  it("without sale.rectify: authorization.not_permitted, nothing written", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const payment = await shownFor(party.advanceSaleId);
    const { cookie, personId } = await sessionHolding(venue().db, ["booking.manage"]);
    const before = written();

    expect(
      await refusalOf(
        giveBack(party.advanceSaleId, payment, { session: cookie.split("=")[1]!, personId }),
      ),
    ).toBe("authorization.not_permitted");

    expect(written()).toEqual(before);
  });

  it("P9: a payment a correction brought to €25.00 gives back €25.00, the R5 by differences of €25.00", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await fileCorrectiveOf(
      venue(),
      brandSaleId(party.advanceSaleId),
      "15.00",
      await adminSessionOf(venue()),
    );
    const payment = await shownFor(party.advanceSaleId);
    expect(payment.amount).toBe("25.00");

    const [credited] = await giveBack(party.advanceSaleId, payment);

    expect(filedInvoiceOf(venue().db, credited!.correctiveSaleId)).toMatchObject({
      kind: "R5",
      correctionKind: "I",
      total: "-25.00",
    });
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "given_back", amount: 2500 },
    ]);
  });
});

describe("the corrective goes as Keep's does", () => {
  it("a ticket emailed: its corrective is emailed to the same address, printing nothing", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    await emailPayment(party.advanceSaleId, "ana@example.com");

    const [credited] = await giveBack(party.advanceSaleId, await shownFor(party.advanceSaleId));

    expect(credited!.emailed).toBe(true);
    expect(await deliveriesOf(credited!.correctiveSaleId)).toEqual([
      { medium: "email", recipient: "ana@example.com", status: "queued" },
    ]);
    const prints = await inTx(venue(), (tx) =>
      tx
        .select({ id: printJobs.id })
        .from(printJobs)
        .where(inArray(printJobs.saleId, [credited!.correctiveSaleId])),
    );
    expect(prints).toEqual([]);
  });

  it("a ticket not emailed prints once on the venue's receipt printer, no drawer job", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const { id: printerId } = await receiptPrinter(venue(), true);
    await chooseReceiptPrinter(printerId);

    const [credited] = await giveBack(party.advanceSaleId, await shownFor(party.advanceSaleId));

    expect(credited!.emailed).toBe(false);
    expect(
      await inTx(venue(), (tx) =>
        tx
          .select({ kind: printJobs.kind, saleId: printJobs.saleId })
          .from(printJobs)
          .where(eq(printJobs.printerId, printerId)),
      ),
    ).toEqual([{ kind: "document", saleId: credited!.correctiveSaleId }]);
  });
});

describe("Refund… through the bookings route", () => {
  /** The bookings routes on the real core verbs, as boot mounts them, signed in as the
   * administrator. */
  function bookingRoutes() {
    const app = new Hono();
    const ctx: ModuleRouteContext = {
      db: venue().db,
      cfg: {},
      core: {
        ...moduleCoreServices(venue().cfg, enabledTableRemovals(ALL_MODULES), () => new Date()),
        bookingAdvances: services(),
      },
    };
    BOOKINGS_ROUTES.mount(app, ctx, () => {});
    return async (path: string, body: unknown) => {
      const res = await app.request(path, {
        method: "POST",
        headers: {
          cookie: `${MANAGEMENT_COOKIE}=${adminSession}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json()) as unknown };
    };
  }

  it("a drawer no longer offered refuses the refund without a corrective", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const { amount, invoiceNumber } = await shownFor(party.advanceSaleId);
    const before = written();
    const res = await post(
      `/management-api/bookings/${party.bookingId}/payments/${party.advanceSaleId}/give-back`,
      { amount, invoiceNumber, place: randomUUID() },
    );
    expect(res).toMatchObject({
      status: 409,
      json: { error: { code: "drawer.assignment_changed" } },
    });
    expect(written()).toEqual(before);
  });

  it("K1 answers 200 with its corrective, given back", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const { amount, invoiceNumber } = await shownFor(party.advanceSaleId);

    const res = await post(
      `/management-api/bookings/${party.bookingId}/payments/${party.advanceSaleId}/give-back`,
      { amount, invoiceNumber, place: "outside_waitron", note: "SumUp TX123" },
    );

    expect(
      await inTx(venue(), (tx) => services().describeAdvances(tx, [party.advanceSaleId])),
    ).toMatchObject([{ outcome: { note: "SumUp TX123" } }]);
    const [filed] = await outcomesOf(party.advanceSaleId);
    const corrective = await correctiveOf(filed!.correctiveSaleId!);
    expect(res).toEqual({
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
    expect(await outcomesOf(party.advanceSaleId)).toMatchObject([
      { outcome: "given_back", amount: 4000 },
    ]);
  });

  it("K7 answers 409 advance.not_waiting", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner");
    const { amount, invoiceNumber } = await shownFor(party.advanceSaleId);
    await takenOffAtTheTill(party);

    const res = await post(
      `/management-api/bookings/${party.bookingId}/payments/${party.advanceSaleId}/give-back`,
      { amount, invoiceNumber, place: "outside_waitron" },
    );

    expect(res).toEqual({
      status: 409,
      json: {
        error: { code: "advance.not_waiting", params: { advanceSaleId: party.advanceSaleId } },
      },
    });
  });

  it("a refused filing records one incident and writes nothing", async () => {
    const post = bookingRoutes();
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "40.00" });
    const { amount, invoiceNumber } = await shownFor(party.advanceSaleId);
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

    const refused = await post(
      `/management-api/bookings/${party.bookingId}/payments/${party.advanceSaleId}/give-back`,
      { amount, invoiceNumber, place: "outside_waitron" },
    ).finally(() => refusing.mockRestore());

    expect(filings).toBe(1);
    expect(refused).toMatchObject({
      status: 409,
      json: { error: { code: "fiscal.fingerprint_mismatch" } },
    });
    expect(written()).toEqual(before);
    expect(
      (await venue().db.select().from(incidents)).slice(reported.length).map(({ code }) => code),
    ).toEqual(["fiscal.fingerprint_mismatch"]);
  });
});
