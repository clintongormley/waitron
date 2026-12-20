import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, printers, saveSettings, withTransaction } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPrinter } from "@waitron/printing";
import { VENUE_PRINTERS, venueInvoicePrinter, venueReceiptPrinter } from "./venue-printers.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function receiptPrinter(name: string, hasCashDrawer = false): Promise<string> {
  const { id } = await withTransaction(suite.db, (tx) =>
    createPrinter(tx, {
      name,
      transport: "network_tcp",
      host: `${randomUUID()}.test`,
      paperWidth: "80mm",
      hasCashDrawer,
    }),
  );
  return id;
}

async function choose(doc: { receiptPrinterId: string | null; invoicePrinterId: string | null }) {
  await withTransaction(suite.db, (tx) =>
    saveSettings(tx, VENUE_PRINTERS, { doc, expectedRevision: 0, personId: null }),
  );
}

const read = () =>
  withTransaction(suite.db, async (tx) => ({
    receipt: await venueReceiptPrinter(tx),
    invoice: await venueInvoicePrinter(tx),
  }));

describe("the venue printers settings document", () => {
  it("defaults to no receipt printer and no invoice printer, and stays on this box", () => {
    expect(VENUE_PRINTERS.defaults()).toEqual({ receiptPrinterId: null, invoicePrinterId: null });
    expect(VENUE_PRINTERS.transfers).toBe(false);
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
});

describe("the venue's receipt and invoice printers", () => {
  it("answers none while nothing is chosen", async () => {
    await receiptPrinter("Counter printer");
    expect(await read()).toEqual({ receipt: undefined, invoice: undefined });
  });

  it("answers the chosen receipt printer, never opening its drawer, and a receipt-kind invoice printer", async () => {
    const id = await receiptPrinter("Counter printer", true);
    await choose({ receiptPrinterId: id, invoicePrinterId: id });
    expect(await read()).toEqual({
      receipt: {
        id,
        name: "Counter printer",
        hasCashDrawer: true,
        opensDrawer: false,
        paperWidth: "80mm",
        resolution: expect.any(String),
      },
      invoice: { kind: "receipt", id, name: "Counter printer" },
    });
  });

  it("answers an A4 invoice printer", async () => {
    const office = await withTransaction(suite.db, (tx) =>
      insertA4Printer(tx, { name: "Back office" }),
    );
    await choose({ receiptPrinterId: null, invoicePrinterId: office });
    expect(await read()).toEqual({
      receipt: undefined,
      invoice: { kind: "a4", id: office, name: "Back office" },
    });
  });

  it("still answers a chosen printer that is switched off", async () => {
    const id = await receiptPrinter("Counter printer");
    await choose({ receiptPrinterId: id, invoicePrinterId: id });
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));
    const { receipt, invoice } = await read();
    expect(receipt?.id).toBe(id);
    expect(invoice).toEqual({ kind: "receipt", id, name: "Counter printer" });
  });

  it("answers none for a chosen receipt printer or A4 printer that is deleted", async () => {
    const id = await receiptPrinter("Counter printer");
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
    await choose({ receiptPrinterId: id, invoicePrinterId: office });
    await suite.db
      .update(printers)
      .set({ active: false, deletedAt: "2026-12-20T10:00:00.000Z" })
      .where(eq(printers.id, id));
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, office));
    expect(await read()).toEqual({ receipt: undefined, invoice: undefined });
  });

  it("answers no receipt printer when the receipt choice names an A4 printer", async () => {
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
    await choose({ receiptPrinterId: office, invoicePrinterId: null });
    expect((await read()).receipt).toBeUndefined();
  });
});
