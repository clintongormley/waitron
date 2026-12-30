import {
  readSettings,
  replaceTransferredSettings,
  type Database,
  type HeldRow,
  type Transaction,
  type SettingsDocument,
} from "@waitron/db";
import type { WaitronModule } from "@waitron/module";
import { AppError } from "@waitron/shared";
import "./errors.js";

export interface TransferredSettings {
  readonly version: number;
  readonly doc: object;
}
export function transferredDocuments(
  modules: readonly WaitronModule[],
): SettingsDocument<object>[] {
  return modules
    .flatMap((module) => module.settings ?? [])
    .filter((definition) => definition.transfers !== false);
}
function fieldsOf(doc: object, fields: readonly string[]): object {
  const values = doc as Record<string, unknown>;
  return Object.fromEntries(fields.map((field) => [field, values[field]]));
}

/** Looks a row up by table and id in `tables`. */
export function heldIn(tables: Readonly<Record<string, readonly { id?: unknown }[]>>): HeldRow {
  const ids = new Map(
    Object.entries(tables).map(([table, rows]) => [table, new Set(rows.map(({ id }) => id))]),
  );
  return (table, id) => ids.get(table)?.has(id) ?? false;
}

/** The ids `doc` holds that `held` does not know. */
export function missingFrom(
  definition: SettingsDocument<object>,
  doc: object,
  held: HeldRow,
): string[] {
  const missing: string[] = [];
  definition.clearMissing?.(doc, (table, id) => {
    if (!held(table, id)) missing.push(id);
    return true;
  });
  return missing;
}

/** Each transferring document, less its choices naming a row `held` does not know. */
export async function exportSettingsDocuments(
  db: Database | Transaction,
  modules: readonly WaitronModule[],
  held: HeldRow,
  include?: ReadonlySet<string>,
): Promise<Record<string, TransferredSettings>> {
  const entries: Record<string, TransferredSettings> = {};
  for (const definition of transferredDocuments(modules)) {
    const { doc: saved, revision } = await readSettings(db, definition);
    if (revision > 0) {
      const cleared = definition.clearMissing?.(saved, held) ?? saved;
      const { restricted } = definition;
      const doc =
        restricted && !include?.has(restricted.permission)
          ? { ...cleared, ...restricted.values }
          : cleared;
      const fields = definition.transfers;
      entries[definition.module] = {
        version: definition.version,
        doc: typeof fields === "boolean" ? doc : fieldsOf(doc, fields),
      };
    }
  }
  return entries;
}
/** Refuses an imported document naming a row `held` does not know. */
export function checkSettingsReferences(
  entries: Readonly<Record<string, TransferredSettings>>,
  modules: readonly WaitronModule[],
  held: HeldRow,
): void {
  for (const definition of transferredDocuments(modules)) {
    const doc = entries[definition.module]?.doc;
    if (doc !== undefined && missingFrom(definition, doc, held).length > 0)
      throw new AppError("setup.request_invalid", { field: `settings.${definition.module}` });
  }
}

export function checkImportedSettings(
  entries: Readonly<Record<string, TransferredSettings>>,
  modules: readonly WaitronModule[],
): Map<string, object> {
  const definitions = new Map(
    transferredDocuments(modules).map((definition) => [definition.module, definition]),
  );
  const docs = new Map<string, object>();
  for (const [key, entry] of Object.entries(entries)) {
    const definition = definitions.get(key);
    if (definition === undefined)
      throw new AppError("setup.request_invalid", { field: "settings" });
    if (entry.version > definition.version) throw new AppError("setup.configuration_newer", {});
    if (entry.version < definition.version) throw new AppError("setup.configuration_outdated", {});
    const fields = typeof definition.transfers === "boolean" ? undefined : definition.transfers;
    const extra =
      fields === undefined
        ? undefined
        : Object.keys(entry.doc).find((field) => !fields.includes(field));
    if (extra !== undefined)
      throw new AppError("setup.request_invalid", { field: `settings.${key}.${extra}` });
    const parsed = definition.parse(
      fields === undefined ? entry.doc : { ...definition.defaults(), ...entry.doc },
    );
    if (!parsed.ok)
      throw new AppError("setup.request_invalid", { field: `settings.${key}.${parsed.field}` });
    docs.set(key, fields === undefined ? parsed.doc : fieldsOf(parsed.doc, fields));
  }
  return docs;
}
export async function importSettingsDocuments(
  tx: Transaction,
  entries: Readonly<Record<string, TransferredSettings>>,
  modules: readonly WaitronModule[],
): Promise<void> {
  const docs = checkImportedSettings(entries, modules);
  await replaceTransferredSettings(tx, transferredDocuments(modules), docs);
}
