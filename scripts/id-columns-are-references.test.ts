import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, describe, expect, it } from "vitest";
import { ALL_MODULES } from "../packages/composition/src/index.js";
import { applyMigrations } from "../packages/migrations/src/apply.js";
import { migrationOptionsFor } from "../packages/migrations/src/manifest.js";
import type { ConfigurationTransferTable } from "../packages/module/src/module.js";
import { orderedMigrationSets } from "../packages/module/src/module.js";
import { boxScope } from "../packages/provisioning/src/go-live-scope.js";
import { scratchParent } from "./scratch-dir.mjs";

/**
 * A configuration import keeps every row's id, and checks that the row exists only for foreign-key
 * columns, the columns a table declares in `references`, and declared JSON paths
 * (`importConfigurationTables`, `packages/provisioning/src/configuration-transfer.ts`); the export
 * leaves out `omit` columns. In any other column a missing row would not be noticed. This guard
 * fails when a column of a transferred table looks like it holds an id and is none of `id`, a
 * foreign key, a `references`, `jsonReferences` or `omit` entry, or a column `NOT_REFERENCES` lists
 * below. It reads what a same-box copy brings beyond the file the same way.
 *
 * Weaker than its name. It knows an id column only by its NAME — ending `_id` or `_ids` — so a
 * reference spelt otherwise (`parent`, `layout`) is invisible to it. It reads the schema a real
 * migrate builds, never the rows, so it cannot tell an allow-listed column from one that started
 * holding an id after it was listed. A JSON column without a `json_valid` CHECK is invisible
 * unless its name ends in `_ids`.
 */

/** Id-shaped columns an import may carry unchecked, each with the reason. */
const NOT_REFERENCES: Readonly<Record<string, string>> = {
  "printers.poll_id":
    "free text the operator types for a cloud-poll printer (`apps/server/src/print-printers-routes.ts`), no row's id",
  "print_agents.node_id":
    "the box's own id, in `nodes`, which stays behind; the same-box copy sets it itself",
  "webauthn_credentials.credential_id":
    "the id the passkey's authenticator chose (`packages/identity/src/passkey.ts`), no row's id",
  "translation_sources.item_id":
    "a row of the table `kind` names; a note whose row did not come matches nothing, and refusing it would stop Go live",
};

const ID_SHAPED = /_ids?$/;
const JSON_WITHOUT_IDS: Readonly<Record<string, string>> = {
  "customer_menu_styles.appearance":
    "three hex colours and two font choices checked by checkedCustomerMenuAppearance, no row ids",
  "booking_profiles.arrivals":
    "times, minutes and guests parseBookingProfile (`packages/bookings/src/online/profile.ts`) admits, no row ids",
  "booking_profiles.accept":
    "a choice and two numbers parseBookingProfile (`packages/bookings/src/online/profile.ts`) admits, no row ids",
  "section_members.folder_names":
    "language-to-display-text pairs parsed through isNamesMap (`packages/menu/src/include-folder.ts`), never row ids",
  "rule_profile_versions.figures":
    "the figures parseRuleFigures (`packages/workforce/src/work-rules.ts`) admits, no row ids",
  "employment_terms.differences":
    "the figures parseRuleDifferences (`packages/workforce/src/work-rules.ts`) admits, no row ids",
  "person_limits.weekdays":
    "days of the week, 0 to 6, checked by parseLimit (`packages/workforce/src/person-limits.ts`), no row ids",
};

interface TableSchema {
  readonly columns: readonly string[];
  readonly foreignKeys: readonly string[];
  readonly jsonColumns: readonly string[];
}

/** `table.column` for every id-shaped column the import would carry across unchecked. */
function uncheckedIdColumns(
  declarations: readonly ConfigurationTransferTable[],
  schema: (table: string) => TableSchema,
  notReferences: Readonly<Record<string, string>>,
  jsonWithoutIds: Readonly<Record<string, string>> = JSON_WITHOUT_IDS,
): string[] {
  const found: string[] = [];
  for (const declaration of declarations) {
    const { columns, foreignKeys, jsonColumns } = schema(declaration.name);
    const jsonHandled = new Set([
      ...(declaration.jsonReferences ?? []).map((entry) => entry.column),
      ...(declaration.omit ?? []),
    ]);
    const handled = new Set([
      "id",
      ...foreignKeys,
      ...(declaration.references ?? []).filter((column) => !column.endsWith("_ids")),
      ...(declaration.omit ?? []),
      ...jsonHandled,
    ]);
    for (const column of columns) {
      const name = `${declaration.name}.${column}`;
      if (
        (ID_SHAPED.test(column) && !handled.has(column) && !(name in notReferences)) ||
        (jsonColumns.includes(column) && !jsonHandled.has(column) && !(name in jsonWithoutIds))
      ) {
        found.push(name);
      }
    }
  }
  return found;
}

const declarations = boxScope(ALL_MODULES, [], {
  today: "2026-12-26",
  sessionId: "0000000a-0000-4000-8000-000000000000",
  sameTaxpayer: true,
}).flatMap((module) =>
  module.configurationTransfer?.kind === "tables" ? module.configurationTransfer.tables : [],
);

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});

const directory = mkdtempSync(join(scratchParent(), "wt-id-columns-guard-"));
scratch.push(directory);
await applyMigrations(directory, migrationOptionsFor(orderedMigrationSets(ALL_MODULES), null));
const connection = new DatabaseSync(join(directory, "venue.db"));
afterAll(() => connection.close());

function realSchema(table: string): TableSchema {
  const stored = connection
    .prepare("select sql from sqlite_schema where type='table' and name=?")
    .get(table);
  const jsonColumns = [
    ...String(stored?.sql ?? "").matchAll(
      /json_valid\s*\(\s*(?:(?:"[^"]+"|`[^`]+`|\w+)\s*\.\s*)?(?:"([^"]+)"|`([^`]+)`|(\w+))\s*\)/gi,
    ),
  ].map((match) => match[1] ?? match[2] ?? match[3]!);
  return {
    jsonColumns: [...new Set(jsonColumns)],
    columns: connection
      .prepare("select name from pragma_table_info(?)")
      .all(table)
      .map((row) => String(row.name)),
    foreignKeys: connection
      .prepare(`select "from" from pragma_foreign_key_list(?)`)
      .all(table)
      .map((row) => String(row.from)),
  };
}

describe("every id-holding column of a transferred table is checked or left out of the export", () => {
  it("extracts JSON CHECK columns from the real stored table definition", () => {
    expect(realSchema("party_allergy_guests").jsonColumns).toEqual(["allergens"]);
  });

  it("reports a JSON column until its paths are declared", () => {
    const schema = () => ({ columns: ["views"], foreignKeys: [], jsonColumns: ["views"] });
    expect(uncheckedIdColumns([{ name: "t" }], schema, {})).toEqual(["t.views"]);
    expect(
      uncheckedIdColumns(
        [{ name: "t", jsonReferences: [{ column: "views", paths: [["*", "*"]] }] }],
        schema,
        {},
      ),
    ).toEqual([]);
  });

  it("requires JSON-specific handling for an _ids column", () => {
    const schema = () => ({ columns: ["zone_ids"], foreignKeys: [], jsonColumns: [] });
    expect(uncheckedIdColumns([{ name: "t", references: ["zone_ids"] }], schema, {})).toEqual([
      "t.zone_ids",
    ]);
  });

  it("permits omitting a JSON column from the export", () => {
    const schema = () => ({ columns: ["views"], foreignKeys: [], jsonColumns: ["views"] });
    expect(uncheckedIdColumns([{ name: "t", omit: ["views"] }], schema, {})).toEqual([]);
    expect(uncheckedIdColumns([{ name: "t" }], schema, {})).toEqual(["t.views"]);
  });

  it("permits JSON without ids only with its own reason", () => {
    const schema = () => ({ columns: ["doc"], foreignKeys: [], jsonColumns: ["doc"] });
    expect(
      uncheckedIdColumns([{ name: "t" }], schema, {}, { "t.doc": "display options, no row ids" }),
    ).toEqual([]);
    expect(uncheckedIdColumns([{ name: "t" }], schema, {}, {})).toEqual(["t.doc"]);
  });

  it("declares JSON references only for columns the transferred table has", () => {
    for (const declaration of declarations) {
      for (const reference of declaration.jsonReferences ?? []) {
        expect(realSchema(declaration.name).columns).toContain(reference.column);
      }
    }
  });

  it("finds none the import would carry across unchecked", () => {
    expect(uncheckedIdColumns(declarations, realSchema, NOT_REFERENCES)).toEqual([]);
  });

  it("reports a synthetic reference until it is declared", () => {
    const schema = () => ({ columns: ["id", "target_id"], foreignKeys: [], jsonColumns: [] });
    expect(
      uncheckedIdColumns([{ name: "zz_owners", references: ["target_id"] }], schema, {}),
    ).toEqual([]);
    expect(uncheckedIdColumns([{ name: "zz_owners" }], schema, {})).toEqual([
      "zz_owners.target_id",
    ]);
  });

  // The other direction: an id-shaped column that holds no row id passes once listed, and only then.
  it("passes a listed id-shaped column that is not a reference, and reports it unlisted", () => {
    expect(uncheckedIdColumns(declarations, realSchema, {}).sort()).toEqual([
      "print_agents.node_id",
      "printers.poll_id",
      "translation_sources.item_id",
      "webauthn_credentials.credential_id",
    ]);
  });

  it("lists only columns that exist and that the import would otherwise leave alone", () => {
    for (const name of Object.keys(NOT_REFERENCES)) {
      const [table, column] = name.split(".");
      const declaration = declarations.find((entry) => entry.name === table);
      expect(declaration, name).toBeDefined();
      expect(realSchema(table!).columns, name).toContain(column);
      const others = { ...NOT_REFERENCES };
      delete others[name];
      expect(uncheckedIdColumns([declaration!], realSchema, others), name).toEqual([name]);
    }
  });

  // An unknown table name reads back no columns and would pass every case above.
  it("reads columns for every transferred table", () => {
    expect(declarations.length).toBeGreaterThanOrEqual(40);
    for (const declaration of declarations) {
      expect(realSchema(declaration.name).columns.length, declaration.name).toBeGreaterThan(0);
    }
  });
});
