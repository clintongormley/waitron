import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  adjustments,
  billDiscounts,
  taxpayer,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { inTx, seatedWith, send, type BillVenue } from "./testing/bill-venue.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

let v: ReopenedSettleVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
    await inTx(v.venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" }),
    );
  },
});

const venue = () => v.venue;
const { pay, discountDish, reopenedWithDiscount, closeReopenedByPrint } = settledBillSteps(venue);
const { ok, ownSale, email } = reopenedSettleSteps(() => v);

const KNOWN = "known@example.test";
const emailing = (more: Parameters<BillVenue["appWith"]>[0] = {}) =>
  venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true), ...more });

/** A €30.00 bill paid in cash, its receipt emailed to the known address; its id. */
async function emailedBill(fullInvoice = false): Promise<string> {
  const { tabId } = await seatedWith(venue(), "Octopus", "Croquettes");
  if (fullInvoice) await chooseFullInvoice(venue(), tabId);
  await pay(tabId, "cash", "30.00");
  await email(await ownSale(tabId), KNOWN);
  return tabId;
}

/** {@link emailedBill}, reopened and €9.50 overpaid; its id. */
async function overpaidBill(fullInvoice = false): Promise<string> {
  const billId = await emailedBill(fullInvoice);
  await reopenedWithDiscount(billId);
  return billId;
}

const options = (billId: string, { app = emailing(), cookie = venue().cookie } = {}) =>
  send(app, cookie, "GET", `/api/invoice-delivery-options?orderId=${billId}`);

/** What the till is told about the correction due on the bill. */
async function correctionDue(billId: string, asked?: Parameters<typeof options>[1]) {
  const answer = await options(billId, asked);
  ok(answer);
  return answer.json.correctionDue;
}

/** The till that may not print receipts takes no payment either until the test ends. */
function cashTillTakesNoPayment() {
  const { capabilities } = venue().db.get<{ capabilities: string }>(
    sql`select capabilities from device_profiles where name = 'Cash till'`,
  )!;
  expect(capabilities).not.toContain("print-receipt");
  const set = (value: string) =>
    venue().db.run(
      sql`update device_profiles set capabilities = ${value} where name = 'Cash till'`,
    );
  set(JSON.stringify(["take-orders"]));
  onTestFinished(() => void set(capabilities));
}

/** The bill's stored rows that pricing it for a correction can write. */
const storedRows = (billId: string) =>
  inTx(venue(), async (tx) => ({
    bill: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId)),
    held: await tx.select().from(billDiscounts).where(eq(billDiscounts.workingOrderId, billId)),
    given: await tx.select().from(adjustments).where(eq(adjustments.workingOrderId, billId)),
  }));

describe("the correction due on a reopened bill, in the invoice delivery options", () => {
  it("names the address the box would email it to, leaving the bill's rows as they were", async () => {
    const billId = await overpaidBill();
    const before = await storedRows(billId);

    expect(await correctionDue(billId)).toEqual({ fullInvoice: false, emailedTo: KNOWN });

    expect(await storedRows(billId)).toEqual(before);
  });

  it("names no address when the last document was printed", async () => {
    const billId = await overpaidBill();
    await closeReopenedByPrint(billId);
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Croquettes", "2.00"));

    expect(await correctionDue(billId)).toEqual({ fullInvoice: false });
  });

  it("names no address when the box cannot email", async () => {
    expect(await correctionDue(await overpaidBill(), { app: venue().app })).toEqual({
      fullInvoice: false,
    });
  });

  it("is absent for a bill closed overpaid, and once it is reopened unchanged", async () => {
    const billId = await overpaidBill();
    await closeReopenedByPrint(billId);

    expect(await correctionDue(billId)).toBeUndefined();
    ok(await reopenInPlace(venue(), billId));
    expect(await correctionDue(billId)).toBeUndefined();
  });

  it("is absent for a printed bill reopened before it was paid", async () => {
    const { tabId } = await printed(venue(), await seatedWith(venue(), "Octopus", "Croquettes"));
    await reopenedWithDiscount(tabId);

    expect(await correctionDue(tabId)).toBeUndefined();
  });

  it("is due on a bill with no dish left", async () => {
    const billId = await emailedBill();
    ok(await reopenInPlace(venue(), billId));
    const { tabId: other } = await seatedWith(venue(), "Octopus");
    // Written directly: the till's moves refuse to empty a bill that still holds its payment.
    venue().db.run(sql`update working_order_lines
      set working_order_id = ${other}, line_no = line_no + 100 where working_order_id = ${billId}`);
    expect((await storedRows(billId)).lines).toEqual([]);

    expect(await correctionDue(billId)).toEqual({ fullInvoice: false, emailedTo: KNOWN });
  });

  it("says when it corrects a full invoice", async () => {
    expect(await correctionDue(await overpaidBill(true))).toEqual({
      fullInvoice: true,
      emailedTo: KNOWN,
    });
  });

  it("names the address to a till that may not print but takes payments, and not to one that may do neither", async () => {
    const billId = await overpaidBill();
    const asked = { cookie: venue().cookieNoCard };

    expect(await correctionDue(billId, asked)).toEqual({ fullInvoice: false, emailedTo: KNOWN });
    cashTillTakesNoPayment();
    expect(await correctionDue(billId, asked)).toEqual({ fullInvoice: false });
  });

  it("names no address to a request that does not prove its device", async () => {
    const billId = await overpaidBill();
    const [session] = venue().cookie.split("; ");

    expect(await correctionDue(billId, { cookie: session! })).toEqual({ fullInvoice: false });
  });

  it("is left out when working it out is refused, and any other failure surfaces", async () => {
    const billId = await overpaidBill();
    const failing = (error: Error) =>
      emailing({
        backend: Object.create(venue().backend, {
          assertRecordableAt: {
            value: () => {
              throw error;
            },
          },
        }) as BillVenue["backend"],
      });

    const { correctionDue: due, ...rest } = (await options(billId)).json;
    expect(due).toBeDefined();
    const refused = await options(billId, {
      app: failing(new AppError("sale.correction_unsupported", { saleId: billId })),
    });

    ok(refused);
    expect(refused.json).toEqual(rest);
    expect((await options(billId, { app: failing(new Error("broken")) })).status).toBe(500);
  });
});
