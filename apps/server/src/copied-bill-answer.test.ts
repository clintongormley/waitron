import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import { billPayments, copiedBillAnswers, sales, workingOrders } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { answerCopiedBill, type CopiedBillAnswer } from "./copied-bill-answer.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { readCopiedBills } from "./copied-bills-report.js";
import { saveDraft } from "./order-drafts.js";
import {
  cashPayment,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  refundAsManager,
  send,
  statusOf,
  strandedPending,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { pressClose, storeCash } from "./testing/exactly-paid-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

function deps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
  };
}

/** A party bill of Seafood rice, opened by another box unless `ours`, printed when `printed`, and
 * marked as every open and placed bill is after a switch. */
async function copiedBill(opts: { printed?: boolean; ours?: boolean; marked?: boolean } = {}) {
  const billId = await tabWith(venue, "Seafood rice");
  if (opts.ours !== true)
    await inTx(venue, async (tx) => {
      const node = await seedNode(tx);
      await tx.update(workingOrders).set({ nodeId: node }).where(eq(workingOrders.id, billId));
    });
  if (opts.printed === true) await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
  if (opts.marked !== false)
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  return billId;
}

type Choice = { answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null };

async function requestFor(billId: string, choice: Choice): Promise<CopiedBillAnswer> {
  return inTx(venue, async (tx) => {
    const [row] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    return {
      expectedRevision: row!.revision,
      expectedEdit: await readBillEditState(tx, billId),
      ...choice,
    };
  });
}

function answer(billId: string, request: CopiedBillAnswer) {
  return inTx(venue, (tx) =>
    answerCopiedBill(tx, deps(), venue.cfg, billId, request, venue.operatorId),
  );
}

async function ask(billId: string, choice: Choice) {
  return answer(billId, await requestFor(billId, choice));
}

async function bill(billId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  return row!;
}

async function answerRow(billId: string) {
  const rows = await inTx(venue, (tx) =>
    tx.select().from(copiedBillAnswers).where(eq(copiedBillAnswers.workingOrderId, billId)),
  );
  return rows;
}

async function salesOf(billId: string) {
  return inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId)));
}

function recordsOf(billId: string) {
  return venue.db.all(
    sql`select r.* from verifactu_records r join sales s on s.id = r.sale_id
        where s.working_order_id = ${billId} order by r.id`,
  );
}

async function refusal(run: Promise<unknown>): Promise<AppError> {
  const error = await run.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof AppError)) throw new Error(`expected a refusal, got ${String(error)}`);
  return error;
}

async function refusedWithNothingWritten(run: () => Promise<unknown>) {
  const before = await tableSnapshot(venue.db);
  const error = await refusal(run());
  expect(await tableSnapshot(venue.db)).toEqual(before);
  return error;
}

const settle = () =>
  settlePendingBillPayments({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    cfg: venue.cfg,
  });

describe("answerCopiedBill", () => {
  it("normal clears the mark on an open bill and records who and when", async () => {
    const billId = await copiedBill();
    const before = await bill(billId);
    const partyBefore = await partyRevisionOf(venue, billId);
    const started = new Date().toISOString();

    const result = await ask(billId, { answer: "normal" });

    const after = await bill(billId);
    expect(before.beforeRestore).toBe(true);
    expect(after.beforeRestore).toBe(false);
    expect(after.status).toBe("open");
    expect(after.revision).toBe(before.revision + 1);
    expect(result).toEqual({ revision: before.revision + 1 });
    expect(await partyRevisionOf(venue, billId)).toBe(partyBefore + 1);
    const [row] = await answerRow(billId);
    expect(row).toMatchObject({
      answer: "normal",
      personId: venue.operatorId,
      oldInvoiceNumber: null,
      saleId: null,
    });
    expect(row!.answeredAt >= started).toBe(true);
  });

  it("Not paid after a switch leaves a refunded bill open until staff close it", async () => {
    const billId = await copiedBill({ marked: false });
    const payment = await storeCash(venue, billId, "40.00");
    const refund = await refundAsManager(venue, billId, payment, "5.00", { overpaid: true });
    expect(refund.status, JSON.stringify(refund.json)).toBe(200);
    expect(await statusOf(venue, billId)).toBe("open");
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));

    await ask(billId, { answer: "normal" });

    expect(await bill(billId)).toMatchObject({ beforeRestore: false, status: "open" });
    expect(await salesOf(billId)).toEqual([]);
    expect((await pressClose(venue, venue.cookie, billId)).status).toBe(200);
    expect(await salesOf(billId)).toHaveLength(1);
  });

  it("normal on a printed bill keeps its receipt, and Pay settles that receipt", async () => {
    const billId = await copiedBill({ printed: true });
    const [sale] = await salesOf(billId);
    const before = await bill(billId);
    expect(before.status).toBe("placed");

    await ask(billId, { answer: "normal" });

    const after = await bill(billId);
    expect(after.beforeRestore).toBe(false);
    expect(after.revision).toBe(before.revision + 1);
    const paid = await cashPayment(venue, venue.cookie, billId, "500.00");
    expect(paid.status).toBe(200);
    const salesAfter = await salesOf(billId);
    expect(salesAfter.map((row) => row.id)).toEqual([sale!.id]);
    expect(await statusOf(venue, billId)).toBe("settled");
  });

  it("paid on the old box ends an open bill with no sale", async () => {
    const billId = await copiedBill();
    const before = await bill(billId);
    const partyBefore = await partyRevisionOf(venue, billId);

    const result = await ask(billId, {
      answer: "paid_on_old_box",
      oldInvoiceNumber: "  T1-000415 ",
    });

    const after = await bill(billId);
    expect(after.status).toBe("abandoned");
    expect(result).toEqual({ revision: after.revision });
    expect(after.revision).toBe(before.revision + 1);
    expect(await partyRevisionOf(venue, billId)).toBe(partyBefore + 1);
    expect(await salesOf(billId)).toEqual([]);
    expect(await answerRow(billId)).toMatchObject([
      {
        answer: "paid_on_old_box",
        oldInvoiceNumber: "T1-000415",
        saleId: null,
        personId: venue.operatorId,
      },
    ]);
  });

  it("paid on the old box gives the party a fresh bill when it was the party's only one", async () => {
    const billId = await copiedBill();
    const { partyId } = await bill(billId);

    await ask(billId, { answer: "paid_on_old_box", oldInvoiceNumber: null });

    const open = await inTx(venue, (tx) =>
      tx
        .select({ id: workingOrders.id, status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.partyId, partyId!)),
    );
    expect(open.filter((row) => row.status === "open")).toHaveLength(1);
    expect(open.find((row) => row.status === "open")!.id).not.toBe(billId);
  });

  it("paid on the old box keeps a printed bill's receipt", async () => {
    const billId = await copiedBill({ printed: true });
    const salesBefore = await salesOf(billId);
    const recordsBefore = recordsOf(billId);
    expect(salesBefore).toHaveLength(1);

    await ask(billId, { answer: "paid_on_old_box", oldInvoiceNumber: "T1-000416" });

    expect((await bill(billId)).status).toBe("abandoned");
    expect(await answerRow(billId)).toMatchObject([
      { answer: "paid_on_old_box", oldInvoiceNumber: "T1-000416", saleId: salesBefore[0]!.id },
    ]);
    expect(await salesOf(billId)).toEqual(salesBefore);
    expect(recordsOf(billId)).toEqual(recordsBefore);
  });

  it('"Not known" stores no number', async () => {
    const unknown = await copiedBill();
    const empty = await copiedBill();

    await ask(unknown, { answer: "paid_on_old_box", oldInvoiceNumber: null });
    await ask(empty, { answer: "paid_on_old_box", oldInvoiceNumber: "   " });

    expect((await answerRow(unknown))[0]!.oldInvoiceNumber).toBeNull();
    expect((await answerRow(empty))[0]!.oldInvoiceNumber).toBeNull();
  });

  it("refuses an old invoice number over 60 characters, writing nothing", async () => {
    const billId = await copiedBill();
    const request = await requestFor(billId, {
      answer: "paid_on_old_box",
      oldInvoiceNumber: "x".repeat(61),
    });

    const error = await refusedWithNothingWritten(() => answer(billId, request));

    expect(error.code).toBe("management.request_invalid");
    expect(error.params).toEqual({ field: "oldInvoiceNumber" });
    await ask(billId, { answer: "paid_on_old_box", oldInvoiceNumber: ` ${"x".repeat(60)} ` });
    expect((await answerRow(billId))[0]!.oldInvoiceNumber).toBe("x".repeat(60));
  });

  it("a bill this box opened is asked too", async () => {
    const normal = await copiedBill({ ours: true });
    const paid = await copiedBill({ ours: true });
    expect((await bill(normal)).nodeId).toBe(venue.cfg.nodeId);

    await ask(normal, { answer: "normal" });
    await ask(paid, { answer: "paid_on_old_box", oldInvoiceNumber: null });

    expect((await bill(normal)).beforeRestore).toBe(false);
    expect((await bill(paid)).status).toBe("abandoned");
  });

  describe("a bill answered normal and copied again is asked again", () => {
    for (const printed of [false, true])
      for (const choice of [
        { answer: "normal" },
        { answer: "paid_on_old_box", oldInvoiceNumber: null },
      ] as const)
        it(`${printed ? "a printed" : "an open"} bill answered ${choice.answer}`, async () => {
          const billId = await copiedBill({ printed });
          await ask(billId, { answer: "normal" });
          await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
          const before = await bill(billId);
          expect(before.beforeRestore).toBe(true);

          await ask(billId, choice);

          const after = await bill(billId);
          expect(after.revision).toBe(before.revision + 1);
          if (choice.answer === "normal") {
            expect(after.beforeRestore).toBe(false);
            expect(after.status).toBe(printed ? "placed" : "open");
          } else expect(after.status).toBe("abandoned");
          expect((await answerRow(billId)).map((row) => row.answer)).toEqual([
            "normal",
            choice.answer,
          ]);
        });
  });

  describe("a copied card payment waiting for a manager survives both answers", () => {
    for (const printed of [false, true])
      it(printed ? "on a printed bill" : "on an open bill", async () => {
        const billId = await copiedBill({ printed });
        const paymentId = await strandedPending(venue, billId, 500);

        for (const choice of [
          { answer: "normal" },
          { answer: "paid_on_old_box", oldInvoiceNumber: null },
        ] as const) {
          const request = await requestFor(billId, choice);
          const error = await refusedWithNothingWritten(() => answer(billId, request));
          expect(error.code).toBe("order.payment_in_flight");
        }
        await settle();

        const [payment] = await inTx(venue, (tx) =>
          tx.select().from(billPayments).where(eq(billPayments.id, paymentId)),
        );
        expect(payment!.state).toBe("pending");
        expect((await bill(billId)).beforeRestore).toBe(true);
      });
  });

  describe("refusals write nothing", () => {
    it("an unmarked bill", async () => {
      const billId = await copiedBill({ marked: false });
      const request = await requestFor(billId, { answer: "normal" });

      const error = await refusedWithNothingWritten(() => answer(billId, request));

      expect(error.code).toBe("copied_bill.not_marked");
      expect(error.params).toEqual({ workingOrderId: billId });
    });

    it("a settled bill", async () => {
      const billId = await copiedBill({ printed: true });
      await ask(billId, { answer: "normal" });
      expect((await cashPayment(venue, venue.cookie, billId, "500.00")).status).toBe(200);
      const request = await requestFor(billId, {
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      });

      const error = await refusedWithNothingWritten(() => answer(billId, request));

      expect(error.code).toBe("copied_bill.not_marked");
    });

    it("a settled bill still carrying the mark", async () => {
      const billId = await copiedBill();
      // A card payment already under way settles a marked bill; a new payment waits for the answer.
      const paymentId = await strandedPending(venue, billId, 3500);
      await inTx(venue, (tx) =>
        completeBillPayment(tx, deps(), venue.cfg, paymentId, new Date(), {
          attestation: { attestedBy: venue.adminId, note: "Charged" },
        }),
      );
      expect(await bill(billId)).toMatchObject({ status: "settled", beforeRestore: true });
      const request = await requestFor(billId, { answer: "normal" });

      const error = await refusedWithNothingWritten(() => answer(billId, request));

      expect(error.code).toBe("copied_bill.not_marked");
    });

    it("a bill that does not exist", async () => {
      const missing = randomUUID();
      const error = await refusedWithNothingWritten(() =>
        answer(missing, { expectedRevision: 0, expectedEdit: null, answer: "normal" }),
      );

      expect(error.code).toBe("working_order.not_found");
    });

    it("a stale revision", async () => {
      const billId = await copiedBill();
      const request = await requestFor(billId, { answer: "normal" });

      const error = await refusedWithNothingWritten(() =>
        answer(billId, { ...request, expectedRevision: request.expectedRevision - 1 }),
      );

      expect(error.code).toBe("working_order.out_of_date");
      expect(error.params).toEqual({ workingOrderId: billId, revision: request.expectedRevision });
    });

    it("a stale bill editor", async () => {
      const billId = await copiedBill();
      const request = await requestFor(billId, { answer: "normal" });

      const error = await refusedWithNothingWritten(() =>
        answer(billId, {
          ...request,
          expectedEdit: { ...request.expectedEdit!, editorVersion: 99 },
        }),
      );

      expect(error.code).toBe("draft.out_of_date");
      expect(error.params).toMatchObject({ billId });
    });

    it("a stale revision after another answer cleared the mark", async () => {
      const billId = await copiedBill();
      const first = await requestFor(billId, { answer: "normal" });
      const second = await requestFor(billId, {
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      });
      await answer(billId, first);

      const error = await refusedWithNothingWritten(() => answer(billId, second));

      expect(error.code).toBe("working_order.out_of_date");
    });

    it("money held on the bill", async () => {
      const billId = await copiedBill({ marked: false });
      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payments`,
        {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "5.00",
          method: "cash",
          tendered: "5.00",
          applied: "5.00",
          tip: "0.00",
        },
      );
      expect(paid.status).toBe(200);
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      const request = await requestFor(billId, {
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      });

      const error = await refusedWithNothingWritten(() => answer(billId, request));

      expect(error.code).toBe("bill.payments_received");
      await ask(billId, { answer: "normal" });
      expect((await bill(billId)).beforeRestore).toBe(false);
    });

    it("an unsent dish on the bill", async () => {
      const billId = await copiedBill();
      const { partyId } = await bill(billId);
      await inTx(venue, async (tx) =>
        saveDraft(tx, partyId!, venue.operatorId, {
          billId,
          expectedEdit: await readBillEditState(tx, billId),
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: venue.offerFor("Seafood rice"), quantity: "1" }],
        }),
      );
      const request = await requestFor(billId, {
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      });

      const error = await refusedWithNothingWritten(() => answer(billId, request));

      expect(error.code).toBe("bill.unsent_dishes");
    });
  });

  describe("a copied bill settled while its table's payment was unanswered, then reopened", () => {
    function salesCount(): number {
      return venue.db.all<{ n: number }>(sql`select count(*) as n from sales`)[0]!.n;
    }

    async function reopenedCopy() {
      const billId = await copiedBill();
      const paymentId = await strandedPending(venue, billId, 3500);
      await inTx(venue, (tx) =>
        completeBillPayment(tx, deps(), venue.cfg, paymentId, new Date(), {
          attestation: { attestedBy: venue.adminId, note: "Charged" },
        }),
      );
      expect((await reopenInPlace(venue, billId)).status).toBe(200);
      expect(await bill(billId)).toMatchObject({ status: "open", beforeRestore: true });
      return billId;
    }

    it("still asks whether its table paid", async () => {
      const billId = await reopenedCopy();
      const { partyId } = await bill(billId);

      const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);

      expect(read.status).toBe(200);
      const found = (read.json as unknown as Record<string, unknown>[]).find(
        (row) => row.workingOrderId === billId,
      )!;
      expect(found.status).toBe("open");
      expect(found.fromCopy).toBe(true);
      expect(await inTx(venue, (tx) => unansweredCopiedBillRefusal(tx, [billId]))).toMatchObject({
        code: "copied_bill.unanswered",
        params: { workingOrderId: billId },
      });
      const listed = await inTx(venue, (tx) => readCopiedBills(tx, venue.cfg.nodeId));
      expect(listed.find((row) => row.billId === billId)?.ending).toBe("not_answered");
    });

    it("refuses the answer paid_on_old_box as reopened, writing nothing", async () => {
      const billId = await reopenedCopy();
      const request = await requestFor(billId, {
        answer: "paid_on_old_box",
        oldInvoiceNumber: null,
      });

      const error = await refusedWithNothingWritten(() => answer(billId, request));

      expect(error.code).toBe("bill.reopened");
      expect(error.params).toEqual({ workingOrderId: billId });
    });

    it("takes the answer normal, clearing the mark and leaving the bill reopened", async () => {
      const billId = await reopenedCopy();
      const request = await requestFor(billId, { answer: "normal" });
      const salesBefore = salesCount();

      await answer(billId, request);

      expect((await bill(billId)).beforeRestore).toBe(false);
      expect(await answerRow(billId)).toEqual([
        expect.objectContaining({ answer: "normal", workingOrderId: billId }),
      ]);
      expect(await inTx(venue, (tx) => unansweredCopiedBillRefusal(tx, [billId]))).toBeNull();
      expect(await statusOf(venue, billId)).toBe("open");
      expect(
        venue.db.all(
          sql`select closed_at as at, closed_how as how from bill_reopenings where working_order_id = ${billId}`,
        ),
      ).toEqual([{ at: null, how: null }]);
      expect(salesCount()).toBe(salesBefore);
    });
  });
});
