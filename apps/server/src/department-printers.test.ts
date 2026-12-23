import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, printers, readSettings, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  DEPARTMENT_PRINTERS,
  readDepartmentReceiptPrinter,
  saveDepartmentReceiptPrinter,
} from "./department-printers.js";
import { chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const terrace = randomUUID();
const diningRoom = randomUUID();

const venueChooses = (receiptPrinterId: string | null) =>
  chooseVenuePrinters(suite, { receiptPrinterId, invoicePrinterId: null });
const choose = (departmentId: string, id: string | null) =>
  withTransaction(suite.db, (tx) => saveDepartmentReceiptPrinter(tx, departmentId, id, null));
const read = (departmentId: string) =>
  withTransaction(suite.db, (tx) => readDepartmentReceiptPrinter(tx, departmentId));

describe("the department printers settings document", () => {
  it("defaults to no department's choice, and stays on this box", () => {
    expect(DEPARTMENT_PRINTERS.defaults()).toEqual({ receiptPrinterIds: {} });
    expect(DEPARTMENT_PRINTERS.transfers).toBe(false);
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
});

describe("a department's receipt printer", () => {
  it("is its own, never opening its drawer, and the venue's for a department with none", async () => {
    const bar = await receiptPrinter(suite);
    const own = await receiptPrinter(suite, true);
    await venueChooses(bar.id);
    await choose(terrace, own.id);
    expect(await read(terrace)).toEqual({
      ...own,
      hasCashDrawer: true,
      opensDrawer: false,
      paperWidth: "80mm",
      resolution: expect.any(String),
    });
    expect(await read(diningRoom)).toMatchObject(bar);
  });

  it("is none when neither the department nor the venue has one", async () => {
    await receiptPrinter(suite);
    expect(await read(terrace)).toBeUndefined();
  });

  it("stays its own while switched off, and is the venue's once it is deleted", async () => {
    const bar = await receiptPrinter(suite);
    const own = await receiptPrinter(suite);
    await venueChooses(bar.id);
    await choose(terrace, own.id);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, own.id));
    expect(await read(terrace)).toMatchObject(own);
    await suite.db
      .update(printers)
      .set({ deletedAt: "2026-12-23T10:00:00.000Z" })
      .where(eq(printers.id, own.id));
    expect(await read(terrace)).toMatchObject(bar);
  });

  it("is left alone by a save of the venue's printers", async () => {
    const own = await receiptPrinter(suite);
    await choose(terrace, own.id);
    await venueChooses((await receiptPrinter(suite)).id);
    await venueChooses(null);
    const { doc } = await withTransaction(suite.db, (tx) => readSettings(tx, DEPARTMENT_PRINTERS));
    expect(doc).toEqual({ receiptPrinterIds: { [terrace]: own.id } });
  });
});
