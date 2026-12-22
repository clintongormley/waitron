import { worksheetRows, worksheetText } from "./testing/xlsx-rows.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  departmentTransferRequests,
  orderEvents,
  invoiceSeries,
  nodes,
  sales,
  saleVoids,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedNode, seedWorkingOrder, seedVenue } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { adjustments, recordAdjustment } from "@waitron/adjustments";
import { decimal, jobOrigin } from "@waitron/shared";
import { WORKFORCE_MIGRATIONS, WorkforceBackend } from "@waitron/workforce";
import { WORKFORCE_ES_MIGRATIONS } from "@waitron/workforce-es";
import { createDepartment } from "@waitron/venue-service";
import { savePrivacyContact } from "@waitron/provisioning";
import { PERSONAL_DATA_README_WORDS } from "./i18n/personal-data-readme.js";
import { ALL_MODULES } from "./modules.js";
import { mountPersonalDataExportApi, personalDataServerParts } from "./personal-data-export-api.js";
import { regionalLocales } from "./testing/regional-locales.js";

vi.mock("@waitron/shared", async (importOriginal) =>
  (await import("./testing/regional-locales.js")).withRegionalLocales(await importOriginal()),
);
afterEach(() => {
  regionalLocales.supported = false;
});

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS, WORKFORCE_ES_MIGRATIONS],
});
const NODE_ID = "11111111-1111-4111-8111-111111111111";
const PATH = "/management-api/me/personal-data/export";

// Leaves `now` unset, so the route's own clock is exercised.
function mounted(modules: string[], patch: { venueLocale?: string } = {}): Hono {
  const app = new Hono();
  const enabled = ALL_MODULES.filter((m) => modules.includes(m.name));
  mountPersonalDataExportApi(
    app,
    {
      db: suite.db,
      modules: enabled,
      serverParts: personalDataServerParts(enabled, suite.db),
      venueLocale: "en-GB",
      ...patch,
    },
    () => {},
  );
  return app;
}

async function download(
  modules: string[],
  patch: { venueLocale?: string } = {},
  beforeRequest?: (personId: string) => Promise<void>,
): Promise<Record<string, string>> {
  await seedVenue(suite.db);
  const [row] = await seedPersons(suite.db, { displayName: "Martha Canary", role: "staff" });
  await beforeRequest?.(row!.id);
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: row!.id }),
  );
  const response = await mounted(modules, patch).request(PATH, {
    headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/zip");
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  return Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strFromU8(data)]));
}

describe("the own personal-data download", () => {
  it("reads the identity part when identity is enabled", async () => {
    const files = await download(["core", "identity"]);
    expect(Object.keys(files).sort()).toEqual([
      "README.txt",
      "profile.json",
      "sign-in.json",
      "staff-actions.json",
    ]);
    expect(files["profile.json"]).toContain("Martha Canary");
  });

  it("reads only the enabled modules, not every module", async () => {
    const files = await download(["core"]);
    expect(files).toEqual({
      "README.txt": expect.any(String),
      "staff-actions.json": expect.any(String),
    });
  });

  it("adds the working-time record when workforce and an exporter are enabled", async () => {
    await seedVenue(suite.db, {
      name: "Venue",
      invoiceLocales: ["es"],
      timeZone: "Europe/Madrid",
    });
    await suite.db.insert(nodes).values({ id: NODE_ID, name: "Box" });
    const [row] = await seedPersons(suite.db, { displayName: "Martha Canary", role: "staff" });
    await withTransaction(suite.db, (tx) =>
      new WorkforceBackend().clockIn(tx, {
        nodeId: NODE_ID,
        personId: row!.id,
        offsetMinutes: 60,
        origin: jobOrigin("dashboard"),
        at: "2026-01-02T23:30:00.000Z",
      }),
    );
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: row!.id }),
    );
    const response = await mounted(["core", "identity", "workforce", "workforce-es"]).request(
      PATH,
      { headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` } },
    );
    expect(response.status).toBe(200);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Object.hasOwn(files, "time-record.xlsx")).toBe(true);
    // 23:30Z at +60 is 00:30 on the next local day: a UTC reading would print 2026-01-02.
    const sheet = worksheetText(files["time-record.xlsx"]!);
    const from = worksheetRows(sheet).find(
      ([section, key]) => section === "document" && key === "from",
    );
    expect([
      from?.[2] === "2026-01-03",
      sheet.includes(">2026-01-03T00:30:00+01:00<"),
      sheet.includes("2026-01-02"),
    ]).toEqual([true, true, false]);
  });

  it("adds the actions file for a person who authorised a void", async () => {
    await seedVenue(suite.db, {
      name: "Venue",
      invoiceLocales: ["en"],
    });
    const nodeId = await seedNode(suite.db);
    const { deviceId } = await seedDevice(suite.db);
    const [series] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId, code: "TA", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    const [sale] = await suite.db
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId,
        seriesId: series!.id,
        invoiceNumber: 7,
        issuedAt: "2026-10-20T08:00:00.000Z",
        issuedOffsetMinutes: 0,
        total: 1250,
        vatBreakdown: [],
        locale: "en",
        invoiceLocales: ["en"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
      })
      .returning({ id: sales.id });
    const [row] = await seedPersons(suite.db, { displayName: "Martha Canary", role: "staff" });
    await suite.db.insert(saleVoids).values({
      saleId: sale!.id,
      reason: "Wrong table",
      voidedAt: "2026-10-20T09:00:00.000Z",
      voidedBy: row!.id,
    });
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: row!.id }),
    );
    const response = await mounted(["core", "identity"]).request(PATH, {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
    });
    expect(response.status).toBe(200);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Object.keys(files)).toEqual([
      "README.txt",
      "profile.json",
      "sign-in.json",
      "actions.json",
      "staff-actions.json",
    ]);
    expect(JSON.parse(strFromU8(files["actions.json"]!))).toEqual({
      counts: {
        voids: 1,
        refunds: 0,
        drawerOpenings: 0,
        drawerEntries: 0,
        billPayments: 0,
        receiptReprints: 0,
      },
      voids: [{ sale: "TA/7", amount: "12.50", at: "2026-10-20T09:00:00.000Z" }],
      refunds: [],
      drawerOpenings: [],
      drawerEntries: [],
      billPayments: [],
      receiptReprints: [],
    });
    const words = PERSONAL_DATA_README_WORDS.en.files["actions.json"]!;
    expect(strFromU8(files["README.txt"]!)).toContain(
      `- actions.json: ${words.holds} ${words.use}`,
    );
  });

  it("includes service actions and resolved transfers in the ZIP and README", async () => {
    const at = "2026-11-21T19:00:00.000Z";
    const files = await download(["core", "identity", "venue-service"], {}, (personId) =>
      withTransaction(suite.db, async (tx) => {
        const source = await createDepartment(tx, { name: "Counter", orderStart: "table" });
        const destination = await createDepartment(tx, {
          name: "Dining room",
          orderStart: "table",
        });
        const order = await seedWorkingOrder(tx, { orderNumber: 21 });
        await tx.insert(orderEvents).values({
          kind: "dish.cancelled",
          actorId: personId,
          at,
          lineId: "discarded-line",
          fromOrderId: order.id,
        });
        await tx.insert(departmentTransferRequests).values({
          tabId: order.id,
          sourceDepartmentId: source.id,
          destinationDepartmentId: destination.id,
          senderId: personId,
          resolvedBy: personId,
          status: "withdrawn",
          resolvedAt: at,
        });
      }),
    );
    expect(JSON.parse(files["service-actions.json"] ?? "{}")).toHaveProperty(
      "orderEvents.0.kind",
      "dish.cancelled",
    );
    expect(JSON.parse(files["department-transfers.json"] ?? "[]")).toMatchObject([
      { order: 21, status: "withdrawn" },
    ]);
    expect(files["README.txt"]).toContain("- service-actions.json:");
    expect(files["README.txt"]).toContain("- department-transfers.json:");
  });

  it("passes the venue's language and the privacy notice's address to the README", async () => {
    const url = "https://venue.example/privacy";
    const files = await download(["core", "identity"], { venueLocale: "es-ES" }, async () => {
      await withTransaction(suite.db, (tx) =>
        savePrivacyContact(tx, { privacyNoticeUrl: url }, null),
      );
    });
    const readme = files["README.txt"]!.trimEnd().split("\n");
    expect(readme[0]).toBe(PERSONAL_DATA_README_WORDS.es.title.replace("{venue}", "Test SL"));
    expect(readme.at(-1)!.endsWith(url)).toBe(true);
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
    "writes the README in her saved %s once the apps offer it",
    async (language) => {
      regionalLocales.supported = true;
      const files = await download(["core", "identity"], {}, async (personId) => {
        suite.db.run(sql`update persons set locale = ${language} where id = ${personId}`);
      });
      expect(files["README.txt"]!.split("\n")[0]).toBe(
        PERSONAL_DATA_README_WORDS[language].title.replace("{venue}", "Test SL"),
      );
    },
  );

  describe("a person with one comp she asked for", () => {
    async function compAskedFor(personId: string): Promise<void> {
      const order = await seedWorkingOrder(suite.db, {
        source: "dashboard",
        deviceId: null,
        orderNumber: 41,
      });
      await withTransaction(suite.db, (tx) =>
        recordAdjustment(tx, {
          workingOrderId: order!.id,
          line: {
            id: "50000000-0000-4000-8000-000000000001",
            name: "Grilled squid",
            quantity: "2",
            listUnitPriceGross: decimal("12.35"),
            creditedTo: null,
            stage: "served",
          },
          quantity: "1",
          reason: {
            id: "60000000-0000-4000-8000-000000000001",
            name: "Cold dish",
            policy: {
              kind: "comp",
              actions: ["comp"],
              maxPercentBp: null,
              maxAmount: null,
              maxBillComp: null,

              noteRequired: false,
            },
          },
          action: "comp",
          percentBp: null,
          beforeAmount: decimal("9.88"),
          afterAmount: decimal("0.00"),
          reduction: decimal("9.88"),
          nominalValue: decimal("12.35"),
          requestedBy: personId,
          approvedBy: null,
          note: "note for the squid",
          chargeKept: false,
          preparationStarted: null,
        }),
      );
    }

    it("gets her adjustments.json after sign-in.json, listed in the README", async () => {
      const files = await download(["core", "identity", "adjustments"], {}, compAskedFor);
      const [stored] = await suite.db
        .select({ createdAt: adjustments.createdAt })
        .from(adjustments);
      expect(Object.keys(files)).toEqual([
        "README.txt",
        "profile.json",
        "sign-in.json",
        "adjustments.json",
        "staff-actions.json",
      ]);
      expect(JSON.parse(files["adjustments.json"]!)).toEqual({
        counts: { cancel: 0, comp: 1, discount_percent: 0, discount_amount: 0 },
        entries: [
          {
            action: "comp",
            at: stored!.createdAt,
            order: 41,
            item: "Grilled squid",
            quantity: "1.000",
            percent: null,
            takenOff: "9.88",
            listValue: "12.35",
            reason: "Cold dish",
            stage: "served",
            chargeKept: false,
            preparationStarted: null,
            yourPart: ["requested"],
          },
        ],
      });
      const words = PERSONAL_DATA_README_WORDS.en.files["adjustments.json"]!;
      expect(files["README.txt"]).toContain(`- adjustments.json: ${words.holds} ${words.use}`);
    });

    it("gets no adjustments.json when the adjustments module is not enabled", async () => {
      const files = await download(["core", "identity"], {}, compAskedFor);
      expect(Object.keys(files)).toEqual([
        "README.txt",
        "profile.json",
        "sign-in.json",
        "staff-actions.json",
      ]);
      expect(files["README.txt"]).not.toContain("adjustments.json");
    });
  });
});
