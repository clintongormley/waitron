import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { Hono } from "hono";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOKINGS_FLOOR_ANNOTATIONS, bookings } from "@waitron/bookings";
import { billPayments, invoiceDeliveries, sales } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { payments } from "@waitron/payments";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { bookingAdvanceServices } from "./booking-advance.js";
import { MOST_COPIED } from "./customer-copy-api.js";
import {
  mountInvoiceCustomerDataApi,
  type InvoiceCustomerDataDeps,
} from "./invoice-customer-data-api.js";
import { ALL_MODULE_PERMISSIONS, ALL_MODULES } from "./modules.js";
import { ACME, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import { CUSTOMER_SEARCH_VENUE, guestOf } from "./testing/customer-search.js";
import { markDelivered } from "./testing/full-invoice-give-back.js";
import { placedIssuedBill, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { payByCard } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
const PATH = "/management-api/customers/copy";
const MARTA = { name: "Marta Ruiz", phone: "612 345 678", email: "marta@example.org" };
const BOB = "bob@example.org";
const logger = vi.fn();
let venue: OrderVenue;
beforeAll(() => registerModulePermissions(ALL_MODULE_PERMISSIONS));
beforeEach(async () => {
  logger.mockClear();
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
});

function ask(body: unknown, cookie?: string, patch: Partial<InvoiceCustomerDataDeps> = {}) {
  const app = new Hono();
  mountInvoiceCustomerDataApi(
    app,
    {
      db: suite.db,
      backend: venue.backend,
      tradingContext: venue.cfg,
      venueLocale: "en-GB",
      onMirror: () => false,
      visits: {
        modules: ALL_MODULES,
        core: bookingAdvanceServices(venue.cfg, {
          admission: testTradingAdmission(),
          backend: venue.backend,
          clock: venue.clock,
        }),
      },
      ...patch,
    },
    logger,
  );
  return app.request(PATH, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: cookie ?? venue.adminDashboard },
    body: JSON.stringify(body),
  });
}

interface CustomerFile {
  bookings: Record<string, unknown>[];
  orders: Record<string, unknown>[];
  onlinePayments: Record<string, unknown>[];
  receipts: { receipt: string; pdf?: string; emails: { to: string }[] }[];
}

async function copied(visitIds: string[]) {
  const response = await ask({ visitIds });
  expect(response.status, await response.clone().text()).toBe(200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const text = (name: string) => strFromU8(files[name]!);
  return {
    response,
    files,
    names: Object.keys(files).sort(),
    readme: text("README.txt"),
    customer: JSON.parse(text("customer.json")) as CustomerFile,
    everything: ["README.txt", "customer.json", "invoices.json"]
      .flatMap((name) => (files[name] ? text(name) : []))
      .join("\n"),
  };
}

async function refused(response: Response, status: number, error: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(await response.json()).toEqual({ error });
}

const newOrder = () =>
  inTx(venue, async (tx) => (await seedWorkingOrder(tx, { status: "open" })).id);

const book = (values: Partial<typeof bookings.$inferInsert> = {}) =>
  inTx(venue, async (tx) => {
    const [booking] = await tx
      .insert(bookings)
      .values({
        bookingDate: venueToday(),
        bookingTime: "21:00:00",
        partySize: 4,
        contactName: MARTA.name,
        contactPhone: MARTA.phone,
        createdBy: venue.adminId,
        ...values,
      })
      .returning({ id: bookings.id });
    return booking!.id;
  });

async function seated(values: Partial<typeof bookings.$inferInsert> = {}) {
  const party = await seatedWith(venue, "Tarta");
  const bookingId = await book({ tableId: party.tableId, ...values });
  await inTx(venue, (tx) =>
    BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
      tx,
      new Date(),
      party.tableId,
      bookingId,
      async () => party,
    ),
  );
  return { ...party, bookingId };
}

/** An issued bill whose receipt went to `recipients`. */
async function receiptTo(...recipients: string[]) {
  const orderId = await placedIssuedBill(venue, "Small beer");
  const [sale] = await suite.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, orderId));
  for (const recipient of recipients)
    await markDelivered(venue, sale!.id, { medium: "email", recipient });
  return { orderId, saleId: sale!.id };
}

/** A card payment on `orderId` as the guest's own page saves one. */
async function paidOnline(orderId: string, receiptEmail: string, amount = 500) {
  const table = await seatedWith(venue, "Tarta");
  const like = await payByCard(venue, table.tabId, "5.00");
  await inTx(venue, async (tx) => {
    const id = randomUUID();
    const customer = { source: "customer" as const, deviceId: null, requestedBy: null };
    const [bill] = await tx.select().from(billPayments).where(eq(billPayments.id, like));
    await tx.insert(billPayments).values({
      ...bill!,
      ...customer,
      id,
      submissionId: id,
      workingOrderId: orderId,
      applied: amount,
      receiptEmail,
    });
    const [card] = await tx.select().from(payments).where(eq(payments.billPaymentId, like));
    await tx.insert(payments).values({
      ...card!,
      ...customer,
      id: randomUUID(),
      paymentRef: id,
      externalRef: id,
      workingOrderId: orderId,
      billPaymentId: id,
      amount,
    });
  });
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  const pdf = await loading.promise;
  try {
    const { items } = await (await pdf.getPage(1)).getTextContent();
    return items.map((item) => ("str" in item ? item.str : "")).join(" ");
  } finally {
    await loading.destroy();
  }
}

/** An administrator of the case's own, whom it can demote. */
const ownAdmin = () =>
  inTx(venue, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: "Otto", role: "admin" });
    const { token } = await startManagementSession(tx, {
      method: "password",
      personId: person!.id,
    });
    return { id: person!.id, cookie: `${MANAGEMENT_COOKIE}=${token}` };
  });

const notPermitted = {
  code: "authorization.not_permitted",
  params: { permission: "personal_data.export" },
};
const unclear = { code: "invoice_customer.person_unclear", params: {} };
const badField = (field: string) => ({ code: "management.request_invalid", params: { field } });

describe("who gets the file", () => {
  it("a manager without the right gets nothing, whatever the body says", async () => {
    for (const body of [{ visitIds: [await book()] }, { visitIds: "no" }])
      await refused(await ask(body, venue.supervisorDashboard), 403, notPermitted);
    await refused(await ask({}, "none=1"), 401, {
      code: "management_session.required",
      params: {},
    });
  });

  it("a right lost while the file is made stops it", async () => {
    const admin = await ownAdmin();
    const { orderId } = await receiptTo(MARTA.email);
    const render = async () => {
      await inTx(venue, (tx) => setBuiltInRoleForTest(tx, admin.id, "manager"));
      return new Uint8Array();
    };
    await refused(await ask({ visitIds: [orderId] }, admin.cookie, { render }), 403, notPermitted);
  });

  it("a box that keeps the spare copy makes none", async () => {
    const answer = await ask({}, undefined, { onMirror: () => true });
    await refused(answer, 403, { code: "node.read_only", params: {} });
  });
});

describe("the ids asked for", () => {
  it.each([
    ["none", []],
    ["no list", "x"],
    ["an id that is none", ["x"]],
    ["too many", Array.from({ length: MOST_COPIED + 1 }, () => randomUUID())],
  ])("refuses %s", async (_what, visitIds) => {
    await refused(await ask({ visitIds }), 400, badField("visitIds"));
  });

  it("refuses the whole file when one id is no row of Find a customer", async () => {
    const { bookingId } = await seated();
    const waiting = await book();
    for (const other of [randomUUID(), bookingId])
      await refused(await ask({ visitIds: [waiting, other] }), 404, {
        code: "invoice_customer.not_found",
        params: {},
      });
  });
});

describe("what the file holds", () => {
  it("holds a booking with its notes and payments, and changes no row", async () => {
    const { tableId } = await seatedWith(venue, "Tarta");
    const id = await book({ tableId, notes: "Nut allergy" });
    const saleId = await issueBookingPayment(
      { venue },
      { bookingId: id, tableId, day: venueToday() },
      { invoice: "ticket", amount: "5.00" },
    );
    await markDelivered(venue, saleId, { medium: "email", recipient: MARTA.email });
    const changes = () => suite.db.all(sql`select count(*) as n, max(rowid) as last from sales`);
    const before = changes();
    const { response, names, customer, readme } = await copied([id]);
    expect(changes()).toEqual(before);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="marta-ruiz-${venueToday()}.zip"`,
    );
    expect(customer).toMatchObject({
      bookings: [
        {
          name: MARTA.name,
          phone: MARTA.phone,
          date: venueToday(),
          time: "21:00:00",
          partySize: 4,
          status: "booked",
          staffNotes: "Nut allergy",
          payments: [{ total: "5.00", purpose: "deposit" }],
        },
      ],
      orders: [],
      onlinePayments: [],
      receipts: [{ emails: [{ to: MARTA.email, status: "sent" }] }],
    });
    expect(names).toEqual(["README.txt", "customer.json", customer.receipts[0]!.pdf]);
    expect(readme).toContain(`Prepared for ${MARTA.name}`);
    expect(readme).toContain("staffNotes");
    expect(readme).not.toContain("invoices.json");
  });

  it("holds an online order with its guest and payment", async () => {
    const id = await newOrder();
    await inTx(venue, (tx) => guestOf(tx, id, MARTA.name, MARTA.email));
    await paidOnline(id, "Marta@Example.org");
    const { customer } = await copied([id]);
    expect(customer).toMatchObject({
      orders: [{ status: "open", collection: { name: MARTA.name, email: MARTA.email } }],
      onlinePayments: [
        { email: "Marta@Example.org", amount: "5.00", refunded: "0.00", state: "captured" },
      ],
    });
  });

  it("holds an emailed receipt as a PDF", async () => {
    const { orderId, saleId } = await receiptTo(MARTA.email);
    const { customer, files, names } = await copied([orderId]);
    expect(customer.receipts).toMatchObject([
      { total: "3.00", emails: [{ to: MARTA.email, status: "sent" }] },
    ]);
    const { pdf, receipt } = customer.receipts[0]!;
    expect(names).toEqual(["README.txt", "customer.json", pdf]);
    expect(pdf).toMatch(/^receipts\/.*\.pdf$/);
    expect(await pdfText(files[pdf!]!)).toContain(receipt);
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "transport_failed" })
      .where(eq(invoiceDeliveries.saleId, saleId));
    const unsent = await copied([orderId]);
    expect(unsent.names).toEqual(["README.txt", "customer.json"]);
    expect(unsent.customer.receipts).toMatchObject([{ emails: [{ status: "failed" }] }]);
  });

  it("holds a full invoice as a PDF, without the address somebody else had a copy sent to", async () => {
    const id = await newOrder();
    const { fullInvoice } = await seedReissuedReceipt(venue, id);
    await markDelivered(venue, fullInvoice.saleId, { medium: "email", recipient: "ap@acme.test" });
    await markDelivered(venue, fullInvoice.saleId, { medium: "email", recipient: BOB });
    await suite.db
      .update(invoiceDeliveries)
      .set({ designation: "duplicate" })
      .where(eq(invoiceDeliveries.recipient, BOB));
    const { files, everything, names } = await copied([id]);
    const { invoices } = JSON.parse(strFromU8(files["invoices.json"]!)) as {
      invoices: { pdf: string; emails: { to: string }[] }[];
    };
    expect(invoices).toMatchObject([
      { invoice: fullInvoice.number, taxId: ACME.taxId, name: "Acme SL", total: "9.00" },
    ]);
    expect(invoices[0]!.emails.map(({ to }) => to)).toEqual(["ap@acme.test"]);
    expect(names).toContain(invoices[0]!.pdf);
    expect(await pdfText(files[invoices[0]!.pdf]!)).toContain(ACME.taxId);
    expect(everything).not.toContain(BOB);
  });
});

describe("a bill two people share", () => {
  /** An online order of Marta's that Bob also paid on, his receipt emailed to him. */
  async function shared() {
    const { orderId } = await receiptTo(BOB);
    await inTx(venue, (tx) => guestOf(tx, orderId, MARTA.name, MARTA.email));
    await paidOnline(orderId, MARTA.email, 700);
    await paidOnline(orderId, BOB, 600);
    return orderId;
  }

  it("leaves out the other payer of a shared bill, whichever of the two is asked for", async () => {
    const bill = await shared();
    const own = await newOrder();
    await inTx(venue, (tx) => guestOf(tx, own, MARTA.name, MARTA.email));
    const marta = await copied([bill, own]);
    expect(marta.customer.orders).toHaveLength(2);
    expect(marta.customer.onlinePayments).toMatchObject([{ amount: "7.00" }]);
    expect(marta.customer.receipts).toEqual([]);
    expect(marta.everything).not.toContain(BOB);
    expect(marta.readme).toContain("somebody else");

    const bob = await copied([bill, (await receiptTo(BOB)).orderId]);
    expect(bob.customer.onlinePayments).toMatchObject([{ amount: "6.00" }]);
    expect(bob.customer.receipts).toHaveLength(2);
    expect(bob.everything).not.toContain(MARTA.name);
    expect(bob.everything).not.toContain(MARTA.email);
    expect(bob.readme).toContain("somebody else");
  });

  it("refuses when no ticked visit says which of two people it is for", async () => {
    await refused(await ask({ visitIds: [await shared()] }), 409, unclear);
  });

  it("refuses when nobody is named", async () => {
    await refused(await ask({ visitIds: [await newOrder()] }), 409, unclear);
  });

  it("takes a booked guest and an emailed receipt for two people until a payment of the booking joins them", async () => {
    const { tabId, tableId, bookingId } = await seated({ notes: "Window" });
    await paidOnline(tabId, MARTA.email);
    await refused(await ask({ visitIds: [tabId] }), 409, unclear);
    const saleId = await issueBookingPayment(
      { venue },
      { bookingId, tableId, day: venueToday() },
      { invoice: "ticket", amount: "5.00" },
    );
    await markDelivered(venue, saleId, { medium: "email", recipient: MARTA.email });
    const { customer, readme } = await copied([tabId]);
    expect(customer).toMatchObject({
      bookings: [{ staffNotes: "Window" }],
      onlinePayments: [{ email: MARTA.email }],
    });
    expect(readme).not.toContain("somebody else");
  });

  it("takes the name staff gave a table for a person of its own", async () => {
    const party = await seatedWith(venue, "Tarta");
    await inTx(venue, async (tx) => {
      await tx.run(sql`update parties set name = 'Ana' where id = ${party.partyId}`);
    });
    await paidOnline(party.tabId, BOB);
    await refused(await ask({ visitIds: [party.tabId] }), 409, unclear);
  });
});

it("writes nothing found in the log when a file cannot be made", async () => {
  const { orderId } = await receiptTo(MARTA.email);
  const render = () => Promise.reject(new Error(`no font for ${MARTA.email}`));
  await refused(await ask({ visitIds: [orderId] }, undefined, { render }), 500, {
    code: "server.internal",
  });
  expect(logger).toHaveBeenCalled();
  expect(JSON.stringify(logger.mock.calls)).not.toContain(MARTA.email);
});
