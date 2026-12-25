import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bookings } from "@waitron/bookings";
import { billPayments, invoiceDeliveries, sales } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions } from "@waitron/identity";
import { payments } from "@waitron/payments";
import { MOST_COPIED } from "./customer-copy-api.js";
import { ALL_MODULE_PERMISSIONS } from "./modules.js";
import { ACME, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import { askCopy, copyLog, leftOutOf, refused, rowsFor, textsOf } from "./testing/customer-copy.js";
import { CUSTOMER_SEARCH_VENUE, guestOf } from "./testing/customer-search.js";
import { markDelivered } from "./testing/full-invoice-give-back.js";
import { placedIssuedBill, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { payByCard } from "./testing/split-after-print-fixture.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
const MARTA = { name: "Marta Ruiz", phone: "612 345 678", email: "marta@example.org" };
const BOB = { name: "Bob Vega", email: "bob@example.org" };
let venue: OrderVenue;
beforeAll(() => registerModulePermissions(ALL_MODULE_PERMISSIONS));
beforeEach(async () => {
  copyLog.mockClear();
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
});

interface CustomerFile {
  bookings: Record<string, unknown>[];
  orders: Record<string, unknown>[];
  onlinePayments: Record<string, unknown>[];
  receipts: { receipt: string; pdf?: string; emails: { to: string }[] }[];
}

/** The copy for the rows each of `searches` finds, every one of them ticked. */
async function copied(...searches: string[]) {
  const rows = [];
  for (const text of searches) rows.push(...(await rowsFor(venue, text)));
  const response = await askCopy(venue, rows);
  const texts = await textsOf(response);
  return {
    response,
    texts,
    names: Object.keys(texts).sort(),
    readme: texts["README.txt"]!,
    customer: JSON.parse(texts["customer.json"]!) as CustomerFile,
    everything: Object.values(texts).join("\n").toLowerCase(),
    leftOut: leftOutOf(response),
  };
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

/** Marta's booking, on the bill it was seated as. */
async function seated(tabId: string, notes?: string) {
  const { tableId } = await seatedWith(venue, "Tarta");
  return { tableId, bookingId: await book({ status: "seated", tabId, tableId, notes }) };
}

const emailTo = (saleId: string, recipient: string) =>
  markDelivered(venue, saleId, { medium: "email", recipient });

/** A deposit on Marta's booking, whose receipt is emailed to her. */
async function deposit(bookingId: string, tableId: string) {
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId, day: venueToday() },
    { invoice: "ticket", amount: "5.00" },
  );
  await emailTo(saleId, MARTA.email);
}

/** An issued bill whose receipt went to `recipients`. */
async function receiptTo(...recipients: string[]) {
  const orderId = await placedIssuedBill(venue, "Small beer");
  const [sale] = await suite.db
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, orderId));
  for (const recipient of recipients) await emailTo(sale!.id, recipient);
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
    const given = { submissionId: id, workingOrderId: orderId, applied: amount, receiptEmail };
    await tx.insert(billPayments).values({ ...bill!, ...customer, id, ...given });
    const [card] = await tx.select().from(payments).where(eq(payments.billPaymentId, like));
    const paid = { paymentRef: id, externalRef: id, workingOrderId: orderId, billPaymentId: id };
    await tx.insert(payments).values({ ...card!, ...customer, id: randomUUID(), ...paid, amount });
  });
}

describe("the rows it is asked with", () => {
  const id = randomUUID();
  it.each([
    ["none", []],
    ["no list", "x"],
    ["an id that is none", [{ id: "x", name: null, detail: null }]],
    ["a row that is none", [null]],
    ["no word of the name", [{ id, detail: null }]],
    ["a detail that is no text", [{ id, name: null, detail: 612 }]],
    ["too many", Array.from({ length: MOST_COPIED + 1 }, () => ({ id, name: null, detail: null }))],
  ])("refuses %s", async (_what, visits) => {
    const params = { field: "visits" };
    await refused(await askCopy(venue, visits), 400, "management.request_invalid", params);
  });

  it("refuses the whole file when one row is none that Find a customer shows", async () => {
    const tabId = await newOrder();
    const { bookingId } = await seated(tabId);
    await inTx(venue, (tx) => guestOf(tx, tabId, BOB.name, BOB.email));
    const marta = { id: tabId, name: MARTA.name, detail: MARTA.phone };
    expect((await askCopy(venue, [marta])).status).toBe(200);
    for (const other of [
      { ...marta, id: randomUUID() },
      { ...marta, id: bookingId },
      { ...marta, detail: "600 000 000" },
      { ...marta, detail: BOB.email },
      { ...marta, name: "Marta" },
      { ...marta, detail: null },
    ])
      await refused(await askCopy(venue, [marta, other]), 404, "invoice_customer.not_found", {});
  });

  it("refuses when no row names anybody", async () => {
    const unnamed = [{ id: await newOrder(), name: null, detail: null }];
    await refused(await askCopy(venue, unnamed), 409, "invoice_customer.person_unclear", {});
    await receiptTo(BOB.email);
    const [byNumber] = await rowsFor(venue, "1");
    expect(byNumber).toMatchObject({ name: "1", detail: null });
    await refused(await askCopy(venue, [byNumber]), 409, "invoice_customer.person_unclear", {});
  });
});

describe("what the file holds", () => {
  it("holds a booking with its notes and payments", async () => {
    const { tableId } = await seatedWith(venue, "Tarta");
    await deposit(await book({ tableId, notes: "Nut allergy" }), tableId);
    const { response, names, customer, readme, leftOut } = await copied(MARTA.phone);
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
    expect(readme).not.toContain("not recorded as yours");
    expect(leftOut).toBeNull();
  });

  it("holds an emailed receipt, as a PDF only once it was sent", async () => {
    const { saleId } = await receiptTo(MARTA.email);
    const { customer, texts, names } = await copied(MARTA.email);
    expect(customer.receipts).toMatchObject([
      { total: "3.00", emails: [{ to: MARTA.email, status: "sent" }] },
    ]);
    const { pdf, receipt } = customer.receipts[0]!;
    expect(names).toEqual(["README.txt", "customer.json", pdf]);
    expect(pdf).toMatch(/^receipts\/.*\.pdf$/);
    expect(texts[pdf!]).toContain(receipt);
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "transport_failed" })
      .where(eq(invoiceDeliveries.saleId, saleId));
    const unsent = await copied(MARTA.email);
    expect(unsent.names).toEqual(["README.txt", "customer.json"]);
    expect(unsent.customer.receipts).toMatchObject([{ emails: [{ status: "failed" }] }]);
  });

  it("holds a full invoice as a PDF, without the address somebody else had a copy sent to", async () => {
    const { fullInvoice } = await seedReissuedReceipt(venue, await newOrder());
    await emailTo(fullInvoice.saleId, "ap@acme.test");
    await emailTo(fullInvoice.saleId, BOB.email);
    await suite.db
      .update(invoiceDeliveries)
      .set({ designation: "duplicate" })
      .where(eq(invoiceDeliveries.recipient, BOB.email));
    const { texts, everything, leftOut } = await copied(ACME.taxId);
    const { invoices } = JSON.parse(texts["invoices.json"]!) as {
      invoices: { pdf: string; emails: { to: string }[] }[];
    };
    expect(invoices).toMatchObject([
      { invoice: fullInvoice.number, taxId: ACME.taxId, name: "Acme SL", total: "9.00" },
    ]);
    expect(invoices[0]!.emails.map(({ to }) => to)).toEqual(["ap@acme.test"]);
    expect(texts[invoices[0]!.pdf]).toContain(ACME.taxId);
    expect(everything).not.toContain(BOB.email);
    expect(leftOut).toEqual({ details: [BOB.email], count: 1 });
  });

  it("holds both when two rows show a person's phone and their company's tax number", async () => {
    await book();
    await seedReissuedReceipt(venue, await newOrder());
    const { customer, texts, leftOut } = await copied(MARTA.phone, ACME.taxId);
    expect(customer.bookings).toHaveLength(1);
    expect(JSON.parse(texts["invoices.json"]!)).toMatchObject({ invoices: [{ name: "Acme SL" }] });
    expect(leftOut).toBeNull();
  });
});

describe("what it leaves out, and tells the page", () => {
  it("two guests on one shared bill: neither file holds the other's detail anywhere", async () => {
    const tabId = await newOrder();
    const { tableId, bookingId } = await seated(tabId, "Window");
    await deposit(bookingId, tableId);
    await paidOnline(tabId, MARTA.email, 700);
    await inTx(venue, (tx) => guestOf(tx, tabId, BOB.name, BOB.email));
    await paidOnline(tabId, "Bob@Example.org", 600);
    const { fullInvoice } = await seedReissuedReceipt(venue, tabId);
    await emailTo(fullInvoice.saleId, BOB.email);

    const marta = await copied(MARTA.phone);
    expect(marta.customer.bookings).toMatchObject([{ staffNotes: "Window" }]);
    expect(marta.customer.onlinePayments).toMatchObject([{ amount: "7.00" }]);
    expect(marta.customer.receipts).toMatchObject([{ emails: [{ to: MARTA.email }] }]);
    expect(marta.names).toHaveLength(3);
    for (const other of [...Object.values(BOB), ACME.legalName, ACME.taxId])
      expect(marta.everything).not.toContain(other.toLowerCase());
    expect(marta.leftOut).toEqual({ details: [BOB.email, ACME.taxId], count: 2 });

    const bob = await copied(BOB.email);
    expect(bob.customer).toMatchObject({
      bookings: [],
      orders: [{ status: "paid", collection: BOB }],
      onlinePayments: [
        { email: "Bob@Example.org", amount: "6.00", refunded: "0.00", state: "captured" },
      ],
      receipts: [],
    });
    expect(bob.names).toHaveLength(4);
    for (const other of [...Object.values(MARTA), "612345678", "Window"])
      expect(bob.everything).not.toContain(other.toLowerCase());
    expect(bob.leftOut).toEqual({ details: [MARTA.phone, MARTA.email], count: 2 });

    for (const { readme } of [marta, bob]) expect(readme).toContain("not recorded as yours");
  });

  it("a phone booking whose receipt was emailed: its phone copies neither the email nor the receipt, though the name is the same", async () => {
    const { orderId } = await receiptTo(MARTA.email);
    await inTx(venue, (tx) => guestOf(tx, orderId, MARTA.name, MARTA.email));
    const { tableId, bookingId } = await seated(orderId);
    const alone = await copied(MARTA.phone);
    expect(alone.customer).toMatchObject({ bookings: [{ phone: MARTA.phone }], receipts: [] });
    expect(alone.names).toEqual(["README.txt", "customer.json"]);
    expect(alone.everything).not.toContain(MARTA.email);
    expect(alone.leftOut).toEqual({ details: [MARTA.email], count: 1 });

    await deposit(bookingId, tableId);
    const joined = await copied(MARTA.phone);
    expect(joined.customer.receipts).toHaveLength(2);
    expect(joined.leftOut).toBeNull();
  });

  it("goes by the name when the row shows a number, and by the name staff gave a table", async () => {
    const party = await seatedWith(venue, "Tarta");
    await inTx(venue, async (tx) => {
      await tx.run(sql`update parties set name = 'Ana' where id = ${party.partyId}`);
      await tx.run(sql`update working_orders set order_number = 4321 where id = ${party.tabId}`);
    });
    await paidOnline(party.tabId, BOB.email);
    expect(await rowsFor(venue, "4321")).toMatchObject([{ name: "Ana", detail: "4321" }]);
    for (const text of ["4321", "ana"]) {
      const { readme, customer, leftOut } = await copied(text);
      expect(readme).toContain("Prepared for Ana");
      expect(customer.onlinePayments).toEqual([]);
      expect(leftOut).toEqual({ details: [BOB.email], count: 1 });
    }
    expect((await copied(BOB.email)).leftOut).toEqual({ details: ["Ana"], count: 1 });
  });

  it("names the first three and counts the rest, in no log", async () => {
    const others = ["b", "c", "d", "ñ"].map((name) => `${name}@example.org`);
    await receiptTo(MARTA.email, ...others);
    const { leftOut } = await copied(MARTA.email);
    expect(leftOut).toEqual({ details: others.slice(0, 3), count: 4 });
    const nn = await copied("d@example.org");
    expect(JSON.stringify(nn.leftOut)).not.toContain("d@");
    expect(copyLog).not.toHaveBeenCalled();
  });
});
