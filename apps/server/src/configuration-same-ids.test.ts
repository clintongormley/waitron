import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { eq, isNull, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  deviceProfiles,
  diningTables,
  floorZones,
  kitchenStations,
  personRoles,
  persons,
  printers,
  roles,
  type Database,
} from "@waitron/db";
import { attachStationPrinterForTest } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  importConfigurationTables,
  planVenue,
  type ConfigurationBundle,
  type VenueRequest,
} from "@waitron/provisioning";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { buildConfigurationBundle } from "./configuration-transfer.js";
import { ALL_MODULES } from "./modules.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

const request = (): VenueRequest => ({
  country: "ES",
  taxId: "B12345674",
  legalName: "Casa Delgado SL",
  taxpayerDomicile: "Calle Mayor 1, Madrid",
  name: "Casa Delgado",
  invoiceLocales: ["es-ES"],
  fiscalTerritory: "ES-common",
  addressLine1: "Calle Mayor 1",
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
    displayName: "Ana",
    email: "ana@example.test",
    pinHash: fixturePinHash("1234"),
    passwordHash: fixturePasswordHash("a secure password"),
  },
});

type Row = Record<string, unknown>;
const rowsIn = (db: Database, table: string) =>
  db.all<Row>(sql`select * from ${sql.identifier(table)}`);

async function prepared() {
  const venue = await applyVenue(planVenue(request(), ALL_MODULES), {
    db: source.db,
    modules: ALL_MODULES,
  });
  const [administrator] = await source.db.select({ id: persons.id }).from(persons);
  const [profile] = await source.db
    .select({ id: deviceProfiles.id })
    .from(deviceProfiles)
    .where(eq(deviceProfiles.starter, "counter"));
  const [station] = await source.db.select({ id: kitchenStations.id }).from(kitchenStations);
  const [zone] = await source.db.select({ id: floorZones.id }).from(floorZones);
  const [manager] = await source.db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.builtInKey, "manager"));
  const [printer, table, custom, luis] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await source.db
    .insert(printers)
    .values({ id: printer, name: "Kitchen", transport: "network_tcp", host: "192.0.2.9" });
  await attachStationPrinterForTest(source.db, station!.id, printer);
  await source.db
    .insert(diningTables)
    .values({ id: table, zoneId: zone!.id, label: "Terrace 1", shortName: "T1" });
  await source.db
    .insert(roles)
    .values({ id: custom, name: "Accountant", nameFolded: "accountant", permissions: [] });
  await source.db.insert(persons).values({
    id: luis,
    displayName: "Luis",
    displayNameFolded: "luis",
    email: "luis@example.test",
    emailFolded: "luis@example.test",
    pinHash: fixturePinHash("4321"),
  });
  await source.db.insert(personRoles).values([
    { personId: luis, roleId: custom },
    { personId: luis, roleId: manager!.id },
  ]);
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  const bundle = await buildConfigurationBundle(
    source.db,
    { ...venue, sourceOperatorId: administrator!.id },
    ALL_MODULES,
    new Date("2026-12-24T12:00:00Z"),
    versions,
  );
  const importVenue = () =>
    applyVenue(planVenue(request(), ALL_MODULES), {
      db: target.db,
      modules: ALL_MODULES,
      beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
    });
  return {
    bundle,
    importVenue,
    administrator: administrator!.id,
    manager: manager!.id,
    kept: {
      printers: printer,
      kitchen_stations: station!.id,
      device_profiles: profile!.id,
      dining_tables: table,
      roles: custom,
      persons: luis,
    },
  };
}

/** Every value of an imported row, linked or not, holding the id of an exported row the target
 * lacks. It finds an id by its shape, in any column. */
function missingIds(bundle: ConfigurationBundle): string[] {
  const names = Object.keys(bundle.tables);
  const idsIn = (db: Database) =>
    new Map(names.flatMap((name) => rowsIn(db, name).map((row) => [row.id, name] as const)));
  const from = idsIn(source.db);
  const held = idsIn(target.db);
  const found = new Set<string>();
  for (const name of names)
    for (const row of rowsIn(target.db, name))
      for (const [column, value] of Object.entries(row))
        for (const id of typeof value === "string" ? (value.match(UUID) ?? []) : [])
          if (from.has(id) && !held.has(id)) found.add(`${name}.${column} -> ${from.get(id)}`);
  return [...found].sort();
}

it("gives every imported row the id it had, and leaves no value naming a row that did not come", async () => {
  const { bundle, importVenue, administrator, manager, kept } = await prepared();
  await importVenue();

  for (const [name, id] of Object.entries(kept))
    expect(
      rowsIn(target.db, name).map((row) => row.id),
      name,
    ).toContain(id);
  const stayed = new Set([
    administrator,
    ...bundle.tables.roles!.filter((row) => row.built_in_key !== null).map((row) => row.id),
  ]);
  for (const [name, rows] of Object.entries(bundle.tables)) {
    const held = new Set(rowsIn(target.db, name).map((row) => row.id));
    const changed = rows.filter(
      (row) => row.id !== undefined && !stayed.has(row.id) && !held.has(row.id),
    );
    // The administrator's own job-role rows are written again for the new administrator.
    expect(
      changed.filter((row) => row.person_id !== administrator),
      name,
    ).toEqual([]);
  }

  const [here] = await target.db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.builtInKey, "manager"));
  expect(here!.id).not.toBe(manager);
  expect(
    (
      await target.db
        .select({ roleId: personRoles.roleId })
        .from(personRoles)
        .where(eq(personRoles.personId, kept.persons))
    )
      .map((row) => row.roleId)
      .sort(),
  ).toEqual([here!.id, kept.roles].sort());
  expect(
    await target.db.select({ id: roles.id }).from(roles).where(isNull(roles.builtInKey)),
  ).toEqual([{ id: kept.roles }]);

  expect(target.db.all(sql`pragma foreign_key_check`)).toEqual([]);
  expect(missingIds(bundle)).toEqual([]);
  await target.db.delete(printers).where(eq(printers.id, kept.printers));
  expect(missingIds(bundle)).toEqual(["kitchen_stations.printer_ids -> printers"]);
});

it("leaves no venue after an import cut off half way, and then imports the same file", async () => {
  const { bundle, importVenue } = await prepared();
  const filled = Object.entries(bundle.tables).filter(
    ([name, rows]) => rows.length > 0 && name !== "roles" && name !== "persons",
  );
  const [table, rows] = filled[Math.floor(filled.length / 2)]!;
  target.db.run(
    sql.raw(`create trigger cut_off before insert on "${table}" when new.id = '${rows[0]!.id}'
      begin select raise(abort, 'cut off half way'); end`),
  );
  try {
    await expect(importVenue()).rejects.toThrow("cut off half way");
  } finally {
    target.db.run(sql`drop trigger cut_off`);
  }

  const [{ file }] = target.db.all<{ file: string }>(
    sql`select file from pragma_database_list where name = 'main'`,
  ) as [{ file: string }];
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    for (const name of ["taxpayer", "nodes", ...Object.keys(bundle.tables)])
      expect(reopened.prepare(`select count(*) as n from "${name}"`).get(), name).toEqual({ n: 0 });
  } finally {
    reopened.close();
  }

  await importVenue();
  expect(rowsIn(target.db, table).map((row) => row.id)).toContain(rows[0]!.id);
  expect(rowsIn(target.db, "taxpayer")).toHaveLength(1);
});
