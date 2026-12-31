import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { receiptLabelsFor } from "@waitron/country-packs";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import {
  bookingPaymentWaitsAtParty,
  readWaitingBookingPayments,
} from "./booking-advance-waiting.js";
import { bookings, BOOKINGS_CUSTOMERS, BOOKINGS_PAYMENTS } from "@waitron/bookings";
import { saleLines, sales, tenders, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { saleId as brandSaleId } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { advancesTakenOff } from "./advance-taken-off.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { recipientColumns } from "./working-order-invoice.js";
import { currentDocuments } from "./booking-advance-left.js";
import type { GiveBackRequest } from "./give-back-plan.js";
import { formatMoney } from "./receipt-money.js";
import { advanceBills, printed, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf } from "./testing/bill-venue.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import {
  bookedParty,
  issueBookingPayment,
  provisionBookingVenue,
  venueToday,
} from "./testing/booked-party.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { adminSessionOf, fileCorrectiveOf, openCorrection } from "./testing/invoice-correction.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import "./errors.js";

// Pay's list of booking payments waiting to be taken off, as the bill balance carries it: worked
// example E1's €1,000.00 payment for a booking of 40, read by its current document.
let at: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
  },
});

const venue = () => at.venue;
const supervisor = () => ({ personId: venue().adminId, pin: "1234" });
const { seated, advance, advanceFacts, caption, correctivesAgainst, readTicket } = advanceBills(
  () => at,
);

interface WaitingView {
  saleId: string;
  invoiceNumber: string;
  payer: string;
  bookingDate: string;
  partySize: number;
  left: string;
  atThisTable: boolean;
  kind: "ticket" | "full";
}

/** The bill balance the till reads, as Pay does. */
async function balanceOf(billId: string) {
  const balance = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  expect(balance.status, JSON.stringify(balance.json)).toBe(200);
  return balance.json as Record<string, unknown> & { bookingPaymentsWaiting: WaitingView[] };
}

async function waitingOn(billId: string): Promise<WaitingView[]> {
  return (await balanceOf(billId)).bookingPaymentsWaiting;
}

function takeOff(billId: string, advanceSaleId: string) {
  return send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${billId}/booking-payments`,
    {
      submissionId: randomUUID(),
      advanceSaleId,
    },
  );
}

function payByCard(billId: string, amount: string) {
  return send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "card",
    entry: "manual",
    applied: amount,
    tip: "0.00",
  });
}

async function madeFullInvoice(saleId: string) {
  const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
  return makeFullInvoice(venue().app, cookie, saleId);
}

async function invoiceOf(billId: string): Promise<string> {
  const [sale] = await inTx(venue(), (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!.id;
}

function written() {
  return venue().db.get<Record<string, number>>(sql`select
    (select count(*) from bill_payments) as payments,
    (select count(*) from bill_advances) as advances,
    (select count(*) from refunds) as refunds,
    (select count(*) from invoice_corrections) as corrections,
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records`);
}

/** The party's bills as the till's table screen reads them. */
async function billsOf(billId: string) {
  const [bill] = await inTx(venue(), (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  const read = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/parties/${bill!.partyId}/bills`,
  );
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return read.json as unknown as {
    workingOrderId: string;
    status: string;
    bookingPaymentWaiting?: true;
  }[];
}

describe("Booking payments waiting on the bill balance", () => {
  it("says Other on the printed ticket and emailed attachment of a booking's payment taken outside Waitron", async () => {
    const { advanceSaleId } = await bookedParty(at, "Set dinner", { invoice: "ticket" });
    const ticket = await readTicket(advanceSaleId);
    const document = await inTx(venue(), (tx) =>
      readReceiptEmailDocument(venue().backend, tx, venue().cfg, advanceSaleId),
    );
    const page = layoutA4Invoice(document).flatMap(({ elements }) =>
      elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
    );
    const labels = receiptLabelsFor("es-ES");
    for (const lines of [printed(ticket), page]) {
      expect.soft(lines.join(" ")).not.toContain(labels.card);
      expect.soft(lines.join(" ")).toContain(labels.otherPayment);
    }
  });

  /** What the sale's paper and its emailed attachment say, in `locale`. */
  async function papersOf(saleId: string, locale = "es-ES", duplicate = false) {
    const document = await inTx(venue(), (tx) =>
      readReceiptEmailDocument(venue().backend, tx, venue().cfg, saleId),
    );
    const page = layoutA4Invoice({ ...document, invoiceLocale: locale }).flatMap(({ elements }) =>
      elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
    );
    const paper = printed({ ...(await readTicket(saleId)), locale }, duplicate);
    return [paper, page].map((lines) => lines.join(" ").replace(/\s+/g, " "));
  }
  const drawerId = async () => (await inTx(venue(), readRefundDrawers))[0]!.id;
  const amountOf = (label: string, amount: string, locale = "es-ES") =>
    `${label} ${formatMoney(amount, locale)}`.replace(/\s+/g, " ");

  it.each(["ticket", "full"] as const)(
    "says Cash with the amount on the %s of a booking's payment put in a drawer, in each receipt language",
    async (invoice) => {
      const { advanceSaleId } = await bookedParty(at, "Set dinner", {
        invoice,
        amount: "40.00",
        place: await drawerId(),
      });
      for (const locale of ["es-ES", "en-GB", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"]) {
        const { cash, change, otherPayment } = receiptLabelsFor(locale);
        for (const text of await papersOf(advanceSaleId, locale)) {
          expect.soft(text).toContain(amountOf(cash, "40.00", locale));
          expect.soft(text).not.toMatch(new RegExp(`(^| )(${otherPayment}|${change})( |$)`));
        }
      }
    },
  );

  it("says Cash when printed again after a part refund, and with what is left once made a full invoice", async () => {
    const { advanceSaleId } = await bookedParty(at, "Set dinner", {
      invoice: "ticket",
      amount: "10.00",
      place: await drawerId(),
    });
    const correctiveId = await fileCorrectiveOf(
      venue(),
      brandSaleId(advanceSaleId),
      "3.00",
      await adminSessionOf(venue()),
    );
    const { cash, otherPayment } = receiptLabelsFor("es-ES");

    for (const text of await papersOf(advanceSaleId, "es-ES", true))
      expect.soft(text).toContain(amountOf(cash, "10.00"));
    const { invoiceSaleId } = await madeFullInvoice(advanceSaleId);
    for (const text of await papersOf(invoiceSaleId))
      expect.soft(text).toContain(amountOf(cash, "7.00"));
    for (const text of await papersOf(correctiveId)) {
      expect.soft(text).not.toContain(cash);
      expect.soft(text).not.toContain(otherPayment);
    }
  });

  it("says Cash on the full invoice a receipt is made into; the meal's receipt names the payment taken off, not Cash", async () => {
    const party = await bookedParty(at, "Set dinner", {
      invoice: "ticket",
      place: await drawerId(),
    });
    const { creditSaleId, invoiceSaleId } = await madeFullInvoice(party.advanceSaleId);
    const { cash } = receiptLabelsFor("es-ES");

    for (const text of await papersOf(invoiceSaleId))
      expect.soft(text).toContain(amountOf(cash, "1000.00"));
    for (const text of await papersOf(creditSaleId)) expect.soft(text).not.toContain(cash);
    expect((await takeOff(party.billId, party.advanceSaleId)).status).toBe(200);
    expect((await payByCard(party.billId, "400.00")).status).toBe(200);
    const words = await caption(invoiceSaleId);
    for (const text of await papersOf(await invoiceOf(party.billId))) {
      expect.soft(text).toContain(words);
      expect.soft(text).not.toContain(cash);
    }
  });

  it("a till advance made a full invoice is never listed; a booking ticket made a full invoice is listed once, by the full invoice's number, and the rest's invoice names it", async () => {
    const tillBill = await seated("Group menu");
    const tillAdvance = await advance(tillBill, "20.00");
    const tillReissue = await madeFullInvoice(tillAdvance);
    const party = await bookedParty(at, "Set dinner", {
      invoice: "ticket",
      contactName: "Marta Ruiz",
    });
    const ticketNumber = (await advanceFacts(party.advanceSaleId)).invoiceNumber;
    expect((await waitingOn(party.billId))[0]).toMatchObject({
      saleId: party.advanceSaleId,
      invoiceNumber: ticketNumber,
      payer: "Marta Ruiz",
      kind: "ticket",
    });

    const reissue = await madeFullInvoice(party.advanceSaleId);

    const listed = await waitingOn(party.billId);
    const ids = listed.map((payment) => payment.saleId);
    for (const id of [tillAdvance, tillReissue.creditSaleId, tillReissue.invoiceSaleId])
      expect(ids).not.toContain(id);
    expect(ids).not.toContain(reissue.creditSaleId);
    expect(ids).not.toContain(reissue.invoiceSaleId);
    expect(listed.filter((payment) => payment.saleId === party.advanceSaleId)).toEqual([
      {
        saleId: party.advanceSaleId,
        invoiceNumber: (await advanceFacts(reissue.invoiceSaleId)).invoiceNumber,
        payer: "Acme SL",
        bookingDate: expect.any(String) as string,
        partySize: 40,
        left: "1000.00",
        atThisTable: true,
        kind: "full",
      },
    ]);
    expect((await takeOff(party.billId, party.advanceSaleId)).status).toBe(200);
    expect((await payByCard(party.billId, "400.00")).status).toBe(200);
    const lines = printed(await readTicket(await invoiceOf(party.billId)));
    expect(lines.some((line) => line.includes(ticketNumber))).toBe(false);
    const words = await caption(reissue.invoiceSaleId);
    expect(lines.filter((line) => line.includes(words))).toHaveLength(1);
  });

  it("checks the passport issuing country on replacement invoices before applying both payments", async () => {
    const party = await bookedParty(at, "Set dinner", { invoice: "ticket", amount: "10.00" });
    const second = await issueBookingPayment(
      at,
      { ...party, day: venueToday() },
      {
        invoice: "ticket",
        amount: "5.00",
      },
    );
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const identity = { taxId: "AB12345", identifierType: "passport", identifierCountryCode: "FR" };
    const recipient = {
      ...identity,
      legalName: "Customer",
      countryCode: "ES",
      address: "2 Main Street, 28013 Madrid, Madrid",
    };
    const ids = [party.advanceSaleId, second];
    for (const id of ids) {
      const answer = await send(
        venue().app,
        cookie,
        "POST",
        `/api/transactions/${id}/full-invoice`,
        { recipient },
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    }
    const documents = await inTx(venue(), (tx) => currentDocuments(tx, ids));
    expect(documents.get(party.advanceSaleId)).toMatchObject(identity);

    const services = bookingAdvanceServices(venue().cfg, {
      ...venue(),
      admission: testTradingAdmission(),
    });
    const assign = () =>
      inTx(venue(), (tx) => services.applySeatedAdvances(tx, party.billId, venue().adminId, ids));
    const nameBill = (identifierCountryCode: string) =>
      inTx(venue(), (tx) =>
        tx
          .update(workingOrders)
          .set({
            invoiceType: "F1",
            ...recipientColumns({ ...recipient, legalName: "Customer Ltd", identifierCountryCode }),
          })
          .where(eq(workingOrders.id, party.billId)),
      );
    await nameBill("DE");
    await expect(assign()).rejects.toMatchObject({
      code: "advance.customer_different",
      params: { legalName: "Customer Ltd" },
    });
    expect((await waitingOn(party.billId)).map((p) => p.saleId)).toEqual(
      expect.arrayContaining(ids),
    );
    await nameBill("FR");
    await assign();
    expect((await balanceOf(party.billId)).payments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ applied: "10.00" }),
        expect.objectContaining({ applied: "5.00" }),
      ]),
    );
  });

  it("a cancelled booking's payment is not listed", async () => {
    const party = await bookedParty(at, "Set dinner");
    await inTx(venue(), (tx) =>
      tx.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, party.bookingId)),
    );

    const ids = (await waitingOn(party.billId)).map((payment) => payment.saleId);

    expect(ids).not.toContain(party.advanceSaleId);
  });

  it("yesterday's booking is listed after midnight; the day before's is not", async () => {
    const yesterday = await bookedParty(at, "Set dinner", { daysAgo: 1 });
    const before = await bookedParty(at, "Set dinner", { daysAgo: 2 });

    const ids = (await waitingOn(yesterday.billId)).map((payment) => payment.saleId);

    expect(ids).toContain(yesterday.advanceSaleId);
    expect(ids).not.toContain(before.advanceSaleId);
  });

  it("this table's payment is listed first and counted in the bill balance", async () => {
    const other = await bookedParty(at, "Set dinner");
    const party = await bookedParty(at, "Set dinner", { contactName: "Marta Ruiz" });

    const balance = await balanceOf(party.billId);

    expect(balance).toMatchObject({ total: "1400.00", received: "0.00", outstanding: "1400.00" });
    expect(balance.bookingPaymentsWaiting[0]).toEqual({
      saleId: party.advanceSaleId,
      invoiceNumber: (await advanceFacts(party.advanceSaleId)).invoiceNumber,
      payer: "Acme SL",
      bookingDate: expect.any(String) as string,
      partySize: 40,
      left: "1000.00",
      atThisTable: true,
      kind: "full",
    });
    expect(
      balance.bookingPaymentsWaiting.find((payment) => payment.saleId === other.advanceSaleId),
    ).toMatchObject({ atThisTable: false });
    expect(balance.bookingPaymentsWaiting.filter((payment) => payment.atThisTable)).toHaveLength(1);
  });

  it("Find a bill on F/3 before Take off: Correct invoice, Give money back and Refund a payment are refused, nothing is written and F/3 is still waiting with 1000.00 left", async () => {
    const party = await bookedParty(at, "Set dinner");
    const [reason] = await inTx(venue(), (tx) => listAdjustmentReasons(tx));
    const [tender] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, party.advanceSaleId)),
    );
    const transaction = `/api/transactions/${party.advanceSaleId}`;
    const before = written();

    const corrected = await openCorrection(
      venue(),
      party.advanceSaleId,
      {
        submissionId: randomUUID(),
        gross: "1000.00",
        reasonId: reason!.id,
        note: "Booking cancelled",
        expectedSplit: [{ rate: "10.00", base: "909.09", tax: "90.91" }],
        override: supervisor(),
      },
      venue().cookie,
    );
    const offered = await send(venue().app, venue().cookie, "GET", `${transaction}/give-back`);
    const request: GiveBackRequest = {
      purpose: "goodwill",
      amount: "1000.00",
      extra: "0.00",
      way: tender!.id,
    };
    const given = await send(venue().app, venue().cookie, "POST", `${transaction}/give-back`, {
      ...request,
      reasonId: reason!.id,
      note: "Money given back",
      expected: [{ kind: "refund", amount: "1000.00", way: tender!.id }],
      refundsSeen: offered.json.refundIds,
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: supervisor(),
    });
    const refunded = await send(venue().app, venue().cookie, "POST", `${transaction}/refunds`, {
      submissionId: randomUUID(),
      tenderId: tender!.id,
      appliedAmount: "1000.00",
      tipAmount: "0.00",
      reason: "Booking cancelled",
      override: supervisor(),
    });

    expect(corrected.json).toMatchObject({
      code: "invoice_correction.money_short",
      params: { moneyLeft: "0.00", gross: "1000.00" },
    });
    expect(offered.status).toBe(200);
    expect(offered.json).toMatchObject({
      ways: [],
      choices: {
        dishes: { available: false, reason: null },
        goodwill: { available: false, reason: null },
        extra: { available: false, reason: null },
      },
    });
    expect({ status: given.status, json: given.json }).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "amount" } },
    });
    expect({ status: refunded.status, code: refunded.json.code }).toEqual({
      status: 409,
      code: "tender.refund_unavailable",
    });
    expect(written()).toEqual(before);
    expect(
      (await waitingOn(party.billId)).find((payment) => payment.saleId === party.advanceSaleId),
    ).toMatchObject({ left: "1000.00" });
  });

  it("Refund offers only the booking's payment on the bill, and leaves the one still waiting whole", async () => {
    const { billId, advanceSaleId, bookingId, tableId } = await bookedParty(at, "Group menu", {
      quantity: "2",
      amount: "50.00",
    });
    const booking = { bookingId, tableId, day: venueToday() };
    const waiting = await issueBookingPayment(at, booking, { amount: "30.00" });
    expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
    expect((await pressClose(venue(), venue().cookie, billId)).status).toBe(200);
    expect((await fixture.reopenInPlace(venue(), billId)).status).toBe(200);
    const steps = settledBillSteps(venue);
    expect((await steps.billDiscount(billId, "25.00")).status).toBe(200);
    const { payments, refundDestinations } = await balanceOf(billId);
    const [{ id: paymentId }, ...others] = payments as [{ id: string }];
    expect(others).toEqual([]);
    const overpaid = ["cash", "outside_waitron"].map((method) => ({
      method,
      paymentId,
      maximum: "25.00",
    }));
    expect(refundDestinations).toMatchObject({ overpaid });

    expect((await steps.refund(billId, paymentId, "25.00", { overpaid: true })).status).toBe(200);
    expect(await correctivesAgainst(advanceSaleId)).toEqual([]);
    expect((await pressClose(venue(), venue().cookie, billId)).status).toBe(200);
    expect(await correctivesAgainst(advanceSaleId)).toHaveLength(1);
    expect(await correctivesAgainst(waiting)).toEqual([]);
    const listed = (await waitingOn(billId)).find(({ saleId }) => saleId === waiting);
    expect(listed).toMatchObject({ left: "30.00" });
  });

  it.each([
    ["full", "Acme SL"],
    ["ticket", "Bo Li"],
  ] as const)(
    "names who a booking's payment (%s) goes back to, once its bill is reopened: %s",
    async (invoice, payer) => {
      const opts = { quantity: "2", amount: "30.00", contactName: "Bo Li", invoice } as const;
      const { billId, advanceSaleId } = await bookedParty(at, "Group menu", opts);
      expect((await takeOff(billId, advanceSaleId)).status).toBe(200);
      expect((await payByCard(billId, "20.00")).status).toBe(200);
      expect((await fixture.reopenInPlace(venue(), billId)).status).toBe(200);
      const find = vi.spyOn(BOOKINGS_CUSTOMERS, "find");
      onTestFinished(() => find.mockRestore());
      const read = await send(
        venue().app,
        venue().cookie,
        "GET",
        `/api/working-orders/${billId}/payments`,
      );
      const [booking, guest] = read.json.payments as object[];
      expect(booking).toMatchObject({ method: "booking_advance", payer });
      expect(guest).not.toHaveProperty("payer");
      expect(booking).not.toHaveProperty("uncountedCash");
      expect(find).toHaveBeenCalledTimes(invoice === "full" ? 0 : 1);
    },
  );

  it("names each of two bookings' payments on one bill by its own contact, asking for both at once", async () => {
    const paid = (amount: string, contactName: string) =>
      bookedParty(at, "Group menu", { quantity: "2", amount, contactName, invoice: "ticket" });
    const [first, second] = [await paid("30.00", "Bo Li"), await paid("20.00", "Ada Roy")];
    const saleIds = [second.advanceSaleId, first.advanceSaleId];
    for (const saleId of saleIds) expect((await takeOff(first.billId, saleId)).status).toBe(200);
    expect((await pressClose(venue(), venue().cookie, first.billId)).status).toBe(200);
    expect((await fixture.reopenInPlace(venue(), first.billId)).status).toBe(200);
    const find = vi.spyOn(BOOKINGS_CUSTOMERS, "find");
    onTestFinished(() => find.mockRestore());

    const { payments } = await balanceOf(first.billId);

    expect(payments).toMatchObject([
      { applied: "20.00", payer: "Ada Roy" },
      { applied: "30.00", payer: "Bo Li" },
    ]);
    expect(find.mock.calls.map(([, ids]) => [...ids].sort())).toEqual([[...saleIds].sort()]);
  });

  it("reopening its printed bill carries the payment, and the reopened bill's invoice takes it off", async () => {
    const party = await bookedParty(at, "Set dinner");
    expect((await takeOff(party.billId, party.advanceSaleId)).status).toBe(200);
    const [bill] = await inTx(venue(), (tx) =>
      tx
        .select({ partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, party.billId)),
    );
    await fixture.printed(venue(), { partyId: bill!.partyId!, tabId: party.billId });

    const reopened = await fixture.split(venue(), party.billId, venue().cookie);

    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const billId = reopened.json.billId as string;
    expect(await balanceOf(billId)).toMatchObject({
      status: "open",
      total: "1400.00",
      received: "1000.00",
      outstanding: "400.00",
      payments: [{ method: "booking_advance", applied: "1000.00", state: "received" }],
    });
    expect((await waitingOn(billId)).map((payment) => payment.saleId)).not.toContain(
      party.advanceSaleId,
    );
    expect((await payByCard(billId, "400.00")).status).toBe(200);
    expect(await statusOf(venue(), billId)).toBe("settled");
    const final = await invoiceOf(billId);
    const deductions = await inTx(venue(), (tx) =>
      tx
        .select({ deductsSaleId: saleLines.deductsSaleId, lineGross: saleLines.lineGross })
        .from(saleLines)
        .where(eq(saleLines.saleId, final)),
    );
    expect(deductions).toContainEqual({ deductsSaleId: party.advanceSaleId, lineGross: -100000 });
    const taken = await inTx(venue(), (tx) => advancesTakenOff(tx, [party.advanceSaleId]));
    expect(taken.get(party.advanceSaleId)?.saleId).toBe(final);
  });

  it("after Take off, the bill's payment is a booking payment whose ticket names a full invoice; a till advance's names a ticket", async () => {
    const party = await bookedParty(at, "Set dinner");
    const tillBill = await seated("Group menu");
    await advance(tillBill, "20.00");
    expect((await takeOff(party.billId, party.advanceSaleId)).status).toBe(200);

    expect((await balanceOf(party.billId)).payments).toMatchObject([
      { method: "booking_advance", ticket: { kind: "full" } },
    ]);
    expect((await balanceOf(tillBill)).payments).toMatchObject([{ ticket: { kind: "ticket" } }]);
  });

  it("matches the second table of a booking in Pay and on the party's bills", async () => {
    const { billId, advanceSaleId, tableId } = await bookedParty(at, "Set dinner");
    await inTx(venue(), async (tx) => {
      const [bill] = await tx
        .select({ partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId));
      const seats = [
        {
          ...BOOKINGS_PAYMENTS,
          async waiting() {
            return [
              {
                saleId: advanceSaleId,
                tables: [
                  { id: null, name: "Old table" },
                  { id: tableId, name: "Window" },
                ],
                contactName: "Acme SL",
                partySize: 40,
                bookingDate: venueToday(),
              },
            ];
          },
        },
      ];
      const partyId = bill!.partyId!;
      expect(await readWaitingBookingPayments(tx, seats, partyId, new Date())).toMatchObject([
        { saleId: advanceSaleId, atThisTable: true },
      ]);
      expect(await bookingPaymentWaitsAtParty(tx, seats, partyId, new Date())).toBe(true);
    });
  });

  it("the party's bills say a booking payment waits at its table, until it is taken off; another party's do not", async () => {
    const party = await bookedParty(at, "Set dinner");
    const other = await seated("Group menu");

    expect(await billsOf(party.billId)).toMatchObject([
      { workingOrderId: party.billId, bookingPaymentWaiting: true },
    ]);
    expect((await billsOf(other))[0]).not.toHaveProperty("bookingPaymentWaiting");
    expect((await takeOff(party.billId, party.advanceSaleId)).status).toBe(200);
    expect((await billsOf(party.billId))[0]).not.toHaveProperty("bookingPaymentWaiting");
  });

  it("a party whose only bill is paid is not told a booking payment waits, though it still waits at its table", async () => {
    const party = await bookedParty(at, "Set dinner");
    const other = await seated("Group menu");
    expect((await payByCard(party.billId, "1400.00")).status).toBe(200);

    const [bill] = await billsOf(party.billId);
    expect(bill).toMatchObject({ workingOrderId: party.billId, status: "settled" });
    expect(bill).not.toHaveProperty("bookingPaymentWaiting");
    expect((await waitingOn(other)).map(({ saleId }) => saleId)).toContain(party.advanceSaleId);
  });
});
