import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  deviceProfiles,
  devices,
  printers,
  type StagedInvoiceDelivery,
  type Transaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { deviceOrigin } from "@waitron/shared";
import { deletePagePrinter } from "./page-printers.js";
import { correctiveReceiptPrints, requireReceiptWay } from "./receipt-way.js";
import { inTx, provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import "./errors.js";

let venue: BillVenue;
let profileId: string;
let receiptPrinterId: string;
let a4PrinterId: string;
let chosenPrinterId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
      profileId = device!.deviceProfileId!;
      receiptPrinterId = device!.receiptPrinterId!;
      a4PrinterId = await insertA4Printer(tx);
      const chosen = await createPrinter(tx, {
        name: "Office receipts",
        transport: "cloud_poll",
        pollId: randomUUID(),
      });
      chosenPrinterId = chosen.id;
      await listInvoicePrinter(tx, {
        profileId,
        isDefault: false,
        printerId: chosenPrinterId,
      });
    });
  },
});

/** Sets what the till can print: its profile's right, and its own receipt printer. */
async function till({ mayPrint, printer }: { mayPrint: boolean; printer: "on" | "off" | null }) {
  await inTx(venue, async (tx) => {
    await tx
      .update(deviceProfiles)
      .set({ capabilities: [...BASIC_ACTIONS, ...(mayPrint ? ["print-receipt"] : [])] })
      .where(eq(deviceProfiles.id, profileId));
    await tx
      .update(devices)
      .set({ receiptPrinterId: printer === null ? null : receiptPrinterId })
      .where(eq(devices.id, venue.deviceId));
    await tx
      .update(printers)
      .set({ active: printer !== "off" })
      .where(eq(printers.id, receiptPrinterId));
  });
}

const cfg = () => ({ origin: deviceOrigin(venue.deviceId) });

const way = (invoiceType: "F1" | "F2", invoiceDelivery: StagedInvoiceDelivery | null = null) =>
  inTx(venue, (tx) => requireReceiptWay(tx, cfg(), { invoiceType, invoiceDelivery }));

const refused = { code: "receipt.printer_required", params: {} };
const email = (): StagedInvoiceDelivery => ({
  medium: "email",
  recipient: "guest@example.test",
  personId: venue.operatorId,
});
const a4 = () => ({
  medium: "a4" as const,
  pagePrinterId: a4PrinterId,
  personId: venue.operatorId,
  deviceId: venue.deviceId,
});
const onChosen = (): StagedInvoiceDelivery => ({
  medium: "receipt",
  printerId: chosenPrinterId,
  deviceId: venue.deviceId,
});

describe("requireReceiptWay", () => {
  beforeEach(() => till({ mayPrint: true, printer: "on" }));

  it("admits a device that may print receipts and has a receipt printer", async () => {
    await expect(way("F2")).resolves.toBeUndefined();
    await expect(way("F1")).resolves.toBeUndefined();
  });

  it("admits a device whose receipt printer is switched off", async () => {
    await till({ mayPrint: true, printer: "off" });
    await expect(way("F2")).resolves.toBeUndefined();
  });

  it("refuses a device whose profile may not print receipts", async () => {
    await till({ mayPrint: false, printer: "on" });
    await expect(way("F2")).rejects.toMatchObject(refused);
    await expect(way("F1", onChosen())).rejects.toMatchObject(refused);
  });

  it("refuses a device with no receipt printer", async () => {
    await till({ mayPrint: true, printer: null });
    await expect(way("F2")).rejects.toMatchObject(refused);
    await expect(way("F1")).rejects.toMatchObject(refused);
    await expect(way("F1", { medium: "receipt", deviceId: venue.deviceId })).rejects.toMatchObject(
      refused,
    );
  });

  it.each(["F1", "F2"] as const)("admits an email for an %s that cannot print", async (type) => {
    await till({ mayPrint: false, printer: null });
    await expect(way(type, email())).resolves.toBeUndefined();
  });

  it("admits an A4 printer for a full invoice only", async () => {
    await till({ mayPrint: false, printer: null });
    await expect(way("F1", a4())).resolves.toBeUndefined();
    await expect(way("F2", a4())).rejects.toMatchObject(refused);
  });

  it.each([
    [
      "switched off",
      (tx: Transaction, id: string) =>
        tx.update(printers).set({ active: false }).where(eq(printers.id, id)),
    ],
    ["deleted", (tx: Transaction, id: string) => deletePagePrinter(tx, id)],
  ])("counts no A4 printer that is %s, only the device's receipt printer", async (_name, end) => {
    const gone = await inTx(venue, async (tx) => {
      const id = await insertA4Printer(tx, { resourcePath: `/ipp/${randomUUID()}` });
      await listInvoicePrinter(tx, { profileId, isDefault: false, pagePrinterId: id });
      return id;
    });
    const set = { ...a4(), pagePrinterId: gone };
    await till({ mayPrint: true, printer: null });
    await expect(way("F1", set)).resolves.toBeUndefined();
    await inTx(venue, async (tx) => void (await end(tx, gone)));
    await expect(way("F1", set)).rejects.toMatchObject(refused);
    await till({ mayPrint: true, printer: "on" });
    await expect(way("F1", set)).resolves.toBeUndefined();
  });

  it("admits a full invoice's own chosen receipt printer, until it is switched off", async () => {
    await till({ mayPrint: true, printer: null });
    await expect(way("F1", onChosen())).resolves.toBeUndefined();
    await inTx(venue, (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, chosenPrinterId)),
    );
    try {
      await expect(way("F1", onChosen())).rejects.toMatchObject(refused);
    } finally {
      await inTx(venue, (tx) =>
        tx.update(printers).set({ active: true }).where(eq(printers.id, chosenPrinterId)),
      );
    }
  });

  it("refuses a full invoice another device set for its A4 printer, which this one cannot use", async () => {
    await till({ mayPrint: true, printer: null });
    await expect(way("F1", { ...a4(), deviceId: venue.device2Id })).rejects.toMatchObject(refused);
  });
});

describe("correctiveReceiptPrints", () => {
  const prints = () => inTx(venue, (tx) => correctiveReceiptPrints(tx, cfg()));

  it("is true only with the print right and a receipt printer that is switched on", async () => {
    await till({ mayPrint: true, printer: "on" });
    expect(await prints()).toBe(true);
    await till({ mayPrint: true, printer: "off" });
    expect(await prints()).toBe(false);
    await till({ mayPrint: true, printer: null });
    expect(await prints()).toBe(false);
    await till({ mayPrint: false, printer: "on" });
    expect(await prints()).toBe(false);
  });
});
