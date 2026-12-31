import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { WaitingCustomer } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { TrustedClock } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf, takeContribution } from "./testing/bill-venue.js";
import { ACME, bookedParty } from "./testing/booked-party.js";
import { correctCustomer, repeatRefused } from "./testing/customer-fix.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import {
  letTheTillPrintReceipts,
  refuseSalePrints,
  sentHow,
  takeTheTillsPrinter,
} from "./testing/receipt-printing-till.js";
import { reopenedSettleSteps } from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { balanceOf, billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { readClosingCorrection } from "./refund-receipt-way.js";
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
const booked = (dishes: string[], invoice: "full" | "ticket" = "full", company = ACME) =>
  bookedParty(at, "Set dinner", { dishes, amount: "10.00", invoice, company });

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

/** The box's clock set `minutes` away from the real time, a second later at every look. */
function clockSetBy(minutes: number): TrustedClock {
  const { clock } = venue();
  let looks = 0;
  const now = () => {
    const reading = clock.now();
    const moved = minutes * 60_000 + 1000 * looks++;
    return { ...reading, instant: new Date(reading.instant.getTime() + moved) };
  };
  return { ...clock, now };
}

/** Presses the button that closes the bill; the document the box's answer names. */
async function close(billId: string, receipt?: object, emails = true, clock?: TrustedClock) {
  const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(emails), clock });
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

/** Makes the box refuse to queue the email of a booking's correction, and of no other, until the
 * case ends. */
function refuseBookingCorrectionEmails() {
  venue().db.run(sql`create trigger refuse_booking_email before insert on outgoing_mail
    when exists (select 1 from invoice_deliveries d join sales s on s.id = d.sale_id
      join bill_advances a on a.advance_sale_id = s.corrects_sale_id where d.id = new.subject_id)
    begin select raise(abort, 'refused'); end`);
  onTestFinished(() => {
    venue().db.run(sql`drop trigger refuse_booking_email`);
  });
}

/** Makes the box refuse to write the print of a booking's correction, and of no other sale, until the
 * case ends. */
function refuseBookingCorrectionPrints() {
  venue().db.run(sql`create trigger refuse_booking_print before insert on print_jobs
    when exists (select 1 from sales s join bill_advances a on a.advance_sale_id = s.corrects_sale_id
      where s.id = new.sale_id)
    begin select raise(abort, 'refused'); end`);
  onTestFinished(() => {
    venue().db.run(sql`drop trigger refuse_booking_print`);
  });
}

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

  it.each([
    ["another company: its paper keeps its own way", LIGHTHOUSE, "printed"],
    ["the same company: both papers go to the address", ACME, EVA],
  ])("the bill's own invoice names %s", async (_, company, way) => {
    const { billId, advanceSaleId } = await booked(TEN, "full", company);
    await chooseFullInvoice(venue(), billId);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    const answer = await close(billId, EMAIL);
    const given = correctionOf(advanceSaleId);
    const own = correctionOf(ownSale(billId));
    expect([given.total, own.total]).toEqual([-400, 0]);
    expect({ given: went(given.id), own: went(own.id) }).toEqual({ given: [way], own: [EVA] });
    expect(answer).toEqual({
      saleId: way === EVA ? given.id : own.id,
      fullInvoice: true,
      way: "emailed",
      recipient: EVA,
    });
  });

  it("goes to the address while the same customer waits under a corrected name", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await chooseFullInvoice(venue(), billId);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await wait(billId, HARBOUR, "corrected");
    const answer = await close(billId, EMAIL);
    const given = correctionOf(advanceSaleId);
    const own = correctionOf(ownSale(billId));
    expect({ given: went(given.id), own: went(own.id) }).toEqual({ given: [EVA], own: [EVA] });
    expect(answer).toMatchObject({ saleId: given.id, way: "emailed", recipient: EVA });
  });

  it.each(["full", "ticket"] as const)(
    "%s: names its paper as listed when only that email failed",
    async (invoice) => {
      const { billId, advanceSaleId } = await booked(TEN, invoice);
      await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
      refuseBookingCorrectionEmails();
      const answer = await close(billId, EMAIL);
      const given = correctionOf(advanceSaleId);
      expect(sentHow(venue(), given.id)).toMatchObject({
        deliveries: [{ medium: "email", recipient: EVA, status: "failed" }],
        prints: [],
      });
      expect(went(correctionOf(ownSale(billId)).id)).toEqual([EVA]);
      expect(answer).toEqual({
        saleId: given.id,
        fullInvoice: invoice === "full",
        way: "listed",
      });
    },
  );

  it("names the same paper when asked again after its failed email was printed", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    refuseBookingCorrectionEmails();
    const first = await close(billId, EMAIL);
    const given = correctionOf(advanceSaleId);
    expect(first).toMatchObject({ saleId: given.id, way: "listed" });
    const { app, cookie } = venue();
    const reprint = await send(app, cookie, "POST", `/api/transactions/${given.id}/reprint`, {});
    expect(reprint.status, JSON.stringify(reprint.json)).toBeLessThan(300);
    expect(sentHow(venue(), given.id).prints).toEqual([printerId]);
    expect(await close(billId, EMAIL)).toMatchObject({ saleId: given.id, way: "printed" });
  });

  it.each(["full", "ticket"] as const)(
    "%s: names its paper as listed when only that print failed",
    async (invoice) => {
      const { billId, advanceSaleId } = await booked(TEN, invoice);
      await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
      refuseBookingCorrectionPrints();
      const answer = await close(billId, PRINT);
      const given = correctionOf(advanceSaleId);
      expect(sentHow(venue(), given.id)).toMatchObject({
        deliveries: [{ medium: "receipt", status: "failed" }],
        prints: [],
      });
      expect(went(correctionOf(ownSale(billId)).id)).toEqual(["printed"]);
      expect(answer).toEqual({ saleId: given.id, fullInvoice: invoice === "full", way: "listed" });
    },
  );

  it("names its paper when the clock was set back between the refund and the close", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    const answer = await close(billId, PRINT, true, clockSetBy(-3));
    expect(answer).toMatchObject({ saleId: correctionOf(advanceSaleId).id, way: "printed" });
  });

  it("names its paper after a close with no payment, though the clock moves on during it", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    const closed = await send(
      venue().appWith({ clock: clockSetBy(0) }),
      venue().cookie,
      "POST",
      `/api/working-orders/${billId}/close-reopened`,
      { how: "print", expectedRevision: await billRevisionOf(venue(), billId) },
    );
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(await inTx(venue(), (tx) => readClosingCorrection(tx, billId))).toMatchObject({
      saleId: correctionOf(advanceSaleId).id,
      way: "printed",
    });
  });

  it("names no paper for a later close that filed nothing, reopened with the clock set back", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    const first = await close(billId, PRINT);
    expect(first.saleId).toBe(correctionOf(advanceSaleId).id);
    const before = lastSale();
    const app = venue().appWith({ clock: clockSetBy(-5) });
    expect((await reopenInPlace(venue(), billId, { app })).status).toBe(200);
    expect(await close(billId, PRINT, true, clockSetBy(1))).toBeUndefined();
    expect(lastSale()).toBe(before);
  });

  it("keeps its own way while another customer waits for the bill", async () => {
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

  it("two bookings, the one's paper refused by the printer: names the bill's own", async () => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    const other = await bookedParty(at, "Set dinner", { dishes: ["Side"], amount: "5.00" });
    const booking = await apply(billId, advanceSaleId);
    await apply(billId, other.advanceSaleId);
    await cut(billId, "4.00", [[booking, "4.00"]]);
    refuseSalePrints(venue());
    const answer = await close(billId, EMAIL);
    expect(sentHow(venue(), correctionOf(advanceSaleId).id)).toMatchObject({
      deliveries: [{ medium: "receipt", status: "failed" }],
      prints: [],
    });
    expect(answer).toMatchObject({
      saleId: correctionOf(ownSale(billId)).id,
      way: "emailed",
      recipient: EVA,
    });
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

/** Adds one €6.00 Side to the bill at its table and sends it. */
async function sendSide(billId: string) {
  const { partyId } = venue().db.get<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  )!;
  const side = at.offerFor("Side");
  const of = {
    venue: venue(),
    flan: side,
    patatas: side,
    printer1: printerId,
    printer2: printerId,
  };
  await reopenedSettleSteps(() => of).sendDish(partyId, billId, side);
}

/** Presses Email on the reopened bill's own Close, whose request a repeat of `body` sends again. */
const emailClose = async (billId: string) => {
  const body = {
    how: "email",
    recipient: EVA,
    requestKey: randomUUID(),
    expectedRevision: await billRevisionOf(venue(), billId),
  };
  const app = venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
  const press = () =>
    send(app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, body);
  const closed = await press();
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect(await statusOf(venue(), billId)).toBe("settled");
  return press;
};

describe("Email on the reopened bill's own Close", () => {
  it.each(["full", "ticket"] as const)(
    "%s: sends the booking's paper to the address too, once",
    async (invoice) => {
      const { billId, advanceSaleId } = await booked(TEN, invoice);
      await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
      const again = await emailClose(billId);
      const sent = () => {
        const given = correctionOf(advanceSaleId);
        const own = correctionOf(ownSale(billId));
        return { totals: [given.total, own.total], given: went(given.id), own: went(own.id) };
      };
      expect(sent()).toEqual({ totals: [-400, 0], given: [EVA], own: [EVA] });

      const last = lastSale();
      expect(await again()).toMatchObject({
        status: 409,
        json: { code: "working_order.out_of_date" },
      });
      expect(lastSale()).toBe(last);
      expect(sent()).toEqual({ totals: [-400, 0], given: [EVA], own: [EVA] });
    },
  );

  it("leaves the booking's paper on its own way beside another payer", async () => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    await steps.pay(billId, "cash", "5.00");
    const booking = await apply(billId, advanceSaleId);
    await cut(billId, "4.00", [[booking, "4.00"]]);
    await emailClose(billId);
    expect(correctionOf(advanceSaleId).total).toBe(-400);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
    expect(went(correctionOf(ownSale(billId)).id)).toEqual([EVA]);
  });

  it("sends nothing of another company's booking to the address", async () => {
    const { billId, advanceSaleId } = await booked(TEN, "full", LIGHTHOUSE);
    await chooseFullInvoice(venue(), billId);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await emailClose(billId);
    expect(correctionOf(advanceSaleId).total).toBe(-400);
    expect(went(correctionOf(advanceSaleId).id)).toEqual(["printed"]);
    expect(went(correctionOf(ownSale(billId)).id)).toEqual([EVA]);
  });

  it("leaves the booking's paper on its own way when the bill still owes money", async () => {
    const { billId, advanceSaleId } = await booked(TEN, "full", LIGHTHOUSE);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await sendSide(billId);
    expect((await balanceOf(venue(), billId)).json).toMatchObject({ outstanding: "6.00" });
    await emailClose(billId);
    const given = correctionOf(advanceSaleId);
    const own = correctionOf(ownSale(billId));
    expect([given.total, own.total]).toEqual([-400, 600]);
    expect({ given: went(given.id), own: went(own.id) }).toEqual({
      given: ["printed"],
      own: [EVA],
    });
  });

  it("sends a plain receipt's paper to the address too when the bill still owes money", async () => {
    await takeTheTillsPrinter(venue());
    const { billId, advanceSaleId } = await booked(TEN, "ticket");
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await sendSide(billId);
    expect((await balanceOf(venue(), billId)).json).toMatchObject({ outstanding: "6.00" });
    await emailClose(billId);
    const given = correctionOf(advanceSaleId);
    const own = correctionOf(ownSale(billId));
    expect([given.total, own.total]).toEqual([-400, 600]);
    expect({ given: went(given.id), own: went(own.id) }).toEqual({ given: [EVA], own: [EVA] });
  });

  it("sends the booking's paper to the address when money is owed and the same customer waits under a corrected name", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await chooseFullInvoice(venue(), billId);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await wait(billId, HARBOUR, "corrected");
    await sendSide(billId);
    expect((await balanceOf(venue(), billId)).json).toMatchObject({ outstanding: "6.00" });
    await emailClose(billId);
    const given = correctionOf(advanceSaleId);
    expect(given.total).toBe(-400);
    expect(went(given.id)).toEqual([EVA]);
  });
});

describe("the paper a reopened bill's own screen opens", () => {
  const reopening = async (billId: string) => {
    const { app, cookie } = venue();
    const read = await send(app, cookie, "GET", `/api/working-orders/${billId}/reopening`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    return read.json;
  };
  const opens = async (billId: string) => (await reopening(billId)).receipt;
  const correction = (saleId: string) => ({ saleId, workingOrderId: null });

  it("is the booking's for what went back, also once the bill is reopened and closed unchanged", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    expect(await opens(billId)).toEqual({ saleId: ownSale(billId), workingOrderId: billId });
    await close(billId, PRINT);

    const given = correctionOf(advanceSaleId);
    expect([given.total, correctionOf(ownSale(billId)).total]).toEqual([-400, 0]);
    expect(await reopening(billId)).toMatchObject({
      receipt: correction(given.id),
      correction: { saleId: given.id, way: "printed" },
    });
    const { app, cookie } = venue();
    const receipt = await send(app, cookie, "GET", `/api/transactions/${given.id}/receipt`);
    expect(receipt.json).toMatchObject({ billId });

    expect((await reopenInPlace(venue(), billId)).status).toBe(200);
    expect(await opens(billId)).toEqual(correction(given.id));
    expect((await pressClose(venue(), cookie, billId)).status).toBe(200);
    expect(await opens(billId)).toEqual(correction(given.id));
  });

  it("is the booking's issued again, once the tax agency refused the papers the close filed", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await close(billId, PRINT);
    const refused = correctionOf(advanceSaleId).id;
    const ownRefused = correctionOf(ownSale(billId)).id;
    expect(await opens(billId)).toEqual(correction(refused));
    const again = await repeatRefused(venue(), refused);
    expect(again).not.toBe(refused);
    expect(await opens(billId)).toEqual(correction(again));
    await repeatRefused(venue(), ownRefused);
    expect(await opens(billId)).toEqual(correction(again));
  });

  it("is the booking's, emailed to the address typed, after Email on the bill's own Close", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await emailClose(billId);
    const given = correctionOf(advanceSaleId);
    expect(await reopening(billId)).toMatchObject({
      receipt: correction(given.id),
      correction: { saleId: given.id, way: "emailed", recipient: EVA },
    });
  });

  it("is the booking's, listed, when only its email failed after Email on the bill's own Close", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    refuseBookingCorrectionEmails();
    await emailClose(billId);
    const given = correctionOf(advanceSaleId);
    expect(went(correctionOf(ownSale(billId)).id)).toEqual([EVA]);
    expect(await reopening(billId)).toMatchObject({
      receipt: correction(given.id),
      correction: { saleId: given.id, way: "listed" },
    });
  });

  it("is the bill's own when cash went back beside the booking's money", async () => {
    const { billId, advanceSaleId } = await booked(FIFTEEN);
    const cash = await steps.pay(billId, "cash", "5.00");
    const booking = await apply(billId, advanceSaleId);
    await cut(billId, "8.00", [
      [cash, "5.00"],
      [booking, "3.00"],
    ]);
    await close(billId, PRINT);
    expect(correctionOf(ownSale(billId)).total).toBe(-500);
    expect(await opens(billId)).toEqual(correction(correctionOf(ownSale(billId)).id));
  });

  it("is the bill's own newer correction, not the booking's from an earlier close", async () => {
    const { billId, advanceSaleId } = await booked(TEN);
    await cut(billId, "4.00", [[await apply(billId, advanceSaleId), "4.00"]]);
    await close(billId, PRINT);
    const given = correctionOf(advanceSaleId);
    const first = correctionOf(ownSale(billId)).id;
    expect((await reopenInPlace(venue(), billId)).status).toBe(200);
    const [discount] = (await reopening(billId)).removable as string[];
    const removed = await send(
      venue().app,
      venue().cookie,
      "DELETE",
      `/api/working-orders/${billId}/discounts/${discount!}`,
      {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue(), billId),
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      },
    );
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    await steps.pay(billId, "cash", "4.00");
    expect(await statusOf(venue(), billId)).toBe("settled");
    const newer = venue().db.get<{ id: string; total: number }>(
      sql`select id, total from sales where corrects_sale_id = ${ownSale(billId)} and id <> ${first}`,
    )!;
    expect(newer.total).toBe(400);
    expect(newer.id).not.toBe(given.id);
    expect(await opens(billId)).toEqual(correction(newer.id));
  });

  it("is an ordinary bill's newest paper when its customer was corrected after the close", async () => {
    const { billId } = await booked(TEN);
    await chooseFullInvoice(venue(), billId);
    const cash = await steps.pay(billId, "cash", "10.00");
    await cut(billId, "4.00", [[cash, "4.00"]]);
    await close(billId, PRINT);
    const { address, ...counterparty } = HARBOUR;
    const fixed = await correctCustomer(venue(), ownSale(billId), counterparty, address);
    expect(await opens(billId)).toEqual(correction(fixed));
  });

  it.each([
    ["part", "4.00", -400],
    ["all", "10.00", -1000],
  ])(
    "is an ordinary bill's own correction with %s of its cash given back",
    async (_, off, total) => {
      const { billId } = await booked(TEN);
      const cash = await steps.pay(billId, "cash", "10.00");
      expect(await opens(billId)).toEqual({ saleId: ownSale(billId), workingOrderId: billId });
      await cut(billId, off, [[cash, off]]);
      await close(billId, PRINT);
      const own = correctionOf(ownSale(billId));
      expect(own.total).toBe(total);
      expect(await opens(billId)).toEqual(correction(own.id));
    },
  );
});
