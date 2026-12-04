import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { checkFailed, refusalOn, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { UNIQUE_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import { seedCashSale, seedPerson, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { copiedBillAnswers } from "./copied-bill-answers.js";
import { workingOrders } from "./orders.js";

const PERSON = "cccccccc-0000-4000-8000-000000000002";
const AT = "2026-11-30T12:00:00.000Z";
const REFUSED = "working order cannot make that transition";

describe("copied_bill_answers and clearing a printed bill's mark", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let billId: string;

  beforeEach(async () => {
    db = suite.db;
    await seedPerson(db, { id: PERSON, displayName: "Manager" });
    const bill = await seedWorkingOrder(db, {
      status: "placed",
      beforeRestore: true,
      label: "T4",
      openedAt: AT,
    });
    billId = bill.id;
  });

  function answer(values: Partial<typeof copiedBillAnswers.$inferInsert> = {}) {
    return db.insert(copiedBillAnswers).values({
      workingOrderId: billId,
      billRevision: 0,
      answer: "normal",
      personId: PERSON,
      answeredAt: AT,
      ...values,
    });
  }

  function clearMark() {
    return db
      .update(workingOrders)
      .set({ beforeRestore: false })
      .where(eq(workingOrders.id, billId));
  }

  async function mark(): Promise<boolean> {
    const [row] = await db
      .select({ beforeRestore: workingOrders.beforeRestore })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    return row!.beforeRestore;
  }

  it("a printed bill's mark clears once a normal answer is stored", async () => {
    await answer();
    await clearMark();
    expect(await mark()).toBe(false);
  });

  it("a printed bill's mark does not clear without the answer", async () => {
    const error = await captureError(() => clearMark());
    expect(triggerRaised(error, REFUSED)).toBe(true);
    expect(await mark()).toBe(true);
  });

  it("a paid-on-old-box answer does not clear a printed bill's mark", async () => {
    await answer({ answer: "paid_on_old_box", oldInvoiceNumber: "T1-1" });
    const error = await captureError(() => clearMark());
    expect(triggerRaised(error, REFUSED)).toBe(true);
    expect(await mark()).toBe(true);
  });

  it("the clear changes nothing else", async () => {
    await answer();
    const withLabel = await captureError(() =>
      db
        .update(workingOrders)
        .set({ beforeRestore: false, label: "T5" })
        .where(eq(workingOrders.id, billId)),
    );
    expect(triggerRaised(withLabel, REFUSED)).toBe(true);
    const withRevision = await captureError(() =>
      db
        .update(workingOrders)
        .set({ beforeRestore: false, revision: sql`${workingOrders.revision} + 1` })
        .where(eq(workingOrders.id, billId)),
    );
    expect(triggerRaised(withRevision, REFUSED)).toBe(true);
    expect(await mark()).toBe(true);
  });

  it("a mark set again after an answer clears only on an answer at the bill's current revision", async () => {
    await answer();
    await clearMark();
    await db
      .update(workingOrders)
      .set({ revision: sql`${workingOrders.revision} + 1` })
      .where(eq(workingOrders.id, billId));
    await db.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId));

    const earlier = await captureError(() => clearMark());
    expect(triggerRaised(earlier, REFUSED)).toBe(true);
    expect(await mark()).toBe(true);

    await answer({ billRevision: 1 });
    await clearMark();
    expect(await mark()).toBe(false);
  });

  it("a bill has one answer at each revision", async () => {
    await answer();
    const error = await captureError(() =>
      answer({ answer: "paid_on_old_box", oldInvoiceNumber: "T1-1" }),
    );
    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "copied_bill_answers",
        columns: ["working_order_id", "bill_revision"],
      }),
    ).toBe(true);
    expect(await db.select().from(copiedBillAnswers)).toEqual([
      expect.objectContaining({ workingOrderId: billId, billRevision: 0, answer: "normal" }),
    ]);
  });

  it("an answer is never changed or deleted", async () => {
    await answer();
    const raised = "copied_bill_answers is append-only";
    const update = await captureError(() =>
      db.run(
        sql`update copied_bill_answers set answer = 'paid_on_old_box' where working_order_id = ${billId}`,
      ),
    );
    expect(triggerRaised(update, raised)).toBe(true);
    const remove = await captureError(() =>
      db.run(sql`delete from copied_bill_answers where working_order_id = ${billId}`),
    );
    expect(triggerRaised(remove, raised)).toBe(true);
    expect(await db.select().from(copiedBillAnswers)).toEqual([
      expect.objectContaining({ workingOrderId: billId, answer: "normal" }),
    ]);
  });

  it("a normal answer carries no invoice", async () => {
    const error = await captureError(() => answer({ oldInvoiceNumber: "T1-1" }));
    expect(checkFailed(error, "copied_bill_answers_old_invoice_ck")).toBe(true);
    expect(await db.select().from(copiedBillAnswers)).toEqual([]);
  });
  describe("a sold-on-old-box answer", () => {
    const CK = "copied_bill_answers_old_invoice_ck";
    let saleId: string;

    beforeEach(async () => {
      ({ saleId } = await seedCashSale(db));
    });

    it("a sold-on-old-box answer has no person, names a sale and no number", async () => {
      await answer({ answer: "sold_on_old_box", personId: null, saleId });
      expect(await db.select().from(copiedBillAnswers)).toEqual([
        expect.objectContaining({
          workingOrderId: billId,
          answer: "sold_on_old_box",
          personId: null,
          saleId,
          oldInvoiceNumber: null,
        }),
      ]);
    });

    it("a sold-on-old-box answer with a person is refused", async () => {
      const error = await captureError(() => answer({ answer: "sold_on_old_box", saleId }));
      expect(checkFailed(error, CK)).toBe(true);
      expect(await db.select().from(copiedBillAnswers)).toEqual([]);
    });

    it("a sold-on-old-box answer with no sale is refused", async () => {
      const error = await captureError(() => answer({ answer: "sold_on_old_box", personId: null }));
      expect(checkFailed(error, CK)).toBe(true);
      expect(await db.select().from(copiedBillAnswers)).toEqual([]);
    });

    it("a sold-on-old-box answer with a typed number is refused", async () => {
      const error = await captureError(() =>
        answer({ answer: "sold_on_old_box", personId: null, saleId, oldInvoiceNumber: "T1-1" }),
      );
      expect(checkFailed(error, CK)).toBe(true);
      expect(await db.select().from(copiedBillAnswers)).toEqual([]);
    });

    it("a normal answer naming a sale is refused", async () => {
      const error = await captureError(() => answer({ saleId }));
      expect(checkFailed(error, CK)).toBe(true);
      expect(await db.select().from(copiedBillAnswers)).toEqual([]);
    });

    it("a normal or paid-on-old-box answer with no person is refused", async () => {
      const normal = await captureError(() => answer({ personId: null }));
      expect(checkFailed(normal, CK)).toBe(true);
      const paid = await captureError(() =>
        answer({ answer: "paid_on_old_box", personId: null, oldInvoiceNumber: "T1-1" }),
      );
      expect(checkFailed(paid, CK)).toBe(true);
      expect(await db.select().from(copiedBillAnswers)).toEqual([]);
    });
  });
});
