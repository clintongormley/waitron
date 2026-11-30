import { beforeEach, describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { addDecimal, decimal } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  at,
  seedBeerAndChipsReceipt,
  seedVenueWithSeries,
  seedVoid,
  ticketSeller,
} from "../test/fixtures.js";
import type { SeededVenue, TicketSeller } from "../test/fixtures.js";
import { computeVatCorrections } from "./vat-corrections.js";
import type { LiquidationPeriod } from "./period.js";
import type { VatCorrections } from "./types.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

let venue: SeededVenue;
let sale: TicketSeller;

beforeEach(async () => {
  venue = await seedVenueWithSeries(suite.db);
  sale = ticketSeller(suite.db, venue);
});

const Q2: LiquidationPeriod = { kind: "quarter", quarter: 2 };
const Q3: LiquidationPeriod = { kind: "quarter", quarter: 3 };

function corrections(period: LiquidationPeriod, year = 2026): Promise<VatCorrections> {
  return withTransaction(suite.db, (tx) => computeVatCorrections(tx, { year, period }));
}

describe("computeVatCorrections", () => {
  it("lists a ticket's date moved in August as a reduction for the second quarter and an addition for the first", async () => {
    // Stamped 1 April, really 31 March; the replacement naming 31 March is made in August.
    const ticket = await sale("2026-04-01");
    await sale("2026-08-12", {
      correctsSaleId: ticket,
      replacesOriginal: true,
      supplyDay: "2026-03-31",
    });
    const made = {
      madeDay: "2026-08-12",
      invoice: { seriesCode: "A", number: 2, issueDate: "2026-08-12" },
      corrects: { seriesCode: "A", number: 1, issueDate: "2026-04-01" },
      rate: "10.00",
    };
    expect(await corrections(Q3)).toEqual({
      madeIn: "2026-3T",
      rows: [
        {
          ...made,
          kind: "date_moved_out",
          belongsTo: "2026-2T",
          base: "-11.00",
          tax: "-1.10",
          direction: "reduction",
        },
        {
          ...made,
          kind: "date_moved_in",
          belongsTo: "2026-1T",
          base: "11.00",
          tax: "1.10",
          direction: "addition",
        },
      ],
      summary: [
        { belongsTo: "2026-1T", rate: "10.00", direction: "addition", base: "11.00", tax: "1.10" },
        {
          belongsTo: "2026-2T",
          rate: "10.00",
          direction: "reduction",
          base: "-11.00",
          tax: "-1.10",
        },
      ],
    });
  });

  it("moves a refund given before the ticket's date was moved with it, netting what is left of the ticket", async () => {
    const ticket = await sale("2026-04-01");
    const refund = await sale("2026-05-05", {
      correctsSaleId: ticket,
      total: "-5.50",
      lines: [{ vatRate: "10.00", lineTotal: "-5.00" }],
    });
    const replacement = await sale("2026-08-12", {
      correctsSaleId: ticket,
      replacesOriginal: true,
      supplyDay: "2026-03-31",
    });
    const { rows, summary } = await corrections(Q3);
    const named = { 1: ticket, 2: refund, 3: replacement } as Record<number, string>;
    expect(
      rows
        .map((row) => [
          named[row.invoice.number],
          row.madeDay,
          row.kind,
          row.belongsTo,
          row.base,
          row.tax,
        ])
        .sort(),
    ).toEqual(
      [
        [replacement, "2026-08-12", "date_moved_out", "2026-2T", "-11.00", "-1.10"],
        [replacement, "2026-08-12", "date_moved_in", "2026-1T", "11.00", "1.10"],
        [refund, "2026-08-12", "date_moved_out", "2026-2T", "5.00", "0.50"],
        [refund, "2026-08-12", "date_moved_in", "2026-1T", "-5.00", "-0.50"],
      ].sort(),
    );
    const net = (belongsTo: string) =>
      summary
        .filter((line) => line.belongsTo === belongsTo)
        .reduce((sum, line) => addDecimal(sum, line.base), decimal("0.00"));
    expect([net("2026-1T"), net("2026-2T")]).toEqual(["6.00", "-6.00"]);
  });

  it("lists a ticket issued in April for a March sale as an addition for the first quarter (#3398)", async () => {
    await sale("2026-04-01", { supplyDay: "2026-03-31" });
    expect(await corrections(Q2)).toEqual({
      madeIn: "2026-2T",
      rows: [
        {
          madeDay: "2026-04-01",
          kind: "issued_late",
          invoice: { seriesCode: "A", number: 1, issueDate: "2026-04-01" },
          corrects: null,
          belongsTo: "2026-1T",
          rate: "10.00",
          base: "11.00",
          tax: "1.10",
          direction: "addition",
        },
      ],
      summary: [
        { belongsTo: "2026-1T", rate: "10.00", direction: "addition", base: "11.00", tax: "1.10" },
      ],
    });
  });

  it("splits a late table's invoice by the sign of each rate line's base", async () => {
    // The advance taken off left the 10% line negative.
    const advance = await sale("2026-03-20", {
      total: "33.00",
      lines: [{ vatRate: "10.00", lineTotal: "30.00", advanceRole: "payment_on_account" }],
    });
    await sale("2026-04-02", {
      supplyDay: "2026-03-31",
      total: "13.20",
      lines: [
        { vatRate: "10.00", lineTotal: "20.00" },
        { vatRate: "10.00", lineTotal: "-30.00", advanceRole: "deduction", deductsSaleId: advance },
        { vatRate: "21.00", lineTotal: "20.00" },
      ],
    });
    const result = await corrections(Q2);
    expect(result.rows.map((r) => [r.rate, r.base, r.tax, r.direction])).toEqual([
      ["10.00", "-10.00", "-1.00", "reduction"],
      ["21.00", "20.00", "4.20", "addition"],
    ]);
    expect(result.summary).toEqual([
      {
        belongsTo: "2026-1T",
        rate: "10.00",
        direction: "reduction",
        base: "-10.00",
        tax: "-1.00",
      },
      { belongsTo: "2026-1T", rate: "21.00", direction: "addition", base: "20.00", tax: "4.20" },
    ]);
  });

  it("splits a corrective with one line up and one down into an addition and a reduction", async () => {
    const original = await sale("2026-03-10", {
      total: "36.30",
      lines: [
        { vatRate: "10.00", lineTotal: "11.00" },
        { vatRate: "21.00", lineTotal: "20.00" },
      ],
    });
    await sale("2026-05-05", {
      correctsSaleId: original,
      total: "-0.10",
      lines: [
        { vatRate: "10.00", lineTotal: "5.00" },
        { vatRate: "21.00", lineTotal: "-5.00" },
      ],
    });
    const result = await corrections(Q2);
    expect(result.rows.map((r) => [r.kind, r.belongsTo, r.rate, r.direction])).toEqual([
      ["correction", "2026-1T", "10.00", "addition"],
      ["correction", "2026-1T", "21.00", "reduction"],
    ]);
    expect(result.rows[0]!.corrects).toEqual({
      seriesCode: "A",
      number: 1,
      issueDate: "2026-03-10",
    });
    expect(result.summary).toEqual([
      { belongsTo: "2026-1T", rate: "10.00", direction: "addition", base: "5.00", tax: "0.50" },
      {
        belongsTo: "2026-1T",
        rate: "21.00",
        direction: "reduction",
        base: "-5.00",
        tax: "-1.05",
      },
    ]);
  });

  it("lists a full invoice's corrective naming its customer as one reduction for the invoice's quarter", async () => {
    const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Cliente SL" };
    const original = await sale("2026-03-10", { ...customer });
    await sale("2026-05-05", {
      ...customer,
      correctsSaleId: original,
      total: "-5.50",
      lines: [{ vatRate: "10.00", lineTotal: "-5.00" }],
    });
    expect(await corrections(Q2)).toEqual({
      madeIn: "2026-2T",
      rows: [
        {
          madeDay: "2026-05-05",
          kind: "correction",
          invoice: { seriesCode: "A", number: 2, issueDate: "2026-05-05" },
          corrects: { seriesCode: "A", number: 1, issueDate: "2026-03-10" },
          belongsTo: "2026-1T",
          rate: "10.00",
          base: "-5.00",
          tax: "-0.50",
          direction: "reduction",
        },
      ],
      summary: [
        {
          belongsTo: "2026-1T",
          rate: "10.00",
          direction: "reduction",
          base: "-5.00",
          tax: "-0.50",
        },
      ],
    });
  });

  it("decides a line whose base is zero by the sign of its VAT", async () => {
    const original = await sale("2026-03-10");
    await sale("2026-05-05", {
      correctsSaleId: original,
      total: "-0.01",
      lines: [{ vatRate: "10.00", lineTotal: "0.00" }],
      vatBreakdown: [{ rate: "10.00", base: "0.00", tax: "-0.01" }],
    });
    expect((await corrections(Q2)).rows.map((r) => r.direction)).toEqual(["reduction"]);
  });

  it("leaves out a rate line whose base and VAT are both zero", async () => {
    const original = await sale("2026-03-10");
    await sale("2026-05-05", {
      correctsSaleId: original,
      total: "-1.10",
      lines: [
        { vatRate: "10.00", lineTotal: "-1.00" },
        { vatRate: "21.00", lineTotal: "0.00" },
      ],
      vatBreakdown: [
        { rate: "10.00", base: "-1.00", tax: "-0.10" },
        { rate: "21.00", base: "0.00", tax: "0.00" },
      ],
    });
    const result = await corrections(Q2);
    expect(result.rows.map((r) => [r.rate, r.direction])).toEqual([["10.00", "reduction"]]);
    expect(result.summary).toEqual([
      { belongsTo: "2026-1T", rate: "10.00", direction: "reduction", base: "-1.00", tax: "-0.10" },
    ]);
  });

  it("lists a cross-month correction for the month it was made in, not for its quarter", async () => {
    const april = await sale("2026-04-10");
    await sale("2026-05-05", {
      correctsSaleId: april,
      total: "-12.10",
      lines: [{ vatRate: "10.00", lineTotal: "-11.00", quantity: "-1.000" }],
    });
    expect(await corrections({ kind: "month", month: 5 })).toEqual({
      madeIn: "2026-05",
      rows: [
        {
          madeDay: "2026-05-05",
          kind: "correction",
          invoice: { seriesCode: "A", number: 2, issueDate: "2026-05-05" },
          corrects: { seriesCode: "A", number: 1, issueDate: "2026-04-10" },
          belongsTo: "2026-04",
          rate: "10.00",
          base: "-11.00",
          tax: "-1.10",
          direction: "reduction",
        },
      ],
      summary: [
        {
          belongsTo: "2026-04",
          rate: "10.00",
          direction: "reduction",
          base: "-11.00",
          tax: "-1.10",
        },
      ],
    });
    expect(await corrections(Q2)).toEqual({ madeIn: "2026-2T", rows: [], summary: [] });
  });

  it("lists, for a year, a void of the previous year's invoice", async () => {
    const december = await sale("2025-12-20");
    await seedVoid(suite.db, { saleId: december }, at("2026-01-15"));
    expect(await corrections({ kind: "year" })).toEqual({
      madeIn: "2026",
      rows: [
        {
          madeDay: "2026-01-15",
          kind: "void",
          invoice: { seriesCode: "A", number: 1, issueDate: "2025-12-20" },
          corrects: null,
          belongsTo: "2025",
          rate: "10.00",
          base: "-11.00",
          tax: "-1.10",
          direction: "reduction",
        },
      ],
      summary: [
        { belongsTo: "2025", rate: "10.00", direction: "reduction", base: "-11.00", tax: "-1.10" },
      ],
    });
  });

  it("sums the summary by belongs-to, rate and direction, sorted by belongs-to, rate, reductions first", async () => {
    const lastYear = await sale("2025-11-10");
    const january = await sale("2026-01-10", {
      total: "12.10",
      lines: [{ vatRate: "21.00", lineTotal: "10.00" }],
    });
    // A later quarter first, so the order is the sort's, not the rows'.
    const may = await sale("2026-05-02");
    const june = await sale("2026-06-01");
    await seedVoid(suite.db, { saleId: may }, at("2026-07-03"));
    await sale("2026-07-04", {
      correctsSaleId: january,
      total: "2.42",
      lines: [{ vatRate: "21.00", lineTotal: "2.00" }],
    });
    await sale("2026-07-05", {
      correctsSaleId: january,
      total: "1.21",
      lines: [{ vatRate: "21.00", lineTotal: "1.00" }],
    });
    await sale("2026-07-06", {
      correctsSaleId: january,
      total: "-6.05",
      lines: [{ vatRate: "21.00", lineTotal: "-5.00" }],
    });
    await sale("2026-07-07", {
      correctsSaleId: lastYear,
      total: "8.56",
      lines: [
        { vatRate: "10.00", lineTotal: "4.00" },
        { vatRate: "4.00", lineTotal: "4.00" },
      ],
    });
    // In the second quarter the reduction is made first; in the first, an addition.
    await sale("2026-07-09", {
      correctsSaleId: june,
      total: "1.10",
      lines: [{ vatRate: "10.00", lineTotal: "1.00" }],
    });
    expect((await corrections(Q3)).summary).toEqual([
      { belongsTo: "2025-4T", rate: "4.00", direction: "addition", base: "4.00", tax: "0.16" },
      { belongsTo: "2025-4T", rate: "10.00", direction: "addition", base: "4.00", tax: "0.40" },
      { belongsTo: "2026-1T", rate: "21.00", direction: "reduction", base: "-5.00", tax: "-1.05" },
      { belongsTo: "2026-1T", rate: "21.00", direction: "addition", base: "3.00", tax: "0.63" },
      { belongsTo: "2026-2T", rate: "10.00", direction: "reduction", base: "-11.00", tax: "-1.10" },
      { belongsTo: "2026-2T", rate: "10.00", direction: "addition", base: "1.00", tax: "0.10" },
    ]);
  });

  it("leaves out what was made in the period for it, and what was made before it", async () => {
    const march = await sale("2026-03-10");
    await sale("2026-03-20", {
      correctsSaleId: march,
      total: "-12.10",
      lines: [{ vatRate: "10.00", lineTotal: "-11.00", quantity: "-1.000" }],
    });
    const april = await sale("2026-04-10");
    await seedVoid(suite.db, { saleId: april }, at("2026-05-01"));
    expect(await corrections(Q2)).toEqual({ madeIn: "2026-2T", rows: [], summary: [] });
  });

  it("is empty for a period with nothing in it", async () => {
    expect(await corrections(Q2)).toEqual({ madeIn: "2026-2T", rows: [], summary: [] });
  });

  it("refuses a bad period", async () => {
    await expect(corrections(Q2, 99)).rejects.toThrow(/year must be/);
  });
});

describe("computeVatCorrections — a receipt made a full invoice in the next quarter", () => {
  it("lists the credit and the full invoice as issued late for the receipt's quarter, netting to zero", async () => {
    const receipt = await seedBeerAndChipsReceipt(suite.db, venue, "2026-09-30");
    await receipt.swap("2026-10-02");
    const made = {
      madeDay: "2026-10-02",
      kind: "issued_late",
      belongsTo: "2026-3T",
      corrects: null,
    };
    const { rows, summary } = await corrections({ kind: "quarter", quarter: 4 });
    // Both documents carry one instant, so the engine's order between them is the ids' random part.
    const bySeries = [...rows].sort((a, b) =>
      a.invoice.seriesCode < b.invoice.seriesCode ? -1 : 1,
    );
    expect(bySeries).toEqual([
      {
        ...made,
        invoice: { seriesCode: "A", number: 140, issueDate: "2026-10-02" },
        rate: "10.00",
        base: "-8.18",
        tax: "-0.82",
        direction: "reduction",
      },
      {
        ...made,
        invoice: { seriesCode: "FF", number: 12, issueDate: "2026-10-02" },
        rate: "10.00",
        base: "8.18",
        tax: "0.82",
        direction: "addition",
      },
    ]);
    const quarter = { belongsTo: "2026-3T", rate: "10.00" };
    expect(summary).toEqual([
      { ...quarter, direction: "reduction", base: "-8.18", tax: "-0.82" },
      { ...quarter, direction: "addition", base: "8.18", tax: "0.82" },
    ]);
  });
});
