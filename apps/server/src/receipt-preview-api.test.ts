import {
  holdPrinterForTest,
  seedVenueSettings,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import {
  deviceProfiles,
  devices,
  printers,
  readTaxpayer,
  withTransaction,
  type Database,
} from "@waitron/db";
import { mediaImages, uploadImage, prepareImage, saveImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import {
  emptyPrinterLists,
  setProfilePrinterLists,
  validateDepartmentReceipt,
} from "@waitron/layouts";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { withPassiveManagementRead } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { isAppError } from "@waitron/shared";
import { departments } from "@waitron/venue-service";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { mountReceiptPreviewApi, type ReceiptPreviewResponse } from "./receipt-preview-api.js";
import type { TradingContext } from "./trading-context.js";
import { deletePrinter } from "./printer-delete.js";
import { VENUE_SERVICE } from "./modules.js";
import { clearThemes, putThemeInUse, UNTRUSTED_CASES } from "./testing/theme-logo.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
});
let venue: Venue;
let taxId: string;
let departmentId: string;
const policy = { printTradingName: false } as const;
beforeAll(async () => {
  venue = await setupVenue(suite.db);
  const [department] = await suite.db.select().from(departments);
  departmentId = department!.id;
  await suite.db
    .update(departments)
    .set({ printTradingName: false })
    .where(eq(departments.id, departmentId));
  await seedVenueSettings(suite.db, {
    defaultContentLanguage: "es",
    contentLanguages: ["es", "ca", "gl", "eu"],
  });
  taxId = (await withTransaction(suite.db, (tx) => readTaxpayer(tx)))!.taxId;
});

function app(cfg: Partial<TradingContext> = {}) {
  const app = new Hono();
  mountReceiptPreviewApi(app, { db: suite.db, cfg: { ...venue.cfg, ...cfg } }, () => {});
  return app;
}

async function previewRaw(
  body: string,
  {
    cookie = venue.managerCookie,
    cfg = {},
  }: { cookie?: string; cfg?: Partial<TradingContext> } = {},
): Promise<Response> {
  return app(cfg).request("/management-api/receipt-preview", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body,
  });
}

async function preview(
  body: {
    receipt?: unknown;
    policy?: unknown;
    departmentId?: unknown;
    paperWidth?: unknown;
    language?: unknown;
  },
  options: { cookie?: string; cfg?: Partial<TradingContext> } = {},
): Promise<Response> {
  return previewRaw(JSON.stringify({ departmentId, receipt: {}, policy, ...body }), options);
}

function localized(receipt: unknown): unknown {
  if (typeof receipt !== "object" || receipt === null || Array.isArray(receipt)) return receipt;
  const result = { ...receipt } as Record<string, unknown>;
  for (const field of ["headerSubtitle", "footerMessage"]) {
    if (typeof result[field] === "string") result[field] = { "es-ES": result[field] };
  }
  return result;
}

async function rendered(receipt: unknown, cfg: Partial<TradingContext> = {}) {
  const response = await preview(
    { receipt: localized({ printAddress: true, ...(receipt as object) }) },
    { cfg },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as ReceiptPreviewResponse;
}

/** The printed lines of blocks `[start, end)`, read back from their pictures. */
function linesOf(result: ReceiptPreviewResponse, start: number, end: number): string[] {
  return result.preview.blocks
    .slice(start, end)
    .map((block) => (block.kind === "image" ? (block.text ?? "").trim() : ""));
}

/** The pictures that are not a drawn line of text: the sample QR's. */
function pictures(result: ReceiptPreviewResponse) {
  return result.preview.blocks.filter(
    (block) => block.kind === "image" && block.text === undefined,
  );
}

/** The venue's legal name, on its own line; its tax ID is the line under it. */
const LEGAL = "Deli Test SL";
const nif = () => `NIF: ${taxId}`;
/** The ruled line that ends a section. */
const RULE = expect.stringMatching(/^-+$/);

function printedLines(result: ReceiptPreviewResponse): string[] {
  return linesOf(result, 0, result.preview.blocks.length);
}

function setVenueLanguages(invoiceLocales: string[]): Promise<unknown> {
  return withTransaction(suite.db, (tx) => seedVenueSettings(tx, { invoiceLocales }));
}

async function withPrinters(
  rows: {
    device: string;
    paperWidth: "58mm" | "80mm";
    resolution: "180dpi" | "203dpi";
    active?: boolean;
    deviceActive?: boolean;
  }[],
  fn: () => Promise<void>,
): Promise<void> {
  const created: { deviceId: string; printerId: string }[] = [];
  try {
    for (const row of rows) {
      const [printer] = await suite.db
        .insert(printers)
        .values({
          name: `Printer ${row.device}`,
          transport: "network_tcp",
          host: "192.0.2.10",
          paperWidth: row.paperWidth,
          resolution: row.resolution,
          active: row.active ?? true,
        })
        .returning({ id: printers.id });
      const { deviceId } = await seedDevice(suite.db, {
        label: row.device,
      });
      await suite.db
        .update(devices)
        .set({ receiptPrinterId: printer!.id, active: row.deviceActive ?? true })
        .where(eq(devices.id, deviceId));
      created.push({ deviceId, printerId: printer!.id });
    }
    await fn();
  } finally {
    for (const { deviceId, printerId } of created) {
      await suite.db.execute(sql`delete from devices where id = ${deviceId}`);
      await suite.db.execute(sql`delete from printers where id = ${printerId}`);
    }
  }
}

describe("POST /management-api/receipt-preview", () => {
  it("draws the department receipt and draft policy through the public mount", async () => {
    const [{ id }] = (
      await suite.db.execute<{ id: string }>(sql`select id from departments  limit 1`)
    ).rows;
    const response = await previewRaw(
      JSON.stringify({
        departmentId: id,
        receipt: { headerSubtitle: { "es-ES": "Authored department" }, printAddress: true },
        policy: { printTradingName: false },
      }),
    );
    expect(response.status).toBe(200);
    const answer = (await response.json()) as ReceiptPreviewResponse;
    expect(printedLines(answer)).toContain("Authored department");
    expect(printedLines(answer)).toContain(LEGAL);
    expect(printedLines(answer)).toContain(nif());
    expect(printedLines(answer)).toContain("Calle Mayor 1");
    expect(answer.marks.headerSubtitle).not.toBeNull();
    expect(answer.marks.address).not.toBeNull();
  });

  it("requires a management session, and a manager's configuration permission", async () => {
    expect((await preview({ receipt: {} }, { cookie: "" })).status).toBe(401);
    expect((await preview({ receipt: {} }, { cookie: venue.staffCookie })).status).toBe(403);
  });

  it("refuses an unknown session before it checks the receipt's text, as the save does", async () => {
    const response = await preview(
      { receipt: { footerMessage: 5 } },
      { cookie: `${MANAGEMENT_COOKIE}=${randomUUID()}` },
    );
    expect(response.status).toBe(401);
  });

  it.each([
    ["a request without policy", JSON.stringify({ departmentId, receipt: {} })],
    ["a body that is not JSON", "{receipt:"],
  ])("refuses %s as a malformed body", async (_, body) => {
    const response = await previewRaw(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });
  });

  it("refuses receipt content that is not an object with the receipt validation code", async () => {
    const response = await preview({ receipt: [{}, {}] });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "receipt.invalid", params: { reason: "not_object" } },
    });
  });

  it("leaves out of the venue's address a province the taxpayer's country names the city by", async () => {
    await seedVenueSettings(suite.db, {
      postalCode: "03001",
      city: "Alicante",
      province: "Alicante/Alacant",
    });
    try {
      const lines = printedLines(await rendered({}));
      const name = lines.indexOf(LEGAL);
      expect(lines.slice(name + 1, name + 5)).toEqual([
        nif(),
        "Calle Mayor 1",
        "03001 Alicante",
        RULE,
      ]);
    } finally {
      await seedVenueSettings(suite.db, {
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
      });
    }
  });

  it("draws the sample sale with the venue's legal name and tax ID, and the unsaved trim where a receipt prints it", async () => {
    const result = await rendered({
      headerSubtitle: "Calle Mayor 1, Madrid",
      footerMessage: "Thank you for visiting",
    });
    const lines = printedLines(result);
    const name = lines.indexOf(LEGAL);
    expect(name).toBeGreaterThanOrEqual(0);
    expect(lines[name - 1]).toBe("Calle Mayor 1, Madrid");
    expect(lines.slice(name + 1, name + 5)).toEqual([nif(), "Calle Mayor 1", "28013 Madrid", RULE]);
    expect(lines.some((line) => line.startsWith("Café y tostada"))).toBe(true);
    const change = lines.findIndex((line) => line.startsWith("Cambio"));
    expect(lines.slice(change + 1).filter(Boolean)).toEqual([RULE, "Thank you for visiting"]);
    expect(result.preview.text).toContain("5,50 €");
  });

  it("previews a department's enabled trading name before the legal issuer without saving", async () => {
    const [{ id, trading_name: originalName }] = (
      await suite.db.execute<{ id: string; trading_name: string }>(
        sql`select id, trading_name from departments  limit 1`,
      )
    ).rows;
    await suite.db.execute(
      sql`update departments set trading_name = 'Deli Counter' where id = ${id}`,
    );
    try {
      const response = await preview({
        receipt: {},
        departmentId: id,
        policy: { ...policy, printTradingName: true },
      });
      expect(response.status).toBe(200);
      const lines = printedLines((await response.json()) as ReceiptPreviewResponse);
      expect(lines.indexOf("Deli Counter")).toBeGreaterThanOrEqual(0);
      expect(lines.indexOf("Deli Counter")).toBeLessThan(lines.indexOf(LEGAL));
    } finally {
      await suite.db.execute(
        sql`update departments set trading_name = ${originalName} where id = ${id}`,
      );
    }
  });

  it("refuses malformed and unknown department choices", async () => {
    const malformed = await preview({ receipt: {}, departmentId: "not-a-uuid" });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).error.code).toBe("shared.invalid_id");

    const unknown = await preview({
      receipt: {},
      departmentId: "aa000000-0000-4000-8000-000000000001",
    });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).error.code).toBe("department.not_found");

    const repeated = await preview({
      receipt: {},
      departmentId: [
        "aa000000-0000-4000-8000-000000000001",
        "aa000000-0000-4000-8000-000000000001",
      ],
    });
    expect(repeated.status).toBe(400);
    expect((await repeated.json()).error).toEqual({
      code: "management.request_invalid",
      params: { field: "departmentId" },
    });
  });

  it("saves nothing and enqueues no print job, even with a receipt printer registered", async () => {
    await withPrinters(
      [{ device: "Till 1", paperWidth: "80mm", resolution: "203dpi" }],
      async () => {
        const countJobs = async () =>
          (await suite.db.execute<{ n: number }>(sql`select count(*) as n from print_jobs`))
            .rows[0]!.n;
        const jobs = await countJobs();
        await rendered({ headerSubtitle: "Unsaved", footerMessage: "Also unsaved" });
        expect(await countJobs()).toBe(jobs);
      },
    );
  });

  it("marks exactly the lines each trim field adds, a wrapped one included", async () => {
    const header = "A long address that does not fit on a single line of receipt paper";
    const result = await rendered({ headerSubtitle: header, footerMessage: "See you soon" });
    const { headerSubtitle, footerMessage } = result.marks;
    expect(headerSubtitle).not.toBeNull();
    expect(headerSubtitle!.end - headerSubtitle!.start).toBe(2);
    expect(linesOf(result, headerSubtitle!.start, headerSubtitle!.end).join(" ")).toBe(header);
    expect(linesOf(result, headerSubtitle!.end, headerSubtitle!.end + 2)).toEqual([LEGAL, nif()]);
    expect(linesOf(result, footerMessage!.start, footerMessage!.end)).toEqual(["See you soon"]);
    expect(linesOf(result, footerMessage!.start - 1, footerMessage!.start)).toEqual([RULE]);
  });

  it("marks only the footer's own line on a practice receipt, not the rule drawn below it", async () => {
    const result = await rendered({ footerMessage: "See you soon" }, { practiceMode: true });
    const { footerMessage } = result.marks;
    expect(linesOf(result, footerMessage!.start, footerMessage!.end)).toEqual(["See you soon"]);
    expect(linesOf(result, footerMessage!.end, footerMessage!.end + 2)).toEqual([
      RULE,
      "DOCUMENTO DE PRUEBA",
    ]);
  });

  describe.each([
    ["an ordinary", false],
    ["a practice", true],
  ])("trim made only of dashes, on %s receipt", (_, practiceMode) => {
    it.each(["---", "-----"])("marks a footer of %s", async (footer) => {
      const result = await rendered({ footerMessage: footer }, { practiceMode });
      expect(printedLines(result)).toContain(footer);
      const mark = result.marks.footerMessage!;
      expect(linesOf(result, mark.start, mark.end)).toEqual([footer]);
    });

    it("marks a header subtitle of dashes", async () => {
      const result = await rendered({ headerSubtitle: "---" }, { practiceMode });
      const mark = result.marks.headerSubtitle!;
      expect(linesOf(result, mark.start, mark.end)).toEqual(["---"]);
      expect(linesOf(result, mark.end, mark.end + 1)).toEqual([LEGAL]);
    });

    it("marks a footer exactly as wide as the roll's rule, and not the rule beside it", async () => {
      const footer = "-".repeat(42);
      const result = await rendered({ footerMessage: footer }, { practiceMode });
      expect(result.preview.columns).toBe(42);
      const mark = result.marks.footerMessage!;
      expect(linesOf(result, mark.start, mark.end)).toEqual([footer]);
      const ruled = practiceMode ? mark.end : mark.start - 1;
      expect(linesOf(result, ruled, ruled + 1)).toEqual([footer]);
    });
  });

  it("marks nothing for absent trim and marks the explicitly enabled venue address", async () => {
    const result = await rendered({});
    const lines = printedLines(result);
    const name = lines.indexOf(LEGAL);
    expect(result.marks).toEqual({
      headerSubtitle: null,
      footerMessage: null,
      phone: null,
      email: null,
      address: { start: name + 2, end: name + 4 },
      logo: null,
    });
    expect(lines.slice(name + 1, name + 5)).toEqual([nif(), "Calle Mayor 1", "28013 Madrid", RULE]);
  });

  it("is drawn 512 dots wide (80 mm at 180 dpi) when the venue has no active receipt printer", async () => {
    await withPrinters(
      [{ device: "Till 1", paperWidth: "58mm", resolution: "203dpi", active: false }],
      async () => {
        const result = await rendered({});
        expect([result.preview.widthDots, result.preview.columns]).toEqual([512, 42]);
      },
    );
  });

  it("uses the default width when a profile's default receipt printer is an office printer", async () => {
    const office = await insertA4Printer(suite.db);
    const { deviceId, profileId } = await seedDevice(suite.db, { label: "Office" });
    onTestFinished(async () => {
      await suite.db.delete(devices).where(eq(devices.id, deviceId));
      await suite.db
        .update(deviceProfiles)
        .set({ printerLists: {} })
        .where(eq(deviceProfiles.id, profileId));
      await suite.db.delete(printers).where(eq(printers.id, office));
    });
    await setPrinterListsForTest(suite.db, profileId, {
      receipt: { ids: [office], defaultId: office },
    });
    const result = await rendered({});
    expect([result.preview.widthDots, result.preview.columns]).toEqual([512, 42]);
  });

  it("is drawn at the width of the receipt printer of the venue's one device that has one", async () => {
    await withPrinters(
      [{ device: "Till 1", paperWidth: "58mm", resolution: "203dpi" }],
      async () => {
        const result = await rendered({ headerSubtitle: "Calle Mayor 1" });
        expect([result.preview.widthDots, result.preview.columns]).toEqual([384, 30]);
        for (const block of result.preview.blocks) {
          if (block.kind === "image" && block.text !== undefined) expect(block.width).toBe(384);
        }
      },
    );
  });

  it("takes the receipt printer of the device first by name when two devices' paper widths tie", async () => {
    await withPrinters(
      [
        { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
        { device: "Bar", paperWidth: "58mm", resolution: "180dpi" },
      ],
      async () => {
        expect((await rendered({})).preview.widthDots).toBe(360);
      },
    );
  });

  describe("paper widths", () => {
    const at = (paperWidth?: unknown) =>
      preview({ receipt: {}, paperWidth }).then(async (response) => {
        expect(response.status).toBe(200);
        return (await response.json()) as ReceiptPreviewResponse;
      });

    it("offers each width the venue's receipt printers have, narrowest first, and draws at the one most devices use", async () => {
      await withPrinters(
        [
          { device: "Bar", paperWidth: "58mm", resolution: "180dpi" },
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
          { device: "Till 2", paperWidth: "80mm", resolution: "203dpi" },
        ],
        async () => {
          const result = await at();
          expect([result.paperWidths, result.paperWidth]).toEqual([["58mm", "80mm"], "80mm"]);
          expect([result.preview.widthDots, result.preview.columns]).toEqual([576, 42]);
        },
      );
    });

    it("counts a printer two devices share once for each device", async () => {
      await withPrinters(
        [
          { device: "Bar", paperWidth: "58mm", resolution: "180dpi" },
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
        ],
        async () => {
          const [shared] = await suite.db
            .select({ printerId: devices.receiptPrinterId })
            .from(devices)
            .where(eq(devices.label, "Till 1"));
          const { deviceId } = await seedDevice(suite.db, {
            label: "Till 2",
          });
          try {
            await suite.db
              .update(devices)
              .set({ receiptPrinterId: shared!.printerId })
              .where(eq(devices.id, deviceId));
            expect((await at()).paperWidth).toBe("80mm");
          } finally {
            await suite.db.execute(sql`delete from devices where id = ${deviceId}`);
          }
        },
      );
    });

    it("leaves out the receipt printer of a device that is no longer active", async () => {
      await withPrinters(
        [
          { device: "Bar", paperWidth: "58mm", resolution: "180dpi", deviceActive: false },
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
        ],
        async () => {
          const result = await at();
          expect([result.paperWidths, result.paperWidth]).toEqual([["80mm"], "80mm"]);
        },
      );
    });

    it("reads each device's receipt printer, not every printer at the venue", async () => {
      await withPrinters(
        [{ device: "Till 1", paperWidth: "80mm", resolution: "203dpi" }],
        async () => {
          const [unusedPrinter] = await suite.db
            .insert(printers)
            .values({
              name: "Printer no device uses",
              transport: "network_tcp",
              host: "192.0.2.11",
              paperWidth: "58mm",
              resolution: "180dpi",
            })
            .returning({ id: printers.id });
          try {
            const result = await at();
            expect([result.paperWidths, result.paperWidth]).toEqual([["80mm"], "80mm"]);
          } finally {
            await suite.db.execute(sql`delete from printers where id = ${unusedPrinter!.id}`);
          }
        },
      );
    });

    it("counts a device on Use default with its profile's default receipt printer", async () => {
      const [printer] = await suite.db
        .insert(printers)
        .values({
          name: "Default receipt printer",
          transport: "network_tcp",
          host: "192.0.2.12",
          paperWidth: "58mm",
          resolution: "180dpi",
        })
        .returning({ id: printers.id });
      const { deviceId, profileId } = await seedDevice(suite.db, {
        label: "Till on the default printer",
      });
      try {
        await withTransaction(suite.db, (tx) =>
          setProfilePrinterLists(tx, profileId, {
            ...emptyPrinterLists(),
            receiptPrinterIds: [printer!.id],
            receiptPrinterDefaultId: printer!.id,
          }),
        );
        const result = await at();
        expect([result.paperWidths, result.paperWidth]).toEqual([["58mm"], "58mm"]);
      } finally {
        await suite.db.execute(
          sql`update device_profiles set printer_lists = '{}' where id = ${profileId}`,
        );
        await suite.db.execute(sql`delete from devices where id = ${deviceId}`);
        await suite.db.execute(sql`delete from printers where id = ${printer!.id}`);
      }
    });

    it("draws at the width asked for, at the resolution of that width's printer", async () => {
      await withPrinters(
        [
          { device: "Bar", paperWidth: "58mm", resolution: "180dpi" },
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
          { device: "Till 2", paperWidth: "80mm", resolution: "203dpi" },
        ],
        async () => {
          const result = await at("58mm");
          expect(result.paperWidth).toBe("58mm");
          expect([result.preview.widthDots, result.preview.columns]).toEqual([360, 30]);
        },
      );
    });

    it("breaks a tie between widths by the device first by name, and says which width it drew", async () => {
      await withPrinters(
        [
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
          { device: "Bar", paperWidth: "58mm", resolution: "180dpi" },
        ],
        async () => {
          const result = await at();
          expect([result.paperWidths, result.paperWidth]).toEqual([["58mm", "80mm"], "58mm"]);
        },
      );
    });

    it("takes a width's resolution from the device first by name with that width", async () => {
      await withPrinters(
        [
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
          { device: "Bar", paperWidth: "80mm", resolution: "180dpi" },
          { device: "Till 2", paperWidth: "58mm", resolution: "203dpi" },
        ],
        async () => {
          const result = await at("80mm");
          expect(result.paperWidths).toEqual(["58mm", "80mm"]);
          expect(result.preview.widthDots).toBe(512);
          expect((await at()).preview.widthDots).toBe(512);
        },
      );
    });

    it("offers one width when every receipt printer has it", async () => {
      await withPrinters(
        [{ device: "Till 1", paperWidth: "58mm", resolution: "203dpi" }],
        async () => {
          const result = await at();
          expect([result.paperWidths, result.paperWidth]).toEqual([["58mm"], "58mm"]);
        },
      );
    });

    it("offers no width, and draws at 80 mm, when the venue has no receipt printer", async () => {
      const result = await at();
      expect([result.paperWidths, result.paperWidth]).toEqual([[], "80mm"]);
    });

    it("leaves an inactive printer's width out", async () => {
      await withPrinters(
        [
          { device: "Bar", paperWidth: "58mm", resolution: "203dpi", active: false },
          { device: "Till 1", paperWidth: "80mm", resolution: "203dpi" },
        ],
        async () => {
          const result = await at();
          expect([result.paperWidths, result.paperWidth]).toEqual([["80mm"], "80mm"]);
        },
      );
    });

    it("honours an explicit width with the default resolution when no receipt printer has it", async () => {
      await withPrinters(
        [{ device: "Till 1", paperWidth: "58mm", resolution: "203dpi" }],
        async () => {
          const result = await at("80mm");
          expect(result.paperWidth).toBe("80mm");
          expect([result.preview.widthDots, result.preview.columns]).toEqual([512, 42]);
        },
      );
    });

    it.each([
      ["a width that is not a paper width", "99mm"],
      ["an empty width", ""],
      ["an array of widths", ["58mm", "58mm"]],
    ])("refuses %s", async (_, paperWidth) => {
      const response = await preview({ receipt: {}, paperWidth });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "paperWidth" } },
      });
    });
  });

  it("formats the sample in the venue's receipt language", async () => {
    await setVenueLanguages(["en-GB"]);
    try {
      expect((await rendered({})).preview.text).toContain("€5.50");
    } finally {
      await setVenueLanguages(["es-ES"]);
    }
  });

  describe("language", () => {
    it("A965 sample language uses selected Galician while retaining the saved Spanish default", async () => {
      const response = await preview({ receipt: {}, language: "gl-ES" });
      expect(response.status).toBe(200);
      const answer = (await response.json()) as ReceiptPreviewResponse;
      const text = answer.preview.text;
      expect(text).toContain(receiptLabelsFor("gl-ES").cash);
      expect(text).toContain(receiptLabelsFor("gl-ES").sampleItemName);
      expect(text).not.toContain(receiptLabelsFor("es-ES").vatIncluded);
      expect((await rendered({})).preview.text).toContain(receiptLabelsFor("es-ES").cash);
    });

    it("renders the Valencian sample at 58 mm", async () => {
      const language = "ca-ES-valencia";
      await withTransaction(suite.db, (tx) =>
        seedVenueSettings(tx, { contentLanguages: ["es", "ca", language, "gl", "eu"] }),
      );
      try {
        const response = await preview({ language, paperWidth: "58mm" });
        expect(response.status).toBe(200);
        const answer = (await response.json()) as ReceiptPreviewResponse;
        expect(answer.paperWidth).toBe("58mm");
        const text = printedLines(answer).join(" ").replace(/ +/g, " ");
        expect(text).toContain("Café i torrada");
      } finally {
        await withTransaction(suite.db, (tx) =>
          seedVenueSettings(tx, { contentLanguages: ["es", "ca", "gl", "eu"] }),
        );
      }
    });

    const at = async (language?: unknown) => {
      const response = await preview({ receipt: {}, language });
      expect(response.status).toBe(200);
      return printedLines((await response.json()) as ReceiptPreviewResponse);
    };
    const labelled = (lines: string[], label: string) =>
      lines
        .map((line) => line.replace(/\s+/gu, " "))
        .some((line) => line === label || line.startsWith(`${label} `));

    it("draws the sample in a language asked for, whatever the venue has saved", async () => {
      const lines = await at("gl-ES");
      expect(labelled(lines, "Tipo Base IVE Total")).toBe(true);
      expect(labelled(lines, "10 %")).toBe(true);
      expect(labelled(lines, "Tipo Base IVA Total")).toBe(false);
    });

    it("follows the venue's saved language when none is asked for", async () => {
      await setVenueLanguages(["gl-ES"]);
      try {
        const lines = await at();
        expect(labelled(lines, "Tipo Base IVE Total")).toBe(true);
        expect(labelled(lines, "10 %")).toBe(true);
      } finally {
        await setVenueLanguages(["es-ES"]);
      }
      expect(labelled(await at(), "Tipo Base IVA Total")).toBe(true);
    });

    it("checks permission before reading the body, then draws from one transaction snapshot", async () => {
      let opened = 0;
      const counting = new Proxy(suite.db, {
        get(target, key) {
          if (key === "withWriteLock")
            return (fn: Parameters<typeof target.withWriteLock>[0]) => {
              opened += 1;
              return target.withWriteLock(fn);
            };
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === "function" ? (value as () => unknown).bind(target) : value;
        },
      });
      const counted = new Hono();
      mountReceiptPreviewApi(counted, { db: counting, cfg: venue.cfg }, () => {});
      const response = await counted.request("/management-api/receipt-preview", {
        method: "POST",
        headers: { cookie: venue.managerCookie, "content-type": "application/json" },
        body: JSON.stringify({ departmentId, receipt: {}, policy, language: "gl-ES" }),
      });
      expect([response.status, opened]).toEqual([200, 2]);
    });

    it.each([
      ["a language the pack does not offer", "en-GB"],
      ["an empty language", ""],
      ["an array of languages", ["gl-ES", "gl-ES"]],
    ])("refuses %s", async (_, language) => {
      const response = await preview({ receipt: {}, language });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "language" } },
      });
    });
  });

  it("draws the sample QR with the venue fiscal backend's words around it", async () => {
    const withWords = new Hono();
    mountReceiptPreviewApi(
      withWords,
      { db: suite.db, cfg: venue.cfg, receiptQrText: { caption: "CAP-X", legend: "LEG-Y" } },
      () => {},
    );
    const response = await withWords.request("/management-api/receipt-preview", {
      method: "POST",
      headers: { cookie: venue.managerCookie, "content-type": "application/json" },
      body: JSON.stringify({ departmentId, receipt: {}, policy }),
    });
    expect(response.status).toBe(200);
    const result = (await response.json()) as ReceiptPreviewResponse;
    expect(pictures(result)).toHaveLength(1);
    const lines = printedLines(result);
    expect(lines.indexOf("CAP-X")).toBeGreaterThanOrEqual(0);
    expect(lines.indexOf("LEG-Y")).toBeGreaterThan(lines.indexOf("CAP-X"));
    expect(lines.indexOf("LEG-Y")).toBeLessThan(lines.indexOf(LEGAL));
  });

  it("draws no QR, caption or legend for a venue whose fiscal backend gives no words", async () => {
    const result = await rendered({});
    expect(pictures(result)).toEqual([]);
    expect(result.preview.text).not.toContain("VERI*FACTU");
    expect(result.preview.text).not.toContain("QR tributario");
    expect(printedLines(result)).toContain(LEGAL);
    expect(printedLines(result)).toContain(nif());
  });

  it("marks a practice installation's receipt as a practice one, as its printed receipts are", async () => {
    expect((await rendered({}, { practiceMode: true })).preview.text).toContain(
      "DOCUMENTO DE PRUEBA",
    );
    expect((await rendered({})).preview.text).not.toContain("PRUEBA");
  });

  it.each([
    ["too long a subtitle", { headerSubtitle: "x".repeat(201) }],
    ["too long a footer", { footerMessage: "x".repeat(201) }],
    ["a field that is not text", { footerMessage: 5 }],
    ["a field the receipt does not have", { unknownDecoration: "Sale" }],
    ["a receipt that is not an object", ["Sale"]],
  ])("refuses %s with the code and params a save would refuse it with", async (_, body) => {
    let saveRefusal: unknown;
    try {
      validateDepartmentReceipt(localized(body), ["es-ES", "ca-ES", "gl-ES", "eu-ES"]);
    } catch (error) {
      saveRefusal = error;
    }
    expect(isAppError(saveRefusal)).toBe(true);
    const response = await preview({ receipt: localized(body) });
    expect(response.status).toBe(400);
    const { error } = (await response.json()) as { error: { code: string; params: unknown } };
    const expected = saveRefusal as { code: string; params: unknown };
    expect(error).toEqual({ code: expected.code, params: expected.params });
  });
});

describe("the receipt preview's top block", () => {
  afterEach(async () => {
    await suite.db.update(departments).set({
      receiptText: null,
      receiptLogoImageId: null,
      receiptLogoRasters: null,
      receiptUpdatedAt: null,
    });

    await suite.db.delete(mediaImages);
  });

  async function libraryImage(width: number): Promise<string> {
    const image = await samplePreparedImage({ width, height: 12, format: "png" });
    const { image: stored } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image, names: { es: "Logo" } }),
    );
    return stored.filename;
  }

  async function spoilImageBytes(filename: string): Promise<void> {
    await suite.db.execute(sql`drop trigger media_blobs_no_update`);

    try {
      await suite.db.execute(
        sql`update media_blobs set bytes = ${Buffer.from([1, 2, 3])}
          where hash = (select original_hash from media_images where filename = ${filename})`,
      );
    } finally {
      await suite.db.execute(
        sql`create trigger media_blobs_no_update before update on media_blobs begin select raise(abort, 'media_blobs rows are never changed'); end`,
      );
    }
  }

  const sizes = (result: ReceiptPreviewResponse) =>
    pictures(result).map((block) => (block.kind === "image" ? [block.width, block.height] : []));

  it("draws the enabled venue address and authored contact under the subtitle, and marks each", async () => {
    const result = await rendered({
      headerSubtitle: "Since 1990",
      phone: "910 000 000",
      email: "hello@deli.test",
    });
    const lines = printedLines(result);
    const name = lines.indexOf(LEGAL);
    expect(lines.slice(name - 1, name + 7)).toEqual([
      "Since 1990",
      LEGAL,
      nif(),
      "Calle Mayor 1",
      "28013 Madrid",
      "Tel. 910 000 000",
      "hello@deli.test",
      RULE,
    ]);
    const { address, phone, email, logo } = result.marks;
    expect(linesOf(result, address!.start, address!.end)).toEqual([
      "Calle Mayor 1",
      "28013 Madrid",
    ]);
    expect(linesOf(result, phone!.start, phone!.end)).toEqual(["Tel. 910 000 000"]);
    expect(linesOf(result, email!.start, email!.end)).toEqual(["hello@deli.test"]);
    expect(logo).toBeNull();
  });

  it("draws no address, and marks none, when the receipt switches it off", async () => {
    const result = await rendered({ printAddress: false });
    const lines = printedLines(result);
    const name = lines.indexOf(LEGAL);
    expect(lines.slice(name + 1, name + 3)).toEqual([nif(), RULE]);
    expect(result.marks).toEqual({
      headerSubtitle: null,
      footerMessage: null,
      phone: null,
      email: null,
      address: null,
      logo: null,
    });
  });

  it("draws a library logo fitted to the paper above the venue's name, and marks it", async () => {
    const logo = await libraryImage(40);
    const result = await rendered({ logo });
    // 40 × 12 fitted inside 504 × 160 on the default 80 mm paper.
    expect(sizes(result)).toEqual([[504, 151]]);
    const mark = result.marks.logo!;
    expect(linesOf(result, mark.start, mark.end)).toEqual(["", "", ""]);
    expect(result.preview.blocks[mark.start + 1]).toMatchObject({ kind: "image", width: 504 });
    expect(linesOf(result, mark.end, mark.end + 1)).toEqual([LEGAL]);
  });

  it("draws the saved picture when the logo is the saved one", async () => {
    const logo = await libraryImage(41);
    const raster = {
      widthDots: 16,
      heightDots: 2,
      data: Buffer.from([1, 2, 3, 4]).toString("base64"),
    };
    await seedDepartmentReceipt(
      suite.db,
      departmentId,
      { logo },
      { "58mm": raster, "80mm": raster },
    );
    expect(sizes(await rendered({ logo }))).toEqual([[16, 2]]);
  });

  it("draws a library logo once, and from then on without reading the image", async () => {
    const logo = await libraryImage(42);
    const mounted = app();
    const draw = async () => {
      const response = await mounted.request("/management-api/receipt-preview", {
        method: "POST",
        headers: { cookie: venue.managerCookie, "content-type": "application/json" },
        body: JSON.stringify({ departmentId, receipt: { logo }, policy }),
      });
      expect(response.status).toBe(200);
      return (await response.json()) as ReceiptPreviewResponse;
    };
    // 42 × 12 fitted inside 504 × 160.
    expect(sizes(await draw())).toEqual([[504, 144]]);
    await spoilImageBytes(logo);
    expect(sizes(await draw())).toEqual([[504, 144]]);
    // A fresh mount has nothing drawn yet, and the image will no longer decode.
    expect(sizes(await rendered({ logo }))).toEqual([]);
  });

  it.each(["framing", "replacement"] as const)(
    "refreshes a cached logo after %s without changing its alias",
    async (kind) => {
      async function pattern(reversed: boolean, width: number, height: number) {
        const pixels = Buffer.alloc(width * height * 3);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const value = x < width / 2 !== reversed ? 255 : 0;
            pixels.fill(value, (y * width + x) * 3, (y * width + x + 1) * 3);
          }
        const bytes = await sharp(pixels, { raw: { width, height, channels: 3 } })
          .png()
          .toBuffer();
        return prepareImage(new Uint8Array(bytes), { maxUploadBytes: 20 * 1024 * 1024 });
      }
      const source = await pattern(false, 800, 200);
      const { image } = await withTransaction(suite.db, (tx) =>
        uploadImage(tx, { image: source, names: { es: "Logo" } }),
      );
      const mounted = app();
      const draw = async () => {
        const response = await mounted.request("/management-api/receipt-preview", {
          method: "POST",
          headers: { cookie: venue.managerCookie, "content-type": "application/json" },
          body: JSON.stringify({ departmentId, receipt: { logo: image.filename }, policy }),
        });
        expect(response.status).toBe(200);
        return (await response.json()) as ReceiptPreviewResponse;
      };
      expect(sizes(await draw())).toEqual([[504, 126]]);
      const replacement = kind === "replacement" ? await pattern(true, 600, 300) : null;
      await withTransaction(suite.db, (tx) =>
        saveImage(
          tx,
          image.id,
          {
            names: image.names,
            expectedRevision: image.revision,
            framing: { x: 7500, y: 5000, zoom: 200 },
          },
          replacement,
          undefined,
          "es",
        ),
      );
      const after = await draw();
      expect(sizes(after)).toEqual(kind === "replacement" ? [[320, 160]] : [[504, 126]]);
      const picture = pictures(after)[0];
      expect(picture?.kind).toBe("image");
      if (picture?.kind !== "image") throw new Error("Missing logo picture");
      expect(new Set(Buffer.from(picture.data, "base64"))).toEqual(
        new Set([kind === "replacement" ? 0 : 255]),
      );
    },
  );

  it("draws no logo once the unsaved logo's image is deleted, though it was drawn before", async () => {
    const logo = await libraryImage(44);
    const mounted = app();
    const draw = async () => {
      const response = await mounted.request("/management-api/receipt-preview", {
        method: "POST",
        headers: { cookie: venue.managerCookie, "content-type": "application/json" },
        body: JSON.stringify({ departmentId, receipt: { logo }, policy }),
      });
      expect(response.status).toBe(200);
      return (await response.json()) as ReceiptPreviewResponse;
    };
    expect(sizes(await draw())).toEqual([[504, 137]]);
    await suite.db.delete(mediaImages).where(eq(mediaImages.filename, logo));
    const after = await draw();
    expect([sizes(after), after.marks.logo]).toEqual([[], null]);
  });

  it("draws no logo, and refuses nothing, when the image is gone or will not decode", async () => {
    const gone = await rendered({ logo: `${"c".repeat(64)}.png` });
    expect([sizes(gone), gone.marks.logo]).toEqual([[], null]);

    const spoiled = await libraryImage(43);
    await spoilImageBytes(spoiled);
    const undecodable = await rendered({ logo: spoiled });
    expect([sizes(undecodable), undecodable.marks.logo]).toEqual([[], null]);
  });

  describe("the theme's logo in a department's preview", () => {
    afterEach(async () => {
      await clearThemes(suite.db);
    });

    const at = () => ({ departmentId });
    const readableNoLogo = () =>
      seedDepartmentReceipt(suite.db, departmentId, { phone: "910111111" });

    async function hidingReceiptsAfterRead<T>(fn: () => Promise<T>): Promise<T> {
      const read = VENUE_SERVICE.readDepartmentReceipt;
      const hide = UNTRUSTED_CASES.find((c) => c.name === "the read throws")!;
      let calls = 0;
      const spy = vi
        .spyOn(VENUE_SERVICE, "readDepartmentReceipt")
        .mockImplementation(async (...args) => {
          const result = await read(...args);
          calls += 1;
          if (calls === 1) await hide.apply(args[0] as unknown as Database, at());
          return result;
        });
      try {
        return await fn();
      } finally {
        spy.mockRestore();
        // A request that rolled back took the rename with it; undoing then would hide its failure.
        const stillHidden = await suite.db.all(
          sql`select 1 from pragma_table_info('departments') where name = 'test_hidden_receipt_text'`,
        );
        if (stillHidden.length > 0) await hide.undo(suite.db, at());
      }
    }

    async function hidingReceiptsDuringPrintedRead<T>(
      fn: () => Promise<T>,
    ): Promise<{ result: T; answers: unknown[] }> {
      const hide = UNTRUSTED_CASES.find((c) => c.name === "the read throws")!;
      const printed = VENUE_SERVICE.readPrintedDepartmentReceipt;
      const answers: unknown[] = [];
      const spy = vi
        .spyOn(VENUE_SERVICE, "readPrintedDepartmentReceipt")
        .mockImplementation(async (...args) => {
          const tx = args[0] as unknown as Database;
          await hide.apply(tx, at());
          try {
            const answer = await printed(...args);
            answers.push(answer);
            return answer;
          } finally {
            await hide.undo(tx, at());
          }
        });
      try {
        return { result: await fn(), answers };
      } finally {
        spy.mockRestore();
      }
    }

    it("a draft with no logo draws the theme's dots for the paper, and marks them", async () => {
      await putThemeInUse(suite.db);
      const wide = await rendered({});
      expect(sizes(wide)).toEqual([[16, 1]]);
      expect(wide.marks.logo).not.toBeNull();
      const response = await preview({ receipt: {}, paperWidth: "58mm" });
      expect(response.status).toBe(200);
      const narrow = (await response.json()) as ReceiptPreviewResponse;
      expect(sizes(narrow)).toEqual([[8, 1]]);
      expect(narrow.marks.logo).not.toBeNull();
    });

    it("a draft naming a logo draws that logo, never the theme's", async () => {
      const logo = await libraryImage(45);
      const control = sizes(await rendered({ logo }));
      expect(control).toHaveLength(1);
      expect(control).not.toEqual([[16, 1]]);
      await putThemeInUse(suite.db);
      expect(sizes(await rendered({ logo }))).toEqual(control);
    });

    it("a failed theme read draws the preview without a logo and reports it", async () => {
      await putThemeInUse(suite.db);
      expect(sizes(await rendered({}))).toEqual([[16, 1]]);
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      await suite.db.execute(sql`alter table custom_themes rename to test_hidden_custom_themes`);
      try {
        const result = await rendered({});
        expect([sizes(result), result.marks.logo]).toEqual([[], null]);
        expect(printedLines(result)).toContain(LEGAL);
        expect(warning).toHaveBeenCalledWith("receipt.optional_read_failed", {
          operation: "readPrintedThemeLogo",
          code: "receipt.read_failed",
        });
      } finally {
        await suite.db.execute(sql`alter table test_hidden_custom_themes rename to custom_themes`);
        warning.mockRestore();
      }
    });

    it("no theme in use draws none", async () => {
      await clearThemes(suite.db);
      const result = await rendered({});
      expect([sizes(result), result.marks.logo]).toEqual([[], null]);
    });

    it("says the logo is the venue's exactly when it draws the theme's for a draft with none", async () => {
      expect((await rendered({})).venueLogo).toBe(false);
      await putThemeInUse(suite.db);
      const drawn = await rendered({});
      expect([sizes(drawn), drawn.venueLogo]).toEqual([[[16, 1]], true]);
      const named = await rendered({ logo: await libraryImage(49) });
      expect(named.venueLogo).toBe(false);
      await readableNoLogo();
      await UNTRUSTED_CASES.find((c) => c.name !== "the read throws")!.apply(suite.db, at());
      const untrusted = await rendered({});
      expect([sizes(untrusted), untrusted.venueLogo]).toEqual([[], false]);
    });

    it.each(UNTRUSTED_CASES.map((c) => [c.name, c] as const))(
      "a draft with no logo draws no logo while the stored settings cannot be trusted: %s",
      async (name, untrusted) => {
        await putThemeInUse(suite.db);
        await readableNoLogo();
        const control = await rendered({});
        expect(sizes(control)).toEqual([[16, 1]]);
        let result: ReceiptPreviewResponse;
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        try {
          if (name === "the read throws") {
            result = await hidingReceiptsAfterRead(() => rendered({}));
            expect(warning).toHaveBeenCalledWith("receipt.optional_read_failed", {
              operation: "readPrintedDepartmentReceipt",
              departmentId,
              code: "receipt.read_failed",
            });
          } else {
            await untrusted.apply(suite.db, at());
            result = await rendered({});
            expect(warning).not.toHaveBeenCalled();
          }
        } finally {
          warning.mockRestore();
        }
        expect([sizes(result), result.marks.logo]).toEqual([[], null]);
        expect(printedLines(result)).toContain(LEGAL);
      },
    );

    it("a draft naming its saved logo draws it from its image when the printed read throws", async () => {
      await putThemeInUse(suite.db);
      const logo = await libraryImage(46);
      const fromImage = sizes(await rendered({ logo }));
      expect(fromImage).toHaveLength(1);
      expect(fromImage).not.toEqual([[16, 1]]);
      const raster = {
        widthDots: 16,
        heightDots: 2,
        data: Buffer.from([1, 2, 3, 4]).toString("base64"),
      };
      await seedDepartmentReceipt(
        suite.db,
        departmentId,
        { logo },
        { "58mm": raster, "80mm": raster },
      );
      expect(sizes(await rendered({ logo }))).toEqual([[16, 2]]);
      const { result, answers } = await hidingReceiptsDuringPrintedRead(() => rendered({ logo }));
      expect(answers).toEqual([{ receipt: {}, logo: null, unreadable: true }]);
      expect(sizes(result)).toEqual(fromImage);
    });

    it("a draft naming its saved logo reports a failed printed read", async () => {
      const logo = await libraryImage(48);
      await seedDepartmentReceipt(suite.db, departmentId, { logo });
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await hidingReceiptsDuringPrintedRead(() => rendered({ logo }));
        expect(warning).toHaveBeenCalledWith("receipt.optional_read_failed", {
          operation: "readPrintedDepartmentReceipt",
          departmentId,
          code: "receipt.read_failed",
        });
      } finally {
        warning.mockRestore();
      }
    });

    it.each(
      UNTRUSTED_CASES.filter((c) => c.name !== "the read throws").map((c) => [c.name, c] as const),
    )(
      "a draft naming a logo draws it from its image while the stored settings cannot be trusted: %s",
      async (_name, untrusted) => {
        await putThemeInUse(suite.db);
        const logo = await libraryImage(47);
        const control = sizes(await rendered({ logo }));
        expect(control).toHaveLength(1);
        expect(control).not.toEqual([[16, 1]]);
        await untrusted.apply(suite.db, at());
        expect(sizes(await rendered({ logo }))).toEqual(control);
      },
    );
  });
});

describe("a deleted receipt printer in the receipt preview", () => {
  it("is no longer offered as a width, nor drawn at, once deleted", async () => {
    const widths = async () => {
      const response = await preview({ receipt: {} });
      expect(response.status).toBe(200);
      const result = (await response.json()) as ReceiptPreviewResponse;
      return [result.paperWidths, result.paperWidth];
    };
    await withPrinters(
      [
        { device: "Bar", paperWidth: "58mm", resolution: "180dpi" },
        { device: "Till 1", paperWidth: "58mm", resolution: "180dpi" },
        { device: "Till 2", paperWidth: "80mm", resolution: "203dpi" },
      ],
      async () => {
        expect(await widths()).toEqual([["58mm", "80mm"], "58mm"]);
        const narrow = await suite.db
          .select({ id: printers.id })
          .from(printers)
          .where(inArray(printers.name, ["Printer Bar", "Printer Till 1"]));
        await withTransaction(suite.db, async (tx) => {
          for (const { id } of narrow) await deletePrinter(tx, id);
        });
        expect(await widths()).toEqual([["80mm"], "80mm"]);
      },
    );
  });
});

describe("GET /management-api/receipt-preview/paper-widths", () => {
  async function ask({ cookie = venue.managerCookie, passive = false } = {}): Promise<Response> {
    const app = new Hono();
    app.use("/management-api/*", (c, next) =>
      c.req.method === "GET" && c.req.header("x-waitron-live") === "1"
        ? withPassiveManagementRead(next)
        : next(),
    );
    mountReceiptPreviewApi(app, { db: suite.db, cfg: venue.cfg }, () => {});
    return app.request("/management-api/receipt-preview/paper-widths", {
      headers: { cookie, ...(passive ? { "x-waitron-live": "1" } : {}) },
    });
  }
  /** The widths the route answers, beside the widths the preview offers at the same moment. */
  async function bothWidths(): Promise<[unknown, unknown]> {
    const response = await ask();
    expect(response.status).toBe(200);
    const drawn = await preview({ receipt: {} });
    expect(drawn.status).toBe(200);
    return [
      await response.json(),
      { paperWidths: ((await drawn.json()) as ReceiptPreviewResponse).paperWidths },
    ];
  }

  it("answers no width when the venue has no receipt printer, as the preview does", async () => {
    expect(await bothWidths()).toEqual([{ paperWidths: [] }, { paperWidths: [] }]);
  });

  it("answers the widths the preview offers, leaving out inactive devices and printers", async () => {
    await withPrinters(
      [
        { device: "Bar", paperWidth: "80mm", resolution: "203dpi" },
        { device: "Till 1", paperWidth: "58mm", resolution: "180dpi" },
        { device: "Till 2", paperWidth: "80mm", resolution: "203dpi", deviceActive: false },
        { device: "Till 3", paperWidth: "80mm", resolution: "203dpi", active: false },
      ],
      async () => {
        const widths = { paperWidths: ["58mm", "80mm"] };
        expect(await bothWidths()).toEqual([widths, widths]);
        await suite.db.update(devices).set({ active: false }).where(eq(devices.label, "Till 1"));
        const narrowed = { paperWidths: ["80mm"] };
        expect(await bothWidths()).toEqual([narrowed, narrowed]);
      },
    );
  });

  it("counts a portable receipt printer only for the device holding it, as the preview does", async () => {
    await withPrinters(
      [
        { device: "Bar", paperWidth: "80mm", resolution: "203dpi" },
        { device: "Till 1", paperWidth: "58mm", resolution: "180dpi" },
      ],
      async () => {
        const [portable] = await suite.db
          .select({ id: printers.id })
          .from(printers)
          .where(eq(printers.name, "Printer Till 1"));
        const byLabel = new Map(
          (await suite.db.select({ id: devices.id, label: devices.label }).from(devices)).map(
            (row) => [row.label, row.id],
          ),
        );
        await suite.db
          .update(printers)
          .set({ portable: true })
          .where(eq(printers.id, portable!.id));
        try {
          await holdPrinterForTest(suite.db, portable!.id, byLabel.get("Bar")!);
          const elsewhere = { paperWidths: ["80mm"] };
          expect(await bothWidths()).toEqual([elsewhere, elsewhere]);
          await suite.db
            .update(printers)
            .set({ heldByDeviceId: byLabel.get("Till 1")! })
            .where(eq(printers.id, portable!.id));
          const held = { paperWidths: ["58mm", "80mm"] };
          expect(await bothWidths()).toEqual([held, held]);
        } finally {
          await suite.db
            .update(printers)
            .set({ heldByDeviceId: null, heldAt: null })
            .where(eq(printers.id, portable!.id));
        }
      },
    );
  });

  it("requires a management session, and a manager's configuration permission", async () => {
    expect((await ask({ cookie: "" })).status).toBe(401);
    const refused = await ask({ cookie: venue.staffCookie });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "venue.configure" } },
    });
  });

  it("leaves the session's last-seen time alone when read passively, and moves it otherwise", async () => {
    const lastSeenAt = new Date(Date.now() - 300_000).toISOString();
    await suite.db.execute(sql`update dashboard_sessions set last_seen_at = ${lastSeenAt}`);
    const seen = async () =>
      (
        await suite.db.execute<{ seen: string }>(
          sql`select last_seen_at as seen from dashboard_sessions order by id`,
        )
      ).rows;
    const before = await seen();
    expect((await ask({ passive: true })).status).toBe(200);
    expect(await seen()).toEqual(before);
    expect((await ask()).status).toBe(200);
    expect(await seen()).not.toEqual(before);
  });
});
