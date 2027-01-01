import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { loadKeyRing } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enabledModules } from "@waitron/module";
import { sql } from "drizzle-orm";
import { noPrinterDelete } from "../test/no-printer-delete.js";
import { configurationBundle } from "../test/configuration-bundle.js";
import { request } from "../test/first-setup-request.js";
import {
  encodeConfigurationBundle,
  importConfigurationTables,
  validateConfigurationBundle,
} from "./configuration-transfer.js";
import { readStagedConfigurationImport, stageConfigurationImport } from "./configuration-import.js";
import { applyVenue } from "./venue-apply.js";
import { venueFiscalSelection } from "./venue-fiscal.js";
import { planVenue } from "./venue-plan.js";

const menuModule = ALL_MODULES.find((module) => module.name === "menu")!;
const transfer = menuModule.configurationTransfer!;
if (transfer.kind !== "tables") throw new Error("menu must transfer its configuration");
// This fixture replaces menu-owned rows while keeping the venue's core menu rows.
const tables = transfer.tables.map((table) =>
  table.name === "customer_menu_styles" ? { name: table.name } : table,
);
const menu = { ...menuModule, configurationTransfer: { ...transfer, tables } };

function bundleFor(country: string, province: string | null, languages: unknown) {
  const bundle = configurationBundle();
  bundle.venue.country = country;
  bundle.venue.province = province;
  bundle.venue.timeZone = country === "ES" ? "Europe/Madrid" : "Europe/London";
  // Menu has no set of its own, so a copy of its tables alone carries no set version.
  bundle.modules = {};
  bundle.tables = Object.fromEntries(tables.map(({ name }) => [name, []]));
  bundle.tables.customer_menu_styles = [
    {
      id: "96d2e3d4-541c-458c-ba91-4f426069b929",
      name: "Default",
      name_key: "default",
      is_default: 1,
      appearance: "{}",
      updated_at: bundle.createdAt,
    },
  ];
  bundle.contentLanguages = { defaultLanguage: "en", languages } as typeof bundle.contentLanguages;
  return bundle;
}

it.each([
  { province: "Barcelona", languages: ["en", "es"], missing: "ca" },
  { province: "Barcelona", languages: ["en", "ca"], missing: "es" },
  { province: "Balears, Illes", languages: ["en", "es"], missing: "ca" },
  { province: "Valencia", languages: ["en", "es", "ca"], missing: "ca-ES-valencia" },
  { province: "A Coruña", languages: ["en", "es"], missing: "gl" },
  { province: "Madrid", languages: ["en"], missing: "es" },
  { province: null, languages: ["en"], missing: "es" },
])("refuses a $province copy without required $missing", ({ province, languages, missing }) => {
  const bundle = bundleFor("ES", province, languages);
  expect(() => validateConfigurationBundle(bundle, [menu], bundle.modules)).toThrowError(
    expect.objectContaining({ code: "content.language_required", params: { language: missing } }),
  );
});

describe("required languages before configuration replacement", () => {
  const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it("runs the destination check while the previous table rows are still present", async () => {
    await seedPersons(suite.db, {
      displayName: "Admin",
      role: "admin",
      passwordHash: "admin-password",
    });
    await seedVenue(suite.db);
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`create table zz_language_import (id text primary key)`);
      await tx.execute(sql`insert into zz_language_import values ('retained')`);
    });
    try {
      const bundle = configurationBundle();
      // Built from menu, which has no set of its own: no set version to carry.
      bundle.modules = {};
      bundle.tables = { zz_language_import: [{ id: "00000000-0000-4000-8000-000000000001" }] };
      let seen: unknown;
      const module = {
        ...menu,
        name: "synthetic-language-import",
        configurationTransfer: {
          kind: "tables" as const,
          tables: [{ name: "zz_language_import" }],
          beforeImport: async (tx: Parameters<typeof importConfigurationTables>[0]) => {
            seen = (await tx.execute(sql`select id from zz_language_import`)).rows;
          },
        },
      };
      await withTransaction(suite.db, (tx) =>
        importConfigurationTables(tx, bundle, [module], bundle.modules, noPrinterDelete),
      );
      expect(seen).toEqual([{ id: "retained" }]);
      const rows = (await suite.db.execute<{ id: string }>(sql`select id from zz_language_import`))
        .rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]!.id).not.toBe("retained");
    } finally {
      await withTransaction(suite.db, (tx) => tx.execute(sql`drop table zz_language_import`));
    }
  });

  it("keeps the earlier staged artifact when a replacement omits Catalan", async () => {
    const root = await mkdtemp(join(tmpdir(), "a989-stage-"));
    roots.push(root);
    const ring = loadKeyRing({ WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 91).toString("base64") });
    const passphrase = "SYNTHETIC language copy passphrase";
    const valid = bundleFor("ES", "Barcelona", ["en", "ca", "es"]);
    const validate = async (bundle: typeof valid) => {
      validateConfigurationBundle(bundle, [menu], bundle.modules);
      return [menu];
    };
    const artifact = encodeConfigurationBundle(valid, passphrase);
    await stageConfigurationImport(root, ring, artifact, passphrase, validate);
    const files = [
      "flows/setup/import/artifact",
      "flows/setup/import/key",
      "flows/setup/import/marker.json",
    ];
    const before = await Promise.all(files.map((name) => readFile(join(root, name))));
    const replacement = bundleFor("ES", "Barcelona", ["en", "es"]);
    await expect(
      stageConfigurationImport(
        root,
        ring,
        encodeConfigurationBundle(replacement, passphrase),
        passphrase,
        validate,
      ),
    ).rejects.toMatchObject({ code: "content.language_required", params: { language: "ca" } });
    expect(await Promise.all(files.map((name) => readFile(join(root, name))))).toEqual(before);
    expect(await readStagedConfigurationImport(root, ring)).toEqual({
      bundle: valid,
      artifact,
      passphrase,
    });
  });

  it("refuses direct import before replacing menu rows, then imports a valid setting", async () => {
    const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
    await applyVenue(
      planVenue(
        {
          ...request,
          country: "GB",
          taxId: "123456789",

          fiscalTerritory: "GB-vat",
          timeZone: "Europe/London",
          admin: {
            displayName: "Copy owner",
            email: "copy-owner@example.test",
            pinHash: "synthetic-pin-hash",
            passwordHash: "synthetic-password-hash",
          },
        },
        modules,
      ),
      { db: suite.db, modules },
    );
    const read = () =>
      suite.db.execute(
        sql`select json_extract(doc, '$.defaultContentLanguage') as default_language, json_extract(doc, '$.contentLanguages') as languages from settings where module = 'venue'`,
      );
    const before = (await read()).rows;
    expect(before).toHaveLength(1);
    const invalid = bundleFor("ES", "Barcelona", ["en", "es"]);
    await expect(
      withTransaction(suite.db, (tx) =>
        importConfigurationTables(tx, invalid, [menu], invalid.modules, noPrinterDelete),
      ),
    ).rejects.toMatchObject({ code: "content.language_required", params: { language: "ca" } });
    expect((await read()).rows).toEqual(before);
    const valid = bundleFor("ES", "Barcelona", ["en", "es", "ca"]);
    await withTransaction(suite.db, (tx) =>
      importConfigurationTables(tx, valid, [menu], valid.modules, noPrinterDelete),
    );
    expect((await read()).rows).toEqual([
      { default_language: "en", languages: '["en","es","ca"]' },
    ]);
  });

  it("checks the destination province even when the source requires fewer languages", async () => {
    const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
    await applyVenue(
      planVenue(
        {
          ...request,
          country: "GB",
          taxId: "123456789",

          fiscalTerritory: "GB-vat",
          timeZone: "Europe/London",
          province: "Barcelona",
          admin: {
            displayName: "Copy owner",
            email: "copy-owner@example.test",
            pinHash: "synthetic-pin-hash",
            passwordHash: "synthetic-password-hash",
          },
        },
        modules,
      ),
      { db: suite.db, modules },
    );
    await withTransaction(suite.db, (tx) => tx.execute(sql`update taxpayer set country = 'ES'`));
    const before = (await suite.db.execute(sql`select doc from settings where module = 'venue'`))
      .rows;
    const bundle = bundleFor("ES", "Madrid", ["en", "es"]);
    validateConfigurationBundle(bundle, [menu], bundle.modules);
    await expect(
      withTransaction(suite.db, (tx) =>
        importConfigurationTables(tx, bundle, [menu], bundle.modules, noPrinterDelete),
      ),
    ).rejects.toMatchObject({ code: "content.language_required", params: { language: "ca" } });
    expect(
      (await suite.db.execute(sql`select doc from settings where module = 'venue'`)).rows,
    ).toEqual(before);
    expect(
      (
        await suite.db.execute(
          sql`select json_extract(settings.doc, '$.province') as province from settings where settings.module = 'venue'`,
        )
      ).rows,
    ).toEqual([{ province: "Barcelona" }]);
    bundle.contentLanguages!.languages = ["en", "es", "ca"];
    await withTransaction(suite.db, (tx) =>
      importConfigurationTables(tx, bundle, [menu], bundle.modules, noPrinterDelete),
    );
    expect(
      (
        await suite.db.execute(
          sql`select json_extract(doc, '$.contentLanguages') as languages from settings where module = 'venue'`,
        )
      ).rows,
    ).toEqual([{ languages: '["en","es","ca"]' }]);
  });
});

it.each([
  { country: "ES", province: "Barcelona", languages: ["en", "es", "ca"] },
  { country: "ES", province: "Valencia", languages: ["en", "es", "ca-ES-valencia"] },
  { country: "ES", province: "A Coruña", languages: ["en", "es", "gl"] },
  { country: "ES", province: "Madrid", languages: ["en", "es"] },
  { country: "GB", province: "Barcelona", languages: ["en"] },
])("accepts $country/$province with required languages and an English default", (input) => {
  const bundle = bundleFor(input.country, input.province, input.languages);
  const before = structuredClone(bundle);
  validateConfigurationBundle(bundle, [menu], bundle.modules);
  expect(bundle).toEqual(before);
});

it("refuses an absent saved-language policy that would erase required languages", () => {
  const bundle = bundleFor("ES", "Barcelona", []);
  bundle.contentLanguages = null;
  expect(() => validateConfigurationBundle(bundle, [menu], bundle.modules)).toThrowError(
    expect.objectContaining({ code: "content.language_required" }),
  );
});

it.each([
  { default_language: "en", languages: null },
  { default_language: "en", languages: {} },
  { default_language: "en", languages: ["en", 2] },
  { default_language: "en", languages: ["en", "en"] },
  { default_language: "es", languages: ["en"] },
  { default_language: null, languages: ["en"] },
  { default_language: "en", languages: ["en", "not_a_language"] },
  { default_language: "EN", languages: ["EN"] },
])("refuses malformed saved language configuration %j", (row) => {
  const bundle = bundleFor("GB", null, row.languages);
  bundle.contentLanguages = {
    defaultLanguage: row.default_language,
    languages: row.languages,
  } as typeof bundle.contentLanguages;
  expect(() => validateConfigurationBundle(bundle, [menu], bundle.modules)).toThrowError(
    expect.objectContaining({ code: "content.languages_invalid", params: {} }),
  );
});
