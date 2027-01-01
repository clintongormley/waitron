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
  products,
  roles,
  sectionMembers,
  translationSources,
  withTransaction,
} from "@waitron/db";
import { attachStationPrinterForTest } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createMenu,
  createProduct,
  listTranslationGapCounts,
  resolveTranslationCells,
  saveMenuStructure,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ConfigurationBundle } from "@waitron/provisioning";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { missingIds, rowsIn } from "./testing/missing-ids.js";
import { practiceVenue, setUpImporting } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function prepared() {
  const { administrator, exported, importInto } = await practiceVenue(source);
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
  const [printer, table, custom, lewis] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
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
    id: lewis,
    displayName: "Lewis",
    displayNameFolded: "lewis",
    email: "lewis@example.test",
    emailFolded: "lewis@example.test",
    pinHash: fixturePinHash("4321"),
  });
  await source.db.insert(personRoles).values([
    { personId: lewis, roleId: custom },
    { personId: lewis, roleId: manager!.id },
  ]);
  const bundle = await exported();
  const importVenue = () => setUpImporting(target, importInto(bundle));
  return {
    bundle,
    importVenue,
    administrator,
    manager: manager!.id,
    kept: {
      printers: printer,
      kitchen_stations: station!.id,
      device_profiles: profile!.id,
      dining_tables: table,
      roles: custom,
      persons: lewis,
    },
  };
}

const missing = ({ tables }: ConfigurationBundle) =>
  missingIds(Object.keys(tables), source.db, target.db);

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
  expect(missing(bundle)).toEqual([]);
  await target.db.delete(printers).where(eq(printers.id, kept.printers));
  expect(missing(bundle)).toEqual(["kitchen_stations.printer_ids -> printers"]);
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

it("leaves no imported name out of date, whatever this venue's names were before", async () => {
  const { exported, importInto } = await practiceVenue(source);
  const names = { es: "ES one", en: "EN one" };
  const memberId = randomUUID();
  const { id: productId } = await withTransaction(source.db, async (tx) => {
    const holder = await createMenu(tx, { name: "STAFF holder" });
    const child = await createMenu(tx, { name: "STAFF child", names: { es: "ES child" } });
    const folder = { showAsFolder: true, overrides: { names } };
    await saveMenuStructure(tx, holder.id, {
      rows: [{ id: memberId, kind: "include", menuId: child.id, folder }],
      prices: [],
    });
    return createProduct(tx, {
      name: "STAFF dish",
      customerName: names,
      categoryId: null,
      unitId: null,
      unitPrice: "1.00",
    });
  });
  const importRows = importInto(await exported());
  const read = () =>
    withTransaction(target.db, async (tx) => {
      const refs = [
        { kind: "product", id: productId },
        { kind: "included_menu", id: memberId },
      ] as const;
      const { cells } = await resolveTranslationCells(
        tx,
        refs.map((ref) => ({ ...ref, language: "en", field: "name" })),
        { fallbackLanguage: "es", required: ["es"] },
      );
      const config = { defaultLanguage: "es", languages: ["en"] };
      const [count] = await listTranslationGapCounts(tx, config);
      return { cells: cells.map(({ text, was }) => [text, was]), outOfDate: count!.outOfDate };
    });

  await setUpImporting(target, importRows);
  for (const edited of [
    { es: "ES two", en: "EN two" },
    { es: "ES two", en: "EN one" },
    { es: "ES three", en: "EN one" },
  ]) {
    await target.db
      .update(products)
      .set({ customerName: edited })
      .where(eq(products.id, productId));
    await target.db
      .update(sectionMembers)
      .set({ folderNames: edited })
      .where(eq(sectionMembers.id, memberId));
  }
  const old = ["EN one", "ES two"];
  expect(await read()).toEqual({ cells: [old, old], outOfDate: 2 });

  await withTransaction(target.db, importRows);
  expect(await target.db.select().from(translationSources)).toEqual([]);
  const current = ["EN one", undefined];
  expect(await read()).toEqual({ cells: [current, current], outOfDate: undefined });
});
