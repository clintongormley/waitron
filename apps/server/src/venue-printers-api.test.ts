import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  departments,
  printers,
  readSettings,
  saveSettings,
  settings,
  withTransaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { createPrinter } from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { nodeId as brandNodeId } from "@waitron/shared";
import { DEPARTMENT_PRINTERS } from "./department-printers.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { chooseVenuePrinters } from "./testing/venue-printing.js";
import { VENUE_PRINTERS, venueChoicesNaming } from "./venue-printers.js";
import { printPermissionGate } from "./print-api-deps.js";
import { mountVenuePrintersApi } from "./venue-printers-api.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const noopLog: Logger = () => {};
const PATH = "/management-api/venue-printers";

let managerCookie: string;
let staffCookie: string;

beforeEach(async () => {
  await seedVenue(suite.db, { name: "Counter" });
  const sessions = await withTransaction(suite.db, async (tx) => {
    const [mgr] = await seedPersons(tx, {
      displayName: "The Manager",
      pinHash: fixturePinHash("1234"),
      role: "manager",
    });
    const [stf] = await seedPersons(tx, {
      displayName: "The Clerk",
      pinHash: fixturePinHash("1234"),
      role: "staff",
    });
    return {
      manager: (await startManagementSession(tx, { method: "password", personId: mgr!.id })).token,
      staff: (await startManagementSession(tx, { method: "password", personId: stf!.id })).token,
    };
  });
  managerCookie = `${MANAGEMENT_COOKIE}=${sessions.manager}`;
  staffCookie = `${MANAGEMENT_COOKIE}=${sessions.staff}`;
});

function mountApp(): Hono {
  const app = new Hono();
  mountVenuePrintersApi(app, printPermissionGate(suite.db), noopLog);
  return app;
}

function send(app: Hono, method: "GET" | "PUT", cookie: string, body?: unknown) {
  return app.request(PATH, {
    method,
    headers: {
      cookie,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function receiptPrinter(name = "Counter printer"): Promise<string> {
  const { id } = await withTransaction(suite.db, (tx) =>
    createPrinter(tx, { name, transport: "network_tcp", host: `${randomUUID()}.test` }),
  );
  return id;
}

const stored = () => withTransaction(suite.db, (tx) => readSettings(tx, VENUE_PRINTERS));

describe("the venue printers routes", () => {
  it("reads the defaults and saves a receipt printer and an A4 invoice printer", async () => {
    const app = mountApp();
    const counter = await receiptPrinter();
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));

    const read = await send(app, "GET", managerCookie);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      receiptPrinterId: null,
      invoicePrinterId: null,
      revision: 0,
      departmentReceipts: [],
    });

    const saved = await send(app, "PUT", managerCookie, {
      receiptPrinterId: counter,
      invoicePrinterId: office,
      revision: 0,
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({
      receiptPrinterId: counter,
      invoicePrinterId: office,
      revision: 1,
    });
    expect(await (await send(app, "GET", managerCookie)).json()).toEqual({
      receiptPrinterId: counter,
      invoicePrinterId: office,
      revision: 1,
      departmentReceipts: [],
    });
  });

  it("names the printer each department in use prints its receipts on, its own or the venue's", async () => {
    const [bar, own] = [await receiptPrinter(), await receiptPrinter()];
    const read = async () =>
      (await (await send(mountApp(), "GET", managerCookie)).json()).departmentReceipts;
    await withTransaction(suite.db, async (tx) => {
      const added = await tx
        .insert(departments)
        .values(
          ["Terrace", "Dining room", "Garden", "Closed bar"].map((name) => ({
            name,
            tradingName: name,
            active: name !== "Closed bar",
          })),
        )
        .returning();
      const idOf = (name: string) => added.find((row) => row.name === name)!.id;
      await saveSettings(tx, DEPARTMENT_PRINTERS, {
        doc: {
          receiptPrinterIds: { [idOf("Terrace")]: own, [idOf("Garden")]: randomUUID() },
        },
        expectedRevision: 0,
        personId: null,
      });
      await tx.update(printers).set({ active: false }).where(eq(printers.id, own));
    });
    const terrace = { departmentName: "Terrace", printerId: own };
    expect(await read()).toEqual([terrace]);
    await chooseVenuePrinters(suite, { receiptPrinterId: bar, invoicePrinterId: null });
    expect(await read()).toEqual([
      { departmentName: "Dining room", printerId: bar },
      { departmentName: "Garden", printerId: bar },
      terrace,
    ]);
  });

  it("refuses both routes without hardware.manage, saving nothing", async () => {
    const app = mountApp();
    const counter = await receiptPrinter();
    for (const [method, body] of [
      ["GET", undefined],
      ["PUT", { receiptPrinterId: counter, invoicePrinterId: null, revision: 0 }],
    ] as const) {
      const refused = await send(app, method, staffCookie, body);
      expect(refused.status, method).toBe(403);
      expect(await refused.json()).toMatchObject({
        error: { code: "authorization.not_permitted", params: { permission: "hardware.manage" } },
      });
    }
    expect((await stored()).revision).toBe(0);
  });

  it("refuses a save against an out-of-date revision", async () => {
    const app = mountApp();
    const counter = await receiptPrinter();
    const body = { receiptPrinterId: counter, invoicePrinterId: null, revision: 0 };
    expect((await send(app, "PUT", managerCookie, body)).status).toBe(200);
    const stale = await send(app, "PUT", managerCookie, { ...body, receiptPrinterId: null });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "settings.out_of_date", params: { revision: 1 } },
    });
    expect((await stored()).doc.receiptPrinterId).toBe(counter);
  });

  it("refuses a stale save naming a printer deleted since as out of date, not as a missing printer", async () => {
    const app = mountApp();
    const counter = await receiptPrinter();
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
    const first = { receiptPrinterId: counter, invoicePrinterId: null, revision: 0 };
    expect((await send(app, "PUT", managerCookie, first)).status).toBe(200);
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(printers)
        .set({ active: false, deletedAt: "2026-12-20T10:00:00.000Z" })
        .where(eq(printers.id, counter));
      await (await venueChoicesNaming(tx, counter)).clear();
    });
    const stale = await send(app, "PUT", managerCookie, {
      receiptPrinterId: counter,
      invoicePrinterId: office,
      revision: 1,
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: { code: "settings.out_of_date", params: { revision: 2 } },
    });
    expect((await stored()).doc).toEqual({ receiptPrinterId: null, invoicePrinterId: null });
  });

  it("refuses a malformed body, naming the field", async () => {
    const app = mountApp();
    for (const [body, field] of [
      [{ receiptPrinterId: "x", invoicePrinterId: null, revision: 0 }, "receiptPrinterId"],
      [{ receiptPrinterId: null, invoicePrinterId: null }, "revision"],
      [{ receiptPrinterId: null, invoicePrinterId: null, revision: -1 }, "revision"],
    ] as const) {
      const refused = await send(app, "PUT", managerCookie, body);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect((await stored()).revision).toBe(0);
  });

  it("refuses a receipt choice that is an A4 printer, switched off, deleted or unknown", async () => {
    const app = mountApp();
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
    const off = await receiptPrinter("Switched off");
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, off));
    const gone = await receiptPrinter("Deleted");
    await suite.db
      .update(printers)
      .set({ active: false, deletedAt: "2026-12-20T10:00:00.000Z" })
      .where(eq(printers.id, gone));
    const unknown = randomUUID();
    for (const [id, status, error] of [
      [office, 400, { code: "management.request_invalid", params: { field: "receiptPrinterId" } }],
      [off, 400, { code: "management.request_invalid", params: { field: "receiptPrinterId" } }],
      [gone, 404, { code: "printer.not_found", params: { id: gone } }],
      [unknown, 404, { code: "printer.not_found", params: { id: unknown } }],
    ] as const) {
      const refused = await send(app, "PUT", managerCookie, {
        receiptPrinterId: id,
        invoicePrinterId: null,
        revision: 0,
      });
      expect(refused.status, id).toBe(status);
      expect(await refused.json()).toMatchObject({ error });
    }
    expect((await stored()).revision).toBe(0);
  });

  it("refuses an invoice choice that is switched off or deleted, of either kind", async () => {
    const app = mountApp();
    const off = await receiptPrinter("Switched off");
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, off));
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, office));
    for (const [id, status, error] of [
      [off, 400, { code: "management.request_invalid", params: { field: "invoicePrinterId" } }],
      [office, 404, { code: "printer.not_found", params: { id: office } }],
    ] as const) {
      const refused = await send(app, "PUT", managerCookie, {
        receiptPrinterId: null,
        invoicePrinterId: id,
        revision: 0,
      });
      expect(refused.status, id).toBe(status);
      expect(await refused.json()).toMatchObject({ error });
    }
    expect((await stored()).revision).toBe(0);
  });

  it("keeps an unchanged choice whose printer was switched off since, while changing the other", async () => {
    const app = mountApp();
    const counter = await receiptPrinter();
    const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
    expect(
      (
        await send(app, "PUT", managerCookie, {
          receiptPrinterId: counter,
          invoicePrinterId: null,
          revision: 0,
        })
      ).status,
    ).toBe(200);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, counter));
    const saved = await send(app, "PUT", managerCookie, {
      receiptPrinterId: counter,
      invoicePrinterId: office,
      revision: 1,
    });
    expect(saved.status).toBe(200);
    expect((await stored()).doc).toEqual({ receiptPrinterId: counter, invoicePrinterId: office });
  });

  it("is served by the print API", async () => {
    const app = new Hono();
    mountPrintApi(
      app,
      {
        db: suite.db,
        cfg: { nodeId: brandNodeId(randomUUID()), locale: "es-ES", simplifiedInvoiceLimit: null },
        pairingMode: createPairingMode(),
        readMembership: async () => signedMembershipDoc(1, { signerNodeId: "box", nodes: [] }),
        readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
        layOutSaleReceipt: () => Promise.reject(new Error("No receipt is laid out here")),
        venueLocale: "es-ES",
      },
      noopLog,
    );
    const read = await send(app, "GET", managerCookie);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({
      receiptPrinterId: null,
      invoicePrinterId: null,
      revision: 0,
      departmentReceipts: [],
    });
  });

  it("answers a stored document the code refuses with 500 settings.invalid", async () => {
    await suite.db.delete(settings).where(eq(settings.module, "venue_printers"));
    await suite.db.insert(settings).values({
      module: "venue_printers",
      version: 1,
      revision: 1,
      doc: { receiptPrinterId: "not-an-id", invoicePrinterId: null },
    });
    const response = await send(mountApp(), "GET", managerCookie);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: "settings.invalid",
        params: { module: "venue_printers", field: "receiptPrinterId" },
      },
    });
  });
});
