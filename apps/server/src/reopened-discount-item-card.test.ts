import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAttempting, payments } from "@waitron/payments";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { partyRevisionOf, refundAsManager, send, type BillVenue } from "./testing/bill-venue.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
} from "./testing/corrected-bills.js";
import { inTx } from "./testing/party-venue.js";
import { discountSpecLine, specDeps, specLineId } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";

// One dish of a reopened, paid and discounted bill paid for by itself on the reader: the payment
// closes the reopened bill, which files what left it.
let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);
const venue = () => corrected.venue;
const post = (path: string, body: object) =>
  send(corrected.app, corrected.cookie, "POST", `/api/working-orders/${path}`, body);

const revisionOf = (billId: string) => inTx(venue(), (tx) => readOrderRevision(tx, billId));
const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: null }));

/** Bills made since the case began, oldest first. */
let from = { bill: 0, refund: 0 };
beforeEach(() => {
  [from] = venue().db.all<typeof from>(sql`select
    (select coalesce(max(rowid), 0) from working_orders) as bill,
    (select coalesce(max(rowid), 0) from refunds) as refund`) as [typeof from];
});

const euros = (cents: number) => (cents / 100).toFixed(2);

/** For each bill of the case, the gross it charges and the gross filed for it by VAT rate, and the
 * money the venue keeps of all its payments. */
function ledger() {
  const { db } = venue();
  const bills = db.all<{ id: string; status: string }>(
    sql`select id, status from working_orders where rowid > ${from.bill} order by rowid`,
  );
  const byRate = (rows: { rate: number; gross: number }[]) =>
    Object.fromEntries(
      rows.filter(({ gross }) => gross !== 0).map((r) => [r.rate / 100, euros(r.gross)]),
    );
  const [{ kept }] = db.all<{ kept: number }>(sql`select
      (select coalesce(sum(applied), 0) from bill_payments paid join working_orders o on o.id = paid.working_order_id
        where o.rowid > ${from.bill} and paid.state = 'received')
      - (select coalesce(sum(back.applied_amount), 0) from refunds back
        where back.rowid > ${from.refund} and back.state = 'completed') as kept`) as [
    { kept: number },
  ];
  return {
    kept: euros(kept),
    bills: bills.map(({ id, status }) => ({
      status,
      charged: byRate(
        db.all(sql`select case name when 'Lemonade' then 2100 else 1000 end as rate,
          sum(line_total) as gross from working_order_lines
          where working_order_id = ${id} group by 1 order by 1`),
      ),
      filed: byRate(
        db.all(sql`select line.vat_rate as rate, sum(line.line_gross) as gross
          from sales own join sales s on s.id = own.id or s.corrects_sale_id = own.id
          join sale_lines line on line.sale_id = s.id
          where own.working_order_id = ${id} group by line.vat_rate order by line.vat_rate`),
      ),
    })),
  };
}

const print = async ({ tabId }: Bill) =>
  post(`${tabId}/close-reopened`, {
    how: "print",
    expectedRevision: await revisionOf(tabId),
  });

/** A Paella, a Tarta and a Lemonade taken away, the Lemonade at 21% VAT, 10% off the bill, paid in
 * cash; reopened. */
async function reopenedWithTenOff() {
  const bill = await steps.bill(
    ["Paella", "Tarta", "Lemonade"].map((name) => ({ name, quantity: "1" })),
    "takeaway",
  );
  await discountSpecLine(corrected.spec, bill.tabId, null, 1000);
  await steps.payRest(bill);
  const reopened = await post(`${bill.tabId}/reopen`, {
    expectedRevision: await revisionOf(bill.tabId),
  });
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  return bill;
}

/** Pays for the bill's Paella on the reader, which answers `outcome`. */
async function payPaella(bill: Bill, outcome: "captured" | "declined" | "attempting") {
  const lineId = await specLineId(corrected.spec, bill.tabId, "Paella");
  const body = { picks: [{ lineId }], method: "card", entry: "reader" };
  const preview = await post(`${bill.tabId}/item-payments/preview`, body);
  expect(preview.status, JSON.stringify(preview.json)).toBe(200);
  return post(`${bill.tabId}/item-payments`, {
    ...body,
    submissionId: randomUUID(),
    partyId: bill.partyId,
    expectedPartyRevision: await partyRevisionOf(venue() as unknown as BillVenue, bill.tabId),
    expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, bill.tabId))],
    applied: preview.json.total,
    tip: "0.00",
    simulationOutcome: outcome,
  });
}

/** The bank says whether the waiting card was charged, and the box's next pass learns it. */
async function answerLate(charged: boolean) {
  const [card] = venue().db.all<{ provider: string; paymentRef: string }>(
    sql`select provider, payment_ref as paymentRef from payments where state = 'attempting'`,
  );
  const at = venue().clock.now().instant;
  await inTx(venue(), async (tx) =>
    charged
      ? captureAttempting(tx, { ...card!, externalRef: randomUUID(), settledAt: at })
      : tx
          .update(payments)
          .set({
            state: "failed",
            resolutionOutcome: "failed",
            resolutionCancelledAtProvider: true,
            resolutionProviderStatus: "canceled",
            resolvedAt: at.toISOString(),
          })
          .where(eq(payments.paymentRef, card!.paymentRef)),
  );
  await settlePendingBillPayments({ ...specDeps(corrected.spec), cfg: venue().cfg });
}

/** Gives back in cash what the bill took too much of. */
async function giveExtraBack({ tabId }: Bill) {
  const { overpaid, payments: paid } = await balanceOf(tabId);
  const till = { app: corrected.app, cookie: corrected.cookie, adminId: corrected.ownerId };
  const back = await refundAsManager(till, tabId, paid[0]!.id, overpaid, { overpaid: true });
  expect(back.status, JSON.stringify(back.json)).toBe(200);
}

const same = (rates: Record<string, string>, status = "settled") => ({
  status,
  charged: rates,
  filed: rates,
});
const PAELLA_PAID = same({ 10: "18.00" });
const REST_AT_TEN_OFF = same({ 10: "13.50", 21: "3.15" });
const REST_AT_LIST = same({ 10: "15.00", 21: "3.50" });
const EMPTIED = { status: "abandoned", charged: {}, filed: {} };

describe("the Paella of a reopened 38.50 bill with 10% off, 34.65 paid, paid for on the reader", () => {
  it("files the bill without it once the card is taken at once, and Print has nothing left to close", async () => {
    const bill = await reopenedWithTenOff();

    expect((await payPaella(bill, "captured")).json).toMatchObject({
      payment: { outcome: "received", payment: { applied: "18.00" } },
    });

    expect(ledger()).toEqual({ kept: "52.65", bills: [REST_AT_TEN_OFF, PAELLA_PAID] });
    expect(await print(bill)).toMatchObject({ status: 409, json: { code: "bill.not_reopened" } });
    await giveExtraBack(bill);
    expect(ledger()).toEqual({ kept: "34.65", bills: [REST_AT_TEN_OFF, PAELLA_PAID] });
  });

  it("puts it back with its 10% when the card is declined, and Print files nothing", async () => {
    const bill = await reopenedWithTenOff();

    expect((await payPaella(bill, "declined")).json).toMatchObject({
      payment: { outcome: "declined" },
    });

    expect((await balanceOf(bill.tabId)).outstanding).toBe("0.00");
    expect(await print(bill)).toMatchObject({ status: 200 });
    expect(ledger()).toEqual({
      kept: "34.65",
      bills: [same({ 10: "31.50", 21: "3.15" }), EMPTIED],
    });
  });

  it.each(["before", "after"] as const)(
    "files the same when the card's answer comes late, Print pressed %s it",
    async (when) => {
      const bill = await reopenedWithTenOff();
      expect((await payPaella(bill, "attempting")).json).toMatchObject({
        payment: { outcome: "timeout" },
      });
      if (when === "before") expect(await print(bill)).toMatchObject({ status: 200 });

      await answerLate(true);

      if (when === "after")
        expect(await print(bill)).toMatchObject({ json: { code: "bill.not_reopened" } });
      expect(ledger()).toEqual({ kept: "52.65", bills: [REST_AT_TEN_OFF, PAELLA_PAID] });
      await giveExtraBack(bill);
      expect(ledger()).toEqual({ kept: "34.65", bills: [REST_AT_TEN_OFF, PAELLA_PAID] });
    },
  );

  it("puts it back when the late answer is that nothing was charged", async () => {
    const bill = await reopenedWithTenOff();
    await payPaella(bill, "attempting");

    await answerLate(false);

    expect((await balanceOf(bill.tabId)).outstanding).toBe("0.00");
    expect(await print(bill)).toMatchObject({ status: 200 });
    expect(ledger()).toEqual({
      kept: "34.65",
      bills: [same({ 10: "31.50", 21: "3.15" }), EMPTIED],
    });
  });

  it.each(["before", "after"] as const)(
    "files the rest at list price when the 10% is removed while the card waits, Print pressed %s the answer",
    async (when) => {
      const bill = await reopenedWithTenOff();
      await payPaella(bill, "attempting");
      await steps.removeDiscounts(bill);
      if (when === "before") expect(await print(bill)).toMatchObject({ status: 200 });

      await answerLate(true);

      if (when === "after")
        expect(await print(bill)).toMatchObject({ json: { code: "bill.not_reopened" } });
      expect(ledger()).toEqual({ kept: "52.65", bills: [REST_AT_LIST, PAELLA_PAID] });
      await giveExtraBack(bill);
      expect(ledger()).toEqual({ kept: "36.50", bills: [REST_AT_LIST, PAELLA_PAID] });
    },
  );

  it("puts it back when the 10% is removed while the card waits and nothing was charged", async () => {
    const bill = await reopenedWithTenOff();
    await payPaella(bill, "attempting");
    await steps.removeDiscounts(bill);

    await answerLate(false);

    expect(await steps.payRest(bill)).toBe("3.85");
    expect(ledger()).toEqual({
      kept: "38.50",
      bills: [same({ 10: "35.00", 21: "3.50" }), EMPTIED],
    });
  });
});
