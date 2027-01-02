import { guestHistory } from "./guest-order-money.js";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { readFindBill } from "./find-bill-bills.js";
import { splitBill } from "./testing/bill-action-fixture.js";
import {
  adminTillCookie,
  makeFullInvoice,
  chooseFullInvoice,
  CUSTOMER_TAX_ID,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { OVERPAID_REFUND_REASON } from "./i18n/bill-refund.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  billAdvances,
  billPayments,
  invoiceDeliveries,
  workingOrders,
  incidents,
  printJobs,
  refunds,
  sales,
  tenders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import {
  advanceBills,
  printed,
  ownFigures,
  spanish,
  provisionAdvanceVenue,
  type AdvanceVenue,
} from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  refundAsManager,
  seatedWith,
  send,
  statusOf,
  type Answer,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { paperOf } from "./testing/corrected-rows.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  finishTable,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { listTablesWithState } from "./working-order-table-state.js";
import "./errors.js";

// One refund window (plan Task 2c.1): a reopened bill's money is its live total less its advances,
// against what its sale has kept, so a refund given back through a tender counts.
let advanceVenue: AdvanceVenue;
let flan: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    flan = await inTx(advanceVenue.venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      const product = await createProduct(tx, {
        categoryId: categoryId!,
        name: "Flan",
        customerName: { es: "Flan (customer)" },
        kitchenName: "FLAN",
        pricingUnit: "each",
        unitPrice: "6.50",
      });
      return (await offerProducts(tx, { zone: "tables" })).offerFor(product.id);
    });
  },
});

const venue = () => advanceVenue.venue;
const { pay, refund, settledCardBill, reopenedWithDiscount, discountDish, closeReopenedByPrint } =
  settledBillSteps(venue);
const {
  stage,
  seated,
  cardDeposit,
  tenderOf,
  refundsOf,
  depositCardRefund,
  backOutFiled,
  advance,
  giveBack,
  caption,
  advanceFacts,
  readTicket,
  restId,
  sweep,
  correctionsOf,
  readCorrection,
  correctivesAgainst,
  recordBreakdown,
  filedAs,
  seatedTakeaway,
} = advanceBills(() => advanceVenue);

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

const moneyOf = async (billId: string) =>
  (await inTx(venue(), (tx) => reopenedBillMoney(tx, [billId]))).get(billId);

const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));

/** The bill as the till's party read answers it. */
async function partyBillOf(partyId: string, billId: string) {
  const read = await send(venue().app, venue().cookie, "GET", `/api/parties/${partyId}/bills`);
  ok(read);
  return (read.json as unknown as Record<string, unknown>[]).find(
    (bill) => bill.workingOrderId === billId,
  )!;
}

/** Adds one €6.50 Flan to the bill and sends it, through the till's routes. */
async function sendFlan(partyId: string, billId: string) {
  const saved = await send(venue().app, venue().cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
    lines: [{ menuItemId: flan, quantity: "1" }],
  });
  ok(saved);
  const draft = saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/parties/${partyId}/drafts/${draft.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(venue(), billId),
        draftRevision: draft.revision,
        groups: [{ lineIds: [draft.lines[0]!.id], release: "fire" }],
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      },
    ),
  );
}

const close = (bill: string) => pressClose(venue(), venue().cookie, bill);

/** Keep as tip, as a till showing the bill paid `overpaid` over its total asks to keep it all. */
const keepAsTip = (billId: string, overpaid: string) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
    submissionId: randomUUID(),
    overpaid,
  });

describe("the money on a reopened bill", () => {
  it("owes €6.50 once a €6.50 dish is added to a €30 bill paid by card", async () => {
    const { partyId, tabId } = await settledCardBill();
    ok(await reopenInPlace(venue(), tabId));

    await sendFlan(partyId, tabId);

    expect(await moneyOf(tabId)).toEqual({ due: 3650, kept: 3000, owed: 650 });
    expect(await balanceOf(tabId)).toMatchObject({
      status: "open",
      total: "36.50",
      received: "30.00",
      outstanding: "6.50",
      overpaid: "0.00",
    });
    const read = await partyBillOf(partyId, tabId);
    expect(read).toMatchObject({ reopened: true, total: "36.50", outstanding: "6.50" });
    expect(read).not.toHaveProperty("overpaid");
  });

  it("takes the €6.50 it owes in cash as a received payment no tender names", async () => {
    const { partyId, tabId } = await settledCardBill();
    ok(await reopenInPlace(venue(), tabId));
    await sendFlan(partyId, tabId);
    const tendersBefore = await venue().db.$count(tenders);

    const cashId = await pay(tabId, "cash", "6.50");

    const [row] = await inTx(venue(), (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, cashId)),
    );
    expect(row).toMatchObject({ state: "received", applied: 650, tip: 0 });
    expect(await venue().db.$count(tenders)).toBe(tendersBefore);
    expect(
      await inTx(venue(), (tx) =>
        tx.select().from(tenders).where(eq(tenders.billPaymentId, cashId)),
      ),
    ).toEqual([]);
    expect(await moneyOf(tabId)).toEqual({ due: 3650, kept: 3650, owed: 0 });
  });

  it("is €9.50 overpaid once €9.50 is taken off a €30 bill paid by card", async () => {
    const { partyId, tabId } = await settledCardBill();

    await reopenedWithDiscount(tabId);

    expect(await moneyOf(tabId)).toEqual({ due: 2050, kept: 3000, owed: -950 });
    expect(await balanceOf(tabId)).toMatchObject({
      total: "20.50",
      received: "30.00",
      outstanding: "-9.50",
      overpaid: "9.50",
    });
    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      total: "20.50",
      outstanding: "0.00",
      overpaid: "9.50",
      stillOwed: "-9.50",
    });
  });

  it("is listed owing €10, reopened after €10 of a €30 bill went back to its card", async () => {
    const { partyId, tabId, cardId } = await settledCardBill();
    ok(await refund(tabId, cardId, "10.00"));

    ok(await reopenInPlace(venue(), tabId));

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      outstanding: "10.00",
      stillOwed: "10.00",
    });
  });

  it("owes nothing on a €72 meal with a €20 advance taken off and €52 by card, reopened", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await pay(billId, "card", "52.00");
    expect(await statusOf(venue(), billId)).toBe("settled");

    ok(await reopenInPlace(venue(), billId));

    expect(await moneyOf(billId)).toEqual({ due: 5200, kept: 5200, owed: 0 });
    expect(await balanceOf(billId)).toMatchObject({
      total: "72.00",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${billId}/close-reopened`,
        { how: "unchanged", expectedRevision: await billRevisionOf(venue(), billId) },
      ),
    );
    const paid = await send(
      venue().app,
      venue().cookie,
      "GET",
      "/api/transactions?type=paid&preset=any",
    );
    expect(paid.json.rows).toContainEqual(
      expect.objectContaining({
        saleId: await restId(billId),
        amount: "52.00",
        methods: [{ method: "card", last4: null }],
      }),
    );
  });

  it.each(["10.00", "60.00"])(
    "owes nothing on that meal reopened after €%s of goodwill, and closes filing nothing (€60 takes the advance off it)",
    async (goodwill) => {
      const billId = await seated("Grill for two");
      await advance(billId, "20.00");
      await pay(billId, "cash", "52.00");
      await giveBack(await restId(billId), goodwill);
      ok(await reopenInPlace(venue(), billId));
      const filed = fiscalRecordCount(venue());

      const kept = 5200 - Number(goodwill) * 100;
      expect(await moneyOf(billId)).toEqual({ due: kept, kept, owed: 0 });
      expect(await balanceOf(billId)).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
      ok(
        await send(
          venue().app,
          venue().cookie,
          "POST",
          `/api/working-orders/${billId}/close-reopened`,
          { how: "unchanged", expectedRevision: await billRevisionOf(venue(), billId) },
        ),
      );
      expect(fiscalRecordCount(venue())).toBe(filed);
    },
  );

  it("owes and is overpaid nothing when reopened again after a refund put its money right", async () => {
    const { partyId, tabId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    ok(await refund(tabId, cardId, "9.50", { overpaid: true }));
    ok(await close(tabId));
    expect(await statusOf(venue(), tabId)).toBe("settled");

    ok(await reopenInPlace(venue(), tabId));

    expect(await moneyOf(tabId)).toEqual({ due: 2050, kept: 2050, owed: 0 });
    expect(await balanceOf(tabId)).toMatchObject({
      total: "20.50",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    const read = await partyBillOf(partyId, tabId);
    expect(read).toMatchObject({ total: "20.50", outstanding: "0.00" });
    expect(read).not.toHaveProperty("overpaid");
  });

  it("takes €6.50 in cash for a dish added after €9.50 was taken off and given back to the card", async () => {
    const { partyId, tabId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    const given = await refund(tabId, cardId, "9.50", { overpaid: true });
    expect(given.json).toMatchObject({ refund: { state: "completed" } });
    ok(await close(tabId));
    ok(await reopenInPlace(venue(), tabId));
    await sendFlan(partyId, tabId);

    const cashId = await pay(tabId, "cash", "6.50");

    const [row] = await inTx(venue(), (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, cashId)),
    );
    expect(row).toMatchObject({ state: "received", applied: 650 });
    expect(await moneyOf(tabId)).toEqual({ due: 2700, kept: 2700, owed: 0 });
  });

  it("refunds a tip kept after reopening only as tip money", async () => {
    const { tabId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    ok(await keepAsTip(tabId, "9.50"));
    expect(await refund(tabId, cardId, "20.51")).toMatchObject({
      status: 422,
      json: { code: "bill.refund_exceeds_payment", params: { applied: "20.50", tip: "9.50" } },
    });
    ok(await refund(tabId, cardId, "0.00", { tip: "9.50" }));
    expect(await moneyOf(tabId)).toEqual({ due: 2050, kept: 2050, owed: 0 });
  });

  it("shows only the kept tip left after each refund when Finish reads the table again", async () => {
    const { partyId, tabId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    ok(await keepAsTip(tabId, "9.50"));
    ok(await close(tabId));
    expect(await partyBillOf(partyId, tabId)).toMatchObject({ keptTip: "9.50" });
    ok(await refund(tabId, cardId, "0.00", { tip: "3.00" }));
    expect(await partyBillOf(partyId, tabId)).toMatchObject({ keptTip: "6.50" });
    ok(await refund(tabId, cardId, "0.00", { tip: "6.50" }));
    expect(await partyBillOf(partyId, tabId)).not.toHaveProperty("keptTip");
  });

  it("requires the whole extra including the receipted advance", async () => {
    const id = await seated("Salad bowl");
    await advance(id, "10.00");
    await pay(id, "cash", "5.00");
    // Seed a price below the advance without asking the till to allow that edit.
    venue().db.run(sql`update working_order_lines set unit_price_gross = 600, line_total = 600
      where working_order_id = ${id}`);
    const before = await balanceOf(id);
    expect(before).toMatchObject({ total: "6.00", overpaid: "9.00" });
    expect(await keepAsTip(id, "5.00")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "9.00" } },
    });
    expect(await balanceOf(id)).toEqual(before);
    ok(await keepAsTip(id, "9.00"));
    expect(await balanceOf(id)).toMatchObject({ total: "6.00", overpaid: "0.00", tips: "9.00" });
  });

  it("keeps as a tip only the €4.50 really overpaid after €5 went back to the first card", async () => {
    const { partyId, tabId, cardId } = await settledCardBill();
    ok(await reopenInPlace(venue(), tabId));
    await sendFlan(partyId, tabId);
    const secondCard = await pay(tabId, "card", "6.50");
    ok(await reopenInPlace(venue(), tabId));
    ok(await discountDish(tabId, "Octopus", "9.50"));
    const given = await refund(tabId, cardId, "5.00");
    expect(given.json).toMatchObject({ refund: { state: "completed" } });
    expect(await moneyOf(tabId)).toEqual({ due: 2700, kept: 3150, owed: -450 });

    expect(await keepAsTip(tabId, "9.50")).toEqual({
      status: 409,
      json: {
        code: "bill.overpaid_changed",
        params: { workingOrderId: tabId, overpaid: "4.50" },
      },
    });
    const kept = await keepAsTip(tabId, "4.50");

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    const [row] = await inTx(venue(), (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, secondCard)),
    );
    expect(row).toMatchObject({ applied: 200, tip: 450 });
    expect(await moneyOf(tabId)).toEqual({ due: 2700, kept: 2700, owed: 0 });
  });

  it("refuses refunding the €20 advance taken off it, as taken off its receipt", async () => {
    const billId = await seated("Grill for two");
    const advanceId = await advance(billId, "20.00");
    await pay(billId, "card", "52.00");
    ok(await reopenInPlace(venue(), billId));
    const [{ paymentId }] = await inTx(venue(), (tx) =>
      tx
        .select({ paymentId: billAdvances.billPaymentId })
        .from(billAdvances)
        .where(eq(billAdvances.advanceSaleId, advanceId)),
    );

    const refused = await refund(billId, paymentId!, "20.00");

    expect(refused).toMatchObject({
      status: 409,
      json: { code: "advance.taken_off_final_invoice", params: { saleId: advanceId } },
    });
  });

  it("is worked out from the live total its caller has read, less its advance, without pricing the bill", async () => {
    const billId = await seated("Grill for two");
    await advance(billId, "20.00");
    await pay(billId, "card", "52.00");
    ok(await reopenInPlace(venue(), billId));

    const read = await inTx(venue(), (tx) =>
      reopenedBillMoney(tx, [billId], new Map([[billId, decimal("70.00")]])),
    );

    expect(read.get(billId)).toEqual({ due: 5000, kept: 5200, owed: -200 });
  });

  it("refuses a second till's €9 payout once €4 has gone back before filing", async () => {
    const billId = await seated("Salad bowl", ["Small plate", "3"]);
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "15.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad bowl", "9.00"));
    const { db } = venue();
    const filed = fiscalRecordCount(venue());
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    const retry = { submissionId: randomUUID(), overpaid: true as const };
    const first = await refund(billId, paymentId, "4.00", retry);
    ok(first);
    const [back] = await db
      .select()
      .from(refunds)
      .where(eq(refunds.submissionId, retry.submissionId));
    expect(back).toMatchObject({
      saleId,
      appliedAmount: 400,
      state: "completed",
      reason: OVERPAID_REFUND_REASON.es,
    });
    expect(await refund(billId, paymentId, "4.00", retry)).toMatchObject({
      status: 200,
      json: { refund: { id: back!.id, state: "completed", appliedAmount: "4.00" } },
    });
    expect(await refund(billId, paymentId, "5.00", retry)).toMatchObject({
      status: 409,
      json: { code: "submission.id_reused" },
    });
    await sweep();
    expect.soft(fiscalRecordCount(venue())).toBe(filed);
    expect
      .soft(
        await db
          .select({ code: incidents.code })
          .from(incidents)
          .where(eq(incidents.saleId, saleId)),
      )
      .not.toContainEqual({ code: "invoice_correction.filing_refused" });
    expect.soft(await balanceOf(billId)).toMatchObject({ overpaid: "5.00" });
    expect(
      await refundAsManager({ ...venue(), cookie: venue().cookie2 }, billId, cashId, "9.00", {
        overpaid: true,
      }),
    ).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "5.00" } },
    });
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect.soft(await balanceOf(billId)).toMatchObject({ outstanding: "0.00", overpaid: "0.00" });
    expect(
      await refundAsManager({ ...venue(), cookie: venue().cookie2 }, billId, cashId, "4.00", {
        overpaid: true,
      }),
    ).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "0.00" } },
    });
  });

  async function partlyRefundedAdvance(method: "cash" | "card") {
    const bill = await seated("Salad bowl", ["Small plate", "3"]);
    const deposit =
      method === "cash" ? await advance(bill, "20.00") : await cardDeposit(bill, "20.00", "reader");
    const later = await pay(bill, method, "15.00");
    const invoice = await restId(bill);
    ok(await reopenInPlace(venue(), bill));
    ok(await discountDish(bill, "Salad bowl", "9.00"));
    const first = (await balanceOf(bill)).payments.find((p) => p.saleId === deposit)!.id;
    ok(await refund(bill, later, "5.00", { overpaid: true }));
    ok(await refund(bill, first, "4.00", { overpaid: true }));
    ok(await close(bill));
    expect(await statusOf(venue(), bill)).toBe("settled");
    return { bill, deposit, invoice, first };
  }

  it.each([
    ["cash", "12.00"],
    ["card", "12.00"],
    ["cash", "10.00"],
  ] as const)(
    "gives goodwill by %s for €%s after a partial advance refund",
    async (method, amount) => {
      const { deposit, invoice } = await partlyRefundedAdvance(method);
      const given = await giveBack(
        invoice,
        amount,
        method === "cash" ? "cash" : await tenderOf(invoice),
      );
      if (method === "card") {
        expect(given.json).toMatchObject({ underWay: { left: "2.00", moneyBack: "10.00" } });
        await depositCardRefund(invoice, deposit, "2.00");
      }
      await sweep();
      const completed = (appliedAmount: number) => ({ appliedAmount, state: "completed" });
      const amounts = async (id: string) =>
        (await refundsOf(id)).sort((a, b) => a.appliedAmount - b.appliedAmount);
      expect(await amounts(invoice)).toEqual([completed(500), completed(1000)]);
      const crosses = amount === "12.00";
      expect(await amounts(deposit)).toEqual(
        crosses ? [completed(200), completed(400)] : [completed(400)],
      );
      expect(await backOutFiled(invoice, [deposit])).toMatchObject({
        table: [
          { kind: "R5 S", total: "10.00" },
          crosses ? { kind: "R5 S", total: "14.00" } : { kind: "R5 I", total: "-10.00" },
        ],
        advances: [
          crosses
            ? [{ kind: "R5 S", total: "16.00" }, { total: "-16.00" }]
            : [{ kind: "R5 S", total: "16.00" }],
        ],
      });
    },
  );

  it("closes unchanged on the next reopening after a €4 advance reversal", async () => {
    const billId = await seated("Salad bowl", ["Small plate", "3"]);
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "15.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad bowl", "9.00"));
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await close(billId));
    const filed = fiscalRecordCount(venue());
    ok(await reopenInPlace(venue(), billId));
    expect
      .soft(await inTx(venue(), (tx) => readFindBill(tx, billId)))
      .toMatchObject({ paid: "26.00" });
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${billId}/close-reopened`,
        {
          how: "unchanged",
          expectedRevision: await billRevisionOf(venue(), billId),
        },
      ),
    );
    expect(fiscalRecordCount(venue())).toBe(filed);
  });

  const printReopened = async (billId: string) =>
    send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how: "print",
      expectedRevision: await billRevisionOf(venue(), billId),
    });

  it.each(["missing", "failed", "done", "failed correction"] as const)(
    "prints the full invoice after reopening when the first job is %s",
    async (first) => {
      const bill = await seated("Wine box");
      const { db } = venue();
      await advance(bill, "22.00");
      await chooseFullInvoice(venue(), bill);
      await pay(bill, "cash", "3.00");
      const saleId = await restId(bill);
      const finish = async (id: string, done: boolean) => {
        await db
          .update(printJobs)
          .set({ status: done ? "done" : "failed", attempts: MAX_DELIVERY_ATTEMPTS })
          .where(eq(printJobs.saleId, id));
        const rows = await db
          .update(invoiceDeliveries)
          .set({ status: done ? "sent" : "failed", reportedAt: new Date().toISOString() })
          .where(eq(invoiceDeliveries.saleId, id))
          .returning();
        expect(rows).toMatchObject([{ medium: "receipt", designation: "original" }]);
      };
      const copy = first === "done" || first === "failed correction";
      if (first !== "missing") {
        ok(await reopenInPlace(venue(), bill));
        ok(await printReopened(bill));
        await finish(saleId, copy);
      }
      const queued = async (id: string) =>
        (
          await db
            .select({ copy: printJobs.receiptCopy, state: printJobs.status })
            .from(printJobs)
            .where(eq(printJobs.saleId, id))
        ).filter((job) => job.state === "queued");
      if (first === "failed correction") {
        ok(await reopenInPlace(venue(), bill));
        await sendFlan(
          (await db.select().from(workingOrders).where(eq(workingOrders.id, bill)))[0]!.partyId!,
          bill,
        );
        ok(await printReopened(bill));
        const [correction] = await correctivesAgainst(saleId);
        const [filed] = await db.select().from(sales).where(eq(sales.id, correction!.id));
        expect(filed!.restatesSaleId).toBe(saleId);
        await finish(correction!.id, false);
      }
      ok(await reopenInPlace(venue(), bill));
      ok(await printReopened(bill));
      const restated = first === "failed correction";
      expect(await queued(saleId)).toEqual(restated ? [] : [{ copy, state: "queued" }]);
      expect(await db.$count(printJobs, eq(printJobs.saleId, saleId))).toBe(
        first === "missing" || restated ? 1 : 2,
      );
      if (first === "failed correction") {
        const [correction] = await correctivesAgainst(saleId);
        expect(await queued(correction!.id)).toEqual([{ copy: false, state: "queued" }]);
      }
    },
  );

  it.each([
    ["before", "cash"],
    ["after", "cash"],
    ["before", "card"],
    ["after", "card"],
  ] as const)("returns an excess after goodwill %s Print by %s", async (when, method) => {
    const { bill, deposit, invoice, first } = await partlyRefundedAdvance(method);
    await giveBack(invoice, "12.00", method === "cash" ? "cash" : await tenderOf(invoice));
    if (method === "card") await depositCardRefund(invoice, deposit, "2.00");
    await sweep();
    ok(await reopenInPlace(venue(), bill));
    ok(await discountDish(bill, "Small plate", "3.00"));
    if (when === "after") ok(await printReopened(bill));
    expect(await balanceOf(bill)).toMatchObject({ overpaid: "3.00" });
    if (when === "before" && method === "cash") {
      const balance = await balanceOf(bill);
      expect(balance).toMatchObject({ total: "23.00", alreadyRefunded: "12.00" });
      const { history } = await inTx(venue(), (tx) => guestHistory(tx, balance, {}));
      expect(history).toMatchObject({
        total: "11.00",
        reduction: "12.00",
        payments: [
          { applied: "20.00", refunds: [{ appliedAmount: "4.00" }, { appliedAmount: "2.00" }] },
          { applied: "15.00", refunds: [{ appliedAmount: "5.00" }, { appliedAmount: "10.00" }] },
        ],
      });
    }
    const filed = fiscalRecordCount(venue());
    const request = { submissionId: randomUUID(), overpaid: true } as const;
    ok(await refund(bill, first, "3.00", request));
    ok(await refund(bill, first, "3.00", request));
    ok(await close(bill));
    expect(await balanceOf(bill)).toMatchObject({ overpaid: "0.00", received: "11.00" });
    expect(fiscalRecordCount(venue())).toBe(filed + (when === "before" ? 1 : 0));
    expect(await statusOf(venue(), bill)).toBe("settled");
    expect(await refund(bill, first, "3.00", { overpaid: true })).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "0.00" } },
    });
    expect(await refundsOf(deposit)).toHaveLength(3);
  });

  it("refuses a separate filing, and asks for €5 more back after another dish is cancelled", async () => {
    const billId = await seated("Salad", "Small plate", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "5.00");
    ok(await reopenInPlace(venue(), billId));
    const command = {
      expectedPartyRevision: await partyRevisionOf(venue(), billId),
      operatorId: venue().operatorId,
    };
    await expect(
      inTx(venue(), (tx) => splitBill(tx, venue().cfg, billId, [{ lineNo: 3 }], command)),
    ).rejects.toMatchObject({ code: "bill.below_advances" });
    await cancelDish(billId, 3);
    expect(await printReopened(billId)).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid" },
    });
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
    const paid = () => inTx(venue(), (tx) => readFindBill(tx, billId));
    expect.soft(await paid()).toMatchObject({ paid: "21.00" });
    const [request] = await correctionsOf(saleId);
    const { app, cookie, adminId, db } = venue();
    const override = { personId: adminId, pin: "1234" };
    const filed = fiscalRecordCount(venue());
    expect
      .soft(
        await send(app, cookie, "POST", `/api/invoice-corrections/${request!.id}/file`, {
          expectedSplit: [{ rate: "10.00", base: "3.64", tax: "0.36" }],
          override,
        }),
      )
      .toMatchObject({ status: 409, json: { code: "bill.reopened" } });
    expect.soft(fiscalRecordCount(venue())).toBe(filed);
    expect(
      await cancelItemHttp(db, app, cookie, billId, 2, undefined, {
        reasonId: await inTx(venue(), cancelReasonId),
        approver: override,
      }),
    ).toMatchObject({ status: 200 });
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "10.00" });
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await refund(billId, paymentId, "5.00", { overpaid: true }));
    ok(await close(billId));
    expect(await balanceOf(billId)).toMatchObject({ received: "11.00", overpaid: "0.00" });
    expect(await statusOf(venue(), billId)).toBe("settled");
  });

  it("resumes a pending advance refund and replays its failure on the same request", async () => {
    const billId = await seated("Salad", "Small plate", "Soup bowl");
    const saleId = await cardDeposit(billId, "20.00", "reader");
    await pay(billId, "cash", "5.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad", "9.00"));
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    venue().card.scriptNextRefund({
      made: "failed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    const request = { overpaid: true, submissionId: randomUUID() } as const;
    const retry = () => refund(billId, paymentId, "4.00", request);
    const first = await retry();
    expect(first.json).toMatchObject({ refund: { state: "pending" } });
    const id = (first.json.refund as { id: string }).id;
    for (let n = 0; n < 2; n++)
      expect(await retry()).toMatchObject({
        status: 200,
        json: { refund: { id, state: "failed" } },
      });
  });

  it.each(["completed", "failed"] as const)(
    "settles once after a late card outcome of %s",
    async (made) => {
      const billId = await seated("Salad", "Small plate", "Soup bowl");
      const saleId = await cardDeposit(billId, "20.00", "reader");
      const cashId = await pay(billId, "cash", "5.00");
      ok(await reopenInPlace(venue(), billId));
      ok(await discountDish(billId, "Salad", "9.00"));
      ok(await refund(billId, cashId, "5.00", { overpaid: true }));
      const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
      const filed = fiscalRecordCount(venue());
      const { card, db, backend, clock, cfg, pool, app, cookie, adminId } = venue();
      card.scriptNextRefund({ made, answer: { kind: "uncertain", reason: "timeout" } });
      const asked = await refund(billId, paymentId, "4.00", { overpaid: true });
      expect(asked.json).toMatchObject({ refund: { state: "pending" } });
      expect(await printReopened(billId)).toMatchObject({
        status: 409,
        json: { code: "bill.refund_in_progress", params: { workingOrderId: billId } },
      });
      await sweep();
      expect(fiscalRecordCount(venue())).toBe(filed);
      await recoverTenderRefunds({
        admission: testTradingAdmission(),
        db,
        backend,
        clock,
        cfg,
        refundProviderFor: (name) => pool.get(name),
      });
      if (made === "failed") {
        expect(await correctionsOf(saleId)).toMatchObject([{ state: "discarded" }]);
        expect(await balanceOf(billId)).toMatchObject({ overpaid: "4.00" });
        const url = `/api/working-orders/${billId}/payments/${paymentId}/refunds`;
        const body = {
          submissionId: randomUUID(),
          appliedAmount: "4.00",
          tipAmount: "0.00",
          reason: "Extra",
          overpaid: true,
          cashInstead: true,
        };
        expect(await send(app, cookie, "POST", url, body)).toMatchObject({
          status: 403,
          json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
        });
        ok(
          await send(app, cookie, "POST", url, {
            ...body,
            override: { personId: adminId, pin: "1234" },
          }),
        );
      }
      ok(await close(billId));
      expect(await statusOf(venue(), billId)).toBe("settled");
      await sweep();
      expect(fiscalRecordCount(venue())).toBe(filed + 2);
      expect((await correctionsOf(saleId)).filter((c) => c.state === "filed")).toHaveLength(1);
    },
  );

  it("retries both corrections after the second is refused without paying twice", async () => {
    const billId = await seated("Salad", "Small plate", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "5.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad", "9.00"));
    const { db, backend } = venue();
    const filed = fiscalRecordCount(venue());
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    const before = await db.$count(refunds);
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    const record = backend.recordCorrection.bind(backend);
    const refusal = vi
      .spyOn(backend, "recordCorrection")
      .mockImplementationOnce(record)
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
      expect((await close(billId)).json).toMatchObject({ code: "clock.unconfirmed" });
      expect(refusal).toHaveBeenCalledTimes(2);
    } finally {
      refusal.mockRestore();
    }
    const drawers = () => db.$count(printJobs, eq(printJobs.kind, "drawer"));
    const opened = await drawers();
    expect(await db.$count(refunds)).toBe(before + 2);
    expect(await moneyOf(billId)).toEqual({ due: 0, kept: 0, owed: 0 });
    expect(await statusOf(venue(), billId)).toBe("open");
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await correctionsOf(saleId)).toMatchObject([{ state: "open", correctiveSaleId: null }]);
    expect
      .soft(
        await db
          .select({ code: incidents.code })
          .from(incidents)
          .where(eq(incidents.saleId, saleId)),
      )
      .toContainEqual({ code: "invoice_correction.filing_refused" });
    const [request] = await correctionsOf(saleId);
    expect
      .soft((await readCorrection(request!.id)).json)
      .toMatchObject({ fileNow: null, reopenedBill: true });
    const open = () =>
      db.$count(
        incidents,
        sql`sale_id = ${saleId} and code = 'invoice_correction.filing_refused' and acknowledged_at is null`,
      );
    const retry = vi
      .spyOn(backend, "recordCorrection")
      .mockImplementationOnce(record)
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      await sweep();
      expect(retry).not.toHaveBeenCalled();
      expect((await close(billId)).json).toMatchObject({ code: "clock.unconfirmed" });
      expect(retry).toHaveBeenCalledTimes(2);
    } finally {
      retry.mockRestore();
    }
    expect(await open()).toBe(1);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await db.$count(refunds)).toBe(before + 2);
    await Promise.all([sweep(), sweep()]);
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    await sweep();
    expect.soft(await open()).toBe(0);
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await correctionsOf(saleId)).toMatchObject([{ state: "filed" }]);
    expect(fiscalRecordCount(venue())).toBe(filed + 2);
    expect(await db.$count(refunds)).toBe(before + 2);
    expect(await drawers()).toBe(opened);
  });

  it.each(["at its table", "of a finished table"])(
    "tells a manager once that Close could not file the money back on a bill %s",
    async (place) => {
      const billId = await seated("Salad", "Small plate", "Soup bowl");
      const saleId = await advance(billId, "20.00");
      const cashId = await pay(billId, "cash", "5.00");
      if (place === "of a finished table") {
        const { partyId } = venue().db.get<{ partyId: string }>(
          sql`select party_id as partyId from working_orders where id = ${billId}`,
        )!;
        const party = { partyId, tabId: billId, tableId: "" };
        ok(await serve(venue(), party, billId));
        await finishTable(venue(), party);
      }
      ok(await reopenInPlace(venue(), billId));
      ok(await discountDish(billId, "Salad", "9.00"));
      ok(await refund(billId, cashId, "5.00", { overpaid: true }));
      const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
      ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
      const alerts = () =>
        venue()
          .db.select({ params: incidents.params, handled: incidents.acknowledgedAt })
          .from(incidents)
          .where(
            sql`${incidents.saleId} = ${saleId} and ${incidents.code} = 'invoice_correction.filing_refused'`,
          );
      const closeAs = async (how: string) =>
        send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
          how,
          expectedRevision: await billRevisionOf(venue(), billId),
        });
      const filed = fiscalRecordCount(venue());

      // Not refusals to file: the bill had changed, or the box's time waits to be confirmed.
      expect((await closeAs("unchanged")).json.code).toBe("bill.changed_since_last_close");
      const waits = vi
        .spyOn(venue().backend, "refuseUntilRecordable")
        .mockRejectedValue(new AppError("clock.unconfirmed", {}));
      expect((await closeAs("print")).json.code).toBe("clock.unconfirmed");
      waits.mockRestore();
      expect(await alerts()).toEqual([]);

      const refusal = vi
        .spyOn(venue().backend, "recordCorrection")
        .mockRejectedValue(new AppError("clock.unconfirmed", {}));
      expect((await closeAs("print")).json.code).toBe("clock.unconfirmed");
      expect((await closeAs("print")).json.code).toBe("clock.unconfirmed");
      refusal.mockRestore();
      expect(await statusOf(venue(), billId)).toBe("open");
      expect(fiscalRecordCount(venue())).toBe(filed);
      expect(await alerts()).toMatchObject([
        { params: { moneyBack: "4.00", refusal: "clock.unconfirmed", saleId }, handled: null },
      ]);

      ok(await closeAs("print"));
      expect(fiscalRecordCount(venue())).toBe(filed + 2);
      expect(await alerts()).toMatchObject([{ handled: expect.any(String) }]);
    },
  );

  it.each(["print", "email", "unavailable"])(
    "accounts for both documents once after replay (%s)",
    async (method) => {
      const billId = await seated("Salad", "Small plate", "Soup bowl");
      await chooseFullInvoice(venue(), billId);
      const email = (recipient: string) =>
        stage(billId, { medium: "email", recipient, personId: venue().operatorId });
      if (method === "email") {
        await inTx(venue(), (tx) => setReceiptContact(tx, "venue@example.test"));
        onTestFinished(() => inTx(venue(), (tx) => setReceiptContact(tx)));
        await email("advance@example.test");
      }
      const saleId = await advance(billId, "20.00");
      if (method === "email") await email("bill@example.test");
      const cashId = await pay(billId, "cash", "5.00");
      const invoice = await restId(billId);
      ok(await reopenInPlace(venue(), billId));
      ok(await discountDish(billId, "Salad", "9.00"));
      ok(await refund(billId, cashId, "5.00", { overpaid: true }));
      const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
      if (method === "unavailable") await takeTheTillsPrinter(venue());
      const app = venue().appWith({
        invoiceEmailAvailable: () => Promise.resolve(method === "email"),
      });
      const request = { app, submissionId: randomUUID(), overpaid: true as const };
      ok(await refund(billId, paymentId, "4.00", request));
      ok(await refund(billId, paymentId, "4.00", request));
      ok(await pressClose({ ...venue(), app }, venue().cookie, billId));
      await sweep();
      for (const original of [saleId, invoice]) {
        const corrections = await venue()
          .db.select({ id: sales.id, customer: sales.counterpartyTaxId })
          .from(sales)
          .where(eq(sales.correctsSaleId, original));
        expect(corrections).toHaveLength(1);
        expect(corrections[0]!.customer).toBe(CUSTOMER_TAX_ID);
        const id = corrections[0]!.id;
        expect
          .soft(
            venue().db.all(
              sql`select kind, receipt_copy as copy from print_jobs where sale_id = ${id}`,
            ),
            original,
          )
          .toEqual(method === "print" ? [{ kind: "document", copy: 0 }] : []);
        expect
          .soft(await alertsOf(venue(), id), original)
          .toEqual(method === "unavailable" ? ["failed"] : []);
        expect
          .soft(
            venue().db.all(
              sql`select recipient from invoice_deliveries where sale_id = ${id} and medium = 'email'`,
            ),
            original,
          )
          .toEqual(
            method === "email"
              ? [{ recipient: original === saleId ? "advance@example.test" : "bill@example.test" }]
              : [],
          );
      }
    },
  );

  it("returns all €9 from the advance without a PIN and keeps the €5 cash", async () => {
    const billId = await seated("Salad", "Small plate", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    await pay(billId, "cash", "5.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad", "9.00"));
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    const request = { overpaid: true, withoutPin: true } as const;
    expect(await refund(billId, paymentId, "9.01", request)).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "9.00" } },
    });
    ok(await refund(billId, paymentId, "9.00", request));
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    const [credit] = await correctivesAgainst(saleId);
    expect(await filedAs(credit!.id)).toMatchObject({ kind: "R5 S", total: "11.00" });
    expect(recordBreakdown(credit!.id)).toEqual([["10.00", "10.00", "1.00"]]);
    expect(
      await venue()
        .db.select({ sale: refunds.saleId, amount: refunds.appliedAmount })
        .from(refunds)
        .where(eq(refunds.saleId, saleId)),
    ).toEqual([{ sale: saleId, amount: 900 }]);
    expect(await moneyOf(billId)).toEqual({ due: 500, kept: 500, owed: 0 });
  });

  async function cancelDish(billId: string, line: number) {
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, line, undefined, {
        reasonId: await inTx(venue(), cancelReasonId),
        approver: { personId: venue().adminId, pin: "1234" },
      }),
    );
  }

  it.each(["5.00", "15.00"])(
    "reprints the original and corrected advance after €%s cash",
    async (cash) => {
      const restated = cash === "15.00";
      const billId = restated
        ? await seated("Salad bowl", "Side", "Soup bowl")
        : await seated("Salad", "Small plate", "Soup bowl");
      const saleId = await advance(billId, "20.00");
      const cashId = await pay(billId, "cash", cash);
      const invoice = await restId(billId);
      ok(await reopenInPlace(venue(), billId));
      await cancelDish(billId, 3);
      const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
      ok(await refund(billId, cashId, "5.00", { overpaid: true }));
      ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
      ok(await close(billId));

      const words = await caption(saleId);
      const original = printed(await readTicket(invoice), true);
      const [correction] = await correctivesAgainst(invoice);
      const corrected = printed(await readTicket(correction!.id), true);
      const deductions = (lines: string[]) =>
        lines.flatMap((line, i) => (line.includes(words) ? [line, lines[i + 1]] : []));
      const full = ownFigures("18,18", "10 %", "1,82");
      const remaining = [`${words} -16,00`, ownFigures("14,54", "10 %", "1,46")];
      expect(deductions(original)).toEqual([`${words} -20,00`, full]);
      expect(original.join(" ")).not.toContain(spanish.discount);
      expect(original.join(" ")).not.toContain(spanish.reduction);
      expect(corrected.join(" ")).not.toContain(spanish.reduction);
      if (restated) {
        expect(corrected).toContain("TOTAL 10,00 €");
        expect(deductions(corrected)).toEqual(remaining);
        expect(corrected.join(" ")).not.toContain("Soup bowl");
        expect(corrected.filter((line) => line.includes(spanish.discount))).toEqual([]);
        const { invoiceNumber } = await advanceFacts(saleId);
        expect(corrected.join(" ")).not.toContain(
          spanish.advanceNoLongerTakenOff.replace("{number}", invoiceNumber),
        );
      } else {
        expect(corrected).toContain("TOTAL -5,00 €");
        expect(deductions(corrected)).toEqual([`${words} × -1 20,00`, full, ...remaining]);
      }
    },
  );

  it("files both corrections on a second refund from the same advance", async () => {
    const billId = await seated("Salad bowl", "Side", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "15.00");
    const invoice = await restId(billId);
    ok(await reopenInPlace(venue(), billId));
    await cancelDish(billId, 3);
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
    ok(await close(billId));
    ok(await reopenInPlace(venue(), billId));
    await cancelDish(billId, 2);
    ok(await refund(billId, paymentId, "6.00", { overpaid: true }));
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    for (const original of [saleId, invoice]) {
      const corrections = await correctivesAgainst(original);
      expect(corrections).toHaveLength(2);
      const latest = corrections[1]!.id;
      expect(await filedAs(latest)).toMatchObject({ kind: "R5 S", total: "10.00" });
      if (original === invoice) {
        const first = await readTicket(corrections[0]!.id);
        expect(first.lines.filter((line) => line.advance)).toMatchObject([{ gross: "-16.00" }]);
        expect(first).not.toHaveProperty("reductions");
        const ticket = await readTicket(latest);
        expect(ticket.lines.at(-1)?.advance).toBeDefined();
        expect(ticket.lines.filter((line) => line.advance)).toMatchObject([{ gross: "-10.00" }]);
      }
    }
  });

  it("lists the bill's dishes and the advance at what each refund left of it, adding up to each corrected total", async () => {
    const billId = await seated("Salad bowl", "Side", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "15.00");
    const invoice = await restId(billId);
    ok(await reopenInPlace(venue(), billId));
    await cancelDish(billId, 3);
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
    ok(await close(billId));
    ok(await reopenInPlace(venue(), billId));
    await cancelDish(billId, 2);
    ok(await refund(billId, paymentId, "6.00", { overpaid: true }));
    ok(await close(billId));

    const paper = async (id: string) => {
      const ticket = await readTicket(id);
      const { rows, drawn, against } = paperOf(ticket);
      return {
        lines: ticket.lines.map((line) => [
          line.advance === undefined ? Object.values(line.descriptions)[0] : "advance",
          line.gross,
          ...(line.adjustments ?? []),
        ]),
        rows,
        total: ticket.total,
        drawnToFit: drawn === against,
      };
    };
    const corrections = await correctivesAgainst(invoice);
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const { invoiceSaleId } = await makeFullInvoice(venue().app, cookie, invoice);
    const bill = (...lines: string[][]) => ({
      lines: [["Salad bowl (customer)", "20.00"], ...lines],
      rows: "10.00",
      total: "10.00",
      drawnToFit: true,
    });
    expect(await paper(corrections[0]!.id)).toEqual(
      bill(["Side (customer)", "6.00"], ["advance", "-16.00"]),
    );
    for (const id of [corrections[1]!.id, invoiceSaleId])
      expect(await paper(id)).toEqual(bill(["advance", "-10.00"]));
  });

  it("leaves an advance still deducted off the full invoice’s payments", async () => {
    const billId = await seated("Salad bowl", "Side", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "15.00");
    const invoice = await restId(billId);
    ok(await reopenInPlace(venue(), billId));
    await cancelDish(billId, 3);
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
    ok(await close(billId));
    const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
    const { invoiceSaleId } = await makeFullInvoice(venue().app, cookie, invoice);
    const ticket = await readTicket(invoiceSaleId);
    expect(ticket.total).toBe("10.00");
    expect(ticket.lines.filter((line) => line.advance)).toMatchObject([{ gross: "-16.00" }]);
    expect(ticket.payments).toMatchObject([
      { method: "cash", tendered: "15.00", amount: "10.00", refunds: [{ amount: "5.00" }] },
    ]);
  });

  it("corrects both receipts once after cancelling every dish", async () => {
    const billId = await seated("Salad bowl", "Small plate");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "5.00");
    const invoice = await restId(billId);
    ok(await reopenInPlace(venue(), billId));
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    for (const line of [2, 1]) await cancelDish(billId, line);
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "25.00" });
    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await refund(billId, paymentId, "20.00", { overpaid: true }));
    ok(await close(billId));
    await sweep();
    expect(await statusOf(venue(), billId)).toBe("settled");
    for (const original of [saleId, invoice])
      expect(await correctivesAgainst(original)).toHaveLength(1);
  });

  it.each([
    {
      meal: "wine",
      split: [
        ["10.00", "3.64", "0.36"],
        ["21.00", "-7.44", "-1.56"],
      ],
    },
    { meal: "mixed rates", split: [["10.00", "-4.55", "-0.45"]] },
    { meal: "advance only", split: [["10.00", "0.01", "-0.01"]] },
  ])("keeps the filed advance split for a reduced bill ($meal)", async ({ meal, split }) => {
    const billId =
      meal === "mixed rates"
        ? await seatedTakeaway("Small plate", "Snack", "Side", "Wine")
        : meal === "advance only"
          ? await seated("Salad bowl", "Small plate")
          : await seatedTakeaway("Wine box");
    const saleId = await advance(billId, "20.00");
    const cashId = meal === "advance only" ? null : await pay(billId, "cash", "5.00");
    if (!cashId) {
      await cancelDish(billId, 2);
      ok(await pressClose(venue(), venue().cookie, billId));
    }
    const invoice = await restId(billId);
    ok(await reopenInPlace(venue(), billId));
    if (meal === "mixed rates") {
      await cancelDish(billId, 2);
      await cancelDish(billId, 1);
    } else if (cashId) ok(await discountDish(billId, "Wine box", "9.00"));
    else ok(await discountDish(billId, "Salad bowl", "4.00"));
    if (cashId) ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, paymentId, "4.00", { overpaid: true }));
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    const rows = await venue()
      .db.select({ split: sales.vatBreakdown })
      .from(sales)
      .where(eq(sales.correctsSaleId, invoice));
    expect(rows).toEqual([{ split: split.map(([rate, base, tax]) => ({ rate, base, tax })) }]);
  });

  it("takes €3 and then €1 from the advance, then files €4 and €5 together", async () => {
    const billId = await seated("Salad", "Small plate", "Soup bowl");
    const saleId = await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "5.00");
    const invoice = await restId(billId);
    const filed = fiscalRecordCount(venue());
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad", "9.00"));
    const paymentId = (await balanceOf(billId)).payments.find((p) => p.saleId === saleId)!.id;
    ok(await refund(billId, paymentId, "3.00", { overpaid: true }));
    ok(await refund(billId, paymentId, "1.00", { overpaid: true }));
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "5.00" });
    await sweep();
    expect(fiscalRecordCount(venue())).toBe(filed);
    const second = { overpaid: true as const, submissionId: randomUUID() };
    const other = { ...venue(), cookie: venue().cookie2 };
    ok(await refundAsManager(other, billId, cashId, "5.00", second));
    ok(await pressClose(other, other.cookie, billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await moneyOf(billId)).toEqual({ due: 0, kept: 0, owed: 0 });
    expect(
      await venue()
        .db.select({
          original: sales.correctsSaleId,
          total: sales.total,
          split: sales.vatBreakdown,
        })
        .from(sales)
        .where(sql`${sales.correctsSaleId} in (${saleId}, ${invoice})`)
        .orderBy(sql`${sales}.rowid`),
    ).toEqual([
      { original: saleId, total: -400, split: [{ rate: "10.00", base: "-3.64", tax: "-0.36" }] },
      { original: invoice, total: -500, split: [{ rate: "10.00", base: "-4.54", tax: "-0.46" }] },
    ]);
    ok(await refundAsManager(other, billId, cashId, "5.00", second));
    await sweep();
    expect(fiscalRecordCount(venue())).toBe(filed + 2);
  });

  it.each(["cancel", "discount"])(
    "leaves €4 to refund from the advance after a €9 %s and €5 cash refund",
    async (edit) => {
      const billId = await seated("Salad", "Small plate", "Soup bowl");
      await advance(billId, "20.00");
      const cashId = await pay(billId, "cash", "5.00");
      ok(await reopenInPlace(venue(), billId));
      const filed = fiscalRecordCount(venue());

      if (edit === "cancel") {
        ok(
          await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, 3, undefined, {
            reasonId: await inTx(venue(), cancelReasonId),
            approver: { personId: venue().adminId, pin: "1234" },
          }),
        );
      } else {
        ok(await discountDish(billId, "Salad", "9.00"));
      }
      expect(await balanceOf(billId)).toMatchObject({ total: "16.00", overpaid: "9.00" });
      ok(await refund(billId, cashId, "5.00", { overpaid: true }));
      expect(await balanceOf(billId)).toMatchObject({ overpaid: "4.00" });
      expect(await moneyOf(billId)).toEqual({ due: -400, kept: 0, owed: -400 });
      expect(await statusOf(venue(), billId)).toBe("open");
      expect(fiscalRecordCount(venue())).toBe(filed);
    },
  );

  it("marks the party paid when it closes paid by its advance alone", async () => {
    const billId = await seated("Salad bowl", "Small plate");
    await advance(billId, "20.00");
    const cashId = await pay(billId, "cash", "5.00");
    ok(await reopenInPlace(venue(), billId));
    const ofParty = sql`(select party_id from working_orders where id = ${billId})`;
    venue().db.run(sql`update parties set quiet_settled_at = null where id = ${ofParty}`);
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, 2, undefined, {
        reasonId: await inTx(venue(), cancelReasonId),
        approver: { personId: venue().adminId, pin: "1234" },
      }),
    );

    ok(await refund(billId, cashId, "5.00", { overpaid: true }));
    ok(await close(billId));

    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await moneyOf(billId)).toEqual({ due: 0, kept: 0, owed: 0 });
    expect(
      venue().db.all(sql`select quiet_settled_at as paidAt from parties where id = ${ofParty}`),
    ).toEqual([{ paidAt: expect.any(String) }]);
  });

  it("answers nothing for a bill with no sale", async () => {
    const billId = await seated("Grill for two");

    expect(await moneyOf(billId)).toBeUndefined();
  });
});

describe("what the floor says a table owes once one of its bills is closed", () => {
  const floorOwes = async (partyId: string) =>
    (await inTx(venue(), (tx) => listTablesWithState(tx))).find(
      ({ party }) => party?.id === partyId,
    )?.party?.outstanding;

  /** A table with a €20.00 Octopus bill, `tabId`, and an open €10.00 Croquettes bill, `other`. */
  async function twoBills() {
    const party = await seatedWith(venue(), "Octopus", "Croquettes");
    const { billId: other } = await inTx(venue(), (tx) =>
      splitPartyBill(tx, venue().cfg, party.tabId, [{ lineNo: 2 }]),
    );
    return { ...party, other };
  }

  it("is nothing for a bill paid in full, then the €10 refunded to its card, as the bill says", async () => {
    const { partyId, tabId, cardId } = await settledCardBill();
    expect(await floorOwes(partyId)).toBe("0.00");

    ok(await refund(tabId, cardId, "10.00"));

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      status: "settled",
      outstanding: "10.00",
    });
    expect(await floorOwes(partyId)).toBe("10.00");
  });

  it("adds the €5 a closed bill owes to the €10 of an open one", async () => {
    const { partyId, tabId, other } = await twoBills();
    const cardId = await pay(tabId, "card", "20.00");
    ok(await refund(tabId, cardId, "5.00"));

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      status: "settled",
      outstanding: "5.00",
    });
    expect(await partyBillOf(partyId, other)).toMatchObject({
      status: "open",
      outstanding: "10.00",
    });
    expect(await floorOwes(partyId)).toBe("15.00");
  });

  it("is only the open bill's €10 beside a closed bill paid €5 over its total", async () => {
    const { partyId, tabId } = await twoBills();
    await pay(tabId, "card", "20.00");
    ok(await reopenInPlace(venue(), tabId));
    ok(await discountDish(tabId, "Octopus", "5.00"));
    await closeReopenedByPrint(tabId);

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      status: "settled",
      outstanding: "0.00",
      overpaid: "5.00",
    });
    expect(await floorOwes(partyId)).toBe("10.00");
  });

  it("is only the open bill's €10 beside a bill closed to be paid later", async () => {
    const { partyId, tabId } = await twoBills();
    const kit = deferredCloseKit(venue(), venue().zoneId);
    await kit.close(await kit.requestFor(tabId, "20.00", partyId, { partyFinish: null }));

    expect(await partyBillOf(partyId, tabId)).toMatchObject({
      status: "settled",
      outstanding: "0.00",
    });
    expect(await floorOwes(partyId)).toBe("10.00");
  });
});
