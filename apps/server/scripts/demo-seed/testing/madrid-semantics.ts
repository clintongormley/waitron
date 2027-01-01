import { createHash } from "node:crypto";
import { verifyPassword, verifyPin } from "@waitron/identity";
import { sql } from "drizzle-orm";
import type { Database } from "@waitron/db";
import { EACH_UNIT_ID } from "@waitron/menu";

type Cell = null | string | number | Uint8Array;
export type MadridRow = Record<string, Cell>;
export interface MadridColumn {
  name: string;
  type: string;
  notnull: number;
  dflt_value: Cell;
  pk: number;
}
export interface MadridForeignKey {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
  on_update: string;
  on_delete: string;
  match: string;
}
export interface MadridTable {
  columns: MadridColumn[];
  foreignKeys: MadridForeignKey[];
  rows: MadridRow[];
}
export interface MadridSemantics {
  tables: Record<string, MadridTable>;
}

function ident(name: string): string {
  return '"' + name.replaceAll('"', '""') + '"';
}

export async function readMadridSemantics(db: Database): Promise<MadridSemantics> {
  const tables: Record<string, MadridTable> = {};
  for (const { name } of db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not glob 'sqlite_*' and name not glob '__drizzle_migrations*' order by name`,
  )) {
    const columns = db
      .all<MadridColumn>(sql.raw(`pragma table_info(${ident(name)})`))
      .map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, dflt_value, pk }));
    const foreignKeys = db.all<MadridForeignKey>(
      sql.raw(`pragma foreign_key_list(${ident(name)})`),
    );
    const rows = db
      .all<MadridRow>(sql.raw(`select * from ${ident(name)}`))
      .map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [
            key,
            value instanceof Uint8Array
              ? "sha256:" + createHash("sha256").update(value).digest("hex")
              : value,
          ]),
        ),
      );
    tables[name] = { columns, foreignKeys, rows };
  }
  return { tables };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
/** Recompute every published menu fingerprint (`content_hash`) from its document, including the
 * fingerprints one menu's document holds for another. `alias` maps each other string, and
 * `editDocumentRow` edits a copy of each object inside a document before it is hashed. */
export function recomputeMadridHashes(
  result: CanonicalMadridSemantics,
  {
    alias = (value) => value,
    editDocumentRow = () => {},
  }: {
    alias?: (value: string) => string;
    editDocumentRow?: (row: Record<string, unknown>) => void;
  } = {},
): void {
  const documents = new Map<string, unknown>();
  for (const row of Object.values(result.tables.menu_versions!.rows))
    documents.set(String(row.content_hash), row.document);
  const hashes = new Map<string, string>();
  const visiting = new Set<string>();
  function rewrite(value: unknown, document = false): unknown {
    if (typeof value === "string") {
      if (documents.has(value)) {
        const cached = hashes.get(value);
        if (cached) return cached;
        if (visiting.has(value)) throw new Error("cyclic Madrid document hash");
        visiting.add(value);
        const next = createHash("sha256")
          .update(stable(rewrite(documents.get(value), true)))
          .digest("hex");
        hashes.set(value, next);
        visiting.delete(value);
        return next;
      }
      return alias(value);
    }
    if (Array.isArray(value)) return value.map((child) => rewrite(child, document));
    if (value !== null && typeof value === "object") {
      const row = { ...value } as Record<string, unknown>;
      if (document) editDocumentRow(row);
      return Object.fromEntries(
        Object.entries(row).map(([key, child]) => [alias(key), rewrite(child, document)]),
      );
    }
    return value;
  }
  for (const table of Object.values(result.tables)) {
    const rows: typeof table.rows = {};
    for (const originalRow of Object.values(table.rows)) {
      const row = Object.fromEntries(
        Object.entries(originalRow).map(([key, value]) => [
          key,
          rewrite(value, key === "document"),
        ]),
      );
      const key = typeof row.id === "string" ? row.id : stable(row);
      if (Object.hasOwn(rows, key))
        throw new Error(`duplicate Madrid identity after a reviewed change: ${key}`);
      rows[key] = row;
    }
    table.rows = Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b)));
  }
}

/** Refuses a table only one of the two captures holds. */
export function assertSameMadridTables(
  original: CanonicalMadridSemantics,
  seeded: CanonicalMadridSemantics,
): void {
  for (const name of new Set([...Object.keys(original.tables), ...Object.keys(seeded.tables)]))
    if (!original.tables[name] || !seeded.tables[name])
      throw new Error(`Madrid table added or removed: ${name}`);
}

/** Each fact is `[field, declared, found]`; the first that differs is refused, naming `subject`. */
export function assertMadridFacts(facts: [string, unknown, unknown][], subject: string): void {
  for (const [field, want, found] of facts)
    if (stable(found) !== stable(want))
      throw new Error(`Madrid declared ${field} differs: ${subject}`);
}

/** Recomputes `result`'s menu hashes, then refuses any menu version that differs from `seeded`'s. */
export function assertMadridVersionsMatch(
  result: CanonicalMadridSemantics,
  seeded: CanonicalMadridSemantics,
): void {
  recomputeMadridHashes(result);
  const resultVersions = result.tables.menu_versions!.rows;
  const seededVersions = seeded.tables.menu_versions!.rows;
  if (
    Object.keys(resultVersions).length !== Object.keys(seededVersions).length ||
    Object.entries(resultVersions).some(([k, row]) => stable(row) !== stable(seededVersions[k]))
  )
    throw new Error("Madrid row changed or removed: menu_versions");
}

function digest(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}
export interface CanonicalMadridTable {
  columns: MadridColumn[];
  foreignKeys: MadridForeignKey[];
  rows: Record<string, Record<string, unknown>>;
}
export interface CanonicalMadridSemantics {
  tables: Record<string, CanonicalMadridTable>;
}

export async function canonicalMadridSemantics(
  snapshot: MadridSemantics,
): Promise<CanonicalMadridSemantics> {
  const ids = new Map<string, { table: string; row: MadridRow }>();
  for (const [table, value] of Object.entries(snapshot.tables)) {
    for (const row of value.rows) {
      if (typeof row.id === "string" && UUID.test(row.id)) {
        if (ids.has(row.id)) throw new Error(`duplicate generated identity: ${table}`);
        ids.set(row.id, { table, row });
      }
    }
    const groups = new Map<number, MadridForeignKey[]>();
    for (const foreignKey of value.foreignKeys) {
      const group = groups.get(foreignKey.id) ?? [];
      group.push(foreignKey);
      groups.set(foreignKey.id, group);
    }
    for (const group of groups.values()) {
      const target = snapshot.tables[group[0]!.table];
      if (!target) throw new Error(`unresolved foreign table: ${table}`);
      for (const row of value.rows) {
        if (group.some((key) => row[key.from] === null)) continue;
        if (
          !target.rows.some((candidate) =>
            group.every((key) => row[key.from] === candidate[key.to]),
          )
        ) {
          throw new Error(
            `unresolved foreign relationship: ${table}.${group.map((key) => key.from).join(",")}`,
          );
        }
      }
    }
  }
  const aliases = new Map<string, string>();
  const visiting = new Set<string>();
  const alias = (id: Cell): unknown => {
    if (typeof id !== "string" || !UUID.test(id)) return id;
    // A product without a stored unit publishes this fixed virtual Each id.
    if (id === EACH_UNIT_ID) return id;
    const cached = aliases.get(id);
    if (cached) return cached;
    const entry = ids.get(id);
    if (!entry) throw new Error(`unresolved reference: ${id}`);
    if (visiting.has(id)) throw new Error(`cyclic semantic identity: ${entry.table}`);
    visiting.add(id);
    const { table, row } = entry;
    const parts = (...keys: string[]) => keys.map((key) => alias(row[key]!));
    let key: unknown[];
    switch (table) {
      case "absences":
        key = parts("person_id", "starts_on");
        break;
      case "attendance_days":
        key = parts("business_day");
        break;
      case "before_waitron":
        key = parts("employment_id");
        break;
      case "employment_terms":
        key = parts("employment_id", "starts_on");
        break;
      case "employments":
        key = parts("person_id", "start_date");
        break;
      case "person_limits":
        key = parts("person_id", "kind");
        break;
      case "roster_versions":
        key = parts("period_start");
        break;
      case "rule_profile_versions":
        key = parts("profile_id", "starts_on");
        break;
      case "rule_profiles":
        key = parts("name");
        break;
      case "shifts":
        key = parts("person_id", "starts_at");
        break;
      case "staffing_blocks":
        key = parts("day_id", "staff_role_id", "starts_at");
        break;
      case "staffing_days":
        key = parts("department_id", "season_id", "weekday");
        break;
      case "time_entries":
        key = parts("node_id", "sequence_no");
        break;
      case "locations": {
        const venue = snapshot.tables.settings?.rows.find((row) => row.module === "venue");
        key = [row.name ?? JSON.parse(String(venue?.doc ?? "{}")).name];
        break;
      }
      case "activity_log": {
        const data = JSON.parse(String(row.data)) as Record<string, unknown>;
        if (typeof data.staffRoleId === "string") data.staffRoleId = alias(data.staffRoleId);
        if (typeof data.roleId === "string") data.roleId = alias(data.roleId);
        key = [...parts("kind", "subject_id", "at"), JSON.stringify(data)];
        break;
      }
      case "menus":
      case "customer_menu_styles":
      case "categories":
      case "departments":
      case "device_profiles":
      case "extra_lists":
      case "kitchen_courses":
      case "kitchen_stations":
      case "nodes":
      case "option_lists":
      case "printers":
      case "staff_roles":
      case "seasons":
      case "special_days":
        key = parts("name");
        break;
      case "roles":
        key = parts("built_in_key");
        break;
      case "persons":
        key = parts("email");
        break;
      case "adjustment_reasons":
        key = parts("kind", "name");
        break;
      case "units":
        key = parts("seed_key", "staff_name");
        break;
      case "media_images":
        key = parts("filename");
        break;
      case "products":
        key = row.parent_id === null ? parts("image") : parts("parent_id", "variant_order");
        break;
      case "sections":
        key = [
          ...parts("owner_menu_id", "role"),
          row.internal_name ?? ids.get(String(row.owner_menu_id))!.row.name,
        ];
        break;
      case "section_members":
        key = parts("section_id", "position");
        break;
      case "option_labels":
      case "extra_list_items":
        key = parts("list_id", "sort");
        break;
      case "menu_items":
        key = parts("menu_id", "product_id");
        break;
      case "set_menu_lines":
        key = parts("menu_id", "position");
        break;
      case "menu_versions":
        key = parts("menu_id", "number");
        break;
      case "table_types":
      case "booking_profiles":
      case "menu_periods":
        key = parts("department_id", "name");
        break;
      case "department_days":
        key = parts("department_id", "season_id", "weekday", "special_day_date_id");
        break;
      case "booking_paint_days":
        key = parts("department_id", "season_id", "special_day_date_id", "weekday");
        break;
      case "booking_paint_blocks":
      case "department_day_ranges":
        key = parts("day_id", "starts_at", "ends_at");
        break;
      case "opening_hours":
        key = parts(
          "department_id",
          "zone_id",
          "season_id",
          "special_day_date_id",
          "weekday",
          "starts_at",
        );
        break;
      case "zone_days":
        key = parts("zone_id", "season_id", "weekday", "special_day_date_id");
        break;
      case "zone_day_ranges":
        key = parts("day_id", "kind", "starts_at", "ends_at");
        break;
      case "special_day_dates":
        key = parts("special_day_id", "date");
        break;
      case "floor_zones":
        key = parts("name");
        break;
      case "dining_tables":
      case "floor_plan_tables":
        key = parts("zone_id", "label");
        break;
      case "floor_plan_sets": {
        const rows =
          row.department_id === undefined
            ? snapshot.tables.department_floor_plan_sets!.rows.filter((set) => set.set_id === id)
            : [row];
        if (rows.length !== 1) throw new Error("ambiguous floor set owner");
        key = [alias(rows[0]!.department_id!), rows[0]!.name];
        break;
      }
      case "floor_plans":
        key = parts("zone_id", "set_id");
        break;
      case "floor_plan_placements":
        key = parts("plan_id", "plan_table_id");
        break;
      case "floor_reset_tables":
        key = parts("zone_id", "table_id");
        break;
      case "invoice_series":
        key = parts("node_id", "code", "purpose");
        break;
      case "verifactu_identities":
        key = parts("node_id", "numero_instalacion");
        break;
      case "dashboard_sessions":
        key = parts("person_id", "created_at");
        break;
      case "product_modifiers":
        key = parts("product_id", "sort");
        break;
      case "product_takeaway_vat_rates":
        key = parts("product_id", "starts_on");
        break;
      case "routing_cells":
        key = parts("category_id", "product_id", "zone_id");
        break;
      default:
        throw new Error(`unclassified identity: ${table}`);
    }
    const resolved = `@${table}:${stable(key)}`;
    if ([...aliases.values()].includes(resolved))
      throw new Error(`duplicate semantic identity: ${resolved}`);
    aliases.set(id, resolved);
    visiting.delete(id);
    return resolved;
  };
  for (const id of ids.keys()) alias(id);
  const documents = new Map<string, unknown>();
  for (const row of snapshot.tables.menu_versions?.rows ?? []) {
    const document: unknown = JSON.parse(String(row.document));
    if (digest(document) !== row.content_hash) throw new Error("published document hash mismatch");
    documents.set(String(row.content_hash), document);
  }
  const normalizedHashes = new Map<string, string>();
  const hashVisiting = new Set<string>();
  const normalize = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (UUID.test(value)) return alias(value);
      if (documents.has(value)) {
        const cached = normalizedHashes.get(value);
        if (cached) return cached;
        if (hashVisiting.has(value)) throw new Error("cyclic published hashes");
        hashVisiting.add(value);
        const hash = digest(normalize(documents.get(value)));
        hashVisiting.delete(value);
        normalizedHashes.set(value, hash);
        return hash;
      }
      if (value.startsWith("{") || value.startsWith("[")) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(value);
        } catch {
          return value;
        }
        return normalize(parsed);
      }
      return value;
    }
    if (Array.isArray(value)) return value.map(normalize);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entry]) => [UUID.test(key) ? String(alias(key)) : key, normalize(entry)]),
      );
    }
    return value;
  };
  const tables: CanonicalMadridSemantics["tables"] = {};
  for (const [table, data] of Object.entries(snapshot.tables)) {
    const rows: CanonicalMadridTable["rows"] = {};
    for (const original of data.rows) {
      const row: Record<string, unknown> = {};
      for (const [column, value] of Object.entries(original)) row[column] = normalize(value);
      if (table === "persons") {
        if (
          typeof original.pin_hash !== "string" ||
          !(await verifyPin("5555", original.pin_hash)) ||
          (await verifyPin("9998", original.pin_hash))
        )
          throw new Error("PIN verification mismatch");
        row.pin_hash = "verified:5555;refused:9998";
        if (original.password_hash !== null) {
          if (
            typeof original.password_hash !== "string" ||
            !(await verifyPassword("dashPass123", original.password_hash)) ||
            (await verifyPassword("wrong-password", original.password_hash))
          )
            throw new Error("password verification mismatch");
          row.password_hash = "verified:demo-password;refused:wrong-password";
        }
      }
      if (table === "dashboard_sessions") {
        if (typeof original.token_hash !== "string" || !/^[a-f0-9]{64}$/.test(original.token_hash))
          throw new Error("management token hash mismatch");
        row.token_hash = "generated:sha256";
      }
      const key = typeof original.id === "string" ? String(alias(original.id)) : stable(row);
      if (Object.hasOwn(rows, key)) throw new Error(`duplicate semantic identity: ${table}:${key}`);
      rows[key] = row;
    }
    tables[table] = {
      columns: data.columns,
      foreignKeys: data.foreignKeys,
      rows: Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b))),
    };
  }
  return { tables };
}
