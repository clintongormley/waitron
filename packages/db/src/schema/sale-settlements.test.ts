import { triggerRaised } from "../constraint-target.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { COVERAGE_REFUSAL, POST_SETTLEMENT_REFUSAL } from "../trigger-refusals.js";
import { withTransaction } from "../tenancy.js";
import { captureError, engineErrorMessage } from "../testing/errors.js";
import { correctionReasonFor, seedDevice, seedNode, seedVenue } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { saleLines, saleSettlements, sales, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";

/**
 * What this file does NOT check:
 *  - a table-wide wipe: there is no trigger event for `DROP TABLE`, so a caller that can issue DDL
 *    can still empty this table (`packages/store/src/append-only.ts`).
 *  - by how much a failing settlement was short: the coverage refusal is a fixed sentence
 *    (`packages/db/src/trigger-refusals.ts`).
 */

const AT = "2026-07-20T19:20:30+00:00";

let seriesA = "";
let nodeA = "";
let deviceA = "";

async function seed(db: Database): Promise<void> {
  await seedVenue(db, {
    name: "Fixture Venue A",
    invoiceLocales: ["es", "ca"],
  });
  nodeA = await seedNode(db);
  ({ deviceId: deviceA } = await seedDevice(db));
  const [a] = await db
    .insert(invoiceSeries)
    .values({ nodeId: nodeA, code: "FA", purpose: "standard" })
    .returning({ id: invoiceSeries.id });
  seriesA = a!.id;
}

/**
 * Writes a sale, one line and the given tenders, returning its id. Coverage is checked on
 * sale_settlements INSERT, so this fixture can stage a shortfall before declaring settlement.
 */
async function recordSale(
  db: Database,
  total: number,
  tenderRows: { method: "cash" | "card"; amount: number; tipAmount?: number }[],
): Promise<string> {
  return withTransaction(db, async (tx) => {
    const [sale] = await tx
      .insert(sales)
      .values({
        source: "device",
        deviceId: deviceA,
        nodeId: nodeA,
        seriesId: seriesA,
        invoiceNumber: 1,
        issuedAt: AT,
        issuedOffsetMinutes: 120,
        total,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es", "ca"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
      })
      .returning({ id: sales.id });
    await tx.insert(saleLines).values({
      saleId: sale!.id,
      lineNo: 1,
      name: "Espresso",
      descriptions: { es: "Espresso", ca: "Single espresso" },
      quantity: 1000,
      unitPrice: total,
      vatRate: 1000,
      lineTotal: total,
    });
    await tx.insert(tenders).values(
      tenderRows.map((t) => ({
        saleId: sale!.id,
        method: t.method,
        amount: t.amount,
        tipAmount: t.tipAmount ?? 0,
        settledAt: AT,
      })),
    );
    return sale!.id;
  });
}

describe("sale settlements — schema shape", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  /** A table's stored `CREATE TABLE` text — where SQLite keeps its CHECK constraint names. */
  const ddlOf = (table: string): string =>
    suite.db.all<{ sql: string }>(
      sql`select sql from sqlite_master where type = 'table' and name = ${table}`,
    )[0]!.sql;

  const triggersOn = (table: string): string[] =>
    suite.db
      .all<{ name: string }>(
        sql`select name from sqlite_master where type = 'trigger' and tbl_name = ${table}
             order by name`,
      )
      .map((row) => row.name);

  it("tenders gains tip_amount and its tightened/new check constraints", () => {
    const cols = suite.db.all<{ name: string }>(
      sql`select name from pragma_table_info('tenders') where name = 'tip_amount'`,
    );
    expect(cols).toHaveLength(1);

    const ddl = ddlOf("tenders");
    expect(ddl).toContain(`CONSTRAINT "tenders_amount_ck"`);
    expect(ddl).toContain(`CONSTRAINT "tenders_tip_amount_ck"`);
  });

  it("sale_settlements exists, is append-only, and sales lost tip_amount/amount_charged", () => {
    const settlements = suite.db.all<{ name: string }>(
      sql`select name from sqlite_master where type = 'table' and name = 'sale_settlements'`,
    );
    expect(settlements).toHaveLength(1);

    // The append-only pair `@waitron/store` installs for every table declared `appendOnly()`.
    expect(triggersOn("sale_settlements")).toEqual([
      "sale_settlements_append_only_delete",
      "sale_settlements_append_only_update",
      "sale_settlements_check_coverage",
      "sale_settlements_reject_reopened_bill",
    ]);

    const dropped = suite.db.all<{ name: string }>(
      sql`select name from pragma_table_info('sales')
           where name in ('tip_amount', 'amount_charged')`,
    );
    expect(dropped).toEqual([]);
  });

  it("the deferred coverage triggers are gone and the new ones exist", () => {
    const named = suite.db
      .all<{ name: string }>(
        sql`select name from sqlite_master where type = 'trigger'
             and name in ('sales_check_tender_coverage', 'tenders_check_tender_coverage',
                          'sale_settlements_check_coverage', 'tenders_reject_post_settlement')
             order by name`,
      )
      .map((row) => row.name);
    expect(named).toEqual(["sale_settlements_check_coverage", "tenders_reject_post_settlement"]);
  });
});

describe("sale settlements — coverage on the settlement INSERT", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  beforeEach(async () => {
    await seed(suite.db);
  });

  it("accepts a settlement whose tenders sum to total plus tips", async () => {
    // €70 sale, paid €75 of which €5 is tip: sum(amount) 75 = total 70 + tips 5. The control for
    // the coverage guard: a guard that refused every settlement would fail here.
    const saleId = await recordSale(suite.db, 7000, [
      { method: "card", amount: 7500, tipAmount: 500 },
    ]);
    const [row] = await suite.db
      .insert(saleSettlements)
      .values({ saleId, settledAt: AT })
      .returning();
    expect(row!.saleId).toBe(saleId);
  });

  it("refuses a settlement whose tenders do not sum to total plus tips", async () => {
    const saleId = await recordSale(suite.db, 7000, [{ method: "cash", amount: 5000 }]);
    const error = await captureError(() =>
      suite.db.insert(saleSettlements).values({ saleId, settledAt: AT }),
    );
    // The class AND the words, so a CHECK failure or a foreign-key refusal cannot pass as a
    // coverage refusal: `RAISE(ABORT, …)` shares its result code with `ON DELETE RESTRICT`
    // (`packages/db/src/sql-state.ts`), and only the text separates the two.
    expect(triggerRaised(error, COVERAGE_REFUSAL)).toBe(true);
    expect(engineErrorMessage(error)).toBe(COVERAGE_REFUSAL);
  });
});

describe("sale settlements — coverage of a receipt made a full invoice", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let invoiceNumber = 0;

  beforeEach(async () => {
    invoiceNumber = 0;
    await seed(suite.db);
  });

  async function insertSale(overrides: Partial<typeof sales.$inferInsert>): Promise<string> {
    invoiceNumber += 1;
    const [row] = await suite.db
      .insert(sales)
      .values({
        source: "device",
        deviceId: deviceA,
        nodeId: nodeA,
        seriesId: seriesA,
        invoiceNumber,
        issuedAt: AT,
        issuedOffsetMinutes: 120,
        total: 0,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es", "ca"],
        fiscalBackend: "verifactu",
        fiscalState: "recorded",
        correctionReason: correctionReasonFor(overrides),
        ...overrides,
      })
      .returning({ id: sales.id });
    return row!.id;
  }

  /**
   * Receipt €9.00 with the given tenders, credited −€9.00 and made a full invoice of €12.00. The
   * credit and the full invoice do not cancel, so counting either, or both, changes what the
   * receipt owes.
   */
  async function reissuedReceipt(tendered: number): Promise<{ receipt: string; invoice: string }> {
    const receipt = await insertSale({ total: 900 });
    await suite.db
      .insert(tenders)
      .values({ saleId: receipt, method: "card", amount: tendered, settledAt: AT });
    const credit = await insertSale({ total: -900, creditsSaleId: receipt });
    const invoice = await insertSale({
      total: 1200,
      counterpartyTaxId: "B99999999",
      counterpartyLegalName: "Acme Corp SL",
      counterpartyCountryCode: "ES",
    });
    await suite.db.run(
      sql`insert into sale_reissues (id, original_sale_id, credit_sale_id, invoice_sale_id, created_at)
            values (${randomUUID()}, ${receipt}, ${credit}, ${invoice}, ${AT})`,
    );
    return { receipt, invoice };
  }

  /** The reissued receipt, with a refund of −€3.00 on its full invoice: the receipt owes €6.00. */
  async function refundedOnInvoice(tendered: number): Promise<string> {
    const { receipt, invoice } = await reissuedReceipt(tendered);
    await insertSale({ total: -300, correctsSaleId: invoice });
    return receipt;
  }

  /**
   * The reissued receipt, its full invoice replaced by one of €15.00, and a refund of −€3.00 on
   * that replacement: the receipt owes €6.00.
   */
  async function refundedOnReplacement(tendered: number): Promise<string> {
    const { receipt, invoice } = await reissuedReceipt(tendered);
    const replacement = await insertSale({
      total: 1500,
      correctsSaleId: invoice,
      replacesOriginal: true,
    });
    await insertSale({ total: -300, correctsSaleId: replacement });
    return receipt;
  }

  async function settlementRefused(receipt: string): Promise<void> {
    const error = await captureError(() =>
      suite.db.insert(saleSettlements).values({ saleId: receipt, settledAt: AT }),
    );
    expect(triggerRaised(error, COVERAGE_REFUSAL)).toBe(true);
    expect(engineErrorMessage(error)).toBe(COVERAGE_REFUSAL);
    expect(
      await suite.db.select().from(saleSettlements).where(eq(saleSettlements.saleId, receipt)),
    ).toEqual([]);
  }

  async function settlementAccepted(receipt: string): Promise<void> {
    const [row] = await suite.db
      .insert(saleSettlements)
      .values({ saleId: receipt, settledAt: AT })
      .returning();
    expect(row!.saleId).toBe(receipt);
  }

  it("refuses €9.00 of tenders: the full invoice's refund is counted against the receipt", async () => {
    await settlementRefused(await refundedOnInvoice(900));
  });

  it("accepts €6.00 of tenders: neither the credit nor the full invoice is counted", async () => {
    await settlementAccepted(await refundedOnInvoice(600));
  });

  it("refuses €9.00 of tenders: a refund of the full invoice's replacement is counted", async () => {
    await settlementRefused(await refundedOnReplacement(900));
  });

  it("accepts €6.00 of tenders: the replacement itself is not counted", async () => {
    await settlementAccepted(await refundedOnReplacement(600));
  });
});

describe("sale settlements — append-only", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let settlementId = "";

  beforeEach(async () => {
    await seed(suite.db);
    const saleId = await recordSale(suite.db, 1000, [{ method: "card", amount: 1000 }]);
    const [row] = await suite.db
      .insert(saleSettlements)
      .values({ saleId, settledAt: AT })
      .returning({ id: saleSettlements.id });
    settlementId = row!.id;
  });

  it("refuses to UPDATE a settlement, via the trigger backstop", async () => {
    const error = await captureError(() =>
      suite.db
        .update(saleSettlements)
        .set({ settledAt: "2026-07-21T19:20:30+00:00" })
        .where(eq(saleSettlements.id, settlementId)),
    );
    expect(triggerRaised(error, "sale_settlements is append-only")).toBe(true);
    expect(engineErrorMessage(error)).toBe("sale_settlements is append-only");
  });

  it("refuses to DELETE a settlement, via the trigger backstop", async () => {
    const error = await captureError(() =>
      suite.db.delete(saleSettlements).where(eq(saleSettlements.id, settlementId)),
    );
    expect(triggerRaised(error, "sale_settlements is append-only")).toBe(true);
    expect(engineErrorMessage(error)).toBe("sale_settlements is append-only");
  });
});

describe("sale settlements — no tender after settlement", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let saleId = "";

  beforeEach(async () => {
    await seed(suite.db);
    saleId = await recordSale(suite.db, 1000, [{ method: "card", amount: 1000 }]);
    await suite.db.insert(saleSettlements).values({ saleId, settledAt: AT });
  });

  it("rejects a tender inserted after the sale is settled", async () => {
    const error = await captureError(() =>
      withTransaction(suite.db, (tx) =>
        tx.insert(tenders).values({ saleId, method: "cash", amount: 500, settledAt: AT }),
      ),
    );
    expect(triggerRaised(error, POST_SETTLEMENT_REFUSAL)).toBe(true);
    expect(engineErrorMessage(error)).toBe(POST_SETTLEMENT_REFUSAL);
  });
});
