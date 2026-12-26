import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { ALL_MODULES } from "@waitron/composition";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { IDENTITY_BOX_TRANSFER } from "@waitron/identity";
import { builtInRoleForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ConfigurationTransferTable, WaitronModule } from "@waitron/module";
import { configurationBundle } from "../test/configuration-bundle.js";
import {
  encodeConfigurationBundle,
  encodeConfigurationBundleAsync,
  exportConfigurationTables,
  importConfigurationTables,
  type BoxBundle,
} from "./configuration-transfer.js";
import { boxScope } from "./go-live-scope.js";

const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const identity = ALL_MODULES.find(({ name }) => name === "identity")!.configurationTransfer!;
const moduleWith = (tables: readonly ConfigurationTransferTable[]): WaitronModule => ({
  ...ALL_MODULES.find(({ name }) => name === "fiscal-none")!,
  name: "synthetic-transfer",
  configurationTransfer: { kind: "tables", tables },
});
const [people] = boxScope(
  [
    {
      ...moduleWith(identity.kind === "tables" ? identity.tables : []),
      boxTransfer: { columns: IDENTITY_BOX_TRANSFER.columns },
    },
  ],
  [],
  { today: "2026-12-26", sessionId: randomUUID(), sameTaxpayer: true },
);
const at = "2026-10-16T11:40:00.000Z";

async function scratch(
  tables: Record<string, string>,
  run: (tx: Transaction) => Promise<void>,
): Promise<void> {
  await withTransaction(source.db, async (tx) => {
    try {
      for (const [name, columns] of Object.entries(tables))
        await tx.execute(sql.raw(`create table ${name} (${columns})`));
      await run(tx);
    } finally {
      for (const name of Object.keys(tables).reverse())
        await tx.execute(sql.raw(`drop table if exists ${name}`));
    }
  });
}

it("keeps a row and empties the columns that named a row left behind", async () => {
  await scratch(
    {
      zz_profiles: "id text primary key, active integer",
      zz_tills: "id text primary key, profile_id text references zz_profiles(id)",
      zz_zones: `id text primary key, till_id text references zz_tills(id), held_at text,
        plain_till_id text, name text`,
      zz_seats: "id text primary key, zone_id text references zz_zones(id)",
    },
    async (tx) => {
      await tx.execute(sql`insert into zz_profiles values ('kept', 1), ('deleted', 0)`);
      await tx.execute(sql`insert into zz_tills values ('here', 'kept'), ('gone', 'deleted')`);
      await tx.execute(sql`insert into zz_zones values
        ('both', 'gone', ${at}, 'gone', 'Bar'), ('one', 'here', ${at}, 'gone', 'Garden'),
        ('none', 'here', ${at}, 'here', 'Hall')`);
      await tx.execute(sql`insert into zz_seats values ('seat', 'both')`);
      const { tables } = await exportConfigurationTables(tx, [
        moduleWith([
          { name: "zz_profiles", leaveBehindWhenFalse: "active" },
          { name: "zz_tills" },
          {
            name: "zz_zones",
            clears: { till_id: ["till_id", "held_at"], plain_till_id: ["plain_till_id"] },
          },
          { name: "zz_seats" },
        ]),
      ]);
      expect(tables.zz_tills).toEqual([{ id: "here", profile_id: "kept" }]);
      expect(tables.zz_zones).toEqual([
        { id: "both", till_id: null, held_at: null, plain_till_id: null, name: "Bar" },
        { id: "one", till_id: "here", held_at: at, plain_till_id: null, name: "Garden" },
        { id: "none", till_id: "here", held_at: at, plain_till_id: "here", name: "Hall" },
      ]);
      expect(tables.zz_seats).toEqual([{ id: "seat", zone_id: "both" }]);
    },
  );
});

it("leaves behind a row whose two-column key names a row left behind, though it clears one", async () => {
  await scratch(
    {
      zz_tills: "id text, slot text, active integer, primary key (id, slot)",
      zz_zones: `id text primary key, till_id text, slot text,
        foreign key (till_id, slot) references zz_tills(id, slot)`,
    },
    async (tx) => {
      await tx.execute(sql`insert into zz_tills values ('till', 'a', 1), ('till', 'b', 0)`);
      await tx.execute(
        sql`insert into zz_zones values ('here', 'till', 'a'), ('gone', 'till', 'b')`,
      );
      const { tables } = await exportConfigurationTables(tx, [
        moduleWith([
          { name: "zz_tills", leaveBehindWhenFalse: "active" },
          { name: "zz_zones", clears: { till_id: ["till_id"] } },
        ]),
      ]);
      expect(tables.zz_zones).toEqual([{ id: "here", till_id: "till", slot: "a" }]);
    },
  );
});

const personRows = async (db: Database) =>
  (await db.execute(sql`select * from persons order by id`)).rows;

it("brings every person as they were, and a suspended one still suspended", async () => {
  const person = (name: string) => ({
    displayName: name,
    pinHash: `pin-${name}`,
    passwordHash: `password-${name}`,
    totpSecret: `totp-${name}`,
    email: `${name}@example.test`,
    emailVerifiedAt: at,
    googleSubject: `google-${name}`,
    passkeyOfferedAt: at,
  });
  await seedPersons(source.db, [
    { ...person("owner"), role: "admin" },
    { ...person("waiter"), role: "staff" },
    { ...person("left"), role: "manager", status: "suspended" },
  ]);
  await seedPersons(target.db, [{ displayName: "Target owner", role: "admin" }]);
  await seedVenue(target.db);

  const { tables } = await exportConfigurationTables(source.db, [people!]);
  const modules = { "synthetic-transfer": 1 };
  const bundle = { ...configurationBundle(), sourceOperatorId: "", modules, tables };
  await withTransaction(target.db, (tx) =>
    importConfigurationTables(tx, bundle, [people!], modules, undefined, { box: true }),
  );
  const before = await personRows(source.db);
  expect(before.map(({ status }) => status).sort()).toEqual(["active", "active", "suspended"]);
  expect(await personRows(target.db)).toEqual(before);
  for (const { id } of before)
    expect(await builtInRoleForTest(target.db, String(id))).toBe(
      await builtInRoleForTest(source.db, String(id)),
    );
});

it("refuses to turn a box copy into a file", async () => {
  const copy: BoxBundle = { ...configurationBundle(), neverAFile: true };
  const refused = { code: "setup.request_invalid", params: { field: "neverAFile" } };
  // @ts-expect-error a box copy is not a bundle a file may hold
  expect(() => encodeConfigurationBundle(copy, "a long passphrase")).toThrow(
    expect.objectContaining(refused),
  );
  await expect(
    // @ts-expect-error a box copy is not a bundle a file may hold
    encodeConfigurationBundleAsync(copy, "a long passphrase"),
  ).rejects.toMatchObject(refused);
});
