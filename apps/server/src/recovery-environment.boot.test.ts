import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import * as filesystem from "node:fs/promises";
import { mkdtemp, mkdir, rm, readFile, writeFile, readdir, stat } from "node:fs/promises";
import { Socket } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { TLSSocket } from "node:tls";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agent } from "undici";
import { startServer as bootServer, type StartedServer } from "./boot.js";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  stampDeployment,
  lockVenueDatabase,
  taxpayer,
  nodes,
  type Database,
  type DeploymentEnvironment,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { selectFiscalModule } from "@waitron/module";
import { ALL_MODULES } from "./modules.js";
import { writeModuleConfig } from "./module-config.js";
import {
  seedPendingSubmissions,
  seedNonproductionHistory,
} from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import { beginEnvironmentMove } from "@waitron/provisioning";
import { NODE_MIGRATIONS } from "@waitron/node-db";
import { seedBusinessDay, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { makeMasterKey } from "@waitron/credentials";
import { encodeMasterKeyCode } from "@waitron/shared";
import { masterKeyArchiveBytes, packSealedArchive } from "./testing/master-key-archive.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import { placeOnDrive } from "./testing/drive-file.js";
import { reportAndPage } from "./testing/start-failure-report.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { BOX_LEAF_HOSTNAMES } from "./box-name.js";
import { hashPassword } from "@waitron/identity";
import { runEntry } from "./node-entry.js";
import { loadBoxEnv } from "./box-env.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { formLine } from "./guide-pages.js";
import { mountEnvironmentChoice } from "./recovery-environment.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS] });
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it.each([
  { database: "preproduction" as const, host: "production" },
  { database: "production" as const, host: "preproduction" },
])("offers recovery before trading for $database on $host", async ({ database, host }) => {
  const f = await recoveryFixture("admin", "active", suite.db, true, database);
  f.baseEnv.WAITRON_ENV = host;
  const surface = await f.boot();
  expect(f.startServer).not.toHaveBeenCalled();
  const html = await (await surface.request("/")).text();
  expect((await reportAndPage(surface)).report).toContain("deployment.environment_mismatch");
  expect(html).toContain("<h1>This box cannot use this restaurant&#39;s data</h1>");
  expect(html).toContain(
    `this box is set up for ${host === "production" ? "real sales" : "practice"}.`,
  );
  expect(html).not.toContain("This choice cannot be made over HTTP.");
  expect(html).not.toContain('class="row"');
  expect(html).not.toContain('action="/recovery-api/environment/start-again');
  const socket = new TLSSocket(new Socket());
  try {
    const secure = await (
      await surface.request("https://box.test/", {}, { incoming: { socket } })
    ).text();
    expect(secure).not.toContain('name="password"');
    for (const [query, name, detail, action] of [
      [
        "recover",
        "Recover from backup",
        "Sales made after the last backup may be lost.",
        "Recover",
      ],
      [
        "set-up",
        "Set up again",
        "Only if there is no backup. The restaurant starts without its data.",
        "Set up again",
      ],
    ]) {
      expect(secure).toContain(
        `&amp;${query}="><span><strong>${name}</strong><small>${detail}</small>`,
      );
      const form = await (
        await surface.request("https://box.test/?" + query, {}, { incoming: { socket } })
      ).text();
      expect(form).toContain(`<h1>${name}</h1>`);
      expect(form).toContain(detail);
      expect(form).toContain('name="email"');
      expect(form).toContain(`&amp;${query}=&amp;key="`);
      const key = await (
        await surface.request("https://box.test/?" + query + "&key", {}, { incoming: { socket } })
      ).text();
      expect(key).toContain('name="masterKey"');
      expect(key).not.toContain('name="email"');
      expect(form).toContain('action="/recovery-api/environment/start-again');
      expect(form).toContain('value="keep" formnovalidate autofocus>Stop</button>');
      expect(form).toContain(
        `class="danger" type="submit" name="choice" value="move">${action}</button>`,
      );
    }
  } finally {
    socket.destroy();
  }
  expect((await readRecoveryState(f.stateDir)).failures).toBe(3);
});

const email = "robin@example.test";
const PASSWORD = "the administrator password";
async function recoveryFixture(
  role: "admin" | "manager" = "admin",
  status: "active" | "suspended" | "pending" = "active",
  database: Database = suite.db,
  stamp = true,
  stamped: DeploymentEnvironment = "preproduction",
) {
  if (stamp) await stampDeployment(database, stamped);
  await seedPersons(database, {
    displayName: "Robin",
    email,
    role,
    status,
    passwordHash: hashPassword(PASSWORD),
  });
  const root = await mkdtemp(join(tmpdir(), "environment-choice-"));
  dirs.push(root);
  const stateDir = join(root, "state");
  const venueDir = join(stateDir, "venue");
  await mkdir(venueDir, { recursive: true });
  await database.archiveTo(join(venueDir, "venue.db"));
  let original = await readFile(join(venueDir, "venue.db"));
  const exit = vi.fn();
  const log = vi.fn();
  const startServer = vi.fn(async () => ({ close: async () => {} }));
  const baseEnv: NodeJS.ProcessEnv = {
    WAITRON_ENV: "production",
    WAITRON_STATE_DIR: stateDir,
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_MANAGEMENT_RP_ID: "localhost",
    WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
  };
  const boot = async () => {
    let surface: Hono | undefined;
    const options: Parameters<typeof runEntry>[0] = {
      stateDir,
      venueDir,
      args: [],
      baseEnv,
      spareBytes: 0,
      statfs: async () => ({ bavail: Number.MAX_SAFE_INTEGER, frsize: 1 }),
      loadBoxEnv,
      readRecoveryState,
      writeRecoveryState,
      withRecoveryLock,
      assertNotAhead: async () => {},
      startServer,
      exit,
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async (app) => {
        surface = app;
      },
      scheduleStayedUp: () => {},
      installShutdownHandlers: () => {},
      log,
    };
    if (
      !(await stat(join(stateDir, "recovery.json")).then(
        () => true,
        () => false,
      ))
    ) {
      for (let n = 0; n < 3; n++)
        await expect(runEntry({ ...options, startServer: bootServer })).rejects.toMatchObject({
          code: "deployment.environment_mismatch",
        });
      original = await readFile(join(venueDir, "venue.db"));
    }
    await runEntry(options);
    return surface!;
  };
  return {
    stateDir,
    venueDir,
    get original() {
      return original;
    },
    boot,
    exit,
    startServer,
    log,
    baseEnv,
  };
}
async function post(
  app: Hono,
  fields: Record<string, string>,
  options: { secure?: boolean; origin?: string; locale?: string; recover?: boolean } = {},
) {
  const socket = options.secure === false ? new Socket() : new TLSSocket(new Socket());
  try {
    return await app.request(
      "https://box.test/recovery-api/environment/start-again" + (options.recover ? "?recover" : ""),
      {
        method: "POST",
        body: new URLSearchParams(fields),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: options.origin ?? "https://box.test",
          "Accept-Language": options.locale ?? "en-GB",
        },
      },
      { incoming: { socket } },
    );
  } finally {
    socket.destroy();
  }
}

it("requires the matching administrator or the installed key before moving data", async () => {
  const { secret } = await mintMasterKey(suite.db);
  const f = await recoveryFixture();
  const app = await f.boot();
  const move = (fields: Record<string, string>) =>
    post(app, { choice: "move", ...fields }, { recover: true });
  expect((await move({ password: PASSWORD })).status).toBe(400);
  expect((await move({ email: "other@example.test", password: PASSWORD })).status).toBe(403);
  const denied = await move({ masterKey: WRONG_MASTER_KEY });
  expect(denied.status).toBe(403);
  expect(await denied.text()).toContain('name="masterKey"');
  expect(await readFile(join(f.venueDir, "venue.db"))).toEqual(f.original);
  expect((await move({ masterKey: secret })).status).toBe(200);
  expect(f.exit).toHaveBeenCalledWith(0);
});

it("moves the installed database unchanged and requests a restart", async () => {
  const f = await recoveryFixture();
  await ensureBoxSecrets({
    stateDir: f.stateDir,
    hostnames: BOX_LEAF_HOSTNAMES,
    listIpv4: () => [],
    now: () => new Date(),
  });
  const oldSecrets = await readFile(join(f.stateDir, "secrets.env"), "utf8");
  const app = await f.boot();
  const response = await post(app, { choice: "move", email, password: PASSWORD });
  expect(response.status).toBe(200);
  const answer = await response.text();
  expect(answer).toContain("<h1>The box is restarting</h1>");
  expect(answer).toContain('history.replaceState(null, "", "/")');
  expect(f.exit).toHaveBeenCalledWith(0);
  expect(f.log).toHaveBeenCalledWith("info", "recovery.environment_moved", {
    folder: expect.stringContaining("state/records/set-aside/"),
  });
  expect(f.startServer).not.toHaveBeenCalled();
  await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
  const [stem] = await readdir(join(f.stateDir, "records/set-aside"));
  expect(await readFile(join(f.stateDir, "records/set-aside", stem!, "venue/venue.db"))).toEqual(
    f.original,
  );
  expect(
    await readFile(join(f.stateDir, "records/set-aside", stem!, "state/secrets.env"), "utf8"),
  ).toBe(oldSecrets);
  const environment = await loadBoxEnv(f.baseEnv, f.stateDir);
  expect(environment.WAITRON_ENV).toBe("production");
  expect(environment.WAITRON_CREDENTIALS_KEY).toBeUndefined();
  expect((await readRecoveryState(f.stateDir)).level).toBe("normal");
  expect((await post(app, { choice: "move", email, password: PASSWORD })).status).toBe(409);
});

it("logs a Move whose restart fails, leaves nothing unhandled, and keeps serving the page", async () => {
  const f = await recoveryFixture();
  const app = await f.boot();
  f.exit.mockImplementation(() => {
    throw new Error("exit failed");
  });
  const answer = await post(app, { choice: "move", email, password: PASSWORD }, { recover: true });
  expect(answer.status).toBe(200);
  expect(await answer.text()).toContain("/?recover=backup&box-language=en-GB");
  await vi.waitFor(() =>
    expect(f.log).toHaveBeenCalledWith("error", "server.restart_failed", {
      errorCode: null,
      errno: null,
      reason: null,
    }),
  );
  expect(await (await app.request("/")).text()).toContain("<h1>The box is restarting</h1>");
});

it("Stop writes no choice or password counter and a corrected host can retry", async () => {
  const f = await recoveryFixture();
  const app = await f.boot();
  const before = (await readdir(f.stateDir)).sort();
  const response = await post(app, { choice: "keep" });
  expect(response.status).toBe(200);
  const stopped = await response.text();
  expect(stopped).toContain("&amp;recover=");
  expect(stopped).toContain("&amp;set-up=");
  expect(stopped).not.toContain('name="password"');
  expect(await readFile(join(f.venueDir, "venue.db"))).toEqual(f.original);
  expect((await readdir(f.stateDir)).sort()).toEqual(before);
  expect(f.exit).not.toHaveBeenCalled();
  f.baseEnv.WAITRON_ENV = "preproduction";
  const retry = await app.request("/recovery-api/retry", { method: "POST" });
  expect(retry.status).toBe(200);
  await vi.waitFor(async () => expect((await readRecoveryState(f.stateDir)).level).toBe("normal"));
  await f.boot();
  expect(f.startServer).toHaveBeenCalledOnce();
});

it.each([
  { role: "manager" as const, status: "active" as const },
  { role: "admin" as const, status: "suspended" as const },
  { role: "admin" as const, status: "pending" as const },
])("refuses $status $role without changing the database", async ({ role, status }) => {
  const f = await recoveryFixture(role, status);
  const app = await f.boot();
  const response = await post(app, { choice: "move", email, password: PASSWORD });
  expect(response.status).toBe(403);
  expect(await response.text()).toContain(
    formLine("That email and password are not an administrator's."),
  );
  expect(await readFile(join(f.venueDir, "venue.db"))).toEqual(f.original);
  expect(f.exit).not.toHaveBeenCalled();
});

it("gives a request refusal if the environment recovery cannot read the database", async () => {
  const f = await recoveryFixture();
  const app = await f.boot();
  const saved = join(f.venueDir, "venue.saved");
  await filesystem.rename(join(f.venueDir, "venue.db"), saved);
  const response = await post(app, { choice: "move", email, password: PASSWORD });
  expect(response.status).toBe(409);
  expect(await response.text()).toContain(formLine("Request unsuccessful, please try again."));
  expect(await readFile(saved)).toEqual(f.original);
  expect(f.exit).not.toHaveBeenCalled();
});

it("offers the password and safe Stop in English and Spanish only over HTTPS", async () => {
  const f = await recoveryFixture();
  const app = await f.boot();
  for (const [locale, move, stop] of [
    ["en-GB", "Set up again", "Stop"],
    ["es-ES", ENVIRONMENT_RECOVERY_WORDS["es-ES"].move, "Parar"],
  ]) {
    const socket = new TLSSocket(new Socket());
    try {
      const html = await (
        await app.request(
          "https://box.test/?set-up",
          { headers: { "Accept-Language": locale! } },
          { incoming: { socket } },
        )
      ).text();
      expect(html).toContain(`environment/start-again?box-language=${locale}"`);
      expect(html).toContain('name="password"');
      expect(html).toContain(`>${move}</button>`);
      expect(html).toContain(`formnovalidate autofocus>${stop}</button>`);
      const insecure = await (
        await app.request("/", { headers: { "Accept-Language": locale! } })
      ).text();
      expect(insecure).not.toContain('name="password"');
    } finally {
      socket.destroy();
    }
  }
  const wrong = await app.request(
    "https://box.test/recovery-api/environment/start-again?recover",
    {
      method: "POST",
      headers: { Origin: "https://box.test" },
      body: new URLSearchParams({ choice: "move", email, password: "wrong" }),
    },
    { incoming: { socket: new TLSSocket(new Socket()).destroy() } },
  );
  expect(wrong.status).toBe(403);
  const retry = await wrong.text();
  expect(retry).toContain("<h1>Recover from backup</h1>");
  expect(retry).toContain("start-again?box-language=en-GB&amp;recover");
  expect(retry).toContain('aria-invalid="true"');
  const empty = await post(app, { choice: "move", email, password: "" });
  expect(empty.status).toBe(400);
  expect(await empty.text()).toContain('aria-invalid="true"');
  const duplicate = await app.request(
    "https://box.test/recovery-api/environment/start-again",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "password=x&password=y&choice=move",
    },
    { incoming: { socket: new TLSSocket(new Socket()).destroy() } },
  );
  expect(duplicate.status).toBe(400);
  const refused = await duplicate.text();
  expect(refused).toContain(formLine("Request unsuccessful, please try again."));
  expect(refused).not.toMatch(/<input[^>]* aria-invalid=/);
});

describe("unsent invoices on the wrong box", () => {
  const venue = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  async function openPages(stamp: DeploymentEnvironment, count: number) {
    await writeModuleConfig(
      venue.db,
      selectFiscalModule(ALL_MODULES, "verifactu", { overrides: new Map() }),
      null,
    );
    if (count) await seedPendingSubmissions(venue.db, { count });
    const f = await recoveryFixture("admin", "active", venue.db, true, stamp);
    f.baseEnv.WAITRON_ENV = stamp === "production" ? "preproduction" : "production";
    const app = await f.boot();
    const pages = async () =>
      Promise.all(
        ["/", "/?set-up", "/?recover"].map(async (route) =>
          (
            await app.request(
              "https://box.test" + route,
              { headers: { "Accept-Language": "en-GB" } },
              { incoming: { socket: new TLSSocket(new Socket()).destroy() } },
            )
          ).text(),
        ),
      );
    return { f, pages };
  }
  it("warns before either choice and logs when pending records cannot be counted", async () => {
    const { f, pages } = await openPages("production", 2);
    await filesystem.rename(join(f.venueDir, "venue.db"), join(f.venueDir, "venue.saved"));
    const html = await pages();
    expect(html[0]).toContain(
      "This data stays on the box, but only invoice records in the backup you recover can still be sent to the tax agency.",
    );
    expect(html[1]).toContain("This data stays on the box but is no longer used or sent.");
    expect(html[2]).toContain(
      "This data stays on the box, but only invoice records in the backup you recover can still be sent to the tax agency.",
    );
    expect(f.log).toHaveBeenCalledWith("warn", "recovery.unsent_count_failed");
  });
  it.each([
    ["production", 1, "1 invoice record on this box has not been sent to the tax agency."],
    ["production", 2, "2 invoice records on this box have not been sent to the tax agency."],
    ["production", 0, ""],
    ["preproduction", 2, ""],
  ] as const)(
    "shows only a positive real count for %s with %i pending",
    async (stamp, count, line) => {
      const { f, pages } = await openPages(stamp, count);
      const html = await pages();
      expect(html[0]).toContain("This box cannot use this restaurant");
      expect(html[1]).toContain('name="password"');
      if (line) {
        expect(html[0]).toContain(
          "This data stays on the box, but only records in the backup you recover can still be sent.",
        );
        expect(html[1]).toContain("This data stays on the box but is no longer used or sent.");
        expect(html[2]).toContain("Only records in the backup can still be sent.");
      } else for (const page of html) expect(page).not.toContain("This data stays");
      for (const page of html) {
        if (line) expect(page).toContain('<p class="line">' + line + "</p>");
        else expect(page).not.toContain("invoice record");
      }
      expect(await readFile(join(f.venueDir, "venue.db"))).toEqual(f.original);
    },
  );
});

describe("unstamped non-production history", () => {
  const history = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
  it("uses the fiscal contribution before offering the installed venue Move", async () => {
    await seedNonproductionHistory(history.db);
    const f = await recoveryFixture("admin", "active", history.db, false);
    const app = await f.boot();
    expect((await reportAndPage(app)).report).toContain("deployment.environment_mismatch");
    expect((await post(app, { choice: "move", email, password: PASSWORD })).status).toBe(200);
    const [stem] = await readdir(join(f.stateDir, "records/set-aside"));
    expect(await readFile(join(f.stateDir, "records/set-aside", stem!, "venue/venue.db"))).toEqual(
      f.original,
    );
  });
});

it("boots real HTTPS first setup after Move and previews another backup", async () => {
  const f = await recoveryFixture();
  // Here the saved file selects production; after Move the real process has no environment override.
  delete f.baseEnv.WAITRON_ENV;
  await ensureBoxSecrets({
    stateDir: f.stateDir,
    hostnames: BOX_LEAF_HOSTNAMES,
    listIpv4: () => [],
    now: () => new Date(),
  });
  const ca = await readFile(join(f.stateDir, "tls/ca.crt"));
  await writeFile(join(f.stateDir, "trading.env"), "WAITRON_ENV=production\n");
  const app = await f.boot();
  expect((await post(app, { choice: "move", email, password: PASSWORD })).status).toBe(200);
  const sourceNode = "ca278f55-6259-4658-a90c-faf628c0441b";
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Selected business" });
  await seedBusinessDay(suite.db, {});
  await seedVenueSettings(suite.db, { name: "Selected venue", invoiceLocales: ["en-GB"] });
  await suite.db.insert(nodes).values({ id: sourceNode, name: "Selected box" });
  const sourceCopy = join(f.stateDir, "selected.db");
  await suite.db.archiveTo(sourceCopy);
  const masterKey = makeMasterKey();
  const artifact = masterKeyArchiveBytes(
    packSealedArchive(
      [
        {
          name: "manifest.json",
          bytes: Buffer.from(
            JSON.stringify({
              manifestVersion: 1,
              createdAt: new Date().toISOString(),
              environment: "preproduction",
              modules: { core: 0, node: 0 },
            }),
          ),
        },
        { name: "db.dump", bytes: await readFile(sourceCopy) },
        await nodeDumpEntry(suite.node, f.stateDir),
        { name: "secrets/trading.env", bytes: Buffer.from(`WAITRON_NODE_ID=${sourceNode}\n`) },
        { name: "secrets/node-key.enc", bytes: Buffer.from("sealed") },
        { name: "secrets/cluster-id", bytes: Buffer.from("cluster") },
        {
          name: "secrets/credentials.key",
          bytes: Buffer.from(Buffer.alloc(32, 7).toString("base64")),
        },
      ],
      masterKey,
    ),
    masterKey,
  );
  const migrations = join(f.stateDir, "test-migrations");
  await copyMigrationsRoot(migrations);
  const drives = await mkdtemp(join(tmpdir(), "recovery-environment-drives-"));
  const file = await placeOnDrive(drives, artifact);
  const held = await retainHttpListener();
  const adoption = adoptRetainedListeners([held]);
  let server: StartedServer | undefined;
  const agent = new Agent({ connect: { ca } });
  try {
    await runEntry({
      stateDir: f.stateDir,
      venueDir: f.venueDir,
      args: [],
      spareBytes: 0,
      migrationsRoot: migrations,
      baseEnv: {
        WAITRON_STATE_DIR: f.stateDir,
        WAITRON_VENUE_DIR: f.venueDir,
        WAITRON_HTTP_HOST: "127.0.0.1",
        WAITRON_HTTP_PORT: String(held.port),
        WAITRON_HTTP_LANDING_PORT: "0",
        WAITRON_MIGRATIONS_DIR: migrations,
        WAITRON_MANAGEMENT_RP_ID: "localhost",
        WAITRON_MANAGEMENT_ORIGIN: "https://localhost",
      },
      statfs: async () => ({ bavail: Number.MAX_SAFE_INTEGER, frsize: 1 }),
      loadBoxEnv,
      readRecoveryState,
      writeRecoveryState,
      withRecoveryLock,
      startServer: async (env, base) => {
        server = await bootServer(env, base, { drivesRoot: drives });
        return server;
      },
      serveStartClockWaiting: () => Promise.reject(new Error("no restore waits here")),
      serveRecovery: async () => {
        throw new Error("first setup was replaced by recovery");
      },
      scheduleStayedUp: () => {},
      installShutdownHandlers: () => {},
      log: () => {},
    });
    await adoption.bound;
    const request = async (path: string, init?: RequestInit) =>
      fetch(`https://127.0.0.1:${held.port}${path}`, { ...init, dispatcher: agent } as RequestInit);
    const status = await request("/setup-api/status");
    expect(await status.json()).toMatchObject({
      provisioned: false,
      environment: "preproduction",
      needs: ["venue"],
    });
    const claim = await request("/setup-api/first-setup/status");
    expect(await claim.json()).toMatchObject({ claimed: false });
    const selected = await request("/setup-api/restore/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file, masterKey: encodeMasterKeyCode(masterKey) }),
    });
    expect(selected.status).toBe(200);
    expect(await selected.json()).toMatchObject({
      nodeId: sourceNode,
      environment: "preproduction",
      taxpayer: { legalName: "Selected business", taxId: "89890001K" },
      venueName: "Selected venue",
    });
    expect(await readFile(join(f.stateDir, "tls/ca.crt"))).toEqual(ca);
  } finally {
    adoption.restore();
    await agent.close();
    await server?.close();
    if (held.server.listening) await held.close();
    await rm(drives, { recursive: true, force: true });
  }
});

it("resumes a recorded Move before inspecting the old setup claim", async () => {
  const f = await recoveryFixture();
  await f.boot();
  const hold = await lockVenueDatabase(f.venueDir);
  try {
    let moves = 0;
    await expect(
      beginEnvironmentMove(f, {
        ...filesystem,
        rename: async (from, to) => {
          if (!from.includes(".first-setup-set-aside-probe-") && ++moves === 2)
            throw new Error("power cut");
          await filesystem.rename(from, to);
        },
      }),
    ).rejects.toMatchObject({ code: "setup.environment_move_unfinished" });
  } finally {
    hold.release();
  }
  await f.boot();
  expect(f.startServer).toHaveBeenCalledOnce();
  await expect(stat(join(f.venueDir, "venue.db"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("explains and logs an unavailable Move without moving the database", async () => {
  const f = await recoveryFixture();
  const app = await f.boot();
  await writeFile(join(f.stateDir, "records"), "retained non-folder");
  const response = await post(app, { choice: "move", email, password: PASSWORD });
  expect(response.status).toBe(409);
  const html = await response.text();
  expect(html).toContain("cannot be moved aside");
  expect(html).not.toContain("separate disks");
  expect(html).toContain('value="keep" formnovalidate>Stop</button>');
  expect(await readFile(join(f.venueDir, "venue.db"))).toEqual(f.original);
  expect(f.log).toHaveBeenCalledWith(
    "warn",
    "recovery.environment_move_failed",
    expect.objectContaining({ errorCode: "setup.start_again_set_aside_unavailable" }),
  );
  expect(JSON.stringify(f.log.mock.calls)).not.toContain(PASSWORD);
});

it("rechecks a corrected saved environment before moving the installed database", async () => {
  const f = await recoveryFixture();
  delete f.baseEnv.WAITRON_ENV;
  await writeFile(join(f.stateDir, "trading.env"), "WAITRON_ENV=production\n");
  const app = await f.boot();
  await writeFile(join(f.stateDir, "trading.env"), "WAITRON_ENV=preproduction\n");
  const response = await post(app, { choice: "move", email, password: PASSWORD });
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("no longer offered");
  expect(await readFile(join(f.venueDir, "venue.db"))).toEqual(f.original);
  expect(f.exit).not.toHaveBeenCalled();
  await expect(
    stat(join(f.stateDir, "flows/setup/start-again-guesses.json")),
  ).rejects.toMatchObject({ code: "ENOENT" });
});

it("authorizes Move using an administrator password committed only in a retained WAL", async () => {
  const f = await recoveryFixture();
  const path = join(f.venueDir, "venue.db");
  const before = await readFile(path);
  const password = "the password committed in WAL";
  const hash = hashPassword(password);
  const writer = new DatabaseSync(path);
  let wal: Buffer;
  let shm: Buffer;
  try {
    writer.exec("pragma journal_mode = wal; pragma wal_autocheckpoint = 0");
    writer
      .prepare(
        "update persons set password_hash = ? where id in (select person_roles.person_id from person_roles join roles on roles.id = person_roles.role_id where roles.built_in_key = 'admin')",
      )
      .run(hash);
    wal = await readFile(`${path}-wal`);
    shm = await readFile(`${path}-shm`);
  } finally {
    writer.close();
  }
  expect(before.includes(Buffer.from(hash))).toBe(false);
  expect(wal.includes(Buffer.from(hash))).toBe(true);
  await writeFile(path, before);
  await writeFile(`${path}-wal`, wal);
  await writeFile(`${path}-shm`, shm);
  const app = new Hono();
  mountEnvironmentChoice(
    app,
    { roots: f, baseEnv: f.baseEnv, onFinished: async () => {} },
    async () => "<main></main>",
  );
  expect((await post(app, { choice: "move", email, password: PASSWORD })).status).toBe(403);
  expect((await post(app, { choice: "move", email, password })).status).toBe(200);
});
