import {
  bookingSlot,
  seedBooking,
  type BookingSeed,
} from "@waitron/bookings/testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  billPayments,
  invoiceDeliveries,
  orderEvents,
  refunds,
  tipUsedPrint,
  workingOrders,
} from "@waitron/db";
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
import { markDelivered, saleOf } from "./testing/full-invoice-give-back.js";
import { placedIssuedBill, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { payByCard, payInCash, printed } from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
const MARCY = { name: "Marcy Reed", phone: "612 345 678", email: "marcy@example.org" };
const BOB = { name: "Bob Vale", email: "bob@example.org" };
let venue: OrderVenue;
beforeAll(() => registerModulePermissions(ALL_MODULE_PERMISSIONS));
beforeEach(async () => {
  copyLog.mockClear();
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
});

interface CustomerFile extends Record<"bookings" | "orders" | "onlinePayments", object[]> {
  receipts: { receipt: string; pdf?: string }[];
}
interface InvoicesFile {
  invoices: { pdf: string; emails: object[] }[];
}

/** The copy for the rows each of `searches` finds, every one of them ticked. */
async function copied(...searches: string[]) {
  const rows = [];
  for (const text of searches) rows.push(...(await rowsFor(venue, text)));
  return holding(await askCopy(venue, rows));
}

async function holding(response: Response) {
  const texts = await textsOf(response);
  return {
    response,
    texts,
    names: Object.keys(texts).sort(),
    readme: texts["README.txt"]!,
    customer: JSON.parse(texts["customer.json"]!) as CustomerFile,
    ...(JSON.parse(texts["invoices.json"] ?? '{"invoices":[]}') as InvoicesFile),
    everything: Object.values(texts).join("\n").toLowerCase(),
    leftOut: leftOutOf(response),
  };
}

const newOrder = (values: Partial<typeof workingOrders.$inferInsert> = { status: "open" }) =>
  inTx(venue, async (tx) => (await seedWorkingOrder(tx, values)).id);

const book = (values: Partial<BookingSeed> = {}) =>
  inTx(venue, async (tx) => {
    return seedBooking(tx, {
      ...(await bookingSlot(
        tx,
        values.bookingDate ?? venueToday(),
        values.bookingTime ?? "21:00:00",
      )),
      partySize: 4,
      contactName: MARCY.name,
      contactPhone: MARCY.phone,
      createdBy: venue.adminId,
      ...values,
    });
  });

/** Marcy's booking, on the bill it was seated as. */
async function seated(tabId: string, notes?: string) {
  const { tableId } = await seatedWith(venue, TORTE);
  return { tableId, bookingId: await book({ status: "seated", tabId, tableId, notes }) };
}

const numbered = (orderId: string) =>
  inTx(venue, async (tx) =>
    tx.run(sql`update working_orders set order_number = 4321 where id = ${orderId}`),
  );

const named = ({ partyId }: { partyId: string }, name: string) =>
  inTx(venue, async (tx) => tx.run(sql`update parties set name = ${name} where id = ${partyId}`));

const emailTo = (saleId: string, recipient: string) =>
  markDelivered(venue, saleId, { medium: "email", recipient });

/** A deposit on Marcy's booking, whose receipt or invoice is emailed to `recipient`. */
async function deposit(
  bookingId: string,
  tableId: string,
  recipient = MARCY.email,
  invoice: "ticket" | "full" = "ticket",
) {
  const booking = { bookingId, tableId, day: venueToday() };
  const saleId = await issueBookingPayment({ venue }, booking, {
    invoice,
    amount: "5.00",
    note: "Transfer 34",
  });
  await emailTo(saleId, recipient);
}

/** An issued bill's receipt, which went to `recipient`. */
async function receiptTo(recipient: string) {
  const saleId = await saleOf(venue, await placedIssuedBill(venue, "Small beer"));
  await emailTo(saleId, recipient);
  return saleId;
}

/** A card payment on `orderId` as the guest's own page saves one. */
async function paidOnline(orderId: string, receiptEmail: string, amount = 500) {
  const table = await seatedWith(venue, TORTE);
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
    await numbered(tabId);
    const marcy = { id: tabId, name: MARCY.name, detail: MARCY.phone };
    expect((await askCopy(venue, [marcy])).status).toBe(200);
    for (const other of [
      { ...marcy, id: randomUUID() },
      { ...marcy, id: bookingId },
      { ...marcy, detail: "600 000 000" },
      { ...marcy, detail: BOB.email },
      { ...marcy, name: "Marcy" },
      { ...marcy, detail: null },
      { ...marcy, detail: "4321" },
    ])
      await refused(await askCopy(venue, [marcy, other]), 404, "invoice_customer.not_found", {});
  });

  it("refuses what the person themselves may not see: a booking, and an order of another day", async () => {
    await suite.db.run(sql`update roles set permissions = '["personal_data.export"]'
      where id = (select role_id from person_roles where person_id = ${venue.supervisorId})`);
    const tabId = await newOrder();
    await seated(tabId);
    await seedReissuedReceipt(venue, tabId);
    const asked = (row: object) => askCopy(venue, [row], {}, venue.supervisorDashboard);
    const company = { id: tabId, name: ACME.legalName, detail: ACME.taxId };
    const { everything, leftOut } = await holding(await asked(company));
    for (const hers of [MARCY.name, MARCY.phone])
      expect(everything).not.toContain(hers.toLowerCase());
    expect(leftOut).toBeNull();
    for (const id of [tabId, await book()]) {
      const marcy = { id, name: MARCY.name, detail: MARCY.phone };
      expect((await askCopy(venue, [marcy])).status).toBe(200);
      await refused(await asked(marcy), 404, "invoice_customer.not_found", {});
    }
    const at = "2026-01-02T12:00:00.000Z";
    const id = await newOrder({ status: "settled", openedAt: at, settledAt: at });
    const dish = { lineId: randomUUID(), fromOrderId: id, detail: { voidedQuantity: 1 } };
    await inTx(venue, (tx) => tx.insert(orderEvents).values({ kind: "dish.cancelled", ...dish }));
    await inTx(venue, (tx) => guestOf(tx, id, BOB.name, BOB.email));
    const bob = { id, name: BOB.name, detail: BOB.email };
    expect((await askCopy(venue, [bob])).status).toBe(200);
    await refused(await asked(bob), 404, "invoice_customer.not_found", {});
  });

  it("refuses when no row names anybody", async () => {
    const unnamed = [{ id: await newOrder(), name: null, detail: null }];
    await refused(await askCopy(venue, unnamed), 409, "customer_copy.nobody_named", {});
    await receiptTo(BOB.email);
    const [byNumber] = await rowsFor(venue, "1");
    expect(byNumber).toMatchObject({ name: null, detail: null });
    await refused(await askCopy(venue, [byNumber]), 409, "customer_copy.nobody_named", {});
  });
});

describe("what the file holds", () => {
  it("holds a booking with its notes and payments", async () => {
    const { tableId } = await seatedWith(venue, TORTE);
    await deposit(await book({ tableId, notes: "Nut allergy" }), tableId);
    const { response, names, customer, readme, leftOut } = await copied(MARCY.phone);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="marcy-reed-${venueToday()}.zip"`,
    );
    const { name, phone } = MARCY;
    const [table] = suite.db.all<{ label: string }>(
      sql`select label from dining_tables where id = ${tableId}`,
    );
    const booked = {
      name,
      phone,
      table: table!.label,
      date: venueToday(),
      time: "21:00:00",
      partySize: 4,
    };
    const payments = [{ total: "5.00", note: "Transfer 34" }];
    const booking = { ...booked, status: "booked", notes: "Nut allergy", payments };
    const nothingElse = { orders: [], onlinePayments: [], receipts: [] };
    expect(customer).toMatchObject({ bookings: [booking], ...nothingElse });
    expect(customer).not.toHaveProperty("bookings.0.payments.0.purpose");
    expect(names).toEqual(["README.txt", "customer.json"]);
    expect(readme).toContain(`Prepared for ${MARCY.name}`);
    expect(readme).toContain(
      "The notes field holds the notes on the booking, written by you or by staff.",
    );
    expect(leftOut).toEqual({ details: [MARCY.email], count: 1 });
    const emailed = await copied(MARCY.email);
    expect(emailed.customer).toMatchObject({ bookings: [], receipts: [{ total: "5.00" }] });
    expect(emailed.leftOut).toEqual({ details: [MARCY.phone], count: 1 });
  });

  it("holds what a guest gave with their own booking, and counts its email as theirs", async () => {
    const { tableId } = await seatedWith(venue, TORTE);
    const { email } = MARCY;
    const own = { source: "online", email, language: "ca-ES" } as const;
    const request = { ...own, status: "requested", createdBy: null } as const;
    await deposit(
      await book({ ...request, tableId, allergens: ["nuts"] }),
      tableId,
      "Marcy@Example.org",
    );
    const { customer, readme, leftOut } = await copied(MARCY.phone);
    expect(customer).toMatchObject({
      bookings: [{ ...own, status: "requested", allergens: ["nuts"] }],
      receipts: [{ total: "5.00" }],
    });
    expect(readme).toContain("allergens");
    expect(leftOut).toBeNull();
  });

  it.each([
    ["partySize", 6],
    ["notice", 2],
    ["always", null],
  ] as const)(
    "holds why staff had to answer a guest's request, for %s, and not who answered",
    async (asks, asksLimit) => {
      await book({
        source: "online",
        status: "declined",
        createdBy: null,
        answeredBy: venue.adminId,
        asks,
        asksLimit,
      });
      const { customer, readme, everything } = await copied(MARCY.phone);
      expect(customer).toMatchObject({ bookings: [{ asks, asksLimit }] });
      expect(readme).toContain("asksLimit");
      expect(everything).not.toContain(venue.adminId.toLowerCase());
    },
  );

  it("does not explain the reason in the README when no booking of theirs has one", async () => {
    await book();
    const { customer, readme } = await copied(MARCY.phone);
    expect(customer).toMatchObject({ bookings: [{ asks: null, asksLimit: null }] });
    expect(readme).not.toContain("asksLimit");
  });

  it("holds an emailed receipt, as a PDF only once it was sent", async () => {
    const saleId = await receiptTo(MARCY.email);
    const { customer, texts, names, readme, leftOut } = await copied(MARCY.email);
    expect(readme).not.toContain("not recorded as yours");
    expect(leftOut).toBeNull();
    expect(customer.receipts).toMatchObject([
      { total: "3.00", emails: [{ to: MARCY.email, status: "sent" }] },
    ]);
    const { pdf, receipt } = customer.receipts[0]!;
    expect(names).toEqual(["README.txt", "customer.json", pdf]);
    expect(pdf).toMatch(/^receipts\/.*\.pdf$/);
    expect(texts[pdf!]).toContain(receipt);
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "transport_failed" })
      .where(eq(invoiceDeliveries.saleId, saleId));
    const unsent = await copied(MARCY.email);
    expect(unsent.names).toEqual(["README.txt", "customer.json"]);
    expect(unsent.customer.receipts).toMatchObject([{ emails: [{ status: "failed" }] }]);
  });

  it("holds a company's full invoices without its employees' addresses, and for one employee only the invoice sent to them", async () => {
    const [amy, chloe, typo] = ["amy@acme.test", "chloë@acme.test", "typo@acme.test"];
    const tabId = await newOrder();
    const { tableId, bookingId } = await seated(tabId);
    const { fullInvoice } = await seedReissuedReceipt(venue, tabId);
    const mistyped = { medium: "email", recipient: typo } as const;
    await markDelivered(venue, fullInvoice.saleId, mistyped, "failed");
    await emailTo(fullInvoice.saleId, amy);
    await emailTo(fullInvoice.saleId, BOB.email);
    await deposit(bookingId, tableId, chloe, "full");

    const company = await copied(ACME.taxId);
    expect(company.invoices).toMatchObject([
      { invoice: fullInvoice.number, taxId: ACME.taxId, name: "Acme SL", total: "9.00" },
      { taxId: ACME.taxId, total: "5.00" },
    ]);
    for (const { pdf, emails } of company.invoices) {
      expect(emails).toEqual([]);
      expect(company.texts[pdf]).toContain(ACME.taxId);
    }
    for (const address of [amy, chloe, typo]) expect(company.everything).not.toContain(address);
    expect(company.leftOut).toEqual({ details: [MARCY.phone, chloe, amy], count: 5 });

    const hers = await copied(amy);
    expect(hers.invoices).toMatchObject([{ invoice: fullInvoice.number, emails: [{ to: amy }] }]);
    for (const address of [chloe, typo]) expect(hers.everything).not.toContain(address);
    expect(hers.leftOut).toEqual({ details: [MARCY.phone, ACME.taxId, chloe], count: 5 });

    // One it never reached, and one sent only a duplicate.
    for (const address of [typo, BOB.email]) {
      const stranger = await copied(address);
      expect(stranger.names).toEqual(["README.txt", "customer.json"]);
      expect(stranger.everything).not.toContain("acme sl");
      expect(stranger.leftOut).toEqual({ details: [MARCY.phone, ACME.taxId, chloe], count: 5 });
    }
    expect(copyLog).not.toHaveBeenCalled();
  });
});

describe("what it leaves out, and tells the page", () => {
  it("two guests on one shared bill: neither file holds the other's detail anywhere", async () => {
    const tabId = await newOrder();
    const { tableId, bookingId } = await seated(tabId, "Window");
    await deposit(bookingId, tableId);
    await paidOnline(tabId, MARCY.email, 700);
    await inTx(venue, (tx) => guestOf(tx, tabId, BOB.name, BOB.email));
    await paidOnline(tabId, "Bob@Example.org", 600);
    // Used for the bill, not given back.
    suite.db.run(sql`insert into refunds (id, bill_payment_id, submission_id, fingerprint,
        applied_amount, reason, requested_by, authorized_by, source, node_id, method, state,
        created_at, completed_at)
      select 'used', id, 'used', ${tipUsedPrint()}, 200, 'Tip', ${venue.adminId}, ${venue.adminId},
        'dashboard', ${venue.cfg.nodeId}, 'cash', 'completed', received_at,
        received_at
      from bill_payments where receipt_email = 'Bob@Example.org'`);
    const { fullInvoice } = await seedReissuedReceipt(venue, tabId);
    await emailTo(fullInvoice.saleId, BOB.email);

    const marcy = await copied(MARCY.phone, MARCY.email);
    expect(marcy.customer.bookings).toMatchObject([{ notes: "Window" }]);
    expect(marcy.customer.onlinePayments).toMatchObject([{ amount: "7.00" }]);
    expect(marcy.customer.receipts).toMatchObject([{ emails: [{ to: MARCY.email }] }]);
    expect(marcy.names).toHaveLength(3);
    for (const other of [...Object.values(BOB), ACME.legalName, ACME.taxId])
      expect(marcy.everything).not.toContain(other.toLowerCase());
    expect(marcy.leftOut).toEqual({ details: [BOB.email, ACME.taxId], count: 2 });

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
    for (const other of [...Object.values(MARCY), "612345678", "Window"])
      expect(bob.everything).not.toContain(other.toLowerCase());
    expect(bob.leftOut).toEqual({ details: [MARCY.phone, MARCY.email], count: 2 });

    for (const { readme } of [marcy, bob]) expect(readme).toContain("not recorded as yours");
  });

  it("the staff's note on a refund outside Waitron, though its amount is given", async () => {
    const orderId = await newOrder();
    await inTx(venue, (tx) => guestOf(tx, orderId, BOB.name, BOB.email));
    await paidOnline(orderId, BOB.email, 600);
    const paid = eq(billPayments.workingOrderId, orderId);
    const [payment] = await suite.db.select().from(billPayments).where(paid);
    await suite.db.insert(refunds).values({
      billPaymentId: payment!.id,
      submissionId: randomUUID(),
      fingerprint: randomUUID(),
      method: "outside_waitron",
      appliedAmount: 200,
      tipAmount: 0,
      reason: "Extra",
      note: "Transfer 28 Dec",
      authorizedBy: venue.adminId,
      requestedBy: venue.adminId,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      state: "completed",
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });
    const { customer, everything } = await copied(BOB.email);
    expect(customer.onlinePayments).toMatchObject([{ amount: "6.00", refunded: "2.00" }]);
    expect(everything).not.toContain("transfer 28 dec");
  });

  it("the receipts Bob was sent for the table Marcy booked, printed under her name: his without her, hers without him", async () => {
    const party = await seatedWith(venue, TORTE);
    await named(party, MARCY.name);
    const { tabId, tableId } = party;
    // The same name does not make the online guest the one who booked.
    await inTx(venue, (tx) => guestOf(tx, tabId, MARCY.name, MARCY.email));
    await deposit(await book({ status: "seated", tabId, tableId }), tableId, BOB.email);
    await printed(venue, party);
    await payInCash(venue, tabId, "18.00");
    await suite.db.run(sql`update print_jobs set status = 'done'`);
    await emailTo(await saleOf(venue, tabId), BOB.email);

    const bob = await copied(BOB.email);
    expect(bob.customer).toMatchObject({ bookings: [], receipts: [{}, {}] });
    expect(bob.names).toHaveLength(4);
    for (const hers of Object.values(MARCY))
      expect(bob.everything).not.toContain(hers.toLowerCase());
    expect(bob.leftOut).toEqual({ details: [MARCY.phone, MARCY.email], count: 2 });

    const marcy = await copied(MARCY.phone);
    expect(marcy.customer).toMatchObject({ bookings: [{ name: MARCY.name }], receipts: [] });
    expect(marcy.names).toHaveLength(2);
    for (const other of [BOB.email, MARCY.email]) expect(marcy.everything).not.toContain(other);
    expect(marcy.leftOut).toEqual({ details: [MARCY.email, BOB.email], count: 2 });
  });

  it("two guests on one bill with one phone, or with one name even when the order's number is typed", async () => {
    const tabId = await newOrder();
    await numbered(tabId);
    const guest = (bookingTime: string, contactName: string, contactPhone: string) =>
      book({ status: "seated", tabId, bookingTime, contactName, contactPhone });
    await guest("20:00:00", MARCY.name, MARCY.phone);
    await guest("21:00:00", BOB.name, "612345678");
    await guest("22:00:00", MARCY.name, "622 222 222");
    for (const time of ["23:00:00", "23:30:00"]) await guest(time, "Ann", "-");
    for (const [text, name, phone, details] of [
      ["marcy", MARCY.name, MARCY.phone, [BOB.name, "622 222 222", "Ann"]],
      ["4321", MARCY.name, MARCY.phone, [BOB.name, "622 222 222", "Ann"]],
      ["bob", BOB.name, "612345678", [MARCY.name, "622 222 222", "Ann"]],
      ["4321 622222222", MARCY.name, "622 222 222", [MARCY.name, BOB.name, "Ann"]],
      ["ann", "Ann", "-", [MARCY.name, BOB.name, "622 222 222"]],
    ] as const) {
      const { customer, leftOut } = await copied(text);
      expect(customer.bookings, text).toMatchObject([{ name, phone }]);
      expect(leftOut, text).toEqual({ details, count: 4 });
    }
  });

  it("names another guest's booking email among what it leaves out, and nothing else they gave", async () => {
    const [one, two] = [await newOrder(), await newOrder()];
    const guest: Partial<BookingSeed> = {
      source: "online",
      language: "ca-ES",
      allergens: ["nuts"],
    };
    const marcys = (tabId: string, email: string) =>
      book({ ...guest, status: "seated", tabId, email });
    await marcys(one, MARCY.email);
    await marcys(two, "second@example.org");
    await inTx(venue, (tx) => guestOf(tx, two, BOB.name, BOB.email));
    const bob = await copied(BOB.email);
    for (const other of [MARCY.name, "second@example.org", "ca-ES", "nuts"])
      expect(bob.everything).not.toContain(other.toLowerCase());
    expect(bob.leftOut).toEqual({ details: [MARCY.phone, "second@example.org"], count: 2 });

    const first = (await rowsFor(venue, MARCY.phone)).filter(({ id }) => id === one);
    const both = await holding(
      await askCopy(venue, [...first, ...(await rowsFor(venue, BOB.email))]),
    );
    expect(both.customer.bookings).toHaveLength(2);
    expect(both.leftOut).toBeNull();
  });

  it("an address two online guests share does not bring the other's name", async () => {
    const [one, two] = [await newOrder(), await newOrder()];
    await inTx(venue, (tx) => guestOf(tx, one, MARCY.name, MARCY.email));
    await inTx(venue, (tx) => guestOf(tx, two, BOB.name, MARCY.email));
    await book({ status: "seated", tabId: two });
    const mine = (await rowsFor(venue, `marcy ${MARCY.email}`)).filter(({ id }) => id === one);
    const both = [...mine, ...(await rowsFor(venue, MARCY.phone))];
    const { everything, leftOut } = await holding(await askCopy(venue, both));
    expect(everything).not.toContain("bob");
    expect(leftOut).toEqual({ details: [BOB.name], count: 1 });
  });

  it("goes by the name when the row shows a number, and by the name staff gave a table", async () => {
    const party = await seatedWith(venue, TORTE);
    await named(party, "Ann");
    await numbered(party.tabId);
    await paidOnline(party.tabId, BOB.email);
    expect(await rowsFor(venue, "4321")).toMatchObject([{ name: "Ann", detail: null }]);
    for (const text of ["4321", "ann"]) {
      const { readme, customer, leftOut } = await copied(text);
      expect(readme).toContain("Prepared for Ann");
      expect(customer.onlinePayments).toEqual([]);
      expect(leftOut).toEqual({ details: [BOB.email], count: 1 });
    }
    expect((await copied(BOB.email)).leftOut).toEqual({ details: ["Ann"], count: 1 });

    const joann = "joann@example.org";
    await paidOnline(party.tabId, joann);
    await suite.db.run(sql`update payments set card_last4 = '0091'
      where working_order_id = ${party.tabId}`);
    const [table] = suite.db.all<{ label: string }>(
      sql`select label from dining_tables where id = ${party.tableId}`,
    );
    for (const text of ["ann", table!.label, "0091"]) {
      expect(await rowsFor(venue, text), text).toEqual([
        { id: party.tabId, name: "Ann", detail: null },
      ]);
      const { everything } = await copied(text);
      for (const other of [joann, BOB.email]) expect(everything, text).not.toContain(other);
    }
  });

  it("holds a booking once when its bill was reopened as another, and names a guest whose phone has no digits", async () => {
    const tabId = await newOrder({ status: "placed" });
    const { tableId, bookingId } = await seated(tabId);
    await deposit(bookingId, tableId);
    const reopened = await newOrder();
    await suite.db.run(
      sql`update working_orders set reopened_from = ${tabId} where id = ${reopened}`,
    );
    await book({ status: "seated", tabId, contactName: "Ann", contactPhone: "-" });
    expect(await rowsFor(venue, MARCY.phone)).toHaveLength(2);
    const { customer, leftOut } = await copied(MARCY.phone);
    expect(customer.bookings).toMatchObject([{ name: MARCY.name, payments: [{ total: "5.00" }] }]);
    expect(leftOut).toEqual({ details: ["Ann", MARCY.email], count: 2 });
  });
});
