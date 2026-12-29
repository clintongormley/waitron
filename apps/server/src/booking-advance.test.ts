import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { StripeTerminalProvider } from "@waitron/payments-stripe";
import { FakeStripe } from "@waitron/payments-stripe/src/testing/fake-stripe.js";
import { SumUpCloudProvider } from "@waitron/payments-sumup";
import { FakeSumUp } from "@waitron/payments-sumup/src/testing/fake-sumup.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { captureAttempting, failAttempting, payments } from "@waitron/payments";
import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS, BOOKINGS_ROUTES, bookingAdvances } from "@waitron/bookings";
import {
  advancePlaces,
  drawerEntries,
  recountDrawer,
  drawerOpens,
  finishDrawerClose,
  saveDrawerCount,
  departments,
  invoiceDeliveries,
  printers,
  saleLines,
  sales,
  taxpayer,
  tenders,
} from "@waitron/db";
import { useVenueDb, type VenueDbOptions } from "@waitron/db/testing/venue-db.js";
import { filedInvoiceOf, filedInvoiceXml } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { alertsOf } from "./testing/undelivered-alerts.js";
import type { BookingDocumentDelivery, ModuleRouteContext } from "@waitron/module";
import { MANAGEMENT_COOKIE, type Logger } from "@waitron/server-kit";
import { AppError, decimal } from "@waitron/shared";
import { createDepartment, createServiceZone } from "@waitron/venue-service";
import {
  issueCapturedBookingAdvance,
  bookingAdvanceServices,
  prepareBookingReaderPayment,
  reserveBookingReaderPayment,
  bookingReaderParams,
  bookingReaderOutcome,
  takeBookingReaderPayment,
} from "./booking-advance.js";
import {
  ALL_MODULES,
  enabledBookingPayments,
  enabledCustomerBookings,
  enabledTableRemovals,
} from "./modules.js";
import { moduleCoreServices } from "./parties.js";
import { inTx, provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
  pressChange,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { filedDescriptions } from "./testing/department-description.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { createTable } from "./testing/live-table.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { drawerJobs } from "./testing/venue-printing.js";
import "./errors.js";

// Worked example E1: Acme SL's €1,000.00 transfer for its booking of 14/12/2026 (40 guests) arrived
// on 05/12/2026 and is recorded on 07/12/2026, through the bookings routes and the real core verbs.
registerModulePermissions(BOOKINGS_PERMISSIONS);

const RECORDED_AT = "2026-12-07T11:00:00.000Z";
const noopLog: Logger = () => {};
const ACME = {
  taxId: CUSTOMER_TAX_ID,
  legalName: "Acme SL",
  address: "Calle Mayor 2, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const LINE_ES = receiptLabelsFor("es-ES")
  .paymentOnAccountForBooking.replace("{date}", "14/12/2026")
  .replace("{guests}", "40");

let venue: BillVenue;
let app: Hono;
let cookie: string;
let emailWorks = true;

const bookingVenue: VenueDbOptions = {
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await setReceiptContact(tx, "sala@example.test");
    });
    const core = {
      ...moduleCoreServices(
        venue.cfg,
        enabledTableRemovals(ALL_MODULES),
        () => new Date(RECORDED_AT),
      ),
      bookingAdvances: bookingAdvanceServices(venue.cfg, {
        admission: testTradingAdmission(),
        backend: venue.backend,
        clock: clockAtIso(RECORDED_AT),
        invoiceEmailAvailable: () => Promise.resolve(emailWorks),
      }),
    };
    const ctx: ModuleRouteContext = { db, cfg: {}, core };
    app = new Hono();
    BOOKINGS_ROUTES.mount(app, ctx, noopLog);
    const session = await inTx(venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

async function send(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { cookie };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await app.request(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json() };
}

let tableNumber = 0;

async function tableIn(zoneId: string = venue.zoneId): Promise<string> {
  return inTx(venue, async (tx) => {
    const { id } = await createTable(tx, { label: `B-${++tableNumber}`, zoneId });
    return id;
  });
}

async function booking(tableId: string | null): Promise<string> {
  const res = await send("POST", "/management-api/bookings", {
    bookingDate: "2026-12-14",
    bookingTime: "21:00",
    partySize: 40,
    contactName: "Acme SL",
    ...(tableId === null ? {} : { tableId }),
  });
  expect(res.status).toBe(201);
  return (res.json as { id: string }).id;
}

function payment(invoice: unknown, amount = "1000.00", submissionId: string = randomUUID()) {
  return {
    amount,
    place: "outside_waitron",
    receivedOn: "2026-12-05",
    invoice,
    delivery: { medium: "email", recipient: "ana@example.com" },
    submissionId,
  };
}

async function record(bookingId: string, body: unknown) {
  return send("POST", `/management-api/bookings/${bookingId}/payments`, body);
}

/** A payment recorded while the box could neither email nor print, so its document went nowhere. */
async function recordUndelivered(bookingId: string, invoice: unknown): Promise<string> {
  const setPrinters = (from: boolean, to: boolean) =>
    inTx(venue, (tx) =>
      tx
        .update(printers)
        .set({ active: to })
        .where(eq(printers.active, from))
        .returning({ id: printers.id }),
    );
  // Every printer of this venue is switched on, so all of them are switched back on after.
  expect(await setPrinters(true, false)).not.toEqual([]);
  emailWorks = false;
  try {
    const res = await record(bookingId, { ...payment(invoice), delivery: null });
    expect(res.status).toBe(201);
    return (res.json as { saleId: string }).saleId;
  } finally {
    emailWorks = true;
    await setPrinters(false, true);
  }
}

function written() {
  return venue.db.get<{ sales: number; advances: number; records: number }>(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from booking_advances) as advances,
    (select count(*) from verifactu_records) as records`);
}

const bookingLine = {
  name: "Advance payment — booking for 14/12/2026, 40 guests",
  quantity: 1000,
  unitPrice: 90909,
  vatRate: 1000,
  lineTotal: 90909,
  descriptions: expect.objectContaining({ "es-ES": LINE_ES }),
  advanceRole: "payment_on_account",
  lineGross: 100000,
};

async function storedSale(saleId: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
  const lines = await venue.db
    .select({
      name: saleLines.name,
      quantity: saleLines.quantity,
      unitPrice: saleLines.unitPrice,
      vatRate: saleLines.vatRate,
      lineTotal: saleLines.lineTotal,
      descriptions: saleLines.descriptions,
      advanceRole: saleLines.advanceRole,
      lineGross: saleLines.lineGross,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId));
  const paid = await venue.db
    .select({
      method: tenders.method,
      amount: tenders.amount,
      tipAmount: tenders.tipAmount,
      settledAt: tenders.settledAt,
      billPaymentId: tenders.billPaymentId,
    })
    .from(tenders)
    .where(eq(tenders.saleId, saleId));
  return { sale: sale!, lines, paid };
}

describe.each([
  [{ kind: "ticket" }, "d31af5a5d14621710ef5b66eb029ccfd22d7912acdc6dda0fd37ee55995fce1a"],
  [
    { kind: "full", recipient: ACME },
    "8af174add13cf0d9a01aefb25bc04b04ba4d9cf20048a17c61558bc00ddc05d0",
  ],
] as const)("preserves the filing XML for %j", (invoice, expected) => {
  useVenueDb(bookingVenue);
  it("matches the recorded XML hash", async () => {
    const id = await booking(await tableIn());
    const res = await record(id, payment(invoice));
    expect(res.status).toBe(201);
    const { saleId } = res.json as { saleId: string };
    const xml = filedInvoiceXml(venue.db, saleId);
    expect(createHash("sha256").update(xml).digest("hex")).toBe(expected);
  });
});

describe("a booking payment (E1)", () => {
  useVenueDb(bookingVenue);
  it("issues a full invoice to Acme SL: one dine-in line of 909.09 + 90.91, the day the money arrived as its operation date, from the dashboard, settled by one other tender, linked to the booking", async () => {
    const bookingId = await booking(await tableIn());
    const res = await record(bookingId, payment({ kind: "full", recipient: ACME }));
    expect(res.status).toBe(201);
    const { saleId } = res.json as { saleId: string };

    const filed = filedInvoiceOf(venue.db, saleId);
    expect(filed).toMatchObject({
      kind: "F1",
      total: "1000.00",
      vatTotal: "90.91",
      issuedOn: "07-12-2026",
      operationDate: "05-12-2026",
    });
    expect(filed.breakdown).toEqual([
      expect.objectContaining({ rate: "10.00", base: "909.09", vat: "90.91" }),
    ]);

    const { sale, lines, paid } = await storedSale(saleId);
    expect(sale).toMatchObject({
      source: "dashboard",
      deviceId: null,
      counterpartyLegalName: "Acme SL",
      counterpartyTaxId: CUSTOMER_TAX_ID,
      operatorId: venue.adminId,
      supplyDay: "2026-12-05",
      workingOrderId: null,
    });
    expect(lines).toEqual([bookingLine]);
    expect(paid).toEqual([
      {
        method: "other",
        amount: 100000,
        tipAmount: 0,
        settledAt: RECORDED_AT,
        billPaymentId: null,
      },
    ]);
    expect(
      await venue.db
        .select({ advanceSaleId: bookingAdvances.advanceSaleId, by: bookingAdvances.recordedBy })
        .from(bookingAdvances)
        .where(eq(bookingAdvances.bookingId, bookingId)),
    ).toEqual([{ advanceSaleId: saleId, by: venue.adminId }]);
  });

  it("issues a ticket with the same figures and no customer", async () => {
    const bookingId = await booking(await tableIn());
    const res = await record(bookingId, payment({ kind: "ticket" }));
    expect(res.status).toBe(201);
    const { saleId } = res.json as { saleId: string };
    const filed = filedInvoiceOf(venue.db, saleId);
    expect(filed).toMatchObject({
      kind: "F2",
      total: "1000.00",
      vatTotal: "90.91",
      operationDate: "05-12-2026",
    });
    expect(filed.breakdown).toEqual([
      expect.objectContaining({ rate: "10.00", base: "909.09", vat: "90.91" }),
    ]);
    const { sale, lines, paid } = await storedSale(saleId);
    expect(lines).toEqual([bookingLine]);
    expect(filedDescriptions(venue, saleId)).toEqual([LINE_ES]);
    expect(sale).toMatchObject({
      source: "dashboard",
      counterpartyTaxId: null,
      supplyDay: "2026-12-05",
      total: 100000,
      vatBreakdown: [{ base: "909.09", rate: "10.00", tax: "90.91" }],
    });
    expect(paid.map((tender) => [tender.method, tender.amount])).toEqual([["other", 100000]]);
  });

  it("takes the receipt's department from the table's zone, and a booking with no table the default department", async () => {
    const terrace = await inTx(venue, async (tx) => {
      const department = await createDepartment(tx, {
        name: `Terrace ${randomUUID().slice(0, 6)}`,
        tradingName: "Terrace Acme",
      });
      const zone = await createServiceZone(tx, {
        name: `Terrace ${randomUUID().slice(0, 6)}`,
        departmentId: department.id,
      });
      await setReceiptContact(tx, "sala@example.test");
      return { departmentId: department.id, zoneId: zone.id };
    });
    const [defaultDepartment] = await venue.db
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.isDefault, true));
    expect(defaultDepartment!.id).not.toBe(terrace.departmentId);

    const atTable = await record(
      await booking(await tableIn(terrace.zoneId)),
      payment({ kind: "ticket" }),
    );
    const withoutTable = await record(await booking(null), payment({ kind: "ticket" }));
    expect([atTable.status, withoutTable.status]).toEqual([201, 201]);
    const departmentOf = async (body: unknown) =>
      (await storedSale((body as { saleId: string }).saleId)).sale.receiptDepartmentId;
    expect(await departmentOf(atTable.json)).toBe(terrace.departmentId);
    expect(await departmentOf(withoutTable.json)).toBe(defaultDepartment!.id);
  });

  it("refuses a €3,000.01 ticket over the simplified-invoice limit and writes nothing", async () => {
    const bookingId = await booking(await tableIn());
    const before = written();
    venue.cfg.simplifiedInvoiceLimit = decimal("3000.00");
    try {
      const res = await record(bookingId, payment({ kind: "ticket" }, "3000.01"));
      expect(res).toMatchObject({
        status: 409,
        json: { error: { code: "sale.total_exceeds_simplified_limit" } },
      });
    } finally {
      venue.cfg.simplifiedInvoiceLimit = null;
    }
    expect(written()).toEqual(before);
  });

  it("refuses while the box waits for its time and writes nothing", async () => {
    const bookingId = await booking(await tableIn());
    const before = written();
    vi.spyOn(venue.backend, "refuseUntilRecordable").mockRejectedValue(
      new AppError("clock.unconfirmed", {}),
    );
    const res = await record(bookingId, payment({ kind: "full", recipient: ACME }));
    expect(res).toMatchObject({ status: 409, json: { error: { code: "clock.unconfirmed" } } });
    expect(written()).toEqual(before);
  });

  it("refuses money received after today, on that field, and writes nothing", async () => {
    const bookingId = await booking(await tableIn());
    const before = written();
    const res = await record(bookingId, {
      ...payment({ kind: "ticket" }),
      receivedOn: "2026-12-08",
    });
    expect(res).toEqual({
      status: 400,
      json: { error: { code: "management.request_invalid", params: { field: "receivedOn" } } },
    });
    expect(written()).toEqual(before);
  });

  it("lists the note on an Outside Waitron payment", async () => {
    const id = await booking(null);
    const res = await record(id, { ...payment({ kind: "ticket" }), note: "Bank transfer 28 Dec" });
    expect(res.status).toBe(201);
    const listed = await send("GET", "/management-api/bookings?date=2026-12-14");
    const rows = listed.json as { id: string; payments: unknown[] }[];
    expect(rows.find((row) => row.id === id)?.payments).toMatchObject([
      { place: "outside_waitron", note: "Bank transfer 28 Dec" },
    ]);
  });

  it("lists the booking's payment by its invoice number, total and kind", async () => {
    const bookingId = await booking(await tableIn());
    const saleId = await recordUndelivered(bookingId, { kind: "full", recipient: ACME });
    const listed = await send("GET", "/management-api/bookings?date=2026-12-14");
    const row = (listed.json as { id: string; payments: unknown[] }[]).find(
      (b) => b.id === bookingId,
    );
    expect(row!.payments).toEqual([
      {
        place: "outside_waitron",
        saleId,
        documentSaleId: saleId,
        invoiceNumber: filedInvoiceOf(venue.db, saleId).number,
        issuedOn: "2026-12-07",
        total: "1000.00",
        kind: "full",
        waiting: true,
        left: "1000.00",
        outcome: null,
        correctiveGoes: "none",
        usedOn: null,
      },
    ]);
  });

  it("distinguishes a missing receipt contact from unavailable mail", async () => {
    const id = await booking(null);
    const saleId = await recordUndelivered(id, { kind: "ticket" });
    const url = `/management-api/bookings/${id}/payments/${saleId}/invoice-deliveries`;
    const email = () =>
      send("POST", url, { recipient: "guest@example.com", requestKey: randomUUID() });
    const { receiptDepartmentId } = (await storedSale(saleId)).sale;
    expect(receiptDepartmentId).toBeTruthy();
    try {
      await inTx(venue, (tx) => setReceiptContact(tx));
      expect(await email()).toMatchObject({
        status: 409,
        json: {
          error: { code: "invoice_delivery.email_unavailable", params: { receiptDepartmentId } },
        },
      });
      emailWorks = false;
      expect((await email()).json).toEqual({
        error: { code: "invoice_delivery.email_unavailable", params: {} },
      });
    } finally {
      emailWorks = true;
      await inTx(venue, (tx) => setReceiptContact(tx, "sala@example.test"));
    }
  });

  it("emails a booking's payment once per request key, and refuses another booking's sale", async () => {
    const bookingId = await booking(await tableIn());
    const other = await booking(await tableIn());
    const saleId = await recordUndelivered(bookingId, { kind: "full", recipient: ACME });
    const otherSale = await recordUndelivered(other, { kind: "ticket" });
    const body = { requestKey: randomUUID(), recipient: "accounts@acme.example" };
    const path = `/management-api/bookings/${bookingId}/payments/${saleId}/invoice-deliveries`;

    const first = await send("POST", path, body);
    const again = await send("POST", path, body);
    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    const deliveries = await venue.db
      .select({ medium: invoiceDeliveries.medium, recipient: invoiceDeliveries.recipient })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId));
    expect(deliveries).toHaveLength(2);
    expect(deliveries).toEqual(
      expect.arrayContaining([
        { medium: "receipt", recipient: null },
        { medium: "email", recipient: "accounts@acme.example" },
      ]),
    );

    const refused = await send(
      "POST",
      `/management-api/bookings/${bookingId}/payments/${otherSale}/invoice-deliveries`,
      { requestKey: randomUUID(), recipient: "accounts@acme.example" },
    );
    expect(refused).toEqual({
      status: 400,
      json: { error: { code: "management.request_invalid", params: { field: "saleId" } } },
    });
    expect(
      await venue.db
        .select({ medium: invoiceDeliveries.medium })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, otherSale)),
    ).toEqual([{ medium: "receipt" }]);
  });
});

describe("emailing a booking's receipt made a full invoice", () => {
  useVenueDb(bookingVenue);
  it("queues the email for the full invoice the list shows, not the receipt it replaced", async () => {
    const bookingId = await booking(await tableIn());
    const saleId = await recordUndelivered(bookingId, { kind: "ticket" });
    const tillCookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    const later = venue.appAt(clockAtIso("2026-12-08T11:00:00.000Z"));
    const { invoiceSaleId } = await makeFullInvoice(later, tillCookie, saleId);
    const listed = await send("GET", "/management-api/bookings?date=2026-12-14");
    const row = (listed.json as { id: string; payments: unknown[] }[]).find(
      (b) => b.id === bookingId,
    );
    expect(row!.payments).toEqual([
      {
        place: "outside_waitron",
        saleId,
        documentSaleId: invoiceSaleId,
        invoiceNumber: filedInvoiceOf(venue.db, invoiceSaleId).number,
        issuedOn: "2026-12-08",
        total: "1000.00",
        kind: "full",
        waiting: true,
        left: "1000.00",
        outcome: null,
        correctiveGoes: "none",
        usedOn: null,
      },
    ]);

    const sent = await send(
      "POST",
      `/management-api/bookings/${bookingId}/payments/${saleId}/invoice-deliveries`,
      { requestKey: randomUUID(), recipient: "accounts@acme.example" },
    );
    expect(sent.status).toBe(200);
    expect(
      await venue.db
        .select({ recipient: invoiceDeliveries.recipient })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, invoiceSaleId)),
    ).toContainEqual({ recipient: "accounts@acme.example" });
    expect(
      await venue.db
        .select({ medium: invoiceDeliveries.medium })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, saleId)),
    ).toEqual([{ medium: "receipt" }]);
  });
  it("refuses Change customer on that full invoice, so the list and email never need a second step", async () => {
    const bookingId = await booking(await tableIn());
    const { saleId } = (await record(bookingId, payment({ kind: "ticket" }))).json as {
      saleId: string;
    };
    const tillCookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    const { invoiceSaleId } = await makeFullInvoice(venue.app, tillCookie, saleId);
    const before = written();

    const moved = await pressChange(
      venue.app,
      tillCookie,
      `/api/transactions/${invoiceSaleId}/customer-change`,
      {
        submissionId: randomUUID(),
        recipient: {
          taxId: "A58818501",
          legalName: "Lighthouse Supplies SA",
          address: "9 Quay Street, 08001 Barcelona, Barcelona",
          countryCode: "ES",
        },
      },
    );

    expect(moved).toEqual({
      status: 409,
      json: {
        code: "sale.reissue_not_admitted",
        params: { saleId: invoiceSaleId, reason: "is_advance" },
      },
    });
    expect(written()).toEqual(before);
  });
});

describe("a confirmed booking card payment", () => {
  async function charged(
    bookingId: string,
    moved: string,
    pending = false,
    delivery: BookingDocumentDelivery = { medium: "email", recipient: "ana@example.com" },
  ) {
    const submissionId = randomUUID();
    const paymentId = randomUUID();
    const recovered = !pending && moved < RECORDED_AT;
    await venue.db.insert(payments).values({
      id: paymentId,
      bookingId,
      bookingSubmissionId: submissionId,
      bookingDocument: {
        purpose: "deposit",
        tableId: null,
        bookingDate: "2026-12-14",
        partySize: 40,
        invoice: { kind: "ticket" },
        delivery,
      },
      ...venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      requestedBy: venue.adminId,
      provider: "stripe",
      paymentRef: randomUUID(),
      requestedAmount: 1000,
      amount: pending ? 1000 : 900,
      state: pending ? "attempting" : "captured",
      createdAt: moved,
      settledAt: pending ? null : recovered ? RECORDED_AT : moved,
      ...(recovered && {
        resolutionOutcome: "captured" as const,
        resolvedAt: RECORDED_AT,
        resolutionCancelledAtProvider: false,
      }),
    });
    return { bookingId, submissionId, paymentId };
  }

  async function issue(
    moved: string,
    delivery: BookingDocumentDelivery,
    saved?: { bookingId: string; submissionId: string; paymentId: string },
  ) {
    const attempt = saved ?? (await charged(await booking(null), moved, false, delivery));
    return inTx(venue, (tx) =>
      issueCapturedBookingAdvance(
        tx,
        {
          admission: testTradingAdmission(),
          backend: venue.backend,
          clock: clockAtIso(RECORDED_AT),
          invoiceEmailAvailable: () => Promise.resolve(true),
        },
        venue.cfg,
        enabledBookingPayments(ALL_MODULES)[0]!,
        attempt,
      ),
    );
  }

  it.each(["live", "lost"])(
    "issues once for a %s reader reply before the recovery pass",
    async (reply) => {
      const client = new FakeStripe();
      if (reply === "lost") client.throwOnPollNext();
      const provider = new StripeTerminalProvider({ db: venue.db, client, captureAlerts });
      const deps = {
        db: venue.db,
        admission: testTradingAdmission(),
        backend: venue.backend,
        clock: clockAtIso(RECORDED_AT),
        invoiceEmailAvailable: () => Promise.resolve(true),
        customerBookings: enabledCustomerBookings(ALL_MODULES),
        seat: enabledBookingPayments(ALL_MODULES)[0]!,
      };
      const attempt = { bookingId: await booking(null), submissionId: randomUUID() };
      const request = {
        ...attempt,
        amount: decimal("10.00"),
        purpose: "deposit",
        operatorId: venue.adminId,
        invoice: { kind: "ticket" },
        delivery: { medium: "email", recipient: "ana@example.com" },
        readerRef: "reader_1",
      } as const;
      const before = written();
      const result = await takeBookingReaderPayment(deps, venue.cfg, provider, request);
      const owners = { nodeId: venue.cfg.nodeId, takenOverFrom: [], unowned: false };
      const check = () => bookingReaderOutcome(deps, venue.cfg, provider, attempt, owners);
      if (reply === "lost") {
        expect(result.state).toBe("attempting");
        expect(written()).toEqual(before);
        client.unreachableNext();
        expect(await check()).toEqual({ state: "attempting", saleId: null });
        expect(written()).toEqual(before);
      }
      const confirmed = reply === "lost" ? await check() : result;
      const after = {
        sales: before.sales + 1,
        advances: before.advances + 1,
        records: before.records + 1,
      };
      expect(written()).toEqual(after);
      const [charge] = await venue.db
        .select()
        .from(payments)
        .where(eq(payments.bookingId, attempt.bookingId));
      expect(charge!.saleId).toEqual(expect.any(String));
      expect(confirmed).toEqual({ state: "captured", saleId: charge!.saleId });
      expect(await check()).toEqual(confirmed);
      expect(written()).toEqual(after);
      expect(client.processedReaders).toEqual(["reader_1"]);
    },
  );

  it.each(["stripe", "sumup"])("charges once and recovers the %s deposit", async (name) => {
    const stripe = new FakeStripe();
    const sumup = new FakeSumUp();
    const opts = {
      db: venue.db,
      captureAlerts,
      poll: { maxAttempts: 3, intervalMs: 0, sleep: () => Promise.resolve() },
    };
    const provider =
      name === "stripe"
        ? new StripeTerminalProvider({ ...opts, client: stripe })
        : new SumUpCloudProvider({
            ...opts,
            client: sumup,
            incidents: () => Promise.resolve(true),
          });
    const sendCharge =
      name === "stripe"
        ? vi.spyOn(stripe, "createPaymentIntent")
        : vi.spyOn(sumup, "createCheckout");
    const bookingId = await booking(null);
    const submissionId = randomUUID();
    const amount = decimal("10.00");
    const collect = () =>
      provider.collectBooking(
        bookingReaderParams(
          {
            admission: testTradingAdmission(),
            backend: venue.backend,
            clock: clockAtIso(RECORDED_AT),
            invoiceEmailAvailable: () => Promise.resolve(true),
            customerBookings: enabledCustomerBookings(ALL_MODULES),
          },
          venue.cfg,
          {
            bookingId,
            submissionId,
            amount,
            purpose: "deposit",
            operatorId: venue.adminId,
            invoice: { kind: "ticket" },
            delivery: { medium: "email", recipient: "ana@example.com" },
            provider: provider.provider,
            readerRef: "reader_1",
          },
        ),
      );
    const paid = await collect();
    expect(paid).toMatchObject({ state: "captured", amount });
    expect(await collect()).toMatchObject({
      paymentRef: paid.paymentRef,
      state: "captured",
      amount,
      settledAt: paid.settledAt,
    });
    expect(sendCharge).toHaveBeenCalledTimes(1);
    const rows = await venue.db.select().from(payments).where(eq(payments.bookingId, bookingId));
    expect(rows).toMatchObject([
      { workingOrderId: null, paymentRef: paid.paymentRef, state: "captured" },
    ]);
    if (name === "sumup") expect(rows[0]!.readerDispatchedAt).toEqual(expect.any(String));
    else expect(stripe.lastCreateIntent?.idempotencyKey).toBe(`booking_${submissionId}`);

    const attempt = { bookingId, submissionId, paymentId: rows[0]!.id };
    const deps = {
      ...venue,
      admission: testTradingAdmission(),
      clock: clockAtIso(RECORDED_AT),
      bookingPayments: enabledBookingPayments(ALL_MODULES),
      invoiceEmailAvailable: () => Promise.resolve(true),
      log: noopLog,
    };
    const before = written();
    await settlePendingBillPayments({ ...deps, clockUnconfirmed: () => true }, undefined, "local");
    await settlePendingBillPayments(deps, undefined, "online");
    expect(written()).toEqual(before);
    expect(await settlePendingBillPayments(deps, undefined, "local")).toMatchObject({
      received: 1,
      pending: 0,
      errors: [],
    });
    const after = written();
    expect(after).toEqual({
      sales: before.sales + 1,
      advances: before.advances + 1,
      records: before.records + 1,
    });
    const { saleId } = await issue(
      RECORDED_AT,
      { medium: "email", recipient: "ana@example.com" },
      attempt,
    );
    expect((await settlePendingBillPayments(deps)).received).toBe(0);
    expect(written()).toEqual(after);
    expect(
      await venue.db
        .select({ recipient: invoiceDeliveries.recipient })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, saleId)),
    ).toEqual([{ recipient: "ana@example.com" }]);
  });

  it("reserves once and issues the original invoice after seating and a short capture", async () => {
    const bookingId = await booking(await tableIn());
    const submissionId = randomUUID();
    const delivery = { medium: "email", recipient: "ana@example.com" } as const;
    const reserve = (
      amount = "10.00",
      recipient: string = delivery.recipient,
      key = submissionId,
    ) =>
      inTx(venue, (tx) =>
        reserveBookingReaderPayment(
          tx,
          {
            admission: testTradingAdmission(),
            backend: venue.backend,
            clock: clockAtIso(RECORDED_AT),
            invoiceEmailAvailable: () => Promise.resolve(true),
            customerBookings: enabledCustomerBookings(ALL_MODULES),
          },
          venue.cfg,
          {
            bookingId,
            submissionId: key,
            amount: decimal(amount),
            purpose: "advance",
            operatorId: venue.adminId,
            invoice: { kind: "full", recipient: ACME },
            delivery: { ...delivery, recipient },
            provider: "stripe",
            paymentRef: randomUUID(),
          },
        ),
      );
    const first = await reserve();
    expect(first.replay).toBe(false);
    await expect(reserve("10.00", delivery.recipient, randomUUID())).rejects.toMatchObject({
      code: "booking.payments_changed",
    });
    expect((await send("POST", `/management-api/bookings/${bookingId}/seat`)).status).toBe(200);
    await inTx(venue, (tx) =>
      captureAttempting(tx, {
        provider: "stripe",
        paymentRef: first.paymentRef,
        amount: decimal("9.00"),
        settledAt: new Date(RECORDED_AT),
        externalRef: "short",
      }),
    );
    expect(await reserve()).toEqual({ ...first, replay: true });
    await expect(reserve("9.00")).rejects.toMatchObject({ code: "submission.id_reused" });
    await expect(reserve("10.00", "other@example.com")).rejects.toMatchObject({
      code: "submission.id_reused",
    });
    const [row] = await venue.db.select().from(payments).where(eq(payments.bookingId, bookingId));
    const { saleId } = await issue(RECORDED_AT, delivery, {
      bookingId,
      submissionId,
      paymentId: row!.id,
    });
    const { sale, lines } = await storedSale(saleId);
    expect(lines).toMatchObject([{ descriptions: { "es-ES": LINE_ES } }]);
    expect(sale).toMatchObject({
      counterpartyLegalName: "Acme SL",
      operatorId: venue.adminId,
    });
    expect(filedInvoiceOf(venue.db, saleId)).toMatchObject({ kind: "F1", total: "9.00" });
  });

  it("blocks manual recording while the reader is unanswered and allows it after a decline", async () => {
    const id = await booking(null);
    const attempt = await charged(id, RECORDED_AT, true);
    const body = payment({ kind: "ticket" }, "10.00");
    const before = written();
    await expect(record(id, body)).resolves.toMatchObject({
      status: 409,
      json: { error: { code: "booking.payments_changed" } },
    });
    expect(written()).toEqual(before);
    const [row] = await venue.db.select().from(payments).where(eq(payments.id, attempt.paymentId));
    await inTx(venue, (tx) => failAttempting(tx, row!));
    expect((await record(id, body)).status).toBe(201);
  });

  it("issues nothing for an unanswered charge or a different booking", async () => {
    const pending = await charged(await booking(null), RECORDED_AT, true);
    const paid = await charged(await booking(null), RECORDED_AT);
    const delivery = { medium: "email", recipient: "ana@example.com" } as const;
    const before = written();
    await expect(issue(RECORDED_AT, delivery, pending)).rejects.toMatchObject({
      code: "payment.outcome_unknown",
    });
    await expect(
      issue(RECORDED_AT, delivery, { ...paid, bookingId: pending.bookingId }),
    ).rejects.toMatchObject({ code: "submission.id_reused" });
    expect(written()).toEqual(before);
  });

  it("links a late capture after seating and replays its receipt only for that charge", async () => {
    const bookingId = await booking(await tableIn());
    const attempt = await charged(bookingId, RECORDED_AT);
    expect((await send("POST", `/management-api/bookings/${bookingId}/seat`)).status).toBe(200);
    const delivery = { medium: "email", recipient: "ana@example.com" } as const;
    const first = await issue(RECORDED_AT, delivery, attempt);
    expect(
      await venue.db
        .select({ saleId: payments.saleId })
        .from(payments)
        .where(eq(payments.id, attempt.paymentId)),
    ).toEqual([first]);
    const after = written();
    expect(await issue(RECORDED_AT, delivery, attempt)).toEqual(first);
    await expect(
      issue(RECORDED_AT, delivery, { ...attempt, paymentId: randomUUID() }),
    ).rejects.toMatchObject({ code: "submission.id_reused" });
    expect(written()).toEqual(after);
    expect(
      await venue.db
        .select()
        .from(bookingAdvances)
        .where(eq(bookingAdvances.submissionId, attempt.submissionId)),
    ).toMatchObject([
      { bookingId, advanceSaleId: first.saleId, purpose: "deposit", recordedBy: venue.adminId },
    ]);
  });

  it("lists the paid receipt as undelivered when its printer has gone", async () => {
    const { saleId } = await issue(RECORDED_AT, { medium: "print", printerId: randomUUID() });
    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
  });

  it.each([
    ["recovered after day close", "2026-12-05T23:30:00.000Z", "2026-12-06", RECORDED_AT],
    ["still in today's takings", "2026-12-07T10:00:00.000Z", null, "2026-12-07T10:00:00.000Z"],
    ["reader ahead into tomorrow", "2026-12-07T23:01:00.000Z", null, RECORDED_AT],
  ] as const)("dates the receipt and card tender when %s", async (_, moved, day, reported) => {
    const { saleId } = await issue(moved, { medium: "email", recipient: "ana@example.com" });
    expect(filedInvoiceOf(venue.db, saleId)).toMatchObject({
      issuedOn: "07-12-2026",
      total: "9.00",
    });
    const { sale, paid } = await storedSale(saleId);
    expect(sale.supplyDay).toBe(day);
    expect(paid).toEqual([
      { method: "card", amount: 900, tipAmount: 0, settledAt: reported, billPaymentId: null },
    ]);
    expect(
      await venue.db.select().from(advancePlaces).where(eq(advancePlaces.advanceSaleId, saleId)),
    ).toEqual([]);
  });
});

describe("before a booking reader charge", () => {
  function prepare(bookingId: string, { full = true, available = true, amount = "3500.00" } = {}) {
    return inTx(venue, (tx) =>
      prepareBookingReaderPayment(
        tx,
        {
          admission: testTradingAdmission(),
          backend: venue.backend,
          clock: clockAtIso(RECORDED_AT),
          invoiceEmailAvailable: () => Promise.resolve(available),
          customerBookings: enabledCustomerBookings(ALL_MODULES),
        },
        { ...venue.cfg, simplifiedInvoiceLimit: decimal("3000.00") },
        {
          bookingId,
          amount: decimal(amount),
          invoice: full ? { kind: "full", recipient: ACME } : { kind: "ticket" },
          delivery: { medium: "email", recipient: "ana@example.com" },
        },
      ),
    );
  }

  it("checks the customer and delivery, returning the booking facts without issuing", async () => {
    const tableId = await tableIn();
    const id = await booking(tableId);
    const before = written();
    await expect(prepare(id, { full: false })).rejects.toMatchObject({
      code: "sale.total_exceeds_simplified_limit",
    });
    await expect(prepare(id, { available: false })).rejects.toMatchObject({
      code: "invoice_delivery.email_unavailable",
    });
    await expect(prepare(id)).resolves.toEqual({
      tableId,
      bookingDate: "2026-12-14",
      partySize: 40,
    });
    expect(written()).toEqual(before);
  });

  it("refuses zero and waits for the box clock even for a small deposit", async () => {
    const id = await booking(null);
    await expect(prepare(id, { amount: "0.00" })).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "amount" },
    });
    vi.spyOn(venue.backend, "refuseUntilRecordable").mockRejectedValue(
      new AppError("clock.unconfirmed", {}),
    );
    await expect(prepare(id, { amount: "10.00", full: false })).rejects.toMatchObject({
      code: "clock.unconfirmed",
    });
  });

  it("refuses a payment's sale id and a booking seated since the till opened it", async () => {
    const id = await booking(await tableIn());
    const paid = await record(id, payment({ kind: "ticket" }));
    expect(paid.status).toBe(201);
    await expect(prepare((paid.json as { saleId: string }).saleId)).rejects.toMatchObject({
      code: "booking.not_found",
    });
    expect((await send("POST", `/management-api/bookings/${id}/seat`)).status).toBe(200);
    await expect(prepare(id)).rejects.toMatchObject({ code: "booking.invalid_transition" });
  });
});

describe("a booking payment on a booking that is not booked", () => {
  useVenueDb(bookingVenue);
  it("refuses a seated booking and writes nothing", async () => {
    const bookingId = await booking(await tableIn());
    const seat = await send("POST", `/management-api/bookings/${bookingId}/seat`);
    expect(seat.status).toBe(200);
    const before = written();
    const res = await record(bookingId, payment({ kind: "ticket" }));
    expect(res).toEqual({
      status: 409,
      json: { error: { code: "booking.invalid_transition", params: { bookingId } } },
    });
    expect(written()).toEqual(before);
  });
});

describe("a retried booking payment", () => {
  useVenueDb(bookingVenue);
  it("answers an exact retry with the first payment and files nothing more", async () => {
    const bookingId = await booking(await tableIn());
    const body = payment({ kind: "full", recipient: ACME });
    const first = await record(bookingId, body);
    expect(first.status).toBe(201);
    const after = written();
    const again = await record(bookingId, body);
    expect(again).toEqual(first);
    expect(written()).toEqual(after);
  });

  it.each([
    ["amount", { amount: "999.00" }],
    ["receivedOn", { receivedOn: "2026-12-04" }],
    ["invoice", { invoice: { kind: "ticket" } }],
  ] as const)("refuses the same key with a different %s and writes nothing", async (_, change) => {
    const bookingId = await booking(await tableIn());
    const body = payment({ kind: "full", recipient: ACME });
    expect((await record(bookingId, body)).status).toBe(201);
    const after = written();
    const refused = await record(bookingId, { ...body, ...change });
    expect(refused).toEqual({
      status: 409,
      json: {
        error: { code: "submission.id_reused", params: { submissionId: body.submissionId } },
      },
    });
    expect(written()).toEqual(after);
  });

  it("refuses the same key on another booking and writes nothing", async () => {
    const body = payment({ kind: "ticket" });
    expect((await record(await booking(await tableIn()), body)).status).toBe(201);
    const after = written();
    const refused = await record(await booking(await tableIn()), body);
    expect(refused).toMatchObject({
      status: 409,
      json: { error: { code: "submission.id_reused" } },
    });
    expect(written()).toEqual(after);
  });

  it("records two transfers of the same amount and day under two keys", async () => {
    const bookingId = await booking(await tableIn());
    const before = written();
    const first = await record(bookingId, payment({ kind: "ticket" }));
    const second = await record(bookingId, payment({ kind: "ticket" }));
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.json).not.toEqual(second.json);
    expect(written()).toEqual({
      sales: before.sales + 2,
      advances: before.advances + 2,
      records: before.records + 2,
    });
  });

  it("refuses a payment with no submission id and writes nothing", async () => {
    const bookingId = await booking(await tableIn());
    const before = written();
    const { submissionId: _, ...body } = payment({ kind: "ticket" });
    void _;
    expect(await record(bookingId, body)).toEqual({
      status: 400,
      json: { error: { code: "management.request_invalid", params: { field: "submissionId" } } },
    });
    expect(written()).toEqual(before);
  });
});

describe("where booking money went", () => {
  useVenueDb(bookingVenue);
  it("refuses an unavailable drawer without filing the payment", async () => {
    const id = await booking(null);
    const before = written();
    expect(await record(id, { ...payment({ kind: "ticket" }), place: randomUUID() })).toMatchObject(
      { status: 409, json: { error: { code: "drawer.assignment_changed" } } },
    );
    expect(written()).toEqual(before);
  });

  it("credits only cash outside the saved count and opens once for today's cash", async () => {
    const id = await booking(null);
    const [drawer] = await inTx(venue, readRefundDrawers);
    const printerId = drawer!.id;
    const actor = {
      printerId,
      nodeId: venue.cfg.nodeId,
      personId: venue.adminId,
      deviceId: null,
      recordedAt: "2026-12-04T00:30:00.000Z",
    };
    const counted = await inTx(venue, (tx) =>
      saveDrawerCount(tx, actor, {
        counted: decimal("100.00"),
        startSequence: 0,
      }),
    );
    const jobs = await drawerJobs(venue);
    async function receive(receivedOn: string, place = printerId) {
      const body = { ...payment({ kind: "ticket" }, "50.00"), receivedOn, place };
      const res = await record(id, body);
      expect(res.status).toBe(201);
      const { saleId } = res.json as { saleId: string };
      expect(
        await venue.db.select().from(advancePlaces).where(eq(advancePlaces.advanceSaleId, saleId)),
      ).toEqual([
        {
          advanceSaleId: saleId,
          note: null,
          printerId: place === "outside_waitron" ? null : place,
        },
      ]);
      return { body, res, saleId };
    }
    const earlier = await receive("2026-12-03");
    const recounted = await inTx(venue, (tx) =>
      recountDrawer(
        tx,
        { ...actor, recordedAt: "2026-12-05T00:30:00.000Z" },
        {
          firstCountId: counted.first.id,
          counted: decimal("100.00"),
          startSequence: counted.confirmSequence,
        },
      ),
    );
    async function covered(day: string) {
      const { saleId } = await receive(day);
      expect(
        await venue.db.select().from(drawerEntries).where(eq(drawerEntries.advanceSaleId, saleId)),
      ).toHaveLength(0);
    }
    await covered("2026-12-04");
    const finished = await inTx(venue, (tx) =>
      finishDrawerClose(
        tx,
        { ...actor, recordedAt: "2026-12-06T00:30:00.000Z" },
        {
          firstCountId: counted.first.id,
          confirmSequence: recounted.confirmSequence,
          amountLeft: decimal("100.00"),
        },
      ),
    );
    await covered("2026-12-05");
    expect(finished.bankWithdrawal).toBe("0.00");
    await receive("2026-12-07", "outside_waitron");
    await receive("2026-12-06");
    expect(await drawerJobs(venue)).toBe(jobs);
    const today = await receive("2026-12-07");
    expect(await record(id, today.body)).toEqual(today.res);
    expect(await drawerJobs(venue)).toBe(jobs + 1);
    expect(
      await venue.db.select().from(drawerOpens).where(eq(drawerOpens.saleId, today.saleId)),
    ).toMatchObject([{ printerId, deviceId: null, reason: "cash_sale", personId: venue.adminId }]);
    const next = await inTx(venue, (tx) =>
      saveDrawerCount(
        tx,
        { ...actor, recordedAt: RECORDED_AT },
        {
          counted: decimal("200.00"),
          startSequence: recounted.confirmSequence + 1,
        },
      ),
    );
    expect(next.first.expected).toBe("200.00");
    const afterCount = await receive("2026-12-07");
    expect(
      await venue.db
        .select()
        .from(drawerEntries)
        .where(eq(drawerEntries.advanceSaleId, afterCount.saleId)),
    ).toMatchObject([{ amount: 5000 }]);
    // The clock was ahead at the count. The later Finish has the corrected time.
    await inTx(venue, (tx) =>
      finishDrawerClose(
        tx,
        { ...actor, recordedAt: "2026-12-06T00:30:00.000Z" },
        {
          firstCountId: next.first.id,
          confirmSequence: next.confirmSequence + 1,
          amountLeft: decimal("200.00"),
        },
      ),
    );
    const afterCorrection = await receive("2026-12-06");
    expect(
      await venue.db
        .select()
        .from(drawerEntries)
        .where(eq(drawerEntries.advanceSaleId, afterCorrection.saleId)),
    ).toMatchObject([{ amount: 5000 }]);
    async function placeOf(saleId: string) {
      const listed = await send("GET", "/management-api/bookings?date=2026-12-14");
      const rows = listed.json as { payments: { saleId: string; place: unknown }[] }[];
      return rows.flatMap((row) => row.payments).find((p) => p.saleId === saleId)!.place;
    }
    const source = { id: printerId, name: drawer!.name };
    expect(await placeOf(earlier.saleId)).toEqual({ ...source, opening: "unknown" });
    expect(await placeOf(today.saleId)).toEqual({ ...source, opening: "waiting" });
    venue.db
      .run(sql`update print_jobs set status = 'failed', last_error = 'print_job.drawer_expired'
      where id = ${today.saleId}`);
    expect(await placeOf(today.saleId)).toEqual({ ...source, opening: "failed" });
  });
});
