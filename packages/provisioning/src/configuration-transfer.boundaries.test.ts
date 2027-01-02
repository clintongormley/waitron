import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { menus, readVenueSettings, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { fakeSetlessModule } from "@waitron/module/src/testing/fake-module.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  enabledModules,
  modulesWithSets,
  type ConfigurationTransferTable,
  type WaitronModule,
} from "@waitron/module";
import { sql } from "drizzle-orm";
import { noPrinterDelete } from "../test/no-printer-delete.js";
import { configurationBundle } from "../test/configuration-bundle.js";
import { request } from "../test/first-setup-request.js";
import { encryptArtifact } from "./artifact-cipher.js";
import { packArchive } from "./backup-archive.js";
import { applyVenue } from "./venue-apply.js";
import { planVenue } from "./venue-plan.js";
import { venueFiscalSelection } from "./venue-fiscal.js";
import {
  buildConfigurationBundle,
  decodeConfigurationBundle,
  encodeConfigurationBundle,
  exportConfigurationTables,
  importConfigurationTables,
  validateConfigurationBundle,
} from "./configuration-transfer.js";
import { buildMenuDocument, readDefaultMenuId } from "@waitron/menu";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const passphrase = "SYNTHETIC transfer passphrase";
const invalid = (field: string) => ({ code: "setup.request_invalid", params: { field } });
const unreadable = { code: "setup.configuration_unreadable", params: {} };
function moduleWith(tables: readonly ConfigurationTransferTable[]): WaitronModule {
  return {
    ...ALL_MODULES.find((module) => module.name === "fiscal-none")!,
    name: "synthetic-transfer",
    configurationTransfer: { kind: "tables", tables },
  };
}
async function scratch(run: (tx: Transaction) => Promise<void>) {
  await withTransaction(suite.db, async (tx) => {
    try {
      await run(tx);
    } finally {
      await tx.execute(sql`drop table if exists zz_children`);
      await tx.execute(sql`drop table if exists zz_parents`);
    }
  });
}

function encryptedConfiguration(value: unknown) {
  return encryptArtifact(
    packArchive([{ name: "configuration.json", bytes: Buffer.from(JSON.stringify(value)) }]),
    passphrase,
  );
}

it.each([
  { value: null },
  { value: [] },
  { value: { ...configurationBundle(), createdAt: "bad-date" } },
  { value: { ...configurationBundle(), modules: { module: -1 } } },
  { value: { ...configurationBundle(), reconnect: [3] } },
  {
    value: {
      ...configurationBundle(),
      venue: { ...configurationBundle().venue, taxpayerDomicile: 7 },
    },
  },
  {
    value: {
      ...configurationBundle(),
      venue: { ...configurationBundle().venue, invoiceLocales: [] },
    },
  },
  { value: { ...configurationBundle(), tables: [] } },
  ...[
    undefined,
    [],
    { adjustments: { doc: {} } },
    { adjustments: { version: 0, doc: {} } },
    { adjustments: { version: 1.5, doc: {} } },
    { adjustments: { version: 1, doc: [] } },
    { adjustments: { version: 1, doc: null } },
  ].map((settings) => ({ value: { ...configurationBundle(), settings } })),
  {
    value: Object.fromEntries(
      Object.entries(configurationBundle()).filter(([key]) => key !== "privacyContact"),
    ),
  },
  { value: { ...configurationBundle(), privacyContact: "x" } },
  { value: { ...configurationBundle(), privacyContact: [] } },
  {
    value: { ...configurationBundle(), privacyContact: { privacyNoticeUrl: null } },
  },
  {
    value: {
      ...configurationBundle(),
      privacyContact: { privacyNoticeUrl: 5, privacyEmail: null },
    },
  },
])("refuses malformed encrypted configuration as unreadable ($value)", ({ value }) => {
  const artifact = encryptedConfiguration(value);
  expect(() => decodeConfigurationBundle(artifact, passphrase)).toThrow(
    expect.objectContaining(unreadable),
  );
});

it.each([
  {
    fields: { contentLanguages: undefined },
    error: { code: "content.languages_invalid" },
  },
  {
    fields: { contentLanguages: { defaultLanguage: "en", languages: ["es"] } },
    error: { code: "content.languages_invalid" },
  },
  { fields: { holidayArea: { country: "GB" } }, error: invalid("holidayArea") },
])("identifies invalid venue settings in an encrypted file ($fields)", ({ fields, error }) => {
  const value = { ...configurationBundle(), ...fields };
  const artifact = encryptedConfiguration(value);
  expect(() => decodeConfigurationBundle(artifact, passphrase)).toThrow(
    expect.objectContaining(error),
  );
});

it("refuses a configuration format newer than this box's as newer software", () => {
  const artifact = encryptArtifact(
    packArchive([
      {
        name: "configuration.json",
        bytes: Buffer.from(JSON.stringify({ version: configurationBundle().version + 1 })),
      },
    ]),
    passphrase,
  );
  expect(() => decodeConfigurationBundle(artifact, passphrase)).toThrow(
    expect.objectContaining({ code: "setup.configuration_newer", params: {} }),
  );
});

it.each([
  {},
  { version: 2 },
  { ...configurationBundle(), version: 84 },
  { ...configurationBundle(), version: 80 },
  { ...configurationBundle(), version: 79 },
  { ...configurationBundle(), version: 78 },
  { ...configurationBundle(), version: 77 },
  { ...configurationBundle(), version: 75 },
  { ...configurationBundle(), version: 74 },
  { ...configurationBundle(), version: 64 },
  { ...configurationBundle(), version: 54 },
  { ...configurationBundle(), version: 47 },
  { ...configurationBundle(), version: 46 },
  { ...configurationBundle(), version: 45 },
  { ...configurationBundle(), version: 29 },
  { ...configurationBundle(), version: 28 },
  { ...configurationBundle(), version: 27 },
  { ...configurationBundle(), version: 25 },
  { ...configurationBundle(), version: 24 },
  { ...configurationBundle(), version: 16 },
  { ...configurationBundle(), version: 13 },
  { ...configurationBundle(), version: 12 },
  { ...configurationBundle(), version: 10 },
  { ...configurationBundle(), version: 8 },
])("refuses an obsolete configuration format: %j", (value) => {
  const artifact = encryptedConfiguration(value);
  expect(() => decodeConfigurationBundle(artifact, passphrase)).toThrow(
    expect.objectContaining({ code: "setup.configuration_outdated" }),
  );
});

it.each([
  [{ name: "other.json", bytes: Buffer.from("{}") }],
  [{ name: "configuration.json", bytes: Buffer.from("{") }],
  [
    { name: "configuration.json", bytes: Buffer.from("{}") },
    { name: "extra", bytes: Buffer.from("extra") },
  ],
])("refuses a changed archive entry or malformed JSON as unreadable", (...entries) => {
  const artifact = encryptArtifact(packArchive(entries), passphrase);
  expect(() => decodeConfigurationBundle(artifact, passphrase)).toThrow(
    expect.objectContaining(unreadable),
  );
});

it("requires a usable passphrase and keeps the complete decoded configuration", () => {
  expect(() => encodeConfigurationBundle(configurationBundle(), "short")).toThrow(
    expect.objectContaining(invalid("passphrase")),
  );
  expect(
    decodeConfigurationBundle(
      encodeConfigurationBundle(configurationBundle(), passphrase),
      passphrase,
    ),
  ).toEqual(configurationBundle());
});

it.each([
  { declarations: [{ name: "zz_parents" }, { name: "zz_parents" }], field: "table:zz_parents" },
  { declarations: [{ name: "Bad-name" }], field: "table:Bad-name" },
  { declarations: [{ name: "zz_parents", before: ["missing"] }], field: "table:missing" },
  {
    declarations: [
      { name: "zz_parents", before: ["zz_children"] },
      { name: "zz_children", before: ["zz_parents"] },
    ],
    field: "table:zz_parents",
  },
])(
  "refuses an unusable declaration before reading the database: $field",
  async ({ declarations, field }) => {
    await expect(
      exportConfigurationTables(suite.db, [moduleWith(declarations)]),
    ).rejects.toMatchObject(invalid(field));
  },
);

it("leaves dependent rows behind across a reverse-ordered composite key and strips private fields", async () => {
  await scratch(async (tx) => {
    await tx.execute(
      sql`create table zz_parents (id text, part text, active integer, private text, primary key (part, id))`,
    );
    await tx.execute(
      sql`create table zz_children (id text primary key, parent_part text, parent_id text, foreign key (parent_part, parent_id) references zz_parents)`,
    );
    await tx.execute(
      sql`insert into zz_parents values ('kept','one',1,'secret'),('gone','one',0,'secret')`,
    );
    await tx.execute(
      sql`insert into zz_children values ('live','one','kept'),('retired','one','gone'),('unbound',null,null)`,
    );
    const module = moduleWith([
      { name: "zz_children" },
      { name: "zz_parents", leaveBehindWhenFalse: "active", omit: ["private"], reconnect: true },
    ]);
    expect(await exportConfigurationTables(tx, [module])).toEqual({
      tables: {
        zz_children: [
          { id: "live", parent_part: "one", parent_id: "kept" },
          { id: "unbound", parent_part: null, parent_id: null },
        ],
        zz_parents: [{ id: "kept", part: "one", active: 1 }],
      },
      reconnect: ["zz_parents"],
    });
  });
});

it("exports only the rows a condition picks, and leaves behind those whose JSON names a row that stays", async () => {
  await scratch(async (tx) => {
    await tx.execute(sql`create table zz_parents (id text primary key, active integer)`);
    await tx.execute(
      sql`create table zz_children (id text primary key, state text, document text,
        parent_id text references zz_children (id))`,
    );
    await tx.execute(sql`insert into zz_parents values ('kept', 1), ('gone', 0)`);
    const document = (value: unknown) => JSON.stringify(value);
    for (const [id, state, json, parent] of [
      ["fine", "live", document({ dish: "kept", text: "gone away" }), null],
      ["old", "superseded", document({ dish: "kept" }), null],
      ["value", "live", document({ text: 'a "b\\ c', dish: "gone" }), null],
      ["key", "live", document({ gone: 1 }), null],
      ["child", "live", document({}), "value"],
      ["names a child", "live", document(["child"]), null],
    ] as const)
      await tx.execute(sql`insert into zz_children values (${id}, ${state}, ${json}, ${parent})`);
    const module = moduleWith([
      { name: "zz_children", onlyWhere: "state = 'live'", leaveBehindWhenNaming: "document" },
      { name: "zz_parents", leaveBehindWhenFalse: "active" },
    ]);
    const { tables } = await exportConfigurationTables(tx, [module]);
    expect(tables.zz_children!.map((row) => row.id)).toEqual(["fine"]);
    expect(tables.zz_parents!.map((row) => row.id)).toEqual(["kept"]);
  });
});

it.each([
  {
    create: "create table zz_parents (id text primary key, gone text) without rowid",
    declaration: { name: "zz_parents", leaveBehindWhenSet: "gone" },
    field: "table:zz_parents",
  },
  {
    create: "create table zz_parents (id text primary key)",
    declaration: { name: "zz_parents", leaveBehindWhenSet: "gone" },
    field: "zz_parents.gone",
  },
  {
    create: "create table zz_parents (id text primary key)",
    declaration: { name: "zz_parents", leaveBehindWhenNaming: "document" },
    field: "zz_parents.document",
  },
  {
    create: "create table zz_parents (id text primary key, rowid text, gone text)",
    declaration: { name: "zz_parents", leaveBehindWhenSet: "gone" },
    field: "zz_parents.rowid",
  },
  {
    create: "create table zz_parents (id text primary key, __export_rowid text, gone text)",
    declaration: { name: "zz_parents", leaveBehindWhenSet: "gone" },
    field: "zz_parents.__export_rowid",
  },
])(
  "refuses an export whose selector cannot be paired with real rows: $field",
  async ({ create, declaration, field }) => {
    await scratch(async (tx) => {
      await tx.execute(sql.raw(create));
      await expect(
        exportConfigurationTables(tx, [moduleWith([declaration])]),
      ).rejects.toMatchObject(invalid(field));
    });
  },
);

it.each([
  { change: { tables: { secret: [] } }, field: "tables" },
  { change: { tables: {} }, field: "table:zz_parents" },
  { change: { tables: { zz_parents: [null] } }, field: "table:zz_parents" },
  { change: { tables: { zz_parents: [[]] } }, field: "table:zz_parents" },
  { change: { tables: { zz_parents: [{ private: "secret" }] } }, field: "zz_parents.private" },
])("refuses unexpected schema or private input before any write: $field", ({ change, field }) => {
  const bundle = { ...configurationBundle(), modules: { "synthetic-transfer": 1 }, ...change };
  expect(() =>
    validateConfigurationBundle(
      bundle as never,
      [moduleWith([{ name: "zz_parents", omit: ["private"] }])],
      { "synthetic-transfer": 1 },
    ),
  ).toThrow(expect.objectContaining(invalid(field)));
});

it.each([
  { exported: 2, code: "setup.configuration_newer" },
  { exported: 0, code: "setup.configuration_outdated" },
])("refuses a module version $exported against this box's 1 as $code", ({ exported, code }) => {
  const bundle = { ...configurationBundle(), modules: { "synthetic-transfer": exported } };
  expect(() =>
    validateConfigurationBundle(
      bundle,
      [{ ...moduleWith([{ name: "zz_parents" }]), tier: "toggleable" }],
      {
        "synthetic-transfer": 1,
      },
    ),
  ).toThrow(expect.objectContaining({ code, params: {} }));
});

it.each([
  { order: "the older module first", names: ["synthetic-older", "synthetic-newer"] },
  { order: "the newer module first", names: ["synthetic-newer", "synthetic-older"] },
])("refuses an export with one module older and one newer as newer, with $order", ({ names }) => {
  const modules = names.map((name) => ({ ...moduleWith([]), name }));
  const bundle = {
    ...configurationBundle(),
    modules: { "synthetic-older": 0, "synthetic-newer": 2 },
  };
  expect(() =>
    validateConfigurationBundle(bundle, modules, {
      "synthetic-older": 1,
      "synthetic-newer": 1,
    }),
  ).toThrow(expect.objectContaining({ code: "setup.configuration_newer", params: {} }));
});

it.each(["mandatory", "provision-only"] as const)("refuses missing %s set", (tier) => {
  const bundle = { ...configurationBundle(), modules: {} };
  expect(() =>
    validateConfigurationBundle(bundle, [{ ...moduleWith([]), tier }], {
      "synthetic-transfer": 1,
    }),
  ).toThrow(
    expect.objectContaining({
      code: "setup.configuration_parts_differ",
      params: { exportOnly: [], serverOnly: ["synthetic-transfer"] },
    }),
  );
});

it.each([false, true])(
  "imports absent optional tables as empty with their host set present: %s",
  async (hostPresent) => {
    await applyVenue(planVenue(gbVenue, []), { db: suite.db, modules: [] });
    await scratch(async (tx) => {
      await tx.execute(sql`create table zz_parents (id text primary key)`);
      await tx.execute(sql`create table zz_children (id text primary key)`);
      await tx.execute(sql`insert into zz_parents values ('seeded')`);
      await tx.execute(sql`insert into zz_children values ('seeded')`);
      const modules = [
        { ...moduleWith([{ name: "zz_parents" }]), tier: "toggleable" as const },
        fakeSetlessModule("synthetic-child", "synthetic-transfer", {
          configurationTransfer: { kind: "tables", tables: [{ name: "zz_children" }] },
        }),
      ];
      await importConfigurationTables(
        tx,
        {
          ...configurationBundle(),
          ...(hostPresent
            ? { modules: { "synthetic-transfer": 1 }, tables: { zz_parents: [] } }
            : {}),
        },
        modules,
        { "synthetic-transfer": 1 },
        noPrinterDelete,
      );
      expect((await tx.execute(sql`select * from zz_parents`)).rows).toEqual([]);
      expect((await tx.execute(sql`select * from zz_children`)).rows).toEqual([]);
    });
  },
);

it("refuses a partially missing optional module even when its host set is present", () => {
  const modules = [
    moduleWith([]),
    fakeSetlessModule("synthetic-child", "synthetic-transfer", {
      configurationTransfer: {
        kind: "tables",
        tables: [{ name: "zz_parents" }, { name: "zz_children" }],
      },
    }),
  ];
  const bundle = {
    ...configurationBundle(),
    modules: { "synthetic-transfer": 1 },
    tables: { zz_parents: [] },
  };
  expect(() => validateConfigurationBundle(bundle, modules, { "synthetic-transfer": 1 })).toThrow(
    expect.objectContaining(invalid("table:zz_children")),
  );
});

it("refuses table rows from an optional set whose version is absent", () => {
  const bundle = { ...configurationBundle(), tables: { zz_parents: [{ id: "unversioned" }] } };
  expect(() =>
    validateConfigurationBundle(
      bundle,
      [{ ...moduleWith([{ name: "zz_parents" }]), tier: "toggleable" }],
      {
        "synthetic-transfer": 1,
      },
    ),
  ).toThrow(expect.objectContaining(invalid("tables")));
});

it("reports a newer shared part even when the export adds another part", () => {
  const bundle = { ...configurationBundle(), modules: { "synthetic-transfer": 99, extra: 1 } };
  expect(() =>
    validateConfigurationBundle(bundle, [moduleWith([])], { "synthetic-transfer": 1 }),
  ).toThrow(expect.objectContaining({ code: "setup.configuration_newer", params: {} }));
});

it("names every part that differs, both ways and sorted, when shared versions match", () => {
  const second = { ...moduleWith([]), name: "synthetic-second" };
  const third = { ...moduleWith([]), name: "synthetic-alpha" };
  const bundle = {
    ...configurationBundle(),
    modules: { "synthetic-transfer": 1, zeta: 1, beta: 1 },
  };
  expect(() =>
    validateConfigurationBundle(bundle, [moduleWith([{ name: "zz_parents" }]), second, third], {
      "synthetic-transfer": 1,
      "synthetic-second": 1,
      "synthetic-alpha": 1,
    }),
  ).toThrow(
    expect.objectContaining({
      code: "setup.configuration_parts_differ",
      params: { exportOnly: ["beta", "zeta"], serverOnly: ["synthetic-alpha", "synthetic-second"] },
    }),
  );
});

it("validates a bundle without a module that has no set of its own, and refuses one naming it", () => {
  const setless = fakeSetlessModule("synthetic-setless", "synthetic-transfer", {
    configurationTransfer: { kind: "none" },
  });
  const modules = [moduleWith([]), setless];
  const versions = { "synthetic-transfer": 1 };
  const bundle = { ...configurationBundle(), modules: { "synthetic-transfer": 1 } };
  expect(() => validateConfigurationBundle(bundle, modules, versions)).not.toThrow();
  expect(() =>
    validateConfigurationBundle(
      { ...bundle, modules: { ...bundle.modules, "synthetic-setless": 1 } },
      modules,
      versions,
    ),
  ).toThrow(
    expect.objectContaining({
      code: "setup.configuration_parts_differ",
      params: { exportOnly: ["synthetic-setless"], serverOnly: [] },
    }),
  );
});

it("checks an import's module version before replacing its existing rows", async () => {
  await scratch(async (tx) => {
    await tx.execute(sql`create table zz_parents (id text primary key)`);
    await tx.execute(sql`insert into zz_parents values ('retained')`);
    const bundle = configurationBundle();
    bundle.modules = { "synthetic-transfer": 99 };
    bundle.tables = { zz_parents: [{ id: "replacement" }] };
    await expect(
      importConfigurationTables(
        tx,
        bundle,
        [moduleWith([{ name: "zz_parents" }])],
        { "synthetic-transfer": 1 },
        noPrinterDelete,
      ),
    ).rejects.toMatchObject({ code: "setup.configuration_newer", params: {} });
    expect((await tx.execute(sql`select id from zz_parents`)).rows).toEqual([{ id: "retained" }]);
  });
});

it("imports the same ids and actual bytes without rewriting ordinary text that resembles either", async () => {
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
          displayName: "Owner",
          email: "owner@example.test",
          pinHash: "synthetic-pin",
          passwordHash: "synthetic-password",
        },
      },
      modules,
    ),
    { db: suite.db, modules },
  );
  await scratch(async (tx) => {
    await tx.execute(
      sql`create table zz_parents (id text primary key, name text, bytes blob, enabled integer)`,
    );
    await tx.execute(
      sql`create table zz_children (id text primary key, parent_id text references zz_parents(id), target_ref text, note text)`,
    );
    const [OLD_ID, OLD_CHILD] = [randomUUID(), randomUUID()];
    const bundle = configurationBundle();
    bundle.tables = {
      zz_parents: [
        {
          id: OLD_ID,
          name: OLD_ID,
          bytes: "\\x0001ff",
          enabled: true,
        },
      ],
      zz_children: [{ id: OLD_CHILD, parent_id: OLD_ID, target_ref: OLD_ID, note: "\\x0001ff" }],
    };
    bundle.modules = { "synthetic-transfer": 1 };
    const module = moduleWith([
      { name: "zz_children", references: ["target_ref"] },
      { name: "zz_parents", before: ["zz_children"] },
    ]);
    await importConfigurationTables(tx, bundle, [module], bundle.modules, noPrinterDelete);
    const parent = (
      await tx.execute<Record<string, unknown>>(
        sql`select id, name, hex(bytes) as bytes, typeof(bytes) as storage, enabled from zz_parents`,
      )
    ).rows[0]!;
    expect(parent).toEqual({
      id: OLD_ID,
      name: OLD_ID,
      bytes: "0001FF",
      storage: "blob",
      enabled: 1,
    });
    const child = (await tx.execute(sql`select id, parent_id, target_ref, note from zz_children`))
      .rows[0]!;
    expect(child).toEqual({
      id: OLD_CHILD,
      parent_id: OLD_ID,
      target_ref: OLD_ID,
      note: "\\x0001ff",
    });
    const exported = await exportConfigurationTables(tx, [module]);
    expect(exported.tables.zz_parents).toMatchObject([{ bytes: "\\x0001ff" }]);
    expect(exported.tables.zz_children).toMatchObject([{ note: "\\x0001ff" }]);
    expect((await tx.execute(sql`pragma foreign_key_check`)).rows).toEqual([]);
  });
});

it.each([
  [undefined, "missing"],
  [null, "missing"],
  ["", "missing"],
  ["  ", "missing"],
  [120, "invalid"],
  ["+02:00", "invalid"],
  ["Invalid/Zone", "invalid"],
  ["Europe/Madrid", "country"],
])("refuses bundle zone %j before module callbacks", (timeZone, reason) => {
  let callbacks = 0;
  const bundle = configurationBundle();
  bundle.venue.timeZone = timeZone as string;
  bundle.modules = { "synthetic-transfer": 1 };
  const module = {
    ...moduleWith([]),
    configurationTransfer: {
      kind: "tables" as const,
      tables: [],
      validate: () => {
        callbacks++;
      },
    },
  };
  let refusal: unknown;
  try {
    validateConfigurationBundle(bundle, [module], bundle.modules);
  } catch (error) {
    refusal = error;
  }
  expect(callbacks).toBe(0);
  expect(refusal).toMatchObject({ code: "venue.time_zone_invalid", params: { reason } });
});

it("direct import refuses bad zone metadata before replacing retained rows", async () => {
  const input = {
    ...request,
    country: "GB",
    taxId: "123456789",

    fiscalTerritory: "GB-vat",
    timeZone: "Europe/London",
    admin: {
      displayName: "Owner",
      email: "owner@example.test",
      pinHash: "synthetic-pin",
      passwordHash: "synthetic-password",
    },
  };
  await applyVenue(planVenue(input, []), { db: suite.db, modules: [] });
  const beforeVenueDocuments = (
    await suite.db.execute(sql`select * from settings where module = 'venue'`)
  ).rows;
  await withTransaction(suite.db, async (tx) => {
    await tx.execute(sql`create table zz_parents (id text primary key)`);
    await tx.execute(sql`insert into zz_parents values ('retained')`);
  });
  try {
    const bundle = configurationBundle();
    bundle.venue.timeZone = "Europe/Madrid";
    bundle.modules = { "synthetic-transfer": 1 };
    bundle.tables = { zz_parents: [{ id: "replacement" }] };
    const refusal = await withTransaction(suite.db, (tx) =>
      importConfigurationTables(
        tx,
        bundle,
        [moduleWith([{ name: "zz_parents" }])],
        bundle.modules,
        noPrinterDelete,
      ),
    ).catch((error: unknown) => error);
    expect((await suite.db.execute(sql`select * from zz_parents`)).rows).toEqual([
      { id: "retained" },
    ]);
    expect(
      (await suite.db.execute(sql`select * from settings where module = 'venue'`)).rows,
    ).toEqual(beforeVenueDocuments);
    expect(refusal).toMatchObject({
      code: "venue.time_zone_invalid",
      params: { reason: "country" },
    });
  } finally {
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`drop table zz_parents`);
    });
  }
});

it.each([
  [undefined, "missing"],
  [null, "missing"],
  ["", "missing"],
  ["  ", "missing"],
  [120, "invalid"],
  ["+02:00", "invalid"],
  ["Invalid/Zone", "invalid"],
  ["Europe/Madrid", "country"],
])("decoding refuses artifact zone %j before caller validation", (timeZone, reason) => {
  const bundle = configurationBundle();
  bundle.venue.timeZone = timeZone as string;
  expect(() =>
    decodeConfigurationBundle(encodeConfigurationBundle(bundle, passphrase), passphrase),
  ).toThrow(expect.objectContaining({ code: "venue.time_zone_invalid", params: { reason } }));
});

it.each([" Europe/London ", "GB"])(
  "passes normalized zone %j to transfer checks while retaining the artifact metadata",
  (timeZone) => {
    const bundle = configurationBundle();
    bundle.venue.timeZone = timeZone;
    bundle.modules = { "synthetic-transfer": 1 };
    let checkedZone: string | undefined;
    const module: WaitronModule = {
      ...moduleWith([]),
      configurationTransfer: {
        kind: "tables" as const,
        tables: [],
        validate: (_tables, exported) => {
          checkedZone = exported?.timeZone;
        },
      },
    };
    validateConfigurationBundle(bundle, [module], bundle.modules);
    expect(checkedZone).toBe("Europe/London");
    expect(bundle.venue.timeZone).toBe(timeZone);
  },
);

function formatNineBundle(): Record<string, unknown> {
  return { ...configurationBundle(), version: 9 };
}

it("refuses a format 9 export as outdated", () => {
  const artifact = encryptArtifact(
    packArchive([
      { name: "configuration.json", bytes: Buffer.from(JSON.stringify(formatNineBundle())) },
    ]),
    passphrase,
  );
  expect(() => decodeConfigurationBundle(artifact, passphrase)).toThrow(
    expect.objectContaining({ code: "setup.configuration_outdated" }),
  );
});

const gbVenue = {
  ...request,
  country: "GB",
  taxId: "123456789",
  fiscalTerritory: "GB-vat",
  timeZone: "Europe/London",
  admin: {
    displayName: "Owner",
    email: "owner@example.test",
    pinHash: "synthetic-pin",
    passwordHash: "synthetic-password",
  },
};

describe("Prepare to Live", () => {
  const live = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

  async function prepare() {
    const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
    const source = await applyVenue(planVenue(gbVenue, modules), { db: suite.db, modules });
    const versions = Object.fromEntries(modulesWithSets(modules).map((m) => [m.name, 1]));
    const [owner] = suite.db.all<{ id: string }>(
      sql`select id from persons where email = 'owner@example.test'`,
    );
    const bundle = await buildConfigurationBundle(
      suite.db,
      { ...source, sourceOperatorId: owner!.id },
      modules,
      new Date(),
      versions,
    );
    const menu = {
      id: (await readDefaultMenuId(suite.db))!,
      address: "lunch",
      online: true,
      published: true,
    };
    bundle.preparation = {
      origin: "https://cloud.example.test",
      venueId: randomUUID(),
      installationId: randomUUID(),
      remoteAccess: true,
      cloudBackups: false,
      menus: [menu],
    };
    const nodeId = randomUUID();
    const importVenue = () =>
      applyVenue(planVenue(gbVenue, modules), {
        db: live.db,
        modules,
        beforeCommit: (tx) =>
          importConfigurationTables(tx, bundle, modules, versions, noPrinterDelete, nodeId),
      });
    return { bundle, menu, nodeId, importVenue };
  }

  it("refuses a printed address for a menu absent from the transfer", async () => {
    const { menu, importVenue } = await prepare();
    menu.id = randomUUID();
    await expect(importVenue()).rejects.toMatchObject(unreadable);
  });

  it("binds the printed address to the imported menu and records its Live working hash", async () => {
    const { bundle, menu, nodeId, importVenue } = await prepare();
    await importVenue();
    const [imported] = await live.db.select().from(menus);
    expect(imported!.id).toBe(menu.id);
    expect(imported!.onlineEnabled).toBe(false);
    expect(imported!.onlineAddress).toBe("lunch");
    const { workingHash } = await buildMenuDocument(live.db, imported!.id);
    expect((await readVenueSettings(live.db)).doc.preparation).toEqual({
      ...bundle.preparation,
      nodeId,
      menus: [{ ...menu, id: imported!.id, hash: workingHash }],
    });
  });
});

it("exports the venue's own fields and the default flag in its menu rows", async () => {
  const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
  const target = await applyVenue(planVenue(gbVenue, modules), { db: suite.db, modules });
  const defaultMenuId = await readDefaultMenuId(suite.db);
  expect(defaultMenuId).toEqual(expect.any(String));
  const bundle = await buildConfigurationBundle(
    suite.db,
    target,
    modules,
    new Date("2026-10-16T11:40:00Z"),
    {},
  );
  expect(Object.keys(bundle.venue).sort()).toEqual(
    [
      "name",
      "fiscalTerritory",
      "invoiceLocales",
      "addressLine1",
      "addressLine2",
      "postalCode",
      "city",
      "province",
      "timeZone",
      "dayCutover",
      "country",
      "taxId",
      "legalName",
      "taxpayerDomicile",
      "seriesCode",
      "fullSeriesCode",
      "correctiveSeriesCode",
      "fullCorrectiveSeriesCode",
    ].sort(),
  );
  expect(bundle).not.toHaveProperty("defaultMenuId");
  expect(bundle.tables.menus!.find((row) => row.id === defaultMenuId)?.is_default).toBe(1);
});

it("lists only the exported modules' versions, so setup accepts a box's export that names its switched-off modules", async () => {
  const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
  const target = await applyVenue(planVenue(gbVenue, modules), { db: suite.db, modules });
  const everyVersion = Object.fromEntries(modulesWithSets(ALL_MODULES).map((m) => [m.name, 1]));
  expect(everyVersion).toHaveProperty("fiscal-verifactu");
  const bundle = await buildConfigurationBundle(
    suite.db,
    target,
    modules,
    new Date("2026-10-16T11:40:00Z"),
    everyVersion,
  );
  const enabledVersions = Object.fromEntries(modulesWithSets(modules).map((m) => [m.name, 1]));
  expect(bundle.modules).toEqual(enabledVersions);
  expect(() => validateConfigurationBundle(bundle, modules, enabledVersions)).not.toThrow();
});

it("exports the default menu flag in menu rows without a top-level defaultMenuId", async () => {
  const modules = enabledModules(ALL_MODULES, venueFiscalSelection(ALL_MODULES, "GB-vat").config);
  const target = await applyVenue(planVenue(gbVenue, modules), { db: suite.db, modules });
  const bundle = await buildConfigurationBundle(
    suite.db,
    target,
    modules,
    new Date("2026-11-11T12:00:00Z"),
    {},
  );
  expect(Object.hasOwn(bundle, "defaultMenuId")).toBe(false);
  expect(bundle.tables.menus).toEqual([expect.objectContaining({ is_default: 1 })]);
});

it("refuses the previous configuration format before reading its contents", () => {
  expect(() =>
    decodeConfigurationBundle(
      encryptArtifact(
        packArchive([
          {
            name: "configuration.json",
            bytes: Buffer.from(JSON.stringify({ ...configurationBundle(), version: 68 })),
          },
        ]),
        passphrase,
      ),
      passphrase,
    ),
  ).toThrow(expect.objectContaining({ code: "setup.configuration_outdated" }));
});
