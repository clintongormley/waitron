import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { saleLines, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listAccountantExport } from "./accountant-export.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  chooseFullInvoice,
  pressChange,
} from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import "./errors.js";

// A €120.00 tasting menu to Harbour Foods that took a €30.00 payment on account, made as a plain
// receipt, off: the full invoice comes to €90.00, and Change customer moves it to Lighthouse.
let advanceVenue: AdvanceVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    adminCookie = await inTx(advanceVenue.venue, (tx) => adminTillCookie(tx, advanceVenue.venue));
  },
});

const venue = () => advanceVenue.venue;
const { seated, advance, advanceFacts, advancesOf, cash, restId } = advanceBills(
  () => advanceVenue,
);

/** The tasting menu's bill with `deposit` paid on account on a plain receipt, then set to be
 * invoiced to Harbour Foods. */
async function tastingMenuBill(deposit?: string): Promise<string> {
  const billId = await seated("Tasting menu");
  if (deposit !== undefined) await advance(billId, deposit);
  await chooseFullInvoice(venue(), billId);
  return billId;
}

/** Moves the full invoice `saleId` to Lighthouse; the new invoice's sale. */
async function moved(saleId: string): Promise<string> {
  const answer = await pressChange(
    venue().app,
    adminCookie,
    `/api/transactions/${saleId}/customer-change`,
    { submissionId: randomUUID(), recipient: LIGHTHOUSE },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({ kind: "reissued" });
  return (answer.json as { invoice: { saleId: string } }).invoice.saleId;
}

/** The payments the paper of `saleId` lists, as method, amount and the refunds listed under each,
 * and its total. */
async function paperPayments(saleId: string) {
  const answer = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/transactions/${saleId}/receipt`,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  const paper = answer.json as {
    total: string;
    payments?: { method: string; amount: string; refunds: { amount: string }[] }[];
  };
  return {
    total: paper.total,
    payments: (paper.payments ?? []).map((line) => [
      line.method,
      line.amount,
      line.refunds.map((refund) => refund.amount),
    ]),
  };
}

async function partyOf(billId: string): Promise<{ partyId: string; tabId: string }> {
  const [bill] = await inTx(venue(), (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return { partyId: bill!.partyId!, tabId: billId };
}

/** Prints the bill nobody has paid; its full invoice's sale. */
async function printedUnpaid(billId: string): Promise<string> {
  await fixture.printed(venue(), await partyOf(billId));
  return (await fixture.invoiceOf(venue(), billId)).id;
}

/** The credits filed against `saleId`, as their totals in cents. */
async function creditTotalsOf(saleId: string): Promise<number[]> {
  const rows = await inTx(venue(), (tx) =>
    tx.select({ total: sales.total }).from(sales).where(eq(sales.correctsSaleId, saleId)),
  );
  return rows.map((row) => row.total);
}

/** The lines of `saleId`, in order, with what ties each to a payment on account and the line it
 * reverses. */
function linesOf(saleId: string) {
  return venue()
    .db.select({
      id: saleLines.id,
      correctsLineId: saleLines.correctsLineId,
      lineGross: saleLines.lineGross,
      advanceRole: saleLines.advanceRole,
      deductsSaleId: saleLines.deductsSaleId,
    })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId))
    .orderBy(saleLines.lineNo);
}

/** The lines of the one credit filed against `saleId`, without their own ids. */
async function creditLinesOf(saleId: string) {
  const credits = await inTx(venue(), (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, saleId)),
  );
  expect(credits).toHaveLength(1);
  return (await linesOf(credits[0]!.id)).map(
    ({ correctsLineId, lineGross, advanceRole, deductsSaleId }) => ({
      correctsLineId,
      lineGross,
      advanceRole,
      deductsSaleId,
    }),
  );
}

describe("the paper of a full invoice that took a payment on account off, moved to another customer", () => {
  it("the new invoice lists only the €90.00 paid on the night, not the payment on account it takes off again", async () => {
    const billId = await tastingMenuBill("30.00");
    const paid = await cash(billId, "90.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const saleId = await restId(billId);

    const invoiceSaleId = await moved(saleId);

    expect(await paperPayments(invoiceSaleId)).toEqual({
      total: "90.00",
      payments: [["cash", "90.00", []]],
    });
    expect(await paperPayments(saleId)).toEqual({
      total: "90.00",
      payments: [["cash", "90.00", []]],
    });
  });
});

describe("what staff and the accountant see of a payment on account once the invoice that took it off is moved", () => {
  it("the payment on account's receipt names the new invoice as taking it off, and the workbook marks the moved invoice and the new invoice as taking it off", async () => {
    const billId = await tastingMenuBill("30.00");
    const paid = await cash(billId, "90.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const saleId = await restId(billId);
    const [advanceId] = await advancesOf(billId);

    const invoiceSaleId = await moved(saleId);

    const { invoiceNumber } = await advanceFacts(invoiceSaleId);
    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${advanceId!}/receipt`,
    );
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(read.json.takenOffBy).toMatchObject({ invoiceNumber });

    const exported = await inTx(venue(), (tx) =>
      listAccountantExport(tx, { from: "2000-01-01", to: "2999-12-31" }),
    );
    const byId = new Map(exported.invoices.map((invoice) => [invoice.id, invoice]));
    const advanceNumber = (await advanceFacts(advanceId!)).invoiceNumber;
    for (const taker of [saleId, invoiceSaleId])
      expect(byId.get(taker)?.takesOff, taker).toEqual([advanceNumber]);
    expect(byId.get(advanceId!)?.advance).toEqual({ paidBy: "cash", takenOffBy: invoiceNumber });
    const [link] = venue().db.all<{ creditSaleId: string }>(
      sql`select credit_sale_id as creditSaleId from sale_reissues where original_sale_id = ${saleId}`,
    );
    expect(byId.get(link!.creditSaleId)).toBeDefined();
    expect(byId.get(link!.creditSaleId)).not.toHaveProperty("advance");
    expect(byId.get(link!.creditSaleId)).not.toHaveProperty("takesOff");
  });
});

describe("Reopen bill on a printed full invoice nobody paid, moved to another customer", () => {
  it("credits the new invoice line for line, its payment-on-account line included, when it took a payment on account off", async () => {
    const billId = await tastingMenuBill("30.00");
    const saleId = await printedUnpaid(billId);
    const invoiceSaleId = await moved(saleId);

    const reopened = await fixture.split(venue(), billId, venue().cookie);

    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await creditTotalsOf(invoiceSaleId)).toEqual([-9000]);
    const [advanceId] = await advancesOf(billId);
    const [menu, deduction] = await linesOf(invoiceSaleId);
    expect(deduction).toMatchObject({
      lineGross: -3000,
      advanceRole: "deduction",
      deductsSaleId: advanceId,
    });
    expect(await creditLinesOf(invoiceSaleId)).toEqual([
      { correctsLineId: menu!.id, lineGross: -12000, advanceRole: null, deductsSaleId: null },
      {
        correctsLineId: deduction!.id,
        lineGross: 3000,
        advanceRole: "deduction",
        deductsSaleId: advanceId,
      },
    ]);
  });

  it("control: the same bill not moved reopens", async () => {
    const billId = await tastingMenuBill("30.00");
    const saleId = await printedUnpaid(billId);

    const reopened = await fixture.split(venue(), billId, venue().cookie);

    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await creditTotalsOf(saleId)).toEqual([-9000]);
  });

  it("control: a moved bill with no payment on account reopens", async () => {
    const billId = await tastingMenuBill();
    const saleId = await printedUnpaid(billId);
    const invoiceSaleId = await moved(saleId);

    const reopened = await fixture.split(venue(), billId, venue().cookie);

    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await creditTotalsOf(invoiceSaleId)).toEqual([-12000]);
  });
});

describe("Nothing was served on a printed full invoice nobody paid, moved to another customer", () => {
  /** Prints the bill before anything is served; its full invoice's sale. */
  async function printedUnserved(billId: string): Promise<string> {
    const ticket = await fixture.printBill(venue(), await partyOf(billId), billId, true);
    expect(ticket.status, JSON.stringify(ticket.json)).toBe(200);
    return (await fixture.invoiceOf(venue(), billId)).id;
  }

  const nothingServed = (billId: string) =>
    cancelBillOnTill({ ...venue(), cookie: adminCookie }, billId);

  it("credits the new invoice line for line", async () => {
    const billId = await tastingMenuBill();
    const saleId = await printedUnserved(billId);
    const invoiceSaleId = await moved(saleId);

    const answer = await nothingServed(billId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await creditTotalsOf(invoiceSaleId)).toEqual([-12000]);
    const [menu, ...rest] = await linesOf(invoiceSaleId);
    expect(rest).toEqual([]);
    expect(await creditLinesOf(invoiceSaleId)).toEqual([
      { correctsLineId: menu!.id, lineGross: -12000, advanceRole: null, deductsSaleId: null },
    ]);
  });

  it("is refused before any credit while the bill holds a payment on account, and files nothing", async () => {
    const billId = await tastingMenuBill("30.00");
    const saleId = await printedUnserved(billId);
    const invoiceSaleId = await moved(saleId);

    const answer = await nothingServed(billId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toMatchObject({ code: "bill.payments_received" });
    expect(answer.view?.ending).toBe("cancel");
    expect(await creditTotalsOf(invoiceSaleId)).toEqual([]);
  });
});
