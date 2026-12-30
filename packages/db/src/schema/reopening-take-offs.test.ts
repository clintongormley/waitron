import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { checkFailed, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import { seedCashSale, seedPerson, seedWorkingOrder } from "../testing/seed.js";
import { TAKE_OFF_CHANGE_REFUSAL, TAKE_OFF_DELETE_REFUSAL } from "../trigger-refusals.js";
import { useVenueDb } from "../testing/venue-db.js";
import { isRefusal } from "../unique-violation.js";
import { adjustments } from "./adjustments/index.js";
import { billReopenings } from "./bill-reopenings.js";
import { reopeningTakeOffs } from "./reopening-take-offs.js";

const MISSING = "dddddddd-0000-4000-8000-000000000009";
const PERSON = "cccccccc-0000-4000-8000-000000000001";
const AT = "2026-12-08T12:00:00.000Z";

describe("reopening_take_offs", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let row: typeof reopeningTakeOffs.$inferInsert;

  beforeEach(async () => {
    db = suite.db;
    await seedPerson(db, { id: PERSON, displayName: "Lucy" });
    const { saleId, workingOrderId } = await reopenable();
    const [reopening] = await db
      .insert(billReopenings)
      .values({
        workingOrderId,
        reopenedAt: AT,
        reopenedBy: PERSON,
        statusBefore: "placed",
        reopenedVersionId: saleId,
      })
      .returning();
    const [record] = await db
      .insert(adjustments)
      .values({
        workingOrderId,
        splits: [],
        reasonId: MISSING,
        reasonName: "Entry error",
        policySnapshot: {} as never,
        action: "discount_amount",
        beforeAmount: 2000,
        afterAmount: 0,
        reduction: 2000,
        nominalValue: 2000,
        requestedBy: PERSON,
      })
      .returning();
    row = {
      recordId: record!.id,
      reopeningId: reopening!.id,
      before: { lines: [] },
      canPutBack: true,
    };
  });

  async function reopenable() {
    const { saleId, nodeId } = await seedCashSale(db);
    const { id } = await seedWorkingOrder(db, { status: "placed", nodeId });
    const [receipt] = db.all<{ id: string }>(sql`insert into sales
      (id, working_order_id, source, node_id, series_id, invoice_number, issued_at,
        issued_offset_minutes, total, vat_breakdown, locale, invoice_locales, fiscal_backend,
        fiscal_state)
      select 'receipt', ${id}, 'operator_script', node_id, series_id, invoice_number + 1, issued_at,
        0, total, vat_breakdown, locale, invoice_locales, fiscal_backend, fiscal_state
      from sales where id = ${saleId} returning id`);
    return { saleId: receipt!.id, workingOrderId: id };
  }

  const write = (other: Partial<typeof row> = {}) =>
    db.insert(reopeningTakeOffs).values({ ...row, ...other });

  const refused = async (statement: ReturnType<typeof sql>, message: string) =>
    expect(triggerRaised(await captureError(() => db.run(statement)), message)).toBe(true);

  it("keeps what a take-off changed, once per record, never changed or deleted", async () => {
    await write();
    const kept = [{ ...row, putBackAt: null }];
    expect(await db.select().from(reopeningTakeOffs)).toEqual(kept);
    await expect(write()).rejects.toThrow();
    for (const changed of [
      sql`can_put_back = 0`,
      sql`before = '{}'`,
      sql`record_id = 'other'`,
      sql`reopening_id = 'other'`,
    ]) {
      await refused(sql`update reopening_take_offs set ${changed}`, TAKE_OFF_CHANGE_REFUSAL);
      await refused(
        sql`update reopening_take_offs set put_back_at = ${AT}, ${changed}`,
        TAKE_OFF_CHANGE_REFUSAL,
      );
    }
    await refused(sql`delete from reopening_take_offs`, TAKE_OFF_DELETE_REFUSAL);
    expect(await db.select().from(reopeningTakeOffs)).toEqual(kept);
  });

  it("is marked put back once, and not deleted after", async () => {
    await write();
    await db.update(reopeningTakeOffs).set({ putBackAt: AT });
    for (const at of [AT, "2026-12-08T13:00:00.000Z", null])
      await refused(
        sql`update reopening_take_offs set put_back_at = ${at}`,
        TAKE_OFF_CHANGE_REFUSAL,
      );
    await refused(sql`delete from reopening_take_offs`, TAKE_OFF_DELETE_REFUSAL);
    expect(await db.select().from(reopeningTakeOffs)).toEqual([{ ...row, putBackAt: AT }]);
  });

  it("refuses a record or a reopening that is not held", async () => {
    for (const missing of [{ recordId: MISSING }, { reopeningId: MISSING }]) {
      const error = await captureError(() => write(missing));
      expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    }
  });

  it("refuses anything but an object to restore", async () => {
    const error = await captureError(() => write({ before: [] }));
    expect(checkFailed(error, "reopening_take_offs_before_ck")).toBe(true);
  });
});
