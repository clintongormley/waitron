import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { invoiceSeries, sales, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { correctCustomer, replaceRefused } from "./testing/customer-fix.js";
import { CUSTOMER_TAX_ID, fullInvoice } from "./testing/full-invoice-give-back.js";
import { buildCustomerSearch } from "./customer-search-index.js";
import { findInvoiceCustomers } from "./invoice-customer-data.js";
import { readOrderDetail } from "./orders-detail.js";
import "./errors.js";

// The readers that answer whom a full invoice is to now, after its customer's details are
// corrected. Its own venue: `invoice-lookup-api.test.ts` adds full series the till's issuing would
// trip on, and `orders-detail.ts` has no suite of its own.
let venue: BillVenue;
const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await buildCustomerSearch(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
  },
});

async function lookup(q: string) {
  const answer = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/invoices/lookup?q=${encodeURIComponent(q)}`,
  );
  expect(answer.status).toBe(200);
  return (answer.json as { invoices: { invoiceNumber: string; customerName: string }[] }).invoices;
}

const renamed = (legalName: string) =>
  ({ taxId: CUSTOMER_TAX_ID, legalName, countryCode: "ES" }) as const;

async function numberOf(saleId: string): Promise<string> {
  const [row] = await suite.db
    .select({ code: invoiceSeries.code, number: sales.invoiceNumber })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, saleId));
  return `${row!.code}/${row!.number}`;
}

describe("invoice lookup after a full invoice's customer details are corrected", () => {
  it("names the customer as the correction left them, and finds the invoice by that name", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    const untouched = await fullInvoice(venue, { cash: "37.00" });
    await correctCustomer(
      venue,
      saleId,
      { taxId: CUSTOMER_TAX_ID, legalName: "Quayside Provisions SL", countryCode: "ES" },
      "4 Quay Street, 28013 Madrid, Madrid",
    );
    const fixed = await numberOf(saleId);
    const other = await numberOf(untouched.saleId);

    expect((await lookup(fixed)).map((row) => row.customerName)).toEqual([
      "Quayside Provisions SL",
    ]);
    expect((await lookup("quayside")).map((row) => row.invoiceNumber)).toEqual([fixed]);
    expect((await lookup("harbour foods")).map((row) => row.invoiceNumber)).toEqual([other]);
    expect((await lookup(other)).map((row) => row.customerName)).toEqual(["Harbour Foods"]);
  });
});

describe("invoice lookup after a replaced full invoice's customer details are corrected", () => {
  it("names the customer as the newest fix of the replacement left them, and finds the invoice by that name", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    await replaceRefused(venue, saleId);
    const number = await numberOf(saleId);
    const rowOf = async (q: string) =>
      (await lookup(q)).find((row) => row.invoiceNumber === number)?.customerName;

    await correctCustomer(venue, saleId, renamed("Quayside SL"), "4 Quay Street, 28013 Madrid");

    expect(await rowOf(number)).toBe("Quayside SL");
    expect(await rowOf("quayside sl")).toBe("Quayside SL");
    expect(await rowOf("harbour foods")).toBeUndefined();

    await correctCustomer(venue, saleId, renamed("Pier Traders SL"), "6 Pier Road, 28013 Madrid");

    expect(await rowOf(number)).toBe("Pier Traders SL");
    expect(await rowOf("pier traders")).toBe("Pier Traders SL");
    expect(await rowOf("quayside sl")).toBeUndefined();
  });
});

describe("an order's detail after its full invoice's customer details are corrected", () => {
  const recipientOf = async (billId: string) => {
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, billId, "all", false));
    return detail.invoices.find((invoice) => invoice.kind === "invoice")?.recipient;
  };

  it("shows the customer and address as the correction left them; an uncorrected one, its own", async () => {
    const fixed = await fullInvoice(venue, { cash: "37.00" });
    const untouched = await fullInvoice(venue, { cash: "37.00" });
    await correctCustomer(
      venue,
      fixed.saleId,
      { taxId: CUSTOMER_TAX_ID, legalName: "Quayside Provisions SL", countryCode: "ES" },
      "4 Quay Street, 28013 Madrid, Madrid",
    );

    expect(await recipientOf(fixed.billId)).toEqual({
      taxId: CUSTOMER_TAX_ID,
      legalName: "Quayside Provisions SL",
      countryCode: "ES",
      address: "4 Quay Street, 28013 Madrid, Madrid",
    });
    expect(await recipientOf(untouched.billId)).toEqual({
      taxId: CUSTOMER_TAX_ID,
      legalName: "Harbour Foods",
      countryCode: "ES",
      address: "2 Main Street, 28013 Madrid, Madrid",
    });
  });
});

describe("an order's detail after a replaced full invoice's customer details are corrected", () => {
  const recipientOf = async (billId: string) => {
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, billId, "all", false));
    return detail.invoices.find((invoice) => invoice.kind === "invoice")?.recipient;
  };

  it("shows the customer and address as the newest fix of the replacement left them", async () => {
    const { billId, saleId } = await fullInvoice(venue, { cash: "37.00" });
    await replaceRefused(venue, saleId);

    await correctCustomer(venue, saleId, renamed("Quayside SL"), "4 Quay Street, 28013 Madrid");

    expect(await recipientOf(billId)).toEqual({
      taxId: CUSTOMER_TAX_ID,
      legalName: "Quayside SL",
      countryCode: "ES",
      address: "4 Quay Street, 28013 Madrid",
    });

    await correctCustomer(venue, saleId, renamed("Pier Traders SL"), "6 Pier Road, 28013 Madrid");

    expect(await recipientOf(billId)).toEqual({
      taxId: CUSTOMER_TAX_ID,
      legalName: "Pier Traders SL",
      countryCode: "ES",
      address: "6 Pier Road, 28013 Madrid",
    });
  });
});

describe("a customer's invoice data after their details are corrected on a full invoice", () => {
  it("lists the invoice as issued and the correction carrying the corrected details", async () => {
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    const fixId = await correctCustomer(
      venue,
      saleId,
      { taxId: CUSTOMER_TAX_ID, legalName: "Quayside Provisions SL", countryCode: "ES" },
      "4 Quay Street, 28013 Madrid, Madrid",
    );

    const groups = await inTx(venue, (tx) => findInvoiceCustomers(tx, "Quayside Provisions"));
    expect(groups?.map((group) => group.identity)).toEqual([{ taxId: CUSTOMER_TAX_ID }]);
    const byNumber = await inTx(venue, (tx) => findInvoiceCustomers(tx, CUSTOMER_TAX_ID));
    expect(byNumber).toEqual(groups);
    const found = groups![0]!.sales;

    expect(found.find((row) => row.saleId === saleId)).toMatchObject({
      name: "Harbour Foods",
      address: "2 Main Street, 28013 Madrid, Madrid",
    });
    expect(found.find((row) => row.saleId === fixId)).toMatchObject({
      name: "Quayside Provisions SL",
      address: "4 Quay Street, 28013 Madrid, Madrid",
      total: "0.00",
    });
  });
});
