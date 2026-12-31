import { pressClose } from "./testing/exactly-paid-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  billAdvances,
  invoiceCorrections,
  sales,
  taxpayer,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { closeInvoiceCorrection } from "./invoice-corrections.js";
import { endMeal } from "./meal-end.js";
import {
  cancelBillOnTill,
  cancelBillRequest,
  closeWithoutPayingPath,
} from "./testing/cancel-bill.js";
import {
  cashPayment,
  inTx,
  send,
  seatedWith,
  statusOf,
  strandedPending,
  torteByReaderBody,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  deferredCloseVenue,
  refusal,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { createTable } from "./testing/live-table.js";
import { lineIdOf } from "./testing/adjustment-venue.js";
import { observedTableActionBody } from "./testing/table-action-fixture.js";
import {
  adminTillCookie,
  chooseFullInvoice,
  pressChange,
} from "./testing/full-invoice-give-back.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { LIGHTHOUSE } from "./testing/moved-deferred-invoice.js";
import { REISSUE_CUSTOMER } from "./testing/reissued-receipt.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace, serve, split } from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let t: DeferredCloseKit;
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
    venue = t.venue;
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
  },
});

async function mark(billId: string) {
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
  );
}

async function partyOf(billId: string): Promise<{ partyId: string }> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return { partyId: row!.partyId! };
}

function partyRevision(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

/** A party bill of Seafood rice (35.00) and Torte (18.00), sent to the kitchen, marked as a switch leaves it unless
 * `marked` is false. */
async function tab(marked = true): Promise<string> {
  const { tabId: billId } = await seatedWith(venue, "Seafood rice", TORTE);
  if (marked) await mark(billId);
  return billId;
}

function deps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
  };
}

/** The bill, printed while unmarked, then marked as a switch leaves a printed bill. */
async function printedTab(): Promise<string> {
  const billId = await tab(false);
  const served = await serve(venue, await partyOf(billId), billId);
  expect(served.status, JSON.stringify(served.json)).toBe(200);
  await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
  await mark(billId);
  return billId;
}

/** A call made without a route: a refusal answers its code and params with no status. */
type Outcome = { status?: number; json: Record<string, unknown> };

async function direct(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    await run();
    return { status: 200, json: {} };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { json: { code: error.code, params: error.params } };
  }
}

async function answerNormal(billId: string) {
  await inTx(venue, async (tx) => {
    const [row] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    await answerCopiedBill(
      tx,
      deps(),
      venue.cfg,
      billId,
      {
        expectedRevision: row!.revision,
        expectedEdit: await readBillEditState(tx, billId),
        answer: "normal",
      },
      venue.operatorId,
    );
  });
}

function salesOf(billId: string) {
  return inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId)));
}

async function refusedWithNothingWritten(billId: string, run: () => Promise<Outcome>) {
  const before = await tableSnapshot(venue.db);
  const answered = await run();
  if (answered.status !== undefined)
    expect(answered.status, JSON.stringify(answered.json)).toBe(409);
  expect(answered.json).toEqual({
    code: "copied_bill.unanswered",
    params: { workingOrderId: billId },
  });
  expect(await tableSnapshot(venue.db)).toEqual(before);
}

function partPayment(billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "5.00",
    method: "cash",
    tendered: "5.00",
    applied: "5.00",
    tip: "0.00",
  });
}

function paymentPreview(billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments/preview`, {
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "60.00",
    applied: "53.00",
    tip: "0.00",
  });
}

async function itemsBody(billId: string) {
  return {
    ...(await torteByReaderBody(venue, billId)),
    entry: undefined,
    method: "cash",
    tendered: "18.00",
  };
}

async function payForItems(billId: string) {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments`,
    await itemsBody(billId),
  );
}

async function payForItemsPreview(billId: string) {
  const { picks, method, tendered, applied, tip } = await itemsBody(billId);
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/item-payments/preview`,
    { picks, method, tendered, applied, tip },
  );
}

async function leftUnpaid(billId: string) {
  const { partyId } = await partyOf(billId);
  return send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId,
    expectedPartyRevision: partyRevision(partyId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    reason: "Guests left without paying",
    override: { personId: venue.adminId, pin: "1234" },
  });
}

async function print(billId: string) {
  const { partyId } = await partyOf(billId);
  const edit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  return direct(() =>
    inTx(venue, (tx) =>
      endMeal(
        tx,
        deps(),
        venue.cfg,
        partyId,
        {
          billId,
          expectedPartyRevision: partyRevision(partyId),
          expectedEdits: [
            {
              billId,
              editorVersion: edit.editorVersion,
              draftId: edit.draftId,
              draftRevision: edit.draftRevision,
            },
          ],
          submissionId: randomUUID(),
          printAnyway: true,
        },
        venue.operatorId,
        null,
      ),
    ),
  );
}

async function closeLater(billId: string, expectedTotal: string): Promise<Outcome> {
  const { partyId } = await partyOf(billId);
  return direct(async () => t.close(await t.requestFor(billId, expectedTotal, partyId)));
}

/** Each action that files or records an unpaid bill, with the total a bill of that shape asks it
 * to confirm. */
const unpaidActions: [string, (billId: string, total: string) => Promise<Outcome>][] = [
  ["Print bill", (id) => print(id)],
  ["Left unpaid", (id) => leftUnpaid(id)],
  ["Close as paid later", closeLater],
];

function reopen(billId: string) {
  return split(venue, billId, venue.cookie, venue.app);
}

async function makeItAFullInvoice(billId: string) {
  const [sale] = await salesOf(billId);
  return send(venue.app, venue.cookie, "POST", `/api/transactions/${sale!.id}/full-invoice`, {
    recipient: { ...REISSUE_CUSTOMER, address: "Calle Mayor 2, 28013 Madrid, Madrid" },
  });
}

const actions: [string, (billId: string) => Promise<Outcome>, () => Promise<string>][] = [
  ["a whole payment", (id) => cashPayment(venue, venue.cookie, id, "60.00"), () => tab()],
  ["a part payment", partPayment, () => tab()],
  ["the payment preview", paymentPreview, () => tab()],
  ["Pay for items", payForItems, () => tab()],
  ["Pay for items' preview", payForItemsPreview, () => tab()],
  ["Pay for items on a printed bill", payForItems, printedTab],
  ["Print bill", print, () => tab()],
  ["Left unpaid", leftUnpaid, printedTab],
  ["Reopen bill", reopen, printedTab],
  ["Make it a full invoice", makeItAFullInvoice, printedTab],
];

describe("a marked bill refuses money and invoices until it is answered", () => {
  for (const [name, run, bill] of actions)
    it(`${name} is refused copied_bill.unanswered with nothing written, and served after a normal answer`, async () => {
      const billId = await bill();

      await refusedWithNothingWritten(billId, () => run(billId));

      await answerNormal(billId);
      const served = await run(billId);
      expect(served.status, JSON.stringify(served.json)).toBe(200);
    });

  it("Close as paid later, on a bill this box opened, is refused copied_bill.unanswered with nothing written, and served after a normal answer", async () => {
    const billId = await t.counterOrder("placed");
    await mark(billId);
    const before = await tableSnapshot(venue.db);

    const error = await refusal(t.close(await t.requestFor(billId, "18.00", null)));

    expect(error.code).toBe("copied_bill.unanswered");
    expect(error.params).toEqual({ workingOrderId: billId });
    expect(await tableSnapshot(venue.db)).toEqual(before);
    await answerNormal(billId);
    expect(await t.close(await t.requestFor(billId, "18.00", null))).toMatchObject({
      workingOrderId: billId,
      total: "18.00",
    });
  });

  for (const [name, run] of unpaidActions)
    it(`${name} on a printed bill is refused copied_bill.unanswered before its own refusals, with nothing written`, async () => {
      const billId = await printedTab();

      await refusedWithNothingWritten(billId, () => run(billId, "53.00"));
    });

  it("a refund on a marked bill is accepted", async () => {
    const billId = await tab(false);
    const paid = await partPayment(billId);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await mark(billId);

    const refunded = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${(paid.json.payment as { id: string }).id}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Returned",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    expect(await salesOf(billId)).toEqual([]);
  });

  it("a placed Counter order's cancel is refused copied_bill.unanswered with nothing written, and served after a normal answer", async () => {
    const billId = await t.counterOrder("placed", true);
    const override = { personId: venue.adminId, pin: "1234" };
    const path = closeWithoutPayingPath(billId);
    const { shown } = (await send(venue.app, venue.cookie, "GET", path)).json;
    await mark(billId);
    const request = await cancelBillRequest(venue.db, billId, shown, override);

    await refusedWithNothingWritten(billId, () =>
      send(venue.app, venue.cookie, "POST", path, request),
    );

    await answerNormal(billId);
    const served = await cancelBillOnTill(venue, billId, { override });
    expect(served.status, JSON.stringify(served.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("abandoned");
  });

  it("an unpaid invoice is refused copied_bill.unanswered whichever action files it", async () => {
    const billId = await tab();

    await refusedWithNothingWritten(billId, () =>
      direct(() => printOrderForTest(deps(), venue.cfg, billId, venue.operatorId)),
    );
  });

  describe("Change customer", () => {
    /** A full invoice to the bill's chosen customer, printed while the bill was unmarked: the bill
     * and the invoice's sale. */
    async function printedFullInvoice(): Promise<{ billId: string; saleId: string }> {
      const billId = await tab(false);
      await chooseFullInvoice(venue, billId);
      const served = await serve(venue, await partyOf(billId), billId);
      expect(served.status, JSON.stringify(served.json)).toBe(200);
      await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
      const [sale] = await salesOf(billId);
      cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
      return { billId, saleId: sale!.id };
    }

    /** Signed in once per bill: a sign-in writes a session row, which the snapshot would see. */
    let cookie: string;

    async function readChange(saleId: string): Promise<Record<string, unknown>> {
      const read = await send(
        venue.app,
        cookie,
        "GET",
        `/api/transactions/${saleId}/customer-change`,
      );
      expect(read.status, JSON.stringify(read.json)).toBe(200);
      return read.json;
    }

    function changeTo(saleId: string, recipient: typeof LIGHTHOUSE) {
      return pressChange(venue.app, cookie, `/api/transactions/${saleId}/customer-change`, {
        submissionId: randomUUID(),
        recipient,
      });
    }

    it("on a printed full invoice nobody has paid, its read and its press are refused copied_bill.unanswered with nothing written, and served after a normal answer", async () => {
      const { billId, saleId } = await printedFullInvoice();
      await mark(billId);

      expect(await readChange(saleId)).toMatchObject({
        offered: true,
        refusal: { code: "copied_bill.unanswered" },
      });
      await refusedWithNothingWritten(billId, () => changeTo(saleId, LIGHTHOUSE));

      await answerNormal(billId);
      expect(await readChange(saleId)).not.toHaveProperty("refusal");
      const served = await changeTo(saleId, LIGHTHOUSE);
      expect(served.status, JSON.stringify(served.json)).toBe(200);
    });

    it("on a moved invoice's new invoice, its read and its press are refused copied_bill.unanswered by the original's bill", async () => {
      const { billId, saleId } = await printedFullInvoice();
      const moved = await changeTo(saleId, LIGHTHOUSE);
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      const invoiceSaleId = (moved.json.invoice as { saleId: string }).saleId;
      await mark(billId);

      expect(await readChange(invoiceSaleId)).toMatchObject({
        offered: true,
        refusal: { code: "copied_bill.unanswered" },
      });
      await refusedWithNothingWritten(billId, () =>
        changeTo(invoiceSaleId, { ...LIGHTHOUSE, legalName: "Lighthouse Supplies Group SA" }),
      );
    });
  });

  it("does not refuse a settled bill that still carries the mark", async () => {
    const billId = await tab();
    const paymentId = await strandedPending(venue, billId, 5300);
    await inTx(venue, (tx) =>
      completeBillPayment(tx, deps(), venue.cfg, paymentId, new Date(), {
        attestation: { attestedBy: venue.adminId, note: "Charged" },
      }),
    );
    expect(await statusOf(venue, billId)).toBe("settled");

    await expect(inTx(venue, (tx) => refuseUnansweredCopiedBill(tx, [billId]))).resolves.toBe(
      undefined,
    );
  });
});

describe("a marked bill's dishes stay on it until it is answered", () => {
  async function post(path: string, body: Record<string, unknown>): Promise<Outcome> {
    return send(
      venue.app,
      venue.cookie,
      "POST",
      path,
      await observedTableActionBody(
        venue.db,
        path,
        await observedBillActionBody(venue.db, path, body),
      ),
    );
  }

  async function freshBill(partyId: string): Promise<string> {
    const added = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/bills`, {
      expectedPartyRevision: partyRevision(partyId),
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    return added.json.billId as string;
  }

  async function freeTable(): Promise<string> {
    const { id } = await withTransaction(venue.db, (tx) =>
      createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
    );
    return id;
  }

  async function torte(billId: string): Promise<string[]> {
    return [await lineIdOf(venue, billId, 2)];
  }

  /** Each case: the marked bill, and the action that would carry its dishes off it or onto it. */
  const moves: [string, () => Promise<{ marked: string; run: () => Promise<Outcome> }>][] = [
    [
      "merging it into another bill",
      async () => {
        const marked = await tab();
        const { partyId } = await partyOf(marked);
        const into = await freshBill(partyId);
        return {
          marked,
          run: () =>
            post(`/api/bills/${into}/merge`, {
              fromBillId: marked,
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
    [
      "merging another bill into it",
      async () => {
        const marked = await tab();
        const { partyId } = await partyOf(marked);
        const from = await freshBill(partyId);
        return {
          marked,
          run: () =>
            post(`/api/bills/${marked}/merge`, {
              fromBillId: from,
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
    [
      "moving its dish to a new bill",
      async () => {
        const marked = await tab();
        const { partyId } = await partyOf(marked);
        return {
          marked,
          run: async () =>
            post(`/api/bills/${marked}/move-dishes`, {
              toBillId: null,
              lineIds: await torte(marked),
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
    [
      "moving its dish to another bill",
      async () => {
        const marked = await tab();
        const { partyId } = await partyOf(marked);
        const into = await freshBill(partyId);
        return {
          marked,
          run: async () =>
            post(`/api/bills/${marked}/move-dishes`, {
              toBillId: into,
              lineIds: await torte(marked),
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
    [
      "moving another bill's dish onto it",
      async () => {
        const marked = await tab(false);
        const { partyId } = await partyOf(marked);
        const from = await freshBill(partyId);
        const moved = await post(`/api/bills/${marked}/move-dishes`, {
          toBillId: from,
          lineIds: await torte(marked),
          expectedPartyRevision: partyRevision(partyId),
        });
        expect(moved.status, JSON.stringify(moved.json)).toBe(200);
        await mark(marked);
        return {
          marked,
          run: async () =>
            post(`/api/bills/${from}/move-dishes`, {
              toBillId: marked,
              lineIds: [await lineIdOf(venue, from, 1)],
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
    [
      "moving its dish to another table",
      async () => {
        const marked = await tab();
        const { partyId } = await partyOf(marked);
        const tableId = await freeTable();
        return {
          marked,
          run: async () =>
            post(`/api/bills/${marked}/move-dishes`, {
              toTableId: tableId,
              lineIds: await torte(marked),
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
    [
      "splitting the table with its dish",
      async () => {
        const marked = await tab();
        const { partyId } = await partyOf(marked);
        const tableId = await freeTable();
        const joined = await post(`/api/parties/${partyId}/join`, {
          tableId,
          expectedPartyRevision: partyRevision(partyId),
        });
        expect(joined.status, JSON.stringify(joined.json)).toBe(200);
        return {
          marked,
          run: async () =>
            post(`/api/parties/${partyId}/split-table`, {
              tableId,
              selection: {
                wholeBillIds: [],
                loose: [{ billId: marked, lineIds: await torte(marked) }],
              },
              expectedPartyRevision: partyRevision(partyId),
            }),
        };
      },
    ],
  ];

  for (const [name, arrange] of moves)
    it(`${name} is refused copied_bill.unanswered with nothing written, and served after a normal answer`, async () => {
      const { marked, run } = await arrange();

      await refusedWithNothingWritten(marked, run);

      await answerNormal(marked);
      const served = await run();
      expect([200, 204], JSON.stringify(served.json)).toContain(served.status);
    });
});

describe("a marked bill paid off by an edit holds its invoice until it is answered", () => {
  async function take(
    billId: string,
    amount: string,
    method: "cash" | "card" = "cash",
  ): Promise<string> {
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        method,
        ...(method === "cash" ? { tendered: amount } : { entry: "reader" }),
        applied: amount,
        tip: "0.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    return (paid.json.payment as { id: string }).id;
  }

  /** The 53.00 bill paid 40.00, then its Torte paid for on a bill of its own: 35.00 owed, 40.00
   * paid; then marked. */
  async function overpaidMarked(method: "cash" | "card" = "cash") {
    const billId = await tab(false);
    const paymentId = await take(billId, "40.00", method);
    const items = await payForItems(billId);
    expect(items.status, JSON.stringify(items.json)).toBe(200);
    await mark(billId);
    return { billId, paymentId };
  }

  async function expectHeldThenIssued(billId: string, manual = false) {
    expect(await salesOf(billId)).toEqual([]);
    expect(await statusOf(venue, billId)).toBe("open");
    await answerNormal(billId);
    if (manual) {
      expect(await salesOf(billId)).toEqual([]);
      expect(await statusOf(venue, billId)).toBe("open");
      expect((await pressClose(venue, venue.cookie, billId)).status).toBe(200);
    }
    expect(await salesOf(billId)).toHaveLength(1);
    expect(await statusOf(venue, billId)).toBe("settled");
  }

  it("cancelling a line", async () => {
    const billId = await tab(false);
    await take(billId, "18.00");
    await mark(billId);

    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1);

    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    await expectHeldThenIssued(billId);
  });

  for (const [name, run] of unpaidActions)
    it(`${name} on a bill paid off by cancelling a line is refused copied_bill.unanswered, with nothing written`, async () => {
      const billId = await tab(false);
      await take(billId, "18.00");
      await mark(billId);
      const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 1);
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);

      await refusedWithNothingWritten(billId, () => run(billId, "18.00"));
    });

  it("Keep overpaid as tip", async () => {
    const { billId } = await overpaidMarked("card");

    const kept = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID(), overpaid: "5.00", tip: "5.00" },
    );

    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    await expectHeldThenIssued(billId, true);
  });

  it("a refund that leaves the bill exactly paid is served, its invoice held", async () => {
    const { billId, paymentId } = await overpaidMarked();

    const refunded = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Returned",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );

    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    await expectHeldThenIssued(billId, true);
  });

  it("closing an advance's correction with nothing given back", async () => {
    const billId = await tab(false);
    const own = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "20.00",
        method: "cash",
        tendered: "20.00",
        applied: "20.00",
        tip: "0.00",
        ownReceipt: true,
      },
    );
    expect(own.status, JSON.stringify(own.json)).toBe(200);
    await take(billId, "15.00");
    await mark(billId);
    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    const [advance] = await inTx(venue, (tx) =>
      tx
        .select({ saleId: billAdvances.advanceSaleId })
        .from(billAdvances)
        .where(eq(billAdvances.workingOrderId, billId)),
    );
    const correctionId = randomUUID();
    await inTx(venue, (tx) =>
      tx.insert(invoiceCorrections).values({
        id: correctionId,
        originalSaleId: advance!.saleId,
        submissionId: randomUUID(),
        fingerprint: "test",
        gross: 2000,
        reason: "Paid too much",
        requestedBy: venue.operatorId,
        authorizedBy: venue.adminId,
        viaOverride: false,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        state: "open",
      }),
    );

    await inTx(venue, (tx) =>
      closeInvoiceCorrection(tx, deps(), venue.cfg, correctionId, { personId: venue.adminId }),
    );

    const [after] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.beforeRestore).toBe(true);
    await expectHeldThenIssued(billId);
  });

  it("a card payment already under way still settles the marked bill", async () => {
    const billId = await tab();
    const paymentId = await strandedPending(venue, billId, 5300);

    await inTx(venue, (tx) =>
      completeBillPayment(tx, deps(), venue.cfg, paymentId, new Date(), {
        attestation: { attestedBy: venue.adminId, note: "Charged" },
      }),
    );

    expect(await salesOf(billId)).toHaveLength(1);
    expect(await statusOf(venue, billId)).toBe("settled");
  });
});

describe("Keep as tip on a reopened bill", () => {
  const { billDiscount } = settledBillSteps(() => venue);

  /** A bill paid in cash, reopened and then worth €3.00 less, marked as a switch leaves it. */
  async function reopenedOverpaid(place: "table" | "Counter", marked = true): Promise<string> {
    const billId = place === "table" ? await tab(false) : await t.counterOrder("placed", true);
    const paid = await cashPayment(venue, venue.cookie, billId, "60.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("settled");
    for (const step of [() => reopenInPlace(venue, billId), () => billDiscount(billId, "3.00")]) {
      const answer = await step();
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    }
    if (marked) await mark(billId);
    return billId;
  }

  const keep = (billId: string) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/overpaid/keep-as-tip`, {
      submissionId: randomUUID(),
      overpaid: "3.00",
    });

  const tipsOn = (billId: string) =>
    venue.db.all(sql`select tip from bill_payments where working_order_id = ${billId}`);

  it.each(["table", "Counter"] as const)(
    "at the %s is refused copied_bill.unanswered with nothing written, and kept once after a normal answer",
    async (place) => {
      const billId = await reopenedOverpaid(place);

      await refusedWithNothingWritten(billId, () => keep(billId));

      await answerNormal(billId);
      expect(tipsOn(billId)).toEqual([{ tip: 0 }]);
      expect(await keep(billId)).toMatchObject({ status: 200 });
      expect(tipsOn(billId)).toEqual([{ tip: 300 }]);
    },
  );

  it("is accepted at once when the bill is no copy", async () => {
    const billId = await reopenedOverpaid("table", false);

    expect(await keep(billId)).toMatchObject({ status: 200 });
    expect(tipsOn(billId)).toEqual([{ tip: 300 }]);
  });

  it("says a card payment is waiting before it asks about the copy", async () => {
    const billId = await reopenedOverpaid("table");
    await strandedPending(venue, billId, 500);

    expect(await keep(billId)).toMatchObject({
      status: 409,
      json: { code: "order.payment_in_flight" },
    });
  });
});
