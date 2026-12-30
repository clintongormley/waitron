import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { WaitingCustomer } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf, takeContribution } from "./testing/bill-venue.js";
import { ACME, bookedParty } from "./testing/booked-party.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import { letTheTillPrintReceipts, sentHow } from "./testing/receipt-printing-till.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { storeWaitingCustomer } from "./waiting-customer.js";
import "./errors.js";

let at: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionAdvanceVenue(db);
  },
});
const venue = () => at.venue;
const steps = settledBillSteps(venue);

const EVA = "eva@example.com";
const EMAIL = { medium: "email", recipient: EVA };
const PRINT = { medium: "print" };
const HARBOUR = {
  legalName: "Harbour Foods International",
  taxId: ACME.taxId,
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};

let printerId: string;
beforeEach(async () => {
  await inTx(venue(), (tx) => setReceiptContact(tx, "venue@example.test"));
  onTestFinished(() => inTx(venue(), (tx) => setReceiptContact(tx)));
  printerId = (await letTheTillPrintReceipts(venue())).id;
});

/** €10.00 and €15.00 of dishes. */
const TEN = ["Side", "Snack"];
const FIFTEEN = ["Salad", "Snack"];

/** An open bill of `dishes`, for a booking that paid €10.00. */
const booked = (dishes: string[], invoice: "full" | "ticket" = "full") =>
  bookedParty(at, "Set dinner", { dishes, amount: "10.00", invoice });

/** Puts a booking's payment on the bill; the payment's id. */
async function apply(billId: string, advanceSaleId: string): Promise<string> {
  const applied = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/booking-payments`,
    { submissionId: randomUUID(), advanceSaleId },
  );
  expect(applied.status, JSON.stringify(applied.json)).toBe(200);
  return venue().db.get<{ id: string }>(
    sql`select bill_payment_id as id from bill_advances where advance_sale_id = ${advanceSaleId}`,
  )!.id;
}

/** Closes the paid bill, reopens it, takes `off` it and gives back each of `refunds`, which files
 * nothing. */
async function cut(billId: string, off: string, refunds: [paymentId: string, amount: string][]) {
  if ((await statusOf(venue(), billId)) !== "settled")
    expect((await pressClose(venue(), venue().cookie, billId)).status).toBe(200);
  expect((await reopenInPlace(venue(), billId)).status).toBe(200);
  expect((await steps.billDiscount(billId, off)).status).toBe(200);
  const before = lastSale();
  for (const [paymentId, amount] of refunds) {
    const refunded = await steps.refund(billId, paymentId, amount, { overpaid: true });
    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
  }
  expect(lastSale()).toBe(before);
}

const lastSale = () =>
  venue().db.get<{ id: string }>(sql`select id from sales order by rowid desc limit 1`)!.id;

/** Presses the button that closes the bill; the document the box's answer names. */
async function close(billId: string, receipt?: object, emails = true) {
  const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(emails) });
  const closed = await pressClose({ db: venue().db, app }, venue().cookie, billId, { receipt });
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect(await statusOf(venue(), billId)).toBe("settled");
  return (closed.json as unknown as { correction: { saleId: string } }).correction;
}

/** The one correction of the receipt `saleId`. */
function correctionOf(saleId: string) {
  const found = venue().db.all<{ id: string; total: number; restated: number | null }>(
    sql`select id, total, restated_total as restated from sales where corrects_sale_id = ${saleId}`,
  );
  expect(found).toHaveLength(1);
  return found[0]!;
}

const ownSale = (billId: string) =>
  venue().db.get<{ id: string }>(sql`select id from sales where working_order_id = ${billId}`)!.id;

/** How a document went: the address it was emailed to, or "printed" on this till. */
function went(saleId: string): string[] {
  const { deliveries, prints } = sentHow(venue(), saleId);
  const emails = (deliveries as { medium: string; recipient: string }[]).filter(
    ({ medium }) => medium === "email",
  );
  return [
    ...emails.map(({ recipient }) => recipient),
    ...prints.map((id) => (id === printerId ? "printed" : id)),
  ];
}

const wait = (billId: string, customer: WaitingCustomer["customer"], files: "new" | "corrected") =>
  inTx(venue(), (tx) =>
    storeWaitingCustomer(tx, billId, {
      invoiceSaleId: brandSaleId(ownSale(billId)),
      customer,
      askedBy: venue().operatorId,
      approvedBy: venue().adminId,
      delivery:
        files === "new"
          ? { by: "full_invoice", way: { medium: "receipt" } }
          : { by: "customer_change", way: { medium: "print", printerId } },
      files,
    }),
  );

describe("a booking's payment that alone paid the bill", () => {
  it.each([
    ["full", EMAIL, EVA],
    ["ticket", EMAIL, EVA],
    ["full", PRINT, "printed"],
    ["ticket", PRINT, "printed"],
    ["full", undefined, "printed"],
    ["ticket", undefined, "printed"],
  ] as const)(
    "%s, %j: both papers go so, and the answer names the one for what went back",
    async (invoice, receipt, way) => {
      const { billId, advanceSaleId } = await booked(TEN, invoice);
      await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
      const answer = await close(billId, receipt);

      const given = correctionOf(advanceSaleId);
      const own = correctionOf(ownSale(billId));
      expect([given.total, given.restated]).toEqual([-400, 600]);
      expect(own.total).toBe(0);
      expect({ given: went(given.id), own: went(own.id) }).toEqual({ given: [way], own: [way] });
      expect(answer).toEqual({
        saleId: given.id,
        fullInvoice: invoice === "full",
        ...(way === "printed" ? { way } : { way: "emailed", recipient: EVA }),
      });
    },
  );

  it("prints both papers when Email is pressed and the box cannot email", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    const answer = await close(billId, EMAIL, false);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
    expect(went(correctionOf(ownSale(billId)).id)).toEqual(["printed"]);
    expect(answer).toMatchObject({ way: "printed" });
  });

  it("keeps its own way while a customer waits for the bill", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await wait(billId, LIGHTHOUSE, "new");
    await close(billId, EMAIL);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
  });
});

describe("with another payer, each booking's paper keeps its own way", () => {
  it.each([
    ["both given back", "3.00", "1.00"],
    ["one given back", "4.00", undefined],
  ])("two bookings, %s", async (_, fromAcme, fromOther) => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    const other = await bookedParty(at, "Set dinner", {
      dishes: ["Side"],
      amount: "5.00",
      company: LIGHTHOUSE,
    });
    const acme = await apply(billId, advanceSaleId);
    const second = await apply(billId, other.advanceSaleId);
    await cut(billId, "4.00", [
      [acme, fromAcme],
      ...(fromOther === undefined ? [] : [[second, fromOther] as [string, string]]),
    ]);
    const answer = await close(billId, EMAIL);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
    if (fromOther !== undefined)
      expect(went(correctionOf(other.advanceSaleId).id)).toEqual(["printed"]);
    // The bill's own went as asked, so the till has nothing to say of the email.
    expect(answer).toMatchObject({
      saleId: correctionOf(ownSale(billId)).id,
      way: "emailed",
      recipient: EVA,
    });
  });

  it("two bookings printed: names the larger", async () => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    const other = await bookedParty(at, "Set dinner", { dishes: ["Side"], amount: "5.00" });
    const first = await apply(billId, advanceSaleId);
    const second = await apply(billId, other.advanceSaleId);
    await cut(billId, "4.00", [
      [second, "1.00"],
      [first, "3.00"],
    ]);
    const answer = await close(billId, PRINT);
    expect(answer).toMatchObject({ saleId: correctionOf(advanceSaleId).id, way: "printed" });
  });

  it.each([
    [EMAIL, { way: "emailed", recipient: EVA }],
    [PRINT, { way: "printed" }],
  ])("a guest's cash, %j: names the bill's own, for the cash given back", async (receipt, way) => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    const cash = await steps.pay(billId, "cash", "5.00");
    const booking = await apply(billId, advanceSaleId);
    await cut(billId, "8.00", [
      [cash, "5.00"],
      [booking, "3.00"],
    ]);
    const answer = await close(billId, receipt);
    expect(correctionOf(advanceSaleId).total).toBe(-300);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
    const own = correctionOf(ownSale(billId));
    expect(own.total).toBe(-500);
    expect(answer).toMatchObject({ saleId: own.id, ...way });
  });

  it.each(["booking", "guest"])(
    "a guest's payment with its own receipt, given back from the %s's",
    async (from) => {
      const { billId, advanceSaleId } = await booked(FIFTEEN);
      const guest = await takeContribution(venue(), billId, "5.00", { ownReceipt: true });
      const guestSale = venue().db.get<{ id: string }>(
        sql`select advance_sale_id as id from bill_advances where bill_payment_id = ${guest}`,
      )!.id;
      const booking = await apply(billId, advanceSaleId);
      await cut(billId, "4.00", [[from === "booking" ? booking : guest, "4.00"]]);
      const answer = await close(billId, EMAIL);
      const given = correctionOf(from === "booking" ? advanceSaleId : guestSale);
      expect(given.total).toBe(-400);
      expect(went(given.id)).toEqual(["printed"]);
      expect(answer).toMatchObject({ way: "emailed", recipient: EVA });
    },
  );

  it("a waiting customer: names their new invoice", async () => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    await steps.pay(billId, "cash", "5.00");
    const booking = await apply(billId, advanceSaleId);
    await cut(billId, "3.00", [[booking, "3.00"]]);
    await wait(billId, LIGHTHOUSE, "new");
    const answer = await close(billId, EMAIL);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
    expect(answer).toMatchObject({
      saleId: lastSale(),
      files: "new",
      fullInvoice: true,
      way: "emailed",
      recipient: EVA,
    });
  });

  it("a fixed name: names the bill's invoice, whose correction is for 0.00 and stands at 5.00", async () => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    await chooseFullInvoice(venue(), billId);
    await steps.pay(billId, "cash", "5.00");
    const booking = await apply(billId, advanceSaleId);
    await cut(billId, "3.00", [[booking, "3.00"]]);
    await wait(billId, HARBOUR, "corrected");
    const answer = await close(billId, PRINT);
    const [own] = venue().db.all<{ total: number; restated: number }>(
      sql`select total, restated_total as restated from sales where id = ${answer.saleId}`,
    );
    expect(own).toEqual({ total: 0, restated: 500 });
    expect(correctionOf(advanceSaleId).total).toBe(-300);
    expect(answer.saleId).not.toBe(correctionOf(advanceSaleId).id);
  });
});
