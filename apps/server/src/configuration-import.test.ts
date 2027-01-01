import { useSetupArchiveUpload } from "./testing/setup-archive-upload.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { dirname, join } from "node:path";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { mountSetup } from "./setup-api.js";
import type { WaitronModule } from "@waitron/module";
import { sql } from "drizzle-orm";
import { createCategory, createProduct } from "@waitron/menu";
import { loadKeyRing } from "@waitron/credentials";
import { kitchenStations, products, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { expectedSchemaVersion, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue, type VenueRequest } from "@waitron/provisioning";
import {
  createDepartment,
  createServiceZone,
  setRoutingCell,
  VENUE_SERVICE_CONFIGURATION_TRANSFER,
} from "@waitron/venue-service";
import { schemaVersionsByModule } from "./backup-manifest.js";
import {
  buildConfigurationBundle,
  encodeConfigurationBundle,
  importConfigurationTables,
  validateConfigurationBundle,
  type ConfigurationBundle,
} from "./configuration-transfer.js";
import { ALL_MODULES } from "./modules.js";
import {
  clearStagedConfigurationImport,
  readStagedConfigurationImport,
  stageConfigurationImport,
  stageConfigurationImportFile,
} from "./configuration-import.js";

const dirs: string[] = [];
const receiveArchive = useSetupArchiveUpload();
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 17).toString("base64"),
});
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const bundle: ConfigurationBundle = {
  version: 84,
  contentLanguages: null,
  holidayArea: null,
  bankAccount: null,
  settings: {},
  createdAt: "2026-09-09T00:00:00.000Z",
  sourceOperatorId: "source-admin",
  venue: {
    country: "ES",
    taxId: "B12345678",
    legalName: "Prepared SL",
    taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid",
    name: "Prepared",
    invoiceLocales: ["es-ES"],
    fiscalTerritory: "ES-common",
    addressLine1: "Calle 1",
    addressLine2: null,
    postalCode: "28001",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "06:00:00",
    seriesCode: "F",
    fullSeriesCode: "FF",
    correctiveSeriesCode: "R",
    fullCorrectiveSeriesCode: "RF",
  },
  privacyContact: { privacyNoticeUrl: null, privacyEmail: null },
  modules: { core: 1 },
  tables: { products: [{ id: "00000000-0000-4000-8000-000000000001" }] },
  reconnect: ["printers"],
};
const modules = [
  {
    name: "core",
    version: "0.0.0",
    tier: "mandatory",
    migrations: { name: "core", table: "__drizzle_migrations_db", from: "../db/drizzle" },
    configurationTransfer: { kind: "tables", tables: [{ name: "products" }] },
  } satisfies WaitronModule,
];
const validate = (candidate: ConfigurationBundle) => {
  validateConfigurationBundle(candidate, modules, { core: 1 });
  return Promise.resolve(modules);
};

describe("staged configuration import", () => {
  it.each([
    ["pre-photo-size export", { version: 66 }],
    [
      "pre-canvas-retirement export with an empty canvas list",
      { version: 2, tables: { ...bundle.tables, canvases: [] } },
    ],
    [
      "pre-canvas-retirement export with an authored canvas",
      {
        version: 2,
        tables: { ...bundle.tables, canvases: [{ id: "old-canvas", definition: {} }] },
      },
    ],
    [
      "A725 pre-station-order export with the column",
      {
        version: 3,
        tables: { ...bundle.tables, kitchen_stations: [{ id: "legacy", display_order: 9 }] },
      },
    ],
    ["A725 pre-station-order export without the column", { version: 3 }],
    [
      "A757 pre-status-retirement export with a status",
      {
        version: 4,
        tables: {
          ...bundle.tables,
          table_service_statuses: [{ id: "s1", label: "VIP", color: "#8b5cf6" }],
        },
      },
    ],
    ["A757 pre-status-retirement export without statuses", { version: 4 }],
    [
      "A841 pre-theme-retirement export with a theme",
      {
        version: 5,
        tables: {
          ...bundle.tables,
          tenant_themes: [
            { id: 1, theme: '{"tokens":{}}', updated_at: "2026-10-01T00:00:00.000Z" },
          ],
        },
      },
    ],
    ["A841 pre-theme-retirement export without themes", { version: 5 }],
    [
      "A756 pre-late-flags export with the venue's late flags",
      {
        version: 6,
        tables: {
          ...bundle.tables,
          kitchen_timing_defaults: [
            {
              warm_after_minutes: 5,
              overdue_after_minutes: 10,
              forgotten_after_minutes: 15,
            },
          ],
        },
      },
    ],
    ["A756 pre-late-flags export without them", { version: 6 }],
    [
      "A756 pre-station-changes export with the venue's switch",
      {
        version: 7,
        tables: { ...bundle.tables, service_settings: [{ id: 1, edit_sent_lines: 1 }] },
      },
    ],
    ["A756 pre-station-changes export without it", { version: 7 }],
    ["A980 pre-privacy-contact export with the key", { version: 8 }],
    ["A980 pre-privacy-contact export without it", { version: 8, privacyContact: undefined }],
    ["A1308 4a-i pre-recipe-removal export", { version: 12 }],
    ["A1308 4a-ii pre-menu-list-removal export", { version: 14 }],
    ["export before set-menu configuration", { version: 49 }],
    ["export before theme logos moved to columns", { version: 53 }],
    ["export before set-menu takeaway VAT", { version: 52 }],
    [
      "export still carrying print agents",
      { version: 54, tables: { ...bundle.tables, print_agents: [] } },
    ],
    ["old version", { version: 1 }],
    ["A1308 earlier schema export", { version: 11 }],
    ["previous format before venue-language storage", { version: 15 }],
    [
      "pre-payment-policy-retirement export with the policy",
      { version: 16, tables: { ...bundle.tables, payment_policy: [] } },
    ],
    ["pre-payment-policy-retirement export without it", { version: 16 }],
    ["pre-receipt-policy-retirement export", { version: 17 }],
    ["pre-comp-permissions export", { version: 20 }],
    ["pre-saved-floor-fold export", { version: 21 }],
    ["pre-job-role-move export", { version: 22 }],
    ["pre-today-choice-fold export", { version: 23 }],
    ["pre-menu-document export", { version: 30 }],
    ["pre-menu-rename export", { version: 31 }],
    ["pre-product-unit-column export", { version: 32 }],
    ["pre-option-default-flag export", { version: 33 }],
    ["pre-menu-free-product export", { version: 34 }],
    ["pre-product-declared-facts export", { version: 35 }],
    ["pre-department-columns export", { version: 36 }],
    ["pre-menu-and-category-fold export", { version: 37 }],
    ["pre-department-receipt-columns export", { version: 38 }],
    ["pre-period-staff-list export", { version: 41 }],
    ["pre-photo-fold export", { version: 42 }],
    ["pre-shared-opening-hours export", { version: 43 }],
    ["pre-profile-scope export", { version: 48 }],
    ["export with a separate profile printer table", { version: 50 }],
    ["export before the payments settings switches", { version: 56 }],
    ["export before the full invoice corrective series", { version: 57 }],
    ["export with per-device home settings", { version: 59 }],
    ["export before other card machines", { version: 61 }],
    ["export before Customer menu Online settings", { version: 62 }],
    ["export with service-step settings", { version: 67 }],
    ["export with hex category and product colours", { version: 70 }],
    ["export with editable built-in units", { version: 71 }],
    ["export whose choices of printer stayed behind", { version: 72 }],
    ["export whose published menus stayed behind", { version: 73 }],
    ["export before dated pay", { version: 81 }],
    ["export before yearly work limits", { version: 83 }],
    ["future version", { version: bundle.version + 1 }],
    ["format-9 export", { version: 9, venue: bundle.venue }],
  ])("refuses %s through setup before replacing staged files", async (_label, change) => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    for (const name of [
      "flows/setup/import/artifact",
      "flows/setup/import/key",
      "flows/setup/import/marker.json",
    ]) {
      await mkdir(dirname(join(stateDir, name)), { recursive: true });
      await writeFile(join(stateDir, name), `retained ${name}`);
    }
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive,
        stageConfiguration: (path, passphrase) =>
          stageConfigurationImportFile(stateDir, ring, path, passphrase, validate),
      },
      () => {},
    );
    const artifact = encodeConfigurationBundle(
      { ...bundle, ...change } as unknown as ConfigurationBundle,
      "a strong passphrase",
    );
    const response = await app.request("/setup-api/configuration", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-waitron-export-passphrase": "a strong passphrase",
      },
      body: new Uint8Array(artifact).buffer,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error:
        _label === "future version"
          ? { code: "setup.configuration_newer", params: {} }
          : { code: "setup.configuration_outdated", params: {} },
    });
    expect((await readdir(join(stateDir, "flows/setup/import"))).sort()).toEqual([
      "artifact",
      "key",
      "marker.json",
    ]);
    for (const name of await readdir(join(stateDir, "flows/setup/import")))
      expect(await readFile(join(stateDir, "flows/setup/import", name), "utf8")).toBe(
        `retained flows/setup/import/${name}`,
      );
  });

  it("answers an export running other parts with both lists, before replacing staged files", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    await mkdir(dirname(join(stateDir, "flows/setup/import/marker.json")), { recursive: true });
    await writeFile(join(stateDir, "flows/setup/import/marker.json"), "retained");
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive,
        stageConfiguration: (path, passphrase) =>
          stageConfigurationImportFile(stateDir, ring, path, passphrase, validate),
      },
      () => {},
    );
    const artifact = encodeConfigurationBundle(
      { ...bundle, modules: { "fiscal-verifactu": 1, bookings: 1 } },
      "a strong passphrase",
    );
    const response = await app.request("/setup-api/configuration", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-waitron-export-passphrase": "a strong passphrase",
      },
      body: new Uint8Array(artifact).buffer,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        code: "setup.configuration_parts_differ",
        params: { exportOnly: ["bookings", "fiscal-verifactu"], serverOnly: ["core"] },
      },
    });
    expect(await readdir(join(stateDir, "flows/setup/import"))).toEqual(["marker.json"]);
  });

  it.each([
    ["departments", "tab"],
    ["departments", null],
    ["floor_zones", ["counter"]],
    ["floor_zones", 1],
  ])("refuses malformed %s order start %j before replacing staged files", async (table, value) => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const names = [
      "flows/setup/import/artifact",
      "flows/setup/import/key",
      "flows/setup/import/marker.json",
    ];
    for (const name of names) {
      await mkdir(dirname(join(stateDir, name)), { recursive: true });
      await writeFile(join(stateDir, name), `retained ${name}`);
    }
    const serviceModule = {
      ...modules[0],
      name: "venue-service",
      configurationTransfer: {
        ...VENUE_SERVICE_CONFIGURATION_TRANSFER,
        tables: [...VENUE_SERVICE_CONFIGURATION_TRANSFER.tables, { name: "floor_zones" }],
      },
    } satisfies WaitronModule;
    const candidate: ConfigurationBundle = {
      ...bundle,
      modules: { "venue-service": 1 },
      tables: Object.fromEntries(
        serviceModule.configurationTransfer.tables.map(({ name }) => [
          name,
          name === table ? [{ order_start: value }] : [],
        ]),
      ),
    };
    const app = new Hono();
    mountSetup(
      app,
      {
        environment: "preproduction",
        receiveArchive,
        stageConfiguration: (path, passphrase) =>
          stageConfigurationImportFile(stateDir, ring, path, passphrase, async (decoded) => {
            validateConfigurationBundle(decoded, [serviceModule], { "venue-service": 1 });
            return [serviceModule];
          }),
      },
      () => {},
    );
    const response = await app.request("/setup-api/configuration", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-waitron-export-passphrase": "a strong passphrase",
      },
      body: new Uint8Array(encodeConfigurationBundle(candidate, "a strong passphrase")).buffer,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: `${table}.order_start` } },
    });
    expect((await readdir(join(stateDir, "flows/setup/import"))).sort()).toEqual([
      "artifact",
      "key",
      "marker.json",
    ]);
    for (const name of names)
      expect(await readFile(join(stateDir, name), "utf8")).toBe(`retained ${name}`);
  });

  it.each([
    ["privacyNoticeUrl", "example.com/privacy", "web_address"],
    ["privacyEmail", "privacy@example", "email"],
  ] as const)(
    "refuses a current bundle whose %s is %j before replacing staged files",
    async (field, value, reason) => {
      const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
      dirs.push(stateDir);
      const names = [
        "flows/setup/import/artifact",
        "flows/setup/import/key",
        "flows/setup/import/marker.json",
      ];
      for (const name of names) {
        await mkdir(dirname(join(stateDir, name)), { recursive: true });
        await writeFile(join(stateDir, name), `retained ${name}`);
      }
      const candidate: ConfigurationBundle = {
        ...bundle,
        privacyContact: { ...bundle.privacyContact, [field]: value },
      };
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          receiveArchive,
          stageConfiguration: (path, passphrase) =>
            stageConfigurationImportFile(stateDir, ring, path, passphrase, validate),
        },
        () => {},
      );
      const response = await app.request("/setup-api/configuration", {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-waitron-export-passphrase": "a strong passphrase",
        },
        body: new Uint8Array(encodeConfigurationBundle(candidate, "a strong passphrase")).buffer,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "venue.detail_invalid", params: { field, reason } },
      });
      expect((await readdir(join(stateDir, "flows/setup/import"))).sort()).toEqual([
        "artifact",
        "key",
        "marker.json",
      ]);
      for (const name of names)
        expect(await readFile(join(stateDir, name), "utf8")).toBe(`retained ${name}`);
    },
  );

  it("validates before staging and retains owner-only payloads until explicit cleanup", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const artifact = encodeConfigurationBundle(bundle, "a strong passphrase");
    await expect(
      stageConfigurationImport(stateDir, ring, artifact, "a strong passphrase", validate),
    ).resolves.toEqual({
      venue: bundle.venue,
      modules: ["core"],
      stationsWithoutOutput: [],
      reconnectModules: [],
    });
    await expect(readStagedConfigurationImport(stateDir, ring)).resolves.toEqual(
      expect.objectContaining({ bundle, passphrase: "a strong passphrase" }),
    );
    await expect(readFile(join(stateDir, "flows/setup/import/key"), "utf8")).resolves.not.toContain(
      "a strong passphrase",
    );
    for (const name of [
      "flows/setup/import/artifact",
      "flows/setup/import/key",
      "flows/setup/import/marker.json",
    ]) {
      expect((await stat(join(stateDir, name))).mode & 0o777).toBe(0o600);
    }
    await clearStagedConfigurationImport(stateDir);
    await expect(readFile(join(stateDir, "flows/setup/import/marker.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("writes nothing when the passphrase is wrong", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const artifact = encodeConfigurationBundle(bundle, "a strong passphrase");
    await expect(
      stageConfigurationImport(stateDir, ring, artifact, "wrong passphrase", validate),
    ).rejects.toMatchObject({ code: "recovery.passphrase_invalid" });
    await expect(readFile(join(stateDir, "flows/setup/import/marker.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("writes nothing when the archive contains a table outside the module allowlist", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const artifact = encodeConfigurationBundle(
      { ...bundle, tables: { ...bundle.tables, sales: [] } },
      "a strong passphrase",
    );
    await expect(
      stageConfigurationImport(stateDir, ring, artifact, "a strong passphrase", validate),
    ).rejects.toMatchObject({ code: "setup.request_invalid", params: { field: "tables" } });
    await expect(readFile(join(stateDir, "flows/setup/import/marker.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it.each([
    "hours_week_cells",
    "hours_week_periods",
    "special_date_hours",
    "special_date_hours_periods",
    "station_fallbacks",
  ])("writes nothing when an archive names retired %s", async (retiredTable) => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const withVenueService = [
      {
        ...modules[0]!,
        configurationTransfer: {
          kind: "tables",
          tables: [{ name: "products" }, { name: "kitchen_stations" }],
        },
      } satisfies WaitronModule,
      {
        name: "venue-service",
        version: "0.0.0",
        tier: "mandatory",
        tablesIn: "core",
        configurationTransfer: VENUE_SERVICE_CONFIGURATION_TRANSFER,
      } satisfies WaitronModule,
    ];
    const versions = { core: 1 };
    const tables: ConfigurationBundle["tables"] = Object.fromEntries(
      VENUE_SERVICE_CONFIGURATION_TRANSFER.tables.map((table) => [table.name, []]),
    );
    const valid: ConfigurationBundle = {
      ...bundle,
      modules: versions,
      tables: { ...tables, ...bundle.tables, kitchen_stations: [] },
    };
    const validateWithVenueService = (candidate: ConfigurationBundle) => {
      validateConfigurationBundle(candidate, withVenueService, versions);
      return Promise.resolve(withVenueService);
    };
    const control = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(control);
    await expect(
      stageConfigurationImport(
        control,
        ring,
        encodeConfigurationBundle(valid, "a strong passphrase"),
        "a strong passphrase",
        validateWithVenueService,
      ),
    ).resolves.toMatchObject({ modules: ["core"] });
    await expect(
      stageConfigurationImport(
        stateDir,
        ring,
        encodeConfigurationBundle(
          { ...valid, tables: { ...valid.tables, [retiredTable]: [{ id: "retired" }] } },
          "a strong passphrase",
        ),
        "a strong passphrase",
        validateWithVenueService,
      ),
    ).rejects.toMatchObject({
      code: "setup.request_invalid",
      params: { field: "tables" },
    });
    await expect(readFile(join(stateDir, "flows/setup/import/marker.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  async function stagedDir(sealWith = ring): Promise<string> {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const artifact = encodeConfigurationBundle(bundle, "a strong passphrase");
    await stageConfigurationImport(stateDir, sealWith, artifact, "a strong passphrase", validate);
    return stateDir;
  }

  it("reports nothing staged when no import has been staged", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    await expect(readStagedConfigurationImport(stateDir, ring)).resolves.toBeNull();
  });

  it("refuses a staging marker written in another format version", async () => {
    const stateDir = await stagedDir();
    await mkdir(dirname(join(stateDir, "flows/setup/import/marker.json")), { recursive: true });
    await writeFile(
      join(stateDir, "flows/setup/import/marker.json"),
      JSON.stringify({ version: 2 }),
    );
    await expect(readStagedConfigurationImport(stateDir, ring)).rejects.toThrow(
      "invalid staged configuration import",
    );
  });

  it("surfaces an unreadable staging marker rather than treating it as nothing staged", async () => {
    const stateDir = await stagedDir();
    await mkdir(dirname(join(stateDir, "flows/setup/import/marker.json")), { recursive: true });
    await writeFile(join(stateDir, "flows/setup/import/marker.json"), "not json");
    await expect(readStagedConfigurationImport(stateDir, ring)).rejects.toThrow(SyntaxError);
  });

  it("reads an import staged under the previous credentials key after a rotation", async () => {
    const stateDir = await stagedDir();
    const rotated = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 29).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "2",
      WAITRON_CREDENTIALS_KEY_PREVIOUS: Buffer.alloc(32, 17).toString("base64"),
      WAITRON_CREDENTIALS_KEY_PREVIOUS_VERSION: "1",
    });
    await expect(readStagedConfigurationImport(stateDir, rotated)).resolves.toEqual(
      expect.objectContaining({ bundle, passphrase: "a strong passphrase" }),
    );
  });

  it("refuses an import staged under a credentials key the ring no longer holds", async () => {
    const stateDir = await stagedDir();
    const replaced = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 29).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "2",
    });
    await expect(readStagedConfigurationImport(stateDir, replaced)).rejects.toThrow(
      "invalid staged configuration import key",
    );
  });

  it.each([
    ["another wrapping version", { version: 2 }],
    ["no nonce", { iv: undefined }],
    ["no authentication tag", { tag: 7 }],
    ["no ciphertext", { ciphertext: undefined }],
  ])("refuses a wrapped passphrase with %s", async (_label, change) => {
    const stateDir = await stagedDir();
    const keyPath = join(stateDir, "flows/setup/import/key");
    const wrapped = JSON.parse(await readFile(keyPath, "utf8")) as Record<string, unknown>;
    await mkdir(dirname(keyPath), { recursive: true });
    await writeFile(keyPath, JSON.stringify({ ...wrapped, ...change }));
    await expect(readStagedConfigurationImport(stateDir, ring)).rejects.toThrow(
      "invalid staged configuration import key",
    );
  });

  it("refuses a wrapped passphrase whose authentication tag does not match", async () => {
    const stateDir = await stagedDir();
    const keyPath = join(stateDir, "flows/setup/import/key");
    const wrapped = JSON.parse(await readFile(keyPath, "utf8")) as { tag: string };
    const tag = Buffer.from(wrapped.tag, "base64");
    tag[0] = tag[0]! ^ 0xff;
    await mkdir(dirname(keyPath), { recursive: true });
    await writeFile(keyPath, JSON.stringify({ ...wrapped, tag: tag.toString("base64") }));
    await expect(readStagedConfigurationImport(stateDir, ring)).rejects.toThrow(
      "invalid staged configuration import key",
    );
  });
});

describe("routing cells in a staged import", () => {
  const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

  function venue(taxId: string): VenueRequest {
    return {
      country: "ES",
      taxId,
      legalName: "Prepared SL",
      taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid",
      name: "Prepared",
      invoiceLocales: ["es-ES"],
      fiscalTerritory: "ES-common",
      addressLine1: "Calle 1",
      addressLine2: null,
      postalCode: "28001",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "06:00",
      seriesCode: "F",
      fullSeriesCode: "FF",
      correctiveSeriesCode: "R",
      admin: {
        displayName: "Admin",
        email: `${taxId.toLowerCase()}@example.test`,
        pinHash: fixturePinHash("1234"),
        passwordHash: fixturePasswordHash("a secure password"),
      },
    };
  }

  let prepared:
    | Promise<{ bundle: ConfigurationBundle; versions: Record<string, number>; variant: string }>
    | undefined;
  /** A fresh export holding a category's Every zone cell and a product's zone cell. */
  function exported() {
    prepared ??= (async () => {
      const venueResult = await applyVenue(planVenue(venue("B24681361"), ALL_MODULES), {
        db: source.db,
        modules: ALL_MODULES,
      });
      const variant = await withTransaction(source.db, async (tx) => {
        const department = await createDepartment(tx, {
          name: "Dining room",
        });
        const zone = await createServiceZone(tx, {
          name: "Terrace",
          orderStart: "table",
          departmentId: department.id,
        });
        const [station] = await tx.insert(kitchenStations).values({ name: "Bar" }).returning();
        const category = await createCategory(tx, { name: "Drinks" });
        const product = await createProduct(tx, {
          categoryId: category.id,
          name: "Mojito",
          pricingUnit: "each",
          unitPrice: "7",
        });
        const [large] = await tx
          .insert(products)
          .values({ parentId: product.id, name: "Large", categoryId: null })
          .returning();
        await setRoutingCell(
          tx,
          { row: { kind: "category", categoryId: category.id }, zoneId: null },
          { kind: "no_preparation" },
        );
        await setRoutingCell(
          tx,
          { row: { kind: "product", productId: product.id }, zoneId: zone.id },
          { kind: "station", stationId: station!.id },
        );
        return large!.id;
      });
      const versions = await schemaVersionsByModule(
        { venue: source.db, node: source.node },
        ALL_MODULES,
      );
      const bundle = await buildConfigurationBundle(
        source.db,
        venueResult,
        ALL_MODULES,
        new Date("2026-10-07T10:00:00Z"),
        versions,
      );
      return { bundle, versions, variant };
    })();
    return prepared;
  }

  async function staged(candidate: ConfigurationBundle, versions: Record<string, number>) {
    const stateDir = await mkdtemp(join(tmpdir(), "waitron-config-import-"));
    dirs.push(stateDir);
    const result = stageConfigurationImport(
      stateDir,
      ring,
      encodeConfigurationBundle(candidate, "a strong passphrase"),
      "a strong passphrase",
      (bundle) => {
        validateConfigurationBundle(bundle, ALL_MODULES, versions);
        return Promise.resolve(ALL_MODULES);
      },
    );
    return { stateDir, result };
  }

  it.each([
    ["departments", "active", 0],
    ["floor_zones", "active", 0],
    ["floor_zones", "department_id", "absent-deleted-parent"],
  ])(
    "refuses a deleted hierarchy bundle at staging and import: %s.%s",
    async (table, field, value) => {
      const { bundle, versions } = await exported();
      expect(bundle.tables.routing_cells).toHaveLength(2);
      const control = await staged(bundle, versions);
      await expect(control.result).resolves.toMatchObject({
        modules: expect.arrayContaining(["venue-service"]),
      });
      expect(bundle.tables[table]!.length).toBeGreaterThan(0);
      const candidate = {
        ...bundle,
        tables: {
          ...bundle.tables,
          [table]: bundle.tables[table]!.map((row, index) =>
            index === 0 ? { ...row, [field]: value } : row,
          ),
        },
      };
      const refusal = { code: "setup.request_invalid", params: { field: `${table}.${field}` } };
      const rejected = await staged(candidate, versions);
      await expect(rejected.result).rejects.toMatchObject(refusal);
      expect(await readdir(rejected.stateDir)).toEqual([]);
      await expect(
        applyVenue(planVenue(venue("B24681365"), ALL_MODULES), {
          db: target.db,
          modules: ALL_MODULES,
          beforeCommit: (tx) => importConfigurationTables(tx, candidate, ALL_MODULES, versions),
        }),
      ).rejects.toMatchObject(refusal);
      expect((await target.db.execute(sql`select count(*) count from taxpayer`)).rows).toEqual([
        { count: 0 },
      ]);
    },
  );

  it("a refused routing bundle leaves no venue or cells", async () => {
    const { bundle, versions, variant } = await exported();
    expect(bundle.tables.routing_cells).toHaveLength(2);
    const control = await staged(bundle, versions);
    await expect(control.result).resolves.toMatchObject({
      modules: expect.arrayContaining(["venue-service"]),
    });

    const refused: ConfigurationBundle = {
      ...bundle,
      tables: {
        ...bundle.tables,
        routing_cells: bundle.tables.routing_cells!.map((row) =>
          row.product_id === null ? row : { ...row, product_id: variant },
        ),
      },
    };
    const refusal = {
      code: "setup.request_invalid",
      params: { field: "routing_cells.product_id" },
    };
    const { stateDir, result } = await staged(refused, versions);
    await expect(result).rejects.toMatchObject(refusal);
    expect(await readdir(stateDir)).toEqual([]);

    const request = venue("B24681362");
    await expect(
      applyVenue(planVenue(request, ALL_MODULES), {
        db: target.db,
        modules: ALL_MODULES,
        beforeCommit: (tx) => importConfigurationTables(tx, refused, ALL_MODULES, versions),
      }),
    ).rejects.toMatchObject(refusal);
    const taxpayer = await target.db.execute<{ count: number }>(
      sql`select count(*) as count from taxpayer where tax_id = ${request.taxId}`,
    );
    expect(taxpayer.rows[0]!.count).toBe(0);
    const cells = await target.db.execute<{ count: number }>(
      sql`select count(*) as count from routing_cells`,
    );
    expect(cells.rows[0]!.count).toBe(0);
  });

  it("refuses a deleted department before its routing cell, and writes nothing", async () => {
    const { bundle, versions } = await exported();
    const diningRoom = bundle.tables.departments!.find((row) => row.name === "Dining room")!;
    expect(diningRoom.active).toBe(1);
    const switchedOff: ConfigurationBundle = {
      ...bundle,
      tables: {
        ...bundle.tables,
        departments: bundle.tables.departments!.map((row) =>
          row === diningRoom ? { ...row, active: 0 } : row,
        ),
      },
    };
    const refusal = { code: "setup.request_invalid", params: { field: "departments.active" } };
    const { stateDir, result } = await staged(switchedOff, versions);
    await expect(result).rejects.toMatchObject(refusal);
    expect(await readdir(stateDir)).toEqual([]);

    const request = venue("B24681363");
    await expect(
      applyVenue(planVenue(request, ALL_MODULES), {
        db: target.db,
        modules: ALL_MODULES,
        beforeCommit: (tx) => importConfigurationTables(tx, switchedOff, ALL_MODULES, versions),
      }),
    ).rejects.toMatchObject(refusal);
    const taxpayer = await target.db.execute<{ count: number }>(
      sql`select count(*) as count from taxpayer where tax_id = ${request.taxId}`,
    );
    expect(taxpayer.rows[0]!.count).toBe(0);
    const cells = await target.db.execute<{ count: number }>(
      sql`select count(*) as count from routing_cells`,
    );
    expect(cells.rows[0]!.count).toBe(0);
  });

  it("refuses a deleted department without routing cells, and deleted zones too, and writes nothing", async () => {
    const { bundle, versions } = await exported();
    const diningRoom = bundle.tables.departments!.find((row) => row.name === "Dining room")!;
    expect(diningRoom.active).toBe(1);
    const terrace = bundle.tables.floor_zones!.find((row) => row.name === "Terrace")!;
    const withoutCell: ConfigurationBundle = {
      ...bundle,
      tables: {
        ...bundle.tables,
        departments: bundle.tables.departments!.map((row) =>
          row === diningRoom ? { ...row, active: 0 } : row,
        ),
        routing_cells: bundle.tables.routing_cells!.filter((row) => row.zone_id === null),
      },
    };
    const zoneRefused = await staged(withoutCell, versions);
    const zoneRefusal = await zoneRefused.result.then(
      () => expect.fail("the bundle was accepted"),
      (error: unknown) => error,
    );
    const refusal = { code: "setup.request_invalid", params: { field: "departments.active" } };
    expect(zoneRefusal).toMatchObject({ code: refusal.code });
    expect((zoneRefusal as { params: unknown }).params).toEqual(refusal.params);
    expect(await readdir(zoneRefused.stateDir)).toEqual([]);

    const request = venue("B24681364");
    await expect(
      applyVenue(planVenue(request, ALL_MODULES), {
        db: target.db,
        modules: ALL_MODULES,
        beforeCommit: (tx) => importConfigurationTables(tx, withoutCell, ALL_MODULES, versions),
      }),
    ).rejects.toMatchObject(refusal);
    const taxpayer = await target.db.execute<{ count: number }>(
      sql`select count(*) as count from taxpayer where tax_id = ${request.taxId}`,
    );
    expect(taxpayer.rows[0]!.count).toBe(0);

    const diningRoomZones = new Set(
      withoutCell.tables
        .floor_zones!.filter((row) => row.department_id === diningRoom.id)
        .map((row) => row.id),
    );
    expect(diningRoomZones.has(terrace.id)).toBe(true);
    const zonesOff: ConfigurationBundle = {
      ...withoutCell,
      tables: {
        ...withoutCell.tables,
        floor_zones: withoutCell.tables.floor_zones!.map((row) =>
          diningRoomZones.has(row.id) ? { ...row, active: 0 } : row,
        ),
      },
    };
    const rejected = await staged(zonesOff, versions);
    await expect(rejected.result).rejects.toMatchObject({
      code: "setup.request_invalid",
      params: { field: "floor_zones.active" },
    });
    expect(await readdir(rejected.stateDir)).toEqual([]);
  });

  it("refuses a bundle whose core version is older than this box's as outdated, before any write", async () => {
    const { bundle, versions } = await exported();
    const journal = JSON.parse(
      await readFile(
        new URL("../../../packages/db/drizzle/meta/_journal.json", import.meta.url),
        "utf8",
      ),
    ) as { entries: { tag: string }[] };
    expect(versions.core).toBeGreaterThanOrEqual(1);
    expect(versions.core).toBe(journal.entries.length);
    const older: ConfigurationBundle = {
      ...bundle,
      modules: { ...bundle.modules, core: versions.core! - 1 },
    };
    const { stateDir, result } = await staged(older, versions);
    await expect(result).rejects.toMatchObject({
      code: "setup.configuration_outdated",
      params: {},
    });
    expect(await readdir(stateDir)).toEqual([]);
  });

  it("refuses a bundle naming a part this box does not run as parts that differ, before any write", async () => {
    const { bundle, versions } = await exported();
    expect(versions).not.toHaveProperty("catalogue");
    const old: ConfigurationBundle = {
      ...bundle,
      // Catalogue's migration count just before the squash.
      modules: { ...bundle.modules, catalogue: 36 },
    };
    const { stateDir, result } = await staged(old, versions);
    await expect(result).rejects.toMatchObject({
      code: "setup.configuration_parts_differ",
      params: { exportOnly: ["catalogue"], serverOnly: [] },
    });
    expect(await readdir(stateDir)).toEqual([]);
  });

  it("accepts a fresh bundle whose versions match the journal", async () => {
    const { bundle, versions } = await exported();
    const core = ALL_MODULES.find((module) => module.name === "core")!;
    expect(versions.core).toBe(expectedSchemaVersion(core.migrations!, null));
    expect(bundle.modules.core).toBe(versions.core);
    expect(bundle.tables.routing_cells).toHaveLength(2);
    const { stateDir, result } = await staged(bundle, versions);
    await expect(result).resolves.toMatchObject({
      modules: expect.arrayContaining(["venue-service"]),
    });
    expect((await readdir(join(stateDir, "flows/setup/import"))).sort()).toEqual([
      "artifact",
      "key",
      "marker.json",
    ]);
  });
});
