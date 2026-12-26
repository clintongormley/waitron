import { beforeEach, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { CORE_MIGRATIONS, invoiceSeries, withTransaction } from "@waitron/db";
import { seriesId as brandSeriesId } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedBeerAndChipsReceipt,
  seedSale,
  seedVenueWithSeries,
  seedVoid,
} from "../test/fixtures.js";
import type { SeededVenue } from "../test/fixtures.js";
import { computeCloseCounts } from "./counts.js";
import type { CloseCounts, DailyCloseInput } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
let venue: SeededVenue;
const noon = new Date("2026-08-04T10:00:00Z").toISOString();
beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
});
function input(overrides: Partial<DailyCloseInput> = {}): DailyCloseInput {
  return {
    cutoverChanges: [],
    nodeIds: [venue.nodeId],
    businessDay: "2026-08-04",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    ...overrides,
  };
}
function run(overrides: Partial<DailyCloseInput> = {}): Promise<CloseCounts> {
  return withTransaction(suite.db, async (tx) => {
    return computeCloseCounts(tx, input(overrides));
  });
}
const line = { vatRate: "21.00", lineTotal: "10.00" };

describe("computeCloseCounts", () => {
  it("counts a full invoice once beside a simplified invoice", async () => {
    const [full] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId: venue.nodeId, code: "F", purpose: "full" })
      .returning({ id: invoiceSeries.id });
    await seedSale(
      suite.db,
      { ...venue, seriesId: brandSeriesId(full!.id) },
      {
        invoiceNumber: 1,
        issuedAt: noon,
        total: "12.10",
        counterpartyTaxId: "12345678Z",
        lines: [line],
      },
    );
    await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noon,
      total: "12.10",
      lines: [line],
    });

    expect(await run()).toEqual({ sales: 2, corrections: 0, voids: 0 });
  });

  it("counts sales, corrections and voids", async () => {
    const s1 = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noon,
      total: "12.10",
      lines: [line],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: noon,
      total: "12.10",
      lines: [line],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 3,
      issuedAt: noon,
      total: "-1.21",
      correctsSaleId: s1,
      lines: [{ vatRate: "21.00", lineTotal: "-1.00" }],
    });
    await seedVoid(suite.db, { saleId: s1 }, noon);
    // s1 is voided the same day → not in sales count; s2 remains; the corrective counts; one void.
    expect(await run()).toEqual({ sales: 1, corrections: 1, voids: 1 });
  });

  it("counts a sale on its issue day and a later void on the void's day", async () => {
    const s = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noon,
      total: "12.10",
      lines: [line],
    });
    await seedVoid(suite.db, { saleId: s }, new Date("2026-08-05T10:00:00Z").toISOString());
    expect(await run()).toEqual({ sales: 1, corrections: 0, voids: 0 });
    expect(await run({ businessDay: "2026-08-05" })).toEqual({
      sales: 0,
      corrections: 0,
      voids: 1,
    });
  });

  it("counts a refused correction and its repeat once", async () => {
    const sale = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noon,
      total: "12.10",
      lines: [line],
    });
    const refused = await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: noon,
      total: "-1.21",
      correctsSaleId: sale,
      lines: [{ vatRate: "21.00", lineTotal: "-1.00" }],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 3,
      issuedAt: noon,
      total: "0.00",
      correctsSaleId: sale,
      repeatsSaleId: refused,
      lines: [],
    });
    expect(await run()).toEqual({ sales: 1, corrections: 1, voids: 0 });
  });

  it("counts a replaced sale once, on its own day, and a refund of the replacement on the refund's", async () => {
    const original = await seedSale(suite.db, venue, {
      invoiceNumber: 1,
      issuedAt: noon,
      total: "12.10",
      lines: [line],
    });
    const replacement = await seedSale(suite.db, venue, {
      invoiceNumber: 2,
      issuedAt: new Date("2026-08-05T10:00:00Z").toISOString(),
      total: "12.10",
      correctsSaleId: original,
      replacesOriginal: true,
      lines: [line],
    });
    await seedSale(suite.db, venue, {
      invoiceNumber: 3,
      issuedAt: new Date("2026-08-06T10:00:00Z").toISOString(),
      total: "-1.21",
      correctsSaleId: replacement,
      lines: [{ vatRate: "21.00", lineTotal: "-1.00" }],
    });
    expect(await run()).toEqual({ sales: 1, corrections: 0, voids: 0 });
    expect(await run({ businessDay: "2026-08-05" })).toEqual({
      sales: 0,
      corrections: 0,
      voids: 0,
    });
    expect(await run({ businessDay: "2026-08-06" })).toEqual({
      sales: 0,
      corrections: 1,
      voids: 0,
    });
  });

  it.each([
    ["one node", () => [venue.nodeId]],
    ["the whole venue", () => undefined],
  ])("finds %s's voids by a range search on voided_at, not a scan", async (_label, nodeIds) => {
    const plan = await withTransaction(suite.db, async (tx) => {
      const statements: SQL[] = [];
      const recording = new Proxy(tx, {
        get: (target, key, receiver) =>
          key === "execute"
            ? (query: SQL) => {
                statements.push(query);
                return target.execute(query);
              }
            : Reflect.get(target, key, receiver),
      }) as Transaction;
      await computeCloseCounts(recording, input({ nodeIds: nodeIds() }));
      const voidCount = statements.find((q) =>
        new SQLiteSyncDialect().sqlToQuery(q).sql.includes("sv.voided_at"),
      );
      return tx.execute<{ detail: string }>(sql`explain query plan ${voidCount!}`);
    });
    const details = plan.rows.map((r) => r.detail);
    expect(details).toContain(
      "SEARCH sv USING INDEX sale_voids_voided_at_idx (voided_at>? AND voided_at<?)",
    );
    expect(details.some((d) => d.startsWith("SCAN"))).toBe(false);
  });

  it.each([
    ["one node", () => [venue.nodeId]],
    ["the whole venue", () => undefined],
  ])(
    "finds %s's sales by id from the trading window, not through the credit index",
    async (_label, nodeIds) => {
      const plan = await withTransaction(suite.db, async (tx) => {
        const statements: SQL[] = [];
        const recording = new Proxy(tx, {
          get: (target, key, receiver) =>
            key === "execute"
              ? (query: SQL) => {
                  statements.push(query);
                  return target.execute(query);
                }
              : Reflect.get(target, key, receiver),
        }) as Transaction;
        await computeCloseCounts(recording, input({ nodeIds: nodeIds() }));
        const issuedCount = statements.find((q) =>
          new SQLiteSyncDialect().sqlToQuery(q).sql.includes("sales_issued_idx"),
        );
        return tx.execute<{ detail: string }>(sql`explain query plan ${issuedCount!}`);
      });
      const details = plan.rows.map((r) => r.detail);
      expect(details[0]).toBe("SEARCH s USING INDEX sqlite_autoindex_sales_1 (id=?)");
      expect(details.some((d) => d.includes("sales_one_credit_uq"))).toBe(false);
      expect(details.filter((d) => d.startsWith("SCAN"))).toEqual(["SCAN re"]);
    },
  );

  it("returns zeros for an empty day", async () => {
    expect(await run()).toEqual({ sales: 0, corrections: 0, voids: 0 });
  });
  it("leaves a receipt's credit and full invoice out, and counts a refund of the full invoice on its day", async () => {
    const receipt = await seedBeerAndChipsReceipt(suite.db, venue, "2026-08-04", {
      refundBeerOn: "2026-08-04",
    });
    await receipt.swap("2026-08-05");
    expect(await run()).toEqual({ sales: 1, corrections: 1, voids: 0 });
    expect(await run({ businessDay: "2026-08-05" })).toEqual({
      sales: 0,
      corrections: 0,
      voids: 0,
    });

    await receipt.refundChips("2026-08-06", "3.00");
    expect(await run({ businessDay: "2026-08-06" })).toEqual({
      sales: 0,
      corrections: 1,
      voids: 0,
    });
  });

  it("leaves a receipt's credit and full invoice out when the swap is on the receipt's own day", async () => {
    const receipt = await seedBeerAndChipsReceipt(suite.db, venue, "2026-08-04", {
      refundBeerOn: "2026-08-04",
    });
    await receipt.swap("2026-08-04");
    expect(await run()).toEqual({ sales: 1, corrections: 1, voids: 0 });
  });
});
