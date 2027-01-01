import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it, onTestFinished } from "vitest";
import { IssuanceRefusal } from "@waitron/core";
import { taxpayer, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiscalBackend } from "@waitron/fiscal";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { AppError } from "@waitron/shared";
import { settleFromProviderRow, type BillPaymentsLoopDeps } from "./bill-payments-loop.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readBillEditState } from "./bill-editing.js";
import { startClockState } from "./start-clock-check.js";
import { gateSeatOnStartClock, startClockGateHolds } from "./start-clock-gate.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  refundAsManager,
  seatedWith,
  send,
  statusOf,
  takeContribution,
  tendersOfBill,
} from "./testing/bill-venue.js";
import { readyList } from "./testing/customer-search.js";
import { changeThenPress, pressClose } from "./testing/exactly-paid-fixture.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import {
  adminTillCookie,
  ask,
  chooseFullInvoice,
  madeFullInvoiceOf,
  giveBackBody,
} from "./testing/full-invoice-give-back.js";
import {
  refuseCorrectionEmails,
  sentHow,
  takeTheTillsPrinter,
} from "./testing/receipt-printing-till.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { cancelItemHttp, cancelReasonId, reasonIdOf } from "./testing/cancel-line.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { replaceRefused } from "./testing/customer-fix.js";
import { resumeTenderRefund } from "./tender-refund-sends.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { TillSaleResult } from "./till-sale.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  billRevisionOf,
  dishesOf,
  printed,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import "./errors.js";

let v: ReopenedSettleVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
  },
});

const venue = () => v.venue;
const {
  pay,
  refund,
  settledCardBill,
  reopenedWithDiscount,
  discountDish,
  tenderRefundsOf,
  leaveUnpaid,
  departuresOf,
  billDiscount,
} = settledBillSteps(venue);
const {
  ok,
  draft,
  submit,
  sendDish,
  ownSale,
  correctivesOf,
  reopeningsOf,
  printersOf,
  emailedTo,
  email,
  printOnFirstTill,
} = reopenedSettleSteps(() => v);

/** A €30 card bill, settled, then reopened in place. */
async function reopenedCardBill() {
  const bill = await settledCardBill();
  ok(await reopenInPlace(venue(), bill.tabId));
  return { ...bill, saleId: await ownSale(bill.tabId) };
}

/** Cancels the bill's dishes `lineNos`, one at a time, the manager approving. */
async function cancelDishes(billId: string, ...lineNos: number[]) {
  seedUnserved(venue(), billId);
  for (const lineNo of lineNos)
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, lineNo, undefined, {
        reasonId: await inTx(venue(), cancelReasonId),
        approver: { personId: venue().adminId, pin: "1234" },
      }),
    );
}

/** Pays €`amount` in cash at the first till, through `app`. */
const payThrough = (app: Hono, billId: string, amount: string) =>
  takeContribution({ app, cookie: venue().cookie }, billId, amount);

/** When the party's bill was asked for, and when it was marked paid, which ends its quiet-table
 * warning. */
const partyMarks = (partyId: string) =>
  venue().db.all<{ requested: string | null; paidAt: string | null }>(
    sql`select bill_requested_at as requested, quiet_settled_at as paidAt from parties
      where id = ${partyId}`,
  )[0];

const printJobCount = () =>
  venue().db.all<{ n: number }>(
    sql`select count(*) as n from print_jobs where kind = 'document'`,
  )[0]!.n;

/** The sale of each document queued to print for the bill's own sale and its corrections, oldest
 * first. */
const printedFor = (billId: string) =>
  venue()
    .db.all<{ saleId: string }>(
      sql`select job.sale_id as saleId from print_jobs job join sales on sales.id = job.sale_id
        left join sales own on own.id = sales.corrects_sale_id
        where job.kind = 'document' and ${billId} in (sales.working_order_id, own.working_order_id)
        order by job.rowid`,
    )
    .map((job) => job.saleId);

const loopDeps = (more: Partial<BillPaymentsLoopDeps> = {}): BillPaymentsLoopDeps => ({
  admission: testTradingAdmission(),
  db: venue().db,
  backend: venue().backend,
  clock: venue().clock,
  cfg: venue().cfg,
  ...more,
});

/** The ticket of sale `saleId` as its transaction reads it, as JSON carries it. */
const ticketOf = async (saleId: string): Promise<TillSaleResult> =>
  JSON.parse(
    JSON.stringify(
      await inTx(venue(), (tx) => readTransactionReceipt(venue().backend, tx, venue().cfg, saleId)),
    ),
  ) as TillSaleResult;

/** Completes the pending card payment `id` from its provider's row, as the loop does. */
const completeCard = (id: string, deps = loopDeps()) =>
  withTransaction(venue().db, (tx) => settleFromProviderRow(tx, deps, id, new Date()));

const paymentState = (id: string) =>
  venue().db.all<{ state: string }>(sql`select state from bill_payments where id = ${id}`)[0]!
    .state;

/** The seat, its corrections refused with `refusal`. */
function refusingCorrections(refusal: () => Error): FiscalBackend {
  return new Proxy(venue().backend, {
    get(target, key, receiver) {
      if (key === "recordCorrection") return () => Promise.reject(refusal());
      const value = Reflect.get(target, key, receiver) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("a reopened bill closes once it is settled", () => {
  it("closes by hand after refunding a discount, filing one substitution, printing it at the refunding till, settled again", async () => {
    const { tabId, cardId, saleId } = await reopenedCardBill();
    ok(await discountDish(tabId, "Octopus", "9.50"));
    const filed = fiscalRecordCount(venue());

    ok(
      await refundAsManager({ ...venue(), cookie: venue().cookie2 }, tabId, cardId, "9.50", {
        overpaid: true,
      }),
    );
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    ok(await pressClose(venue(), venue().cookie2, tabId));

    const correctives = correctivesOf(saleId);
    expect(correctives).toEqual([expect.objectContaining({ restatesSaleId: saleId })]);
    expect(fiscalRecordCount(venue())).toBe(filed + 1);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: correctives[0]!.id },
    ]);
    expect(printersOf(correctives[0]!.id)).toEqual([{ printerId: v.printer2 }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("closes by paying for a dish added, filing one substitution", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    expect(await statusOf(venue(), tabId)).toBe("open");

    await pay(tabId, "cash", "6.50");

    const correctives = correctivesOf(saleId);
    expect(correctives).toEqual([
      expect.objectContaining({ restatesSaleId: saleId, restated: 3650 }),
    ]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: correctives[0]!.id },
    ]);
    expect(printersOf(correctives[0]!.id)).toEqual([{ printerId: v.printer1 }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("keeps a reprinted bill with money owing out of Paid but lists its revised total in Bills", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${tabId}/close-reopened`,
        { how: "print", expectedRevision: await billRevisionOf(venue(), tabId) },
      ),
    );
    const list = async (type: string) => {
      const result = await send(
        venue().app,
        venue().cookie,
        "GET",
        `/api/transactions?type=${type}&preset=any`,
      );
      expect(result.status).toBe(200);
      return result.json.rows;
    };
    expect(await list("bills")).toContainEqual(
      expect.objectContaining({ saleId, amount: "36.50" }),
    );
    expect(await list("paid")).not.toContainEqual(expect.objectContaining({ saleId }));
  });

  it("keeps the payment history after a later refund", async () => {
    const { tabId, partyId, cardId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    await pay(tabId, "cash", "6.50");
    ok(await refund(tabId, cardId, "5.00"));
    const paid = await send(
      venue().app,
      venue().cookie,
      "GET",
      "/api/transactions?type=paid&preset=any",
    );
    expect(paid.json.rows).toContainEqual(expect.objectContaining({ saleId, amount: "36.50" }));
  });

  it.each(["receipt", "split", "tipped", "full invoice", "converted before", "converted after"])(
    "lists the final amount and both ways to pay after reopening (%s)",
    async (kind) => {
      const { tabId, partyId } = await seatedWith(venue(), "Octopus", "Croquettes");
      const receipt = ["receipt", "split", "tipped"].includes(kind);
      if (!receipt) {
        await inTx(venue(), (tx) =>
          tx.update(taxpayer).set({ taxpayerDomicile: "8 Main Street, 28001 Madrid" }),
        );
        if (kind === "full invoice") await chooseFullInvoice(venue(), tabId);
      }
      if (kind === "split" || kind === "converted before") {
        await pay(tabId, "card", "15.00");
        await pay(tabId, "card", "15.00");
      } else if (kind === "tipped") {
        await takeContribution(venue(), tabId, "30.00", { method: "card", tip: "2.00" });
      } else await pay(tabId, "card", "30.00");
      let saleId =
        kind === "converted before"
          ? await madeFullInvoiceOf(venue(), tabId)
          : await ownSale(tabId);
      ok(await reopenInPlace(venue(), tabId));
      await sendDish(partyId, tabId);
      await pay(tabId, "cash", "6.50");
      if (kind === "converted after") saleId = await madeFullInvoiceOf(venue(), tabId);
      const types = !receipt ? ["full-invoice"] : ["paid", "all", "bills"];
      const held = await readyList(venue().db);
      const app = venue().appWith({ customerSearch: { find: held.hits } });
      for (const type of types)
        for (const search of ["", "&q=36.50", "&q=30.00"]) {
          const url = `/api/transactions?type=${type}&preset=any${search}`;
          const result = await send(app, venue().cookie, "GET", url);
          expect(result.status).toBe(200);
          expect.soft(result.json.rows, url).toContainEqual(
            expect.objectContaining({
              saleId,
              amount: "36.50",
              methods: [
                { method: "card", last4: null },
                { method: "cash", last4: null },
              ],
            }),
          );
        }
    },
  );

  it("answers the payment that closes it with the correction's ticket, and the same press again alike", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    const first = await ticketOf(saleId);
    await sendDish(partyId, tabId);
    const body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "6.50",
      method: "cash",
      tendered: "10.00",
      applied: "6.50",
      tip: "0.00",
      ownReceipt: false,
    };
    const press = () =>
      send(venue().app, venue().cookie, "POST", `/api/working-orders/${tabId}/payments`, body);

    const answer = await press();

    ok(answer);
    const [corrective] = correctivesOf(saleId);
    expect(answer.json).toMatchObject({
      payment: { change: "3.50" },
      balance: { status: "settled", total: "36.50" },
      invoice: {
        total: "36.50",
        invoiceType: "R5",
        orderNumber: first.orderNumber,
        orderLabel: first.orderLabel,
        payments: [
          { method: "card", amount: "30.00" },
          { method: "cash", amount: "6.50" },
        ],
      },
    });
    expect(answer.json.invoice).toEqual(await ticketOf(corrective!.id));
    const filed = fiscalRecordCount(venue());
    const again = await press();
    expect(again.json.invoice).toEqual(answer.json.invoice);
    expect(fiscalRecordCount(venue())).toBe(filed);
  });

  it("closes a placed bill reopened with a dish added once paid in full, then settles it with its tenders", async () => {
    const party = await printed(venue(), await seatedWith(venue(), "Octopus", "Croquettes"));
    expect(await statusOf(venue(), party.tabId)).toBe("placed");
    ok(await reopenInPlace(venue(), party.tabId));
    await sendDish(party.partyId, party.tabId);

    await pay(party.tabId, "cash", "36.50");

    expect(await reopeningsOf(party.tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: expect.any(String) },
    ]);
    expect(await statusOf(venue(), party.tabId)).toBe("settled");
    expect(await tendersOfBill(venue(), party.tabId)).toEqual([
      expect.objectContaining({ method: "cash", amount: 3650 }),
    ]);
  });

  it("files one substitution at the button once an equal-price swap is complete, never asking first", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId, v.patatas);
    const croquettes = venue().db.all<{ lineNo: number }>(
      sql`select l.line_no as lineNo from working_order_lines l join products p on p.id = l.product_id
        where l.working_order_id = ${tabId} and p.name = 'Croquettes'`,
    )[0]!.lineNo;
    const filed = fiscalRecordCount(venue());

    ok(
      await changeThenPress(venue(), tabId, () =>
        cancelItemHttp(venue().db, venue().app, venue().cookie, tabId, croquettes),
      ),
    );

    expect(correctivesOf(saleId)).toEqual([
      expect.objectContaining({ restatesSaleId: saleId, restated: 3000 }),
    ]);
    expect(fiscalRecordCount(venue())).toBe(filed + 1);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("closes, unchanged, at the button once a dish moved onto it makes its money right", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    const moveCroquettes = async (from: string, to: string | null) => {
      const croquettes = (await dishesOf(venue(), from)).find(({ name }) => name === "Croquettes")!;
      const path = `/api/bills/${from}/move-dishes`;
      const body = await observedBillActionBody(venue().db, path, {
        lineIds: [croquettes.id],
        toBillId: to,
        partyId,
        expectedPartyRevision: await partyRevisionOf(venue(), tabId),
      });
      const moved = await send(venue().app, venue().cookie, "POST", path, body);
      ok(moved);
      return moved.json.billId as string;
    };
    const newBill = await moveCroquettes(tabId, null);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);

    expect(await changeThenPress(venue(), tabId, () => moveCroquettes(newBill, tabId))).toBe(tabId);

    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: "unchanged", correctiveSaleId: null }]);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(await statusOf(venue(), newBill)).toBe("open");
  });

  it("closes nothing at the reopening alone", async () => {
    const filed = fiscalRecordCount(venue());

    const { tabId } = await reopenedCardBill();

    expect(fiscalRecordCount(venue())).toBe(filed + 1);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(await statusOf(venue(), tabId)).toBe("open");
  });

  it("stays reopened after an edit that leaves it owing", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();

    await sendDish(partyId, tabId);

    expect(correctivesOf(saleId)).toEqual([]);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("closes nothing while a card refund is pending at the provider, and closes by hand after it completes", async () => {
    const { tabId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    const submissionId = randomUUID();
    venue().card.scriptNextRefund({
      made: false,
      answer: { kind: "uncertain", reason: "timeout" },
    });
    expect(await refund(tabId, cardId, "9.50", { overpaid: true, submissionId })).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);

    venue().card.scriptNextRefund({ made: "completed", answer: "made" });
    expect(await refund(tabId, cardId, "9.50", { overpaid: true, submissionId })).toMatchObject({
      status: 200,
      json: { refund: { state: "completed" } },
    });
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    ok(await pressClose(venue(), venue().cookie, tabId));

    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: expect.any(String) },
    ]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("closes nothing while a card refund that leaves its money right until it completes is pending", async () => {
    const { tabId, cardId } = await reopenedCardBill();
    venue().card.scriptNextRefund({
      made: false,
      answer: { kind: "uncertain", reason: "timeout" },
    });
    expect(await refund(tabId, cardId, "10.00")).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });

    await inTx(venue(), (tx) =>
      issueIfFullyPaid(tx, loopDeps(), venue().cfg, tabId, venue().operatorId),
    );

    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  });

  it("stays reopened while a dish waits to be sent", async () => {
    const { tabId, partyId, cardId } = await settledCardBill();
    await reopenedWithDiscount(tabId);
    await draft(partyId, tabId, v.flan);

    ok(await refund(tabId, cardId, "9.50", { overpaid: true }));

    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(await statusOf(venue(), tabId)).toBe("open");
  });

  it("closes unchanged, printing nothing, a bill that owed €6.50 before it was reopened once the €6.50 is paid", async () => {
    const { tabId, cardId, saleId } = await settledCardBill().then(async (bill) => ({
      ...bill,
      saleId: await ownSale(bill.tabId),
    }));
    ok(await refund(tabId, cardId, "6.50"));
    ok(await reopenInPlace(venue(), tabId));
    const filed = fiscalRecordCount(venue());
    const jobs = printJobCount();

    await pay(tabId, "cash", "6.50");

    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: "unchanged", correctiveSaleId: null }]);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(printersOf(saleId)).toEqual([]);
    expect(printJobCount()).toBe(jobs);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("files a second substitution naming the first when reopened again after a settle close", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    await pay(tabId, "cash", "6.50");
    const [first] = correctivesOf(saleId);
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);

    await pay(tabId, "cash", "6.50");

    const paid = await send(
      venue().app,
      venue().cookie,
      "GET",
      "/api/transactions?type=paid&preset=any",
    );
    expect(paid.json.rows).toContainEqual(expect.objectContaining({ saleId, amount: "43.00" }));
    expect(correctivesOf(saleId)).toEqual([
      first,
      expect.objectContaining({ restatesSaleId: first!.id, restated: 4300 }),
    ]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("clears a guest's bill request and marks the party paid when the settle close settles the bill", async () => {
    const { tabId, partyId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    venue().db.run(
      sql`update parties set bill_requested_at = ${new Date().toISOString()}, quiet_settled_at = null
        where id = ${partyId}`,
    );

    await pay(tabId, "cash", "6.50");

    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(partyMarks(partyId)).toEqual({ requested: null, paidAt: expect.any(String) });
  });

  it("does not mark a party paid when its printed, unpaid bill is reopened and emptied", async () => {
    const party = await printed(venue(), await seatedWith(venue(), "Octopus", "Croquettes"));
    ok(await reopenInPlace(venue(), party.tabId));

    await changeThenPress(venue(), party.tabId, () => cancelDishes(party.tabId, 1, 2));

    expect(await statusOf(venue(), party.tabId)).toBe("settled");
    expect(partyMarks(party.partyId)).toEqual({ requested: null, paidAt: null });
  });

  it("answers the payment of a bill reopened and closed unpaid with the correction's ticket, and the same press again alike, printing and filing nothing more", async () => {
    const { partyId, tabId } = await printed(
      venue(),
      await seatedWith(venue(), "Octopus", "Croquettes"),
    );
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${tabId}/close-reopened`,
        { how: "print", expectedRevision: await billRevisionOf(venue(), tabId) },
      ),
    );
    expect(await statusOf(venue(), tabId)).toBe("placed");
    const saleId = await ownSale(tabId);
    const [corrective] = correctivesOf(saleId);
    const filed = fiscalRecordCount(venue());
    expect(printedFor(tabId)).toEqual([saleId, corrective!.id]);
    const body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "36.50",
      method: "cash",
      tendered: "36.50",
      applied: "36.50",
      tip: "0.00",
    };
    const press = () =>
      send(venue().app, venue().cookie, "POST", `/api/working-orders/${tabId}/payments`, body);

    const answer = await press();

    ok(answer);
    expect(answer.json).toMatchObject({
      balance: { status: "settled", total: "36.50" },
      invoice: {
        total: "36.50",
        invoiceType: "R5",
        payments: [{ method: "cash", amount: "36.50" }],
      },
    });
    expect(answer.json.invoice).toEqual(await ticketOf(corrective!.id));
    expect((await press()).json.invoice).toEqual(answer.json.invoice);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(printedFor(tabId)).toEqual([saleId, corrective!.id]);
  });

  it("answers a zero payment on an emptied, closed bill with the correction that replaced its receipt", async () => {
    const { partyId, tabId } = await printed(
      venue(),
      await seatedWith(venue(), "Octopus", "Croquettes"),
    );
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${tabId}/close-reopened`,
        { how: "print", expectedRevision: await billRevisionOf(venue(), tabId) },
      ),
    );
    ok(await reopenInPlace(venue(), tabId));
    const lineNos = (await dishesOf(venue(), tabId)).map((row) => row.lineNo);
    await changeThenPress(venue(), tabId, () => cancelDishes(tabId, ...lineNos));
    expect(await statusOf(venue(), tabId)).toBe("settled");
    const [replacement, emptied] = correctivesOf(await ownSale(tabId));
    expect(replacement).toMatchObject({ restated: 3650 });
    expect(emptied).toMatchObject({ restatesSaleId: null });
    const filed = fiscalRecordCount(venue());

    const answer = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "0.00",
        method: "cash",
        tendered: "0.00",
        applied: "0.00",
        tip: "0.00",
      },
    );

    ok(answer);
    expect(answer.json).toMatchObject({
      outcome: "settled",
      balance: { total: "0.00" },
      invoice: { total: "36.50", invoiceType: "R5" },
    });
    expect(answer.json.invoice).toEqual(await ticketOf(replacement!.id));
    expect(fiscalRecordCount(venue())).toBe(filed);
  });

  it("closes at the button once removing a bill-level discount settles it", async () => {
    const { tabId } = await reopenedCardBill();
    ok(await billDiscount(tabId, "5.00"));
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    const [held] = venue().db.all<{ id: string }>(
      sql`select id from bill_discounts where working_order_id = ${tabId}`,
    );

    const removal = {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue(), tabId),
      expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, tabId)),
    };
    const url = `/api/working-orders/${tabId}/discounts/${held!.id}`;
    ok(
      await changeThenPress(venue(), tabId, () =>
        send(venue().app, venue().cookie, "DELETE", url, removal),
      ),
    );

    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: "unchanged", correctiveSaleId: null }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });
});

describe("Pay on a reopened bill emptied while the start waited for its time", () => {
  it("closes it with nothing to pay once the time is confirmed", async () => {
    const party = await printed(venue(), await seatedWith(venue(), "Octopus", "Croquettes"));
    const saleId = await ownSale(party.tabId);
    ok(await reopenInPlace(venue(), party.tabId));
    const state = startClockState();
    const holds = startClockGateHolds(
      state,
      () => true,
      () => false,
    );
    const waiting = venue().appWith({
      backend: gateSeatOnStartClock(venue().backend, holds),
      clockUnconfirmed: holds,
    });
    seedUnserved(venue(), party.tabId);
    for (const lineNo of [1, 2])
      ok(
        await cancelItemHttp(venue().db, waiting, venue().cookie, party.tabId, lineNo, undefined, {
          reasonId: await inTx(venue(), cancelReasonId),
          approver: { personId: venue().adminId, pin: "1234" },
        }),
      );
    expect(await reopeningsOf(party.tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    state.confirm("by_person", {});

    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${party.tabId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "0.00",
          method: "cash",
          tendered: "0.00",
          applied: "0.00",
          tip: "0.00",
        },
      ),
    );

    expect(correctivesOf(saleId)).toHaveLength(1);
    expect(await statusOf(venue(), party.tabId)).toBe("settled");
  });
});

describe("where a settle close sends the corrected receipt", () => {
  const emailing = () => venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

  /** Emails `saleId` to `recipient`, an email that then `ended` so. */
  async function emailed(saleId: string, recipient: string, ended: "sent" | "failed") {
    await email(saleId, recipient);
    const code = ended === "failed" ? "transport_failed" : null;
    venue().db.run(sql`update invoice_deliveries set status = ${ended}, failure_code = ${code}
      where sale_id = ${saleId} and recipient = ${recipient}`);
  }

  it("emails it to the address the latest receipt was emailed to, not printed", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await email(saleId, "guest@example.test");
    await sendDish(partyId, tabId);

    await payThrough(emailing(), tabId, "6.50");

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(printersOf(corrective!.id)).toEqual([]);
  });

  it("closes the bill and emails it when the box can email as the close starts but not when asked again", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await email(saleId, "guest@example.test");
    await sendDish(partyId, tabId);
    let asked = 0;

    await payThrough(
      venue().appWith({ invoiceEmailAvailable: () => Promise.resolve(asked++ === 0) }),
      tabId,
      "6.50",
    );

    expect(await statusOf(venue(), tabId)).toBe("settled");
    const [corrective, ...more] = correctivesOf(saleId);
    expect(more).toEqual([]);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
  });

  it("emails it to the latest address the receipt was emailed to", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await emailed(saleId, "first@example.test", "sent");
    await emailed(saleId, "second@example.test", "sent");
    await sendDish(partyId, tabId);

    await payThrough(emailing(), tabId, "6.50");

    const [corrective] = correctivesOf(saleId);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "second@example.test" }]);
  });

  it("passes over an address the receipt's email failed to reach", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await emailed(saleId, "reached@example.test", "sent");
    await emailed(saleId, "failed@example.test", "failed");
    await sendDish(partyId, tabId);

    await payThrough(emailing(), tabId, "6.50");

    const [corrective] = correctivesOf(saleId);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "reached@example.test" }]);
  });

  it("prints it when the latest receipt was emailed but this box cannot email now", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await email(saleId, "guest@example.test");
    await sendDish(partyId, tabId);

    await pay(tabId, "cash", "6.50");

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([]);
    expect(printersOf(corrective!.id)).toEqual([{ printerId: v.printer1 }]);
  });

  it("prints it when the latest receipt was both emailed and printed", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await email(saleId, "guest@example.test");
    await printOnFirstTill(saleId);
    await sendDish(partyId, tabId);

    await payThrough(emailing(), tabId, "6.50");

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(tabId)).toEqual([
      { closedHow: "printed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([]);
  });

  it.each([
    ["prints", true],
    ["lists", false],
  ])(
    "takes the payment, closes the bill and %s the correction whose email cannot be written",
    async (_, prints) => {
      const { tabId, partyId, saleId } = await reopenedCardBill();
      await email(saleId, "guest@example.test");
      await sendDish(partyId, tabId);
      if (!prints) await takeTheTillsPrinter(venue());
      refuseCorrectionEmails(venue(), "after");

      await payThrough(emailing(), tabId, "6.50");

      expect(await statusOf(venue(), tabId)).toBe("settled");
      const [corrective, ...more] = correctivesOf(saleId);
      expect(more).toEqual([]);
      expect(sentHow(venue(), corrective!.id)).toEqual(
        prints
          ? { deliveries: [], prints: [v.printer1] }
          : {
              deliveries: [
                { medium: "receipt", recipient: null, printerId: null, status: "failed" },
              ],
              prints: [],
            },
      );
      expect(await alertsOf(venue(), corrective!.id)).toEqual(prints ? [] : ["failed"]);
    },
  );

  it("still takes the payment and closes the bill at a till with no receipt printer", async () => {
    const logged: [string, unknown][] = [];
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    venue().db.run(
      sql`update devices set receipt_printer_id = null where id = ${venue().deviceId}`,
    );
    try {
      await payThrough(
        venue().appWith({ log: (_level, event, fields) => logged.push([event, fields]) }),
        tabId,
        "6.50",
      );
    } finally {
      venue().db.run(
        sql`update devices set receipt_printer_id = ${v.printer1} where id = ${venue().deviceId}`,
      );
    }

    const [corrective] = correctivesOf(saleId);
    expect(corrective).toBeDefined();
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(logged).toContainEqual([
      "bill.reopened_close_not_sent",
      { billId: tabId, saleId: corrective!.id },
    ]);
    expect(await alertsOf(venue(), corrective!.id)).toEqual(["failed"]);
  });

  /** Pays the €6.50 a dish added owes while `change`'s state holds; the payment's id. */
  async function payWhile(tabId: string, change: { set: SQL; undo: SQL }) {
    venue().db.run(change.set);
    try {
      return await pay(tabId, "cash", "6.50");
    } finally {
      venue().db.run(change.undo);
    }
  }

  it("lists it as not delivered at a till whose profile may not print receipts", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    const [device] = venue().db.all<{ profile: string; capabilities: string }>(
      sql`select p.id as profile, p.capabilities from devices d
        join device_profiles p on p.id = d.device_profile_id where d.id = ${venue().deviceId}`,
    );
    const { profile, capabilities } = device!;

    const id = await payWhile(tabId, {
      set: sql`update device_profiles set capabilities = (select json_group_array(value)
        from json_each(capabilities) where value <> 'print-receipt') where id = ${profile}`,
      undo: sql`update device_profiles set capabilities = ${capabilities} where id = ${profile}`,
    });

    const [corrective] = correctivesOf(saleId);
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(await alertsOf(venue(), corrective!.id)).toEqual(["failed"]);
    expect(paymentState(id)).toBe("received");
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("lists it as not delivered when the till's receipt printer is switched off", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);

    const id = await payWhile(tabId, {
      set: sql`update printers set active = 0 where id = ${v.printer1}`,
      undo: sql`update printers set active = 1 where id = ${v.printer1}`,
    });

    const [corrective] = correctivesOf(saleId);
    expect(printersOf(corrective!.id)).toEqual([]);
    expect(await alertsOf(venue(), corrective!.id)).toEqual(["failed"]);
    expect(paymentState(id)).toBe("received");
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });
});

/** Gives the venue's first till its receipt printer, or takes it away. */
const firstTillPrints = (on: boolean) =>
  venue().db.run(sql`update devices set receipt_printer_id = ${on ? v.printer1 : null}
    where id = ${venue().deviceId}`);

/** The documents queued for the bill's own sale and its corrections, and the drawer jobs. */
const jobsNow = (billId: string) => ({
  printed: printedFor(billId),
  drawers: venue().db.all(sql`select id from print_jobs where kind = 'drawer' order by rowid`),
});

/** How the first receipt stood before its correction: whether the till had a printer when the bill
 * was paid, and what Alerts then says. */
const FIRST_RECEIPTS: [string, boolean, string[]][] = [
  ["was listed as not delivered", false, ["failed"]],
  ["was never queued", true, []],
];

describe("a bill reopened and closed again, then refunded and recorded as left unpaid", () => {
  it.each(FIRST_RECEIPTS)(
    "prints no first receipt that a correction replaced, when it %s",
    async (_first, printerAtPayment, listed) => {
      onTestFinished(() => void firstTillPrints(true));
      firstTillPrints(printerAtPayment);
      const { tabId, partyId, cardId } = await settledCardBill();
      const saleId = await ownSale(tabId);
      expect(await alertsOf(venue(), saleId)).toEqual(listed);
      firstTillPrints(true);
      ok(await reopenInPlace(venue(), tabId));
      await sendDish(partyId, tabId);
      await pay(tabId, "cash", "6.50");
      const [correction] = correctivesOf(saleId);
      ok(await refund(tabId, cardId, "5.00"));
      const before = jobsNow(tabId);
      expect(before.printed).toEqual([correction!.id]);
      const filed = fiscalRecordCount(venue());

      ok(await leaveUnpaid(partyId, tabId));

      expect(jobsNow(tabId)).toEqual(before);
      expect(await departuresOf(tabId)).toMatchObject([{ saleId, amount: 500 }]);
      expect(fiscalRecordCount(venue())).toBe(filed);
    },
  );

  it("prints its first receipt once when it closed unchanged", async () => {
    const { tabId, partyId, cardId } = await settledCardBill();
    const saleId = await ownSale(tabId);
    ok(await refund(tabId, cardId, "6.50"));
    ok(await reopenInPlace(venue(), tabId));
    await pay(tabId, "cash", "6.50");
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: "unchanged", correctiveSaleId: null }]);
    ok(await refund(tabId, cardId, "5.00"));
    expect(printedFor(tabId)).toEqual([]);

    ok(await leaveUnpaid(partyId, tabId));

    expect(printedFor(tabId)).toEqual([saleId]);
    expect(printersOf(saleId)).toEqual([{ printerId: v.printer1 }]);
    expect(await departuresOf(tabId)).toMatchObject([{ saleId, amount: 500 }]);
  });
});

describe("a paid bill never reopened, corrected by money given back, then refunded and recorded as left unpaid", () => {
  it.each(FIRST_RECEIPTS)(
    "prints no first receipt that the correction replaced, when it %s",
    async (_first, printerAtPayment, listed) => {
      onTestFinished(() => void firstTillPrints(true));
      firstTillPrints(printerAtPayment);
      const { partyId, tabId } = await seatedWith(venue(), "Octopus", "Croquettes");
      await pay(tabId, "cash", "10.00");
      const cardId = await pay(tabId, "card", "20.00");
      const saleId = await ownSale(tabId);
      expect(await alertsOf(venue(), saleId)).toEqual(listed);
      firstTillPrints(true);
      const cookie = await inTx(venue(), (tx) => adminTillCookie(tx, venue()));
      const reasonId = await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house));
      const body = await giveBackBody(venue(), cookie, saleId, ask("goodwill", "2.00"), reasonId);
      ok(await send(venue().app, cookie, "POST", `/api/transactions/${saleId}/give-back`, body));
      const [correction] = correctivesOf(saleId);
      expect(correction).toMatchObject({ restatesSaleId: saleId, restated: 2800 });
      ok(await refund(tabId, cardId, "5.00"));
      const before = jobsNow(tabId);
      expect(before.printed).toEqual([correction!.id]);
      const filed = fiscalRecordCount(venue());

      ok(await leaveUnpaid(partyId, tabId));

      expect(await reopeningsOf(tabId)).toEqual([]);
      expect(jobsNow(tabId)).toEqual(before);
      expect(await departuresOf(tabId)).toMatchObject([{ saleId, amount: 500 }]);
      expect(fiscalRecordCount(venue())).toBe(filed);
    },
  );
});

describe("a card payment completing on a reopened bill", () => {
  it("is kept received while the start waits for its time, the bill left reopened, and the next press closes it", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    const id = await capturedPendingPayment(venue(), tabId, 650);
    const state = startClockState();
    const holds = startClockGateHolds(
      state,
      () => true,
      () => false,
    );
    const filed = fiscalRecordCount(venue());
    const logged: string[] = [];

    expect(
      await completeCard(
        id,
        loopDeps({
          backend: gateSeatOnStartClock(venue().backend, holds),
          cfg: { ...venue().cfg, clockUnconfirmed: holds },
          clockUnconfirmed: holds,
          log: (_level, event) => logged.push(event),
        }),
      ),
    ).toMatchObject({ settled: "received" });
    expect(logged).not.toContain("bill.reopened_close_refused");

    expect(paymentState(id)).toBe("received");
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);

    state.confirm("by_person", {});
    await sendDish(partyId, tabId);
    await pay(tabId, "cash", "6.50");

    expect(correctivesOf(saleId)).toEqual([expect.objectContaining({ restated: 4300 })]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("is kept received while the box's clock is too early to record, without trying the close", async () => {
    const { tabId, partyId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    const id = await capturedPendingPayment(venue(), tabId, 650);
    const logged: string[] = [];

    await completeCard(
      id,
      loopDeps({
        clock: clockAt(Date.parse("2024-10-01T12:00:00Z")),
        log: (_level, event) => logged.push(event),
      }),
    );

    expect(paymentState(id)).toBe("received");
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(logged).not.toContain("bill.reopened_close_refused");
  });

  it.each([
    ["the disk is full", new AppError("storage.disk_full", {}), { code: "storage.disk_full" }],
    [
      "a refusal was caused by a full disk",
      Object.assign(new AppError("sale.correction_breakdown_invalid", {}), {
        cause: { errcode: 13 },
      }),
      { code: "storage.disk_full" },
    ],
    ["it fails for no known reason", new Error("unexpected"), { message: "unexpected" }],
  ])(
    "stays pending, for a later pass, when the close fails because %s",
    async (_why, failure, thrown) => {
      const { tabId, partyId } = await reopenedCardBill();
      await sendDish(partyId, tabId);
      const id = await capturedPendingPayment(venue(), tabId, 650);

      await expect(
        completeCard(id, loopDeps({ backend: refusingCorrections(() => failure) })),
      ).rejects.toMatchObject(thrown);

      expect(paymentState(id)).toBe("pending");
      expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    },
  );

  it("keeps the payment received and the bill reopened when the seat refuses the close, recording the incident", async () => {
    const { tabId, partyId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    const id = await capturedPendingPayment(venue(), tabId, 650);
    const filed = fiscalRecordCount(venue());

    await completeCard(
      id,
      loopDeps({
        backend: refusingCorrections(
          () =>
            new IssuanceRefusal(new AppError("fiscal.fingerprint_mismatch", {}), {
              origin: venue().cfg.origin,
              detectedAt: new Date(),
            }),
        ),
      }),
    );

    expect(paymentState(id)).toBe("received");
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
    expect(await statusOf(venue(), tabId)).toBe("open");
    expect(
      venue().db.all(
        sql`select code from incidents where code = 'fiscal.fingerprint_mismatch' and acknowledged_at is null`,
      ),
    ).toEqual([{ code: "fiscal.fingerprint_mismatch" }]);
  });

  it("leaves the bill reopened while dishes wait unsent, and once they are sent the button closes it", async () => {
    const { tabId, partyId, saleId } = await reopenedCardBill();
    await sendDish(partyId, tabId);
    const unsent = await draft(partyId, tabId, v.flan);
    const id = await capturedPendingPayment(venue(), tabId, 1300);

    await completeCard(id);

    expect(paymentState(id)).toBe("received");
    expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);

    ok(await changeThenPress(venue(), tabId, () => submit(partyId, tabId, unsent)));

    expect(correctivesOf(saleId)).toEqual([expect.objectContaining({ restated: 4300 })]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });
});

/** No record filed since `filed`, and the bill still reopened and open. */
async function expectLeftReopened(tabId: string, filed: number) {
  expect(fiscalRecordCount(venue())).toBe(filed);
  expect(await reopeningsOf(tabId)).toEqual([{ closedHow: null, correctiveSaleId: null }]);
  expect(await statusOf(venue(), tabId)).toBe("open");
}

describe("money on a reopened bill whose receipt was replaced after it was reopened, whose close is refused", () => {
  /** {@link settledCardBill}, reopened in place, then its receipt refused by AEAT and replaced. */
  async function reopenedThenReplaced() {
    const bill = await settledCardBill();
    ok(await reopenInPlace(venue(), bill.tabId));
    await replaceRefused(venue(), await ownSale(bill.tabId), "corrective");
    return bill;
  }

  it("keeps the cash taken for a dish added", async () => {
    const { tabId, partyId } = await reopenedThenReplaced();
    await sendDish(partyId, tabId);
    const filed = fiscalRecordCount(venue());

    const id = await pay(tabId, "cash", "6.50");

    expect(paymentState(id)).toBe("received");
    await expectLeftReopened(tabId, filed);
  });
});

describe("money under way on a reopened bill when a restore leaves it for staff, whose close is refused", () => {
  /** {@link settledCardBill}, reopened in place. */
  async function reopened() {
    const bill = await settledCardBill();
    ok(await reopenInPlace(venue(), bill.tabId));
    return bill;
  }

  /** What a restore's start does to every open bill: the box refuses to close one until staff
   * answer for it (`copied_bill.unanswered`). */
  const leftForStaffByRestore = () =>
    withTransaction(venue().db, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));

  it("keeps a captured card payment the background pass completes", async () => {
    const { tabId, partyId } = await reopened();
    await sendDish(partyId, tabId);
    const id = await capturedPendingPayment(venue(), tabId, 650);
    await leftForStaffByRestore();
    const filed = fiscalRecordCount(venue());

    expect(await completeCard(id)).toMatchObject({ settled: "received" });

    expect(paymentState(id)).toBe("received");
    await expectLeftReopened(tabId, filed);
  });

  it("keeps a card refund the provider completed", async () => {
    const { tabId, cardId } = await reopened();
    ok(await discountDish(tabId, "Octopus", "9.50"));
    venue().card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    expect(await refund(tabId, cardId, "9.50", { overpaid: true })).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });
    const [pending] = tenderRefundsOf(tabId);
    await leftForStaffByRestore();
    const filed = fiscalRecordCount(venue());

    const resolved = await resumeTenderRefund(
      { ...loopDeps(), refundProviderFor: () => Promise.resolve(venue().card) },
      pending!.id,
      "loop",
    );

    expect(resolved.state).toBe("completed");
    expect(venue().db.all(sql`select state from refunds where id = ${pending!.id}`)).toEqual([
      { state: "completed" },
    ]);
    await expectLeftReopened(tabId, filed);
  });
});

describe("the receipt requests of a reopened bill name its latest version", () => {
  const KINDS = ["receipt", "full invoice"] as const;
  type Kind = (typeof KINDS)[number];

  const ofReceipt = (method: string, billId: string, path = "", body?: object) =>
    send(venue().app, venue().cookie, method, `/api/sales/${billId}/receipt${path}`, body);

  /** The prints of `saleId`, oldest first. */
  const jobsOf = (saleId: string) =>
    venue().db.all<{ id: string; copy: number; status: string; printerId: string }>(
      sql`select id, receipt_copy as copy, status, printer_id as printerId from print_jobs
        where sale_id = ${saleId} and kind = 'document' order by rowid`,
    );

  /** Marks the prints of `saleId` printed, or failed for good. */
  function endPrints(saleId: string, ended: "done" | "failed") {
    const [delivery, code] = ended === "done" ? ["sent", null] : ["failed", "transport_failed"];
    venue().db.run(sql`update print_jobs set status = ${ended}, attempts = ${MAX_DELIVERY_ATTEMPTS}
      where sale_id = ${saleId}`);
    venue().db.run(sql`update invoice_deliveries set status = ${delivery}, failure_code = ${code}
      where print_job_id in (select id from print_jobs where sale_id = ${saleId})`);
  }

  /** A bill whose document printed, reopened with a dish added, then closed by paying for it while
   * `closing`'s state holds: its first document and the correction. */
  async function correctedBill(kind: Kind, closing?: { set: SQL; undo: SQL }) {
    const { tabId, partyId } = await seatedWith(venue(), "Octopus", "Croquettes");
    if (kind === "full invoice") {
      await inTx(venue(), (tx) =>
        tx.update(taxpayer).set({ taxpayerDomicile: "8 Main Street, 28001 Madrid" }),
      );
      await chooseFullInvoice(venue(), tabId);
    }
    await pay(tabId, "card", "30.00");
    const saleId = await ownSale(tabId);
    ok(await ofReceipt("POST", tabId, "", {}));
    endPrints(saleId, "done");
    ok(await reopenInPlace(venue(), tabId));
    await sendDish(partyId, tabId);
    if (closing) venue().db.run(closing.set);
    try {
      await pay(tabId, "cash", "6.50");
    } finally {
      if (closing) venue().db.run(closing.undo);
    }
    const [correction] = correctivesOf(saleId);
    return { tabId, saleId, correctionId: correction!.id };
  }

  const printerOff = () => ({
    set: sql`update printers set active = 0 where id = ${v.printer1}`,
    undo: sql`update printers set active = 1 where id = ${v.printer1}`,
  });

  it.each(KINDS)(
    "says the correction's print waits, and hands over nothing yet (%s)",
    async (kind) => {
      const { tabId, correctionId } = await correctedBill(kind);
      const [job] = jobsOf(correctionId);

      const read = await ofReceipt("GET", tabId);
      const handover = await ofReceipt("POST", tabId, "/handover", {});

      expect(read.json).toMatchObject({ status: "queued", jobId: job!.id });
      expect(handover.json).toMatchObject({ code: "receipt.not_printed" });
    },
  );

  it.each(KINDS)(
    "says the correction's print failed, and Retry queues it again (%s)",
    async (kind) => {
      const { tabId, saleId, correctionId } = await correctedBill(kind);
      endPrints(correctionId, "failed");
      const [job] = jobsOf(correctionId);

      const read = await ofReceipt("GET", tabId);
      const retry = await ofReceipt("POST", tabId, "/retry", {});

      expect(read.json).toMatchObject({ status: "failed", jobId: job!.id, canRetry: true });
      ok(retry);
      expect(jobsOf(correctionId)).toEqual([
        job,
        { ...job, id: retry.json.jobId as string, status: "queued" },
      ]);
      expect(jobsOf(saleId)).toHaveLength(1);
    },
  );

  it.each(KINDS)(
    "prints once a correction that was never queued, ending its alert (%s)",
    async (kind) => {
      const { tabId, saleId, correctionId } = await correctedBill(kind, printerOff());
      expect(jobsOf(correctionId)).toEqual([]);
      expect(await alertsOf(venue(), correctionId)).toEqual(["failed"]);
      expect((await ofReceipt("GET", tabId)).json).toEqual({ status: "not_queued" });

      ok(await ofReceipt("POST", tabId, "", {}));
      ok(await ofReceipt("POST", tabId, "", {}));

      const jobs = jobsOf(correctionId);
      expect(jobs).toMatchObject([{ copy: 0, status: "queued", printerId: v.printer1 }]);
      expect(jobsOf(saleId)).toHaveLength(1);
      expect((await ofReceipt("GET", tabId)).json).toMatchObject({
        status: "queued",
        jobId: jobs[0]!.id,
      });
      endPrints(correctionId, "done");
      expect(await alertsOf(venue(), correctionId)).toEqual([]);
    },
  );

  it.each(KINDS)("hands over the correction once it has printed (%s)", async (kind) => {
    const { tabId, saleId, correctionId } = await correctedBill(kind);
    endPrints(correctionId, "done");

    const handover = await ofReceipt("POST", tabId, "/handover", {});

    ok(handover);
    const [job] = jobsOf(correctionId);
    expect(handover.json).toMatchObject({ status: "done", jobId: job!.id });
    const handedOver = (id: string) =>
      venue().db.all<{ by: string | null }>(
        sql`select handed_over_by as by from print_jobs where sale_id = ${id}`,
      );
    expect(handedOver(correctionId)).toEqual([{ by: venue().operatorId }]);
    expect(handedOver(saleId)).toEqual([{ by: null }]);
  });

  describe("read and printed by sale, as Bills does for the document on its screen", () => {
    const ofSale = (method: string, saleId: string, path: string, body?: object) =>
      send(venue().app, venue().cookie, method, `/api/transactions/${saleId}/${path}`, body);

    it.each(KINDS)("marks only the first document as an earlier version (%s)", async (kind) => {
      const { tabId, saleId, correctionId } = await correctedBill(kind);

      const first = await ofSale("GET", saleId, "receipt");
      const correction = await ofSale("GET", correctionId, "receipt");

      expect(first.json).toMatchObject({ workingOrderId: tabId, earlierVersion: true });
      expect(first.json).not.toHaveProperty("deliveryTracked");
      ok(correction);
      expect(correction.json).not.toHaveProperty("earlierVersion");
    });

    it.each(KINDS)(
      "prints the first document again, and answers nothing else about it (%s)",
      async (kind) => {
        const { saleId, correctionId } = await correctedBill(kind);
        endPrints(correctionId, "failed");
        const requestKey = randomUUID();

        for (const [method, path, body] of [
          ["GET", "receipt-print"],
          ["GET", "deliveries"],
          ["POST", "receipt-print/retry", {}],
          ["POST", "receipt-print/handover", {}],
          ["POST", "deliveries", { medium: "email", requestKey, recipient: "guest@example.test" }],
        ] as const)
          expect(
            (await ofSale(method, saleId, path, body)).json,
            `${method} ${path}`,
          ).toMatchObject({ code: "sale.not_found" });
        ok(await ofSale("POST", saleId, "reprint", {}));

        expect(jobsOf(saleId)).toMatchObject([{ copy: 0 }, { copy: 1, status: "queued" }]);
        expect(jobsOf(correctionId)).toHaveLength(1);
        expect(await emailedTo(saleId)).toEqual([]);
      },
    );

    it("prints the first receipt's original from Print again when its own print failed", async () => {
      const { saleId, correctionId } = await correctedBill("receipt");
      endPrints(saleId, "failed");
      endPrints(correctionId, "done");

      ok(await ofSale("POST", saleId, "reprint", {}));

      expect(jobsOf(saleId)).toMatchObject([{ status: "failed" }, { copy: 0, status: "queued" }]);
      expect(jobsOf(correctionId)).toHaveLength(1);
    });

    it.each(KINDS)("reads and retries the correction's failed print (%s)", async (kind) => {
      const { saleId, correctionId } = await correctedBill(kind);
      endPrints(correctionId, "failed");
      const [job] = jobsOf(correctionId);

      expect((await ofSale("GET", correctionId, "receipt-print")).json).toMatchObject({
        status: "failed",
        jobId: job!.id,
        canRetry: true,
      });
      const retry = await ofSale("POST", correctionId, "receipt-print/retry", {});

      ok(retry);
      expect(jobsOf(correctionId)).toMatchObject([
        { id: job!.id },
        { id: retry.json.jobId as string, status: "queued" },
      ]);
      expect(jobsOf(saleId)).toHaveLength(1);
    });

    it("marks nothing on a bill never reopened, nor before a correction is filed", async () => {
      const { tabId } = await settledCardBill();
      const saleId = await ownSale(tabId);
      const unmarked = async () => {
        const read = await ofSale("GET", saleId, "receipt");
        expect(read.json).toMatchObject({ workingOrderId: tabId });
        expect(read.json).not.toHaveProperty("earlierVersion");
      };

      await unmarked();
      expect((await ofSale("GET", saleId, "receipt-print")).json).toMatchObject({
        code: "sale.not_found",
      });
      ok(await reopenInPlace(venue(), tabId));
      await unmarked();
    });
  });
});
