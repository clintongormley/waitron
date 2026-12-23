import { bookingAdvances, bookings } from "@waitron/bookings";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { saveCollection } from "@waitron/orders-sales/collection.js";
import { buildCustomerSearch } from "./customer-search-index.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { billPayments, invoiceDeliveries, refunds, workingOrders, sales } from "@waitron/db";
import { collect, parked } from "./testing/order-venue.js";
import { settleSale } from "@waitron/core";
import { saleId as brandSaleId } from "@waitron/shared";
import { payments } from "@waitron/payments";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import type { Transaction } from "@waitron/db";
import { customerPage, findInvoiceCustomers } from "./invoice-customer-data.js";
import {
  provisionInvoiceCustomerVenue,
  type InvoiceCustomerVenue,
} from "./testing/invoice-customer-fixture.js";

let fixture: InvoiceCustomerVenue;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    fixture = await provisionInvoiceCustomerVenue(db);
    await buildCustomerSearch(db);
  },
});

function groups(text: string) {
  return suite.db.withWriteLock(() => findInvoiceCustomers(suite.db, text));
}

async function search(text: string) {
  return (await groups(text))!.flatMap((customer) => customer.sales);
}

async function issuedAt(saleId: string): Promise<string> {
  const [row] = await suite.db
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.id, saleId));
  return row!.issuedAt;
}

async function ids(taxId: string): Promise<string[]> {
  return (await search(taxId)).map((sale) => sale.saleId);
}

describe("findInvoiceCustomers", () => {
  it("finds Jordi's three invoices, newest first, every field as stored", async () => {
    const { j1, j2, j3 } = fixture.sales;
    expect(await search("12345678Z")).toEqual([
      {
        saleId: j3,
        invoice: "FF/6",
        code: "FF",
        number: 6,
        issuedAt: await issuedAt(j3),
        name: "Jordi Puig Electrician",
        taxId: "12345678Z",
        countryCode: "ES",
        address: "3 Port Avenue, 46024 Valencia",
        total: "23.95",
      },
      {
        saleId: j2,
        invoice: "FF/3",
        code: "FF",
        number: 3,
        issuedAt: await issuedAt(j2),
        name: "Jordi Puig Electrician",
        taxId: "12345678Z",
        countryCode: "ES",
        address: "3 Port Avenue, 46024 Valencia",
        total: "112.40",
      },
      {
        saleId: j1,
        invoice: "FF/1",
        code: "FF",
        number: 1,
        issuedAt: await issuedAt(j1),
        name: "Jordi Puig",
        taxId: "12345678Z",
        countryCode: "ES",
        address: "12 Harbour Road, 46023 Valencia",
        total: "48.35",
      },
    ]);
  });

  it("finds the company, the NIE and the E entity each alone by its own number", async () => {
    expect(await ids("B76543214")).toEqual([fixture.sales.p1]);
    expect(await ids("X1234567L")).toEqual([fixture.sales.a1]);
    expect(await ids("E12345674")).toEqual([fixture.sales.c1]);
  });

  it("finds every invoice by either end of a number", async () => {
    expect(await ids("12345678")).toEqual([fixture.sales.j3, fixture.sales.j2, fixture.sales.j1]);
    expect(await ids("2345678Z")).toEqual([fixture.sales.j3, fixture.sales.j2, fixture.sales.j1]);
  });

  it("never returns the simplified sale, and finds nothing for a number nobody holds", async () => {
    const all = await suite.db.select({ id: sales.id }).from(sales);
    expect(all.map((row) => row.id)).toContain(fixture.sales.s1);
    const found = [
      ...(await ids("12345678Z")),
      ...(await ids("B76543214")),
      ...(await ids("X1234567L")),
      ...(await ids("E12345674")),
    ];
    expect(found).not.toContain(fixture.sales.s1);
    expect(await search("01234567L")).toEqual([]);
  });

  it("normalises each stored number before comparing it", async () => {
    const [j1] = await suite.db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
    const raw = randomUUID();
    await suite.db.withWriteLock(() =>
      suite.db.insert(sales).values({
        ...j1!,
        id: raw,
        invoiceNumber: 900001,
        workingOrderId: null,
        counterpartyTaxId: "es 87654321x",
      }),
    );
    expect(await ids("87654321X")).toEqual([raw]);
  });

  it("strips one country prefix from a stored number and accepts one in the query", async () => {
    const [j1] = await suite.db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
    const raw = randomUUID();
    await suite.db.withWriteLock(() =>
      suite.db.insert(sales).values({
        ...j1!,
        id: raw,
        invoiceNumber: 900002,
        workingOrderId: null,
        counterpartyTaxId: "ESES55555555K",
      }),
    );
    expect(await ids("ES55555555K")).toEqual([raw]);
    expect(await groups("ES55555555K")).toMatchObject([{ identity: { taxId: "ES55555555K" } }]);
    expect(await ids("ES12345678Z")).toEqual([
      fixture.sales.j3,
      fixture.sales.j2,
      fixture.sales.j1,
    ]);
  });

  it("loads more than 500 invoices for one customer with a bounded parameter count", async () => {
    const [template] = await suite.db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
    const invoices = Array.from({ length: 501 }, (_, i) => ({
      ...template!,
      id: randomUUID(),
      workingOrderId: null,
      invoiceNumber: 940000 + i,
      counterpartyLegalName: "Repeat visitor",
      counterpartyTaxId: "98765432M",
    }));
    await suite.db.withWriteLock(async () => {
      for (const invoice of invoices) await suite.db.insert(sales).values(invoice);
      const { recording, statements } = recordingEveryStatement(suite.db);
      const found = await findInvoiceCustomers(recording, "Repeat visitor");
      expect(found).toHaveLength(1);
      expect(found![0]!.sales.map((row) => row.saleId).sort()).toEqual(
        invoices.map((row) => row.id).sort(),
      );
      const reads = statements.filter(({ sql }) => sql.includes("invoice_series"));
      expect(reads.length).toBeGreaterThan(0);
      for (const read of reads) expect(read.params.length).toBeLessThanOrEqual(500);
    });
  });
});

interface CompiledStatement {
  sql: string;
  params: unknown[];
}

interface DrizzleSession {
  prepareQuery(query: CompiledStatement, ...rest: unknown[]): { all(): unknown };
}

/** `tx` with the SQL of every statement drizzle compiles on it recorded. */
function recordingEveryStatement(tx: Transaction) {
  const statements: CompiledStatement[] = [];
  const recording = new Proxy(tx, {
    get: (target, key, receiver) => {
      const value: unknown = Reflect.get(target, key, receiver);
      if (key !== "session") return value;
      const session = value as DrizzleSession;
      return new Proxy(session, {
        get: (inner, innerKey, innerReceiver) =>
          innerKey === "prepareQuery"
            ? (query: CompiledStatement, ...rest: unknown[]) => {
                statements.push(query);
                return inner.prepareQuery(query, ...rest);
              }
            : Reflect.get(inner, innerKey, innerReceiver),
      });
    },
  });
  return { recording, statements };
}

describe("foreign identity matching", () => {
  it("matches value, document type and issuing country independently", async () => {
    const [template] = await suite.db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
    const identities = [
      { taxId: "Ab-09", identifierType: "passport" as const, identifierCountryCode: "FR" },
      {
        taxId: "Ab-09",
        identifierType: "residence-country-id" as const,
        identifierCountryCode: "FR",
      },
      { taxId: "Ab-09", identifierType: "passport" as const, identifierCountryCode: "GB" },
      { taxId: "AB09", identifierType: "passport" as const, identifierCountryCode: "FR" },
      { taxId: "ab-09", identifierType: "passport" as const, identifierCountryCode: "FR" },
      { taxId: " Ab-09 ", identifierType: "passport" as const, identifierCountryCode: "FR" },
      { taxId: "12345678Z", identifierType: "passport" as const, identifierCountryCode: "FR" },
    ];
    const saved = [];
    for (const [index, identity] of identities.entries()) {
      const id = randomUUID();
      await suite.db.insert(sales).values({
        ...template!,
        id,
        invoiceNumber: 910000 + index,
        workingOrderId: null,
        counterpartyTaxId: identity.taxId,
        counterpartyIdentifierType: identity.identifierType,
        counterpartyIdentifierCountryCode: identity.identifierCountryCode,
        counterpartyCountryCode: "ES",
        counterpartyAddress: " Saved, raw historical address ",
      });
      saved.push({ id, identity });
    }
    const matches = await groups(" a B-0 9 ");
    expect(matches).toHaveLength(5);
    for (const { id, identity } of saved.filter(
      ({ identity }) => identity.taxId.trim().toLowerCase() === "ab-09",
    )) {
      expect(matches).toContainEqual({
        identity,
        sales: [expect.objectContaining({ saleId: id })],
      });
    }
    expect(await groups("Ab-0")).toEqual(matches);
    const domestic = {
      identity: { taxId: "12345678Z" },
      sales: [fixture.sales.j3, fixture.sales.j2, fixture.sales.j1].map((saleId) =>
        expect.objectContaining({ saleId }),
      ),
      receipts: expect.arrayContaining([expect.objectContaining({ email: "jordi@example.test" })]),
    };
    expect(await groups("es 12.345.678-z")).toEqual([domestic]);
    const both = await groups("12345678 z");
    expect(both).toHaveLength(2);
    expect(both).toContainEqual(domestic);
    expect(both).toContainEqual({
      identity: identities[6],
      sales: [expect.objectContaining({ saleId: saved[6]!.id })],
    });

    for (const { id, identity } of saved) {
      expect(await groups(identity.taxId)).toContainEqual({
        identity,
        sales: [
          expect.objectContaining({
            saleId: id,
            ...identity,
            countryCode: "ES",
            address: " Saved, raw historical address ",
          }),
        ],
      });
    }
    expect(await groups("AB09")).toEqual([
      {
        identity: identities[3],
        sales: [expect.objectContaining({ saleId: saved[3]!.id })],
      },
    ]);
  });
});

it("shows a paid collection as paid in Find a customer", async () => {
  const { venue } = fixture;
  const id = await parked(venue, "Small beer");
  const wantedAt = new Date();
  await saveCollection(
    suite.db,
    id,
    { wantedAt, lastOrdersAt: wantedAt, countedAt: wantedAt.toISOString() },
    { name: "Blake", email: "blake@example.org", language: "en" },
  );
  expect((await collect(venue, id, "3.00")).status).toBe(200);
  expect(await groups("blake@example.org")).toMatchObject([
    { sourceId: id, orders: [{ status: "paid" }] },
  ]);
});

it("follows only the guest payment and its original recipient on a staff bill", async () => {
  const { venue } = fixture;
  const db = suite.db;
  const workingOrderId = await parked(venue, "Small beer");
  const [order] = await db.select().from(workingOrders).where(eq(workingOrders.id, workingOrderId));
  const orderNumber = order!.orderNumber;
  const origin = { workingOrderId, source: "customer", deviceId: null } as const;
  const at = "2026-12-22T12:00:00Z";
  const saleId = brandSaleId(randomUUID());
  const [template] = await db.select().from(sales).where(eq(sales.id, fixture.sales.s1));
  await db.insert(sales).values({
    ...template!,
    ...origin,
    id: saleId,
    invoiceNumber: 900005,
    operatorId: null,
    total: 1000,
    issuedAt: at,
  });
  const details = { orderNumber, createdAt: at };
  const guest = "Guest@example.org";
  const lookup = (email: string) => db.withWriteLock(() => findInvoiceCustomers(db, email));
  expect(await lookup(guest)).toEqual([]);
  async function pay(receiptEmail: string) {
    const id = randomUUID();
    await db.insert(billPayments).values({
      ...origin,
      id,
      receiptEmail,
      submissionId: randomUUID(),
      fingerprint: "order",
      kind: "contribution",
      method: "card",
      applied: 1250,
      state: "received",
      receivedAt: at,
    });
    await db.insert(payments).values({
      ...origin,
      createdAt: at,
      billPaymentId: id,
      paymentRef: randomUUID(),
      provider: "sumup",
      nodeId: venue.cfg.nodeId,
      amount: 1000,
      state: "captured",
      saleId,
      settledAt: at,
    });
    return id;
  }
  const id = await pay(guest);
  const other = await pay("another@example.org");
  for (const [billPaymentId, state] of [
    [id, "completed"],
    [id, "failed"],
    [id, "pending"],
    [other, "completed"],
  ] as const) {
    await db.insert(refunds).values({
      billPaymentId,
      ...billRefundFields(db, venue.cfg.nodeId, billPaymentId),
      submissionId: randomUUID(),
      fingerprint: "f",
      appliedAmount: billPaymentId === id ? 100 : 300,
      tipAmount: 25,
      reason: "error",
      authorizedBy: venue.operatorId,
      requestedBy: venue.operatorId,
      source: "device",
      deviceId: venue.device2Id,
      state,
      completedAt: state === "completed" ? at : null,
      failedAt: state === "failed" ? at : null,
    });
  }
  const delivery = { saleId, medium: "email", designation: "original", recipient: guest } as const;
  await settleSale(db, {
    saleId,
    tenders: [
      {
        billPaymentId: id,
        method: "card",
        amount: "10.00",
        tipAmount: "0.00",
        settledAt: new Date(at),
      },
    ],
  });
  await db
    .insert(invoiceDeliveries)
    .values({ ...delivery, generation: 1, requestKey: id, status: "failed" });
  await db.update(billPayments).set({ receiptEmail: null }).where(eq(billPayments.id, id));
  const receipt = {
    saleId,
    invoice: expect.stringMatching(/900005$/),
    issuedAt: at,
    total: "10.00",
    fullInvoice: false,
    status: "failed",
    sentAt: null,
  };
  const expected = {
    identity: { email: guest },
    sales: [],
    receipts: [receipt],
    payments: [{ ...details, saleId, amount: "10.00", state: "captured", refunded: "1.25" }],
  };
  expect(await lookup("uest@EXAMPLE")).toEqual([expected]);
  await saveCollection(
    db,
    workingOrderId,
    { wantedAt: new Date(at), lastOrdersAt: new Date(at), countedAt: at },
    { name: "Riley", email: guest, language: "en" },
  );
  expect(await lookup("Riley")).toEqual([
    {
      ...expected,
      sourceId: workingOrderId,
      identity: { name: "Riley", email: guest },
      orders: [{ orderNumber, status: order!.status, wantedAt: new Date(at).toISOString() }],
    },
  ]);
  expect(await lookup(guest)).toEqual(await lookup("Riley"));
  await db.insert(invoiceDeliveries).values({
    ...delivery,
    generation: 2,
    personId: venue.operatorId,
    requestKey: other,
    recipient: "else@example.org",
    status: "sent",
    completedAt: at,
  });
  expect(await lookup("else@exam")).toEqual([
    {
      identity: { email: "else@example.org" },
      sales: [],
      receipts: [{ ...receipt, status: "sent", sentAt: at }],
    },
  ]);
});

it("reads the index once when continuing a whole email address with an exact match", async () => {
  const { recording, statements } = recordingEveryStatement(suite.db);
  const page = await suite.db.withWriteLock(() =>
    customerPage(recording, "jordi@example.test", Number.MAX_SAFE_INTEGER),
  );
  expect(page.customers).toHaveLength(1);
  expect(statements.filter(({ sql }) => sql.includes("from customer_search f"))).toHaveLength(1);
});

it("groups invoices within each page and continues a name search past 50 customers", async () => {
  const db = suite.db;
  const [template] = await db.select().from(sales).where(eq(sales.id, fixture.sales.j1));
  async function add(index: number, number: number) {
    await db.insert(sales).values({
      ...template!,
      id: randomUUID(),
      workingOrderId: null,
      invoiceNumber: 930000 + index,
      counterpartyLegalName: "Frequent visitor",
      counterpartyTaxId: "VX" + number,
    });
  }
  for (let i = 0; i < 50; i++) await add(i, i);
  await add(50, 0);
  expect(await db.withWriteLock(() => findInvoiceCustomers(db, "Frequent"))).toHaveLength(50);
  await add(51, 50);
  const first = await db.withWriteLock(() => customerPage(db, "Frequent"));
  expect(first!.customers).toHaveLength(50);
  expect(first!.nextPage).toBeGreaterThan(0);
  const last = await db.withWriteLock(() => customerPage(db, "Frequent", first!.nextPage));
  expect(last!.customers).toHaveLength(2);
  expect(last!.nextPage).toBeUndefined();
});

it("links only confirmed advance recipients to the visit, including a reissued invoice", async () => {
  const { db } = suite;
  const { receipt, fullInvoice } = await seedReissuedReceipt(
    fixture.venue,
    await parked(fixture.venue, "Small beer"),
  );
  const s1 = receipt.saleId;
  const createdBy = fixture.venue.operatorId;
  const visit = {
    bookingDate: "2020-05-04",
    bookingTime: "20:30",
    partySize: 3,
    status: "completed" as const,
  };
  await db.insert(bookings).values({
    ...visit,
    id: "dinner",
    contactName: "Morgan",
    contactPhone: "600111222",
    notes: "Private",
    createdBy,
  });
  const recipient = "deposit@example.org";
  const delivery = {
    saleId: s1,
    medium: "email",
    designation: "original",
    personId: createdBy,
  } as const;
  await db.insert(invoiceDeliveries).values([
    {
      ...delivery,
      recipient,
      generation: 1,
      requestKey: randomUUID(),
      status: "sent",
      completedAt: "2020-05-01T10:00:00.000Z",
    },
    {
      ...delivery,
      recipient: "failed@example.org",
      generation: 2,
      requestKey: randomUUID(),
      status: "failed",
    },
  ]);
  const visits = async (email: string) =>
    (await groups(email))!.flatMap((group) => ("bookings" in group ? group.bookings : []));
  expect(await visits(recipient)).toEqual([]);
  await db.insert(bookingAdvances).values({
    bookingId: "dinner",
    advanceSaleId: s1,
    recordedBy: createdBy,
    purpose: "deposit",
    submissionId: randomUUID(),
    fingerprint: "deposit",
  });
  expect(await visits(recipient)).toEqual([visit]);
  expect(await visits("failed@example.org")).toEqual([]);
  const copy = "accounts@example.org";
  await db.insert(invoiceDeliveries).values({
    ...delivery,
    designation: "duplicate",
    recipient: copy,
    generation: 3,
    requestKey: randomUUID(),
    status: "sent",
    completedAt: "2020-05-01T10:00:30.000Z",
  });
  const copied = await groups(copy);
  expect(copied).toMatchObject([{ identity: { email: copy }, receipts: [{ saleId: s1 }] }]);
  expect(await visits(copy)).toEqual([]);
  expect(await visits("example.org")).toEqual([visit]);
  await db.insert(invoiceDeliveries).values({
    ...delivery,
    recipient: "failed@example.org",
    generation: 4,
    madeByRetry: true,
    requestKey: randomUUID(),
    status: "sent",
    completedAt: "2020-05-01T10:00:45.000Z",
  });
  expect(await visits("failed@example.org")).toEqual([visit]);
  expect(await visits(copy)).toEqual([]);
  const invoiceEmail = "reissued@example.org";
  expect(await visits(invoiceEmail)).toEqual([]);
  const invoiceSaleId = fullInvoice.saleId;
  await db.insert(invoiceDeliveries).values({
    ...delivery,
    saleId: invoiceSaleId,
    recipient: invoiceEmail,
    generation: 1,
    requestKey: randomUUID(),
    status: "sent",
    completedAt: "2020-05-01T10:01:00.000Z",
  });
  expect(await visits(invoiceEmail)).toEqual([visit]);
  expect(await visits(recipient)).toEqual([visit]);
});
