import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DEPARTMENT_PRINTERS, VENUE_PRINTERS } from "./chosen-printers.js";

const [bar, office, terrace, diningRoom] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const holding =
  (rows: Readonly<Record<string, readonly string[]>>) =>
  (table: string, id: string): boolean =>
    rows[table]?.includes(id) ?? false;

describe("the venue printers settings document", () => {
  it("defaults to no receipt printer and no invoice printer, and crosses in a transfer", () => {
    expect(VENUE_PRINTERS.defaults()).toEqual({ receiptPrinterId: null, invoicePrinterId: null });
    expect(VENUE_PRINTERS.transfers).toBe(true);
  });

  it("keeps a printer id or null for each choice and drops anything else", () => {
    const id = randomUUID();
    expect(
      VENUE_PRINTERS.parse({ receiptPrinterId: id, invoicePrinterId: null, revision: 3 }),
    ).toEqual({ ok: true, doc: { receiptPrinterId: id, invoicePrinterId: null } });
  });

  it.each([
    [null, "receiptPrinterId"],
    [{}, "receiptPrinterId"],
    [{ receiptPrinterId: "", invoicePrinterId: null }, "receiptPrinterId"],
    [{ receiptPrinterId: "not-an-id", invoicePrinterId: null }, "receiptPrinterId"],
    [{ receiptPrinterId: null }, "invoicePrinterId"],
    [{ receiptPrinterId: null, invoicePrinterId: 7 }, "invoicePrinterId"],
  ])("refuses %j, naming %s", (doc, field) => {
    expect(VENUE_PRINTERS.parse(doc)).toEqual({ ok: false, field });
  });

  const chosen = { receiptPrinterId: bar, invoicePrinterId: office };
  it.each([
    ["keeps both printers held", chosen, { printers: [bar, office] }, chosen],
    [
      "clears a missing receipt printer",
      chosen,
      { printers: [office] },
      { receiptPrinterId: null, invoicePrinterId: office },
    ],
    [
      "clears a missing invoice printer",
      chosen,
      { printers: [bar] },
      { receiptPrinterId: bar, invoicePrinterId: null },
    ],
    [
      "clears an id another table holds",
      chosen,
      { printers: [], departments: [bar, office] },
      VENUE_PRINTERS.defaults(),
    ],
  ])("%s", (_what, doc, rows, cleared) => {
    expect(VENUE_PRINTERS.clearMissing!(doc, holding(rows))).toEqual(cleared);
  });

  it("asks about no row while nothing is chosen", () => {
    const asked: string[] = [];
    const doc = VENUE_PRINTERS.clearMissing!(VENUE_PRINTERS.defaults(), (table, id) => {
      asked.push(`${table} ${id}`);
      return true;
    });
    expect(doc).toEqual({ receiptPrinterId: null, invoicePrinterId: null });
    expect(asked).toEqual([]);
  });
});

describe("the department printers settings document", () => {
  it("defaults to no department's choice, and crosses in a transfer", () => {
    expect(DEPARTMENT_PRINTERS.defaults()).toEqual({ receiptPrinterIds: {} });
    expect(DEPARTMENT_PRINTERS.transfers).toBe(true);
  });

  it("keeps a printer id for each department", () => {
    const doc = { receiptPrinterIds: { [terrace]: bar } };
    expect(DEPARTMENT_PRINTERS.parse({ ...doc, revision: 3 })).toEqual({ ok: true, doc });
  });

  it.each([
    null,
    {},
    { receiptPrinterIds: null },
    { receiptPrinterIds: [] },
    { receiptPrinterIds: { terrace: diningRoom } },
    { receiptPrinterIds: { [terrace]: "bar" } },
    { receiptPrinterIds: { [terrace]: null } },
  ])("refuses %j", (doc) => {
    expect(DEPARTMENT_PRINTERS.parse(doc)).toEqual({ ok: false, field: "receiptPrinterIds" });
  });

  const both = { [terrace]: bar, [diningRoom]: office };
  it.each([
    [
      "keeps a choice whose department and printer are held",
      { departments: [terrace, diningRoom], printers: [bar, office] },
      both,
    ],
    [
      "drops the choice of a missing department",
      { departments: [terrace], printers: [bar, office] },
      { [terrace]: bar },
    ],
    [
      "drops the choice of a missing printer",
      { departments: [terrace, diningRoom], printers: [office] },
      { [diningRoom]: office },
    ],
    [
      "drops a choice whose ids are in each other's table",
      { departments: [bar, office], printers: [terrace, diningRoom] },
      {},
    ],
  ])("%s", (_what, rows, receiptPrinterIds) => {
    expect(DEPARTMENT_PRINTERS.clearMissing!({ receiptPrinterIds: both }, holding(rows))).toEqual({
      receiptPrinterIds,
    });
  });
});
