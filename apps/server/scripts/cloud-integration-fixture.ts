import { readVariable } from "@waitron/shared";
import {
  VENUE_DIR_NAME,
  SECRETS_ENV_FILE,
  CLOUD_STAFF_CERT_FILE,
  CLOUD_STAFF_KEY_FILE,
} from "@waitron/store";
import { sql } from "drizzle-orm";
import { createStaffCsr, installStaffCertificate } from "../src/cloud-remote.js";
import { createCloudConnection } from "../src/cloud-client.js";
import { cp, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import {
  retainHttpListener,
  type RetainedHttpListener,
} from "../src/testing/retained-http-listener.js";
import { adoptRetainedListeners } from "../src/testing/retained-http-adoption.mjs";
import { randomBytes } from "node:crypto";
import { ensureBoxSecrets } from "../src/box-secrets.js";
import { isUnset } from "../src/env-value.js";
import { parseEnvFile } from "../src/env-file.js";
import { writeTradingEnv } from "../src/trading-config.js";
import { openVenueDatabase, readCloudVenueId } from "@waitron/db";
import { applyMigrations, manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { hashPin, hashPassword } from "@waitron/identity";
import { provisionVenue, venueModuleConfig } from "../src/provision.js";
import { startServer } from "../src/boot.js";

// The caller owns this disposable directory; this fixture never selects a developer database.
const root = resolve(process.env.CLOUD_TEST_ROOT ?? "");
if (
  !root.startsWith(resolve(tmpdir()) + sep) ||
  !root.includes("cloud-integration-") ||
  !process.env.CLOUD_TEST_ORIGIN
)
  throw new Error("Disposable Cloud fixture configuration required");
await mkdir(root, { recursive: true, mode: 0o700 });
const envPath = join(root, "fixture-env.json");
let env: NodeJS.ProcessEnv;
let reservation: RetainedHttpListener | undefined;
const savedEnv = await readFile(envPath, "utf8").catch((error: unknown) => {
  if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
  return undefined;
});
if (savedEnv !== undefined) {
  env = JSON.parse(savedEnv) as NodeJS.ProcessEnv;
} else {
  const venueDir = join(root, VENUE_DIR_NAME),
    migrationsRoot = join(root, "migrations");
  const sets = manifestSets(),
    source = migrationOptionsFor(sets, null);
  await applyMigrations(venueDir, source);
  for (const [index, set] of sets.entries())
    await cp(source[index]!.migrationsFolder, join(migrationsRoot, set.name), { recursive: true });
  const store = await openVenueDatabase(venueDir);
  let result;
  try {
    result = await provisionVenue(
      {
        ownerDb: store.venue,
        moduleConfig: venueModuleConfig({ overrides: new Map() }, "ES-common"),
        database: "cloud-integration",
        stateDir: root,
      },
      {
        environment: "preproduction",
        practice: "demo",
        initialAllocation: { kind: "throwaway", hostEnvironment: "preproduction" },
        venue: {
          country: "ES",
          taxId: "73000001W",
          legalName: "Cloud Test SL",
          name: "Cloud Test Venue",
          fiscalTerritory: "ES-common",
          invoiceLocales: ["es-ES"],
          addressLine1: "1 Main Street",
          addressLine2: null,
          postalCode: "28013",
          city: "Madrid",
          province: "Madrid",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
          seriesCode: "A",
          correctiveSeriesCode: "R",
          admin: {
            displayName: "Cloud test manager",
            pinHash: hashPin("1234"),
            passwordHash: hashPassword("Local integration password"),
            email: "owner@example.test",
            locale: "en-GB",
          },
        },
      },
    );
  } finally {
    await store.close();
  }
  const httpHost = process.env.CLOUD_TEST_EXTERNAL === "1" ? "0.0.0.0" : "127.0.0.1";
  reservation = await retainHttpListener(httpHost);
  const port = reservation.port;
  let boxSecrets: Record<string, string> = {
    WAITRON_CREDENTIALS_KEY: randomBytes(32).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  };
  if (process.env.CLOUD_TEST_BACKUP_STATE === "1") {
    await ensureBoxSecrets({
      stateDir: root,
      hostnames: ["localhost"],
      now: () => new Date(),
      listIpv4: () => [],
    });
    boxSecrets = parseEnvFile(await readFile(join(root, SECRETS_ENV_FILE), "utf8"));
    await writeTradingEnv(root, {
      nodeId: result.nodeId,
      environment: "preproduction",
      developmentMode: true,
      onboardingIntent: "demo",
    });
  }
  env = {
    WAITRON_ENV: "dev",
    WAITRON_ONBOARDING_INTENT: "demo",
    WAITRON_STATE_DIR: root,
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_MIGRATIONS_DIR: migrationsRoot,
    WAITRON_HTTP_HOST: httpHost,
    WAITRON_HTTP_PORT: String(port),
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_MANAGEMENT_RP_ID: "127.0.0.1",
    WAITRON_MANAGEMENT_ORIGIN: `${process.env.CLOUD_TEST_BACKUP_STATE === "1" ? "https" : "http"}://127.0.0.1:${port}`,
    WAITRON_CREDENTIALS_KEY: readVariable(boxSecrets, "WAITRON_CREDENTIALS_KEY"),
    WAITRON_CREDENTIALS_KEY_VERSION: readVariable(boxSecrets, "WAITRON_CREDENTIALS_KEY_VERSION"),
    WAITRON_NODE_ID: result.nodeId,
    WAITRON_CLOUD_ORIGIN: process.env.CLOUD_TEST_ORIGIN,
    WAITRON_DASHBOARD_APP_DIR: isUnset(readVariable(process.env, "WAITRON_DASHBOARD_APP_DIR"))
      ? resolve(import.meta.dirname, "../../dashboard/dist")
      : readVariable(process.env, "WAITRON_DASHBOARD_APP_DIR"),
  };
  await writeFile(envPath, JSON.stringify(env), { mode: 0o600 });
}
const identityStore = await openVenueDatabase(readVariable(env, "WAITRON_VENUE_DIR")!);
let venueId: string | null;
try {
  const result = await identityStore.venue.execute<{ id: string }>(
    sql`select id from nodes where id = ${readVariable(env, "WAITRON_NODE_ID")}`,
  );
  if (result.rows[0] === undefined) throw new Error("Fixture node missing");
  venueId = await readCloudVenueId(identityStore.venue);
} finally {
  await identityStore.close();
}
const adoption = reservation === undefined ? undefined : adoptRetainedListeners([reservation]);
const server = await startServer(env);
await adoption?.bound;
// Renamed into place so a poller never reads a half-written ready.json.
const readyPath = join(root, "ready.json");
await writeFile(
  `${readyPath}.tmp`,
  JSON.stringify({
    origin: readVariable(env, "WAITRON_MANAGEMENT_ORIGIN"),
    port: Number(readVariable(env, "WAITRON_HTTP_PORT")),
    venueId,
  }),
  { mode: 0o600 },
);
await rename(`${readyPath}.tmp`, readyPath);
// Only the parent integration process can submit synthetic adapter observations over IPC.
const cloud = createCloudConnection({
  stateDir: root,
  origin: readVariable(env, "WAITRON_CLOUD_ORIGIN")!,
  readVenueId: async () => {
    const store = await openVenueDatabase(readVariable(env, "WAITRON_VENUE_DIR")!, {
      exclusive: false,
    });
    try {
      return await readCloudVenueId(store.venue);
    } finally {
      await store.close();
    }
  },
  readVenueName: async () => {
    throw new Error("Pair through the running server's management API");
  },
  recordVenueId: async () => {
    throw new Error("Pair through the running server's management API");
  },
  forgetVenueId: async () => {
    throw new Error("Pair through the running server's management API");
  },
  environment: "test",
});
process.on("message", (message: unknown) => {
  if (
    message &&
    typeof message === "object" &&
    "csrHostname" in message &&
    typeof message.csrHostname === "string"
  ) {
    void createStaffCsr(root, message.csrHostname).then(
      (csr) => process.send?.({ csr }),
      () => process.send?.({ error: "csr_failed" }),
    );
    return;
  }
  if (
    message &&
    typeof message === "object" &&
    "certificate" in message &&
    "hostname" in message &&
    typeof message.certificate === "string" &&
    typeof message.hostname === "string"
  ) {
    const hostname = message.hostname;
    void installStaffCertificate(root, hostname, message.certificate)
      .then(async () => {
        env.WAITRON_TLS_CERT_FILE = join(root, CLOUD_STAFF_CERT_FILE);
        env.WAITRON_TLS_KEY_FILE = join(root, CLOUD_STAFF_KEY_FILE);
        env.WAITRON_MANAGEMENT_ORIGIN = "https://" + hostname;
        env.WAITRON_MANAGEMENT_RP_ID = hostname;
        await writeFile(envPath, JSON.stringify(env), { mode: 0o600 });
        process.send?.({ installed: true });
      })
      .catch(() => process.send?.({ error: "certificate_failed" }));
    return;
  }

  if (
    !message ||
    typeof message !== "object" ||
    !("report" in message) ||
    !Array.isArray(message.report)
  )
    return;
  void cloud.report(message.report).then(
    (status) => process.send?.({ status }),
    () => process.send?.({ error: "report_failed" }),
  );
});
let closing = false;
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    if (!closing) {
      closing = true;
      void server.close().then(
        async () => {
          if (reservation?.server.listening) await reservation.close();
          process.exit(0);
        },
        () => process.exit(1),
      );
    }
  });
