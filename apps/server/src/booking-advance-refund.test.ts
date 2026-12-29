import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { invoiceCorrections, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashSessionToken, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { OVERPAID_REFUND_REASON } from "./i18n/bill-refund.js";
import * as pinCheck from "./pin-check-ahead.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { personHolding } from "./testing/session-holding.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { tillWithout } from "./testing/till-without.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// Refund the difference at Take off: Acme SL paid €10.00 for its booking and the meal is €6.00.
let at: AdvanceVenue;
/** Holds Give cash refunds and no other right. */
let refunder: { personId: string; pin: string };
/** The second till, signed in by a person holding only Take payments and Give cash refunds. */
let refunderCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionAdvanceVenue(db);
    const pin = "7777";
    refunder = {
      personId: await personHolding(db, ["sale.refund"], { pinHash: fixturePinHash(pin) }),
      pin,
    };
    const token = randomUUID();
    await db.insert(tillSessions).values({
      deviceId: at.venue.device2Id,
      personId: await personHolding(db, ["payment.take", "sale.refund"]),
      tokenHash: hashSessionToken(token),
    });
    refunderCookie = await sessionCookieForTest(db, token);
  },
});

const venue = () => at.venue;
const bills = advanceBills(() => at);
const steps = settledBillSteps(venue);
type Booked = { billId: string; advanceSaleId: string };
type Way = "cash" | "outside_waitron";

const booked = (invoice: "full" | "ticket" = "full", dishes = ["Side"], amount = "10.00") =>
  bookedParty(at, "Set dinner", { dishes, amount, invoice });

function press(b: Booked, body: Record<string, unknown>, cookie = venue().cookie) {
  return send(venue().app, cookie, "POST", `/api/working-orders/${b.billId}/booking-payments`, {
    submissionId: randomUUID(),
    advanceSaleId: b.advanceSaleId,
    override: refunder,
    ...body,
  });
}

const refund = (b: Booked, way: Way, difference: string, more: Record<string, unknown> = {}) =>
  press(b, { refundDifference: way, expectedKept: difference, ...more });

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

async function partyOf(billId: string) {
  const [bill] = await inTx(venue(), (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  return bill!.partyId!;
}

const openCorrectionOn = (saleId: string) =>
  inTx(venue(), (tx) =>
    tx.insert(invoiceCorrections).values({
      originalSaleId: saleId,
      submissionId: randomUUID(),
      fingerprint: "seeded",
      gross: 100,
      reason: "Goodwill",
      requestedBy: venue().adminId,
      authorizedBy: venue().adminId,
      viaOverride: false,
      source: "device",
      deviceId: venue().deviceId,
      nodeId: venue().cfg.nodeId,
      state: "open",
    }),
  );

describe("Refund the difference on a booking's payment", () => {
  it("keeps the booking intact until staff refund the difference and closes it once", async () => {
    const b = await booked();
    expect(await press(b, { override: undefined })).toMatchObject({
      status: 409,
      json: { code: "advance.exceeds_bill" },
    });
    expect(documentOf(b)).toBe(1000);
    const submissionId = randomUUID();
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await refund(b, "outside_waitron", "4.00", { submissionId })).toMatchObject({
        status: 200,
        json: { status: "settled", outstanding: "0.00", overpaid: "0.00" },
      });
      expect(documentOf(b)).toBe(600);
      await expectHeldAndDeclared(b, 600);
    }
  });

  it.each([
    { way: "cash", invoice: "full", by: "PIN", filed: "R1", prints: true },
    { way: "outside_waitron", invoice: "full", by: "own right", filed: "R1", prints: false },
    { way: "cash", invoice: "ticket", by: "own right", filed: "R5", prints: false },
    { way: "outside_waitron", invoice: "ticket", by: "PIN", filed: "R5", prints: true },
  ] as const)(
    "$way, $invoice, by $by, print-receipt $prints: 4.00 goes back once, the document says 6.00 before the bill closes at 0.00, its corrective queued only with print-receipt",
    async ({ way, invoice, by, filed, prints }) => {
      if (prints) await letTheTillPrintReceipts(venue());
      const b = await booked(invoice, ["Small plate", "Snack"]);
      expect((await steps.billDiscount(b.billId, "3.00")).status).toBe(200);
      const untouched = stored();
      for (const wrong of ["3.99", "4.01"])
        expect(await refund(b, way, wrong)).toEqual({
          status: 409,
          json: {
            code: "advance.keep_changed",
            params: { workingOrderId: b.billId, kept: "4.00" },
          },
        });
      expect(await refund(b, way, "4.00", { override: undefined })).toEqual({
        status: 403,
        json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
      });
      expect(stored()).toEqual(untouched);
      const drawers = drawerJobs();

      const submissionId = randomUUID();
      const send = (more: Record<string, unknown> = {}) =>
        press(
          b,
          {
            submissionId,
            refundDifference: way,
            expectedKept: "4.00",
            outsideNote: " Transfer 28 Dec ",
            ...(by === "PIN" ? {} : { override: undefined }),
            ...more,
          },
          by === "PIN" ? undefined : refunderCookie,
        );
      // The PIN is checked before the write lock only for the right it stands in for.
      const ahead = vi.spyOn(pinCheck, "overrideToCheck");
      const first = await send();
      const rights = ahead.mock.calls.map(([, { permission }]) => permission);
      ahead.mockRestore();
      expect(rights).toEqual(["sale.refund"]);

      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect(first.json).toMatchObject({
        status: "settled",
        total: "6.00",
        outstanding: "0.00",
        overpaid: "0.00",
      });
      const filings = venue().db.all<{ id: string }>(sql`
        select id, corrects_sale_id as corrects, total, (select count(*) from print_jobs
          where sale_id = sales.id and kind = 'document') as documents
        from sales order by rowid desc limit 2`);
      expect(filings).toEqual([
        { id: await bills.restId(b.billId), corrects: null, total: 0, documents: 0 },
        { id: expect.any(String), corrects: b.advanceSaleId, total: -400, documents: +prints },
      ]);
      expect((await bills.filedAs(filings[1]!.id)).kind).toContain(filed);
      expect(drawerJobs() - drawers).toBe(way === "cash" ? 1 : 0);
      expect(
        venue().db.all(sql`select c.reason,
          c.created_at = p.received_at and c.ended_at = p.received_at as at_once,
          (select count(*) from activity_log where subject_id = ${b.billId}
            and kind = 'bill.booking_payment_difference_kept') as kept
          from invoice_corrections c join bill_payments p using (submission_id)
          where submission_id = ${submissionId}`),
      ).toEqual([{ reason: OVERPAID_REFUND_REASON.es, at_once: 1, kept: 0 }]);
      await expectHeldAndDeclared(b, 600);
      expect(venue().db.all(sql`select note from refunds order by rowid desc limit 1`)).toEqual([
        { note: way === "cash" ? null : "Transfer 28 Dec" },
      ]);

      const after = stored();
      expect(await send()).toEqual(first);
      expect(stored()).toEqual(after);
      for (const other of [
        { refundDifference: undefined, keepDifference: true },
        { refundDifference: way === "cash" ? "outside_waitron" : "cash" },
        { expectedKept: "3.00" },
        { drawer: "none" },
        ...(way === "cash" ? [] : [{ outsideNote: "Transfer 29 Dec" }, { outsideNote: undefined }]),
      ])
        expect(await send(other)).toEqual({
          status: 409,
          json: { code: "submission.id_reused", params: { submissionId } },
        });
      expect((await reopenInPlace(venue(), b.billId)).status).toBe(200);
      const reopened = stored();
      expect((await send()).status).toBe(200);
      expect(stored()).toEqual(reopened);
    },
  );

  it.each([
    { meal: ["Side"], paid: "10.00", guests: "2.00", back: "6.00", document: 400, held: 600 },
    {
      meal: ["Side", "Snack"],
      paid: "10.20",
      guests: "9.00",
      back: "9.20",
      document: 100,
      held: 1000,
    },
  ])(
    "the guests' $guests stays: two tills at once give $back of the booking's $paid back once",
    async ({ meal, paid, guests, back, document, held }) => {
      const b = await booked("full", meal, paid);
      expect((await bills.cash(b.billId, guests)).status).toBe(200);
      const drawers = drawerJobs();

      const body = { refundDifference: "cash", expectedKept: back };
      const both = await Promise.all([press(b, body), press(b, body, refunderCookie)]);

      expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(drawerJobs() - drawers).toBe(1);
      expect(documentOf(b)).toBe(document);
      expect(bills.keptAndDeclared(b.billId).declared).toBe(held);
      await expectHeldAndDeclared(b, held);
      const given = venue().db.all(sql`select r.applied_amount as amount, t.sale_id as sale
        from refunds r join tenders t on t.id = r.tender_id
        where t.sale_id in (${b.advanceSaleId}, ${await bills.restId(b.billId)})`);
      expect(given).toEqual([{ amount: Math.round(Number(back) * 100), sale: b.advanceSaleId }]);
    },
  );

  it("leaves nothing stored when the bill's invoice cannot be filed, and goes through afterwards", async () => {
    const b = await booked("ticket");
    const before = stored();
    venue().db.run(
      sql.raw(`create trigger stop_bill before insert on sales
        when new.working_order_id = '${b.billId}' begin select raise(abort, 'stopped'); end`),
    );
    const refused = await refund(b, "cash", "4.00");
    venue().db.run(sql`drop trigger stop_bill`);

    expect(refused.status).toBe(500);
    expect(stored()).toEqual(before);
    expect((await refund(b, "cash", "4.00")).status).toBe(200);
    await expectHeldAndDeclared(b, 600);
  });

  it("on a ticket made a full invoice, waits for a correction open on either, then corrects the full invoice", async () => {
    const madeFull = async () => {
      const b = await booked("ticket");
      const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
      return { ...b, ...(await makeFullInvoice(venue().app, cookie, b.advanceSaleId)) };
    };
    for (const document of ["advanceSaleId", "invoiceSaleId"] as const) {
      const waiting = await madeFull();
      await openCorrectionOn(waiting[document]);
      const before = stored();
      expect(await refund(waiting, "cash", "4.00")).toMatchObject({
        status: 409,
        json: {
          code: "invoice_correction.already_open",
          params: { saleId: waiting[document] },
        },
      });
      expect(stored()).toEqual(before);
    }

    const b = await madeFull();
    expect((await refund(b, "cash", "4.00")).status).toBe(200);

    const [corrective] = await bills.correctivesAgainst(b.invoiceSaleId);
    expect(await bills.filedAs(corrective!.id)).toMatchObject({ kind: "R1 S", total: "6.00" });
    expect(await statusOf(venue(), b.billId)).toBe("settled");
    expect(await bills.integrityIssues()).toEqual([]);
  });

  it("with a round saved but not sent, corrects the document at once and leaves the bill open owing 0.00", async () => {
    const b = await booked();
    const partyId = await partyOf(b.billId);
    await inTx(venue(), (tx) =>
      saveDraftForTest(tx, partyId, venue().operatorId, {
        billId: b.billId,
        draftId: null,
        revision: 0,
        lines: [{ menuItemId: at.offerFor("Snack"), quantity: "1" }],
      }),
    );

    expect(await refund(b, "outside_waitron", "4.00")).toMatchObject({
      status: 200,
      json: { status: "open", received: "6.00", outstanding: "0.00", overpaid: "0.00" },
    });
    expect(documentOf(b)).toBe(600);
  });

  it("goes back while another bill of the table is open, which stays open", async () => {
    const b = await booked("full", ["Side", "Snack"]);
    const other = await inTx(venue(), (tx) =>
      splitPartyBill(tx, venue().cfg, b.billId, [{ lineNo: 2 }]),
    );

    expect(await refund(b, "cash", "4.00")).toMatchObject({ status: 200 });

    expect(await statusOf(venue(), b.billId)).toBe("settled");
    expect(await statusOf(venue(), other.billId)).toBe("open");
    await expectHeldAndDeclared(b, 600);
  });

  it("a device that takes no cash is refused only Cash, writing nothing", async () => {
    const b = await booked();
    venue().db.run(sql`update device_profiles set capabilities =
      (select json_group_array(value) from json_each(capabilities) where value <> 'take-cash')
      where name = 'Cash till'`);
    const before = stored();
    const ask = { expectedKept: "4.00" };

    expect(
      await press(b, { ...ask, refundDifference: "cash" }, venue().cookieNoCard),
    ).toMatchObject({ status: 403, json: { code: "device.cash_not_allowed" } });
    expect(stored()).toEqual(before);
    const override = { personId: venue().adminId, pin: "1234" };
    for (const [bill, body] of [
      [b, { ...ask, refundDifference: "outside_waitron" }],
      [await booked(), { ...ask, keepDifference: true, override }],
      [await booked("full", ["Side", "Snack"]), {}],
    ] as const)
      expect(await press(bill, body, venue().cookieNoCard)).toMatchObject({
        status: 200,
        json: { status: "settled" },
      });
  });

  const drawer = "chosen";
  const changed = [409, "drawer.assignment_changed"];
  it.each([
    { till: "with its own drawer", ask: { drawer: "none" }, says: changed },
    { till: "without a drawer", ask: {}, says: changed },
    { till: "without a drawer", ask: { drawer: randomUUID() }, says: changed },
    { till: "without a drawer", ask: { drawer }, says: [200, -400] },
    { till: "without a drawer", ask: { drawer: "none" }, says: [200] },
    { till: "without a drawer", ask: { outside: true }, says: [200] },
    { till: "without a drawer", ask: { outside: true, drawer }, says: changed },
    { till: "that may not open one", ask: {}, says: [400, "drawer.no_printer"] },
    { till: "that may not open one", ask: { drawer }, says: changed },
  ])(
    "a till $till asked $ask answers $says, as the bill's own Refund does",
    async ({ till, ask, says }) => {
      const b = await booked();
      const own = await booked("full", ["Side", "Snack"]);
      expect((await press(own, {})).json).toMatchObject({ status: "settled" });
      expect((await reopenInPlace(venue(), own.billId)).status).toBe(200);
      expect((await steps.billDiscount(own.billId, "4.00")).status).toBe(200);
      const { db, deviceId, device2Id } = venue();
      const { printer } = db.get<{ printer: string }>(
        sql`select cash_drawer_printer_id as printer from devices where id = ${deviceId}`,
      )!;
      db.run(sql`update devices set cash_drawer_printer_id = ${printer} where id = ${device2Id}`);
      const chosen = "drawer" in ask && { drawer: ask.drawer === drawer ? printer : ask.drawer };
      const outside = "outside" in ask;
      const paid = db.get<{ id: string }>(
        sql`select id from bill_payments where working_order_id = ${own.billId}`,
      )!.id;
      const refunds = {
        step: () => refund(b, outside ? "outside_waitron" : "cash", "4.00", { ...chosen }),
        own: () =>
          steps.refund(own.billId, paid, "4.00", {
            ...{ overpaid: true, ...chosen, ...(outside && { outside }) },
          }),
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

  it.each([
    [{ refundDifference: "cash", expectedKept: "4.00", keepDifference: true }, "refundDifference"],
    [{ refundDifference: "card", expectedKept: "4.00" }, "refundDifference"],
    [{ refundDifference: "cash" }, "expectedKept"],
    [{ refundDifference: "cash", expectedKept: "4.00", drawer: 5 }, "drawer"],
  ])("refuses %j as malformed, writing nothing", async (body, field) => {
    const b = await booked();
    const before = stored();

    expect(await press(b, body)).toMatchObject({ status: 400, json: { params: { field } } });
    expect(stored()).toEqual(before);
  });
});
