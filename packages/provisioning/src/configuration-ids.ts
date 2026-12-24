import { importAccessRole } from "@waitron/identity";
import { readSettings, type Database, type Transaction } from "@waitron/db";
import type { ConfigurationTransferTable, WaitronModule } from "@waitron/module";
import { AppError, isUuid } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { heldIn, missingFrom, transferredDocuments } from "./settings-transfer.js";
import "./errors.js";

type Row = Record<string, unknown>;

function mapJsonPath(
  value: unknown,
  path: readonly string[],
  map: (id: string) => string | undefined,
  field: string,
  wildcardSelected = false,
): unknown {
  if (value === null) return null;
  if (path.length === 0) {
    if (typeof value !== "string") throw new AppError("setup.request_invalid", { field });
    return map(value);
  }
  if (typeof value !== "object") {
    if (wildcardSelected) return value;
    throw new AppError("setup.request_invalid", { field });
  }
  const [step, ...rest] = path;
  if (Array.isArray(value)) {
    if (step !== "*") throw new AppError("setup.request_invalid", { field });
    return value
      .map((item) => mapJsonPath(item, rest, map, field, true))
      .filter((item) => item !== undefined);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      step === "*" || step === key
        ? (mapJsonPath(item, rest, map, field, step === "*") ?? null)
        : item,
    ]),
  );
}

export function rewriteJsonReferences(
  row: Record<string, unknown>,
  declaration: ConfigurationTransferTable,
  map: (id: string, field: string, column: string) => string | undefined,
): void {
  for (const reference of declaration.jsonReferences ?? []) {
    const field = `${declaration.name}.${reference.column}`;
    const source = row[reference.column];
    if (source === null) continue;
    if (typeof source !== "string") throw new AppError("setup.request_invalid", { field });
    let value: unknown;
    try {
      value = JSON.parse(source);
    } catch {
      throw new AppError("setup.request_invalid", { field });
    }
    for (const path of reference.paths)
      value = mapJsonPath(value, path, (id) => map(id, field, reference.column), field);
    row[reference.column] = JSON.stringify(value);
  }
}

/** Refuses an id that is not a lower-case UUID or is used twice in one table, and a declared
 * reference to a row the file does not bring. A value naming the exporting person is kept only in a
 * `references` column, where {@link destinationIds} gives it to the new administrator. */
export function checkConfigurationIds(
  tables: readonly (readonly [ConfigurationTransferTable, readonly Row[]])[],
  sourceOperatorId: string,
): void {
  const imported = new Set<string>();
  for (const [{ name }, rows] of tables) {
    const seen = new Set<string>();
    for (const { id, person_id: personId } of rows) {
      if (typeof id !== "string") continue;
      // Lookups lower the case of the id they are given, and the column compares byte for byte.
      if (!isUuid(id) || id !== id.toLowerCase() || seen.has(id))
        throw new AppError("setup.request_invalid", { field: `${name}.id` });
      seen.add(id);
      if ((name === "persons" ? id : personId) !== sourceOperatorId) imported.add(id);
    }
  }
  for (const [declaration, rows] of tables) {
    for (const row of rows) {
      for (const column of declaration.references ?? []) {
        const value = row[column] ?? null;
        if (value === null || (value !== "" && value === sourceOperatorId)) continue;
        if (typeof value !== "string" || !imported.has(value))
          throw new AppError("setup.request_invalid", { field: `${declaration.name}.${column}` });
      }
      rewriteJsonReferences({ ...row }, declaration, (id, field) => {
        if (!imported.has(id)) throw new AppError("setup.request_invalid", { field });
        return id;
      });
    }
  }
}

/** Imports the roles and answers the id each exported id has here: its own, except that a built-in
 * role is the destination's own and the exporting person is the administrator setup made. */
export async function destinationIds(
  tx: Transaction,
  roles: readonly Row[],
  sourceOperatorId: string,
  administratorId: string | undefined,
): Promise<(id: string) => string> {
  const replaced = new Map<string, string>();
  for (const role of roles) replaced.set(String(role.id), await importAccessRole(tx, role));
  if (sourceOperatorId !== "" && administratorId !== undefined)
    replaced.set(sourceOperatorId, administratorId);
  return (id) => replaced.get(id) ?? id;
}

/** Every declared `references` or `jsonReferences` value, and every id in a settings document that
 * transfers (under `settings.<module>`), that names no row of the modules' transferred tables. Only
 * a settings document says which of those tables the row must be in. */
export async function unresolvedReferences(
  db: Database | Transaction,
  modules: readonly WaitronModule[],
): Promise<{ table: string; column: string; id: string }[]> {
  const tables: ConfigurationTransferTable[] = modules.flatMap((module) =>
    module.configurationTransfer?.kind === "tables" ? module.configurationTransfer.tables : [],
  );
  const withId = await db.execute<{ name: string }>(sql`
    select t.name from sqlite_schema t join pragma_table_info(t.name) c
    where t.type = 'table' and c.name = 'id'
  `);
  const named = new Set(withId.rows.map(({ name }) => name));
  const rowsOf: Record<string, { id: string }[]> = {};
  for (const { name } of tables)
    if (named.has(name))
      rowsOf[name] = (
        await db.execute<{ id: string }>(sql`select id from ${sql.identifier(name)}`)
      ).rows;
  const held = new Set(Object.values(rowsOf).flatMap((rows) => rows.map(({ id }) => id)));
  const missing: { table: string; column: string; id: string }[] = [];
  for (const declaration of tables) {
    const table = declaration.name;
    const json = (declaration.jsonReferences ?? []).map(({ column }) => column);
    const references = declaration.references ?? [];
    if (json.length + references.length === 0) continue;
    const { rows } = await db.execute<Row>(sql`
      select ${sql.join(
        [...new Set([...references, ...json])].map((column) => sql.identifier(column)),
        sql`, `,
      )} from ${sql.identifier(table)}
    `);
    for (const row of rows) {
      for (const column of references) {
        const id = row[column];
        if (typeof id === "string" && !held.has(id)) missing.push({ table, column, id });
      }
      rewriteJsonReferences(row, declaration, (id, _field, column) => {
        if (!held.has(id)) missing.push({ table, column, id });
        return id;
      });
    }
  }
  const heldRow = heldIn(rowsOf);
  for (const definition of transferredDocuments(modules)) {
    const { doc } = await readSettings(db, definition);
    for (const id of missingFrom(definition, doc, heldRow))
      missing.push({ table: "settings", column: definition.module, id });
  }
  return missing;
}
