import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { ALL_MODULES } from "@waitron/composition";
import {
  persons,
  roles,
  VENUE_PRINTERS,
  withTransaction,
  type SettingsDocument,
  type VenuePrinters,
} from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { ensureBuiltInRoles } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ConfigurationTransferTable, WaitronModule } from "@waitron/module";
import { newRowId } from "@waitron/shared";
import { noPrinterDelete } from "../test/no-printer-delete.js";
import { configurationBundle } from "../test/configuration-bundle.js";
import {
  importConfigurationTables,
  validateConfigurationBundle,
  type ConfigurationBundle,
} from "./configuration-transfer.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const PARENTS: ConfigurationTransferTable = { name: "zz_parents", before: ["zz_children"] };
const CHILDREN: ConfigurationTransferTable = {
  name: "zz_children",
  references: ["target_ref"],
  jsonReferences: [{ column: "ids", paths: [["*"]] }],
};
const [A, B, C] = [randomUUID(), newRowId(), randomUUID()];
const refused = (field: string) => ({ code: "setup.request_invalid", params: { field } });

function moduleWith(
  tables: readonly ConfigurationTransferTable[],
  afterImport?: (tx: Parameters<typeof importConfigurationTables>[0]) => Promise<void>,
): WaitronModule {
  return {
    ...ALL_MODULES.find((module) => module.name === "fiscal-none")!,
    name: "synthetic-transfer",
    configurationTransfer: { kind: "tables", tables, ...(afterImport ? { afterImport } : {}) },
  };
}
const scratchModule = moduleWith([PARENTS, CHILDREN]);

function bundleOf(tables: ConfigurationBundle["tables"]): ConfigurationBundle {
  return { ...configurationBundle(), modules: { "synthetic-transfer": 1 }, tables };
}
const importBundle = (bundle: ConfigurationBundle, module = scratchModule) =>
  withTransaction(suite.db, (tx) =>
    importConfigurationTables(tx, bundle, [module], bundle.modules, noPrinterDelete),
  );
const childRow = (fields: Record<string, unknown> = {}) => ({
  id: C,
  parent_id: A,
  target_ref: B,
  ids: JSON.stringify([B, A]),
  ...fields,
});

let administratorId = "";
beforeAll(async () => {
  await suite.db.execute(sql`create table zz_parents (id text primary key, name text)`);
  await suite.db.execute(sql`create table zz_children (id text primary key,
    parent_id text references zz_parents(id), target_ref text, ids text)`);
});
afterAll(async () => {
  await suite.db.execute(sql`drop table zz_children`);
  await suite.db.execute(sql`drop table zz_parents`);
});
beforeEach(async () => {
  await suite.db.execute(sql`delete from zz_children`);
  await suite.db.execute(sql`delete from zz_parents`);
  const [admin] = await seedPersons(suite.db, [
    { displayName: "Admin", role: "admin", passwordHash: "admin-password" },
  ]);
  administratorId = admin!.id;
  await seedVenue(suite.db);
});

it("keeps every id and every value naming one, whatever the UUID's version", async () => {
  const child = childRow();
  await importBundle(bundleOf({ zz_parents: [{ id: A }, { id: B }], zz_children: [child] }));
  expect((await suite.db.execute(sql`select id from zz_parents order by rowid`)).rows).toEqual([
    { id: A },
    { id: B },
  ]);
  expect((await suite.db.execute(sql`select * from zz_children`)).rows).toEqual([child]);
});

it("gives the exporting person's place to the administrator setup made", async () => {
  const bundle = bundleOf({ zz_parents: [{ id: A }], persons: [] });
  bundle.tables.zz_children = [childRow({ target_ref: bundle.sourceOperatorId, ids: null })];
  await importBundle(bundle, moduleWith([{ name: "persons" }, PARENTS, CHILDREN]));
  expect((await suite.db.execute(sql`select target_ref from zz_children`)).rows).toEqual([
    { target_ref: administratorId },
  ]);
});

it("keeps a custom role's id and gives a built-in role's place to the target's own", async () => {
  const [manager, custom] = [randomUUID(), randomUUID()];
  const role = { permissions: "[]", created_at: "2026-11-13T00:00:00Z" };
  await importBundle(
    bundleOf({
      roles: [
        { ...role, id: manager, name: null, built_in_key: "manager" },
        { ...role, id: custom, name: "Accountant", built_in_key: null },
      ],
      zz_parents: [{ id: A }],
      zz_children: [childRow({ target_ref: manager, ids: JSON.stringify([manager, custom]) })],
    }),
    moduleWith([{ name: "roles", before: ["zz_children"] }, PARENTS, CHILDREN]),
  );
  const builtIns = await withTransaction(suite.db, ensureBuiltInRoles);
  expect(builtIns.manager).not.toBe(manager);
  expect(
    (await suite.db.execute(sql`select id, name from roles where built_in_key is null`)).rows,
  ).toEqual([{ id: custom, name: "Accountant" }]);
  expect((await suite.db.execute(sql`select target_ref, ids from zz_children`)).rows).toEqual([
    { target_ref: builtIns.manager, ids: JSON.stringify([builtIns.manager, custom]) },
  ]);
});

describe("an altered file", () => {
  const parents = [{ id: A }, { id: B }];
  it.each<[string, ConfigurationBundle["tables"], string]>([
    ["an id that is not a UUID", { zz_parents: [{ id: "gin" }], zz_children: [] }, "zz_parents.id"],
    [
      "an id in capitals, which no lookup would find",
      { zz_parents: [{ id: A.toUpperCase() }], zz_children: [] },
      "zz_parents.id",
    ],
    [
      "the same id twice in one table",
      { zz_parents: [...parents, { id: A }], zz_children: [] },
      "zz_parents.id",
    ],
    [
      "a reference naming no row",
      { zz_parents: parents, zz_children: [childRow({ target_ref: randomUUID() })] },
      "zz_children.target_ref",
    ],
    [
      "an empty reference",
      { zz_parents: parents, zz_children: [childRow({ target_ref: "" })] },
      "zz_children.target_ref",
    ],
    [
      "a reference that is not text",
      { zz_parents: parents, zz_children: [childRow({ target_ref: 7 })] },
      "zz_children.target_ref",
    ],
    [
      "a listed id naming no row",
      { zz_parents: parents, zz_children: [childRow({ ids: JSON.stringify([randomUUID()]) })] },
      "zz_children.ids",
    ],
  ])("with %s is refused when it is staged", (_what, tables, field) => {
    const bundle = { ...bundleOf(tables), sourceOperatorId: "" };
    expect(() => validateConfigurationBundle(bundle, [scratchModule], bundle.modules)).toThrow(
      expect.objectContaining(refused(field)),
    );
  });

  it.each<[string, ConfigurationBundle["tables"], string]>([
    ["a word", { zz_parents: [{ id: "gin" }], zz_children: [] }, "zz_parents.id"],
    ["a number", { zz_parents: [{ id: 5 }], zz_children: [] }, "zz_parents.id"],
    ["nothing", { zz_parents: [{ name: "No id" }], zz_children: [] }, "zz_parents.id"],
  ])("with %s for an id is refused before a row is touched", async (_what, tables, field) => {
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`insert into zz_parents values ('retained', null)`);
      await expect(
        importConfigurationTables(
          tx,
          bundleOf(tables),
          [scratchModule],
          { "synthetic-transfer": 1 },
          noPrinterDelete,
        ),
      ).rejects.toMatchObject(refused(field));
      expect((await tx.execute(sql`select id from zz_parents`)).rows).toEqual([{ id: "retained" }]);
    });
  });

  it("with the new administrator's id on another person is refused before a row is touched", async () => {
    const person = {
      id: administratorId,
      display_name: "Impostor",
      display_name_folded: "impostor",
      status: "active",
      created_at: "2026-11-13T00:00:00Z",
    };
    const module = moduleWith([{ name: "zz_parents" }, { name: "persons" }]);
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`insert into zz_parents values ('retained', null)`);
      await expect(
        importConfigurationTables(
          tx,
          bundleOf({ zz_parents: [], persons: [person] }),
          [module],
          { "synthetic-transfer": 1 },
          noPrinterDelete,
        ),
      ).rejects.toMatchObject(refused("persons.id"));
      expect((await tx.execute(sql`select id from zz_parents`)).rows).toEqual([{ id: "retained" }]);
    });
    const own = bundleOf({ zz_parents: [], persons: [person] });
    own.sourceOperatorId = administratorId;
    await importBundle(own, module);
    expect(
      await suite.db.select({ id: persons.id, name: persons.displayName }).from(persons),
    ).toEqual([{ id: administratorId, name: "Admin" }]);
  });

  it("with a built-in role's id on a custom role is refused before a row is touched", async () => {
    const { manager } = await withTransaction(suite.db, ensureBuiltInRoles);
    const role = {
      id: manager,
      name: "Accountant",
      built_in_key: null,
      permissions: "[]",
      created_at: "2026-11-13T00:00:00Z",
    };
    const tables = [{ name: "zz_parents" }, { name: "roles" }];
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`insert into zz_parents values ('retained', null)`);
      const before = await tx.select().from(roles);
      await expect(
        importConfigurationTables(
          tx,
          bundleOf({ zz_parents: [], roles: [role] }),
          [moduleWith(tables)],
          { "synthetic-transfer": 1 },
          noPrinterDelete,
        ),
      ).rejects.toMatchObject(refused("roles.id"));
      expect((await tx.execute(sql`select id from zz_parents`)).rows).toEqual([{ id: "retained" }]);
      expect(await tx.select().from(roles)).toEqual(before);
    });
    const own = { ...role, name: null, built_in_key: "manager" };
    await importBundle(bundleOf({ zz_parents: [], roles: [own] }), moduleWith(tables));
    expect(await withTransaction(suite.db, ensureBuiltInRoles)).toMatchObject({ manager });
  });
});

it.each([
  ["target_ref", childRow({ target_ref: B, ids: "[]" })],
  ["ids", childRow({ target_ref: A, ids: JSON.stringify([B]) })],
])("refuses an import that ends with %s naming a row a module removed", async (column, child) => {
  const removes = moduleWith([PARENTS, CHILDREN], async (tx) => {
    await tx.execute(sql`delete from zz_parents where id = ${B}`);
  });
  await expect(
    importBundle(bundleOf({ zz_parents: [{ id: A }, { id: B }], zz_children: [child] }), removes),
  ).rejects.toMatchObject(refused(`zz_children.${column}`));
  expect((await suite.db.execute(sql`select * from zz_children`)).rows).toEqual([]);
});

it("refuses a settings document naming no row of the table it chooses from when staged", () => {
  const module: WaitronModule = {
    ...moduleWith([{ name: "zz_parents" }, { name: "printers" }]),
    settings: [VENUE_PRINTERS],
  };
  const bundle = bundleOf({ zz_parents: [{ id: B }], printers: [{ id: A }] });
  const stage = (invoicePrinterId: string) => {
    const doc = { receiptPrinterId: A, invoicePrinterId };
    bundle.settings = { venue_printers: { version: 1, doc } };
    validateConfigurationBundle(bundle, [module], bundle.modules);
  };
  expect(() => stage(A)).not.toThrow();
  for (const id of [B, C])
    expect(() => stage(id)).toThrow(expect.objectContaining(refused("settings.venue_printers")));
});

it("refuses an import that ends with a settings document naming a row a module removed", async () => {
  const choosesParents: SettingsDocument<VenuePrinters> = {
    ...VENUE_PRINTERS,
    clearMissing: (doc, held) =>
      VENUE_PRINTERS.clearMissing!(doc, (_table, id) => held("zz_parents", id)),
  };
  const module: WaitronModule = {
    ...moduleWith([PARENTS, CHILDREN], async (tx) => {
      await tx.execute(sql`delete from zz_parents where id = ${B}`);
      await tx.execute(sql`insert into zz_children (id) values (${B})`);
    }),
    settings: [choosesParents],
  };
  const bundle = bundleOf({ zz_parents: [{ id: A }, { id: B }], zz_children: [] });
  const doc = { receiptPrinterId: A, invoicePrinterId: B };
  bundle.settings = { venue_printers: { version: 1, doc } };
  await expect(importBundle(bundle, module)).rejects.toMatchObject(
    refused("settings.venue_printers"),
  );
});
