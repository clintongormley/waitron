import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { GO_LIVE_DOCUMENTS } from "../apps/server/src/go-live-settings.js";
import { ALL_MODULES } from "../packages/composition/src/index.js";
import type { SettingsDocument } from "../packages/db/src/settings.js";
import { applyMigrations } from "../packages/migrations/src/apply.js";
import { migrationOptionsFor } from "../packages/migrations/src/manifest.js";
import { modulesSettings } from "../packages/module/src/index.js";
import type { BoxTransfer, ConfigurationTransferTable } from "../packages/module/src/module.js";
import { orderedMigrationSets } from "../packages/module/src/module.js";
import { scratchParent } from "./scratch-dir.mjs";
import {
  BOX_COLUMNS,
  BOX_TABLES,
  CARRIED_APART,
  MOVING_COLUMNS,
  NEVER_MOVE,
  SETTINGS,
  TABLES_THAT_STAY,
  type FieldFate,
} from "./transferred-fields.js";

/**
 * Fails when a table, a column of a carried table or a field of a settings document does not say
 * whether a configuration file carries it, or says otherwise than the code. `transferred-fields.ts`
 * says it, except for a table a module classifies `ledger` or `local`, which stays. It fails too when
 * a module lets a same-box copy bring a table or column `BOX_TABLES` and `BOX_COLUMNS` do not name, or
 * `GO_LIVE_DOCUMENTS` a settings field that is not listed `box`.
 *
 * Weaker than its name. It finds settings documents by reading the source text for
 * `defineSettingsDocument`, and only the top-level fields of a document's defaults: an optional
 * field is seen only when the list names it, and a field inside another never. It does not notice a
 * field that names a row but is listed as `moves`. No file is made or read, so a `CARRIED_APART`
 * document's fields are taken at the list's word; for `NEVER_MOVE` it refuses only a list that says
 * they move. It does not see what an import changes afterwards. Of a same-box copy it compares names
 * and four tables' row conditions, and does not see a left-out column that ought to come.
 */

const root = join(import.meta.dirname, "..");
type Definition = Pick<
  SettingsDocument<object>,
  "module" | "transfers" | "defaults" | "clearMissing"
>;
type Fates = Readonly<Record<string, Readonly<Record<string, FieldFate>>>>;

/** The file carries only the documents in `registered`, the keys of the modules' `settings` seats. */
function settingsProblems(
  definitions: readonly Definition[],
  list: Fates,
  registered: ReadonlySet<string>,
  boxDocuments = GO_LIVE_DOCUMENTS,
): string[] {
  const problems: string[] = [];
  const known = new Set(definitions.map(({ module }) => module));
  for (const module of Object.keys(list))
    if (!known.has(module)) problems.push(`${module}: no such document`);
  for (const { module, transfers, defaults, clearMissing } of definitions) {
    const fates = list[module] ?? {};
    const box = boxDocuments.find(({ definition }) => definition.module === module)?.fields ?? [];
    for (const field of new Set([...Object.keys(defaults()), ...Object.keys(fates)])) {
      const name = `${module}.${field}`;
      const fate = fates[field]?.[0];
      if (fate === undefined) {
        problems.push(`${name}: says nothing`);
        continue;
      }
      const moves =
        registered.has(module) &&
        (typeof transfers === "boolean" ? transfers : transfers.includes(field));
      const copies = !moves && (box === true || box.includes(field));
      const code = moves ? "moves" : copies ? "copies" : "keeps";
      const listed = fate === "stays" ? "keeps" : fate === "box" ? "copies" : "moves";
      if (fate !== "stays" && NEVER_MOVE.includes(name)) problems.push(`${name}: must never move`);
      else if (code !== listed && !(CARRIED_APART.includes(module) && code === "keeps"))
        problems.push(`${name}: listed as "${fate}", but the code ${code} it`);
    }
    const emptied = Object.values(fates).some(([fate]) => fate === "emptied");
    if (emptied !== (clearMissing !== undefined))
      problems.push(`${module}: "emptied" and clearMissing go together`);
  }
  return problems;
}

function tableProblems(
  schema: ReadonlyMap<string, readonly string[]>,
  declarations: readonly Pick<ConfigurationTransferTable, "name" | "omit">[],
  moving: Readonly<Record<string, readonly string[]>>,
  staying: readonly string[],
): string[] {
  const problems: string[] = [];
  const carried = new Map(declarations.map(({ name, omit }) => [name, omit ?? []]));
  for (const table of new Set([...schema.keys(), ...Object.keys(moving), ...staying])) {
    const columns = schema.get(table);
    const omitted = carried.get(table);
    if (columns === undefined) problems.push(`${table}: no such table`);
    else if (omitted === undefined) {
      if (table in moving) problems.push(`${table}: listed as carried, but no module carries it`);
      else if (!staying.includes(table)) problems.push(`${table}: says nothing`);
    } else {
      if (staying.includes(table)) problems.push(`${table}: listed as staying, but it is carried`);
      const listed = moving[table] ?? [];
      for (const column of new Set([...columns, ...listed, ...omitted])) {
        const says = Number(listed.includes(column)) + Number(omitted.includes(column));
        if (!columns.includes(column)) problems.push(`${table}.${column}: no such column`);
        else if (says === 0) problems.push(`${table}.${column}: says nothing`);
        else if (says === 2) problems.push(`${table}.${column}: listed as moving, but omitted`);
      }
    }
  }
  return problems;
}

function boxProblems(
  schema: ReadonlyMap<string, readonly string[]>,
  boxes: readonly BoxTransfer[],
  tables = BOX_TABLES,
  extra = BOX_COLUMNS,
): string[] {
  const declared = boxes.flatMap((box) => box.tables ?? []);
  const added = boxes.flatMap((box) =>
    Object.entries(box.columns ?? {}).flatMap(([table, { columns }]) =>
      columns.map((column) => `${table}.${column}`),
    ),
  );
  const listed = Object.entries(extra).flatMap(([table, names]) =>
    names.map((name) => `${table}.${name}`),
  );
  return [
    ...declared
      .filter(({ name }) => !(name in tables))
      .map(({ name }) => `${name}: not on the box list`),
    ...tableProblems(
      new Map([...schema].filter(([table]) => table in tables)),
      declared,
      tables,
      [],
    ),
    ...added.filter((name) => !listed.includes(name)).map((name) => `${name}: not on the box list`),
    ...listed
      .filter((name) => !added.includes(name))
      .map((name) => `${name}: listed, not declared`),
  ];
}

/** The key of each document `text` defines; `?` for one written some other way. */
const documentKeys = (text: string) =>
  [
    ...text.matchAll(
      /(?<!function )defineSettingsDocument(?:\s*(?:<[^()]*>)?\(\s*\{\s*module:\s*"(\w+)"|\s*[<(])/g,
    ),
  ].map((match) => match[1] ?? "?");

const sources = globSync("{apps,packages}/*/src/**/*.ts", { cwd: root })
  .filter((file) => !/\.test\.ts$|\/testing\//.test(file))
  .flatMap((file) => {
    const keys = documentKeys(readFileSync(join(root, file), "utf8"));
    return keys.length === 0 ? [] : [{ file, keys }];
  });
const definitions: Definition[] = [modulesSettings(ALL_MODULES)];
for (const { file, keys } of sources) {
  const exported = Object.values(
    (await import(pathToFileURL(join(root, file)).href)) as Record<string, Definition | undefined>,
  );
  for (const key of keys) {
    const found = exported.find((value) => value?.module === key && "transfers" in value);
    if (found !== undefined) definitions.push(found);
  }
}

const directory = mkdtempSync(join(scratchParent(), "wt-transferred-fields-"));
afterAll(() => rmSync(directory, { recursive: true, force: true }));
await applyMigrations(directory, migrationOptionsFor(orderedMigrationSets(ALL_MODULES), null));
const schema = new Map<string, string[]>();
for (const file of ["venue.db", "node.db"]) {
  const connection = new DatabaseSync(join(directory, file), { readOnly: true });
  for (const { name } of connection
    .prepare("select name from sqlite_schema where type = 'table'")
    .all())
    if (!/^(?:sqlite|__drizzle_migrations)_/.test(String(name)))
      schema.set(
        String(name),
        connection
          .prepare("select name from pragma_table_xinfo(?)")
          .all(String(name))
          .map((column) => String(column.name)),
      );
  connection.close();
}
const registered = new Set(
  ALL_MODULES.flatMap((module) => module.settings ?? []).map(({ module }) => module),
);
const declarations = ALL_MODULES.flatMap((module) =>
  module.configurationTransfer?.kind === "tables" ? module.configurationTransfer.tables : [],
);
const boxes = ALL_MODULES.flatMap(({ boxTransfer }) => boxTransfer ?? []);
const staying = [
  ...Object.values(TABLES_THAT_STAY).flat(),
  ...ALL_MODULES.flatMap((module) => module.classification ?? [])
    .filter((entry) => entry.class !== "state")
    .map(({ table }) => table),
];

describe("everything a venue saves says whether a configuration file carries it", () => {
  it("reads every settings document the source defines", () => {
    expect(definitions.map(({ module }) => module).sort()).toEqual(
      sources.flatMap(({ keys }) => keys).sort(),
    );
  });

  it("finds no field of a settings document that is unlisted or listed wrongly", () => {
    expect(settingsProblems(definitions, SETTINGS, registered)).toEqual([]);
  });

  it("finds no table or column that is unlisted or listed wrongly", () => {
    expect(tableProblems(schema, declarations, MOVING_COLUMNS, staying)).toEqual([]);
    expect(staying).toHaveLength(new Set(staying).size);
  });

  it("finds no box-only table or column that is unlisted or listed wrongly", () => {
    expect(boxProblems(schema, boxes)).toEqual([]);
    const names = boxes.flatMap(({ tables = [] }) => tables.map(({ name }) => name));
    expect(names.sort()).toEqual(Object.keys(BOX_TABLES).sort());
  });

  it.each(["zz_new_table", "sales", "verifactu_records", "nodes", "settings"])(
    "refuses a table that is not on the box list, whatever its class: %s",
    (name) => {
      if (name !== "zz_new_table") expect(schema.has(name)).toBe(true);
      expect(boxProblems(schema, [...boxes, { tables: [{ name }] }])).toEqual([
        `${name}: not on the box list`,
      ]);
    },
  );

  const LOGINS = `('email.smtp'), ('ordering.table'), ('backup.stream'), ('backup.archive'),
    ('payments.sumup'), ('payments.stripe'), ('fiscal.aeat'), ('zz.new')`;
  const ANY_TAXPAYER = ["email.smtp", "ordering.table", "backup.stream", "backup.archive"];
  const ACTIONS = `('open', 'invitation', null), ('used', 'invitation', 'x'),
    ('pin', 'pin_recovery', null), ('password', 'password_reset', null)`;
  it.each([
    ["venue_credentials", true, "purpose", LOGINS, [...ANY_TAXPAYER, "payments.sumup"]],
    ["venue_credentials", false, "purpose", LOGINS, ANY_TAXPAYER],
    ["card_readers", true, "provider", "('sumup'), ('stripe')", ["sumup"]],
    ["card_readers", false, "provider", "('sumup'), ('stripe')", []],
    ["account_actions", true, "id, purpose, used_at", ACTIONS, ["open"]],
    ["dashboard_sessions", true, "id", "('mine'), ('other')", ["mine"]],
  ])(
    "leaves the other rows of %s behind, same tax ID %s",
    (table, sameTaxpayer, names, rows, come) => {
      const { onlyWhere } = boxes
        .flatMap(({ tables = [] }) => tables)
        .find((t) => t.name === table)!;
      const context = { today: "2026-12-26", sessionId: "mine", sameTaxpayer };
      const condition = typeof onlyWhere === "function" ? onlyWhere(context) : onlyWhere;
      const found = new DatabaseSync(":memory:")
        .prepare(`with zz(${names}) as (values ${rows}) select * from zz where ${condition}`)
        .all();
      expect(found.map((row) => Object.values(row)[0])).toEqual(come);
    },
  );

  it("reports a box column that is unlisted, or listed and not declared", () => {
    const pending = { columns: { persons: { columns: ["pending_email"] } } };
    expect(boxProblems(schema, [...boxes, pending])).toEqual([
      "persons.pending_email: not on the box list",
    ]);
    const omit = ["used_at"];
    expect(
      boxProblems(
        new Map([["zz", ["id", "secret", "used_at"]]]),
        [{ tables: [{ name: "zz", omit }] }],
        { zz: ["id"] },
        { persons: ["pin_hash"] },
      ),
    ).toEqual(["zz.secret: says nothing", "persons.pin_hash: listed, not declared"]);
  });

  it("reports the continuous copy's name or the Cloud connection marked as moving", () => {
    const venue = {
      ...SETTINGS.venue,
      streamId: ["moves", "a mistake"],
      cloudVenueId: ["moves", "a mistake"],
    } as const;
    const found = ["venue.cloudVenueId: must never move", "venue.streamId: must never move"];
    expect(settingsProblems(definitions, { ...SETTINGS, venue }, registered)).toEqual(found);
  });
});

describe("the guard itself", () => {
  const document = (over: Partial<Definition> = {}): Definition => ({
    module: "zz",
    transfers: true,
    defaults: () => ({ a: 1 }),
    ...over,
  });

  it.each<[string, Definition, Fates[string], string[]]>([
    ["a field that says nothing", document(), {}, ["zz.a: says nothing"]],
    [
      "a field listed as staying that the code moves",
      document(),
      { a: ["stays", ""] },
      ['zz.a: listed as "stays", but the code moves it'],
    ],
    [
      "a field listed as moving that the code keeps",
      document({ transfers: ["b"], defaults: () => ({ a: 1, b: 2 }) }),
      { a: ["moves", ""], b: ["moves", ""] },
      ['zz.a: listed as "moves", but the code keeps it'],
    ],
    [
      "an emptied field nothing empties",
      document(),
      { a: ["emptied", ""] },
      ['zz: "emptied" and clearMissing go together'],
    ],
    ["a field that says what the code does", document(), { a: ["moves", ""] }, []],
  ])("reports %s", (_what, definition, fates, found) => {
    expect(settingsProblems([definition], { zz: fates }, new Set(["zz"]))).toEqual(found);
  });

  it("reports a moving field of a document no module registers", () => {
    expect(settingsProblems([document()], { zz: { a: ["moves", ""] } }, new Set())).toEqual([
      'zz.a: listed as "moves", but the code keeps it',
    ]);
  });

  it("reports a field only a same-box copy brings that is not listed so, and the reverse", () => {
    const definition = {
      ...document({ transfers: false, defaults: () => ({ a: 1, b: 2 }) }),
      version: 1,
      parse: (doc: unknown) => ({ ok: true as const, doc: doc as object }),
    };
    const fates: Fates = { zz: { a: ["stays", ""], b: ["box", ""] } };
    expect(
      settingsProblems([definition], fates, new Set(), [{ definition, fields: ["a"] }]),
    ).toEqual([
      'zz.a: listed as "stays", but the code copies it',
      'zz.b: listed as "box", but the code keeps it',
    ]);
  });

  it("reports a listed document that does not exist", () => {
    expect(settingsProblems([], { zz: {} }, new Set())).toEqual(["zz: no such document"]);
  });

  it("reports each table and column that is unlisted or listed wrongly", () => {
    const tables = new Map([
      ["carried", ["id", "new_column", "both"]],
      ["new_table", ["id"]],
      ["stays", ["id"]],
      ["not_carried", ["id"]],
    ]);
    expect(
      tableProblems(
        tables,
        [
          { name: "carried", omit: ["both", "gone"] },
          { name: "stays", omit: ["id"] },
        ],
        { carried: ["id", "both"], not_carried: ["id"] },
        ["stays", "dropped"],
      ),
    ).toEqual([
      "carried.new_column: says nothing",
      "carried.both: listed as moving, but omitted",
      "carried.gone: no such column",
      "new_table: says nothing",
      "stays: listed as staying, but it is carried",
      "not_carried: listed as carried, but no module carries it",
      "dropped: no such table",
    ]);
  });

  it("finds a document's key with and without its type written out", () => {
    expect(
      documentKeys('defineSettingsDocument<{ a: Record<string, boolean> }>({ module: "x",'),
    ).toEqual(["x"]);
    expect(documentKeys('defineSettingsDocument({\n  module: "y",')).toEqual(["y"]);
    expect(documentKeys("defineSettingsDocument<Doc>(definition)")).toEqual(["?"]);
    expect(documentKeys("export function defineSettingsDocument<T extends object>(")).toEqual([]);
  });
});
