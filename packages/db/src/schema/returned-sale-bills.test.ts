import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { refusalOn, restrictRefused, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from "../sql-state.js";
import { isRefusal } from "../unique-violation.js";
import { captureError } from "../testing/errors.js";
import { seedCashSale, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { workingOrders } from "./orders.js";
import { returnedSaleBills } from "./returned-sale-bills.js";

const MISSING_BILL = "dddddddd-0000-4000-8000-000000000009";

describe("returned_sale_bills", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let saleId: string;
  let billId: string;

  beforeEach(async () => {
    db = suite.db;
    ({ saleId } = await seedCashSale(db));
    ({ id: billId } = await seedWorkingOrder(db, { status: "placed", label: "T4" }));
  });

  function link(values: Partial<typeof returnedSaleBills.$inferInsert> = {}) {
    return db.insert(returnedSaleBills).values({ saleId, workingOrderId: billId, ...values });
  }

  it("a link names a held sale and a held bill", async () => {
    await link();
    expect(await db.select().from(returnedSaleBills)).toEqual([{ saleId, workingOrderId: billId }]);
  });

  it("a link to a missing bill is refused", async () => {
    const error = await captureError(() => link({ workingOrderId: MISSING_BILL }));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    expect(await db.select().from(returnedSaleBills)).toEqual([]);
  });

  it("a sale has at most one link", async () => {
    await link();
    const { id: otherBill } = await seedWorkingOrder(db, { status: "placed", label: "T5" });
    const error = await captureError(() => link({ workingOrderId: otherBill }));
    expect(
      refusalOn(error, UNIQUE_VIOLATION, { table: "returned_sale_bills", columns: ["sale_id"] }),
    ).toBe(true);
    expect(await db.select().from(returnedSaleBills)).toEqual([{ saleId, workingOrderId: billId }]);
  });

  it("a link is never changed or deleted", async () => {
    await link();
    const { id: otherBill } = await seedWorkingOrder(db, { status: "placed", label: "T5" });
    const raised = "returned_sale_bills is append-only";
    const update = await captureError(() =>
      db.run(
        sql`update returned_sale_bills set working_order_id = ${otherBill} where sale_id = ${saleId}`,
      ),
    );
    expect(triggerRaised(update, raised)).toBe(true);
    const remove = await captureError(() =>
      db.run(sql`delete from returned_sale_bills where sale_id = ${saleId}`),
    );
    expect(triggerRaised(remove, raised)).toBe(true);
    expect(await db.select().from(returnedSaleBills)).toEqual([{ saleId, workingOrderId: billId }]);
  });

  it("a linked bill cannot be deleted", async () => {
    await link();
    const error = await captureError(() =>
      db.delete(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(restrictRefused(error)).toBe(true);
    expect(
      await db
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    ).toEqual([{ id: billId }]);
  });
});
