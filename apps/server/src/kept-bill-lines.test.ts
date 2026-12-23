import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { billReopenings, sales, taxpayer, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { productKey } from "./added-rows.js";
import type { KeptBillLines } from "./kept-bill-lines.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
  type OrderedDish,
} from "./testing/corrected-bills.js";
import { specLineId } from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

const adjusted = vi.hoisted(() => ({
  fault: null as ((tx: Transaction) => Promise<never>) | null,
}));
vi.mock("./receipt-adjustments.js", async (original) => {
  const own = await original<typeof import("./receipt-adjustments.js")>();
  return {
    ...own,
    pricedReceiptLines: (...args: Parameters<typeof own.pricedReceiptLines>) =>
      adjusted.fault === null ? own.pricedReceiptLines(...args) : adjusted.fault(args[0]),
  };
});

let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);

beforeEach(() => {
  adjusted.fault = null;
  corrected.clock.ahead = 0;
  corrected.logged.length = 0;
});

const one = (...names: string[]): OrderedDish[] => names.map((name) => ({ name, quantity: "1" }));

/** A printed bill of one of each of `names`, and its receipt. */
async function printed(names: string[]): Promise<Bill & { sale: string }> {
  const bill = await steps.bill(one(...names));
  return { ...bill, sale: await steps.print(bill) };
}

const payFor = async (bill: Bill, name: string, how?: "cash" | "reader") =>
  steps.payForItems(bill, [{ lineId: await specLineId(corrected.spec, bill.tabId, name) }], how);

/** The corrections closing the bill's reopenings filed, oldest first, with what each kept. */
async function corrections(bill: Bill) {
  const rows = await corrected.venue.db
    .select({
      corrects: sales.correctsSaleId,
      total: sales.total,
      kept: billReopenings.printedLines,
    })
    .from(billReopenings)
    .innerJoin(sales, eq(sales.id, billReopenings.correctiveSaleId))
    .where(eq(billReopenings.workingOrderId, bill.tabId))
    .orderBy(sql`${billReopenings}.rowid`);
  return rows.map((row) => ({ ...row, kept: row.kept as KeptBillLines | null }));
}

describe("the lines a reopened bill keeps when it closes", () => {
  it("are the dishes still on the bill, each once, as a receipt and as a full invoice print them", async () => {
    const bill = await printed(["Soup", "Sirloin", "Water"]);
    await payFor(bill, "Sirloin");

    const [{ kept, ...correction }, ...others] = (await corrections(bill)) as [
      Awaited<ReturnType<typeof corrections>>[number],
    ];
    expect({ correction, others }).toEqual({
      correction: { corrects: bill.sale, total: -1300 },
      others: [],
    });
    const { spec, venue } = corrected;
    expect(kept).toMatchObject({
      version: 1,
      products: [
        productKey({ productId: spec.productIds.Soup, name: "Soup" }),
        productKey({ productId: venue.productId("Water"), name: "Water" }),
      ],
      vatBreakdown: [{ rate: "10.00", base: "7.27", tax: "0.73" }],
    });
    const shown = ({ lines }: KeptBillLines["receipt"]) =>
      lines.map((line) => [
        Object.values(line.descriptions)[0],
        line.gross,
        line.net?.base ?? "no base",
      ]);
    expect(shown(kept!.receipt)).toEqual([
      ["Soup", "6.00", "no base"],
      ["Agua mineral", "2.00", "no base"],
    ]);
    expect(shown(kept!.invoice)).toEqual([
      ["Soup", "6.00", "5.45"],
      ["Agua mineral", "2.00", "1.82"],
    ]);
    expect(corrected.logged).toEqual([]);
  });

  it.each<[string, (tx: Transaction) => Promise<never>]>([
    ["throws", () => Promise.reject(new Error("no lines"))],
    [
      "writes and is then refused by the database",
      async (tx) => {
        await tx.update(taxpayer).set({ taxpayerDomicile: "Left behind" });
        await tx.execute(sql`select * from no_such_table`);
        throw new Error("unreachable");
      },
    ],
  ])(
    "are none, and logged, when building them %s after a card is charged, and the bill still closes",
    async (_, fault) => {
      const bill = await printed(["Cake", "Olives", "Coffee"]);
      adjusted.fault = fault;
      await payFor(bill, "Coffee", "reader");

      expect(await corrections(bill)).toEqual([{ corrects: bill.sale, total: -145, kept: null }]);
      expect(corrected.logged).toEqual(["bill.receipt_lines_not_kept"]);
      expect(steps.stateOf(bill)).toEqual({ settled: false, reopened: false });
      expect(
        await corrected.venue.db.select({ at: taxpayer.taxpayerDomicile }).from(taxpayer),
      ).toEqual([{ at: "Calle Fiscal 8, 28001 Madrid" }]);
    },
  );
});
