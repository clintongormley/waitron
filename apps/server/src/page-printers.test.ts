import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  deviceProfiles,
  devices,
  invoiceDeliveries,
  invoiceSeries,
  printAgents,
  printJobs,
  printers,
  readSettings,
  saveSettings,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedDevice,
  seedDeviceProfiles,
  seedNode,
  seedPerson,
  seedTaxpayer,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import { enqueueA4PrintJob } from "@waitron/printing";
import { recordSale } from "@waitron/core";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import type { TrustedClock } from "@waitron/fiscal";
import type { OfficePrinterReport } from "@waitron/print-agent";
import { jobOrigin, seriesId } from "@waitron/shared";
import { ALL_MODULES } from "./modules.js";
import { venueModuleConfig } from "./provision.js";
import { dateA4Job } from "./testing/a4-print-job.js";
import { VENUE_PRINTERS } from "./venue-printers.js";
import {
  claimInvoiceDelivery,
  reportInvoiceDelivery,
  reserveInvoiceDelivery,
} from "./invoice-delivery.js";
import {
  deletePagePrinter,
  listPagePrinters,
  pagePrinterColumns,
  readPagePrinterDeleteImpact,
  registerPagePrinter,
  renamePagePrinter,
  type PagePrinterDiscovery,
} from "./page-printers.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const NOW = Date.parse("2026-10-12T10:00:00.000Z");
const closed = { now: NOW, discoveryEnd: 0 };
const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-10-12T09:00:00.000Z"),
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

const pdfReport: OfficePrinterReport = {
  port: 631,
  resourcePath: "/ipp/print",
  printable: true,
  documentFormat: "application/pdf",
  media: "iso_a4_210x297mm",
  resolutionDpi: 600,
  supportedFormats: ["application/pdf", "image/urf"],
};
const urfReport: OfficePrinterReport = {
  port: 631,
  resourcePath: "/ipp/print",
  printable: true,
  documentFormat: "image/urf",
  media: "na_letter_8.5x11in",
  resolutionDpi: 300,
  supportedFormats: ["image/urf"],
};

async function venue() {
  await seedPerson(suite.db, { id: "staff-one" });
  await seedTaxpayer(suite.db);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "Saved domicile" });
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
  const nodeId = await seedNode(suite.db);
  const agentOne = await agent("Back office agent");
  const agentTwo = await agent("Re-paired agent");
  return { nodeId, agentOne, agentTwo };
}

async function agent(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({ name, tokenHash: "scrypt$fixture" })
    .returning({ id: printAgents.id });
  return row!.id;
}

function entry(agentId: string, extra: Partial<PagePrinterDiscovery> = {}): PagePrinterDiscovery {
  return { agentId, host: "192.0.2.40", office: pdfReport, reportedAt: NOW - 1_000, ...extra };
}

function register(discovery: PagePrinterDiscovery | undefined, window = closed) {
  return withTransaction(suite.db, (tx) =>
    registerPagePrinter(tx, { name: "Back office", entry: discovery }, window),
  );
}

async function printerRows() {
  return suite.db
    .select(pagePrinterColumns)
    .from(printers)
    .where(eq(printers.kind, "a4"))
    .orderBy(printers.name, printers.id);
}

async function deliveryRows() {
  return suite.db.select().from(invoiceDeliveries).orderBy(invoiceDeliveries.createdAt);
}

/** A synthetic F1 written through the core, as part 1's delivery suites do. */
async function fullInvoice(nodeId: string): Promise<string> {
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: `F${randomUUID().slice(0, 8)}`, purpose: "full" })
    .returning();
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
      nodeId: nodeId as Parameters<typeof recordSale>[2]["nodeId"],
      seriesId: seriesId(series!.id),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "1.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "House coffee" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "0",
          lineTotal: "1.00",
        },
      ],
      clock,
      settlement: { kind: "deferred" },
      counterparty: { taxId: "12345678Z", legalName: "Saved customer", countryCode: "ES" },
      recipientAddress: "Saved address",
    }),
  );
  return sale.saleId;
}

async function reserveA4(saleId: string, pagePrinterId: string) {
  const delivery = await withTransaction(suite.db, (tx) =>
    reserveInvoiceDelivery(tx, saleId, {
      requestKey: randomUUID(),
      personId: "staff-one",
      medium: "a4",
      pagePrinterId,
    }),
  );
  const due = new Date(NOW - 10_000);
  await dateA4Job(suite.db, delivery.printJobId!, due);
  return { ...delivery, createdAt: due.toISOString() };
}

describe("registering a page printer from discovery", () => {
  it("adds a printer at the report's IPP queue with its capabilities and the reporting agent", async () => {
    const v = await venue();
    const result = await register(
      entry(v.agentOne, { office: { ...pdfReport, port: 8631, resourcePath: "/ipp/office" } }),
    );
    expect(result.outcome).toBe("created");
    expect(await printerRows()).toEqual([
      {
        id: result.id,
        name: "Back office",
        host: "192.0.2.40",
        port: 8631,
        resourcePath: "/ipp/office",
        documentFormat: "application/pdf",
        supportedFormats: ["application/pdf", "image/urf"],
        media: "iso_a4_210x297mm",
        resolutionDpi: 600,
        active: true,
        agentId: v.agentOne,
      },
    ]);
  });

  it("refuses a report that is not printable, or no report at all, and writes nothing", async () => {
    const v = await venue();
    await expect(
      register(
        entry(v.agentOne, {
          office: {
            port: 631,
            resourcePath: "/ipp/print",
            printable: false,
            reason: "unsupported_document_format",
            supportedFormats: ["application/postscript"],
          },
        }),
      ),
    ).rejects.toMatchObject({ code: "page_printer.not_printable" });
    await expect(register(entry(v.agentOne, { office: undefined }))).rejects.toMatchObject({
      code: "page_printer.not_printable",
    });
    expect(await printerRows()).toEqual([]);
  });

  it("refuses an absent or stale discovery entry and writes nothing", async () => {
    const v = await venue();
    await expect(register(undefined)).rejects.toMatchObject({
      code: "page_printer.not_found",
    });
    await expect(register(entry(v.agentOne, { reportedAt: NOW - 15_001 }))).rejects.toMatchObject({
      code: "page_printer.not_found",
    });
    // While a discovery window is open the list keeps an entry for 45 s, so registration does too.
    const open = { now: NOW, discoveryEnd: NOW + 60_000 };
    await expect(
      register(entry(v.agentOne, { reportedAt: NOW - 45_001 }), open),
    ).rejects.toMatchObject({ code: "page_printer.not_found" });
    expect(await printerRows()).toEqual([]);
  });

  it("accepts an entry exactly at the discovered list's bound, with and without a window open", async () => {
    const v = await venue();
    const first = await register(entry(v.agentOne, { reportedAt: NOW - 15_000 }));
    const second = await register(
      entry(v.agentOne, { host: "192.0.2.41", reportedAt: NOW - 45_000 }),
      { now: NOW, discoveryEnd: NOW + 60_000 },
    );
    expect((await printerRows()).map((row) => row.id).sort()).toEqual([first.id, second.id].sort());
  });

  it("adds a deleted printer again at the same address under its id with fresh capabilities and agent", async () => {
    const v = await venue();
    const { id } = await register(entry(v.agentOne));
    await withTransaction(suite.db, (tx) => deletePagePrinter(tx, id));
    const result = await register(entry(v.agentTwo, { office: urfReport }));
    expect(result).toEqual({ id, outcome: "enabled" });
    expect(await printerRows()).toEqual([
      expect.objectContaining({
        id,
        name: "Back office",
        active: true,
        documentFormat: "image/urf",
        supportedFormats: ["image/urf"],
        media: "na_letter_8.5x11in",
        resolutionDpi: 300,
        agentId: v.agentTwo,
      }),
    ]);
  });

  it("re-points an active printer to a new agent's fresh report, keeping its id and name", async () => {
    const v = await venue();
    const { id } = await register(entry(v.agentOne));
    const result = await withTransaction(suite.db, (tx) =>
      registerPagePrinter(
        tx,
        { name: "Another name", entry: entry(v.agentTwo, { office: urfReport }) },
        closed,
      ),
    );
    expect(result).toEqual({ id, outcome: "repointed" });
    expect(await printerRows()).toEqual([
      expect.objectContaining({
        id,
        name: "Back office",
        active: true,
        documentFormat: "image/urf",
        media: "na_letter_8.5x11in",
        resolutionDpi: 300,
        agentId: v.agentTwo,
      }),
    ]);
  });

  it("matches an existing printer's host without regard to case", async () => {
    const v = await venue();
    const { id } = await register(entry(v.agentOne, { host: "HP-Office.local" }));
    const result = await register(entry(v.agentTwo, { host: "hp-office.local" }));
    expect(result).toEqual({ id, outcome: "repointed" });
    expect(await printerRows()).toEqual([
      expect.objectContaining({ id, host: "HP-Office.local", agentId: v.agentTwo }),
    ]);
  });

  it("leaves an active printer untouched when the new agent's entry is stale or absent", async () => {
    const v = await venue();
    await register(entry(v.agentOne));
    const before = await printerRows();
    await expect(
      register(entry(v.agentTwo, { office: urfReport, reportedAt: NOW - 15_001 })),
    ).rejects.toMatchObject({ code: "page_printer.not_found" });
    await expect(register(undefined)).rejects.toMatchObject({
      code: "page_printer.not_found",
    });
    expect(await printerRows()).toEqual(before);
  });
});

describe("which queue and which agent a registration may name", () => {
  it("adds a printer for each IPP queue on one host: another path, or another port", async () => {
    const v = await venue();
    const first = await register(entry(v.agentOne));
    const otherPath = await register(
      entry(v.agentTwo, { office: { ...pdfReport, resourcePath: "/ipp/print2" } }),
    );
    const otherPort = await register(entry(v.agentTwo, { office: { ...pdfReport, port: 8631 } }));
    expect([first.outcome, otherPath.outcome, otherPort.outcome]).toEqual([
      "created",
      "created",
      "created",
    ]);
    expect(new Set([first.id, otherPath.id, otherPort.id]).size).toBe(3);
    expect((await printerRows()).find((row) => row.id === first.id)).toMatchObject({
      port: 631,
      resourcePath: "/ipp/print",
      agentId: v.agentOne,
    });
  });

  it("refuses an entry from a revoked agent, changing nothing", async () => {
    const v = await venue();
    const { id } = await register(entry(v.agentOne));
    await suite.db.update(printAgents).set({ active: false }).where(eq(printAgents.id, v.agentTwo));
    const before = await printerRows();
    // Re-pointing the existing printer, and adding one at a new address, are both refused.
    for (const host of ["192.0.2.40", "192.0.2.44"]) {
      await expect(register(entry(v.agentTwo, { host }))).rejects.toMatchObject({
        code: "page_printer.not_found",
      });
    }
    expect(await printerRows()).toEqual(before);
    await suite.db.update(printAgents).set({ active: true }).where(eq(printAgents.id, v.agentTwo));
    expect(await register(entry(v.agentTwo))).toEqual({ id, outcome: "repointed" });
  });
});

describe("listing and renaming page printers", () => {
  it("hides deleted page printers while keeping active printers and their recorded agent", async () => {
    const v = await venue();
    const office = await register(entry(v.agentOne));
    const upstairs = await register(entry(v.agentTwo, { host: "192.0.2.41" }));
    await withTransaction(suite.db, (tx) => deletePagePrinter(tx, upstairs.id));
    const unattached = randomUUID();
    await insertA4Printer(suite.db, {
      id: unattached,
      name: "Imported",
      host: "192.0.2.43",
      active: false,
    });
    await withTransaction(suite.db, (tx) => renamePagePrinter(tx, upstairs.id, "Upstairs"));
    const listed = await withTransaction(suite.db, (tx) => listPagePrinters(tx));
    expect(listed).toEqual([
      expect.objectContaining({
        id: office.id,
        name: "Back office",
        active: true,
        agentId: v.agentOne,
        agentName: "Back office agent",
      }),
    ]);
  });

  it("refuses to rename an unknown id", async () => {
    await venue();
    const before = await printerRows();
    await expect(
      withTransaction(suite.db, (tx) => renamePagePrinter(tx, randomUUID(), "Mine")),
    ).rejects.toMatchObject({ code: "page_printer.not_found" });
    expect(await printerRows()).toEqual(before);
  });
});

describe("deleting a page printer", () => {
  it.each([
    [true, undefined],
    [false, true],
  ])("reports and clears its choices (active device: %s)", async (active, deleted) => {
    const v = await venue();
    const office = await register(entry(v.agentOne));
    const other = await register(entry(v.agentOne, { host: "192.0.2.41" }));
    const [profile] = await seedDeviceProfiles(suite.db, { name: "Counter", formFactor: "pos" });
    const { deviceId } = await seedDevice(suite.db, {
      label: "Counter till",
      profileId: profile!.id,
    });
    await suite.db
      .update(devices)
      .set({ active, invoicePrinterId: office.id })
      .where(eq(devices.id, deviceId));
    await setPrinterListsForTest(suite.db, profile!.id, {
      invoice: { ids: [office.id, other.id], defaultId: office.id },
    });
    const impact = await withTransaction(suite.db, (tx) => deletePagePrinter(tx, office.id));
    expect(impact.removes[0]?.targets[0]?.deleted).toBe(deleted);
    expect(impact).toMatchObject({
      target: { id: office.id, name: "Back office" },
      refusals: [],
      removes: [
        { key: "device_invoice", count: 1, targets: [{ id: deviceId, name: "Counter till" }] },
        { key: "profile_invoice", count: 1, targets: [{ id: profile!.id, name: "Counter" }] },
        {
          key: "profile_invoice_default",
          count: 1,
          targets: [{ id: profile!.id, name: "Counter" }],
        },
      ],
    });
    expect(
      (await suite.db.select().from(devices).where(eq(devices.id, deviceId)))[0]!.invoicePrinterId,
    ).toBeNull();
    const read = () => suite.db.select({ lists: deviceProfiles.printerLists }).from(deviceProfiles);
    const afterDelete = await read();
    expect(afterDelete.flatMap(({ lists }) => lists.invoice?.ids ?? [])).toEqual([other.id]);
    expect(afterDelete.flatMap(({ lists }) => lists.invoice?.defaultId ?? [])).toEqual([]);
    expect(await register(entry(v.agentTwo, { office: urfReport }))).toEqual({
      id: office.id,
      outcome: "enabled",
    });
    expect(await read()).toEqual(afterDelete);
    expect(
      (await suite.db.select().from(devices).where(eq(devices.id, deviceId)))[0]!.invoicePrinterId,
    ).toBeNull();
  });

  it("lists and clears the venue's invoice choice naming it", async () => {
    const v = await venue();
    const office = await register(entry(v.agentOne));
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, VENUE_PRINTERS, {
        doc: { receiptPrinterId: null, invoicePrinterId: office.id },
        expectedRevision: 0,
        personId: null,
      }),
    );
    const venueItem = { key: "venue_printers", count: 1, targets: [] };
    expect(
      (await withTransaction(suite.db, (tx) => readPagePrinterDeleteImpact(tx, office.id))).removes,
    ).toEqual([venueItem]);
    expect(
      (await withTransaction(suite.db, (tx) => deletePagePrinter(tx, office.id))).removes,
    ).toEqual([venueItem]);
    expect((await withTransaction(suite.db, (tx) => readSettings(tx, VENUE_PRINTERS))).doc).toEqual(
      { receiptPrinterId: null, invoicePrinterId: null },
    );
  });

  it.each(["queued", "printing"] as const)(
    "counts and ends a %s test page alongside an invoice",
    async (status) => {
      const v = await venue();
      const office = await register(entry(v.agentOne));
      const other = await register(entry(v.agentOne, { host: "192.0.2.41" }));
      await reserveA4(await fullInvoice(v.nodeId), office.id);
      const sample = (id: string) =>
        withTransaction(suite.db, (tx) =>
          enqueueA4PrintJob(tx, id, null, new Date(NOW).toISOString()),
        );
      const { jobId } = await sample(office.id);
      const elsewhere = await sample(other.id);
      if (status === "printing") {
        await withTransaction(suite.db, (tx) =>
          tx
            .update(printJobs)
            .set({ status, claimedBy: v.agentOne, claimedAt: new Date(NOW).toISOString() })
            .where(eq(printJobs.id, jobId)),
        );
      }
      const preview = await withTransaction(suite.db, (tx) =>
        readPagePrinterDeleteImpact(tx, office.id),
      );
      expect(preview.ends).toEqual([{ key: "print_jobs", count: 2, targets: [] }]);
      const impact = await withTransaction(suite.db, (tx) => deletePagePrinter(tx, office.id));
      expect(impact.ends).toEqual(preview.ends);
      const job = async (id: string) =>
        (await suite.db.select().from(printJobs).where(eq(printJobs.id, id)))[0];
      expect(await job(jobId)).toMatchObject({ status: "failed", lastError: "printer_disabled" });
      expect(await job(elsewhere.jobId)).toMatchObject({ status: "queued" });
    },
  );

  it("fails its waiting A4 deliveries and leaves a sending one uncertain", async () => {
    const v = await venue();
    const office = await register(entry(v.agentOne));
    const other = await register(entry(v.agentOne, { host: "192.0.2.41" }));
    const queued = await reserveA4(await fullInvoice(v.nodeId), office.id);
    const sending = await reserveA4(await fullInvoice(v.nodeId), office.id);
    const claim = await withTransaction(suite.db, (tx) =>
      claimInvoiceDelivery(tx, sending.id, v.agentOne, new Date(NOW - 5_000)),
    );
    expect(claim).toBeDefined();
    const elsewhere = await reserveA4(await fullInvoice(v.nodeId), other.id);
    const emailSale = await fullInvoice(v.nodeId);
    const emailed = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, emailSale, {
        requestKey: randomUUID(),
        personId: "staff-one",
        medium: "email",
        recipient: "customer@example.test",
      }),
    );
    const before = new Map((await deliveryRows()).map((row) => [row.id, row]));

    const impact = await withTransaction(suite.db, (tx) =>
      deletePagePrinter(tx, office.id, new Date(NOW)),
    );
    expect(impact.ends).toEqual([{ key: "print_jobs", count: 2, targets: [] }]);

    expect((await printerRows()).find((row) => row.id === office.id)).toMatchObject({
      active: false,
    });
    const after = new Map((await deliveryRows()).map((row) => [row.id, row]));
    expect(after.get(queued.id)).toEqual({
      ...before.get(queued.id),
      status: "failed",
      failureCode: "printer_disabled",
    });
    expect(after.get(sending.id)).toEqual({
      ...before.get(sending.id),
      status: "unknown",
      failureCode: "printer_disabled",
      expiredAt: new Date(NOW).toISOString(),
    });
    expect(after.get(elsewhere.id)).toEqual(before.get(elsewhere.id));
    expect(after.get(emailed.id)).toEqual(before.get(emailed.id));
    const jobs = await suite.db
      .select({ status: printJobs.status, lastError: printJobs.lastError })
      .from(printJobs)
      .where(eq(printJobs.printerId, office.id));
    expect(jobs).toEqual(Array(2).fill({ status: "failed", lastError: "printer_disabled" }));
  });

  it("still accepts a late success from the claim it ended", async () => {
    const v = await venue();
    const office = await register(entry(v.agentOne));
    const sending = await reserveA4(await fullInvoice(v.nodeId), office.id);
    const claim = await withTransaction(suite.db, (tx) =>
      claimInvoiceDelivery(tx, sending.id, v.agentOne, new Date(NOW - 5_000)),
    );
    await withTransaction(suite.db, (tx) => deletePagePrinter(tx, office.id, new Date(NOW)));
    const result = await withTransaction(suite.db, (tx) =>
      reportInvoiceDelivery(tx, claim!, { status: "sent" }, new Date(NOW + 1_000)),
    );
    expect(result).toEqual({ updated: true, historical: false });
    expect((await deliveryRows()).find((row) => row.id === sending.id)).toMatchObject({
      status: "sent",
      failureCode: null,
      reportedOutcome: "sent",
    });
  });

  it("is not undone by adding again: the failed delivery stays failed and nothing is queued", async () => {
    const v = await venue();
    const office = await register(entry(v.agentOne));
    const queued = await reserveA4(await fullInvoice(v.nodeId), office.id);
    await withTransaction(suite.db, (tx) => deletePagePrinter(tx, office.id));
    const failed = await deliveryRows();
    const again = await register(entry(v.agentOne));
    expect(again).toEqual({ id: office.id, outcome: "enabled" });
    expect(await deliveryRows()).toEqual(failed);
    expect(failed).toEqual([
      expect.objectContaining({ id: queued.id, status: "failed", failureCode: "printer_disabled" }),
    ]);
  });

  it("refuses an unknown id and changes nothing", async () => {
    await venue();
    const before = await printerRows();
    await expect(
      withTransaction(suite.db, (tx) => deletePagePrinter(tx, randomUUID())),
    ).rejects.toMatchObject({ code: "page_printer.not_found" });
    expect(await printerRows()).toEqual(before);
  });
});
