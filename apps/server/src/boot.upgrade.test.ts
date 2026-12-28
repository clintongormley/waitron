import { seedModuleSettings } from "../test/module-settings.js";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Socket } from "node:net";
import * as childProcess from "node:child_process";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createPublicKey, verify } from "node:crypto";
import { createServer, get as httpsGet } from "node:https";
import { chmod, mkdtemp, mkdir, readFile, writeFile, rm, readdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mintMtlsMaterial } from "@waitron/server-kit/testing/mtls.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { copyMigrationsRoot } from "./testing/boot-harness.js";
import { provisionOrderVenue, billlessSale, type OrderVenue } from "./testing/order-venue.js";
import * as history from "./orders-detail.js";
import * as firstSetupMode from "./first-fiscal-mode.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { TEST_PRODUCER } from "./testing/test-producer.js";
import { loadConfig } from "./config.js";
import {
  retainHttpListener,
  retainedHttpPreload,
  transferRetainedListeners,
  type RetainedHttpListener,
} from "./testing/retained-http-listener.js";
import { adoptRetainedListeners } from "./testing/retained-http-adoption.mjs";

vi.mock("node:child_process", { spy: true });

let root: string;
const retained: RetainedHttpListener[] = [];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "waitron-upgrade-check-"));
});
afterEach(async () => {
  for (const held of retained.splice(0)) if (held.server.listening) await held.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (root) await rm(root, { recursive: true, force: true });
});

it("binds the configured TLS address and refuses health, sign-in and payment requests", async () => {
  const { openUpgradeListener } = await import("./upgrade-checks.js");
  const material = mintMtlsMaterial();
  await mkdir(join(root, "tls"));
  await writeFile(join(root, "tls/server.pem"), material.serverCertPem + material.serverKeyPem);
  const held = await retainHttpListener();
  retained.push(held);
  const port = held.port;
  const adoption = adoptRetainedListeners([held]);
  const config = loadConfig(
    { WAITRON_STATE_DIR: root, WAITRON_HTTP_PORT: String(port) },
    root,
    root,
  );
  const checked = await openUpgradeListener(config, () => {}).catch(async (error: unknown) => {
    adoption.restore();
    if (held.server.listening) await held.close();
    throw error;
  });
  try {
    expect(checked.server.address()).toMatchObject({ address: "127.0.0.1", port });
    for (const path of ["/health", "/api/login", "/api/till/payments"]) {
      const answer = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const request = httpsGet(
          { hostname: "127.0.0.1", port, path, ca: material.caPem },
          (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (chunk) => {
              body += chunk;
            });
            response.on("end", () => resolve({ status: response.statusCode!, body }));
          },
        );
        request.on("error", reject);
      });
      expect(answer).toEqual({ status: 503, body: "Upgrade checks in progress" });
    }
  } finally {
    adoption.restore();
    await checked.close();
  }
  const reclaimed = await openUpgradeListener(config, () => {});
  await reclaimed.close();
});

async function runUpgradeChild(
  args: string[],
  env: NodeJS.ProcessEnv,
  held: RetainedHttpListener,
): Promise<{ stdout: string; stderr: string }> {
  const timeoutMs = 30_000;
  const { spawn } = await vi.importActual<typeof childProcess>("node:child_process");
  const child = spawn(process.execPath, ["--import", retainedHttpPreload, ...args], {
    env: { ...env, WAITRON_HTTP_PORT: String(held.port), WAITRON_HTTP_HOST: held.host },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    signal: AbortSignal.timeout(timeoutMs),
    killSignal: "SIGKILL",
  });
  let stdout = "";
  let stderr = "";
  let launchError: Error | undefined;
  child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  child.on("error", (error) => (launchError = error));
  const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.once("close", (code, signal) => resolve({ code, signal })),
  );
  try {
    await transferRetainedListeners(child, [held], timeoutMs);
    const { code, signal } = await closed;
    if (launchError !== undefined) throw launchError;
    if (code !== 0)
      throw new Error(`upgrade child exited with ${code ?? signal}: ${stderr}
${stdout}`);
    return { stdout, stderr };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await closed;
  }
}

describe("contained upgrade data checks", () => {
  let venue: OrderVenue;
  let migrations: string;
  const source = useVenueDb({
    migrations: migrationOptionsFor(manifestSets(), null),
    resetPerTest: false,
    setup: async (db) => {
      venue = await provisionOrderVenue(db);
      await billlessSale(venue);
    },
  });
  beforeAll(async () => {
    migrations = await mkdtemp(join(tmpdir(), "waitron-upgrade-migrations-"));
    await copyMigrationsRoot(migrations);
  });
  afterAll(async () => {
    if (migrations) await rm(migrations, { recursive: true, force: true });
  });

  async function copiedConfig() {
    const venueDir = join(root, "venue");
    await mkdir(venueDir);
    await source.db.archiveTo(join(venueDir, "venue.db"));
    await source.node.archiveTo(join(venueDir, "node.db"));
    await seedModuleSettings(venueDir, { "fiscal-none": false });
    const env = {
      ...TEST_PRODUCER,
      WAITRON_STATE_DIR: root,
      WAITRON_NODE_ID: venue.cfg.nodeId,
      WAITRON_MANAGEMENT_RP_ID: "dashboard.example.test",
      WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.test",
    };
    return { config: loadConfig(env, migrations, root), env };
  }

  it.each([false, true])(
    "runs the configured backend and real menu/history readers (Payments Off: %s)",
    async (paymentsOff) => {
      const { checkUpgradeData } = await import("./upgrade-checks.js");
      const { config, env } = await copiedConfig();
      if (paymentsOff) {
        await seedModuleSettings(config.venueDir, { "fiscal-none": false, payments: false });
      }
      const report = await checkUpgradeData(config, env);
      expect(report).toEqual({ mode: "trading", menus: 3, orders: 1, fiscalRecords: 1 });
      expect(await checkUpgradeData(config, env)).toEqual(report);
    },
  );

  it("loads the saved box configuration, finishes its contained entry and releases its listener", async () => {
    const { runUpgradeChecks } = await import("./upgrade-check-entry.js");
    const { env } = await copiedConfig();
    await writeFile(join(root, "trading.env"), `WAITRON_NODE_ID=${venue.cfg.nodeId}\n`);
    const held = await retainHttpListener();
    retained.push(held);
    const port = held.port;
    const adoption = adoptRetainedListeners([held]);
    const connect = vi.spyOn(Socket.prototype, "connect").mockImplementation(() => {
      throw new Error("external socket refused");
    });
    const processes = (
      ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"] as const
    ).map((name) =>
      vi.spyOn(childProcess, name).mockImplementation(() => {
        throw new Error("external process refused");
      }),
    );
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("external fetch refused"));
    const base: NodeJS.ProcessEnv = { ...env };
    delete base.WAITRON_NODE_ID;
    const report = await runUpgradeChecks(
      { ...base, WAITRON_MIGRATIONS_DIR: migrations, WAITRON_HTTP_PORT: String(port) },
      () => {},
    ).finally(adoption.restore);
    expect(report).toEqual({ mode: "trading", menus: 3, orders: 1, fiscalRecords: 1 });
    expect(connect).not.toHaveBeenCalled();
    for (const process of processes) expect(process).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    const { openUpgradeListener } = await import("./upgrade-checks.js");
    const rebound = await openUpgradeListener(
      loadConfig({ ...env, WAITRON_HTTP_PORT: String(port) }, migrations, root),
      () => {},
    );
    await rebound.close();
  });

  it("runs trial data checks on the copy without opening a listener or making a sale", async () => {
    const checks = await import("./upgrade-checks.js");
    const sale = await import("./upgrade-sale.js");
    const { runUpgradeChecks } = await import("./upgrade-check-entry.js");
    const { env } = await copiedConfig();
    const listener = vi
      .spyOn(checks, "openUpgradeListener")
      .mockRejectedValue(new Error("trial listener forbidden"));
    const sell = vi
      .spyOn(sale, "checkUpgradeSale")
      .mockRejectedValue(new Error("trial sale forbidden"));
    const report = await runUpgradeChecks(
      { ...env, WAITRON_MIGRATIONS_DIR: migrations },
      () => {},
      "trial",
    );
    expect(report).toEqual({ mode: "trading", menus: 3, orders: 1, fiscalRecords: 1 });
    expect(listener).not.toHaveBeenCalled();
    expect(sell).not.toHaveBeenCalled();
  });

  it.each([
    {
      paymentsOff: false,
      name: "a newer recorded migration",
      sql: "insert into __drizzle_migrations_db (hash,created_at) values ('unknown-release',9999999999999)",
      code: "provisioning.database_ahead",
    },
    {
      paymentsOff: false,
      name: "changed append-only protection",
      sql: "drop trigger sales_append_only_update; create trigger sales_append_only_update before update on sales begin select 1; end",
      code: "append_only.triggers_changed",
    },
    {
      paymentsOff: true,
      name: "changed payment protection while Payments is Off",
      sql: "drop trigger payments_guard_update; create trigger payments_guard_update before update on payments begin select 1; end",
      code: "append_only.triggers_changed",
    },
    {
      paymentsOff: false,
      name: "a menu with missing structure",
      sql: "update sections set role = 'section', internal_name = coalesce(internal_name, 'Lost root') where role in ('menu_root', 'home_layout')",
      code: "menu.not_found",
    },
  ])("refuses $name and releases the venue folder", async ({ sql, code, paymentsOff }) => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const { config, env } = await copiedConfig();
    if (paymentsOff) {
      await seedModuleSettings(config.venueDir, { "fiscal-none": false, payments: false });
    }
    const file = new DatabaseSync(join(config.venueDir, "venue.db"));
    try {
      file.exec(sql);
    } finally {
      file.close();
    }
    await expect(checkUpgradeData(config, env)).rejects.toMatchObject({ code });
    const lock = new DatabaseSync(join(config.venueDir, "venue.lock"));
    try {
      expect(() => lock.exec("pragma busy_timeout=0; begin immediate")).not.toThrow();
    } finally {
      lock.close();
    }
  });

  it.each(["venue.db", "node.db"])("refuses a broken foreign key in %s", async (name) => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const { config, env } = await copiedConfig();
    const file = new DatabaseSync(join(config.venueDir, name));
    try {
      file.exec(`pragma foreign_keys=off;
      create table upgrade_parent(id text primary key);
      create table upgrade_child(parent_id text references upgrade_parent(id));
      insert into upgrade_child values ('absent')`);
    } finally {
      file.close();
    }
    await expect(checkUpgradeData(config, env)).rejects.toThrow(
      `Upgrade integrity check failed: ${name}`,
    );
  });

  it("refuses a mismatched deployment before it applies migrations", async () => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const { config, env } = await copiedConfig();
    const file = new DatabaseSync(join(config.venueDir, "venue.db"));
    try {
      file.exec("update __drizzle_migrations_db set created_at=0");
    } finally {
      file.close();
    }
    await expect(
      checkUpgradeData(
        { ...config, environment: "production" },
        { ...env, WAITRON_ENV: "production" },
      ),
    ).rejects.toMatchObject({ code: "deployment.environment_mismatch" });
  });

  it("fails when the configured backend reports damaged fiscal history", async () => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const { config, env } = await copiedConfig();
    vi.spyOn(VerifactuBackend.prototype, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "integrity.hash_mismatch", params: {} }],
    });
    await expect(checkUpgradeData(config, env)).rejects.toThrow(
      "Upgrade fiscal history check failed",
    );
  });

  it("propagates a failed history detail read instead of counting the list as sufficient", async () => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const { config, env } = await copiedConfig();
    vi.spyOn(history, "readOrderDetail").mockRejectedValue(new Error("history detail unavailable"));
    await expect(checkUpgradeData(config, env)).rejects.toThrow("history detail unavailable");
  });

  it("closes the configured listener when a data check fails", async () => {
    const { runUpgradeChecks } = await import("./upgrade-check-entry.js");
    const { config, env } = await copiedConfig();
    const held = await retainHttpListener();
    retained.push(held);
    const port = held.port;
    const adoption = adoptRetainedListeners([held]);
    await expect(
      runUpgradeChecks(
        {
          ...env,
          WAITRON_ENV: "production",
          WAITRON_MIGRATIONS_DIR: migrations,
          WAITRON_HTTP_PORT: String(port),
        },
        () => {},
      ).finally(adoption.restore),
    ).rejects.toMatchObject({ code: "deployment.environment_mismatch" });
    const { openUpgradeListener } = await import("./upgrade-checks.js");
    const rebound = await openUpgradeListener({ ...config, httpPort: port }, () => {});
    await rebound.close();
  });

  it("ships an executable entry that checks data and reports invalid configuration or a refused bind", async () => {
    vi.stubEnv("CLAUDECODE", "1");
    vi.stubEnv("CLAUDE_CODE_CHILD_SESSION", "1");
    vi.stubEnv("WAITRON_TLS_CERT_FILE", "/ambient/never-use.pem");
    const { env } = await copiedConfig();
    const artifact = join(root, "artifact");
    const entry = join(artifact, "upgrade-checks.js");
    const coldState = join(root, "unused-state");
    await mkdir(coldState);
    const execute = promisify(childProcess.execFile);
    await execute(
      "pnpm",
      ["exec", "node", "../../scripts/bundle-node.mjs", `src/upgrade-check-entry.ts=${entry}`],
      { timeout: 180_000 },
    );
    await execute(process.execPath, ["scripts/copy-migrations.mjs", artifact], { timeout: 30_000 });
    await symlink(resolve("node_modules/sharp"), join(artifact, "node_modules/sharp"));
    const cloud = await installationFixture();
    const material = mintMtlsMaterial();
    const requests: string[] = [];
    let reply: unknown;
    let status = 200;
    const server = createServer(
      { cert: material.serverCertPem, key: material.serverKeyPem },
      async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const { payload, signature } = JSON.parse(Buffer.concat(chunks).toString());
        const bytes = Buffer.from(payload, "base64url");
        const values = JSON.parse(bytes.toString());
        const saved = JSON.parse(await readFile(join(root, "cloud/connection.json"), "utf8"));
        expect(
          verify(
            null,
            bytes,
            createPublicKey({
              key: Buffer.from(saved.publicKey, "base64url"),
              format: "der",
              type: "spki",
            }),
            Buffer.from(signature, "base64url"),
          ),
        ).toBe(true);
        expect(req.url).toBe("/api/installations/release-held");
        expect(values.slice(1, 4)).toEqual([saved.origin, "release-held", cloud.installationId]);
        expect(JSON.parse(values[6])).toEqual(saved.lifecycle.lease);
        requests.push(values[7]);
        if (reply !== undefined) res.writeHead(status).end(JSON.stringify(reply));
      },
    );
    try {
      await cloud.client.refresh();
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("address");
      const origin = "https://127.0.0.1:" + address.port;
      const ca = join(root, "cloud.pem");
      await writeFile(ca, material.caPem);
      let printed = "";
      const ask = async (version: string, url = origin) => {
        const result = await execute(process.execPath, [entry, "release-held", version], {
          env: { ...env, NODE_EXTRA_CA_CERTS: ca, WAITRON_CLOUD_ORIGIN: url },
          timeout: 8000,
        });
        printed = result.stderr;
        return JSON.parse(result.stdout)[0].details;
      };
      expect(await ask("1.10.0")).toBe(false);
      expect(printed).toBe("");
      const db = new DatabaseSync(join(root, "venue/venue.db"));
      db.exec("pragma journal_mode=wal");
      db.close();
      await mkdir(join(root, "cloud"));
      const file = join(root, "cloud/connection.json");
      const original = await readFile(join(cloud.stateDir, "cloud/connection.json"), "utf8");
      await writeFile(file, original, { mode: 0o600 });
      expect(await ask("1.10.0", cloud.options.origin)).toBeNull();
      const credentials = JSON.stringify({ ...JSON.parse(original), origin });
      reply = { version: "1.10.0", held: true };
      await writeFile(file, credentials);
      expect(await ask("1.10.0", "https://127.0.0.1:1")).toBe(false);
      for (const mismatch of [{ environment: "production" }, { venueId: cloud.installationId }]) {
        await writeFile(file, JSON.stringify({ ...JSON.parse(credentials), ...mismatch }));
        expect(await ask("1.10.0")).toBe(false);
      }
      const missing = (field: string) => ({ ...JSON.parse(credentials), [field]: undefined });
      for (const [record, state, held] of [
        ["empty", {}, null],
        ["no origin", missing("origin"), null],
        ["no environment", missing("environment"), null],
        ["no venueId", missing("venueId"), null],
        ["setup draft", { version: 4 }, false],
        ["empty venueId", { ...JSON.parse(credentials), venueId: "" }, false],
      ]) {
        await writeFile(file, JSON.stringify(state));
        expect(await ask("1.10.0"), String(record)).toBe(held);
        expect(printed).toBe(
          held === null ? "Cloud release check unavailable: cloud.state_invalid\n" : "",
        );
      }
      expect(requests).toEqual([]);
      await writeFile(file, credentials);
      const folder = join(root, "venue");
      expect(await readdir(folder)).not.toContain("venue.db-shm");
      await chmod(folder, 0o500);
      try {
        expect(await ask("1.10.0")).toBe(true);
      } finally {
        await chmod(folder, 0o700);
      }
      expect(await ask("1.11.0")).toBeNull();
      expect(requests).toEqual(['{"version":"1.10.0"}', '{"version":"1.11.0"}']);
      for (const held of [false, "true", 1]) {
        reply = { version: "1.10.0", held };
        expect(await ask("1.10.0")).toBe(held === false ? false : null);
      }
      reply = undefined;
      expect(await ask("1.10.0")).toBeNull();
      expect(printed).toBe("Cloud release check unavailable: cloud.unavailable\n");
      expect(requests).toHaveLength(6);
      expect(await readFile(file, "utf8")).toBe(credentials);
      [status, reply] = [403, { error: "revoked" }];
      expect(await ask("1.10.0")).toBe(false);
      await writeFile(file, "{");
      expect(await ask("1.10.0")).toBeNull();
      expect(printed).toBe("Cloud release check unavailable: SyntaxError\n");
      await writeFile(file, credentials.replace('"lifecycle":{', '"lifecycle":{"revoked":true,'));
      expect(await ask("1.10.0")).toBe(false);
    } finally {
      server.closeAllConnections();
      server.close();
      await cloud.close();
    }
    const cold = await execute(process.execPath, [entry], {
      env: {
        PATH: process.env.PATH,
        WAITRON_ENV: "invalid-for-startup",
        WAITRON_STATE_DIR: coldState,
      },
      timeout: 10_000,
    }).catch((error: childProcess.ExecFileException & { stdout: string; stderr: string }) => error);
    expect(cold).toMatchObject({ code: 1, stdout: "" });
    expect(cold.stderr).toBe("server.config_invalid\n");
    expect(await readdir(coldState)).toEqual([]);
    const first = await retainHttpListener();
    retained.push(first);
    const { port } = first;
    const script = `const {runUpgradeChecks}=await import(${JSON.stringify(pathToFileURL(entry).href)});
      console.log(JSON.stringify(await runUpgradeChecks(process.env,()=>{})));`;
    const checked = await runUpgradeChild(
      ["--input-type=module", "--eval", script],
      {
        PATH: process.env.PATH,
        ...env,
        WAITRON_MIGRATIONS_DIR: join(artifact, "drizzle"),
      },
      first,
    );
    expect(JSON.parse(checked.stdout)).toEqual({
      mode: "trading",
      menus: 3,
      orders: 1,
      fiscalRecords: 1,
    });
    expect(checked.stderr).toBe("");
    const second = await retainHttpListener(first.host, undefined, port);
    retained.push(second);
    const invoked = await runUpgradeChild(
      [entry, "readiness"],
      {
        PATH: process.env.PATH,
        ...env,
        WAITRON_MIGRATIONS_DIR: join(artifact, "drizzle"),
      },
      second,
    );
    expect(JSON.parse(invoked.stdout)).toEqual([
      {
        name: "readiness",
        ok: true,
        details: { mode: "trading", menus: 3, orders: 1, fiscalRecords: 1 },
      },
    ]);
    const held = await retainHttpListener();
    try {
      const busyScript = `const {runUpgradeChecks}=await import(${JSON.stringify(pathToFileURL(entry).href)});
        await runUpgradeChecks(process.env,(level,event,fields)=>console.log(JSON.stringify({level,event,...fields})));`;
      const refused = await execute(
        process.execPath,
        ["--input-type=module", "--eval", busyScript],
        {
          env: {
            PATH: process.env.PATH,
            WAITRON_STATE_DIR: coldState,
            WAITRON_HTTP_PORT: String(held.port),
          },
          timeout: 10_000,
        },
      ).catch(
        (error: childProcess.ExecFileException & { stdout: string; stderr: string }) => error,
      );
      expect(refused).toMatchObject({ code: 1, stderr: "" });
      expect(JSON.parse(refused.stdout)).toMatchObject({
        event: "server.listen_failed",
        code: "EADDRINUSE",
        port: held.port,
      });
      expect(await readdir(coldState)).toEqual([]);
    } finally {
      await held.close();
    }
  }, 320_000);

  it("refuses a setup-only box before creating database state", async () => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const env = { WAITRON_STATE_DIR: root };
    await expect(checkUpgradeData(loadConfig(env, migrations, root), env)).rejects.toThrow(
      "Upgrade checks require completed first setup and a configured node",
    );
    expect(await readdir(root)).toEqual([]);
  });

  it.each([
    { name: "first-setup-deleting.json", code: "setup.start_again_incomplete" },
    { name: "flows/setup/record.json", code: "setup.attempt_invalid" },
  ])(
    "keeps an unfinished setup in $name refused without changing the copy",
    async ({ name, code }) => {
      const { checkUpgradeData } = await import("./upgrade-checks.js");
      const { config, env } = await copiedConfig();
      const marker = join(
        name === "flows/setup/record.json" ? config.stateDir : config.venueDir,
        name,
      );
      await mkdir(dirname(marker), { recursive: true });
      await writeFile(marker, "{}");
      const before = await readdir(config.venueDir);
      await expect(checkUpgradeData(config, env)).rejects.toMatchObject({ code });
      expect(await readdir(config.venueDir)).toEqual(before);
    },
  );

  it("uses first setup's mode decision before choosing the node for data checks", async () => {
    const { checkUpgradeData } = await import("./upgrade-checks.js");
    const { config, env } = await copiedConfig();
    vi.spyOn(firstSetupMode, "reconcileFirstSetupBeforeMode").mockImplementation(
      async (resolved) => {
        resolved.node = undefined;
      },
    );
    await expect(checkUpgradeData(config, env)).rejects.toThrow(
      "Upgrade checks require completed first setup and a configured node",
    );
  });
});
