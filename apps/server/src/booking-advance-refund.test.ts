import { fireLines } from "./working-order-kitchen-fire.js";
import { priceTabRound, insertTabRound } from "./working-order-open.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { advanceOutcomes, saveDrawerCount } from "@waitron/db";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { decimal } from "@waitron/shared";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Hono } from "hono";
import { ordersFor } from "./testing/order-venue.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import {
  adminTillCookie,
  markDelivered,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { inTx, refundAsManager, send, statusOf } from "./testing/bill-venue.js";
import { ACME, applyBookingPayment, bookedParty } from "./testing/booked-party.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { letTheTillPrintReceipts, takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import { tillWithout } from "./testing/till-without.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { partPaymentsAmong } from "./accountant-export.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import { getBillBalance } from "./bill-balance.js";
import { guestBillBalance } from "./guest-table.js";
import { returnMoney } from "./return-money-alert.js";
import { filedOf, pressClose } from "./testing/exactly-paid-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { undeliveredSaleIds } from "./testing/undelivered-alerts.js";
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
const bills = advanceBills(() => at);
const steps = settledBillSteps(venue);
type Booked = { billId: string; advanceSaleId: string };

const booked = (invoice: "full" | "ticket" = "full", dishes = ["Side"], place?: string) =>
  bookedParty(at, "Set dinner", { dishes, amount: "10.00", invoice, place });

async function apply(b: Booked, received = "10.00") {
  const result = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${b.billId}/booking-payments`,
    {
      submissionId: randomUUID(),
      advanceSaleId: b.advanceSaleId,
    },
  );
  expect(result).toMatchObject({ status: 200, json: { status: "open", received } });
  return (result.json.payments as { id: string }[])[0]!.id;
}

const stored = () =>
  Object.fromEntries(
    [
      "working_orders",
      "working_order_lines",
      "adjustments",
      "adjustment_lines",
      "bill_discounts",
      "bill_payments",
      "bill_advances",
      "refunds",
      "invoice_corrections",
      "sales",
      "verifactu_records",
      "drawer_opens",
      "print_jobs",
    ].map((table) => [table, venue().db.all(sql.raw(`select * from ${table} order by rowid`))]),
  );

const drawerJobs = () =>
  venue().db.get<{ n: number }>(sql`select count(*) as n from print_jobs where kind = 'drawer'`)!.n;

/** Where a booking's payment is recorded as taken: the till's drawer for cash. */
async function placeFor(by: "cash" | "outside_waitron") {
  return by === "cash" ? (await inTx(venue(), readRefundDrawers))[0]!.id : by;
}

/** What the payment's document stands at once corrected. */
function documentOf(b: Booked) {
  return venue().db.get<{ total: number }>(
    sql`select sum(total) as total from sales
      where id = ${b.advanceSaleId} or corrects_sale_id = ${b.advanceSaleId}`,
  )!.total;
}

async function expectHeldAndDeclared(b: Booked, cents: number) {
  expect(bills.keptAndDeclared(b.billId)).toEqual({ kept: cents, declared: cents });
  expect(await bills.integrityIssues()).toEqual([]);
}

describe("A €10 booking payment on a €6 meal", () => {
  it.each([
    ["cash", "full", "R1", true],
    ["outside_waitron", "full", "R1", false],
    ["cash", "ticket", "R5", false],
    ["outside_waitron", "ticket", "R5", true],
    ["tip", "full", "R1", true],
    ["tip", "ticket", "R5", false],
  ] as const)("%s corrects the %s before the meal receipt", async (way, invoice, kind, prints) => {
    if (prints) await letTheTillPrintReceipts(venue());
    const b = await booked(invoice);
    const paymentId = await apply(b);
    const drawers = drawerJobs();
    const submissionId = randomUUID();
    const settle = () =>
      way === "tip"
        ? send(
            venue().app,
            venue().cookie,
            "POST",
            `/api/working-orders/${b.billId}/overpaid/keep-as-tip`,
            { submissionId, overpaid: "4.00" },
          )
        : steps.refund(b.billId, paymentId, "4.00", {
            submissionId,
            overpaid: true,
            ...(way === "outside_waitron" && { outside: true as const }),
          });
    if (way !== "tip") {
      const before = stored();
      expect(
        await steps.refund(b.billId, paymentId, "4.00", {
          overpaid: true,
          withoutPin: true,
          ...(way === "outside_waitron" && { outside: true as const }),
        }),
      ).toMatchObject({ status: 403, json: { code: "authorization.not_permitted" } });
      expect(stored()).toEqual(before);
    }
    const result = await settle();
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(await statusOf(venue(), b.billId)).toBe("open");
    const after = stored();
    const again = await settle();
    if (way === "tip")
      expect(again).toMatchObject({ status: 409, json: { code: "bill.not_overpaid" } });
    else expect(again.status).toBe(200);
    expect(stored()).toEqual(after);
    expect(drawerJobs() - drawers).toBe(way === "cash" ? 1 : 0);
    expect(documentOf(b)).toBe(600);
    const corrections = venue().db.all<{ id: string; documents: number }>(
      sql`select id, (select count(*) from print_jobs where sale_id=sales.id and kind='document') as documents from sales where corrects_sale_id=${b.advanceSaleId}`,
    );
    expect(corrections).toHaveLength(1);
    expect((await bills.filedAs(corrections[0]!.id)).kind).toContain(kind);
    expect(corrections[0]!.documents).toBe(+prints);
    const balance = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/working-orders/${b.billId}/payments`,
    );
    expect(balance.json).toMatchObject({ overpaid: "0.00", tips: way === "tip" ? "4.00" : "0.00" });
    expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
    expect(await statusOf(venue(), b.billId)).toBe("settled");
    expect((await bills.filedAs(await bills.restId(b.billId))).total).toBe("0.00");
    await expectHeldAndDeclared(b, 600);
  });

  it.each(["cash", "outside_waitron"] as const)(
    "is still the booking's when it is stored as %s",
    async (method) => {
      await letTheTillPrintReceipts(venue());
      const b = await booked("full", ["Side"], await placeFor(method));
      const paymentId = await apply(b);
      const { app, cookie, db } = venue();
      const [listed] = await partPaymentsAmong(db, [b.advanceSaleId]);
      expect.soft(listed).toMatchObject({ method: "booking" });
      const balance = await getBillBalance(venue(), b.billId, { now: new Date() });
      expect.soft(balance.payments).toMatchObject([{ booking: true, payer: ACME.legalName }]);
      expect.soft(balance.payments[0]!.refundNeeds).toEqual({
        toCard: "payment.take",
        inCash: "sale.refund",
      });
      const phone = await inTx(venue(), (tx) =>
        guestBillBalance(
          tx,
          { billId: b.billId, number: 1, name: null },
          new Date(),
          venue().zoneId,
        ),
      );
      expect.soft(phone).toMatchObject({
        overpaid: "4.00",
        history: { payments: [{ method, booking: true }] },
      });
      expect.soft(JSON.stringify(await returnMoney(db))).not.toContain(paymentId);
      expect
        .soft(
          await send(app, cookie, "POST", `/api/working-orders/${b.billId}/payment-slip`, {
            paymentId,
          }),
        )
        .toMatchObject({ status: 400, json: { code: "bill.payment_not_found" } });
      const options = await send(
        app,
        cookie,
        "GET",
        `/api/invoice-delivery-options?orderId=${b.billId}&refund=booking`,
      );
      expect.soft(Object.keys(options.json.bookingCorrections as object)).toEqual([paymentId]);

      const refund = (extra: object) =>
        steps.refund(b.billId, paymentId, "4.00", { overpaid: true, ...extra });
      expect.soft(await refund({ withoutPin: true })).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
      });
      const refunded = await refund({});
      expect.soft(refunded).toMatchObject({ status: 200, json: { refund: { method: "cash" } } });
      expect
        .soft(
          await db
            .select({ outcome: advanceOutcomes.outcome, amount: advanceOutcomes.amount })
            .from(advanceOutcomes)
            .where(eq(advanceOutcomes.advanceSaleId, b.advanceSaleId)),
        )
        .toEqual([{ outcome: "given_back", amount: 400 }]);
    },
  );

  it.each(["full", "ticket"] as const)(
    "offers the booking %s address only for Refund on a proven device",
    async (invoice) => {
      await inTx(venue(), (tx) => setReceiptContact(tx, "venue@example.test"));
      onTestFinished(() => inTx(venue(), (tx) => setReceiptContact(tx)));
      const b = await booked(invoice);
      const paymentId = await apply(b);
      await markDelivered(venue(), b.advanceSaleId, {
        medium: "email",
        recipient: "ana@example.com",
      });
      const app = venue().appWith({ invoiceEmailAvailable: async () => true });
      const url = `/api/invoice-delivery-options?orderId=${b.billId}`;
      const read = async (cookie: string, suffix = "&refund=booking") => {
        const answer = await send(app, cookie, "GET", url + suffix);
        expect(answer.status).toBe(200);
        return answer.json.bookingCorrections;
      };
      const due = { fullInvoice: invoice === "full", emailAvailable: true };
      expect(await read(venue().cookie)).toEqual({
        [paymentId]: { ...due, emailedTo: "ana@example.com" },
      });
      expect(await read(venue().cookie.split("; ")[0]!)).toEqual({ [paymentId]: due });
      expect(await read(venue().cookie, "")).toBeUndefined();
    },
  );

  it.each([
    ["full", "outside_waitron"],
    ["ticket", "cash"],
  ] as const)(
    "reports the undelivered %s correction of a %s booking when the printer disappears after Print",
    async (invoice, by) => {
      const b = await booked(invoice, ["Side"], await placeFor(by));
      const paymentId = await apply(b);
      await letTheTillPrintReceipts(venue());
      await takeTheTillsPrinter(venue());
      const submissionId = randomUUID();
      const refund = () =>
        steps.refund(b.billId, paymentId, "4.00", {
          submissionId,
          overpaid: true,
          receipt: { medium: "print" },
        });
      const result = await refund();
      expect(result.status).toBe(200);
      const correction = venue().db.get<{ id: string }>(
        sql`select id from sales where corrects_sale_id = ${b.advanceSaleId}`,
      )!;
      expect(documentOf(b)).toBe(600);
      const receipt = { way: "listed", saleId: correction.id };
      expect(result.json.receipt).toEqual(receipt);
      expect((await refund()).json.receipt).toEqual(receipt);
    },
  );

  it.each([
    ["full", "print"],
    ["full", "email"],
    ["ticket", "email"],
  ] as const)(
    "sends the €4 %s correction by %s once at Refund and emails the €0 meal receipt at Close",
    async (invoice, way) => {
      const { db, cookie } = venue();
      await inTx(venue(), (tx) => setReceiptContact(tx, "venue@example.test"));
      onTestFinished(() => inTx(venue(), (tx) => setReceiptContact(tx)));
      const b = await booked(invoice);
      const paymentId = await apply(b);
      if (way === "print")
        await markDelivered(venue(), b.advanceSaleId, {
          medium: "email",
          recipient: "ana@example.com",
        });
      const printer = await letTheTillPrintReceipts(venue());
      const app = venue().appWith({ invoiceEmailAvailable: async () => true });
      if (way === "email") await takeTheTillsPrinter(venue());
      const submissionId = randomUUID();
      const refund = () =>
        steps.refund(b.billId, paymentId, "4.00", {
          app,
          overpaid: true,
          submissionId,
          receipt:
            way === "email"
              ? { medium: "email", recipient: "ana@example.com" }
              : { medium: "print" },
        });
      const returned = await refund();
      expect(returned.status, JSON.stringify(returned.json)).toBe(200);
      const deliveries = () =>
        db.all(sql`select s.total, d.medium, d.recipient, j.printer_id, d.status from sales s
        join invoice_deliveries d on d.sale_id=s.id left join print_jobs j on j.sale_id=s.id
        where s.corrects_sale_id=${b.advanceSaleId} or s.working_order_id=${b.billId}
        order by d.rowid`);
      const correction =
        way === "email"
          ? {
              total: -400,
              status: "queued",
              medium: "email",
              recipient: "ana@example.com",
              printer_id: null,
            }
          : {
              total: -400,
              status: "queued",
              medium: "receipt",
              recipient: null,
              printer_id: printer.id,
            };
      expect(deliveries()).toEqual([correction]);
      expect((await refund()).status).toBe(200);
      expect(deliveries()).toEqual([correction]);
      expect((await pressClose({ db, app }, cookie, b.billId)).status).toBe(200);
      const receipt = await send(app, cookie, "POST", `/api/sales/${b.billId}/deliveries`, {
        medium: "email",
        recipient: "eva@example.com",
        requestKey: randomUUID(),
      });
      expect(receipt.status, JSON.stringify(receipt.json)).toBeLessThan(300);
      expect(deliveries()).toEqual([
        correction,
        ...(way === "email"
          ? [{ total: 0, status: "failed", medium: "receipt", recipient: null, printer_id: null }]
          : []),
        {
          total: 0,
          status: "queued",
          medium: "email",
          recipient: "eva@example.com",
          printer_id: null,
        },
      ]);
    },
  );

  async function outsideRefund(billId: string, app = venue().app) {
    const { json } = await send(
      app,
      venue().cookie,
      "GET",
      `/api/working-orders/${billId}/payments`,
    );
    const outside = (
      json.refundDestinations as {
        overpaid: { method: string; shares: { paymentId: string }[] }[];
      }
    ).overpaid.find((o) => o.method === "outside_waitron")!;
    expect(outside.shares).toHaveLength(2);
    return outside.shares[0]!.paymentId;
  }

  it("keeps the second correction in Alerts after retrying a €14 split with the first emailed", async () => {
    await inTx(venue(), (tx) => setReceiptContact(tx, "venue@example.test"));
    onTestFinished(() => inTx(venue(), (tx) => setReceiptContact(tx)));
    const b = await booked();
    const other = await booked();
    const id = await apply(b);
    await apply({ ...other, billId: b.billId }, "20.00");
    await takeTheTillsPrinter(venue());
    const app = venue().appWith({ invoiceEmailAvailable: async () => true });
    const paymentId = await outsideRefund(b.billId, app);
    const [first, second] = paymentId === id ? [b, other] : [other, b];
    await markDelivered(venue(), first.advanceSaleId, {
      medium: "email",
      recipient: "ana@example.com",
    });
    const submissionId = randomUUID();
    for (const replayed of [false, true]) {
      const returned = await steps.refund(b.billId, paymentId, "14.00", {
        app,
        submissionId,
        overpaid: true,
        split: true,
        outside: true,
      });
      expect(returned).toMatchObject({ status: 200, json: { replayed } });
      expect(
        venue().db.all(
          sql`select d.recipient, d.status from sales s join invoice_deliveries d on d.sale_id=s.id where s.corrects_sale_id=${first.advanceSaleId}`,
        ),
      ).toEqual([{ recipient: "ana@example.com", status: "queued" }]);
      expect(documentOf(b) + documentOf(other)).toBe(600);
      const missing = venue().db.get<{ id: string }>(
        sql`select id from sales where corrects_sale_id = ${second.advanceSaleId}`,
      )!;
      expect(await undeliveredSaleIds(venue())).toContain(missing.id);
      if (!replayed)
        expect(returned.json.receipt).toEqual({
          way: "listed",
          saleId: missing.id,
        });
    }
  });

  it("reports a missing print even when the refund starts with another booking", async () => {
    const b = await booked();
    const other = await booked();
    await apply(b);
    await apply({ ...other, billId: b.billId }, "20.00");
    await takeTheTillsPrinter(venue());
    const paymentId = await outsideRefund(b.billId);
    const submissionId = randomUUID();
    let ids: string[] = [];
    for (const replayed of [false, true]) {
      const returned = await steps.refund(b.billId, paymentId, "14.00", {
        submissionId,
        overpaid: true,
        split: true,
        outside: true,
      });
      expect(returned.status).toBe(200);
      expect(returned.json.replayed).toBe(replayed);
      expect(documentOf(b) + documentOf(other)).toBe(600);
      ids = venue()
        .db.all<{ id: string }>(
          sql`select id from sales where corrects_sale_id in (${b.advanceSaleId}, ${other.advanceSaleId}) order by rowid`,
        )
        .map(({ id }) => id);
      expect(ids).toHaveLength(2);
      expect((await undeliveredSaleIds(venue())).filter((id) => ids.includes(id)).sort()).toEqual(
        [...ids].sort(),
      );
      expect(returned.json.receipt).toEqual({ way: "listed", saleId: ids[0] });
    }
    await letTheTillPrintReceipts(venue());
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const listed = await send(venue().app, cookie, "GET", "/api/transactions?preset=any");
    expect(listed.status).toBe(200);
    for (const id of ids) {
      expect(listed.json.rows).toContainEqual(expect.objectContaining({ saleId: id }));
      const printed = await send(venue().app, cookie, "POST", `/api/sales/${id}/reprint`, {});
      expect(printed.status).toBe(200);
      expect(
        venue().db.all(sql`select sale_id from print_jobs where sale_id=${id} and status='queued'`),
      ).toEqual([{ sale_id: id }]);
    }
  });

  it.each([
    ["full", "outside_waitron"],
    ["ticket", "cash"],
  ] as const)(
    "refuses one address for two bookings and sends each %s correction once to its own address, paid by %s",
    async (invoice, by) => {
      const { db } = venue();
      await inTx(venue(), (tx) => setReceiptContact(tx, "venue@example.test"));
      onTestFinished(() => inTx(venue(), (tx) => setReceiptContact(tx)));
      await letTheTillPrintReceipts(venue());
      const place = await placeFor(by);
      const b = await booked(invoice, ["Side"], place);
      const other = await bookedParty(at, "Set dinner", {
        dishes: ["Side"],
        place,
        amount: "10.00",
        company: { ...ACME, legalName: "North SL", taxId: "B76543214" },
      });
      await markDelivered(venue(), b.advanceSaleId, {
        medium: "email",
        recipient: "ana@example.com",
      });
      await markDelivered(venue(), other.advanceSaleId, {
        medium: "email",
        recipient: "bo@example.com",
      });
      await apply(b);
      await apply({ billId: b.billId, advanceSaleId: other.advanceSaleId }, "20.00");
      const app = venue().appWith({ invoiceEmailAvailable: async () => true });
      const firstPaymentId = await outsideRefund(b.billId, app);
      const submissionId = randomUUID();
      const refund = (receipt?: unknown) =>
        steps.refund(b.billId, firstPaymentId, "14.00", {
          app,
          submissionId,
          overpaid: true,
          split: true,
          outside: true,
          receipt,
        });
      expect(await refund({ medium: "email", recipient: "ana@example.com" })).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "receipt" } },
      });
      expect(documentOf(b) + documentOf(other)).toBe(2000);
      for (const replayed of [false, true]) {
        expect(await refund()).toMatchObject({ status: 200, json: { replayed } });
        expect(documentOf(b) + documentOf(other)).toBe(600);
        expect(
          db.all(
            sql`select s.corrects_sale_id, d.recipient, d.status from sales s left join invoice_deliveries d on d.sale_id=s.id where s.corrects_sale_id in (${b.advanceSaleId},${other.advanceSaleId}) order by d.recipient`,
          ),
        ).toEqual([
          { corrects_sale_id: b.advanceSaleId, recipient: "ana@example.com", status: "queued" },
          { corrects_sale_id: other.advanceSaleId, recipient: "bo@example.com", status: "queued" },
        ]);
      }
    },
  );

  it("corrects the booking invoice after each part of a €4 refund", async () => {
    const b = await booked();
    const id = await apply(b);
    const refund = (amount: string) => steps.refund(b.billId, id, amount, { overpaid: true });
    expect(await refund("3.00")).toMatchObject({ status: 200 });
    expect(documentOf(b)).toBe(700);
    const balance = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/working-orders/${b.billId}/payments`,
    );
    expect(balance.json).toMatchObject({ status: "open", overpaid: "1.00" });
    expect(await refund("1.00")).toMatchObject({ status: 200 });
    expect(documentOf(b)).toBe(600);
    await expectHeldAndDeclared(b, 600);
  });

  it("a till without cash can return the excess outside Waitron only", async () => {
    const b = await booked();
    const id = await apply(b);
    venue().db.run(sql`update device_profiles set capabilities =
      (select json_group_array(value) from json_each(capabilities) where value <> 'take-cash')
      where name = 'Cash till'`);
    const till = { ...venue(), cookie: venue().cookieNoCard };
    const before = stored();
    expect(await refundAsManager(till, b.billId, id, "4.00", { overpaid: true })).toMatchObject({
      status: 403,
      json: { code: "device.cash_not_allowed" },
    });
    expect(stored()).toEqual(before);
    expect(
      await refundAsManager(till, b.billId, id, "4.00", { overpaid: true, outside: true }),
    ).toMatchObject({ status: 200 });
    expect(documentOf(b)).toBe(600);
  });

  const drawer = "chosen";
  const changed = [409, "drawer.assignment_changed"];
  it.each(
    [
      { till: "with its own drawer", ask: { drawer: "none" }, says: changed },
      { till: "without a drawer", ask: {}, says: changed },
      { till: "without a drawer", ask: { drawer: randomUUID() }, says: changed },
      { till: "without a drawer", ask: { drawer }, says: [200, -400] },
      { till: "without a drawer", ask: { drawer: "none" }, says: [200] },
      { till: "without a drawer", ask: { outside: true }, says: [200] },
      { till: "without a drawer", ask: { outside: true, drawer }, says: changed },
      { till: "that may not open one", ask: {}, says: [400, "drawer.no_printer"] },
      {
        till: "that may not open one",
        by: "cash" as const,
        ask: {},
        says: [400, "drawer.no_printer"],
      },
      { till: "that may not open one", ask: { drawer }, says: changed },
    ].map((row) => ({ by: "outside_waitron" as const, ...row })),
  )(
    "a till $till asked $ask answers $says, as the bill's own Refund does, for a booking paid by $by",
    async ({ till, ask, says, by }) => {
      const b = await booked("full", ["Side"], await placeFor(by));
      const own = await booked("full", ["Side", "Snack"]);
      const bookingPayment = await apply(b);
      const paid = await apply(own);
      expect((await pressClose(venue(), venue().cookie, own.billId)).status).toBe(200);
      expect((await reopenInPlace(venue(), own.billId)).status).toBe(200);
      expect((await steps.billDiscount(own.billId, "4.00")).status).toBe(200);
      const { db, deviceId, device2Id } = venue();
      const { printer } = db.get<{ printer: string }>(
        sql`select cash_drawer_printer_id as printer from devices where id = ${deviceId}`,
      )!;
      db.run(sql`update devices set cash_drawer_printer_id = ${printer} where id = ${device2Id}`);
      const chosen = "drawer" in ask && { drawer: ask.drawer === drawer ? printer : ask.drawer };
      const outside = "outside" in ask;
      const options = {
        overpaid: true,
        ...chosen,
        ...(outside && { outside: true as const }),
      } as const;
      const refunds = {
        open: () => steps.refund(b.billId, bookingPayment, "4.00", options),
        reopened: () => steps.refund(own.billId, paid, "4.00", options),
      };

      const check = async () => {
        if (till === "that may not open one")
          db.run(sql`update device_profiles set capabilities = (select json_group_array(value)
            from json_each(capabilities) where value <> 'open-cash-drawer')
            where id = (select device_profile_id from devices where id = ${deviceId})`);
        for (const [name, press] of Object.entries(refunds)) {
          const entries = db.get<{ n: number }>(sql`select count(*) as n from drawer_entries`)!;
          const before = [stored(), drawerJobs()] as const;
          const { status, json } = await press();
          const added = db.all(sql`select printer_id as printer, amount from drawer_entries
            order by sequence limit -1 offset ${entries.n}`);
          const code = status === 200 ? [] : [json.code];
          const amounts = added.map((entry) => (entry as { amount: number }).amount);
          expect([status, ...code, ...amounts], `${name} ${JSON.stringify(json)}`).toEqual(says);
          expect(added).toEqual(amounts.map((amount) => ({ printer, amount })));
          expect(drawerJobs() - before[1]).toBe(added.length);
          if (status !== 200) expect(stored()).toEqual(before[0]);
        }
      };
      if (till === "with its own drawer") await check();
      else await tillWithout(venue(), "drawer", check);
    },
  );
});

describe("A €10 booking payment and €5 cash", () => {
  it.each([
    ["12.00", "4.00", "3.00", 1000],
    ["7.00", "9.00", "8.00", 700],
  ] as const)(
    "returns cash first when the meal falls to €%s and prints the meal receipt at Close",
    async (total, discount, excess, invoice) => {
      const b = await booked("full", ["Salad", "Small plate"]);
      const booking = await apply(b);
      const cash = await steps.pay(b.billId, "cash", "5.00");
      const printer = await letTheTillPrintReceipts(venue());
      const printed = () =>
        venue().db.all(
          sql`select s.id, s.corrects_sale_id, s.total from print_jobs j
            join sales s on s.id = j.sale_id
            where j.printer_id = ${printer.id} and j.kind = 'document' order by j.rowid`,
        );
      const reduced = await steps.billDiscount(b.billId, discount);
      expect(reduced.status, JSON.stringify(reduced.json)).toBe(200);
      const balance = () =>
        send(venue().app, venue().cookie, "GET", `/api/working-orders/${b.billId}/payments`);
      const shares =
        total === "7.00"
          ? [
              { paymentId: cash, amount: "5.00" },
              { paymentId: booking, amount: "3.00" },
            ]
          : [{ paymentId: cash, amount: "3.00" }];
      const source = shares.length === 1 ? { paymentId: cash } : { shares };
      expect((await balance()).json).toMatchObject({
        status: "open",
        total,
        overpaid: excess,
        refundDestinations: {
          overpaid: expect.arrayContaining([
            expect.objectContaining({ method: "cash", maximum: excess, ...source }),
          ]),
        },
      });
      for (const { paymentId, amount } of shares) {
        const returned = await steps.refund(b.billId, paymentId, amount, { overpaid: true });
        expect(returned.status, JSON.stringify(returned.json)).toBe(200);
      }
      expect((await balance()).json.overpaid).toBe("0.00");
      expect(documentOf(b)).toBe(invoice);
      expect((await balance()).json.status).toBe("open");
      const correction =
        total === "7.00"
          ? [{ id: expect.any(String), corrects_sale_id: b.advanceSaleId, total: -300 }]
          : [];
      expect(printed()).toEqual(correction);
      expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
      const receipt = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/sales/${b.billId}/receipt`,
        {
          ifOwed: true,
        },
      );
      expect(receipt.status, JSON.stringify(receipt.json)).toBe(200);
      expect(printed()).toEqual([
        ...correction,
        {
          id: await bills.restId(b.billId),
          corrects_sale_id: null,
          total: total === "7.00" ? 0 : 200,
        },
      ]);
      expect(await bills.integrityIssues()).toEqual([]);
    },
  );
});

it.each([
  ["exact", "cash"],
  ["tip", "outside_waitron"],
  ["refund", "outside_waitron"],
  ["day close", "cash"],
] as const)(
  "keeps the meal in the quarter paid when closed after midnight (%s, booking paid by %s)",
  async (way, by) => {
    vi.setSystemTime(new Date("2027-03-31T21:30:00Z"));
    try {
      const b = await booked(
        "full",
        way === "tip" || way === "refund" ? ["Side"] : ["Small plate", "Small plate"],
        await placeFor(by),
      );
      const payment = await apply(b);
      vi.setSystemTime(new Date("2027-03-31T22:30:00Z"));
      if (way === "refund")
        expect((await steps.refund(b.billId, payment, "4.00", { overpaid: true })).status).toBe(
          200,
        );
      if (way === "tip")
        expect(
          (
            await send(
              venue().app,
              venue().cookie,
              "POST",
              `/api/working-orders/${b.billId}/overpaid/keep-as-tip`,
              { submissionId: randomUUID(), overpaid: "4.00" },
            )
          ).status,
        ).toBe(200);
      if (way === "day close") await closeBillOnNextDay(venue(), b.billId);
      else expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
      expect(filedOf(venue(), b.billId)).toMatchObject([
        { total: 0, operationDate: "2027-03-31", issueDate: "2027-04-01" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("leaves the bill open after refunding the booking while cash stays on it", async () => {
  const b = await booked("full", ["Salad", "Small plate"]);
  const payment = await apply(b);
  await steps.pay(b.billId, "cash", "5.00");
  expect((await steps.billDiscount(b.billId, "4.00")).status).toBe(200);
  expect((await steps.refund(b.billId, payment, "3.00", { overpaid: true })).status).toBe(200);
  expect(await statusOf(venue(), b.billId)).toBe("open");
  expect(documentOf(b)).toBe(700);
  expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
  await expectHeldAndDeclared(b, 1200);
});

it("leaves a reopened bill open through the correction sweep after a booking refund", async () => {
  const b = await booked("full", ["Side", "Snack"]);
  const payment = await apply(b);
  expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
  expect((await reopenInPlace(venue(), b.billId)).status).toBe(200);
  expect((await steps.billDiscount(b.billId, "4.00")).status).toBe(200);
  const options = await send(
    venue().app,
    venue().cookie,
    "GET",
    `/api/invoice-delivery-options?orderId=${b.billId}&refund=booking`,
  );
  expect(options.json.bookingCorrections).toEqual({});
  expect((await steps.refund(b.billId, payment, "4.00", { overpaid: true })).status).toBe(200);
  expect(documentOf(b)).toBe(1000);
  expect(await statusOf(venue(), b.billId)).toBe("open");
  await bills.sweep();
  expect(await statusOf(venue(), b.billId)).toBe("open");
  expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
  await expectHeldAndDeclared(b, 600);
});

for (const way of ["Close", "day end"]) {
  it.each([
    ["sent at 23:50", "2027-03-31T23:50:00+02:00", "2027-03-31"],
    ["sent at 00:20", "2027-04-01T00:20:00+02:00", null],
    ["on hold", "2027-04-01T00:20:00+02:00", null],
  ] as const)(
    `${way} dates a booking meal with the last dish %s`,
    async (dish, time, operationDate) => {
      vi.setSystemTime(new Date("2027-03-31T23:30:00+02:00"));
      try {
        const b = await booked("full", ["Salad"]);
        await steps.pay(b.billId, "cash", "5.00");
        await apply(b, "15.00");
        vi.setSystemTime(new Date(time));
        await inTx(venue(), async (tx) => {
          const round = await priceTabRound(tx, venue().cfg, b.billId, [
            { menuItemId: at.offerFor("Snack"), quantity: "1" },
          ]);
          const lines = await insertTabRound(tx, venue().cfg, round, round.rows);
          if (dish !== "on hold") await fireLines(tx, venue().cfg, b.billId, lines);
        });
        vi.setSystemTime(new Date("2027-04-01T00:40:00+02:00"));
        if (way === "day end") await closeBillOnNextDay(venue(), b.billId);
        else expect((await pressClose(venue(), venue().cookie, b.billId)).status).toBe(200);
        expect(filedOf(venue(), b.billId)).toMatchObject([
          {
            total: way === "day end" && dish === "on hold" ? 100 : 500,
            issueDate: "2027-04-01",
            operationDate,
          },
        ]);
      } finally {
        vi.useRealTimers();
      }
    },
  );
}

describe("A booking's €10 cash recorded after its day was counted", () => {
  let printerId = "";
  beforeAll(async () => {
    await inTx(venue(), async (tx) => {
      printerId = (await readRefundDrawers(tx))[0]!.id;
      const actor = {
        printerId,
        nodeId: venue().cfg.nodeId,
        personId: venue().adminId,
        deviceId: null,
        recordedAt: new Date().toISOString(),
      };
      await saveDrawerCount(tx, actor, { counted: decimal("100.00"), startSequence: 0 });
    });
  });

  it.each([
    { extra: "overpaid", from: "a till" },
    { extra: "tip", from: "a till" },
    { extra: "tip", from: "the Dashboard" },
  ])("enters €4 $extra given back from $from in the drawer named", async ({ extra, from }) => {
    const { app, cookie, db } = venue();
    const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", {
      dishes: ["Side"],
      amount: "10.00",
      invoice: "ticket",
      place: printerId,
      daysAgo: 1,
    });
    const path = `/api/working-orders/${billId}`;
    const applied = await applyBookingPayment(venue(), billId, advanceSaleId);
    expect(applied.status, JSON.stringify(applied.json)).toBe(200);
    const tip = extra === "tip";
    if (tip) {
      const keep = { submissionId: randomUUID(), overpaid: "4.00" };
      expect(await send(app, cookie, "POST", `${path}/overpaid/keep-as-tip`, keep)).toMatchObject({
        status: 200,
      });
    }
    const entries = () =>
      db.all(sql`select amount, printer_id as printer from drawer_entries order by sequence`);
    const before = entries();
    const refunded = async (app: Hono, cookie: string, base: string, path: string) => {
      const { json } = await send(app, cookie, "GET", `${base}/${path}`);
      const payment = (json.payments as { id: string; uncountedCash?: true }[])[0]!;
      expect(payment).not.toHaveProperty("uncountedCash");
      return send(app, cookie, "POST", `${base}/payments/${payment.id}/refunds`, {
        submissionId: randomUUID(),
        appliedAmount: tip ? "0.00" : "4.00",
        tipAmount: tip ? "4.00" : "0.00",
        ...(tip ? { keptTip: true } : { overpaid: true }),
        reason: "Changed their mind",
        drawer: printerId,
        balanceSeen: tip ? json.tips : json.overpaid,
        override: { personId: venue().adminId, pin: "1234" },
      });
    };

    if (from === "a till")
      await tillWithout(venue(), "drawer", async () =>
        expect(await refunded(app, cookie, path, "payments")).toMatchObject({ status: 200 }),
      );
    else {
      expect(await pressClose(venue(), cookie, billId)).toMatchObject({ status: 200 });
      const login = { method: "password", personId: venue().adminId } as const;
      const { token } = await inTx(venue(), (tx) => startManagementSession(tx, login));
      const order = `/management-api/orders/${billId}`;
      expect(
        await refunded(ordersFor(venue()), `${MANAGEMENT_COOKIE}=${token}`, order, "money"),
      ).toMatchObject({ status: 200 });
    }
    expect(entries().slice(before.length)).toEqual([{ amount: -400, printer: printerId }]);
  });
});
