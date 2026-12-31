import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  BackupVerificationUnsupported,
  modulesWithSets,
  orderedMigrationSets,
} from "@waitron/module";
import { migrationOptionsFor } from "@waitron/migrations";
import { ALL_MODULES } from "./modules.js";
import { backupVerificationInventory } from "./backup-verification.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(orderedMigrationSets(ALL_MODULES), null),
});

it("covers the actual composition and every migrated data table, including disabled owners", () => {
  const inventory = backupVerificationInventory(ALL_MODULES);
  expect(inventory.map((entry) => entry.module.name)).toEqual(
    ALL_MODULES.filter((module) => module.migrations !== undefined).map((module) => module.name),
  );
  expect(
    inventory.flatMap((entry) => [entry.module.name, ...entry.hosted.map((m) => m.name)]).sort(),
  ).toEqual(ALL_MODULES.map((module) => module.name).sort());
  const declared: string[] = [];
  for (const { module, hosted, verification } of inventory) {
    expect(hosted.map((m) => m.name)).toEqual(
      ALL_MODULES.filter((m) => m.tablesIn === module.name)
        .map((m) => m.name)
        .sort(),
    );
    // A set holding other modules' tables checks them through one combined verification.
    if (hosted.length === 0)
      expect(verification.verifyRestoredData).toBe(module.backup!.verification!.verifyRestoredData);
    expect([...verification.data.tables].sort()).toEqual(
      (module.classification ?? []).map((row) => row.table).sort(),
    );
    for (const entry of module.classification ?? []) {
      if (entry.appendOnly === true)
        expect(verification.data.immutableTables).toContain(entry.table);
    }
    declared.push(...verification.data.tables);
  }
  expect(new Set(declared).size).toBe(declared.length);
  const journals = new Set(modulesWithSets(ALL_MODULES).map((module) => module.migrations.table));
  const actual = [suite.db, suite.node]
    .flatMap((db) =>
      db.all<{ name: string }>(sql`select name from sqlite_schema where type='table'`),
    )
    .map((row) => row.name)
    .filter((name) => !journals.has(name) && name !== "sqlite_sequence");
  expect([...declared].sort()).toEqual(actual.sort());
  const media = ALL_MODULES.find((module) => module.name === "media")!;
  expect(media.tablesIn).toBe("core");
  expect(media.backup!.verification!.data.tables).toEqual(["media_images", "media_blobs"]);
});

it("keeps every table but a node's own in venue.db, the file a spare copies whole", () => {
  const inVenue = suite.db
    .all<{ name: string }>(sql`select name from sqlite_schema where type='table'`)
    .map((row) => row.name);
  const shared = ALL_MODULES.flatMap((module) => module.classification ?? [])
    .filter((entry) => entry.class !== "local")
    .map((entry) => entry.table);
  expect(shared).toEqual(
    expect.arrayContaining([
      ...["before_waitron", "payroll_additions", "time_off_choices"],
      ...["balance_corrections", "payroll_months"],
    ]),
  );
  expect(shared.filter((table) => !inVenue.includes(table))).toEqual([]);
});

it.each(ALL_MODULES.map((module) => module.name))(
  "refuses removal of the actual %s verification owner without any fallback",
  (name) => {
    expect(() => backupVerificationInventory(ALL_MODULES)).not.toThrow();
    const missing = ALL_MODULES.map((module) =>
      module.name === name
        ? {
            ...module,
            backup: { ...module.backup, verification: undefined },
          }
        : module,
    );
    expect(() => backupVerificationInventory(missing)).toThrow(BackupVerificationUnsupported);
    expect(() => backupVerificationInventory(missing)).toThrow(
      expect.objectContaining({ reason: "semantics_missing" }),
    );
  },
);

it("accounts for every non-database source without inventing a media directory", () => {
  const inventory = backupVerificationInventory(ALL_MODULES);
  const sources = inventory.flatMap(({ module }) =>
    (module.backup?.nonDbState ?? []).map((source) => {
      expect(source.kind).toBe("preparation-history");
      return `secrets/module-evidence/${module.name}/${source.source}.json`;
    }),
  );
  const entries = inventory
    .flatMap(({ verification }) => verification.entries)
    .filter((entry) => entry.name.startsWith("secrets/module-evidence/"));
  expect(entries.map((entry) => entry.name).sort()).toEqual(sources.sort());
  expect(new Set(sources).size).toBe(sources.length);
  expect(sources).toEqual(["secrets/module-evidence/fiscal-verifactu/hour-history.json"]);
  const media = ALL_MODULES.find(({ name }) => name === "media")!.backup!.verification!;
  expect(media.entries).toEqual([]);
  expect(media.secrets).toEqual([]);
  expect(media.effects).toEqual([]);
});

it("names an independent check for each declared data effect and leaves activation unattempted", () => {
  const inventory = backupVerificationInventory(ALL_MODULES);
  const effects = inventory.flatMap(({ module, verification }) =>
    verification.effects.map((effect) => {
      if (effect.kind === "data") {
        expect(effect.check).not.toBeNull();
        expect(verification.data.checks).toContain(effect.check);
      } else expect(effect.check).toBeNull();
      return [module.name, effect.id, effect.kind, effect.check];
    }),
  );
  expect(effects).toEqual([
    ["core", "host_series_replacement", "activation", null],
    ["core", "host_first_start", "activation", null],
    ["fiscal-verifactu", "captured_full_chain", "data", "chain"],
    ["fiscal-verifactu", "captured_fiscal_state", "data", "history"],
    ["fiscal-verifactu", "captured_hour_history", "data", "entries"],
    ["fiscal-verifactu", "fresh_installation_identity", "activation", null],
    ["fiscal-verifactu", "fresh_invoice_series", "activation", null],
    ["fiscal-verifactu", "fresh_registration", "activation", null],
    ["fiscal-verifactu", "standby_promotion", "activation", null],
  ]);
});

it("uses the real provider registry for payment credential ownership", () => {
  const owner = backupVerificationInventory(ALL_MODULES).find(
    ({ module }) => module.name === "payments",
  )!.verification;
  expect([...owner.secrets].sort()).toEqual(["vault:payments.stripe", "vault:payments.sumup"]);
  expect(owner.data.checks).toEqual(["data", "immutable"]);
});
