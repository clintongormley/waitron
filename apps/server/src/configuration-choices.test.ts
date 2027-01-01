import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  departments,
  deviceProfiles,
  floorZones,
  kitchenStations,
  printers,
  printJobs,
  readSettings,
  sales,
  saveSettings,
  VENUE_SETTINGS,
  withTransaction,
  type Database,
  type SettingsDocument,
} from "@waitron/db";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { validateConfigurationBundle, type ConfigurationBundle } from "@waitron/provisioning";
import { COLLECTION_SETTINGS } from "@waitron/venue-service";
import { configureDemoPrinter } from "./demo-printer.js";
import { DEPARTMENT_PRINTERS, saveDepartmentReceiptPrinter } from "./department-printers.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { ALL_MODULES } from "./modules.js";
import { registerPagePrinter } from "./page-printers.js";
import { practiceRequest, practiceVenue, setUpImporting } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";
import { addPrintAgent, chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";
import { printOnDepartmentReceiptPrinter } from "./venue-print.js";
import { VENUE_PRINTERS, readVenuePrinters } from "./venue-printers.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const ACCOUNT = { iban: "ES9121000418450200051332", bankName: "Banco Uno" };

const save = <T extends object>(definition: SettingsDocument<T>, change: Partial<T>) =>
  withTransaction(source.db, async (tx) => {
    const { doc, revision } = await readSettings(tx, definition);
    await saveSettings(tx, definition, {
      doc: { ...doc, ...change },
      expectedRevision: revision,
      personId: null,
    });
  });
const read = async <T extends object>(db: Database, definition: SettingsDocument<T>) =>
  (await readSettings(db, definition)).doc;

let practice: Awaited<ReturnType<typeof practiceVenue>>;
let ofVenue: string;
let ofDepartment: string;
let department: string;
let zone: string;
beforeEach(async () => {
  practice = await practiceVenue(source);
  ofVenue = (await receiptPrinter(source, false, "Venue")).id;
  ofDepartment = (await receiptPrinter(source, false, "Department")).id;
  department = (await source.db.select().from(departments))[0]!.id;
  zone = (await source.db.select().from(floorZones))[0]!.id;
  await chooseVenuePrinters(source, { receiptPrinterId: ofVenue, invoicePrinterId: ofDepartment });
  await withTransaction(source.db, (tx) =>
    saveDepartmentReceiptPrinter(tx, department, ofDepartment, null),
  );
  await save(COLLECTION_SETTINGS, collectingIn(zone));
  await save(VENUE_SETTINGS, { bankAccount: ACCOUNT, streamId: randomUUID() });
});

const imported = async (change?: (bundle: ConfigurationBundle) => void) => {
  const bundle = await practice.exported();
  change?.(bundle);
  await setUpImporting(target, practice.importInto(bundle));
  return bundle;
};

it("brings the chosen printers, the collection settings and the bank account", async () => {
  await imported();
  expect(await read(target.db, VENUE_PRINTERS)).toEqual({
    receiptPrinterId: ofVenue,
    invoicePrinterId: ofDepartment,
  });
  expect(await read(target.db, DEPARTMENT_PRINTERS)).toEqual({
    receiptPrinterIds: { [department]: ofDepartment },
  });
  expect(await read(target.db, COLLECTION_SETTINGS)).toMatchObject({
    [department]: {
      enabled: true,
      zoneId: zone,
      limit: 9,
    },
  });
  const venue = await read(target.db, VENUE_SETTINGS);
  expect(venue.bankAccount).toEqual(ACCOUNT);
  expect(venue.streamId).toBeNull();
});

it("queues a receipt for the department's own printer, and for the venue's once it has none", async () => {
  const bundle = await practice.exported();
  const venue = await provisionBillVenue(target.db, {
    apply: () => setUpImporting(target, practice.importInto(bundle)),
  });
  const printedOn = async () => {
    const { tabId } = await seatedWith(venue, TORTE);
    await takeCashContribution(venue, tabId, "18.00");
    const [sale] = await target.db
      .select({ id: sales.id, department: sales.receiptDepartmentId })
      .from(sales)
      .where(eq(sales.workingOrderId, tabId));
    expect(sale!.department).toBe(department);
    await inTx(venue, (tx) =>
      printOnDepartmentReceiptPrinter(tx, venue, venue.cfg, sale!.id, venue.adminId),
    );
    const jobs = await target.db.select().from(printJobs).where(eq(printJobs.saleId, sale!.id));
    return jobs.map(({ printerId, status }) => ({ printerId, status }));
  };

  expect(await printedOn()).toEqual([{ printerId: ofDepartment, status: "queued" }]);
  await inTx(venue, (tx) => saveDepartmentReceiptPrinter(tx, department, null, null));
  expect(await printedOn()).toEqual([{ printerId: ofVenue, status: "queued" }]);
});

it("prints invoices on the chosen office printer again once it is added on the new box", async () => {
  const office = await withTransaction(source.db, (tx) => insertA4Printer(tx));
  await chooseVenuePrinters(source, { receiptPrinterId: null, invoicePrinterId: office });
  await imported();
  expect(await withTransaction(target.db, readVenuePrinters)).toEqual({});

  const agentId = await addPrintAgent(target);
  const now = Date.now();
  await withTransaction(target.db, (tx) =>
    registerPagePrinter(
      tx,
      {
        name: "Office",
        entry: {
          agentId,
          host: "10.255.0.4",
          reportedAt: now,
          office: {
            port: 631,
            resourcePath: "/ipp/print",
            printable: true,
            documentFormat: "application/pdf",
            supportedFormats: ["application/pdf"],
            media: "iso_a4_210x297mm",
            resolutionDpi: 300,
          },
        },
      },
      { now, discoveryEnd: now },
    ),
  );
  expect(await withTransaction(target.db, readVenuePrinters)).toMatchObject({
    invoice: { id: office, kind: "a4" },
  });
});

describe("a receipt printer switched off in the file", () => {
  const offAt = {
    name: "Added again",
    transport: "network_tcp",
    host: "192.0.2.44",
    paperWidth: "80mm",
  } as const;
  const choices = async (db: Database, station: string, profile: string) => ({
    venue: await read(db, VENUE_PRINTERS),
    departments: (await read(db, DEPARTMENT_PRINTERS)).receiptPrinterIds,
    station: (await db.select().from(kitchenStations).where(eq(kitchenStations.id, station)))[0]!
      .printerIds,
    profile: (await db.select().from(deviceProfiles).where(eq(deviceProfiles.id, profile)))[0]!
      .printerLists,
  });

  /** Imports a switched-off and a working printer, each chosen wherever a printer can be. */
  async function importedChoices() {
    const { off, working, second, station, profile } = await withTransaction(
      source.db,
      async (tx) => {
        const { id: off } = await createPrinter(tx, {
          ...offAt,
          name: "Pass",
          paperWidth: "58mm",
          resolution: "203dpi",
        });
        const { id: working } = await createPrinter(tx, {
          name: "Counter",
          transport: "usb",
          localKey: "USB-1",
        });
        const [second] = await tx
          .insert(departments)
          .values({ name: "Roof", tradingName: "Roof" })
          .returning();
        const [station] = await tx
          .insert(kitchenStations)
          .values({ name: "Grill", printerIds: [off, working] })
          .returning();
        const [profile] = await tx
          .select()
          .from(deviceProfiles)
          .where(eq(deviceProfiles.formFactor, "pos"));
        await setPrinterListsForTest(tx, profile!.id, {
          receipt: { ids: [off, working], defaultId: off },
          payment_slip: { ids: [off, working], defaultId: working },
        });
        await saveDepartmentReceiptPrinter(tx, department, off, null);
        await saveDepartmentReceiptPrinter(tx, second!.id, working, null);
        return { off, working, second: second!.id, station: station!.id, profile: profile!.id };
      },
    );
    await chooseVenuePrinters(source, { receiptPrinterId: working, invoicePrinterId: off });
    await source.db.update(printers).set({ active: false }).where(eq(printers.id, off));
    await imported();
    return { off, working, second, profile, now: () => choices(target.db, station, profile) };
  }

  it("arrives deleted and chosen nowhere, and added again keeps its id, name and calibration but no choice, while a working one keeps every choice", async () => {
    const { off, working, second, now } = await importedChoices();
    const onlyWorking = {
      venue: { receiptPrinterId: working, invoicePrinterId: null },
      departments: { [second]: working },
      station: [working],
      profile: {
        receipt: { ids: [working], defaultId: null },
        payment_slip: { ids: [working], defaultId: working },
      },
    };
    const row = async (id: string) =>
      (await target.db.select().from(printers).where(eq(printers.id, id)))[0];
    expect(await row(off)).toMatchObject({ active: false, deletedAt: expect.any(String) });
    expect(await row(working)).toMatchObject({ active: true, deletedAt: null });
    expect(await now()).toEqual(onlyWorking);

    expect(await withTransaction(target.db, (tx) => createPrinter(tx, offAt))).toEqual({
      id: off,
      outcome: "restored",
    });
    expect(await row(off)).toMatchObject({
      name: "Pass",
      paperWidth: "58mm",
      resolution: "203dpi",
      active: true,
      deletedAt: null,
    });
    expect(await now()).toEqual(onlyWorking);
  });

  it("leaves its place as a profile's default to a practice box's demo printer", async () => {
    const { working, now } = await importedChoices();
    const demo = await configureDemoPrinter(target.db, true);
    expect((await now()).profile).toMatchObject({
      receipt: { ids: [working, demo!.printerId], defaultId: demo!.printerId },
      payment_slip: { defaultId: working },
    });
  });
});

describe("a choice whose row stayed behind", () => {
  it("clears a deleted printer from the venue's and the department's choices", async () => {
    await source.db
      .update(printers)
      .set({ deletedAt: "2026-12-01T00:00:00Z", active: false })
      .where(eq(printers.id, ofDepartment));
    await imported();
    expect(await read(target.db, VENUE_PRINTERS)).toEqual({
      receiptPrinterId: ofVenue,
      invoicePrinterId: null,
    });
    expect(await read(target.db, DEPARTMENT_PRINTERS)).toEqual({ receiptPrinterIds: {} });
  });

  it("clears a deleted department's choice and switches collection off with its zone", async () => {
    await save(DEPARTMENT_PRINTERS, {
      receiptPrinterIds: { [randomUUID()]: ofVenue, [department]: ofDepartment },
    });
    await save(COLLECTION_SETTINGS, collectingIn(randomUUID()));
    await imported();
    expect(await read(target.db, DEPARTMENT_PRINTERS)).toEqual({
      receiptPrinterIds: { [department]: ofDepartment },
    });
    expect(await read(target.db, COLLECTION_SETTINGS)).toMatchObject({
      [department]: {
        enabled: false,
        zoneId: null,
        limit: 9,
      },
    });
  });
});

const collectingIn = (zoneId: string) => ({
  [department]: { preparationMinutes: 20, intervalMinutes: 15, limit: 9, enabled: true, zoneId },
});
it.each<[string, string, () => object]>([
  ["venue_printers", "no row", () => ({ receiptPrinterId: randomUUID(), invoicePrinterId: null })],
  [
    "venue_printers",
    "a department",
    () => ({ receiptPrinterId: null, invoicePrinterId: department }),
  ],
  ["department_printers", "no row", () => ({ receiptPrinterIds: { [department]: randomUUID() } })],
  [
    "department_printers",
    "a printer as its department",
    () => ({ receiptPrinterIds: { [ofVenue]: ofVenue } }),
  ],
  ["collection", "no row", () => collectingIn(randomUUID())],
  ["collection", "a printer", () => collectingIn(ofVenue)],
])("refuses an altered file whose %s names %s", async (key, _what, doc) => {
  const bundle = await practice.exported();
  bundle.settings[key] = { version: 1, doc: doc() };
  expect(() => validateConfigurationBundle(bundle, ALL_MODULES, bundle.modules)).toThrow(
    expect.objectContaining({
      code: "setup.request_invalid",
      params: { field: `settings.${key}` },
    }),
  );
});

describe("the bank account", () => {
  it("stays behind for another tax ID, while the rest comes", async () => {
    const bundle = await practice.exported();
    await setUpImporting(target, practice.importInto(bundle), {
      ...practiceRequest(),
      taxId: "A58818501",
    });
    expect((await read(target.db, VENUE_SETTINGS)).bankAccount).toBeNull();
    expect((await read(target.db, VENUE_PRINTERS)).receiptPrinterId).toBe(ofVenue);
  });

  it("stays behind for the same number in another country", async () => {
    await imported((bundle) => {
      bundle.venue = { ...bundle.venue, country: "GB", timeZone: "Europe/London" };
    });
    expect((await read(target.db, VENUE_SETTINGS)).bankAccount).toBeNull();
  });
});
