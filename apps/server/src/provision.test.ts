import { seedBusinessDay, seedWorkingOrder, seedZone } from "@waitron/db/testing/seed.js";
import { clearProvisionFixture } from "./testing/clear-provision-fixture.js";
import { mkdtemp, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql, eq } from "drizzle-orm";
import {
  readDeploymentEnvironment,
  readPracticeMode,
  stampDeployment,
  kitchenStations,
  kitchenPrintJobs,
  printJobs,
  printers,
  dayCutoverChanges,
  settings as businessDaySettingsTable,
  withTransaction,
  type Database,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { VenueRequest } from "@waitron/provisioning";
import { isAppError } from "@waitron/shared";
import { parseModuleConfig } from "@waitron/module";
import { createCategory } from "@waitron/menu";
import { readPaymentsSettings } from "@waitron/payments";
import {
  createDepartment,
  addFloorPlanSet,
  readHolidays,
  readHolidayAreaModel,
  saveHolidayArea,
  setRoutingCell,
} from "@waitron/venue-service";
import { provisionAllocatedTestVenue as provisionVenue } from "./testing/allocated-provision.js";
import { applyHistoricalTestVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { enabledModules } from "@waitron/module";
import { recoverProvisionedVenue, venueModuleConfig } from "./provision.js";
import { readModuleConfig } from "./module-config.js";
import { buildConfigurationBundle, importConfigurationTables } from "./configuration-transfer.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { ALL_MODULES } from "./modules.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { setTipsForTest } from "./testing/payment-settings.js";

const ALL_ENABLED = parseModuleConfig({}, ALL_MODULES);
const ES_CONFIG = venueModuleConfig(ALL_ENABLED, "ES-common");

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return `${String(60_000_000 + nifCounter).padStart(8, "0")}K`;
}

function venueRequest(taxId: string): VenueRequest {
  return {
    country: "ES",
    taxId,
    legalName: "Deli Test SL",
    name: "Main room",
    fiscalTerritory: "ES-common",
    invoiceLocales: ["es-ES"],
    addressLine1: "Calle Mayor 1",
    addressLine2: null,
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    seriesCode: "A",
    correctiveSeriesCode: "R",
    admin: {
      displayName: "Administrator",
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash("dashPass123"),
      email: "owner@example.test",
    },
  };
}

/** `GB-vat` resolves to the no-regime filing module, so it registers no SIF. */
function gbVenueRequest(taxId: string): VenueRequest {
  return {
    ...venueRequest(taxId),
    country: "GB",

    fiscalTerritory: "GB-vat",
    timeZone: "Europe/London",
  };
}

interface FiscalCounts {
  sif: number;
  series: number;
  nodes: number;
  recordCount: number;
}

async function fiscalCounts(db: Database): Promise<FiscalCounts> {
  const [sif, series, nodes, recordCountResult] = await Promise.all([
    db.execute<{ n: number }>(sql`select cast(count(*) as int) as n from verifactu_identities`),
    db.execute<{ n: number }>(sql`select cast(count(*) as int) as n from invoice_series`),
    db.execute<{ n: number }>(sql`select cast(count(*) as int) as n from nodes`),
    db.execute<{ n: number }>(sql`select cast(count(*) as int) as n from verifactu_records`),
  ]);
  return {
    sif: sif.rows[0]!.n,
    series: series.rows[0]!.n,
    nodes: nodes.rows[0]!.n,
    recordCount: recordCountResult.rows[0]!.n,
  };
}

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

afterEach(() => {
  vi.unstubAllEnvs();
});
let stateDir: string;

beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "waitron-provision-"));
});

afterEach(async () => {
  await rm(stateDir, { recursive: true, force: true });
});

function ownerDb(): Database {
  return suite.db;
}

describe("provisionVenue", () => {
  it("starts a new venue with tips enabled", async () => {
    const db = ownerDb();
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    );

    expect((await readPaymentsSettings(db)).doc.tipsEnabled).toBe(true);
  });

  it("keeps a saved choice to turn tips off when setting up the venue", async () => {
    const db = ownerDb();
    await setTipsForTest(db, false);
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    );

    expect((await readPaymentsSettings(db)).doc.tipsEnabled).toBe(false);
  });

  it("rolls back venue creation when saving module selection fails, then retries with its hook", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    const deps = { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir };
    await db.execute(sql`create trigger refuse_module_selection before insert on settings
      when new.module = 'modules' begin select raise(abort, 'probe.modules_refused'); end`);

    try {
      await expect(provisionVenue(deps, request)).rejects.toThrow("probe.modules_refused");
      expect(
        (await db.execute<{ n: number }>(sql`select count(*) as n from taxpayer`)).rows,
      ).toEqual([{ n: 0 }]);
      expect(await fiscalCounts(db)).toEqual({ sif: 0, series: 0, nodes: 0, recordCount: 0 });
    } finally {
      await db.execute(sql`drop trigger refuse_module_selection`);
    }
    await provisionVenue(
      {
        ...deps,
        beforeCommit: async (tx) => {
          await tx.execute(sql`update taxpayer set legal_name = 'Hook Restaurant'
            where id = 1`);
        },
      },
      request,
    );
    expect((await db.execute(sql`select legal_name from taxpayer`)).rows).toEqual([
      { legal_name: "Hook Restaurant" },
    ]);
    expect([...(await readModuleConfig(db)).overrides]).toEqual([
      ["fiscal-verifactu", true],
      ["fiscal-none", false],
    ]);
    expect(await fiscalCounts(db)).toEqual({ sif: 1, series: 4, nodes: 1, recordCount: 0 });
  });

  it("leaves holiday storage empty, while the stored address reads its shipped holidays at once", async () => {
    const db = ownerDb();
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    );

    const { rows } = await db.execute<Record<string, number>>(sql`
      select
        (select cast(count(*) as int) from settings where module = 'venue' and json_type(doc, '$.holidayArea') = 'object') as geographies,
        (select cast(count(*) as int) from special_days) as entries`);
    expect(rows[0]).toEqual({ geographies: 0, entries: 0 });
    const read = await withTransaction(db, async (tx) => ({
      may: await readHolidays(tx, "2026-05-01", "2026-05-31"),
      model: await readHolidayAreaModel(tx),
    }));
    // Madrid's 2026: 1 May everywhere, and 2 May, the Comunidad de Madrid's own day.
    expect(read.may.facts.map(({ date, scope }) => ({ date, scope }))).toEqual([
      { date: "2026-05-01", scope: "national" },
      { date: "2026-05-02", scope: "regional" },
    ]);
    expect(read.may.coverage).toEqual([
      expect.objectContaining({
        provinceCode: "28",
        regionCode: "13",
        nationalRegional: "complete",
        local: "none_entered",
      }),
    ]);
    expect(read.model).toMatchObject({
      venue: { country: "ES", provinceCode: "28", city: "Madrid" },
      localHolidaysPerYear: 2,
      chosen: null,
    });
  });

  it.each(["preproduction", "production"] as const)(
    "names the default department, and its trading name, after the venue when provisioning under %s",
    async (environment) => {
      const db = ownerDb();
      const venue = venueRequest(nextNif());
      venue.name = "Bar Pepe";

      await provisionVenue(
        { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
        { environment, venue },
      );

      const { rows } = await db.execute<{ name: string; trading_name: string }>(
        sql`select name, trading_name from departments where is_default`,
      );
      expect(rows).toEqual([{ name: "Bar Pepe", trading_name: "Bar Pepe" }]);
    },
  );

  it("stamps the environment and mints one venue with three ids, exactly one SIF + series set, and no till", async () => {
    const db = ownerDb();
    expect(await fiscalCounts(db)).toEqual({ sif: 0, series: 0, nodes: 0, recordCount: 0 });

    const result = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    );

    expect(result).not.toHaveProperty("tillId");
    const devices = await db.execute<{ n: number }>(
      sql`select cast(count(*) as int) as n from devices`,
    );
    expect(devices.rows[0]!.n).toBe(0);
    for (const id of [result.nodeId, result.seriesIds[0]]) {
      expect(typeof id).toBe("string");
      expect((id as string).length).toBeGreaterThan(0);
    }
    expect(result.seriesIds).toHaveLength(4);
    expect(result.seeded.map((s) => s.module)).toEqual([
      "menu",
      "venue-service",
      "payments",
      "fiscal-verifactu",
      "adjustments",
    ]);
    const defaults = await db.execute<{ menus: number; periods: number; slots: number }>(sql`
      select
        (select cast(count(*) as int) from menus) as menus,
        (select cast(count(*) as int) from menu_periods p
          join departments d on d.id = p.department_id
          ) as periods,
        (select cast(count(*) as int) from opening_hours s
          join seasons se on se.id = s.season_id and se.starts_on = '12-01'
          join departments d on d.id = s.department_id
          ) as slots`);
    expect(defaults.rows[0]).toEqual({ menus: 1, periods: 1, slots: 7 });

    expect(await readDeploymentEnvironment(db)).toBe("preproduction");

    expect(await fiscalCounts(db)).toEqual({ sif: 1, series: 4, nodes: 1, recordCount: 0 });

    const written = await readModuleConfig(suite.db);
    expect(written.overrides.get("fiscal-none")).toBe(false);
    expect(written.overrides.get("fiscal-verifactu")).toBe(true);
  });

  it("a GB (no-regime) venue mints no SIF/chain and persists module settings disabling fiscal-verifactu", async () => {
    const db = ownerDb();
    const config = venueModuleConfig(ALL_ENABLED, "GB-vat");

    const result = await provisionVenue(
      { ownerDb: db, moduleConfig: config, database: "waitron", stateDir },
      { environment: "preproduction", venue: gbVenueRequest(nextNif()) },
    );

    expect(result.seeded.map((s) => s.module)).toEqual([
      "menu",
      "venue-service",
      "payments",
      "adjustments",
    ]);
    expect(result.seriesIds).toHaveLength(4);
    expect(await fiscalCounts(db)).toEqual({ sif: 0, series: 4, nodes: 1, recordCount: 0 });

    const written = await readModuleConfig(suite.db);
    expect(written.overrides.get("fiscal-verifactu")).toBe(false);
    expect(written.overrides.get("fiscal-none")).toBe(true);
  });

  it("refuses venue provisioning when the fiscal slot is emptied — before minting anything", async () => {
    // `ownerDb` throws on any access, so the slot check must refuse before the database is reached.
    const moduleConfig = parseModuleConfig(
      { modules: { "fiscal-verifactu": false, "fiscal-none": false } },
      ALL_MODULES,
    );
    const ownerDb = new Proxy(
      {},
      {
        get() {
          throw new Error("ownerDb must not be touched");
        },
      },
    ) as never;
    const err = await provisionVenue(
      { ownerDb, moduleConfig, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    ).catch((e: unknown) => e);
    expect(isAppError(err)).toBe(true);
    expect(isAppError(err) && err.code).toBe("module.fiscal_slot_empty");
  });

  it("refuses a second provision of the same NIF and mints no second SIF/chain (the fiscal footgun)", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };

    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    );
    const afterFirst = await fiscalCounts(db);
    expect(afterFirst).toEqual({ sif: 1, series: 4, nodes: 1, recordCount: 0 });

    const error = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    ).catch((e: unknown) => e);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(error) && error.code).toBe("setup.already_provisioned");

    expect(await fiscalCounts(db)).toEqual(afterFirst);
  });

  it("a fresh venue has one active default station and zero routing_cells rows; rerunning provision adds none", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    const counts = async () =>
      (
        await db.execute<Record<string, number>>(sql`
          select
            (select cast(count(*) as int) from kitchen_stations
              where is_default = 1 and active = 1) as default_stations,
            (select cast(count(*) as int) from kitchen_stations) as stations,
            (select cast(count(*) as int) from routing_cells) as cells`)
      ).rows[0];

    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    );
    expect(await counts()).toEqual({ default_stations: 1, stations: 1, cells: 0 });

    const error = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    ).catch((e: unknown) => e);
    expect(isAppError(error) && error.code).toBe("setup.already_provisioned");
    await recoverProvisionedVenue(db, request);
    expect(await counts()).toEqual({ default_stations: 1, stations: 1, cells: 0 });
  });

  it("never runs first setup's import over a venue that holds a kitchen print link: setup is refused as already done and the link and its station stay", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    );
    const [station] = await db
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(eq(kitchenStations.isDefault, true));
    const linkId = await withTransaction(db, async (tx) => {
      const order = await seedWorkingOrder(tx, { label: "Table 8", status: "open" });
      const [printer] = await tx
        .insert(printers)
        .values({ name: "Kitchen", transport: "cloud_poll", pollId: randomUUID() })
        .returning();
      const [job] = await tx
        .insert(printJobs)
        .values({ printerId: printer!.id, payload: new Uint8Array([1, 2, 3]), status: "queued" })
        .returning();
      const [link] = await tx
        .insert(kitchenPrintJobs)
        .values({
          printJobId: job!.id,
          workingOrderId: order.id,
          stationId: station!.id,
          reprint: false,
        })
        .returning();
      return link!.id;
    });
    const beforeCommit = vi.fn(async () => {});

    const error = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir, beforeCommit },
      { ...request, configurationImport: true },
    ).catch((e: unknown) => e);

    expect(isAppError(error) && error.code).toBe("setup.already_provisioned");
    expect(beforeCommit).not.toHaveBeenCalled();
    expect(
      await db
        .select({ id: kitchenPrintJobs.id, stationId: kitchenPrintJobs.stationId })
        .from(kitchenPrintJobs)
        .where(eq(kitchenPrintJobs.id, linkId)),
    ).toEqual([{ id: linkId, stationId: station!.id }]);
    expect(
      await db
        .select({ id: kitchenStations.id })
        .from(kitchenStations)
        .where(eq(kitchenStations.id, station!.id)),
    ).toEqual([{ id: station!.id }]);
  });

  describe("over a database with no taxpayer", () => {
    const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

    it("keeps tips off when the imported venue had tips off", async () => {
      const db = ownerDb();
      const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
      const modules = enabledModules(ALL_MODULES, ES_CONFIG);
      const sourceVenue = {
        ...request.venue,
        admin: { ...request.venue.admin, email: "source@example.test" },
      };
      const exported = await applyHistoricalTestVenue(planVenue(sourceVenue, modules), {
        db: source.db,
        modules,
      });
      await setTipsForTest(source.db, false);
      const bundle = await buildConfigurationBundle(
        source.db,
        exported,
        modules,
        new Date("2026-10-16T11:00:00Z"),
        await schemaVersionsByModule({ venue: source.db, node: source.node }, modules),
      );
      const versions = await schemaVersionsByModule({ venue: db, node: suite.node }, modules);

      await provisionVenue(
        {
          ownerDb: db,
          moduleConfig: ES_CONFIG,
          database: "waitron",
          stateDir,
          beforeCommit: (tx) => importConfigurationTables(tx, bundle, modules, versions),
        },
        { ...request, configurationImport: true },
      );

      expect((await readPaymentsSettings(db)).doc.tipsEnabled).toBe(false);
    });

    it("refuses first setup with a configuration import at commit when the database holds a kitchen print link, which would dangle from its deleted station and its print job from its deleted printer, and keeps the link and its station", async () => {
      const db = ownerDb();
      const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
      const modules = enabledModules(ALL_MODULES, ES_CONFIG);
      const sourceVenue = {
        ...request.venue,
        admin: { ...request.venue.admin, email: "source@example.test" },
      };
      const exported = await applyHistoricalTestVenue(planVenue(sourceVenue, modules), {
        db: source.db,
        modules,
      });
      const bundle = await buildConfigurationBundle(
        source.db,
        exported,
        modules,
        new Date("2026-10-16T11:00:00Z"),
        await schemaVersionsByModule({ venue: source.db, node: source.node }, modules),
      );
      expect(bundle.tables.kitchen_stations!.length).toBeGreaterThan(0);
      const { stationId, linkId } = await withTransaction(db, async (tx) => {
        const [station] = await tx.insert(kitchenStations).values({ name: "Grill" }).returning();
        const order = await seedWorkingOrder(tx, { label: "Table 8", status: "open" });
        const [printer] = await tx
          .insert(printers)
          .values({ name: "Kitchen", transport: "cloud_poll", pollId: randomUUID() })
          .returning();
        const [job] = await tx
          .insert(printJobs)
          .values({ printerId: printer!.id, payload: new Uint8Array([1, 2, 3]), status: "queued" })
          .returning();
        const [link] = await tx
          .insert(kitchenPrintJobs)
          .values({
            printJobId: job!.id,
            workingOrderId: order.id,
            stationId: station!.id,
            reprint: false,
          })
          .returning();
        return { stationId: station!.id, linkId: link!.id };
      });
      expect((await db.execute(sql`select count(*) as n from taxpayer`)).rows).toEqual([{ n: 0 }]);
      const versions = await schemaVersionsByModule({ venue: db, node: suite.node }, modules);
      let dangling: { table: string; parent: string }[] = [];

      const error = await provisionVenue(
        {
          ownerDb: db,
          moduleConfig: ES_CONFIG,
          database: "waitron",
          stateDir,
          beforeCommit: async (tx) => {
            await importConfigurationTables(tx, bundle, modules, versions);
            dangling = (
              await tx.execute<{ table: string; parent: string }>(sql`pragma foreign_key_check`)
            ).rows;
          },
        },
        { ...request, configurationImport: true },
      ).catch((e: unknown) => e);

      expect(error).toMatchObject({
        code: "ERR_SQLITE_ERROR",
        errcode: 787,
        message: "FOREIGN KEY constraint failed",
      });
      expect(dangling.map(({ table, parent }) => `${table} -> ${parent}`).sort()).toEqual([
        "kitchen_print_jobs -> kitchen_stations",
        "print_jobs -> printers",
      ]);
      expect((await db.execute(sql`select count(*) as n from taxpayer`)).rows).toEqual([{ n: 0 }]);
      expect(
        await db
          .select({ id: kitchenPrintJobs.id, stationId: kitchenPrintJobs.stationId })
          .from(kitchenPrintJobs),
      ).toEqual([{ id: linkId, stationId }]);
      expect(await db.select({ id: kitchenStations.id }).from(kitchenStations)).toEqual([
        { id: stationId },
      ]);
    });
  });

  it("recovers the exact committed venue by venue, node and series after a process dies before file publication", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    const minted = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    );

    const recovered = await recoverProvisionedVenue(db, request);

    expect(recovered).toEqual({
      nodeId: minted.nodeId,
      seriesIds: minted.seriesIds,
      seeded: [],
    });
    expect(await fiscalCounts(db)).toEqual({ sif: 1, series: 4, nodes: 1, recordCount: 0 });
  });

  it("refuses recovery when the submitted full invoice series differs from the committed one", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    const minted = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    );

    expect((await recoverProvisionedVenue(db, request)).seriesIds).toEqual(minted.seriesIds);

    await expect(
      recoverProvisionedVenue(db, {
        ...request,
        venue: { ...request.venue, fullSeriesCode: "OTHER" },
      }),
    ).rejects.toMatchObject({ code: "setup.already_provisioned" });
  });

  it("refuses a FOREIGN taxpayer in an occupied database and mints no second taxpayer (§5)", async () => {
    const db = ownerDb();
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    );
    const afterFirst = await fiscalCounts(db);
    const firstTaxpayers = await db.execute<{ n: number }>(
      sql`select cast(count(*) as int) as n from taxpayer`,
    );
    expect(firstTaxpayers.rows[0]!.n).toBe(1);

    const error = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    ).catch((e: unknown) => e);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(error) && error.code).toBe("provisioning.foreign_taxpayer");

    const taxpayer = await db.execute<{ n: number }>(
      sql`select cast(count(*) as int) as n from taxpayer`,
    );
    expect(taxpayer.rows[0]!.n).toBe(1);
    expect(await fiscalCounts(db)).toEqual(afterFirst);
  });

  it("refuses a re-provision of the SAME business in a DIFFERENT casing, BY NAME (§5)", async () => {
    // The second request is in a non-canonical casing, so casing plays no part in the decision.
    const db = ownerDb();
    const nif = nextNif();
    const env = "preproduction" as const;

    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: env, venue: venueRequest(nif) },
    );
    const afterFirst = await fiscalCounts(db);
    expect(afterFirst).toEqual({ sif: 1, series: 4, nodes: 1, recordCount: 0 });

    const nonCanonical = { ...venueRequest(nif), country: "es", taxId: nif.toLowerCase() };
    const error = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: env, venue: nonCanonical },
    ).catch((e: unknown) => e);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(error) && error.code).toBe("setup.already_provisioned");

    const taxpayer = await db.execute<{ n: number }>(
      sql`select cast(count(*) as int) as n from taxpayer`,
    );
    expect(taxpayer.rows[0]!.n).toBe(1);
    expect(await fiscalCounts(db)).toEqual(afterFirst);
  });

  it.each([
    ["Demo", "preproduction", "demo", "demo"],
    ["Preparation", "preproduction", "prepare", "prepare"],
    ["Live", "production", undefined, null],
  ] as const)(
    "saves the chosen mode in the database for %s",
    async (_n, environment, practice, saved) => {
      const db = ownerDb();
      await provisionVenue(
        { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
        { environment, practice, venue: venueRequest(nextNif()) },
      );
      expect(await readDeploymentEnvironment(db)).toBe(environment);
      expect(await readPracticeMode(db)).toBe(saved);
    },
  );

  it.each([
    ["Preparation", "prepare", "prepare"],
    ["Live on a development box", undefined, null],
  ] as const)(
    "saves the mode of the second attempt, %s, over a failed Demo's",
    async (_name, practice, saved) => {
      const db = ownerDb();
      const deps = { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir };
      const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
      const beforeCommit = () => Promise.reject(new Error("the first attempt failed"));
      await expect(
        provisionVenue({ ...deps, beforeCommit }, { ...request, practice: "demo" }),
      ).rejects.toThrow("the first attempt failed");
      expect(await readPracticeMode(db)).toBe("demo");

      await provisionVenue(deps, { ...request, practice });
      expect(await readPracticeMode(db)).toBe(saved);
    },
  );

  it("saves the mode of the attempt that finds the venue already written", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { ...request, practice: "demo" },
    );

    await recoverProvisionedVenue(db, { ...request, practice: "prepare" });
    expect(await readPracticeMode(db)).toBe("prepare");
  });

  it("lets a deployment.already_stamped from a changed environment propagate and mints nothing", async () => {
    const db = ownerDb();
    await stampDeployment(db, "production");

    const error = await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      { environment: "preproduction", venue: venueRequest(nextNif()) },
    ).catch((e: unknown) => e);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(error) && error.code).toBe("deployment.already_stamped");

    expect(await fiscalCounts(db)).toEqual({ sif: 0, series: 0, nodes: 0, recordCount: 0 });
  });
});

describe("clearProvisionFixture", () => {
  it("clears the zone and venue settings", async () => {
    const db = ownerDb();
    await applyHistoricalTestVenue(
      planVenue(venueRequest(nextNif()), enabledModules(ALL_MODULES, ES_CONFIG)),
      { db, modules: enabledModules(ALL_MODULES, ES_CONFIG) },
    );
    const zoneId = randomUUID();
    await withTransaction(db, (tx) => seedZone(tx, { id: zoneId, name: "Terrace" }));
    expect(
      (await db.execute(sql`select id as zone_id from floor_zones where id = ${zoneId}`)).rows,
    ).toEqual([{ zone_id: zoneId }]);

    await clearProvisionFixture(db);

    expect(
      (
        await db.execute(sql`select
      (select count(*) from floor_zones) as zones,
      (select count(*) from settings where module = 'venue') as venue_documents`)
      ).rows,
    ).toEqual([{ zones: 0, venue_documents: 0 }]);
  });

  it("clears a venue's holiday area geography before the venue", async () => {
    const db = ownerDb();
    const request = venueRequest(nextNif());
    request.city = "Vielha e Mijaran";
    request.province = "Lleida";
    await applyHistoricalTestVenue(planVenue(request, enabledModules(ALL_MODULES, ES_CONFIG)), {
      db,
      modules: enabledModules(ALL_MODULES, ES_CONFIG),
    });
    await withTransaction(db, async (tx) => {
      await saveHolidayArea(tx, { areaKey: "aran" });
    });

    await clearProvisionFixture(db);

    const { rows } = await db.execute<Record<string, number>>(sql`
      select
        (select cast(count(*) as int) from special_days) as entries,
        (select cast(count(*) as int) from settings where module = 'venue' and json_type(doc, '$.holidayArea') = 'object') as geographies,
        (select cast(count(*) as int) from settings where module = 'venue') as venue_documents`);
    expect(rows[0]).toEqual({ entries: 0, geographies: 0, venue_documents: 0 });
  });

  it("clears a venue holding special days before their owners", async () => {
    const db = ownerDb();
    await applyHistoricalTestVenue(
      planVenue(venueRequest(nextNif()), enabledModules(ALL_MODULES, ES_CONFIG)),
      { db, modules: enabledModules(ALL_MODULES, ES_CONFIG) },
    );
    await withTransaction(db, async (tx) => {
      await tx
        .insert(kitchenStations)
        .values({ name: "Restaurant pass" })
        .returning({ id: kitchenStations.id });
      await tx.insert(kitchenStations).values({ name: "Bar" });
      const day = randomUUID();
      await tx.execute(sql`insert into special_days (id, name, repeats_yearly)
        values (${day}, 'Christmas Eve', 0)`);
      await tx.execute(sql`insert into special_day_dates (id, special_day_id, date, closed_all_day)
        values (${randomUUID()}, ${day}, '2026-12-24', 0)`);
    });

    await clearProvisionFixture(db);

    const { rows } = await db.execute<Record<string, number>>(sql`
      select
        (select cast(count(*) as int) from special_days) as special_days,
        (select cast(count(*) as int) from special_day_dates) as special_day_dates,
        (select cast(count(*) as int) from departments) as departments,
        (select cast(count(*) as int) from kitchen_stations) as stations,
        (select cast(count(*) as int) from settings where module = 'venue') as venue_documents`);
    expect(rows[0]).toEqual({
      special_days: 0,
      special_day_dates: 0,
      departments: 0,
      stations: 0,
      venue_documents: 0,
    });
  });
  it("clears a venue's special days, their dates and paint before the venue", async () => {
    const db = ownerDb();
    await applyHistoricalTestVenue(
      planVenue(venueRequest(nextNif()), enabledModules(ALL_MODULES, ES_CONFIG)),
      { db, modules: enabledModules(ALL_MODULES, ES_CONFIG) },
    );

    const [fiesta, date, day] = [randomUUID(), randomUUID(), randomUUID()];
    await withTransaction(db, async (tx) => {
      await tx.execute(sql`insert into special_days (id, name, repeats_yearly)
        values (${fiesta}, 'Fiesta', 1)`);
      await tx.execute(sql`insert into special_day_dates (id, special_day_id, date, closed_all_day)
        values (${date}, ${fiesta}, '2026-08-15', 0)`);
      const department = await createDepartment(tx, { name: "Restaurant" });
      await tx.execute(sql`insert into opening_hours (id, special_day_date_id, department_id, kind, period_id, starts_at, ends_at)
        values (${day}, ${date}, ${department.id}, 'closed', null, '12:00:00', '16:00:00')`);
    });
    expect((await db.execute(sql`select id from opening_hours where id = ${day}`)).rows).toEqual([
      { id: day },
    ]);

    await clearProvisionFixture(db);

    const { rows } = await db.execute<Record<string, number>>(sql`
      select
        (select cast(count(*) as int) from special_days) as special_days,
        (select cast(count(*) as int) from special_day_dates) as dates,
        (select cast(count(*) as int) from opening_hours) as paint,
        (select cast(count(*) as int) from settings where module = 'venue') as venue_documents`);
    expect(rows[0]).toEqual({ special_days: 0, dates: 0, paint: 0, venue_documents: 0 });
  });

  it("clears a department's floor plan sets before the department and the venue", async () => {
    const db = ownerDb();
    await applyHistoricalTestVenue(
      planVenue(venueRequest(nextNif()), enabledModules(ALL_MODULES, ES_CONFIG)),
      { db, modules: enabledModules(ALL_MODULES, ES_CONFIG) },
    );

    await withTransaction(db, async (tx) => {
      const department = await createDepartment(tx, {
        name: "Restaurant",
      });
      await addFloorPlanSet(tx, { departmentId: department.id, name: "Standard" });
    });

    await clearProvisionFixture(db);

    const { rows } = await db.execute<Record<string, number>>(sql`
      select
        (select cast(count(*) as int) from floor_plan_sets) as sets,
        (select cast(count(*) as int) from departments) as departments,
        (select cast(count(*) as int) from settings where module = 'venue') as venue_documents`);
    expect(rows[0]).toEqual({ sets: 0, departments: 0, venue_documents: 0 });
  });

  it("clears a venue's routing cells before its stations", async () => {
    const db = ownerDb();
    await applyHistoricalTestVenue(
      planVenue(venueRequest(nextNif()), enabledModules(ALL_MODULES, ES_CONFIG)),
      { db, modules: enabledModules(ALL_MODULES, ES_CONFIG) },
    );
    await withTransaction(db, async (tx) => {
      const [bar] = await tx
        .insert(kitchenStations)
        .values({ name: "Bar" })
        .returning({ id: kitchenStations.id });
      const folder = await createCategory(tx, { name: "Drinks" });
      await setRoutingCell(
        tx,
        { row: { kind: "category", categoryId: folder.id }, zoneId: null },
        { kind: "station", stationId: bar!.id },
      );
    });

    await clearProvisionFixture(db);

    const { rows } = await db.execute<Record<string, number>>(sql`
      select
        (select cast(count(*) as int) from routing_cells) as cells,
        (select cast(count(*) as int) from kitchen_stations) as stations`);
    expect(rows[0]).toEqual({ cells: 0, stations: 0 });
  });
});

describe("recoverProvisionedVenue — refusals", () => {
  it("refuses with setup.already_provisioned when no committed venue matches the request", async () => {
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };

    await expect(recoverProvisionedVenue(ownerDb(), request)).rejects.toMatchObject({
      code: "setup.already_provisioned",
    });
  });

  it("refuses with setup.already_provisioned when the committed series codes differ from the request's", async () => {
    const db = ownerDb();
    const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
    await provisionVenue(
      { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
      request,
    );

    await expect(
      recoverProvisionedVenue(db, {
        ...request,
        venue: { ...request.venue, seriesCode: "B" },
      }),
    ).rejects.toMatchObject({ code: "setup.already_provisioned" });
    await expect(
      recoverProvisionedVenue(db, {
        ...request,
        venue: { ...request.venue, correctiveSeriesCode: "S" },
      }),
    ).rejects.toMatchObject({ code: "setup.already_provisioned" });
  });
});

it("refuses setup/configuration replacement of a venue with dated history without clearing its timeline", async () => {
  const db = ownerDb();
  const request = { environment: "preproduction" as const, venue: venueRequest(nextNif()) };
  await provisionVenue(
    { ownerDb: db, moduleConfig: ES_CONFIG, database: "waitron", stateDir },
    request,
  );

  await seedBusinessDay(db, { dayCutover: "03:00:00" });
  await db
    .insert(dayCutoverChanges)
    .values([{ effectiveBusinessDay: "2099-01-01", dayCutover: "07:00:00" }]);
  await db
    .update(businessDaySettingsTable)
    .set({ revision: 5 })
    .where(eq(businessDaySettingsTable.module, "business_day"));
  const rows = await db.select().from(dayCutoverChanges);
  const settings = await db
    .select({ revision: businessDaySettingsTable.revision })
    .from(businessDaySettingsTable)
    .where(eq(businessDaySettingsTable.module, "business_day"));
  const fiscal = await fiscalCounts(db);
  let imported = false;
  await expect(
    provisionVenue(
      {
        ownerDb: db,
        moduleConfig: ES_CONFIG,
        database: "waitron",
        stateDir,
        beforeCommit: async () => {
          imported = true;
        },
      },
      { ...request, configurationImport: true },
    ),
  ).rejects.toMatchObject({ code: "setup.already_provisioned" });
  expect(imported).toBe(false);
  expect(await db.select().from(dayCutoverChanges)).toEqual(rows);
  expect(
    await db
      .select({ revision: businessDaySettingsTable.revision })
      .from(businessDaySettingsTable)
      .where(eq(businessDaySettingsTable.module, "business_day")),
  ).toEqual(settings);
  expect(await fiscalCounts(db)).toEqual(fiscal);
});
