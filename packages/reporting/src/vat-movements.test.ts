import { beforeEach, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson } from "@waitron/db/testing/seed.js";
import type { SaleId } from "@waitron/shared";
import {
  at,
  seedBeerAndChipsReceipt,
  seedNodeAndSeries,
  seedSale,
  seedVenueWithSeries,
  seedVoid,
  TICKET,
  ticketSeller,
} from "../test/fixtures.js";
import type { SeededVenue, TicketSeller } from "../test/fixtures.js";
import { vatMovements } from "./vat-movements.js";
import type { VatMovement } from "./vat-movements.js";
import type { LiquidationPeriod } from "./period.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

let venue: SeededVenue;
let sale: TicketSeller;

beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
  sale = ticketSeller(suite.db, venue);
});

const Q1: LiquidationPeriod = { kind: "quarter", quarter: 1 };
const Q2: LiquidationPeriod = { kind: "quarter", quarter: 2 };

function movements(period: LiquidationPeriod, year = 2026): Promise<VatMovement[]> {
  return withTransaction(suite.db, (tx) => vatMovements(tx, { year, period }));
}

const PLUS = { rate: "10.00", base: "11.00", tax: "1.10" };
const MINUS = { rate: "10.00", base: "-11.00", tax: "-1.10" };

async function refund(issuedDay: string, target: SaleId): Promise<SaleId> {
  return sale(issuedDay, {
    correctsSaleId: target,
    total: "-12.10",
    lines: [{ vatRate: "10.00", lineTotal: "-11.00", quantity: "-1.000" }],
  });
}

const PART = { rate: "10.00", base: "-5.00", tax: "-0.50" };
const PART_BACK = { rate: "10.00", base: "5.00", tax: "0.50" };

function partRefund(issuedDay: string, target: SaleId): Promise<SaleId> {
  return sale(issuedDay, {
    correctsSaleId: target,
    total: "-5.50",
    lines: [{ vatRate: "10.00", lineTotal: "-5.00" }],
  });
}

async function replacement(issuedDay: string, original: SaleId, supplyDay?: string) {
  return sale(issuedDay, {
    correctsSaleId: original,
    replacesOriginal: true,
    ...(supplyDay === undefined ? {} : { supplyDay }),
  });
}

describe("vatMovements", () => {
  it("gives an ordinary invoice one movement per rate line, made and belonging on its issue date", async () => {
    const id = await sale("2026-04-10", {
      total: "186.40",
      lines: [
        { vatRate: "21.00", lineTotal: "100.00" },
        { vatRate: "10.00", lineTotal: "50.00" },
        { vatRate: "4.00", lineTotal: "10.00" },
      ],
      vatBreakdown: [
        { rate: "21.00", base: "100.00", tax: "21.00" },
        { rate: "10.00", base: "50.00", tax: "5.00" },
        { rate: "4.00", base: "10.00", tax: "0.40" },
      ],
    });
    const common = {
      kind: "invoice",
      madeDay: "2026-04-10",
      belongsDay: "2026-04-10",
      saleId: id,
      correctedSaleId: null,
    };
    // Numerically: as text "10.00" and "21.00" would sort before "4.00".
    expect(await movements(Q2)).toEqual([
      { ...common, rate: "4.00", base: "10.00", tax: "0.40" },
      { ...common, rate: "10.00", base: "50.00", tax: "5.00" },
      { ...common, rate: "21.00", base: "100.00", tax: "21.00" },
    ]);
  });

  it("reads the issue date in the sale's own offset", async () => {
    // 30 June 23:30 UTC is 1 July in Madrid's summer offset.
    const id = await seedSale(suite.db, venue, {
      ...TICKET,
      invoiceNumber: 1,
      issuedAt: at("2026-06-30", "23:30:00"),
      issuedOffsetMinutes: 120,
    });
    expect(await movements(Q2)).toEqual([]);
    expect(await movements({ kind: "quarter", quarter: 3 })).toEqual([
      {
        ...PLUS,
        kind: "invoice",
        madeDay: "2026-07-01",
        belongsDay: "2026-07-01",
        saleId: id,
        correctedSaleId: null,
      },
    ]);
  });

  it("reads a stamp just after the period whose date, in its offset, is the period's last day", async () => {
    const id = await seedSale(suite.db, venue, {
      ...TICKET,
      invoiceNumber: 1,
      issuedAt: at("2026-07-01", "01:00:00"),
      issuedOffsetMinutes: -120,
    });
    expect((await movements(Q2)).map((m) => [m.saleId, m.madeDay])).toEqual([[id, "2026-06-30"]]);
  });

  it("returns a ticket issued long after the period for a supply day in it", async () => {
    const id = await sale("2026-08-10", { supplyDay: "2026-06-20" });
    expect((await movements(Q2)).map((m) => [m.saleId, m.kind, m.belongsDay])).toEqual([
      [id, "issued_late", "2026-06-20"],
    ]);
  });

  it("returns nothing made and belonging outside the period", async () => {
    const march = await sale("2026-03-10");
    await sale("2026-07-02");
    await refund("2026-07-05", march);
    expect(await movements(Q2)).toEqual([]);
  });

  describe("a ticket issued after its sale's day", () => {
    it("is issued late when the two days are in different periods, in both of them", async () => {
      const id = await sale("2026-04-01", { supplyDay: "2026-03-31" });
      const late = {
        ...PLUS,
        kind: "issued_late",
        madeDay: "2026-04-01",
        belongsDay: "2026-03-31",
        saleId: id,
        correctedSaleId: null,
      };
      expect(await movements(Q2)).toEqual([late]);
      expect(await movements(Q1)).toEqual([late]);
    });

    it("is an ordinary invoice when both days are in the period", async () => {
      const id = await sale("2026-05-02", { supplyDay: "2026-04-30" });
      const row = {
        ...PLUS,
        madeDay: "2026-05-02",
        belongsDay: "2026-04-30",
        saleId: id,
        correctedSaleId: null,
      };
      expect(await movements(Q2)).toEqual([{ ...row, kind: "invoice" }]);
      expect(await movements({ kind: "month", month: 5 })).toEqual([
        { ...row, kind: "issued_late" },
      ]);
    });
  });

  it("gives a corrective one signed movement made on its date, belonging to its target's day", async () => {
    const original = await sale("2026-03-10");
    const correction = await refund("2026-05-05", original);
    expect(await movements(Q2)).toEqual([
      {
        ...MINUS,
        kind: "correction",
        madeDay: "2026-05-05",
        belongsDay: "2026-03-10",
        saleId: correction,
        correctedSaleId: original,
      },
    ]);
  });

  describe("a replacement", () => {
    it("moves VAT once to the successor's supply day when the old box returns another replacement", async () => {
      const current = await seedNodeAndSeries(suite.db);
      const operator = await seedPerson(suite.db, { displayName: "Operator" });
      const meal = { total: "25.00", lines: [{ vatRate: "10.00", lineTotal: "22.73" }] };
      const original = await sale("2026-12-01", meal);
      suite.db
        .run(sql`insert into handover_activations values ('switch', 'emergency', ${venue.nodeId},
        ${current.nodeId}, '{}', ${operator}, '2026-12-02T11:00:00.000Z')`);
      const issue = { ...meal, correctsSaleId: original, replacesOriginal: true } as const;
      const successor = ticketSeller(suite.db, { ...venue, ...current });
      const chosen = await successor("2026-12-03", { ...issue, supplyDay: "2026-11-15" });
      await sale("2026-11-30", { ...issue, supplyDay: "2026-11-10" });

      const rows = await movements({ kind: "quarter", quarter: 4 });
      expect(rows[0]?.madeDay).toBe("2026-12-01");
      expect(rows.map((r) => [r.saleId, r.kind, r.belongsDay, r.base, r.tax])).toEqual([
        [original, "invoice", "2026-12-01", "22.73", "2.27"],
        [chosen, "date_moved_out", "2026-12-01", "-22.73", "-2.27"],
        [chosen, "date_moved_in", "2026-11-15", "22.73", "2.27"],
      ]);
    });

    it("with a supply day moves the split out of the original's day and into its own", async () => {
      const original = await sale("2026-04-01");
      const repl = await replacement("2026-04-10", original, "2026-03-31");
      const made = { madeDay: "2026-04-10", saleId: repl, correctedSaleId: original };
      expect(await movements(Q2)).toEqual([
        {
          ...PLUS,
          kind: "invoice",
          madeDay: "2026-04-01",
          belongsDay: "2026-04-01",
          saleId: original,
          correctedSaleId: null,
        },
        { ...MINUS, ...made, kind: "date_moved_out", belongsDay: "2026-04-01" },
        { ...PLUS, ...made, kind: "date_moved_in", belongsDay: "2026-03-31" },
      ]);
    });

    it("without a supply day makes no movement", async () => {
      const original = await sale("2026-04-01");
      await replacement("2026-04-10", original);
      expect((await movements(Q2)).map((m) => m.saleId)).toEqual([original]);
    });

    it("of a late ticket moves it out of the ticket's own day, so it counts once", async () => {
      const ticket = await sale("2026-04-02", { supplyDay: "2026-03-31" });
      const repl = await replacement("2026-04-20", ticket, "2026-03-25");
      const made = { madeDay: "2026-04-20", saleId: repl, correctedSaleId: ticket };
      expect(await movements(Q2)).toEqual([
        {
          ...PLUS,
          kind: "issued_late",
          madeDay: "2026-04-02",
          belongsDay: "2026-03-31",
          saleId: ticket,
          correctedSaleId: null,
        },
        { ...MINUS, ...made, kind: "date_moved_out", belongsDay: "2026-03-31" },
        { ...PLUS, ...made, kind: "date_moved_in", belongsDay: "2026-03-25" },
      ]);
    });

    it("refunded later puts the refund on the replacement's supply day", async () => {
      const original = await sale("2026-04-01");
      const repl = await replacement("2026-04-10", original, "2026-03-31");
      const correction = await refund("2026-05-05", repl);
      expect((await movements(Q2)).filter((m) => m.kind === "correction")).toEqual([
        {
          ...MINUS,
          kind: "correction",
          madeDay: "2026-05-05",
          belongsDay: "2026-03-31",
          saleId: correction,
          correctedSaleId: repl,
        },
      ]);
    });

    it("of an original refunded before it was replaced moves the refund with it to the supply day, the sale's quarter", async () => {
      const original = await sale("2026-04-01");
      const correction = await partRefund("2026-03-31", original);
      const repl = await replacement("2026-03-31", original, "2026-03-31");
      const sold = await movements(Q1);
      const made = { madeDay: "2026-03-31", correctedSaleId: original };
      expect(sold.filter((m) => m.saleId === correction)).toEqual([
        { ...PART, ...made, kind: "correction", belongsDay: "2026-04-01", saleId: correction },
        {
          ...PART_BACK,
          ...made,
          kind: "date_moved_out",
          belongsDay: "2026-04-01",
          saleId: correction,
        },
        { ...PART, ...made, kind: "date_moved_in", belongsDay: "2026-03-31", saleId: correction },
      ]);
      const inQ1 = sold.filter((m) => m.belongsDay === "2026-03-31");
      expect(inQ1.map((m) => [m.saleId, m.base]).sort()).toEqual(
        [
          [repl, "11.00"],
          [correction, "-5.00"],
        ].sort(),
      );
    });

    it("of an original refunded before it was replaced moves the refund on the replacement's issue date, leaving the refund's own day", async () => {
      const original = await sale("2026-04-01");
      const correction = await partRefund("2026-04-05", original);
      await replacement("2026-08-12", original, "2026-03-31");
      const made = { madeDay: "2026-08-12", saleId: correction, correctedSaleId: original };
      expect((await movements(Q2)).filter((m) => m.saleId === correction)).toEqual([
        {
          ...PART,
          madeDay: "2026-04-05",
          kind: "correction",
          belongsDay: "2026-04-01",
          saleId: correction,
          correctedSaleId: original,
        },
        { ...PART_BACK, ...made, kind: "date_moved_out", belongsDay: "2026-04-01" },
      ]);
      expect(
        (await movements({ kind: "quarter", quarter: 3 })).filter((m) => m.saleId === correction),
      ).toEqual([
        { ...PART_BACK, ...made, kind: "date_moved_out", belongsDay: "2026-04-01" },
        { ...PART, ...made, kind: "date_moved_in", belongsDay: "2026-03-31" },
      ]);
    });

    it("puts a refund of the original stamped after the replacement, which only a clock put back allows, on the supply day", async () => {
      const original = await sale("2026-04-01");
      await replacement("2026-08-12", original, "2026-03-31");
      const back = await sale("2026-09-01", {
        correctsSaleId: original,
        total: "-2.20",
        lines: [{ vatRate: "10.00", lineTotal: "-2.00" }],
      });
      expect(
        (await movements({ kind: "quarter", quarter: 3 })).filter((m) => m.saleId === back),
      ).toEqual([
        {
          rate: "10.00",
          base: "-2.00",
          tax: "-0.20",
          kind: "correction",
          madeDay: "2026-09-01",
          belongsDay: "2026-03-31",
          saleId: back,
          correctedSaleId: original,
        },
      ]);
    });

    it("of an original refunded and the refund voided before it was replaced moves no refund", async () => {
      const original = await sale("2026-04-01");
      const correction = await partRefund("2026-04-05", original);
      await seedVoid(suite.db, { saleId: correction }, at("2026-04-06"));
      await replacement("2026-08-12", original, "2026-03-31");
      expect(
        (await movements({ kind: "quarter", quarter: 3 })).filter((m) => m.saleId === correction),
      ).toEqual([]);
      expect((await movements(Q2)).filter((m) => m.kind === "void")).toEqual([
        {
          ...PART_BACK,
          kind: "void",
          madeDay: "2026-04-06",
          belongsDay: "2026-04-01",
          saleId: correction,
          correctedSaleId: original,
        },
      ]);
    });

    it("of an original refunded before it was replaced takes the refund off with it when the refund is voided", async () => {
      const original = await sale("2026-04-01");
      const correction = await refund("2026-03-31", original);
      await replacement("2026-03-31", original, "2026-03-31");
      await seedVoid(suite.db, { saleId: correction }, at("2026-05-01"));
      expect((await movements(Q2)).filter((m) => m.kind === "void")).toEqual([
        {
          ...PLUS,
          kind: "void",
          madeDay: "2026-05-01",
          belongsDay: "2026-03-31",
          saleId: correction,
          correctedSaleId: original,
        },
      ]);
    });

    it("without a supply day, refunded later, puts the refund on the original's own day", async () => {
      const original = await sale("2026-03-30", { supplyDay: "2026-03-28" });
      const repl = await replacement("2026-04-10", original);
      const correction = await refund("2026-05-05", repl);
      expect((await movements(Q2)).filter((m) => m.kind === "correction")).toEqual([
        {
          ...MINUS,
          kind: "correction",
          madeDay: "2026-05-05",
          belongsDay: "2026-03-28",
          saleId: correction,
          correctedSaleId: repl,
        },
      ]);
    });
  });

  describe("a void", () => {
    it("of an ordinary invoice negates it on the void's day, belonging to its own day", async () => {
      const id = await sale("2026-03-10");
      await seedVoid(suite.db, { saleId: id }, at("2026-04-05"));
      expect(await movements(Q2)).toEqual([
        {
          ...MINUS,
          kind: "void",
          madeDay: "2026-04-05",
          belongsDay: "2026-03-10",
          saleId: id,
          correctedSaleId: null,
        },
      ]);
    });

    it("reads the void's day in the voided sale's offset", async () => {
      const id = await seedSale(suite.db, venue, {
        ...TICKET,
        invoiceNumber: 1,
        issuedAt: at("2026-03-10"),
        issuedOffsetMinutes: 120,
      });
      await seedVoid(suite.db, { saleId: id }, at("2026-06-30", "23:30:00"));
      expect(await movements(Q2)).toEqual([]);
      expect((await movements({ kind: "quarter", quarter: 3 }))[0]).toMatchObject({
        kind: "void",
        madeDay: "2026-07-01",
        belongsDay: "2026-03-10",
      });
    });

    it("of a corrective negates the corrective where it belongs", async () => {
      const original = await sale("2026-03-10");
      const correction = await refund("2026-04-05", original);
      await seedVoid(suite.db, { saleId: correction }, at("2026-05-01"));
      expect((await movements(Q2)).filter((m) => m.kind === "void")).toEqual([
        {
          ...PLUS,
          kind: "void",
          madeDay: "2026-05-01",
          belongsDay: "2026-03-10",
          saleId: correction,
          correctedSaleId: original,
        },
      ]);
    });

    it("of an original replaced with an earlier day takes it off the replacement's day (V)", async () => {
      const original = await sale("2026-04-01");
      await replacement("2026-04-10", original, "2026-03-31");
      await seedVoid(suite.db, { saleId: original }, at("2026-05-10"));
      expect((await movements(Q2)).filter((m) => m.kind === "void")).toEqual([
        {
          ...MINUS,
          kind: "void",
          madeDay: "2026-05-10",
          belongsDay: "2026-03-31",
          saleId: original,
          correctedSaleId: null,
        },
      ]);
    });

    it("of the replacement makes no movement and changes none (R)", async () => {
      const original = await sale("2026-04-01");
      const repl = await replacement("2026-04-10", original, "2026-03-31");
      const before = await movements(Q2);
      expect(before).toHaveLength(3);
      await seedVoid(suite.db, { saleId: repl }, at("2026-05-10"));
      expect(await movements(Q2)).toEqual(before);
    });
  });

  it("gives a payment on account and its table's invoice one ordinary movement each", async () => {
    const advance = await sale("2026-04-01", {
      total: "55.00",
      lines: [{ vatRate: "10.00", lineTotal: "50.00", advanceRole: "payment_on_account" }],
    });
    const invoice = await sale("2026-04-03", {
      total: "55.00",
      lines: [
        { vatRate: "10.00", lineTotal: "100.00" },
        {
          vatRate: "10.00",
          lineTotal: "-50.00",
          advanceRole: "deduction",
          deductsSaleId: advance,
        },
      ],
    });
    expect(
      (await movements(Q2)).map((m) => [m.kind, m.saleId, m.base, m.tax, m.belongsDay]),
    ).toEqual([
      ["invoice", advance, "50.00", "5.00", "2026-04-01"],
      ["invoice", invoice, "50.00", "5.00", "2026-04-03"],
    ]);
  });

  describe("stamped by a clock put back", () => {
    it("returns a correction stamped before its sale in both periods it touches", async () => {
      const original = await sale("2026-04-02");
      const correction = await refund("2026-03-26", original);
      const row = {
        ...MINUS,
        kind: "correction",
        madeDay: "2026-03-26",
        belongsDay: "2026-04-02",
        saleId: correction,
        correctedSaleId: original,
      };
      expect((await movements(Q2)).filter((m) => m.kind === "correction")).toEqual([row]);
      expect(await movements(Q1)).toEqual([row]);
    });

    it("returns a void stamped before its sale in both periods it touches", async () => {
      const id = await sale("2026-04-03");
      await seedVoid(suite.db, { saleId: id }, at("2026-03-27"));
      const row = {
        ...MINUS,
        kind: "void",
        madeDay: "2026-03-27",
        belongsDay: "2026-04-03",
        saleId: id,
        correctedSaleId: null,
      };
      expect((await movements(Q2)).filter((m) => m.kind === "void")).toEqual([row]);
      expect(await movements(Q1)).toEqual([row]);
    });
  });

  it("refuses a bad period", async () => {
    await expect(movements(Q2, 99)).rejects.toThrow(/year must be/);
  });

  it("finds invoices issued after the period for a supply day in it by a range search on supply_day", async () => {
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
      await vatMovements(recording, { year: 2026, period: Q1 });
      const movement = statements.find((q) =>
        new SQLiteSyncDialect().sqlToQuery(q).sql.includes("s.supply_day >="),
      );
      expect(movement).toBeDefined();
      return tx.execute<{ detail: string }>(sql`explain query plan ${movement!}`);
    });
    const details = plan.rows.map((r) => r.detail);
    expect(details).toContain(
      "SEARCH s USING INDEX sales_supply_day_idx (supply_day>? AND supply_day<?)",
    );
    expect(details).not.toContain("SEARCH s USING INDEX sales_issued_idx (issued_at>?)");
  });
});

describe("vatMovements — a receipt made a full invoice in the next quarter", () => {
  it("dates the credit and the full invoice on the receipt's day, made on the swap's", async () => {
    const receipt = await seedBeerAndChipsReceipt(suite.db, venue, "2026-09-30");
    const { creditId, invoiceId } = await receipt.swap("2026-10-02");
    const late = {
      kind: "issued_late",
      madeDay: "2026-10-02",
      belongsDay: "2026-09-30",
      correctedSaleId: null,
      rate: "10.00",
    };
    const Q3: LiquidationPeriod = { kind: "quarter", quarter: 3 };
    const [first, ...swap] = await movements(Q3);
    expect(first).toEqual({
      kind: "invoice",
      madeDay: "2026-09-30",
      belongsDay: "2026-09-30",
      saleId: receipt.receiptId,
      correctedSaleId: null,
      rate: "10.00",
      base: "8.18",
      tax: "0.82",
    });
    // Both documents carry one instant, so the engine's order between them is the ids' random part.
    expect(swap).toHaveLength(2);
    expect(swap).toEqual(
      expect.arrayContaining([
        { ...late, saleId: creditId, base: "-8.18", tax: "-0.82" },
        { ...late, saleId: invoiceId, base: "8.18", tax: "0.82" },
      ]),
    );
  });
});
