import { checkFailed, refusalOn, triggerRaised } from "../constraint-target.js";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  NOT_NULL_VIOLATION,
  UNIQUE_VIOLATION,
} from "../sql-state.js";
import { isRefusal } from "../unique-violation.js";
import { withTransaction } from "../tenancy.js";
import { captureError, engineErrorMessage } from "../testing/errors.js";
import {
  correctionReasonFor,
  seedDevice,
  seedNode,
  seedPerson,
  seedVenue,
} from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import {
  CORRECTS_A_RESTATEMENT_REFUSAL,
  RESTATED_TWICE_REFUSAL,
  RESTATEMENT_AFTER_DIFFERENCES_REFUSAL,
  RESTATEMENT_TARGET_REFUSAL,
  CORRECTS_A_CORRECTION_REFUSAL,
} from "../trigger-refusals.js";
import { saleVoids } from "./sale-voids.js";
import { saleLines, sales, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";
import { departments } from "./venue-service/service.js";

/**
 * What this file does NOT check:
 *  - a table-wide wipe: there is no trigger event for `DROP TABLE`, so nothing refuses a caller
 *    that can issue DDL (`packages/store/src/append-only.ts`).
 *  - a money column's WIDTH: `pragma table_info` reports only the declared word, so the money case
 *    shows an integer rather than a decimal, not how wide the integer is.
 *  - a menu foreign key's NAME on `sale_lines`: SQLite stores none, so the menu case
 *    matches the key's column.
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
  const [a] = await db
    .insert(invoiceSeries)
    .values({ nodeId: nodeA, code: "FA", purpose: "standard" })
    .returning({ id: invoiceSeries.id });
  seriesA = a!.id;
  ({ deviceId: deviceA } = await seedDevice(db));
}

function saleValues(overrides: Record<string, unknown> = {}) {
  return {
    source: "device" as const,
    deviceId: deviceA as string | null,
    nodeId: nodeA,
    seriesId: seriesA,
    invoiceNumber: 1,
    issuedAt: AT,
    issuedOffsetMinutes: 120,
    total: 100,
    // `[]`: these fixtures do not exercise the breakdown; record-sale.test.ts checks its content.
    vatBreakdown: [] as { rate: string; base: string; tax: string }[],
    locale: "es",
    invoiceLocales: ["es", "ca"],
    fiscalBackend: "verifactu",
    fiscalState: "recorded" as const,
    correctionReason: correctionReasonFor(overrides),
    ...overrides,
  };
}

/**
 * Writes a sale — header, lines and tenders — in one transaction.
 *
 * Tender coverage is checked only when settlement is declared (sale-settlements.test.ts), so a
 * sale written here may stand uncovered. The default tender is coherent anyway (amount = total, no
 * tip) so callers can settle it if they need to.
 */
async function recordCompleteSale(
  db: Database,
  overrides: Record<string, unknown> = {},
  tenderRows: { method: "cash" | "card"; amount: number; tipAmount?: number }[] = [
    { method: "card", amount: 100 },
  ],
): Promise<string> {
  return withTransaction(db, async (tx) => {
    const [sale] = await tx.insert(sales).values(saleValues(overrides)).returning({ id: sales.id });
    await tx.insert(saleLines).values({
      saleId: sale!.id,
      lineNo: 1,
      name: "Espresso",
      descriptions: { es: "Espresso", ca: "Single espresso" },
      // One unit and a 10.00% rate, counted in whole thousandths and whole basis points.
      quantity: 1000,
      unitPrice: 100,
      vatRate: 1000,
      lineTotal: 100,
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

/** A table's stored `CREATE TABLE` text — where SQLite keeps its CHECK constraints and their
 * names. */
function ddlOf(db: Database, table: string): string {
  return db.all<{ sql: string }>(
    sql`select sql from sqlite_master where type = 'table' and name = ${table}`,
  )[0]!.sql;
}

function columnsOf(db: Database, table: string): { name: string; type: string; notnull: number }[] {
  return db.all<{ name: string; type: string; notnull: number }>(
    sql.raw(`select name, type, "notnull" from pragma_table_info('${table}')`),
  );
}

describe("sales — the commercial record", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  beforeEach(async () => {
    await seed(suite.db);
  });

  it("keeps total as the sale's only money, with the tip on the tender", async () => {
    // A €1.00 sale paid with a €1.50 tender carrying a €0.50 tip — three distinct figures, so the
    // sale's total cannot be mistaken for either tender value.
    const id = await recordCompleteSale(suite.db, {}, [
      { method: "card", amount: 150, tipAmount: 50 },
    ]);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(row!.total).toBe(100);
    const [tender] = await suite.db.select().from(tenders).where(eq(tenders.saleId, id));
    expect(tender!.amount).toBe(150);
    expect(tender!.tipAmount).toBe(50);
  });

  it("stores a line's hardware unit and refuses one outside the list", async () => {
    const saleId = await recordCompleteSale(suite.db);
    const line = (lineNo: number, hardwareUnit: string | null) =>
      sql`insert into sale_lines
            (id, sale_id, line_no, name, descriptions, quantity, unit_price, vat_rate, line_total,
             hardware_unit)
          values (${`line-${lineNo}`}, ${saleId}, ${lineNo}, 'Wine', '{}', 200000, 9, 1000, 1636,
                  ${hardwareUnit})`;
    await suite.db.execute(line(2, "ml"));
    await suite.db.execute(line(3, null));
    const error = await captureError(() => suite.db.execute(line(4, "litre")));
    expect(checkFailed(error, "sale_lines_hardware_unit_ck")).toBe(true);
    expect(
      (
        await suite.db.execute(
          sql`select line_no, hardware_unit from sale_lines where sale_id = ${saleId} order by line_no`,
        )
      ).rows,
    ).toEqual([
      { line_no: 1, hardware_unit: null },
      { line_no: 2, hardware_unit: "ml" },
      { line_no: 3, hardware_unit: null },
    ]);
  });

  it("stores a positive sale price quantity and refuses zero or negative ones", async () => {
    const saleId = await recordCompleteSale(suite.db);
    for (const [lineNo, priceQuantity] of [
      [2, 0],
      [3, -1],
    ] as const) {
      const error = await captureError(() =>
        suite.db.insert(saleLines).values({
          saleId,
          lineNo,
          name: "Espresso",
          descriptions: { es: "Espresso", ca: "Single espresso" },
          quantity: 1000,
          priceQuantity,
          unitPrice: 100,
          vatRate: 1000,
          lineTotal: 100,
        }),
      );
      expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
      expect(engineErrorMessage(error)).toMatch(/sale_lines_price_quantity_ck/);
    }
    await suite.db.insert(saleLines).values({
      saleId,
      lineNo: 2,
      name: "Espresso",
      descriptions: { es: "Espresso", ca: "Single espresso" },
      quantity: 1000,
      priceQuantity: 1,
      unitPrice: 100,
      vatRate: 1000,
      lineTotal: 100,
    });
    const [stored] = await suite.db
      .select({ priceQuantity: saleLines.priceQuantity })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, saleId), eq(saleLines.lineNo, 1)));
    expect(stored.priceQuantity).toBe(1000);
    const [positive] = await suite.db
      .select({ priceQuantity: saleLines.priceQuantity })
      .from(saleLines)
      .where(and(eq(saleLines.saleId, saleId), eq(saleLines.lineNo, 2)));
    expect(positive.priceQuantity).toBe(1);
  });

  it.each([0, 1000, 2.5])("refuses a receipt guest count of %s", async (receiptGuestCount) => {
    const error = await captureError(() =>
      recordCompleteSale(suite.db, {
        receiptGuestCount,
        receiptTradingName: "Dining room",
        receiptPrintsTradingName: false,
      }),
    );
    expect(checkFailed(error, "sales_receipt_guest_count_ck")).toBe(true);
  });

  it.each([
    [{ receiptTradingName: "Dining room" }, "sales_receipt_header_ck"],
    [{ receiptPrintsTradingName: false }, "sales_receipt_header_ck"],
    [{ receiptDepartmentId: "missing" }, "sales_receipt_header_ck"],
    [{ receiptGuestCount: 2 }, "sales_receipt_guest_count_recorded_ck"],
  ] as const)("refuses incomplete receipt facts %j", async (receipt, constraint) => {
    const error = await captureError(() => recordCompleteSale(suite.db, receipt));
    expect(checkFailed(error, constraint)).toBe(true);
  });

  it.each([
    { receiptDepartmentId: "missing", receiptTradingName: "", receiptPrintsTradingName: false },
    { authorizedBy: "missing" },
    { operatorId: "missing" },
  ])("refuses a sale naming a missing department or person %j", async (overrides) => {
    const error = await captureError(() => recordCompleteSale(suite.db, overrides));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it.each([1, 4, 999])(
    "stores receipt facts with %s guests, or leaves all facts absent",
    async (receiptGuestCount) => {
      const operatorId = await seedPerson(suite.db, { displayName: "Operator" });
      const authorizedBy = await seedPerson(suite.db, { displayName: "Authoriser" });
      const [{ id: receiptDepartmentId }] = await suite.db
        .insert(departments)
        .values({ name: "Dining room", tradingName: "Dining room" })
        .returning({ id: departments.id });
      const receipt = {
        receiptGuestCount,
        receiptDepartmentId,
        receiptTradingName: "Dining room",
        receiptPrintsTradingName: false,
        operatorId,
        authorizedBy,
      };
      const saleId = await recordCompleteSale(suite.db, receipt);
      const [stored] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
      expect(stored).toMatchObject(receipt);

      const withoutFacts = await recordCompleteSale(suite.db, { invoiceNumber: 2 });
      const [plain] = await suite.db.select().from(sales).where(eq(sales.id, withoutFacts));
      expect(plain).toMatchObject({
        receiptGuestCount: null,
        receiptDepartmentId: null,
        receiptTradingName: null,
        receiptPrintsTradingName: null,
        operatorId: null,
        authorizedBy: null,
      });
    },
  );

  it("requires the person named on a void to exist", async () => {
    const saleId = await recordCompleteSale(suite.db);
    const voidedBy = await seedPerson(suite.db);
    const values = { saleId, reason: "Entered twice", voidedAt: AT };
    const error = await captureError(() =>
      suite.db.insert(saleVoids).values({ ...values, voidedBy: "missing" }),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    const [row] = await suite.db
      .insert(saleVoids)
      .values({ ...values, voidedBy })
      .returning();
    expect(row?.voidedBy).toBe(voidedBy);
  });

  it("rejects a duplicate invoice number within a series", async () => {
    // AEAT refuses a duplicate record; the database refuses first.
    await recordCompleteSale(suite.db);
    const error = await captureError(() => recordCompleteSale(suite.db));
    expect(isRefusal(error, UNIQUE_VIOLATION)).toBe(true);
  });

  it("permits the same invoice number in two different series", async () => {
    const [other] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId: nodeA, code: "RA", purpose: "corrective" })
      .returning({ id: invoiceSeries.id });
    await recordCompleteSale(suite.db);
    const second = await recordCompleteSale(suite.db, { seriesId: other!.id });
    expect(second).toBeTruthy();
  });

  it("stores every monetary column as an integer, a whole count of cents", () => {
    const wanted: [string, string][] = [
      ["sales", "total"],
      ["sale_lines", "unit_price"],
      ["sale_lines", "line_total"],
      ["tenders", "amount"],
      ["tenders", "tip_amount"],
    ];
    for (const [table, column] of wanted) {
      const col = columnsOf(suite.db, table).find((c) => c.name === column);
      expect(col, `${table}.${column} must exist`).toBeDefined();
      expect(col!.type).toBe("INTEGER");
    }
  });

  it("stores vat_breakdown as a NOT NULL column", () => {
    // NOT NULL is what makes every sale-creating path populate it. `json` is a Drizzle read/write
    // mode, not a column type, so the stored type cannot tell this column from a plain text one.
    const col = columnsOf(suite.db, "sales").find((c) => c.name === "vat_breakdown");
    expect(col).toEqual({ name: "vat_breakdown", type: "TEXT", notnull: 1 });
  });

  it("sums line totals exactly, with no float drift", async () => {
    // On integer columns this asserts only that the database sums cents.
    const id = await withTransaction(suite.db, async (tx) => {
      const [sale] = await tx
        .insert(sales)
        .values(saleValues({ total: 100 }))
        .returning({ id: sales.id });
      await tx.insert(saleLines).values(
        [10, 20, 70].map((amount, i) => ({
          saleId: sale!.id,
          lineNo: i + 1,
          name: "Espresso",
          descriptions: { es: "Espresso", ca: "Single espresso" },
          quantity: 1000,
          unitPrice: amount,
          vatRate: 1000,
          lineTotal: amount,
        })),
      );
      await tx.insert(tenders).values({
        saleId: sale!.id,
        method: "cash",
        amount: 100,
        settledAt: AT,
      });
      return sale!.id;
    });

    const [summed] = suite.db.all<{ total: string }>(
      sql`select cast(sum(line_total) as text) as total from sale_lines where sale_id = ${id}`,
    );
    expect(summed!.total).toBe("100");
  });

  it("returns money and the two scaled counts beside it as JS numbers", async () => {
    const id = await recordCompleteSale(suite.db, {}, [
      { method: "card", amount: 150, tipAmount: 50 },
    ]);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(typeof row!.total).toBe("number");
    const [tender] = await suite.db.select().from(tenders).where(eq(tenders.saleId, id));
    expect(typeof tender!.amount).toBe("number");
    expect(typeof tender!.tipAmount).toBe("number");
    const [line] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, id));
    expect(typeof line!.quantity).toBe("number");
    expect(typeof line!.vatRate).toBe("number");
  });

  it("stores issued_at with its offset alongside", async () => {
    // The offset is what makes a receipt reprinted from another timezone still read 21:20.
    const id = await recordCompleteSale(suite.db, { issuedOffsetMinutes: 120 });
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(row!.issuedOffsetMinutes).toBe(120);
  });

  it("requires a node_id referencing nodes", async () => {
    const col = columnsOf(suite.db, "sales").find((c) => c.name === "node_id");
    expect(col!.notnull).toBe(1);
    const plainId = await recordCompleteSale(suite.db);
    const [plain] = await suite.db.select().from(sales).where(eq(sales.id, plainId));
    expect(plain!.nodeId).toBe(nodeA);
    // Raw SQL because the drizzle insert type requires node_id. `id` is stated because it is a
    // `$defaultFn` column Drizzle fills client-side, and omitting it would be refused NOT NULL on
    // the WRONG column.
    const error = await captureError(() =>
      withTransaction(suite.db, async (tx) =>
        tx.run(
          sql`insert into sales (id, source, device_id, series_id, invoice_number, issued_at,
                 issued_offset_minutes, total, vat_breakdown, locale, invoice_locales,
                 fiscal_backend, fiscal_state)
               values ('sale-no-node', 'device', ${deviceA}, ${seriesA}, 2, ${AT}, 120,
                 100, '[]', 'es', '["es","ca"]', 'verifactu', 'recorded')`,
        ),
      ),
    );
    expect(isRefusal(error, NOT_NULL_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("NOT NULL constraint failed: sales.node_id");
  });

  it("rejects a node_id that does not exist with a foreign-key violation", async () => {
    const error = await captureError(() =>
      suite.db.insert(sales).values(
        saleValues({
          invoiceNumber: 2,
          nodeId: "99999999-9999-4999-8999-999999999999",
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("rejects a device_id that does not exist with a foreign-key violation", async () => {
    const error = await captureError(() =>
      suite.db
        .insert(sales)
        .values(saleValues({ invoiceNumber: 2, deviceId: "99999999-9999-4999-8999-999999999999" })),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("has no till column", () => {
    expect(columnsOf(suite.db, "sales").map((c) => c.name)).not.toContain("till_id");
  });

  it("accepts origin dashboard with no device, and refuses it with one", async () => {
    const dashboardId = await recordCompleteSale(suite.db, {
      invoiceNumber: 2,
      source: "dashboard",
      deviceId: null,
    });
    const [row] = await suite.db
      .select({ source: sales.source, deviceId: sales.deviceId })
      .from(sales)
      .where(eq(sales.id, dashboardId));
    expect(row).toEqual({ source: "dashboard", deviceId: null });
    const error = await captureError(() =>
      suite.db.insert(sales).values(saleValues({ invoiceNumber: 3, source: "dashboard" })),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("CHECK constraint failed: sales_source_device_ck");
  });

  it("refuses a sale from a job that issues no sales", async () => {
    const error = await captureError(() =>
      suite.db
        .insert(sales)
        .values(saleValues({ invoiceNumber: 2, source: "payment_check", deviceId: null })),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("CHECK constraint failed: sales_source_ck");
  });

  it("refuses a device source with no device", async () => {
    const error = await captureError(() =>
      suite.db.insert(sales).values(saleValues({ invoiceNumber: 2, deviceId: null })),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("CHECK constraint failed: sales_source_device_ck");
  });

  it("refuses a sale with no source", async () => {
    const error = await captureError(() =>
      suite.db.insert(sales).values(saleValues({ invoiceNumber: 2, source: null, deviceId: null })),
    );
    expect(isRefusal(error, NOT_NULL_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toBe("NOT NULL constraint failed: sales.source");
  });

  it("accepts a device sale and a demo seed sale with no device", async () => {
    const demoId = await recordCompleteSale(suite.db, {
      invoiceNumber: 2,
      source: "demo_seed",
      deviceId: null,
    });
    const deviceSaleId = await recordCompleteSale(suite.db, { invoiceNumber: 3 });
    const rows = await suite.db
      .select({ id: sales.id, source: sales.source, deviceId: sales.deviceId })
      .from(sales);
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: demoId, source: "demo_seed", deviceId: null },
        { id: deviceSaleId, source: "device", deviceId: deviceA },
      ]),
    );
  });
});

describe("sales — locale snapshot", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  beforeEach(async () => {
    await seed(suite.db);
  });

  it("snapshots the ordered invoice_locales as at issuance", async () => {
    const id = await recordCompleteSale(suite.db);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(row!.invoiceLocales).toEqual(["es", "ca"]);
  });

  it("does not change an existing sale when the venue receipt languages change", async () => {
    // A receipt reprinted a year later must read identically to the one the customer took, and
    // corrective invoices inherit the ORIGINAL list.
    const id = await recordCompleteSale(suite.db);
    await seedVenueSettings(suite.db, { invoiceLocales: ["en"] });
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(row!.invoiceLocales).toEqual(["es", "ca"]);
    expect(row!.locale).toBe("es");
  });

  it("preserves locale order, not just membership", async () => {
    // Both languages render on the same invoice in this order.
    const id = await recordCompleteSale(suite.db, { invoiceLocales: ["ca", "es"], locale: "ca" });
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(row!.invoiceLocales).toEqual(["ca", "es"]);
  });

  it("rejects a locale that is not in the snapshot", async () => {
    const error = await captureError(() => recordCompleteSale(suite.db, { locale: "en" }));
    expect(engineErrorMessage(error)).toMatch(/sales_locale_member_ck/);
  });

  it("rejects more than two invoice locales", async () => {
    const error = await captureError(() =>
      recordCompleteSale(suite.db, { invoiceLocales: ["es", "ca", "en"] }),
    );
    expect(engineErrorMessage(error)).toMatch(/sales_invoice_locales_ck/);
  });
});

describe("sales — tender coverage", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  beforeEach(async () => {
    await seed(suite.db);
  });

  it("accepts a split tender across two rows", async () => {
    // No coverage check at tender INSERT, so this only asserts both rows land.
    const id = await recordCompleteSale(suite.db, {}, [
      { method: "cash", amount: 100 },
      { method: "card", amount: 50 },
    ]);
    const found = await suite.db.select().from(tenders).where(eq(tenders.saleId, id));
    expect(found).toHaveLength(2);
  });

  // tenders_amount_ck. The sale these hang off is unsettled, so the post-settlement tender guard
  // never fires; the CHECK is what rejects.
  it("rejects a zero-amount tender", async () => {
    const id = await recordCompleteSale(suite.db);
    // amount 0 with the default tip 0 passes tenders_tip_amount_ck (0 <= 0), so tenders_amount_ck
    // is the only constraint that can fire here.
    const error = await captureError(() =>
      suite.db.insert(tenders).values({ saleId: id, method: "cash", amount: 0, settledAt: AT }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/tenders_amount_ck/);
  });

  it("rejects a negative-amount tender", async () => {
    const id = await recordCompleteSale(suite.db);
    // Only the CLASS is pinned, NOT the constraint name: a negative amount violates both
    // tenders_amount_ck and tenders_tip_amount_ck, and which name the engine reports is not
    // guaranteed. The zero case above is the one that isolates tenders_amount_ck.
    const error = await captureError(() =>
      suite.db.insert(tenders).values({
        saleId: id,
        method: "cash",
        amount: -1000,
        settledAt: AT,
      }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
  });

  it("accepts a positive-amount tender", async () => {
    const id = await recordCompleteSale(suite.db);
    const [inserted] = await suite.db
      .insert(tenders)
      .values({ saleId: id, method: "cash", amount: 1000, settledAt: AT })
      .returning();
    expect(inserted!.amount).toBe(1000);
  });

  // tenders_tip_amount_ck: the tip is PART of the amount, never on top.
  it("rejects a tender whose tip exceeds its amount", async () => {
    const id = await recordCompleteSale(suite.db);
    // amount 10 > 0 passes tenders_amount_ck, so tenders_tip_amount_ck is the only constraint that
    // can fire — the name is safe to pin here.
    const error = await captureError(() =>
      suite.db.insert(tenders).values({
        saleId: id,
        method: "card",
        amount: 1000,
        tipAmount: 1500,
        settledAt: AT,
      }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/tenders_tip_amount_ck/);
  });

  it("accepts a tender whose tip equals its amount", async () => {
    const id = await recordCompleteSale(suite.db);
    const [inserted] = await suite.db
      .insert(tenders)
      .values({
        saleId: id,
        method: "card",
        amount: 1000,
        tipAmount: 1000,
        settledAt: AT,
      })
      .returning();
    expect(inserted!.tipAmount).toBe(1000);
  });

  it("rejects a negative tip", async () => {
    const id = await recordCompleteSale(suite.db);
    const error = await captureError(() =>
      suite.db.insert(tenders).values({
        saleId: id,
        method: "card",
        amount: 1000,
        tipAmount: -100,
        settledAt: AT,
      }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/tenders_tip_amount_ck/);
  });
});

describe("sales — immutability", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let saleId = "";

  beforeEach(async () => {
    await seed(suite.db);
    saleId = await recordCompleteSale(suite.db);
  });

  it("refuses an UPDATE and a DELETE, via the append-only trigger", async () => {
    const update = await captureError(() =>
      suite.db.update(sales).set({ total: 99900 }).where(eq(sales.id, saleId)),
    );
    expect(triggerRaised(update, "sales is append-only")).toBe(true);
    expect(engineErrorMessage(update)).toBe("sales is append-only");

    const remove = await captureError(() => suite.db.delete(sales).where(eq(sales.id, saleId)));
    expect(triggerRaised(remove, "sales is append-only")).toBe(true);
    expect(engineErrorMessage(remove)).toBe("sales is append-only");
  });

  it("records what was sold as plain ids, never as a live menu link", () => {
    // These ids record what was sold and from which menu. They are values: no foreign key may
    // point any of them at the menu. `menu_version_id` is one of them too, but its name falls
    // outside the pattern.
    const menuShapedIds = columnsOf(suite.db, "sale_lines")
      .map((c) => c.name)
      .filter((n) => /(product|item|menu|catalog|menu|sku|variant)_id$/i.test(n));
    expect(menuShapedIds.sort()).toEqual(["menu_id", "parent_product_id", "product_id"]);

    const foreignKeys = suite.db.all<{ from: string }>(
      sql.raw(`select "from" from pragma_foreign_key_list('sale_lines')`),
    );
    const menuForeignKeys = foreignKeys.filter((key) =>
      /(product|item|menu|catalog|menu|sku|variant)_id$/i.test(key.from),
    );
    expect(menuForeignKeys).toEqual([]);
    // Whatever a new column is named, the only keys are the line's own sale, its parent line, the
    // invoice line it corrects and the advance sale a deduction line names.
    expect(foreignKeys.map((key) => key.from).sort()).toEqual([
      "corrects_line_id",
      "deducts_sale_id",
      "parent_line_id",
      "sale_id",
    ]);
  });
});

describe("sales — fiscal_state", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let saleId = "";

  beforeEach(async () => {
    await seed(suite.db);
    saleId = await recordCompleteSale(suite.db);
  });

  it("records fiscal_backend and fiscal_state in the same transaction as the sale", async () => {
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, saleId));
    expect(row!.fiscalBackend).toBe("verifactu");
    // The state AT ISSUANCE: the legally-required record exists locally, regardless of whether
    // anything has been sent anywhere.
    expect(row!.fiscalState).toBe("recorded");
  });

  it("holds no submission state, so there is nothing on it to advance", () => {
    // Submission state mutates and this table cannot be updated. Matches column NAMES only, so a
    // submission column under an unrelated name passes.
    const offenders = columnsOf(suite.db, "sales")
      .map((c) => c.name)
      .filter((n) => /(sent|submitted|acked|acknowledged|attempt|retry|csv|error)/i.test(n));
    expect(offenders).toEqual([]);
  });

  it("permits exactly two fiscal_state values", async () => {
    // Issuance classifications, not lifecycle stages: a third value is how this column drifts
    // back into being a submission state machine.
    expect(ddlOf(suite.db, "sales")).toContain(
      `CONSTRAINT "sales_fiscal_state_ck" CHECK("sales"."fiscal_state" in ('recorded', 'not_applicable'))`,
    );
    const notApplicable = await recordCompleteSale(suite.db, {
      invoiceNumber: 2,
      fiscalState: "not_applicable",
    });
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, notApplicable));
    expect(row!.fiscalState).toBe("not_applicable");
    // Raw SQL, because the column's TypeScript type admits only the two.
    const error = await captureError(() =>
      withTransaction(suite.db, async (tx) =>
        tx.run(
          sql`insert into sales (id, source, device_id, node_id, series_id, invoice_number, issued_at,
                 issued_offset_minutes, total, vat_breakdown, locale, invoice_locales,
                 fiscal_backend, fiscal_state)
               values ('sale-third-state', 'device', ${deviceA}, ${nodeA}, ${seriesA}, 3, ${AT}, 120,
                 100, '[]', 'es', '["es","ca"]', 'verifactu', 'submitted')`,
        ),
      ),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales_fiscal_state_ck/);
  });
});

/**
 * A corrective sale is written header-only here (no tenders): the refund is a separate payments
 * action and `tenders_amount_ck` forbids a negative tender anyway.
 */
describe("sales — corrective link and negative total", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let originalSaleId = "";
  let rawSeq = 0;

  beforeEach(async () => {
    await seed(suite.db);
    originalSaleId = await recordCompleteSale(suite.db);
  });

  // `id` is supplied because it is a `$defaultFn` column Drizzle fills client-side.
  async function insertSale(opts: {
    total: number;
    correctsSaleId: string | null;
    invoiceNumber: number;
    nodeId?: string;
    seriesId?: string;
    invoiceLocales?: string[];
    correctionReason?: string | null;
  }): Promise<{ id: string }[]> {
    const nodeId = opts.nodeId ?? nodeA;
    const reason =
      opts.correctionReason === undefined
        ? opts.correctsSaleId === null
          ? null
          : "article_80"
        : opts.correctionReason;
    const seriesId = opts.seriesId ?? seriesA;
    const locales = JSON.stringify(opts.invoiceLocales ?? ["es", "ca"]);
    rawSeq += 1;
    return withTransaction(suite.db, (tx) =>
      Promise.resolve(
        tx.all<{ id: string }>(
          sql`insert into sales (id, source, device_id, node_id, series_id, invoice_number, issued_at,
                 issued_offset_minutes, total, vat_breakdown, locale, invoice_locales,
                 fiscal_backend, fiscal_state, corrects_sale_id, correction_reason)
               values (${`raw-sale-${rawSeq}`}, 'device', ${deviceA}, ${nodeId}, ${seriesId},
                 ${opts.invoiceNumber}, ${AT}, 120, ${opts.total}, '[]', 'es', ${locales},
                 'verifactu', 'recorded', ${opts.correctsSaleId}, ${reason})
               returning id`,
        ),
      ),
    );
  }

  it("accepts a corrective sale carrying a negative total when the link is set", async () => {
    const inserted = await insertSale({
      total: -100,
      correctsSaleId: originalSaleId,
      invoiceNumber: 2,
    });
    expect(inserted).toHaveLength(1);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, inserted[0]!.id));
    expect(row!.total).toBe(-100);
    expect(row!.correctsSaleId).toBe(originalSaleId);
  });

  it("rejects an ordinary sale carrying a negative total", async () => {
    // Negative control: with no corrective link, a negative total is still refused.
    const error = await captureError(() =>
      insertSale({ total: -100, correctsSaleId: null, invoiceNumber: 2 }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales_total_ck/);
  });

  it("still accepts a corrective sale with a positive total", async () => {
    // The link relaxes the sign; it does not force it.
    const inserted = await insertSale({
      total: 100,
      correctsSaleId: originalSaleId,
      invoiceNumber: 2,
    });
    expect(inserted).toHaveLength(1);
  });

  it("leaves corrects_sale_id null on an ordinary sale", async () => {
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, originalSaleId));
    expect(row!.correctsSaleId).toBeNull();
  });

  it("allows a sale to be corrected more than once", async () => {
    // NOT unique, unlike sale_voids_sale_id_key: successive corrective invoices are legitimate.
    await insertSale({ total: -100, correctsSaleId: originalSaleId, invoiceNumber: 2 });
    const second = await insertSale({
      total: -50,
      correctsSaleId: originalSaleId,
      invoiceNumber: 3,
    });
    expect(second).toHaveLength(1);
    const linked = suite.db.all<{ n: number }>(
      sql`select cast(count(*) as int) as n from sales where corrects_sale_id = ${originalSaleId}`,
    );
    expect(linked[0]!.n).toBe(2);
  });

  it("refuses a corrective that says nothing about why it was issued", async () => {
    const error = await captureError(() =>
      insertSale({
        total: -100,
        correctsSaleId: originalSaleId,
        invoiceNumber: 2,
        correctionReason: null,
      }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales_correction_reason_ck/);
  });

  it("refuses a correction reason on an ordinary sale", async () => {
    const error = await captureError(() =>
      insertSale({
        total: 100,
        correctsSaleId: null,
        invoiceNumber: 2,
        correctionReason: "article_80",
      }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales_correction_reason_ck/);
  });

  it("stores each correction reason", async () => {
    const article80 = await insertSale({
      total: -100,
      correctsSaleId: originalSaleId,
      invoiceNumber: 2,
      correctionReason: "article_80",
    });
    const other = await insertSale({
      total: -50,
      correctsSaleId: originalSaleId,
      invoiceNumber: 3,
      correctionReason: "other",
    });
    const [a] = await suite.db.select().from(sales).where(eq(sales.id, article80[0]!.id));
    const [b] = await suite.db.select().from(sales).where(eq(sales.id, other[0]!.id));
    expect(a!.correctionReason).toBe("article_80");
    expect(b!.correctionReason).toBe("other");
    const [ordinary] = await suite.db.select().from(sales).where(eq(sales.id, originalSaleId));
    expect(ordinary!.correctionReason).toBeNull();
  });

  it("refuses any other correction reason", async () => {
    const error = await captureError(() =>
      insertSale({
        total: -100,
        correctsSaleId: originalSaleId,
        invoiceNumber: 2,
        correctionReason: "article_81",
      }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales_correction_reason_value_ck/);
  });

  it("rejects a corrective link to a sale that does not exist", async () => {
    const error = await captureError(() =>
      insertSale({
        total: -100,
        correctsSaleId: "99999999-9999-4999-8999-999999999999",
        invoiceNumber: 2,
      }),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });
});

describe("sale_lines — parent line self-link", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let saleId = "";
  let rawLineSeq = 0;

  beforeEach(async () => {
    await seed(suite.db);
    // One top-level line, line_no 1 — the parent candidate.
    saleId = await recordCompleteSale(suite.db);
  });

  async function insertLine(opts: {
    saleId: string;
    lineNo: number;
    parentLineId: string | null;
    descriptions?: string;
  }): Promise<{ id: string }[]> {
    const descriptions = opts.descriptions ?? '{"es":"Espresso","ca":"Single espresso"}';
    rawLineSeq += 1;
    return withTransaction(suite.db, (tx) =>
      Promise.resolve(
        tx.all<{ id: string }>(
          sql`insert into sale_lines (id, sale_id, line_no, name, descriptions, quantity,
                 unit_price, vat_rate, line_total, parent_line_id)
               values (${`raw-line-${rawLineSeq}`}, ${opts.saleId}, ${opts.lineNo}, 'Espresso',
                 ${descriptions}, 1000, 100, 1000, 100, ${opts.parentLineId})
               returning id`,
        ),
      ),
    );
  }

  it("links a child line to its parent line", async () => {
    const [parent] = await suite.db.select().from(saleLines).where(eq(saleLines.saleId, saleId));
    const [child] = await insertLine({ saleId, lineNo: 2, parentLineId: parent!.id });
    const [row] = suite.db.all<{
      parent_line_id: string;
      quantity: string;
      vat_rate: string;
    }>(
      // The counts are read back to pin the raw helper's scales: a quantity of one written as `1`
      // stores one thousandth and a 10.00% rate written as `10` a hundredth of a percent, and no
      // CHECK refuses either. Cast to text so the assertion does not turn on how the driver
      // renders the integer.
      sql`select parent_line_id, cast(quantity as text) as quantity,
                 cast(vat_rate as text) as vat_rate
            from sale_lines where id = ${child!.id}`,
    );
    expect(row!.parent_line_id).toBe(parent!.id);
    expect(row!.quantity).toBe("1000");
    expect(row!.vat_rate).toBe("1000");
  });

  it("leaves parent_line_id null on a top-level line", async () => {
    const [row] = suite.db.all<{ parent_line_id: string | null }>(
      sql`select parent_line_id from sale_lines where sale_id = ${saleId} and line_no = 1`,
    );
    expect(row!.parent_line_id).toBeNull();
  });
});

describe("sales — a replacement corrective", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let originalSaleId = "";

  beforeEach(async () => {
    await seed(suite.db);
    originalSaleId = await recordCompleteSale(suite.db);
  });

  function insert(overrides: Record<string, unknown>) {
    return suite.db.insert(sales).values(saleValues(overrides)).returning({ id: sales.id });
  }

  it("refuses a replacement that names no invoice it replaces", async () => {
    const error = await captureError(() =>
      insert({ invoiceNumber: 2, replacesOriginal: true, correctsSaleId: null }),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales_replaces_original_ck/);
  });

  /** One raw row, because the column's TypeScript type admits only true and false. */
  function flaggedRow(
    id: string,
    invoiceNumber: number,
    correctsSaleId: string,
    flag: number,
  ): SQL {
    return sql`(${id}, 'device', ${deviceA}, ${nodeA}, ${seriesA}, ${invoiceNumber}, ${AT}, 120, 100,
      '[]', 'es', '["es","ca"]', 'verifactu', 'recorded', ${correctsSaleId}, ${flag},
      ${flag === 1 ? "other" : "article_80"})`;
  }

  function insertFlagged(...rows: SQL[]) {
    return withTransaction(suite.db, async (tx) =>
      tx.run(
        sql`insert into sales (id, source, device_id, node_id, series_id, invoice_number, issued_at,
               issued_offset_minutes, total, vat_breakdown, locale, invoice_locales,
               fiscal_backend, fiscal_state, corrects_sale_id, replaces_original,
               correction_reason)
             values ${sql.join(rows, sql`, `)}`,
      ),
    );
  }

  const FIRST = "11111111-1111-4111-8111-111111111111";
  const SECOND = "22222222-2222-4222-8222-222222222222";

  function storedIds(): string[] {
    return suite.db
      .all<{ id: string }>(sql`select id from sales where id in (${FIRST}, ${SECOND})`)
      .map((row) => row.id);
  }

  it("refuses a replacement flag other than 0 or 1, so no corrective can follow such a row", async () => {
    const error = await captureError(() => insertFlagged(flaggedRow(FIRST, 2, originalSaleId, 2)));
    expect(checkFailed(error, "sales_replaces_original_flag_ck")).toBe(true);
    expect(storedIds()).toEqual([]);
  });

  it("refuses, in one statement, a corrective and then the row it corrects flagged 2", async () => {
    const error = await captureError(() =>
      insertFlagged(flaggedRow(FIRST, 2, SECOND, 0), flaggedRow(SECOND, 3, originalSaleId, 2)),
    );
    expect(checkFailed(error, "sales_replaces_original_flag_ck")).toBe(true);
    expect(storedIds()).toEqual([]);
  });

  it("refuses a corrective naming itself, by differences or as a replacement", async () => {
    const byDifferences = await captureError(() =>
      insert({ id: FIRST, invoiceNumber: 2, total: -5, correctsSaleId: FIRST }),
    );
    expect(checkFailed(byDifferences, "sales_corrects_other_ck")).toBe(true);
    const replacing = await captureError(() =>
      insert({ id: SECOND, invoiceNumber: 3, correctsSaleId: SECOND, replacesOriginal: true }),
    );
    expect(checkFailed(replacing, "sales_corrects_other_ck")).toBe(true);
    expect(storedIds()).toEqual([]);
  });

  it("refuses a second replacement of one invoice, and accepts other correctives beside one", async () => {
    await insert({ invoiceNumber: 2, replacesOriginal: true, correctsSaleId: originalSaleId });
    // A by-differences corrective of the same invoice is not a replacement, so it is accepted.
    await insert({ invoiceNumber: 3, total: -50, correctsSaleId: originalSaleId });

    const error = await captureError(() =>
      insert({ invoiceNumber: 4, replacesOriginal: true, correctsSaleId: originalSaleId }),
    );
    expect(isRefusal(error, UNIQUE_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/sales\.corrects_sale_id/);
  });

  it("stores false on an ordinary sale", async () => {
    const [row] = await suite.db
      .select({ replacesOriginal: sales.replacesOriginal })
      .from(sales)
      .where(eq(sales.id, originalSaleId));
    expect(row!.replacesOriginal).toBe(false);
  });

  it("stores a supply day on a corrective by differences", async () => {
    const [row] = await insert({
      invoiceNumber: 3,
      total: -50,
      correctsSaleId: originalSaleId,
      supplyDay: "2026-02-28",
    });
    const [stored] = suite.db.all<{ supply_day: string | null }>(
      sql`select supply_day from sales where id = ${row!.id}`,
    );
    expect(stored!.supply_day).toBe("2026-02-28");
  });

  it("stores a supply day on a replacement", async () => {
    const [row] = await insert({
      invoiceNumber: 2,
      replacesOriginal: true,
      correctsSaleId: originalSaleId,
      supplyDay: "2026-02-28",
    });
    const [stored] = suite.db.all<{ supply_day: string | null }>(
      sql`select supply_day from sales where id = ${row!.id}`,
    );
    expect(stored!.supply_day).toBe("2026-02-28");
  });
});

describe("sales — a restatement", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let targetId = "";
  let nextNumber = 1;
  const RESTATED_VAT = [{ rate: "10.00", base: "0.82", tax: "0.08" }];

  beforeEach(async () => {
    await seed(suite.db);
    targetId = await recordCompleteSale(suite.db);
    nextNumber = 1;
  });

  function insert(overrides: Record<string, unknown>) {
    nextNumber += 1;
    return suite.db
      .insert(sales)
      .values(saleValues({ invoiceNumber: nextNumber, ...overrides }))
      .returning({ id: sales.id });
  }

  /** A restatement of `targetId` that names `restates`, moving -10 cents to a 90-cent total. */
  async function restate(restates: string, overrides: Record<string, unknown> = {}) {
    const [row] = await insert({
      total: -10,
      correctsSaleId: targetId,
      restatesSaleId: restates,
      restatedTotal: 90,
      restatedVatBreakdown: RESTATED_VAT,
      ...overrides,
    });
    return row!.id;
  }

  it("stores the restated figures beside the change", async () => {
    const id = await restate(targetId);
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, id));
    expect(row).toMatchObject({
      total: -10,
      correctsSaleId: targetId,
      replacesOriginal: false,
      restatesSaleId: targetId,
      restatedTotal: 90,
      restatedVatBreakdown: RESTATED_VAT,
    });
  });

  it("leaves the restated columns null on an ordinary sale", async () => {
    const [row] = await suite.db.select().from(sales).where(eq(sales.id, targetId));
    expect(row).toMatchObject({
      restatesSaleId: null,
      restatedTotal: null,
      restatedVatBreakdown: null,
    });
  });

  it("refuses restated figures on a sale that restates nothing", async () => {
    const error = await captureError(() =>
      insert({ total: -10, correctsSaleId: targetId, restatedTotal: 90 }),
    );
    expect(checkFailed(error, "sales_restatement_ck")).toBe(true);
  });

  it("refuses a restatement that is also a replacement", async () => {
    const error = await captureError(() => restate(targetId, { replacesOriginal: true }));
    expect(checkFailed(error, "sales_restatement_ck")).toBe(true);
  });

  it("refuses a restatement that corrects no sale", async () => {
    const error = await captureError(() => restate(targetId, { correctsSaleId: null, total: 90 }));
    expect(checkFailed(error, "sales_restatement_ck")).toBe(true);
  });

  it("refuses a restatement to a total of zero", async () => {
    const error = await captureError(() => restate(targetId, { restatedTotal: 0 }));
    expect(checkFailed(error, "sales_restatement_ck")).toBe(true);
  });

  it("refuses a restatement with no restated VAT split", async () => {
    const error = await captureError(() => restate(targetId, { restatedVatBreakdown: null }));
    expect(checkFailed(error, "sales_restatement_ck")).toBe(true);
  });

  it("refuses a restatement with no restated total", async () => {
    const error = await captureError(() => restate(targetId, { restatedTotal: null }));
    expect(checkFailed(error, "sales_restatement_ck")).toBe(true);
  });

  it("stores a supply day on a restatement", async () => {
    const id = await restate(targetId, { supplyDay: "2026-02-28" });
    const [stored] = suite.db.all<{ supply_day: string | null }>(
      sql`select supply_day from sales where id = ${id}`,
    );
    expect(stored!.supply_day).toBe("2026-02-28");
  });

  it("chains target, first restatement, second restatement, then accepts a correction by differences", async () => {
    const first = await restate(targetId);
    const second = await restate(first, { total: -5, restatedTotal: 85 });
    const [byDifferences] = await insert({ total: -20, correctsSaleId: targetId });
    const rows = suite.db.all<{ id: string; restates_sale_id: string | null }>(
      sql`select id, restates_sale_id from sales where corrects_sale_id = ${targetId}
            order by invoice_number`,
    );
    expect(rows).toEqual([
      { id: first, restates_sale_id: targetId },
      { id: second, restates_sale_id: first },
      { id: byDifferences!.id, restates_sale_id: null },
    ]);
  });

  it("refuses a restatement naming a sale of another invoice", async () => {
    const other = await recordCompleteSale(suite.db, { invoiceNumber: 50 });
    const error = await captureError(() => restate(other));
    expect(triggerRaised(error, RESTATEMENT_TARGET_REFUSAL)).toBe(true);
  });

  it("refuses a restatement naming another invoice's restatement", async () => {
    const other = await recordCompleteSale(suite.db, { invoiceNumber: 50 });
    const [otherRestatement] = await insert({
      total: -10,
      correctsSaleId: other,
      restatesSaleId: other,
      restatedTotal: 90,
      restatedVatBreakdown: RESTATED_VAT,
    });
    const error = await captureError(() => restate(otherRestatement!.id));
    expect(triggerRaised(error, RESTATEMENT_TARGET_REFUSAL)).toBe(true);
  });

  it("refuses a restatement of an invoice already corrected by differences", async () => {
    await insert({ total: -20, correctsSaleId: targetId });
    const error = await captureError(() => restate(targetId));
    expect(triggerRaised(error, RESTATEMENT_AFTER_DIFFERENCES_REFUSAL)).toBe(true);
  });

  it("still restates an invoice whose only other corrective is its replacement", async () => {
    await insert({ total: 100, correctsSaleId: targetId, replacesOriginal: true });
    const id = await restate(targetId);
    expect(id).toBeTruthy();
  });

  it("restates a replacement of an invoice", async () => {
    const [replacement] = await insert({
      total: 100,
      correctsSaleId: targetId,
      replacesOriginal: true,
    });
    const id = await restate(replacement!.id, { correctsSaleId: replacement!.id });
    expect(id).toBeTruthy();
  });

  it("refuses a corrective of a restatement", async () => {
    const restatement = await restate(targetId);
    const error = await captureError(() => insert({ total: -5, correctsSaleId: restatement }));
    expect(triggerRaised(error, CORRECTS_A_RESTATEMENT_REFUSAL)).toBe(true);
  });

  it("refuses a restatement of a correction by differences", async () => {
    const [byDifferences] = await insert({ total: -20, correctsSaleId: targetId });
    const error = await captureError(() =>
      restate(byDifferences!.id, { correctsSaleId: byDifferences!.id }),
    );
    expect(triggerRaised(error, CORRECTS_A_CORRECTION_REFUSAL)).toBe(true);
  });

  it("refuses a restatement naming itself", async () => {
    const own = "11111111-1111-4111-8111-111111111111";
    const error = await captureError(() => restate(own, { id: own }));
    expect(checkFailed(error, "sales_restates_other_ck")).toBe(true);
  });

  it("refuses a corrective of a correction by differences", async () => {
    const [byDifferences] = await insert({ total: -20, correctsSaleId: targetId });
    const positive = await captureError(() =>
      insert({ total: 5, correctsSaleId: byDifferences!.id }),
    );
    expect(triggerRaised(positive, CORRECTS_A_CORRECTION_REFUSAL)).toBe(true);
    const negative = await captureError(() =>
      insert({ total: -5, correctsSaleId: byDifferences!.id }),
    );
    expect(triggerRaised(negative, CORRECTS_A_CORRECTION_REFUSAL)).toBe(true);
    const replacing = await captureError(() =>
      insert({ total: -20, correctsSaleId: byDifferences!.id, replacesOriginal: true }),
    );
    expect(triggerRaised(replacing, CORRECTS_A_CORRECTION_REFUSAL)).toBe(true);
  });

  it("accepts a corrective of an ordinary sale and of a replacement", async () => {
    const [byDifferences] = await insert({ total: -20, correctsSaleId: targetId });
    const [replacement] = await insert({
      total: 100,
      correctsSaleId: targetId,
      replacesOriginal: true,
    });
    const [ofReplacement] = await insert({ total: -30, correctsSaleId: replacement!.id });
    expect(byDifferences!.id).toBeTruthy();
    expect(ofReplacement!.id).toBeTruthy();
  });

  it("refuses a second restatement naming the same sale", async () => {
    const first = await restate(targetId);
    await restate(first);
    const error = await captureError(() => restate(first));
    const columns = ["restates_sale_id", "node_id"];
    expect(refusalOn(error, UNIQUE_VIOLATION, { table: "sales", columns })).toBe(true);
    const [index] = suite.db.all<{ name: string; unique: number; partial: number }>(
      sql`select name, "unique", partial from pragma_index_list('sales')
            where name = 'sales_one_restatement_uq'`,
    );
    expect(index).toEqual({ name: "sales_one_restatement_uq", unique: 1, partial: 1 });
  });

  it("refuses a restatement of a sale that does not exist", async () => {
    const error = await captureError(() => restate("99999999-9999-4999-8999-999999999999"));
    expect(triggerRaised(error, RESTATEMENT_TARGET_REFUSAL)).toBe(true);
  });

  describe("beside another box's", () => {
    let otherNode = "";
    beforeEach(async () => void (otherNode = await seedNode(suite.db)));
    const byOther = () => ({ nodeId: otherNode, invoiceNumber: 100 + nextNumber });
    const takeOver = async (source: string, destination: string) =>
      suite.db.run(sql`insert into handover_activations values ('takeover', 'emergency', ${source},
        ${destination}, '{}', ${await seedPerson(suite.db, { displayName: "Operator" })}, ${AT})`);

    it("stores what a taken-over box restated beside its successor's corrections, once", async () => {
      await takeOver(otherNode, nodeA);
      await restate(targetId);
      const old = await restate(targetId, byOther());
      await insert({ total: -20, correctsSaleId: targetId });
      await restate(old, byOther());
      const error = await captureError(() => restate(old, byOther()));
      expect(isRefusal(error, UNIQUE_VIOLATION)).toBe(true);
    });

    it("refuses a taken-over box's restatement after its own correction by differences", async () => {
      await takeOver(otherNode, nodeA);
      await insert({ total: -20, correctsSaleId: targetId, ...byOther() });
      const error = await captureError(() => restate(targetId, byOther()));
      expect(triggerRaised(error, RESTATEMENT_AFTER_DIFFERENCES_REFUSAL)).toBe(true);
    });

    it.each(["no takeover", "it took over"])("refuses a second box's when: %s", async (when) => {
      if (when !== "no takeover") await takeOver(nodeA, otherNode);
      await restate(targetId);
      const twice = await captureError(() => restate(targetId, byOther()));
      expect(triggerRaised(twice, RESTATED_TWICE_REFUSAL)).toBe(true);
      await insert({ total: -20, correctsSaleId: targetId });
      const late = await captureError(() => restate(targetId, byOther()));
      expect(triggerRaised(late, RESTATEMENT_AFTER_DIFFERENCES_REFUSAL)).toBe(true);
    });
  });

  describe("in one statement of several rows", () => {
    const FIRST = "11111111-1111-4111-8111-111111111111";
    const SECOND = "22222222-2222-4222-8222-222222222222";

    /** The values of a restatement of `corrects` naming `restates`, moving -10 cents. */
    function restatementRow(id: string, corrects: string, restates: string) {
      nextNumber += 1;
      return saleValues({
        id,
        invoiceNumber: nextNumber,
        total: -10,
        correctsSaleId: corrects,
        restatesSaleId: restates,
        restatedTotal: 90,
        restatedVatBreakdown: RESTATED_VAT,
      });
    }

    function insertAll(rows: ReturnType<typeof saleValues>[]) {
      return suite.db.insert(sales).values(rows).returning({ id: sales.id });
    }

    function storedIds(): string[] {
      return suite.db
        .all<{ id: string }>(sql`select id from sales where id in (${FIRST}, ${SECOND})`)
        .map((row) => row.id);
    }

    it("refuses two restatements of one invoice naming each other", async () => {
      const error = await captureError(() =>
        insertAll([
          restatementRow(FIRST, targetId, SECOND),
          restatementRow(SECOND, targetId, FIRST),
        ]),
      );
      expect(triggerRaised(error, RESTATEMENT_TARGET_REFUSAL)).toBe(true);
      expect(storedIds()).toEqual([]);
    });

    it("refuses a restatement naming a later row of another invoice", async () => {
      nextNumber += 1;
      const error = await captureError(() =>
        insertAll([
          restatementRow(FIRST, targetId, SECOND),
          saleValues({ id: SECOND, invoiceNumber: nextNumber }),
        ]),
      );
      expect(triggerRaised(error, RESTATEMENT_TARGET_REFUSAL)).toBe(true);
      expect(storedIds()).toEqual([]);
    });

    it("refuses a restatement naming a later correction by differences as its invoice", async () => {
      nextNumber += 1;
      const error = await captureError(() =>
        insertAll([
          restatementRow(FIRST, SECOND, SECOND),
          saleValues({
            id: SECOND,
            invoiceNumber: nextNumber,
            total: -20,
            correctsSaleId: targetId,
          }),
        ]),
      );
      expect(triggerRaised(error, RESTATEMENT_TARGET_REFUSAL)).toBe(true);
      expect(storedIds()).toEqual([]);
    });

    it("refuses a corrective naming a restatement later in the statement", async () => {
      nextNumber += 1;
      const error = await captureError(() =>
        insertAll([
          saleValues({ id: FIRST, invoiceNumber: nextNumber, total: -5, correctsSaleId: SECOND }),
          restatementRow(SECOND, targetId, targetId),
        ]),
      );
      expect(triggerRaised(error, CORRECTS_A_RESTATEMENT_REFUSAL)).toBe(true);
      expect(storedIds()).toEqual([]);
    });

    it("accepts an invoice's restatement and a restatement of that, in that order", async () => {
      const rows = await insertAll([
        restatementRow(FIRST, targetId, targetId),
        restatementRow(SECOND, targetId, FIRST),
      ]);
      expect(rows.map((row) => row.id)).toEqual([FIRST, SECOND]);
    });

    it("refuses a corrective stored before the correction by differences it corrects", async () => {
      nextNumber += 1;
      const ahead = saleValues({
        id: FIRST,
        invoiceNumber: nextNumber,
        total: -5,
        correctsSaleId: SECOND,
      });
      nextNumber += 1;
      const error = await captureError(() =>
        insertAll([
          ahead,
          saleValues({
            id: SECOND,
            invoiceNumber: nextNumber,
            total: -20,
            correctsSaleId: targetId,
          }),
        ]),
      );
      expect(triggerRaised(error, CORRECTS_A_CORRECTION_REFUSAL)).toBe(true);
      expect(storedIds()).toEqual([]);
    });

    it("accepts a corrective stored before the replacement it corrects", async () => {
      nextNumber += 1;
      const ahead = saleValues({
        id: FIRST,
        invoiceNumber: nextNumber,
        total: -5,
        correctsSaleId: SECOND,
      });
      nextNumber += 1;
      const rows = await insertAll([
        ahead,
        saleValues({
          id: SECOND,
          invoiceNumber: nextNumber,
          total: 100,
          correctsSaleId: targetId,
          replacesOriginal: true,
        }),
      ]);
      expect(rows.map((row) => row.id)).toEqual([FIRST, SECOND]);
    });

    it("accepts an invoice and its corrective, in that order", async () => {
      nextNumber += 1;
      const invoice = saleValues({ id: FIRST, invoiceNumber: nextNumber });
      nextNumber += 1;
      const rows = await insertAll([
        invoice,
        saleValues({ id: SECOND, invoiceNumber: nextNumber, total: -5, correctsSaleId: FIRST }),
      ]);
      expect(rows.map((row) => row.id)).toEqual([FIRST, SECOND]);
    });
  });
});

describe("sales — a sale issued after its sale day", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  beforeEach(async () => {
    await seed(suite.db);
    await recordCompleteSale(suite.db);
  });

  function insert(overrides: Record<string, unknown>) {
    return suite.db.insert(sales).values(saleValues(overrides)).returning({ id: sales.id });
  }

  it("stores a supply day on an ordinary sale", async () => {
    const [row] = await insert({ invoiceNumber: 2, supplyDay: "2026-02-28" });
    const [stored] = suite.db.all<{ supply_day: string | null }>(
      sql`select supply_day from sales where id = ${row!.id}`,
    );
    expect(stored!.supply_day).toBe("2026-02-28");
  });
});

describe("sales — a credit of a receipt", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let receiptId = "";

  beforeEach(async () => {
    await seed(suite.db);
    receiptId = await recordCompleteSale(suite.db);
  });

  function insert(overrides: Record<string, unknown>) {
    return suite.db.insert(sales).values(saleValues(overrides)).returning({ id: sales.id });
  }

  it("accepts a negative credit that names the receipt it credits", async () => {
    const [row] = await insert({ invoiceNumber: 2, total: -100, creditsSaleId: receiptId });
    const [stored] = suite.db.all<{ credits_sale_id: string | null; total: number }>(
      sql`select credits_sale_id, total from sales where id = ${row!.id}`,
    );
    expect(stored).toEqual({ credits_sale_id: receiptId, total: -100 });
  });

  it("still refuses a negative sale with neither link", async () => {
    const error = await captureError(() => insert({ invoiceNumber: 2, total: -100 }));
    expect(checkFailed(error, "sales_total_ck")).toBe(true);
  });

  it("refuses a credit that names a customer", async () => {
    const error = await captureError(() =>
      insert({
        invoiceNumber: 2,
        total: -100,
        creditsSaleId: receiptId,
        counterpartyTaxId: "B99999999",
        counterpartyLegalName: "Acme Corp SL",
        counterpartyCountryCode: "ES",
      }),
    );
    expect(checkFailed(error, "sales_credit_ck")).toBe(true);
  });

  it("refuses a credit that also corrects a sale", async () => {
    const error = await captureError(() =>
      insert({
        invoiceNumber: 2,
        total: -100,
        creditsSaleId: receiptId,
        correctsSaleId: receiptId,
      }),
    );
    expect(checkFailed(error, "sales_credit_ck")).toBe(true);
  });

  it("refuses a credit whose total is zero or more", async () => {
    const zero = await captureError(() =>
      insert({ invoiceNumber: 2, total: 0, creditsSaleId: receiptId }),
    );
    expect(checkFailed(zero, "sales_credit_ck")).toBe(true);
    const positive = await captureError(() =>
      insert({ invoiceNumber: 3, total: 100, creditsSaleId: receiptId }),
    );
    expect(checkFailed(positive, "sales_credit_ck")).toBe(true);
  });

  it("refuses a second credit of one receipt", async () => {
    await insert({ invoiceNumber: 2, total: -100, creditsSaleId: receiptId });
    const error = await captureError(() =>
      insert({ invoiceNumber: 3, total: -100, creditsSaleId: receiptId }),
    );
    // SQLite names the column, not the index; the index's name and partiality are pinned below.
    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "sales",
        columns: ["credits_sale_id", "node_id"],
      }),
    ).toBe(true);
    const [index] = suite.db.all<{ name: string; unique: number; partial: number }>(
      sql`select name, "unique", partial from pragma_index_list('sales')
            where name = 'sales_one_credit_uq'`,
    );
    expect(index).toEqual({ name: "sales_one_credit_uq", unique: 1, partial: 0 });
  });

  it("refuses a credit of a sale that does not exist", async () => {
    const error = await captureError(() =>
      insert({
        invoiceNumber: 2,
        total: -100,
        creditsSaleId: "99999999-9999-4999-8999-999999999999",
      }),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("stores a supply day on a credit", async () => {
    const [row] = await insert({
      invoiceNumber: 2,
      total: -100,
      creditsSaleId: receiptId,
      supplyDay: "2026-02-28",
    });
    const [stored] = suite.db.all<{ supply_day: string | null }>(
      sql`select supply_day from sales where id = ${row!.id}`,
    );
    expect(stored!.supply_day).toBe("2026-02-28");
  });
});
