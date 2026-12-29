import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  CORE_CHANGE_SOURCES,
  departments,
  deviceProfiles,
  type StoredPrinterLists,
  devices,
  drawerOpens,
  installChangeFeed,
  invoiceDeliveries,
  invoiceSeries,
  kitchenPrintJobs,
  kitchenStations,
  printers,
  printJobs,
  readSettings,
  receiptReprints,
  removeChangeFeed,
  saveSettings,
  subscribeToChanges,
  withTransaction,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  readPrinterHoldsForTest,
  holdPrinterForTest,
  seedDevice,
  seedDeviceProfiles,
  seedNode,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
  attachStationPrinterForTest,
} from "@waitron/db/testing/seed.js";
import { MAX_DELIVERY_ATTEMPTS, PRINTER_DELETED, createPrinter } from "@waitron/printing";
import { recordSale } from "@waitron/core";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import type { TrustedClock } from "@waitron/fiscal";
import {
  jobOrigin,
  nodeId as brandNodeId,
  seriesId,
  type DeleteImpact,
  type ResourceIdentity,
} from "@waitron/shared";
import { ALL_MODULES } from "./modules.js";
import { venueModuleConfig } from "./provision.js";
import { resolveDevicePrinterId } from "@waitron/layouts";
import { deletePrinter, readPrinterDeleteImpact } from "./printer-delete.js";
import { deleteDevice } from "./device-delete.js";
import { VENUE_PRINTERS } from "./venue-printers.js";
import { DEPARTMENT_PRINTERS } from "./department-printers.js";
import type { TradingContext } from "./trading-context.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const NOW = new Date("2026-10-10T10:00:00.000Z");
const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-10-07T12:00:00.000Z"),
    offsetMinutes: 0,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("Unused anchor");
  },
  currentAnchor: () => null,
};

type Rows = Record<string, unknown>[];
type Snapshot = Record<string, Rows>;

/** Every table's rows, each table's rows in a fixed order, so two snapshots compare by value. */
async function snapshot(): Promise<Snapshot> {
  const tables = await suite.db.execute<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`,
  );
  const out: Snapshot = {};
  for (const { name } of tables.rows) {
    const rows = (await suite.db.execute(sql`select * from ${sql.identifier(name)}`)).rows as Rows;
    out[name] = rows
      .map((row) => ({ key: JSON.stringify(row), row }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ row }) => row);
  }
  return out;
}

const MAY_BE_OUT = { reprint_document: '{"mayHavePrinted":true}' };
/**
 * What deleting `printerId` must leave, written from the spec rather than from the writer: the row
 * kept and switched off, its live jobs ended, their receipts ended, its choices cleared and its
 * links and holder gone. Every other row of every table is left as it was.
 */
function afterDelete(
  before: Snapshot,
  printerId: string,
  liveJobIds: string[],
  now: Date,
): Snapshot {
  const printerJobIds = new Set(
    before.print_jobs!.filter((row) => row.printer_id === printerId).map((row) => row.id),
  );
  const resort = (rows: Rows): Rows =>
    rows
      .map((row) => ({ key: JSON.stringify(row), row }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ row }) => row);
  return {
    ...before,
    printers: resort(
      before.printers!.map((row) =>
        row.id === printerId
          ? {
              ...row,
              active: 0,
              deleted_at: now.toISOString(),
              held_by_device_id: null,
              held_at: null,
            }
          : row,
      ),
    ),
    print_jobs: resort(
      before.print_jobs!.map((row) =>
        liveJobIds.includes(row.id as string)
          ? {
              ...row,
              status: "failed",
              attempts: MAX_DELIVERY_ATTEMPTS,
              last_error: PRINTER_DELETED,
              ...(row.status === "printing" && row.receipt_copy === 0 && MAY_BE_OUT),
            }
          : row,
      ),
    ),
    invoice_deliveries: resort(
      before.invoice_deliveries!.map((row) =>
        row.medium === "receipt" &&
        printerJobIds.has(row.print_job_id) &&
        (row.status === "queued" || row.status === "sending")
          ? {
              ...row,
              status: row.status === "sending" ? "unknown" : "failed",
              failure_code: "transport_failed",
              expired_at: row.status === "sending" ? now.toISOString() : row.expired_at,
            }
          : row,
      ),
    ),
    devices: resort(
      before.devices!.map((row) => ({
        ...row,
        receipt_printer_id: row.receipt_printer_id === printerId ? null : row.receipt_printer_id,
        payment_slip_printer_id:
          row.payment_slip_printer_id === printerId ? null : row.payment_slip_printer_id,
        cash_drawer_printer_id:
          row.cash_drawer_printer_id === printerId ? null : row.cash_drawer_printer_id,
        invoice_printer_id: row.invoice_printer_id === printerId ? null : row.invoice_printer_id,
      })),
    ),
    device_profiles: resort(
      before.device_profiles!.map((row) => {
        const roles = JSON.parse(String(row.printer_lists)) as StoredPrinterLists;
        const remaining = Object.fromEntries(
          Object.entries(roles).map(([role, list]) => [
            role,
            {
              ids: list.ids.filter((id) => id !== printerId),
              defaultId: list.defaultId === printerId ? null : list.defaultId,
            },
          ]),
        );
        return { ...row, printer_lists: JSON.stringify(remaining) };
      }),
    ),
    kitchen_stations: resort(
      before.kitchen_stations!.map((row) => ({
        ...row,
        printer_ids: JSON.stringify(
          (JSON.parse(row.printer_ids as string) as string[]).filter((id) => id !== printerId),
        ),
      })),
    ),
  };
}

async function newSale(): Promise<string> {
  const [series] = await suite.db.select().from(invoiceSeries);
  const modules = enabledModules(
    ALL_MODULES,
    venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat"),
  );
  const backend = fiscalSlot(modules, null).makeBackend({
    db: suite.db,
    clock,
    environment: "preproduction",
  });
  const sale = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: jobOrigin("operator_script"),
      nodeId: brandNodeId(series!.nodeId),
      seriesId: seriesId(series!.id),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "1.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Coffee" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "0",
          lineTotal: "1.00",
        },
      ],
      clock,
      settlement: { kind: "deferred" },
    }),
  );
  return sale.saleId;
}

/**
 * Printer P ("Counter printer", portable, with a drawer) and its every kind of link; printer Q the
 * control beside it in each; Z with nothing; D switched off with one waiting job.
 */
async function seedVenueWithPrinters() {
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
  const nodeId = await seedNode(suite.db);
  await suite.db.insert(invoiceSeries).values({ nodeId, code: "F", purpose: "standard" });
  const cfg = {};

  const printer = async (values: {
    name: string;
    portable?: boolean;
    hasCashDrawer?: boolean;
    active?: boolean;
  }) =>
    (
      await suite.db
        .insert(printers)
        .values({
          name: values.name,
          transport: "network_tcp",
          host: `${values.name.toLowerCase().replaceAll(" ", "-")}.test`,
          portable: values.portable ?? false,
          hasCashDrawer: values.hasCashDrawer ?? false,
          active: values.active ?? true,
        })
        .returning({ id: printers.id })
    )[0]!.id;
  const P = await printer({ name: "Counter printer", hasCashDrawer: true });
  const Q = await printer({ name: "Kitchen printer", hasCashDrawer: true });
  const Z = await printer({ name: "Spare printer" });
  const D = await printer({ name: "Old printer", active: false });

  const profile = async (name: string) =>
    (await seedDeviceProfiles(suite.db, { name, formFactor: "pos" }))[0]!.id;
  const waiters = await profile("Waiters");
  const bar = await profile("Bar");
  await setPrinterListsForTest(suite.db, waiters, {
    receipt: { ids: [P, Q], defaultId: P },
    payment_slip: { ids: [P], defaultId: P },
    cash_drawer: { ids: [P, Q], defaultId: P },
  });
  await setPrinterListsForTest(suite.db, bar, {
    receipt: { ids: [Q], defaultId: Q },
    payment_slip: { ids: [Q, P], defaultId: Q },
    cash_drawer: { ids: [Q], defaultId: Q },
    invoice: { ids: [P], defaultId: P },
  });

  const device = async (values: {
    label: string;
    profileId: string;
    active?: boolean;
    receipt?: string;
    slip?: string;
    drawer?: string;
    invoice?: string;
  }) => {
    const { deviceId } = await seedDevice(suite.db, {
      label: values.label,
      profileId: values.profileId,
    });
    await suite.db
      .update(devices)
      .set({
        active: values.active ?? true,
        receiptPrinterId: values.receipt ?? null,
        paymentSlipPrinterId: values.slip ?? null,
        cashDrawerPrinterId: values.drawer ?? null,
        invoicePrinterId: values.invoice ?? null,
      })
      .where(eq(devices.id, deviceId));
    return deviceId;
  };
  const anna = await device({
    label: "Handheld Ann",
    profileId: waiters,
    receipt: P,
    slip: P,
    drawer: P,
  });
  const oldHandheld = await device({
    label: "Old handheld",
    profileId: waiters,
    active: false,
    receipt: P,
    drawer: Q,
  });
  const barTill = await device({ label: "Bar till", profileId: waiters });
  const barTill2 = await device({ label: "Bar till 2", profileId: bar, slip: P });
  const barTill3 = await device({ label: "Bar till 3", profileId: bar, invoice: P });
  await suite.db
    .update(printers)
    .set({ portable: true, hasCashDrawer: false })
    .where(inArray(printers.id, [P, Q]));
  await holdPrinterForTest(suite.db, P, anna);
  await holdPrinterForTest(suite.db, Q, barTill2);

  const [grill] = await suite.db
    .insert(kitchenStations)
    .values({ name: "Grill" })
    .returning({ id: kitchenStations.id });
  const [drinks] = await suite.db
    .insert(kitchenStations)
    .values({ name: "Drinks" })
    .returning({ id: kitchenStations.id });
  await attachStationPrinterForTest(suite.db, grill!.id, P);
  await attachStationPrinterForTest(suite.db, drinks!.id, Q);

  const sales = [] as string[];
  for (let i = 0; i < 5; i++) sales.push(await newSale());

  const job = async (
    printerId: string,
    values: Partial<typeof printJobs.$inferInsert> = {},
  ): Promise<string> =>
    (
      await suite.db
        .insert(printJobs)
        .values({ printerId, payload: new Uint8Array([27, 64]), ...values })
        .returning({ id: printJobs.id })
    )[0]!.id;
  const queued = await job(P, { saleId: sales[0], receiptCopy: false });
  const printing = await job(P, {
    status: "printing",
    attempts: 1,
    claimedAt: "2026-10-10T09:59:00.000Z",
    saleId: sales[1],
    receiptCopy: false,
  });
  const retryable = await job(P, { status: "failed", attempts: 1, lastError: "transport_failed" });
  const exhausted = await job(P, {
    status: "failed",
    attempts: MAX_DELIVERY_ATTEMPTS,
    lastError: "transport_failed",
  });
  const doneWithReceipt = await job(P, {
    status: "done",
    attempts: 1,
    deliveredAt: "2026-10-10T09:00:00.000Z",
    saleId: sales[2],
    receiptCopy: false,
  });
  const reprinted = await job(P, {
    status: "done",
    attempts: 1,
    saleId: sales[0],
    receiptCopy: true,
  });
  const drawer = await job(P, { kind: "drawer" });
  const qJob = await job(Q, { saleId: sales[3], receiptCopy: false });
  const dJob = await job(D);
  await seedPerson(suite.db, { id: "staff-one", displayName: "Staff operator" });
  await seedPerson(suite.db, { id: "manager-one", displayName: "Manager" });

  const delivery = (saleId: string, printJobId: string, status: "queued" | "sending") => ({
    saleId,
    printJobId,
    requestKey: randomUUID(),
    medium: "receipt" as const,
    designation: "original" as const,
    status,
    generation: 1,
    ...(status === "sending"
      ? { claimedBy: "server-one", claimedAt: "2026-10-10T09:59:00.000Z", attempts: 1 }
      : {}),
  });
  await suite.db
    .insert(invoiceDeliveries)
    .values([
      delivery(sales[0]!, queued, "queued"),
      delivery(sales[1]!, printing, "sending"),
      delivery(sales[2]!, doneWithReceipt, "queued"),
      delivery(sales[3]!, qJob, "queued"),
    ]);
  await suite.db
    .insert(receiptReprints)
    .values({ saleId: sales[0]!, printJobId: reprinted, personId: "staff-one" });
  await suite.db.insert(drawerOpens).values({
    printerId: P,
    personId: "manager-one",
    authorizedBy: "manager-one",
    reason: "calibration",
  });
  const order = await seedWorkingOrder(suite.db, { source: "dashboard", orderNumber: 1 });
  await suite.db.insert(kitchenPrintJobs).values({
    printJobId: exhausted,
    workingOrderId: order!.id,
    stationId: grill!.id,
    reprint: false,
  });

  return {
    cfg,
    P,
    Q,
    Z,
    D,
    waiters,
    bar,
    anna,
    oldHandheld,
    barTill,
    barTill2,
    barTill3,
    grill: grill!.id,
    jobs: {
      queued,
      printing,
      retryable,
      exhausted,
      doneWithReceipt,
      reprinted,
      drawer,
      qJob,
      dJob,
    },
  };
}

type Venue = Awaited<ReturnType<typeof seedVenueWithPrinters>>;

function expectedImpactOfP(v: Venue): DeleteImpact {
  return {
    target: { id: v.P, name: "Counter printer" },
    refusals: [],
    ends: [
      { key: "print_jobs", count: 4, targets: [] },
      { key: "invoice_receipts", count: 3, targets: [] },
      { key: "portable_holder", count: 1, targets: [{ id: v.anna, name: "Handheld Ann" }] },
    ],
    removes: [
      {
        key: "device_receipt",
        count: 2,
        targets: [
          { id: v.anna, name: "Handheld Ann" },
          { id: v.oldHandheld, name: "Old handheld", deleted: true },
        ],
      },
      {
        key: "device_payment_slip",
        count: 2,
        targets: [
          { id: v.barTill2, name: "Bar till 2" },
          { id: v.anna, name: "Handheld Ann" },
        ],
      },
      { key: "device_cash_drawer", count: 1, targets: [{ id: v.anna, name: "Handheld Ann" }] },
      { key: "device_invoice", count: 1, targets: [{ id: v.barTill3, name: "Bar till 3" }] },
      { key: "profile_receipt", count: 1, targets: [{ id: v.waiters, name: "Waiters" }] },
      {
        key: "profile_payment_slip",
        count: 2,
        targets: [
          { id: v.bar, name: "Bar" },
          { id: v.waiters, name: "Waiters" },
        ],
      },
      { key: "profile_cash_drawer", count: 1, targets: [{ id: v.waiters, name: "Waiters" }] },
      { key: "profile_invoice", count: 1, targets: [{ id: v.bar, name: "Bar" }] },
      { key: "profile_receipt_default", count: 1, targets: [{ id: v.waiters, name: "Waiters" }] },
      {
        key: "profile_payment_slip_default",
        count: 1,
        targets: [{ id: v.waiters, name: "Waiters" }],
      },
      {
        key: "profile_cash_drawer_default",
        count: 1,
        targets: [{ id: v.waiters, name: "Waiters" }],
      },
      { key: "profile_invoice_default", count: 1, targets: [{ id: v.bar, name: "Bar" }] },
      // Bar till and Old handheld inherit P for receipts and slips too, but P is portable and Ann
      // holds it, so it serves neither of them there; a drawer is never held.
      {
        key: "device_cash_drawer_default",
        count: 1,
        targets: [{ id: v.barTill, name: "Bar till" }],
      },
      {
        key: "device_invoice_default",
        count: 1,
        targets: [{ id: v.barTill2, name: "Bar till 2" }],
      },
      { key: "station_printers", count: 1, targets: [{ id: v.grill, name: "Grill" }] },
    ],
  };
}

const LIVE = (v: Venue) => [v.jobs.queued, v.jobs.printing, v.jobs.retryable, v.jobs.drawer];

describe("the printer delete impact", () => {
  it("names every job, receipt, holder, device, profile, default and station the delete touches, and writes nothing", async () => {
    const v = await seedVenueWithPrinters();
    const before = await snapshot();

    const impact = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.P));

    expect(impact).toEqual(expectedImpactOfP(v));
    expect(await snapshot()).toEqual(before);
  });

  it("marks a deleted device whose retained printer choice will be cleared", async () => {
    const v = await seedVenueWithPrinters();
    const [series] = await suite.db.select().from(invoiceSeries);
    await withTransaction(suite.db, (tx) =>
      deleteDevice(
        tx,
        {
          nodeId: brandNodeId(series!.nodeId),
          locale: "es-ES",
          simplifiedInvoiceLimit: null,
        },
        v.anna,
      ),
    );
    const impact = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.P));
    expect(impact.removes.find((item) => item.key === "device_cash_drawer")).toEqual({
      key: "device_cash_drawer",
      count: 1,
      targets: [{ id: v.anna, name: "Handheld Ann", deleted: true }],
    });
  });

  it("names a device under an inherited default only where that default serves it: a portable one only for its holder", async () => {
    const v = await seedVenueWithPrinters();
    // Ann keeps holding P and goes back to Use default for receipts and slips.
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: null, paymentSlipPrinterId: null })
      .where(eq(devices.id, v.anna));

    const impact = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.P));

    expect(impact.removes.filter((item) => item.key.startsWith("device_"))).toEqual([
      {
        key: "device_receipt",
        count: 1,
        targets: [{ id: v.oldHandheld, name: "Old handheld", deleted: true }],
      },
      { key: "device_payment_slip", count: 1, targets: [{ id: v.barTill2, name: "Bar till 2" }] },
      { key: "device_cash_drawer", count: 1, targets: [{ id: v.anna, name: "Handheld Ann" }] },
      { key: "device_invoice", count: 1, targets: [{ id: v.barTill3, name: "Bar till 3" }] },
      { key: "device_receipt_default", count: 1, targets: [{ id: v.anna, name: "Handheld Ann" }] },
      {
        key: "device_payment_slip_default",
        count: 1,
        targets: [{ id: v.anna, name: "Handheld Ann" }],
      },
      {
        key: "device_cash_drawer_default",
        count: 1,
        targets: [{ id: v.barTill, name: "Bar till" }],
      },
      {
        key: "device_invoice_default",
        count: 1,
        targets: [{ id: v.barTill2, name: "Bar till 2" }],
      },
    ]);
  });

  it("answers an empty impact for a printer nothing refers to, and for a switched-off one only its own work", async () => {
    const v = await seedVenueWithPrinters();

    expect(await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.Z))).toEqual({
      target: { id: v.Z, name: "Spare printer" },
      refusals: [],
      ends: [],
      removes: [],
    });
    expect(await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.D))).toEqual({
      target: { id: v.D, name: "Old printer" },
      refusals: [],
      ends: [{ key: "print_jobs", count: 1, targets: [] }],
      removes: [],
    });
  });

  it("lists each item's targets in label order: numbers by value, letters ignoring case", async () => {
    const v = await seedVenueWithPrinters();
    for (const label of ["Till 10", "till 3", "Till 2"]) {
      const { deviceId } = await seedDevice(suite.db, { label, profileId: v.bar });
      await suite.db.update(devices).set({ receiptPrinterId: v.Z }).where(eq(devices.id, deviceId));
    }

    const impact = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.Z));

    expect(impact.removes.map((item) => item.targets.map((target) => target.name))).toEqual([
      ["Till 2", "till 3", "Till 10"],
    ]);
  });

  it("answers printer.not_found for a deleted or unknown printer", async () => {
    const v = await seedVenueWithPrinters();
    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.Z, NOW));

    for (const id of [v.Z, randomUUID()]) {
      await expect(
        withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, id)),
      ).rejects.toMatchObject({ code: "printer.not_found", params: { id } });
    }
  });

  it("omits hidden devices inheriting the printer as their profile default", async () => {
    const v = await seedVenueWithPrinters();
    const [series] = await suite.db.select().from(invoiceSeries);
    const tillCfg: TradingContext = {
      nodeId: brandNodeId(series!.nodeId),
      locale: "es-ES",
      simplifiedInvoiceLimit: null,
    };
    const [deli] = await seedDeviceProfiles(suite.db, { name: "Deli", formFactor: "pos" });
    await setPrinterListsForTest(suite.db, deli!.id, {
      receipt: { ids: [v.Z], defaultId: v.Z },
    });
    const deliDevice = async (label: string) => {
      const { deviceId } = await seedDevice(suite.db, { label, profileId: deli!.id });
      await suite.db.update(devices).set({ active: false }).where(eq(devices.id, deviceId));
      return deviceId;
    };
    const gone = await deliDevice("Deli till");
    const spare = await deliDevice("Deli spare");
    await suite.db.update(devices).set({ active: true }).where(eq(devices.id, gone));
    await withTransaction(suite.db, (tx) => deleteDevice(tx, tillCfg, gone));

    const impact = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.Z));

    expect(impact.removes.find((item) => item.key === "device_receipt_default")).toBeUndefined();
    expect((await suite.db.select().from(devices).where(eq(devices.id, spare)))[0]!.active).toBe(
      false,
    );
    const goneRow = async () =>
      (await suite.db.execute(sql`select * from devices where id = ${gone}`)).rows;
    const kept = await goneRow();
    expect(kept).toHaveLength(1);
    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.Z, NOW));
    expect(await goneRow()).toEqual(kept);
  });
});

describe("deleting a printer", () => {
  it("returns the impact it read and leaves exactly what the spec says, every other row as it was", async () => {
    const v = await seedVenueWithPrinters();
    const before = await snapshot();
    const read = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.P));

    const done = await withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW));

    expect(done).toEqual(read);
    expect(await snapshot()).toEqual(afterDelete(before, v.P, LIVE(v), NOW));
  });

  it("keeps every cleared choice and link empty after Add, including an inactive device's, without promoting a default", async () => {
    const v = await seedVenueWithPrinters();

    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW));
    const restored = await withTransaction(suite.db, (tx) =>
      createPrinter(tx, {
        name: "Scanned printer",
        transport: "network_tcp",
        host: "counter-printer.test",
      }),
    );
    expect(restored.id).toBe(v.P);

    const choices = await suite.db
      .select({
        id: devices.id,
        receipt: devices.receiptPrinterId,
        slip: devices.paymentSlipPrinterId,
        drawer: devices.cashDrawerPrinterId,
      })
      .from(devices);
    expect(choices).toEqual(
      expect.arrayContaining([
        { id: v.anna, receipt: null, slip: null, drawer: null },
        { id: v.oldHandheld, receipt: null, slip: null, drawer: v.Q },
        { id: v.barTill, receipt: null, slip: null, drawer: null },
        { id: v.barTill2, receipt: null, slip: null, drawer: null },
      ]),
    );
    const [waiters] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, v.waiters));
    expect(waiters!.lists).toEqual({
      receipt: { ids: [v.Q], defaultId: null },
      payment_slip: { ids: [], defaultId: null },
      cash_drawer: { ids: [v.Q], defaultId: null },
    });
    expect(await readPrinterHoldsForTest(suite.db)).toEqual([
      expect.objectContaining({ printerId: v.Q, deviceId: v.barTill2 }),
    ]);
  });

  it("recomputes inside the delete: work and settings added after the read are ended and removed, and a job finished meanwhile stays finished", async () => {
    const v = await seedVenueWithPrinters();
    const read = await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.P));
    expect(read).toEqual(expectedImpactOfP(v));

    // Between the read and the delete: an agent finishes one job, two more are queued, the holder
    // changes, and a device, a profile and a station take the printer.
    await suite.db
      .update(printJobs)
      .set({ status: "done", deliveredAt: "2026-10-10T09:59:30.000Z" })
      .where(eq(printJobs.id, v.jobs.queued));
    const added = [] as string[];
    for (let i = 0; i < 2; i++) {
      const [row] = await suite.db
        .insert(printJobs)
        .values({ printerId: v.P, payload: new Uint8Array([1]) })
        .returning({ id: printJobs.id });
      added.push(row!.id);
    }
    await suite.db.update(printers).set({ heldByDeviceId: v.barTill }).where(eq(printers.id, v.P));
    await suite.db
      .update(devices)
      .set({ cashDrawerPrinterId: v.P })
      .where(eq(devices.id, v.barTill2));
    await setPrinterListsForTest(suite.db, v.bar, {
      receipt: { ids: [v.Q, v.P], defaultId: v.Q },
    });
    const [drinks] = await suite.db
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(eq(kitchenStations.name, "Drinks"));
    await attachStationPrinterForTest(suite.db, drinks!.id, v.P);
    const before = await snapshot();

    const done = await withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW));

    const expected = expectedImpactOfP(v);
    const item = (list: DeleteImpact["ends"], key: string) => list.find((i) => i.key === key)!;
    item(expected.ends, "print_jobs").count = 5;
    item(expected.ends, "portable_holder").targets = [{ id: v.barTill, name: "Bar till" }];
    item(expected.removes, "device_cash_drawer").count = 2;
    item(expected.removes, "device_cash_drawer").targets = [
      { id: v.barTill2, name: "Bar till 2" },
      { id: v.anna, name: "Handheld Ann" },
    ];
    item(expected.removes, "profile_receipt").count = 2;
    item(expected.removes, "profile_receipt").targets = [
      { id: v.bar, name: "Bar" },
      { id: v.waiters, name: "Waiters" },
    ];
    item(expected.removes, "station_printers").count = 2;
    item(expected.removes, "station_printers").targets = [
      { id: drinks!.id, name: "Drinks" },
      { id: v.grill, name: "Grill" },
    ];
    // Bar till now holds P, so the receipt and slip defaults it inherits resolve to P.
    expected.removes.splice(
      expected.removes.findIndex((i) => i.key === "device_cash_drawer_default"),
      0,
      { key: "device_receipt_default", count: 1, targets: [{ id: v.barTill, name: "Bar till" }] },
      {
        key: "device_payment_slip_default",
        count: 1,
        targets: [{ id: v.barTill, name: "Bar till" }],
      },
    );
    expect(done).toEqual(expected);
    const live = [v.jobs.printing, v.jobs.retryable, v.jobs.drawer, ...added];
    expect(await snapshot()).toEqual(afterDelete(before, v.P, live, NOW));
    const [finished] = await suite.db
      .select({ status: printJobs.status, lastError: printJobs.lastError })
      .from(printJobs)
      .where(eq(printJobs.id, v.jobs.queued));
    expect(finished).toEqual({ status: "done", lastError: null });
  });

  it("leaves a device on the profile's deleted cash-drawer default with no drawer, not the other listed one", async () => {
    const v = await seedVenueWithPrinters();
    const drawerOf = (deviceId: string) =>
      withTransaction(suite.db, (tx) => resolveDevicePrinterId(tx, deviceId, "cash_drawer"));
    expect(await drawerOf(v.barTill)).toBe(v.P);

    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW));

    expect(await drawerOf(v.barTill)).toBeNull();
    const [waiters] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, v.waiters));
    expect(waiters!.lists.cash_drawer).toEqual({ ids: [v.Q], defaultId: null });
  });

  it("deletes a printer nothing refers to and a switched-off one", async () => {
    const v = await seedVenueWithPrinters();
    const before = await snapshot();

    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.Z, NOW));
    const afterZ = afterDelete(before, v.Z, [], NOW);
    expect(await snapshot()).toEqual(afterZ);

    const later = new Date("2026-10-10T11:00:00.000Z");
    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.D, later));
    expect(await snapshot()).toEqual(afterDelete(afterZ, v.D, [v.jobs.dJob], later));
  });

  it("refuses receipt-printer impact and deletion for an office printer", async () => {
    const office = await withTransaction(suite.db, insertA4Printer);
    const before = await snapshot();
    await expect(
      withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, office)),
    ).rejects.toMatchObject({ code: "printer.not_found", params: { id: office } });
    await expect(
      withTransaction(suite.db, (tx) => deletePrinter(tx, office, NOW)),
    ).rejects.toMatchObject({ code: "printer.not_found", params: { id: office } });
    expect(await snapshot()).toEqual(before);
  });

  it("lists and clears the venue's receipt and invoice choices naming it, keeping another printer's", async () => {
    const v = await seedVenueWithPrinters();
    const choose = (doc: { receiptPrinterId: string | null; invoicePrinterId: string | null }) =>
      withTransaction(suite.db, async (tx) =>
        saveSettings(tx, VENUE_PRINTERS, {
          doc,
          expectedRevision: (await readSettings(tx, VENUE_PRINTERS)).revision,
          personId: null,
        }),
      );
    const venueItem = { key: "venue_printers", count: 1, targets: [] };
    await choose({ receiptPrinterId: v.Z, invoicePrinterId: v.Z });

    expect(
      (await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.Z))).removes,
    ).toEqual([venueItem]);
    expect((await withTransaction(suite.db, (tx) => deletePrinter(tx, v.Z, NOW))).removes).toEqual([
      venueItem,
    ]);
    expect((await withTransaction(suite.db, (tx) => readSettings(tx, VENUE_PRINTERS))).doc).toEqual(
      { receiptPrinterId: null, invoicePrinterId: null },
    );

    await choose({ receiptPrinterId: v.P, invoicePrinterId: v.D });
    const impact = await withTransaction(suite.db, (tx) => deletePrinter(tx, v.D, NOW));
    expect(impact.removes).toContainEqual(venueItem);
    expect((await withTransaction(suite.db, (tx) => readSettings(tx, VENUE_PRINTERS))).doc).toEqual(
      { receiptPrinterId: v.P, invoicePrinterId: null },
    );
  });

  it("names and clears every department choosing it, keeping another printer's", async () => {
    const v = await seedVenueWithPrinters();
    const [terrace, garden, bar] = await suite.db
      .insert(departments)
      .values(["Terrace", "Garden", "Bar"].map((name) => ({ name, tradingName: name })))
      .returning({ id: departments.id, name: departments.name });
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, DEPARTMENT_PRINTERS, {
        doc: { receiptPrinterIds: { [terrace!.id]: v.Z, [garden!.id]: v.Z, [bar!.id]: v.P } },
        expectedRevision: 0,
        personId: null,
      }),
    );
    const removes = [{ key: "department_printers", count: 2, targets: [garden, terrace] }];
    expect(
      (await withTransaction(suite.db, (tx) => readPrinterDeleteImpact(tx, v.Z))).removes,
    ).toEqual(removes);
    expect((await withTransaction(suite.db, (tx) => deletePrinter(tx, v.Z, NOW))).removes).toEqual(
      removes,
    );
    expect(
      (await withTransaction(suite.db, (tx) => readSettings(tx, DEPARTMENT_PRINTERS))).doc,
    ).toEqual({ receiptPrinterIds: { [bar!.id]: v.P } });
  });

  it("answers printer.not_found to a second delete and writes nothing", async () => {
    const v = await seedVenueWithPrinters();
    await withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW));
    const before = await snapshot();

    for (const id of [v.P, randomUUID()]) {
      await expect(
        withTransaction(suite.db, (tx) => deletePrinter(tx, id, new Date())),
      ).rejects.toMatchObject({ code: "printer.not_found", params: { id } });
    }
    expect(await snapshot()).toEqual(before);
  });

  it("rolls back every ending and removal when the final write is refused, and publishes no change", async () => {
    const v = await seedVenueWithPrinters();
    await installChangeFeed(suite.db, CORE_CHANGE_SOURCES);
    const heard: ResourceIdentity[] = [];
    const unsubscribe = subscribeToChanges((change) => heard.push(...change.resources));
    // The reset between cases does not remove the feed's triggers, so this case does.
    try {
      if (!/^[0-9a-f-]{36}$/.test(v.P)) throw new Error(`unexpected printer id ${v.P}`);
      const before = await snapshot();
      // Trigger bodies take no bound value; the id is checked to be a plain uuid above.
      await suite.db.execute(
        sql.raw(`create trigger test_delete_failure before update on printers
          when old.id = '${v.P}' and new.deleted_at is not null
          begin select raise(abort, 'test_delete_failure'); end`),
      );
      try {
        await expect(
          withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW)),
        ).rejects.toThrow(/test_delete_failure/);
        expect(await snapshot()).toEqual(before);
        expect(heard).toEqual([]);
      } finally {
        await suite.db.execute(sql`drop trigger test_delete_failure`);
      }

      // Control: the same subscription hears the delete once the trigger is gone.
      await withTransaction(suite.db, (tx) => deletePrinter(tx, v.P, NOW));
      expect(heard).toContainEqual(expect.objectContaining({ type: "printers", id: v.P }));
    } finally {
      unsubscribe();
      await removeChangeFeed(suite.db);
      await suite.db.execute(sql`delete from change_log`);
    }
  });
});
