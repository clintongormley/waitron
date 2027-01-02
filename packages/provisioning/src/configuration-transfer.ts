import { buildMenuDocument } from "@waitron/menu";
import {
  assertUsableAdminRemains,
  listAdminHolders,
  prepareAccessRoleImport,
  importAccessRoleMembership,
} from "@waitron/identity";
import { createStarterStaffRole } from "@waitron/staffing";
import { readStarterStaffLanguage } from "@waitron/venue-service";
import {
  exportSettingsDocuments,
  heldIn,
  checkImportedSettings,
  checkSettingsReferences,
  importSettingsDocuments,
  transferredDocuments,
  type TransferredSettings,
} from "./settings-transfer.js";
import { requireCountryTimeZone, starterName } from "@waitron/country-packs";
import {
  checkConfigurationIds,
  destinationIds,
  rewriteJsonReferences,
  unresolvedReferences,
} from "./configuration-ids.js";
import { isReceiptPrinterRow, printerArrivesWorking } from "./configuration-printers.js";
import { STARTER_JOB_ROLE_NAMES } from "./starter-content.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, notInArray, sql } from "drizzle-orm";
import {
  AppError,
  nodeId as brandNodeId,
  businessDayAt,
  cutoverForBusinessDay,
  firstUnusedStationColour,
  isStationColour,
  PRIVACY_CONTACT_FIELDS,
  splitBusinessDayChanges,
} from "@waitron/shared";
import {
  recordActivity,
  invoiceSeries,
  persons,
  personStaffRoles,
  roles,
  staffRoles,
  translationSources,
  readVenue,
  readVenueSettings,
  saveVenueFields,
  isPreparationSource,
  type PreparationSource,
  menus,
  VENUE_SETTINGS,
  readVenueClock,
  readTaxpayer,
  type BankAccount,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  migrationSetOf,
  modulesWithSets,
  type ConfigurationTransferTable,
  type WaitronModule,
} from "@waitron/module";
import {
  decryptArtifact,
  decryptArtifactAsync,
  encryptArtifact,
  encryptArtifactAsync,
} from "./artifact-cipher.js";
import { packArchive, unpackArchive } from "./backup-archive.js";
import "./errors.js";
import { assertImportedStationTimings } from "./kitchen-timing.js";
import { normalizeDayCutover } from "./venue-plan.js";
import { venueFiscalSelection } from "./venue-fiscal.js";
import {
  privacyContactChecked,
  readPrivacyContact,
  savePrivacyContact,
  type PrivacyContact,
} from "./privacy-contact.js";

const ENTRY = "configuration.json";

const MAX_ROWS_PER_TABLE = 100_000;

export interface PreparedVenue {
  country: string;
  taxId: string;
  legalName: string;
  taxpayerDomicile: string | null;
  name: string;
  invoiceLocales: string[];
  fiscalTerritory: string;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  timeZone: string;
  dayCutover: string;
  seriesCode: string;
  fullSeriesCode: string;
  correctiveSeriesCode: string;
  fullCorrectiveSeriesCode: string;
}

export async function buildConfigurationBundle(
  db: Transaction,
  source: {
    nodeId: string;
    sourceOperatorId?: string;
  },
  modules: readonly WaitronModule[],
  now: Date,
  moduleVersions: Record<string, number>,
  include?: ReadonlySet<string>,
): Promise<ConfigurationBundle> {
  const taxpayer = await db.execute<{
    country: string;
    taxId: string;
    legalName: string;
    taxpayerDomicile: string | null;
  }>(sql`
    select
      t.country, t.tax_id as "taxId", t.legal_name as "legalName",
      t.taxpayer_domicile as "taxpayerDomicile"
    from taxpayer t
    join nodes n on n.id = ${source.nodeId}
  `);
  const row = taxpayer.rows[0];
  if (row === undefined) throw new AppError("setup.request_invalid", { field: "venue" });
  const node = { nodeId: brandNodeId(source.nodeId) };
  const fields = await readVenue(db);
  const filing = venueFiscalSelection(modules, fields.fiscalTerritory).contribution?.id;
  const owners = modules.filter(
    (module) =>
      filing !== undefined &&
      module.fiscal?.id === filing &&
      module.provisioning?.seed?.series !== undefined,
  );
  if (owners.length > 1) throw new AppError("setup.request_invalid", { field: "venue" });
  const owner = owners[0];
  const live =
    owner === undefined
      ? await db
          .select({ code: invoiceSeries.code, purpose: invoiceSeries.purpose })
          .from(invoiceSeries)
          .where(and(eq(invoiceSeries.nodeId, node.nodeId), isNull(invoiceSeries.retiredAt)))
      : await owner.provisioning!.seed!.series!.bases(db, node);
  const codeFor = (purpose: string) =>
    live
      .filter((series) => series.purpose === purpose)
      .map((series) => series.code)
      .sort()
      .at(-1);
  const seriesCode = codeFor("standard");
  const fullSeriesCode = codeFor("full");
  const correctiveSeriesCode = codeFor("corrective");
  const fullCorrectiveSeriesCode = codeFor("full_corrective");
  if (
    seriesCode === undefined ||
    fullSeriesCode === undefined ||
    correctiveSeriesCode === undefined ||
    fullCorrectiveSeriesCode === undefined
  ) {
    throw new AppError("setup.request_invalid", { field: "venue" });
  }
  const { country, taxId, legalName, taxpayerDomicile } = row;
  const { doc } = await readVenueSettings(db);
  const clock = await readVenueClock(db);
  const businessDay = businessDayAt(clock, now);
  if (splitBusinessDayChanges(clock, businessDay).waiting.length > 0)
    throw new AppError("setup.request_invalid", { field: "businessDayStart" });
  const transferred = await exportConfigurationTables(db, modules, include);
  return {
    version: CONFIGURATION_FORMAT,
    createdAt: now.toISOString(),
    sourceOperatorId: source.sourceOperatorId ?? "",
    venue: {
      country,
      taxId,
      legalName,
      taxpayerDomicile,
      ...fields,
      dayCutover: `${cutoverForBusinessDay(clock, businessDay)}:00`,
      seriesCode,
      fullSeriesCode,
      correctiveSeriesCode,
      fullCorrectiveSeriesCode,
    },
    privacyContact: (await readPrivacyContact(db))!,
    contentLanguages:
      doc.contentLanguages === null
        ? null
        : { defaultLanguage: doc.defaultContentLanguage!, languages: doc.contentLanguages },
    holidayArea: doc.holidayArea,
    bankAccount: doc.bankAccount,
    settings: await exportSettingsDocuments(db, modules, heldIn(transferred.tables), include),
    modules: Object.fromEntries(
      Object.entries(moduleVersions).filter(([name]) =>
        modulesWithSets(modules).some((module) => module.name === name),
      ),
    ),
    ...transferred,
  };
}

const CONFIGURATION_FORMAT = 85;

export interface ConfigurationBundle {
  preparation?: PreparationSource;
  version: typeof CONFIGURATION_FORMAT;
  settings: Record<string, TransferredSettings>;
  createdAt: string;
  sourceOperatorId: string;
  venue: PreparedVenue;
  privacyContact: PrivacyContact;
  contentLanguages: { defaultLanguage: string; languages: string[] } | null;
  holidayArea: {
    country: string;
    provinceCode: string;
    cityKey: string;
    areaKey: string | null;
  } | null;
  bankAccount: BankAccount | null;
  modules: Record<string, number>;
  tables: Record<string, Array<Record<string, unknown>>>;
  reconnect: string[];
}

export function assertImportedDayStart(bundle: ConfigurationBundle, cutover: string): void {
  if (normalizeDayCutover(bundle.venue.dayCutover) !== normalizeDayCutover(cutover))
    throw new AppError("setup.request_invalid", { field: "dayCutover" });
}

export function restrictedPermissions(modules: readonly WaitronModule[]): Set<string> {
  return new Set(
    [...declarations(modules), ...transferredDocuments(modules)].flatMap(({ restricted }) =>
      restricted ? [restricted.permission] : [],
    ),
  );
}

function declarations(modules: readonly WaitronModule[]): ConfigurationTransferTable[] {
  const tables: ConfigurationTransferTable[] = [];
  const names = new Set<string>();
  for (const module of modules) {
    const contribution = module.configurationTransfer;
    if (contribution?.kind !== "tables") continue;
    for (const table of contribution.tables) {
      if (!/^[a-z][a-z0-9_]*$/.test(table.name) || names.has(table.name)) {
        throw new AppError("setup.request_invalid", { field: `table:${table.name}` });
      }
      names.add(table.name);
      tables.push(table);
    }
  }
  const ordered: ConfigurationTransferTable[] = [];
  const visiting = new Set<string>();
  const emitted = new Set<string>();
  for (const table of tables)
    for (const name of table.before ?? []) {
      if (!names.has(name)) throw new AppError("setup.request_invalid", { field: `table:${name}` });
    }
  const emit = (table: ConfigurationTransferTable): void => {
    if (emitted.has(table.name)) return;
    if (visiting.has(table.name))
      throw new AppError("setup.request_invalid", { field: `table:${table.name}` });
    visiting.add(table.name);
    for (const dependency of tables.filter((candidate) => candidate.before?.includes(table.name)))
      emit(dependency);
    visiting.delete(table.name);
    emitted.add(table.name);
    ordered.push(table);
  };
  tables.forEach(emit);
  return ordered;
}

/**
 * A BLOB is read back as a `Uint8Array`, which `JSON.stringify` renders as an object keyed by
 * index, so it travels as `\x<hex>`. The spelling is not ours to choose:
 * `packages/media/src/configuration-transfer.ts` refuses an image's bytes in any other encoding.
 */
function encodeBytes(value: Uint8Array): string {
  return `\\x${Buffer.from(value).toString("hex")}`;
}

/** This engine refuses to bind a JS boolean; a boolean column holds 0 or 1. */
function bindable(value: unknown): unknown {
  return typeof value === "boolean" ? (value ? 1 : 0) : value;
}

/** The other half of {@link encodeBytes}, applied only to a column the SCHEMA declares `blob`.
 * Matching on the value's shape instead would rewrite any ordinary text column whose contents
 * happen to start with a backslash and an x. */
function decodeBytes(value: unknown): unknown {
  return typeof value === "string" && /^\\x(?:[a-fA-F0-9]{2})*$/.test(value)
    ? Buffer.from(value.slice(2), "hex")
    : value;
}

const ROWID = "__export_rowid";

/** The engine matches table and column names ignoring ASCII case only, so `toLowerCase`, which also
 * folds some other letters into ASCII ones, would match names the engine keeps apart. Declared
 * table names are lowercase ASCII. */
function asciiLower(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

/** Read the explicitly declared configuration tables (one taxpayer per database), only the rows
 * `onlyWhere` admits, less the rows a leave-behind selector excludes and every row whose foreign key
 * names one of them, unless the key is one column and the row `clears` it. */
export async function exportConfigurationTables(
  db: Database | Transaction,
  modules: readonly WaitronModule[],
  include?: ReadonlySet<string>,
): Promise<{ tables: ConfigurationBundle["tables"]; reconnect: string[] }> {
  const declared = declarations(modules);
  const { tracked, keys } = await reachedForeignKeys(db, declared);
  if (tracked.size > 0) await refuseWithoutRowid(db, tracked);

  const read = new Map<string, Array<Record<string, unknown>>>();
  const leftBehind = new Map<string, Set<unknown>>();
  for (const declaration of declared) {
    const isTracked = tracked.has(declaration.name);
    const selectorColumns = [
      declaration.leaveBehindWhenSet,
      declaration.leaveBehindWhenFalse,
      declaration.leaveBehindWhenNaming,
    ].filter((column): column is string => column !== undefined);
    if (isTracked) {
      // `table_info` leaves out generated columns, which `select *` returns and which can be named
      // `rowid`.
      const columns = await db.execute<{ name: string }>(sql`
        select name from pragma_table_xinfo(${declaration.name})
      `);
      const names = new Set(columns.rows.map((row) => row.name));
      // A declared selector must address an actual column; undefined cannot decide whether a row travels.
      for (const column of selectorColumns) {
        if (!names.has(column))
          throw new AppError("setup.request_invalid", { field: `${declaration.name}.${column}` });
      }
      // A column named `rowid`, in any case, hides the engine's own from every query below; the
      // alias is a key of the row object, so only its exact spelling collides.
      const shadowed = [...names].find((name) => name === ROWID || asciiLower(name) === "rowid");
      if (shadowed !== undefined) {
        throw new AppError("setup.request_invalid", { field: `${declaration.name}.${shadowed}` });
      }
    }
    const from = sql`from ${sql.identifier(declaration.name)} where ${sql.raw(declaration.onlyWhere ?? "true")}`;
    const result = await db.execute<Record<string, unknown>>(
      isTracked ? sql`select rowid as ${sql.identifier(ROWID)}, * ${from}` : sql`select * ${from}`,
    );
    if (result.rows.length > MAX_ROWS_PER_TABLE) {
      throw new AppError("setup.request_invalid", { field: `table:${declaration.name}` });
    }
    read.set(declaration.name, result.rows);
    leftBehind.set(
      declaration.name,
      new Set(
        result.rows
          .filter(
            (row) =>
              (declaration.leaveBehindWhenSet !== undefined &&
                row[declaration.leaveBehindWhenSet] !== null) ||
              (declaration.leaveBehindWhenFalse !== undefined &&
                (row[declaration.leaveBehindWhenFalse] === 0 ||
                  row[declaration.leaveBehindWhenFalse] === false)),
          )
          .map((row) => row[ROWID]),
      ),
    );
  }
  await leaveBehindReferences(db, keys, leftBehind);
  while (leaveBehindNaming(declared, read, leftBehind))
    await leaveBehindReferences(db, keys, leftBehind);

  const tables: ConfigurationBundle["tables"] = {};
  const reconnect: string[] = [];
  const exportedIds = new Set<string>();
  for (const declaration of declared) {
    for (const row of read.get(declaration.name)!) {
      if (!leftBehind.get(declaration.name)!.has(row[ROWID]) && typeof row.id === "string")
        exportedIds.add(row.id);
    }
  }
  for (const declaration of declared) {
    const gone = leftBehind.get(declaration.name)!;
    const rows = read.get(declaration.name)!.filter((row) => !gone.has(row[ROWID]));
    tables[declaration.name] = rows.map((row) => {
      const copy = { ...row };
      if (tracked.has(declaration.name)) delete copy[ROWID];
      for (const [key, columns] of Object.entries(declaration.clears ?? {})) {
        const id = row[key];
        if (typeof id === "string" && !exportedIds.has(id))
          for (const column of columns) copy[column] = null;
      }
      const { restricted } = declaration;
      if (restricted && !include?.has(restricted.permission))
        Object.assign(copy, restricted.values);
      for (const field of declaration.omit ?? []) delete copy[field];
      rewriteJsonReferences(copy, declaration, (id) => (exportedIds.has(id) ? id : undefined));
      for (const [field, value] of Object.entries(copy)) {
        if (value instanceof Uint8Array) copy[field] = encodeBytes(value);
      }
      return copy;
    });
    if (declaration.reconnect && rows.length > 0) reconnect.push(declaration.name);
  }
  return { tables, reconnect };
}

interface ForeignKey {
  table: string;
  parent: string;
  from: string[];
  to: string[];
}

/** The tables a row left behind can reach through foreign keys between declared tables, from a
 * table that declares a leave-behind selector to its children and theirs, and the keys that lead there,
 * their parent columns resolved: a key that names none references the parent's primary key, in the
 * primary key's own column order. */
async function reachedForeignKeys(
  db: Database | Transaction,
  declared: readonly ConfigurationTransferTable[],
): Promise<{ tracked: Set<string>; keys: ForeignKey[] }> {
  const tracked = new Set(
    declared
      .filter(
        (declaration) =>
          declaration.leaveBehindWhenSet !== undefined ||
          declaration.leaveBehindWhenFalse !== undefined ||
          declaration.leaveBehindWhenNaming !== undefined,
      )
      .map((declaration) => declaration.name),
  );
  if (tracked.size === 0) return { tracked, keys: [] };
  const names = new Set(declared.map((declaration) => declaration.name));
  const found: Array<{ table: string; parent: string; from: string[]; to: Array<string | null> }> =
    [];
  for (const declaration of declared) {
    const result = await db.execute<{ id: number; table: string; from: string; to: string | null }>(
      sql`
        select id, "table", "from", "to" from pragma_foreign_key_list(${declaration.name})
        order by id, seq
      `,
    );
    const byId = new Map<number, (typeof found)[number]>();
    for (const row of result.rows) {
      const key = byId.get(row.id) ?? {
        table: declaration.name,
        parent: asciiLower(row.table),
        from: [],
        to: [],
      };
      key.from.push(row.from);
      key.to.push(row.to);
      byId.set(row.id, key);
    }
    // A row still comes when a column it `clears` names a row left behind, unless that column is only
    // part of the key: clearing looks at one column's value.
    const clears = Object.keys(declaration.clears ?? {});
    found.push(
      ...[...byId.values()].filter(
        (key) => names.has(key.parent) && !(key.from.length === 1 && clears.includes(key.from[0]!)),
      ),
    );
  }
  const reached = new Set<(typeof found)[number]>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const key of found) {
      if (reached.has(key) || !tracked.has(key.parent)) continue;
      reached.add(key);
      tracked.add(key.table);
      grew = true;
    }
  }
  const keys: ForeignKey[] = [];
  for (const key of reached) {
    let to = key.to;
    if (to.some((column) => column === null)) {
      const primary = await db.execute<{ name: string }>(sql`
        select name from pragma_table_info(${key.parent}) where pk > 0 order by pk
      `);
      to = primary.rows.map((row) => row.name);
    }
    if (to.length !== key.from.length) {
      throw new AppError("setup.request_invalid", { field: `table:${key.table}` });
    }
    keys.push({ ...key, to: to as string[] });
  }
  return { tracked, keys };
}

async function refuseWithoutRowid(db: Database | Transaction, tables: Set<string>): Promise<void> {
  const result = await db.execute<{ name: string }>(sql`
    select name from pragma_table_list where schema = 'main' and wr = 1
  `);
  for (const row of result.rows) {
    const name = asciiLower(row.name);
    if (tables.has(name)) throw new AppError("setup.request_invalid", { field: `table:${name}` });
  }
}

/**
 * Adds to `leftBehind` every row that one of `keys` ties to a left-behind row, repeating until
 * nothing more is added. The `references` lists are not read.
 *
 * The engine pairs the rows: `parent = +child` takes the parent column's collation (the left
 * column wins) and its affinity (the `+` strips the child's), as a foreign key compares, and a null
 * in either side matches nothing, as a key with a null in it references nothing.
 */
async function leaveBehindReferences(
  db: Database | Transaction,
  keys: readonly ForeignKey[],
  leftBehind: Map<string, Set<unknown>>,
): Promise<void> {
  if ([...leftBehind.values()].every((rows) => rows.size === 0)) return;
  const pairs: Array<{ key: ForeignKey; rows: Array<{ child: unknown; parent: unknown }> }> = [];
  for (const key of keys) {
    const on = sql.join(
      key.from.map(
        (from, index) => sql`p.${sql.identifier(key.to[index]!)} = +c.${sql.identifier(from)}`,
      ),
      sql` and `,
    );
    const result = await db.execute<{ child: unknown; parent: unknown }>(sql`
      select c.rowid as child, p.rowid as parent
      from ${sql.identifier(key.table)} as c join ${sql.identifier(key.parent)} as p on ${on}
    `);
    pairs.push({ key, rows: result.rows });
  }
  let moved = true;
  while (moved) {
    moved = false;
    for (const { key, rows } of pairs) {
      const gone = leftBehind.get(key.parent)!;
      const leaving = leftBehind.get(key.table)!;
      for (const row of rows) {
        if (gone.has(row.parent) && !leaving.has(row.child)) {
          leaving.add(row.child);
          moved = true;
        }
      }
    }
  }
}

/** Adds to `leftBehind` every row whose `leaveBehindWhenNaming` column holds the id of a row left
 * behind, and answers whether it added any. */
function leaveBehindNaming(
  declared: readonly ConfigurationTransferTable[],
  read: ReadonlyMap<string, readonly Record<string, unknown>[]>,
  leftBehind: ReadonlyMap<string, Set<unknown>>,
): boolean {
  const gone = new Set<unknown>();
  for (const [table, rows] of read)
    for (const row of rows) if (leftBehind.get(table)!.has(row[ROWID])) gone.add(row.id);
  let added = false;
  for (const { name, leaveBehindWhenNaming: column } of declared) {
    if (column === undefined) continue;
    const leaving = leftBehind.get(name)!;
    for (const row of read.get(name)!) {
      if (leaving.has(row[ROWID])) continue;
      const strings = [...String(row[column]).matchAll(/"((?:[^"\\]|\\.)*)"/g)];
      if (!strings.some(([, text]) => gone.has(text))) continue;
      leaving.add(row[ROWID]);
      added = true;
    }
  }
  return added;
}

/** What a copy inside one box carries: PIN hashes, pairing secrets and saved logins. */
export type BoxBundle = ConfigurationBundle & { readonly neverAFile: true };
type FileBundle = ConfigurationBundle & { readonly neverAFile?: never };

function assertMayBeFile(bundle: FileBundle, passphrase: string): void {
  if ("neverAFile" in bundle) throw new AppError("setup.request_invalid", { field: "neverAFile" });
  if (passphrase.length < 12) throw new AppError("setup.request_invalid", { field: "passphrase" });
}

export function encodeConfigurationBundle(bundle: FileBundle, passphrase: string): Buffer {
  assertMayBeFile(bundle, passphrase);
  return encryptArtifact(
    packArchive([{ name: ENTRY, bytes: Buffer.from(JSON.stringify(bundle), "utf8") }]),
    passphrase,
  );
}

export async function encodeConfigurationBundleAsync(
  bundle: FileBundle,
  passphrase: string,
): Promise<Buffer> {
  assertMayBeFile(bundle, passphrase);
  return encryptArtifactAsync(
    packArchive([{ name: ENTRY, bytes: Buffer.from(JSON.stringify(bundle), "utf8") }]),
    passphrase,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseConfigurationBundle(value: unknown): ConfigurationBundle {
  if (!isRecord(value)) {
    throw new AppError("setup.configuration_unreadable", {});
  }
  if (typeof value.version === "number" && value.version > CONFIGURATION_FORMAT) {
    throw new AppError("setup.configuration_newer", {});
  }
  if (value.version !== CONFIGURATION_FORMAT)
    throw new AppError("setup.configuration_outdated", {});
  const venue = value.venue;
  const modules = value.modules;
  const tables = value.tables;
  if (
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.sourceOperatorId !== "string" ||
    !isRecord(venue) ||
    !isRecord(modules) ||
    Object.values(modules).some((version) => !Number.isInteger(version) || Number(version) < 0) ||
    !isRecord(tables) ||
    (value.preparation !== undefined && !isPreparationSource(value.preparation)) ||
    !isRecord(value.settings) ||
    Object.values(value.settings).some(
      (entry) =>
        !isRecord(entry) ||
        !Number.isInteger(entry.version) ||
        Number(entry.version) < 1 ||
        !isRecord(entry.doc),
    ) ||
    !Array.isArray(value.reconnect) ||
    value.reconnect.some((name) => typeof name !== "string")
  ) {
    throw new AppError("setup.configuration_unreadable", {});
  }
  const venueStrings = [
    "country",
    "taxId",
    "legalName",
    "seriesCode",
    "fullSeriesCode",
    "correctiveSeriesCode",
    "fullCorrectiveSeriesCode",
    "name",
    "fiscalTerritory",
    "dayCutover",
  ];
  if (
    venueStrings.some((field) => typeof venue[field] !== "string") ||
    !Array.isArray(venue.invoiceLocales) ||
    venue.invoiceLocales.length === 0 ||
    venue.invoiceLocales.some((locale) => typeof locale !== "string") ||
    ["taxpayerDomicile", "addressLine1", "addressLine2", "postalCode", "city", "province"].some(
      (field) => venue[field] !== null && typeof venue[field] !== "string",
    )
  ) {
    throw new AppError("setup.configuration_unreadable", {});
  }
  const privacyContact = value.privacyContact;
  if (
    !isRecord(privacyContact) ||
    PRIVACY_CONTACT_FIELDS.some(
      (field) => privacyContact[field] !== null && typeof privacyContact[field] !== "string",
    )
  ) {
    throw new AppError("setup.configuration_unreadable", {});
  }
  const policy = value.contentLanguages;
  if (
    policy !== null &&
    (!isRecord(policy) ||
      typeof policy.defaultLanguage !== "string" ||
      !Array.isArray(policy.languages))
  )
    throw new AppError("content.languages_invalid", {});
  const parsed = VENUE_SETTINGS.parse({
    ...VENUE_SETTINGS.defaults(),
    name: "Configuration",
    contentLanguages: policy === null ? null : policy.languages,
    defaultContentLanguage: policy === null ? null : policy.defaultLanguage,
    holidayArea: value.holidayArea,
    bankAccount: value.bankAccount,
  });
  if (!parsed.ok) {
    if (parsed.field === "contentLanguages") throw new AppError("content.languages_invalid", {});
    throw new AppError("setup.request_invalid", { field: parsed.field });
  }
  requireCountryTimeZone(venue.country as string, venue.timeZone);
  return value as unknown as ConfigurationBundle;
}

export function decodeConfigurationBundle(
  artifact: Uint8Array,
  passphrase: string,
): ConfigurationBundle {
  return decodeConfigurationPlaintext(decryptArtifact(artifact, passphrase));
}

export async function decodeConfigurationBundleAsync(
  artifact: Uint8Array,
  passphrase: string,
): Promise<ConfigurationBundle> {
  return decodeConfigurationPlaintext(await decryptArtifactAsync(artifact, passphrase));
}

function decodeConfigurationPlaintext(plaintext: Uint8Array): ConfigurationBundle {
  const entries = unpackArchive(plaintext);
  if (entries.length !== 1 || entries[0]?.name !== ENTRY)
    throw new AppError("setup.configuration_unreadable", {});
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(entries[0].bytes).toString("utf8"));
  } catch {
    throw new AppError("setup.configuration_unreadable", {});
  }
  return parseConfigurationBundle(value);
}

function checkedRows(
  bundle: ConfigurationBundle,
  modules: readonly WaitronModule[],
): Array<readonly [ConfigurationTransferTable, Array<Record<string, unknown>>]> {
  const declared = declarations(modules);
  const expected = new Set(declared.map((table) => table.name));
  const emptyTables = new Set(
    modules.flatMap((module) =>
      module.tier === "toggleable" &&
      module.configurationTransfer?.kind === "tables" &&
      (bundle.modules[migrationSetOf(module)] === undefined ||
        module.configurationTransfer.tables.every(
          (table) => bundle.tables[table.name] === undefined,
        ))
        ? module.configurationTransfer.tables.map((table) => table.name)
        : [],
    ),
  );
  if (Object.keys(bundle.tables).some((name) => !expected.has(name) || emptyTables.has(name))) {
    throw new AppError("setup.request_invalid", { field: "tables" });
  }
  return declared.map((table) => {
    const rows =
      bundle.tables[table.name] === undefined && emptyTables.has(table.name)
        ? []
        : bundle.tables[table.name];
    if (!Array.isArray(rows) || rows.length > MAX_ROWS_PER_TABLE) {
      throw new AppError("setup.request_invalid", { field: `table:${table.name}` });
    }
    for (const row of rows) {
      if (typeof row !== "object" || row === null || Array.isArray(row)) {
        throw new AppError("setup.request_invalid", { field: `table:${table.name}` });
      }
      for (const omitted of table.omit ?? []) {
        if (omitted in row) {
          throw new AppError("setup.request_invalid", { field: `${table.name}.${omitted}` });
        }
      }
    }
    return [table, rows] as const;
  });
}

/** Reject tables, stripped fields and module versions that the target cannot import before setup
 * stages the artifact or starts a production venue transaction. */
export function validateConfigurationBundle(
  bundle: ConfigurationBundle,
  modules: readonly WaitronModule[],
  targetVersions: Readonly<Record<string, number>>,
): void {
  const timeZone = requireCountryTimeZone(bundle.venue.country, bundle.venue.timeZone);
  const versioned = modulesWithSets(modules);
  const serverSets = new Set(versioned.map((module) => module.name));
  const exportSets = new Set(Object.keys(bundle.modules));
  const differences = [...exportSets]
    .filter((name) => serverSets.has(name))
    .map((name) => bundle.modules[name]! - targetVersions[name]!);
  if (differences.some((difference) => difference > 0)) {
    throw new AppError("setup.configuration_newer", {});
  }
  const exportOnly = [...exportSets].filter((name) => !serverSets.has(name)).sort();
  const serverOnly = versioned
    .filter((module) => module.tier !== "toggleable" && !exportSets.has(module.name))
    .map((module) => module.name)
    .sort();
  if (exportOnly.length > 0 || serverOnly.length > 0) {
    throw new AppError("setup.configuration_parts_differ", { exportOnly, serverOnly });
  }
  if (differences.some((difference) => difference < 0)) {
    throw new AppError("setup.configuration_outdated", {});
  }
  checkImportedSettings(bundle.settings, modules);
  const rows = checkedRows(bundle, modules);
  for (const field of PRIVACY_CONTACT_FIELDS) {
    const value = bundle.privacyContact[field];
    if (typeof value === "string") privacyContactChecked(field, value);
  }
  const exported = {
    createdAt: new Date(bundle.createdAt),
    timeZone,
    dayCutover: bundle.venue.dayCutover.slice(0, 5),
    country: bundle.venue.country,
    area: bundle.venue.province,
    contentLanguages: bundle.contentLanguages,
    holidayArea: bundle.holidayArea,
  };
  for (const module of modules) {
    const contribution = module.configurationTransfer;
    if (contribution?.kind === "tables") contribution.validate?.(bundle.tables, exported);
  }
  checkConfigurationIds(rows, bundle.sourceOperatorId);
  checkSettingsReferences(bundle.settings, modules, heldIn(bundle.tables));
}

async function savePreparation(tx: Transaction, source: PreparationSource, nodeId: string) {
  const imported = [];
  for (const menu of source.menus) {
    const { id } = menu;
    const saved = await tx
      .update(menus)
      .set({ onlineAddress: menu.address })
      .where(eq(menus.id, id))
      .returning({ id: menus.id });
    if (saved.length === 0) throw new AppError("setup.configuration_unreadable", {});
    imported.push({ ...menu, hash: (await buildMenuDocument(tx, id)).workingHash });
  }
  await saveVenueFields(tx, { preparation: { ...source, nodeId, menus: imported } }, null);
}

/** A setup file needs the delete; a Go live copy on the same box keeps its printers. */
type ImportSource =
  | { readonly box: true }
  | {
      readonly box?: false;
      readonly deletePrinter: (tx: Transaction, id: string) => Promise<unknown>;
    };

/** Apply the validated allowlist inside the caller's venue transaction. With `box`, the bundle comes
 * from this same box: it replaces every person, setup's administrator included, and people and
 * printers stay as they were. */
export async function importConfigurationTables(
  tx: Transaction,
  bundle: ConfigurationBundle,
  modules: readonly WaitronModule[],
  targetVersions: Readonly<Record<string, number>>,
  from: ImportSource,
  productionNodeId?: string,
): Promise<void> {
  const box = from.box === true;
  const printersToDelete: string[] = [];
  validateConfigurationBundle(bundle, modules, targetVersions);
  for (const module of modules) {
    const contribution = module.configurationTransfer;
    if (contribution?.kind === "tables")
      await contribution.beforeImport?.(tx, bundle.tables, {
        createdAt: new Date(bundle.createdAt),
        timeZone: bundle.venue.timeZone,
        dayCutover: bundle.venue.dayCutover.slice(0, 5),
        country: bundle.venue.country,
        area: bundle.venue.province,
        contentLanguages: bundle.contentLanguages,
        holidayArea: bundle.holidayArea,
      });
  }
  const administrators = box ? [] : await listAdminHolders(tx);
  const [starterRole] = await tx
    .select({ name: staffRoles.name })
    .from(staffRoles)
    .innerJoin(personStaffRoles, eq(personStaffRoles.staffRoleId, staffRoles.id))
    .where(
      inArray(
        personStaffRoles.personId,
        administrators.map((admin) => admin.id),
      ),
    )
    .limit(1);
  const incoming = checkedRows(bundle, modules);
  const incomingStations =
    incoming.find(([declaration]) => declaration.name === "kitchen_stations")?.[1] ?? [];
  assertImportedStationTimings(incomingStations);
  const stationColours = new Set(incomingStations.map((row) => row.colour).filter(isStationColour));
  const checked = incoming.map(
    ([declaration, rows]) =>
      [
        declaration,
        declaration.name === "kitchen_stations"
          ? rows.map((row) => {
              if (row.colour !== undefined) return row;
              const colour = firstUnusedStationColour(stationColours);
              stationColours.add(colour);
              return { ...row, colour };
            })
          : rows,
      ] as const,
  );
  const columns = new Map<string, Set<string>>();
  // Which columns hold bytes, so the bundle's `\x<hex>` strings go back in as BYTES: a string bound
  // to a BLOB column is stored as text.
  const blobColumns = new Map<string, Set<string>>();
  // A name or other text may equal a bundle id, so only these columns are rewritten.
  const idColumns = new Map<string, Set<string>>();
  const textIds = new Set<string>();
  for (const [declaration] of checked) {
    // The table-valued `pragma_table_info(?)` binds its argument, unlike the `pragma table_info`
    // statement. An unknown table yields no rows, which the empty check below refuses.
    const result = await tx.execute<{ column_name: string; column_type: string }>(sql`
      select name as column_name, type as column_type from pragma_table_info(${declaration.name})
    `);
    const allowed = new Set(result.rows.map((row) => row.column_name));
    if (allowed.size === 0) {
      throw new AppError("setup.request_invalid", { field: `table:${declaration.name}` });
    }
    columns.set(declaration.name, allowed);
    blobColumns.set(
      declaration.name,
      new Set(
        result.rows
          .filter((row) => row.column_type.toUpperCase().includes("BLOB"))
          .map((row) => row.column_name),
      ),
    );
    if (
      result.rows.some(
        (row) => row.column_name === "id" && row.column_type.toUpperCase().includes("TEXT"),
      )
    )
      textIds.add(declaration.name);
    const keys = await tx.execute<{ from: string; table: string }>(sql`
      select "from", "table" from pragma_foreign_key_list(${declaration.name})
    `);
    idColumns.set(
      declaration.name,
      new Set([...keys.rows.map((row) => row.from), ...(declaration.references ?? [])]),
    );
  }
  for (const [declaration, rows] of checked) {
    const allowed = columns.get(declaration.name)!;
    // SQLite keeps a missing id as null and a number as text, and nothing could then find the row.
    if (textIds.has(declaration.name) && rows.some((row) => typeof row.id !== "string"))
      throw new AppError("setup.request_invalid", { field: `${declaration.name}.id` });
    for (const row of rows) {
      if (Object.keys(row).some((field) => !allowed.has(field))) {
        throw new AppError("setup.request_invalid", { field: `table:${declaration.name}` });
      }
    }
  }

  if (
    bundle.tables.persons?.some(
      (person) =>
        person.id !== bundle.sourceOperatorId &&
        administrators.some((administrator) => administrator.id === person.id),
    )
  )
    throw new AppError("setup.request_invalid", { field: "persons.id" });
  const builtInRoles = await tx
    .select({ id: roles.id })
    .from(roles)
    .where(isNotNull(roles.builtInKey));
  if (
    bundle.tables.roles?.some(
      (role) => role.built_in_key === null && builtInRoles.some(({ id }) => id === role.id),
    )
  )
    throw new AppError("setup.request_invalid", { field: "roles.id" });

  // Moves the key checks to COMMIT, for this transaction only; the caller's commit still checks the
  // final state.
  // `packages/db/src/testing/venue-db.ts` empties a whole venue the same way.
  await tx.execute(sql`pragma defer_foreign_keys = on`);
  if (bundle.tables.roles !== undefined)
    await prepareAccessRoleImport(
      tx,
      administrators.map((person) => person.id),
    );
  for (const [declaration] of [...checked].reverse()) {
    if (declaration.name === "roles" || declaration.name === "person_roles") continue;
    if (declaration.name === "persons") {
      await tx.delete(persons).where(
        notInArray(
          persons.id,
          administrators.map((person) => person.id),
        ),
      );
    } else {
      await tx.execute(sql`
        delete from ${sql.identifier(declaration.name)}
      `);
    }
  }
  // After the loop, because emptying `section_members` writes rows here. The imported rows keep
  // their ids, so this venue's old names would match them.
  await tx.delete(translationSources);

  const sourceOperatorIds = new Set(
    bundle.sourceOperatorId === "" ? [] : [bundle.sourceOperatorId],
  );
  const destinationId = await destinationIds(
    tx,
    bundle.tables.roles ?? [],
    bundle.sourceOperatorId,
    administrators[0]?.id,
  );
  for (const [declaration, rows] of checked) {
    for (const source of rows) {
      if (declaration.name === "roles") continue;
      if (declaration.name === "persons" && source.id === bundle.sourceOperatorId) continue;
      if (typeof source.person_id === "string" && sourceOperatorIds.has(source.person_id)) continue;
      const row: Record<string, unknown> = { ...source };
      rewriteJsonReferences(row, declaration, destinationId);
      const blobs = blobColumns.get(declaration.name)!;
      const ids = idColumns.get(declaration.name)!;
      for (const [field, value] of Object.entries(row)) {
        if (ids.has(field) && typeof value === "string") row[field] = destinationId(value);
        else if (blobs.has(field)) row[field] = decodeBytes(value);
      }
      if (declaration.name === "person_roles") {
        await importAccessRoleMembership(tx, String(row.person_id), String(row.role_id));
        continue;
      }
      if (declaration.name === "persons" && !box) {
        row.pin_hash = `disabled-import:${randomUUID()}`;
        row.password_hash = null;
        row.totp_secret = null;
        row.email_verified_at = null;
        row.google_subject = null;
        row.pending_email = null;
        row.status = "suspended";
      }
      if (
        declaration.name === "printers" &&
        !box &&
        // A null stays, so that the database refuses the altered file.
        row.active !== null &&
        !printerArrivesWorking(row)
      ) {
        row.active = false;
        if (isReceiptPrinterRow(row)) printersToDelete.push(String(row.id));
      }
      // Every key was checked against `pragma_table_info` above, so `sql.identifier` names a real
      // column of a real table; the values bind.
      const fields = Object.keys(row);
      await tx.execute(sql`
        insert into ${sql.identifier(declaration.name)}
        (${sql.join(
          fields.map((field) => sql.identifier(field)),
          sql`, `,
        )})
        values (${sql.join(
          fields.map((field) => sql`${bindable(row[field])}`),
          sql`, `,
        )})
      `);
    }
  }
  if (bundle.tables.person_staff_roles !== undefined) {
    const importedRoles = await tx.select().from(staffRoles);
    const exportingRoles = (bundle.tables.person_staff_roles ?? [])
      .filter((row) => row.person_id === bundle.sourceOperatorId)
      .map((row) => String(row.staff_role_id));
    const administratorRoles =
      exportingRoles.length > 0
        ? exportingRoles
        : importedRoles.filter((role) => role.hiddenAt === null).map((role) => role.id);
    const roleNames = new Map(importedRoles.map((role) => [role.id, role.name]));
    if (administratorRoles.length === 0 && administrators.length > 0) {
      const name =
        starterRole?.name ??
        starterName(STARTER_JOB_ROLE_NAMES, "Team", await readStarterStaffLanguage(tx));
      const id = await createStarterStaffRole(tx, name);
      administratorRoles.push(id);
      roleNames.set(id, name);
    }
    for (const admin of administrators) {
      for (const staffRoleId of administratorRoles) {
        await tx.insert(personStaffRoles).values({ personId: admin.id, staffRoleId });
      }
    }
    for (const membership of await tx.select().from(personStaffRoles)) {
      await recordActivity(tx, {
        kind: "job_role.member_added",
        subjectId: membership.personId,
        personId: null,
        data: {
          staffRoleId: membership.staffRoleId,
          name: roleNames.get(membership.staffRoleId)!,
        },
      });
    }
  }
  const { privacyNoticeUrl, privacyEmail } = bundle.privacyContact;
  await savePrivacyContact(
    tx,
    {
      privacyNoticeUrl:
        privacyNoticeUrl === null
          ? null
          : privacyContactChecked("privacyNoticeUrl", privacyNoticeUrl),
      privacyEmail:
        privacyEmail === null ? null : privacyContactChecked("privacyEmail", privacyEmail),
    },
    null,
  );
  const taxpayer = await readTaxpayer(tx);
  const sameTaxpayer =
    taxpayer?.country === bundle.venue.country && taxpayer.taxId === bundle.venue.taxId;
  await saveVenueFields(
    tx,
    {
      contentLanguages: bundle.contentLanguages?.languages ?? null,
      defaultContentLanguage: bundle.contentLanguages?.defaultLanguage ?? null,
      holidayArea: bundle.holidayArea,
      ...(sameTaxpayer && { bankAccount: bundle.bankAccount }),
    },
    null,
  );
  await importSettingsDocuments(tx, bundle.settings, modules);
  for (const module of modules) {
    const contribution = module.configurationTransfer;
    if (contribution?.kind === "tables")
      await contribution.afterImport?.(tx, box ? new Date(bundle.createdAt) : new Date());
  }
  if (!from.box) for (const id of printersToDelete) await from.deletePrinter(tx, id);
  if (productionNodeId && bundle.preparation)
    await savePreparation(tx, bundle.preparation, productionNodeId);
  await assertUsableAdminRemains(tx);
  const [missing] = await unresolvedReferences(tx, modules);
  if (missing !== undefined)
    throw new AppError("setup.request_invalid", { field: `${missing.table}.${missing.column}` });
}
