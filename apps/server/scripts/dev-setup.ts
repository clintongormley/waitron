import { deviceProfiles } from "@waitron/db";
import { tableExists } from "@waitron/db";
import { venueDirOf } from "@waitron/store";
import { DEMO_DEVELOPER_PRESETS } from "@waitron/country-packs/demo";
// Idempotent local-dev bootstrap: provision ONE preproduction venue into a local venue directory and
// write its identity to `apps/server/.env`, or the file `WAITRON_DEV_ENV_FILE` names. Run from the
// repo root via `pnpm dev:setup`; never against a production directory — it chains real fiscal
// records under `preproduction`, and it refuses `WAITRON_ENV=production` before touching the
// directory.
//

import {
  receiptLanguageRules,
  findAdministrativeArea,
  type CountryDemoDeveloperPreset,
} from "@waitron/country";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isNull, sql } from "drizzle-orm";
import {
  openVenueDatabase,
  readCurrentMasterKey,
  withTransaction,
  type Database,
} from "@waitron/db";
import { hashPassword, hashPin } from "@waitron/identity";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { makeNewMasterKey, planVenue, type MadeMasterKey } from "@waitron/provisioning";
import { getCountryPack, joinRegisteredAddress } from "@waitron/country-packs";
import { parseModuleConfig } from "@waitron/module";
import { nodeId as brandNodeId, readVariable } from "@waitron/shared";
import { ALL_MODULES } from "../src/modules.js";
import { venueModuleConfig } from "../src/provision.js";
import { writeModuleConfig } from "../src/module-config.js";
import { resolveConfigDir } from "../src/config.js";
import { listStations } from "../src/kitchen.js";
import { enrolDeviceForTest } from "../src/testing/enrol.js";
import { saveNewMasterKey } from "../src/master-key-record.js";
import { writeBackupKeyOne } from "../src/backup-key-record.js";
import type { TradingContext } from "../src/trading-context.js";
import { parseEnvFile } from "../src/env-file.js";
import { seedDemoRestaurant, type SeedDemoResult } from "./demo-seed/seed.js";
import { demoSeedEnvironment } from "./demo-seed/seed-sales.js";
import { DEMO_ADMIN_EMAIL, DEMO_DASHBOARD_PASSWORD } from "./demo-seed/credentials.js";
import type { SeedLocale } from "./demo-seed/locale.js";
import { readDemoSeedSelection } from "./demo-seed/data-set.js";
import { applyDeveloperDemoVenue } from "./demo-seed/allocation.js";

export { parseEnvFile };

/**
 * The venue directory a dev box uses when nothing names one: the same `<stateDir>/venue` default
 * `apps/server/src/config.ts` resolves. The tool and the server must agree on ONE directory, or a
 * venue is stood up somewhere the server never opens.
 */
export function defaultDevVenueDir(stateDir: string): string {
  return venueDirOf({}, stateDir);
}

/** Named once so the venue plan and the fiscal-slot module settings select the same regime, and boot
 * does not refuse `module.fiscal_slot_ambiguous`. */
export const DEV_VENUE_TERRITORY = "ES-common";

/** The one demo PIN, shared by the provisioned admin and every seeded staff member. */
export const ADMIN_PIN = "5555";
const ADMIN_PASSWORD = DEMO_DASHBOARD_PASSWORD;

export function resolveDeveloperDemo(value: string | undefined): CountryDemoDeveloperPreset {
  const selector = value?.trim() || "madrid";
  const presets: Readonly<Record<string, CountryDemoDeveloperPreset>> = DEMO_DEVELOPER_PRESETS;
  if (!Object.hasOwn(presets, selector))
    throw new Error(`dev-setup: unknown demo region "${selector}"`);
  return presets[selector]!;
}

export function resolveSeedLocale(): SeedLocale {
  return readVariable(process.env, "WAITRON_SEED_LOCALE") === "es-ES" ? "es" : "en";
}

/**
 * Days of back-dated preproduction sales (`WAITRON_SEED_SALES_DAYS`, default 28, 0 skips sales). A
 * non-numeric value falls back to the default rather than propagating `NaN`.
 */
export function resolveSalesDays(): number {
  const n = Number(readVariable(process.env, "WAITRON_SEED_SALES_DAYS") ?? "28");
  return Number.isFinite(n) && n >= 0 ? n : 28;
}

/** The exact env contract `apps/server` boots against (config.ts + till-config.ts), in write order. */
export type DevEnv = {
  WAITRON_VENUE_DIR: string;
  WAITRON_ENV: string;
  WAITRON_ONBOARDING_INTENT: string;
  WAITRON_HTTP_PORT: string;
  WAITRON_CREDENTIALS_KEY: string;
  WAITRON_CREDENTIALS_KEY_VERSION: string;
  WAITRON_NODE_ID: string;
};

const ENV_KEYS: readonly (keyof DevEnv)[] = [
  "WAITRON_VENUE_DIR",
  "WAITRON_ENV",
  "WAITRON_ONBOARDING_INTENT",
  "WAITRON_HTTP_PORT",
  "WAITRON_CREDENTIALS_KEY",
  "WAITRON_CREDENTIALS_KEY_VERSION",
  "WAITRON_NODE_ID",
];

export function renderEnvFileLines<K extends string>(
  header: string,
  keys: readonly K[],
  env: Record<K, string>,
): string {
  const lines = keys.map((key) => `${key}=${env[key]}`);
  return [header, ...lines].join("\n") + "\n";
}

export function renderEnvFile(env: DevEnv): string {
  const header =
    "# Generated by `pnpm dev:setup` — do not edit by hand. Regenerate: `pnpm dev:reset`.";
  return renderEnvFileLines(header, ENV_KEYS, env);
}

export interface DevSetupOptions {
  venueDir: string;
  envPath: string;
  stateDir: string;
  httpPort?: string;
  log?: (line: string) => void;
}

export interface DevSetupResult {
  /** True when an already-provisioned venue was reused (no new fiscal chain). */
  reused: boolean;
  env: DevEnv;
  /** Only when this run made the venue's first master key. */
  masterKey?: MadeMasterKey;
}

/** The summary's master-key line, for a venue provisioned now. */
export function masterKeySummaryLines(result: DevSetupResult): string[] {
  return result.masterKey === undefined
    ? []
    : [`  master key ${result.masterKey.masterKeyName}:  ${result.masterKey.masterKey}`];
}

export interface DevVenueIds {
  nodeId: string;
  seriesId: string;
}

export function buildDevEnv(input: {
  venueDir: string;
  credentialsKey: string;
  ids: DevVenueIds;
  httpPort?: string;
}): DevEnv {
  const { venueDir, credentialsKey, ids } = input;
  return {
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_ENV: "dev",
    WAITRON_ONBOARDING_INTENT: "demo",
    WAITRON_HTTP_PORT: input.httpPort || "8080",
    WAITRON_CREDENTIALS_KEY: credentialsKey,
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
    WAITRON_NODE_ID: ids.nodeId,
  };
}

function isCompleteDevEnv(rec: Record<string, string>): rec is Record<string, string> & DevEnv {
  return ENV_KEYS.every((key) => {
    const value = rec[key];
    return value !== undefined && value !== "";
  });
}

/**
 * Whether the venue directory holds the node this `.env` names, and whether it holds a venue at
 * all (the taxpayer row, which provisioning always writes).
 *
 * A virgin directory opens, so "no venue" is the absence of the tables, probed rather than caught:
 * every other failure propagates, so an incomplete read never reports "empty" and never lets a
 * second venue be provisioned over a live one (CLAUDE.md §5).
 */
export async function inspectVenues(
  venueDir: string,
  expectedNodeId: string | null,
): Promise<{ hasExpected: boolean; hasAny: boolean }> {
  const store = await openVenueDatabase(venueDir);
  try {
    const hasSettings = await tableExists(store.venue, "settings");
    const hasVenues = await tableExists(store.venue, "taxpayer");
    if (!hasSettings || !hasVenues) return { hasExpected: false, hasAny: false };

    // `exists(...)` answers 0 or 1 on this engine, not a boolean, so each is compared rather than
    // returned: handing a caller `0` where it expects `false` would make every `if` read true.
    const { rows } = await store.venue.execute<{ has_expected: number; has_any: number }>(
      sql`select exists(select 1 from nodes n where n.id = ${expectedNodeId}) as has_expected,
                 exists(select 1 from taxpayer) as has_any`,
    );
    return { hasExpected: rows[0]?.has_expected === 1, hasAny: rows[0]?.has_any === 1 };
  } finally {
    await store.close();
  }
}

async function provisionVenue(
  db: Database,
  seedLocale: SeedLocale,
  salesDays: number,
  preset: CountryDemoDeveloperPreset,
): Promise<DevVenueIds & { receiptLocale: string }> {
  const pack = getCountryPack(preset.country)!;
  const identity = pack.demo!;
  const province = findAdministrativeArea(pack, preset.province)!.name;
  const receiptLocale = receiptLanguageRules(pack, province).defaultLocale;
  const venue = await applyDeveloperDemoVenue(
    planVenue(
      {
        country: preset.country,
        taxId: identity.taxId,
        legalName: identity.legalName,
        taxpayerDomicile: joinRegisteredAddress(
          {
            street: preset.addressLine1,
            line2: preset.addressLine2 ?? "",
            postalCode: preset.postalCode,
            city: preset.city,
            province,
          },
          pack,
        ),
        name: preset.venueName,
        fiscalTerritory: DEV_VENUE_TERRITORY,
        invoiceLocales: [receiptLocale],
        staffLanguage: seedLocale,
        addressLine1: preset.addressLine1,
        addressLine2: preset.addressLine2,
        postalCode: preset.postalCode,
        city: preset.city,
        province,
        timeZone: preset.timeZone,
        dayCutover: preset.dayCutover,
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          firstNames: "Alex",
          lastNames: "Morgan",
          pinHash: hashPin(ADMIN_PIN),
          passwordHash: hashPassword(ADMIN_PASSWORD),
          email: DEMO_ADMIN_EMAIL,
        },
      },
      ALL_MODULES,
    ),
    { db, modules: ALL_MODULES },
  );

  const ids = {
    operationDescription: "In-store sales",
    nodeId: venue.nodeId,
    seriesId: venue.seriesIds[0]!,
  };

  const selection = await readDemoSeedSelection(db);
  const seeded = await seedDemoRestaurant(db, {
    venue: ids,
    locale: seedLocale,
    salesDays,
    departmentTradingNames: selection.identity.departmentTradingNames,
    dataSet: selection.dataSet,
  });

  await seedDemoDevices(db, ids, receiptLocale, seeded);

  return { ...ids, receiptLocale };
}

/** What `pnpm dev:setup` prints under "Pick a pre-enrolled device"; one entry per enrolled device. */
export const DEMO_DEVICE_LINES: readonly string[] = [
  "Deli till · Waiter 1",
  "Station screen · Pass · Pass display (view only)",
];

/**
 * Enrol two POS devices and three kitchen displays through `enrolDeviceForTest`, which bypasses
 * the pairing window and number match, so `?dev`'s chooser lists them on first run. Each device is
 * its own transaction: a failure partway leaves the earlier devices enrolled.
 *
 * The station screen shows the default station, found by `isDefault` since the demo may rename it.
 */
async function seedDemoDevices(
  db: Database,
  ids: DevVenueIds,
  receiptLocale: string,
  seeded: SeedDemoResult,
): Promise<void> {
  const cfg: TradingContext = {
    nodeId: brandNodeId(ids.nodeId),
    locale: receiptLocale,
    simplifiedInvoiceLimit: null,
  };

  const { profiles, stations } = await withTransaction(db, async (tx) => ({
    profiles: await tx
      .select({
        id: deviceProfiles.id,
        formFactor: deviceProfiles.formFactor,
        starter: deviceProfiles.starter,
        capabilities: deviceProfiles.capabilities,
      })
      .from(deviceProfiles)
      .where(isNull(deviceProfiles.retiredAt))
      .orderBy(deviceProfiles.name),
    stations: await listStations(tx),
  }));
  const profileFor = (kind: "counter" | "waiter" | "kds") => {
    const profile = profiles.find((p) =>
      kind === "kds" ? p.formFactor === kind : p.starter === kind,
    );
    if (profile === undefined) throw new Error(`dev-setup: no seeded "${kind}" device profile`);
    return profile;
  };
  const kitchen = stations.find((station) => station.isDefault);
  if (kitchen === undefined) {
    throw new Error("dev-setup: no default preparation station for the station screen");
  }

  await enrolDeviceForTest(db, cfg, { name: "Deli till", profileId: profileFor("counter").id });
  await enrolDeviceForTest(db, cfg, {
    name: "Waiter 1",
    profileId: profileFor("waiter").id,
  });

  await enrolDeviceForTest(db, cfg, {
    name: "Station screen",
    profileId: profileFor("kds").id,
    stationId: kitchen.id,
  });
  const source = profileFor("kds");
  const [passProfile, monitorProfile] = await db
    .insert(deviceProfiles)
    .values([
      { name: "Demo pass", formFactor: "kds", capabilities: source.capabilities },
      { name: "Demo pass display", formFactor: "kds", capabilities: source.capabilities },
    ])
    .returning({ id: deviceProfiles.id });
  const { kitchen: passKitchen, deli } = seeded.passStationIds;
  await enrolDeviceForTest(db, cfg, {
    name: "Pass",
    profileId: passProfile!.id,
    kitchenScreen: { kind: "pass", stationIds: [passKitchen, deli], zoneIds: null },
  });
  await enrolDeviceForTest(db, cfg, {
    name: "Pass display (view only)",
    profileId: monitorProfile!.id,
    kitchenScreen: { kind: "pass_monitor", stationIds: null, zoneIds: null },
  });
}

async function writeFiscalModuleSettings(
  venueDir: string,
  log: (line: string) => void,
): Promise<void> {
  const config = venueModuleConfig(parseModuleConfig({}, ALL_MODULES), DEV_VENUE_TERRITORY);
  const store = await openVenueDatabase(venueDir);
  try {
    await writeModuleConfig(store.venue, config, null);
  } finally {
    await store.close();
  }
  log("dev-setup: saved module settings (fiscal slot → verifactu; fiscal-none disabled)");
}

/** The venue's last database write, so a run that failed before it is finished by the next. */
async function saveMasterKeyIfNone(
  venueDir: string,
  stateDir: string,
): Promise<MadeMasterKey | undefined> {
  const store = await openVenueDatabase(venueDir);
  try {
    if ((await readCurrentMasterKey(store.venue)) !== null) return undefined;
    const masterKey = makeNewMasterKey(new Date().toISOString().slice(0, 10));
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    await writeBackupKeyOne(stateDir, masterKey);
    return await saveNewMasterKey(store.venue, masterKey, new Date(), null);
  } finally {
    await store.close();
  }
}

/**
 * Provisions a venue ONLY into a directory that holds none — a second venue is a second SIF and a
 * second hash chain (CLAUDE.md §5). Reuses the venue the `.env` names; refuses a venue it does not
 * name; never deletes data itself.
 */
export async function devSetup(opts: DevSetupOptions): Promise<DevSetupResult> {
  const { venueDir, envPath, log = () => {} } = opts;

  // Before the directory is read or migrated: the seed's own guard fires only after `applyVenue`
  // has committed, which leaves a directory only `pnpm dev:reset` recovers.
  demoSeedEnvironment(process.env);
  const preset = resolveDeveloperDemo(readVariable(process.env, "WAITRON_DEMO_REGION"));

  const existing = existsSync(envPath) ? parseEnvFile(readFileSync(envPath, "utf8")) : undefined;
  const expectedNodeId =
    existing !== undefined && isCompleteDevEnv(existing)
      ? readVariable(existing, "WAITRON_NODE_ID")!
      : null;
  const { hasExpected, hasAny } = await inspectVenues(venueDir, expectedNodeId);

  if (existing !== undefined && isCompleteDevEnv(existing) && hasExpected) {
    log("dev-setup: reusing the already-provisioned venue (no new fiscal chain)");
    await writeFiscalModuleSettings(venueDir, log);
    const masterKey = await saveMasterKeyIfNone(venueDir, opts.stateDir);
    return { reused: true, env: existing, ...(masterKey === undefined ? {} : { masterKey }) };
  }

  if (hasAny) {
    throw new Error(
      `dev-setup: the venue directory already holds a venue, but ${envPath} does not name ` +
        "it (missing, stale, or mismatched). Refusing to provision a second venue — it would start a " +
        "new fiscal chain. Run `pnpm dev:reset` to remove the venue directory and re-provision from " +
        "scratch (from a wa-wt stack: `wa-wt reset demo <worktree-name>`, or Claude's " +
        "`wa-wt reset own demo <worktree-name>`).",
    );
  }

  // `null` migrates from source: each package's own `drizzle` dir.
  log("dev-setup: migrating…");
  await applyMigrations(venueDir, migrationOptionsFor(manifestSets(), null));

  const seedLocale = resolveSeedLocale();
  const salesDays = resolveSalesDays();

  const store = await openVenueDatabase(venueDir);
  let ids;
  try {
    log("dev-setup: provisioning a preproduction venue + seeding the demo restaurant…");
    ids = await provisionVenue(store.venue, seedLocale, salesDays, preset);
  } finally {
    await store.close();
  }

  const env = buildDevEnv({
    venueDir,
    credentialsKey: randomBytes(32).toString("base64"),
    ids,
    httpPort: opts.httpPort,
  });
  mkdirSync(dirname(envPath), { recursive: true });
  writeFileSync(envPath, renderEnvFile(env));
  log(`dev-setup: wrote ${envPath}`);
  await writeFiscalModuleSettings(venueDir, log);
  return { reused: false, env, masterKey: (await saveMasterKeyIfNone(venueDir, opts.stateDir))! };
}

/**
 * `pnpm dev:reset`'s whole wipe. The whole directory rather than `venue.db`, because the engine keeps
 * write-ahead sidecars beside each file and a file removed without its `-wal` reopens wrong.
 */
export function resetVenueDir(venueDir: string): void {
  rmSync(venueDir, { recursive: true, force: true });
}

/** `--reset` removes the venue directory first. `WAITRON_DEV_ENV_FILE` moves the settings file. */
async function main(): Promise<void> {
  demoSeedEnvironment(process.env);
  const envPath =
    readVariable(process.env, "WAITRON_DEV_ENV_FILE")?.trim() ||
    fileURLToPath(new URL("../.env", import.meta.url));

  // Resolved exactly as boot does. Imported dynamically so a test importing this module does not
  // pull the whole `boot.ts` graph.
  const { DEFAULT_STATE_ROOT } = await import("../src/boot.js");
  const stateDir = resolveConfigDir(
    readVariable(process.env, "WAITRON_STATE_DIR"),
    DEFAULT_STATE_ROOT,
  );
  const venueDir = venueDirOf(process.env, stateDir);

  if (process.argv.includes("--reset")) {
    resetVenueDir(venueDir);
    console.log(`dev-setup: removed ${venueDir}`);
  }

  const result = await devSetup({
    venueDir,
    envPath,
    stateDir,
    httpPort: readVariable(process.env, "WAITRON_HTTP_PORT"),
    log: (line) => void console.log(line),
  });

  console.log("");
  console.log(
    result.reused
      ? "dev-setup: reused the existing venue — nothing re-provisioned."
      : "dev-setup: provisioned a fresh preproduction venue.",
  );
  console.log("");
  const tillPort = readVariable(process.env, "WAITRON_TILL_VITE_PORT")?.trim() || "5190";
  const dashboardPort = readVariable(process.env, "WAITRON_DASHBOARD_VITE_PORT")?.trim() || "5191";
  const setupPort = readVariable(process.env, "WAITRON_SETUP_VITE_PORT")?.trim() || "5192";
  const serverPort =
    readVariable(process.env, "WAITRON_HTTP_PORT")?.trim() ||
    readVariable(result.env, "WAITRON_HTTP_PORT");
  console.log(`  till       http://localhost:${tillPort}/app/`);
  console.log(`  dashboard  http://localhost:${dashboardPort}/`);
  console.log(
    `  server     localhost:${serverPort}   (HTTP fresh; HTTPS with a preserved box leaf)`,
  );
  // A provisioned box boots in trading mode, which mounts no `/setup-api` route, so the wizard `pnpm
  // dev` starts does nothing.
  console.log(
    `  setup      http://localhost:${setupPort}/setup/   (setup wizard — inactive in trading mode)`,
  );
  console.log("");
  console.log(`  demo PIN (every till login):   ${ADMIN_PIN}`);
  console.log(`  dashboard login (owner):       ${DEMO_ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  for (const line of masterKeySummaryLines(result)) console.log(line);
  console.log("");
  console.log(`  Pick a pre-enrolled device at http://localhost:${tillPort}/app/?dev`);
  for (const line of DEMO_DEVICE_LINES) console.log(`    ${line}`);
  console.log("");
  console.log(
    `  Or knock from a FRESH browser at http://localhost:${tillPort}/app/ — dev mode accepts it at once`,
  );
  console.log("  as a till.");
  const salesDays = resolveSalesDays();
  if (!result.reused) {
    console.log(
      salesDays > 0
        ? `  reports carry ~${salesDays} days of back-dated sales history.`
        : "  no historical sales seeded (WAITRON_SEED_SALES_DAYS=0).",
    );
  }
  console.log("");
  console.log("Next: `pnpm dev` (or `wa-wt <worktree>`) to start all four app processes.");
}

// Run only when invoked directly, never when imported by a test.
if (
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  main().catch((error: unknown) => {
    console.error("dev-setup: failed");
    console.error(error);
    process.exit(1);
  });
}
