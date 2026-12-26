import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { ALL_MODULES } from "@waitron/composition";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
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
const people = moduleWith([
  ...(identity.kind === "tables" ? identity.tables : []),
  { name: "printers" },
]);
const [boxPeople] = boxScope(
  [
    {
      ...people,
      boxTransfer: {
        columns: {
          persons: {
            columns: [
              "pin_hash",
              "password_hash",
              "totp_secret",
              "email_verified_at",
              "google_subject",
              "passkey_offered_at",
            ],
          },
        },
      },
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

it("keeps a row that named one its own condition kept out", async () => {
  await scratch(
    {
      zz_readers: "id text primary key, provider text",
      zz_tills: "id text primary key, reader_id text references zz_readers(id)",
    },
    async (tx) => {
      await tx.execute(sql`insert into zz_readers values ('s', 'stripe'), ('u', 'sumup')`);
      await tx.execute(sql`insert into zz_tills values ('bar', 's'), ('hall', 'u')`);
      const { tables } = await exportConfigurationTables(tx, [
        moduleWith([
          { name: "zz_readers", onlyWhere: "provider <> 'stripe'" },
          { name: "zz_tills", clears: { reader_id: ["reader_id"] } },
        ]),
      ]);
      expect(tables.zz_tills).toEqual([
        { id: "bar", reader_id: null },
        { id: "hall", reader_id: "u" },
      ]);
    },
  );
});

const receiptPrinter = { active: 1, kind: "receipt" };
const printers: Record<string, unknown>[] = [
  { ...receiptPrinter, name: "Network", transport: "network_tcp", host: "192.0.2.10" },
  { ...receiptPrinter, name: "Off", transport: "network_tcp", host: "192.0.2.12", active: 0 },
  { ...receiptPrinter, name: "USB", transport: "usb", local_key: "USB-1" },
  { ...receiptPrinter, name: "Bluetooth", transport: "bluetooth", local_key: "00:00:5E:00:53:01" },
  { ...receiptPrinter, name: "Cloud", transport: "cloud_poll", poll_id: "source-poll" },
  { ...receiptPrinter, name: "Demo", transport: "usb", local_key: "WAITRON-DEMO-PRINTER" },
  {
    name: "Office",
    active: 1,
    kind: "a4",
    transport: "ipp",
    paper_width: null,
    resolution: null,
    picks_up_receipts: 0,
    picks_up_payment_slips: 0,
    host: "192.0.2.11",
    port: 631,
    resource_path: "/ipp/print",
    document_format: "application/pdf",
    supported_formats: '["application/pdf"]',
    media: "iso_a4_210x297mm",
    resolution_dpi: 300,
  },
];

const rowsOf = async (db: Database, table: string) =>
  (await db.execute(sql`select * from ${sql.identifier(table)} order by id`)).rows;

async function copyPeople(module: WaitronModule, options?: { readonly box?: boolean }) {
  const { tables } = await exportConfigurationTables(source.db, [module]);
  const modules = { "synthetic-transfer": 1 };
  const bundle = { ...configurationBundle(), sourceOperatorId: "", modules, tables };
  await withTransaction(target.db, (tx) =>
    importConfigurationTables(tx, bundle, [module], modules, undefined, options),
  );
}

let targetOwner = "";
beforeEach(async () => {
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
  for (const printer of printers) {
    const row = Object.entries({ id: randomUUID(), ...printer });
    await source.db.execute(sql`insert into printers
      (${sql.join(
        row.map(([column]) => sql.identifier(column)),
        sql`, `,
      )}) values (${sql.join(
        row.map(([, value]) => sql`${value}`),
        sql`, `,
      )})`);
  }
  const [owner] = await seedPersons(target.db, [
    { displayName: "Target owner", role: "admin", passwordHash: "target-password" },
  ]);
  targetOwner = owner!.id;
  await seedVenue(target.db);
});

it("brings every person as they were, and a suspended one still suspended", async () => {
  await copyPeople(boxPeople!, { box: true });
  const before = await rowsOf(source.db, "persons");
  expect(before.map(({ status }) => status).sort()).toEqual(["active", "active", "suspended"]);
  expect(await rowsOf(target.db, "persons")).toEqual(before);
  for (const { id } of before)
    expect(await builtInRoleForTest(target.db, String(id))).toBe(
      await builtInRoleForTest(source.db, String(id)),
    );
});

it("leaves every kind of printer switched as it was", async () => {
  await copyPeople(boxPeople!, { box: true });
  const before = await rowsOf(source.db, "printers");
  expect(before).toHaveLength(printers.length);
  expect(await rowsOf(target.db, "printers")).toEqual(before);
});

it("still suspends people and switches office printers off when importing a file", async () => {
  await copyPeople(people);
  const rows = await rowsOf(target.db, "persons");
  expect(rows).toHaveLength(4);
  for (const { id, status, pin_hash } of rows)
    if (id !== targetOwner)
      expect([status, pin_hash]).toEqual(["suspended", expect.stringMatching(/^disabled-import:/)]);
  expect(rows.find(({ id }) => id === targetOwner)).toMatchObject({
    status: "active",
    password_hash: "target-password",
  });
  const on = (await rowsOf(target.db, "printers")).filter(({ active }) => active === 1);
  expect(on.map(({ name }) => name).sort()).toEqual(["Bluetooth", "Network", "USB"]);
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
