import { mkdir, mkdtempDisposable, readFile, realpath, writeFile } from "node:fs/promises";
import { TLSSocket } from "node:tls";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { recoveryResetStatus } from "./recovery-reset.js";
import { runEntry } from "./node-entry.js";
import { loadBoxEnv } from "./box-env.js";
import { FRESH, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { readReplacedResetMarker } from "./replaced-reset.js";
import { ensureBoxSecrets } from "./box-secrets.js";
import { leafHostnamesFor } from "./box-name.js";
import { copyMigrationsRoot, httpsVia, provisionVenueBody } from "./testing/boot-harness.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { confirmReset, useFailedBox } from "./testing/recovery-reset.js";

vi.mock("@hono/node-server", async () =>
  (await import("./testing/ephemeral-listener.js")).ephemeralHttpMock(),
);
const { startServer, httpPort } = ephemeralServerFixture();
const failedBox = useFailedBox();
it("takes failed Preparation through reset to Setup with the certificate and set-aside copy intact", async () => {
  const { root, stateDir, venueDir } = await failedBox();
  const ui = join(root, "ui");
  await mkdir(ui);
  await writeFile(join(ui, "index.html"), "Setup");
  await mkdir(join(ui, ".vite"));
  await mkdir(join(ui, "assets"));
  await writeFile(join(ui, "assets/setup.js"), "export {}");
  await writeFile(
    join(ui, ".vite/manifest.json"),
    JSON.stringify({ "index.html": { file: "assets/setup.js" } }),
  );
  const migrations = join(root, "migrations");
  await copyMigrationsRoot(migrations);
  const tls = await ensureBoxSecrets({
    stateDir,
    hostnames: leafHostnamesFor("99999999-9999-4999-8999-999999999999"),
    listIpv4: () => [],
    now: () => new Date(),
  });
  const ca = await readFile(tls.caCertFile),
    leaf = await readFile(tls.certFile);
  const saved = join(stateDir, "records/set-aside");
  await mkdir(saved, { recursive: true });
  await writeFile(join(saved, "copy"), "kept");
  const serveRecovery = vi.fn<(app: Hono) => Promise<void>>().mockResolvedValue();
  const exit = vi.fn();
  const deps = {
    args: [],
    stateDir,
    venueDir,
    baseEnv: {
      WAITRON_SETUP_APP_DIR: ui,
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_PORT: "3000",
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: venueDir,
      WAITRON_MIGRATIONS_DIR: migrations,
    },
    loadBoxEnv,
    readRecoveryState,
    writeRecoveryState,
    withRecoveryLock,
    serveRecovery,
    exit,
    assertNotAhead: async () => {},
    assertReplacementPresent: async () => {},
    serveStartClockWaiting: () => Promise.reject(new Error("unexpected clock wait")),
    installShutdownHandlers: vi.fn(),
    scheduleStayedUp: vi.fn(),
    log: vi.fn(),
    spareBytes: 4096,
  };
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  const start = () =>
    runEntry({
      ...deps,
      startServer: async (env, base) => (server = await startServer(env, base)),
    });
  const transport = httpsVia(ca);
  try {
    await start();
    expect(serveRecovery).toHaveBeenCalledOnce();
    const app = serveRecovery.mock.calls[0]![0];
    const socket = new TLSSocket(new Socket());
    try {
      const incoming = { incoming: { socket } };
      const first = await (await app.request("/", {}, incoming)).text();
      const rows = [...first.matchAll(/&amp;(\w+)="><span><strong>([^<]*)/g)];
      expect(rows.map(([, page, name]) => [page, name])).toEqual([
        ["bookings", "Start without bookings"],
        ["reset", "Reset this box"],
      ]);
      expect(first).not.toContain("<setup-recovery-reset");
      const page = await (await app.request("/?reset", {}, incoming)).text();
      expect(page).toContain("<h1>Reset this box</h1>");
      expect(page).toContain('<setup-recovery-reset lang="en-GB" back="/?box-language=en-GB">');
      await mkdir(join(stateDir, "logs"), { recursive: true });
      await writeFile(join(stateDir, "logs/waitron.log"), "a line of the log\n");
      const report = await (await app.request("/recovery-api/report")).text();
      expect(report).toContain("a line of the log");
      expect(await (await app.request("/?reset", {}, incoming)).text()).not.toContain("a line of");
      const plain = await (await app.request("/?reset")).text();
      expect(plain).not.toMatch(/<setup-recovery-reset|class="row"/);
      expect(await (await app.request("/recovery-ui/assets/setup.js")).text()).toBe("export {}");
    } finally {
      socket.destroy();
    }
    expect((await confirmReset(serveRecovery.mock.calls[0]![0])).status).toBe(202);
    expect(exit).toHaveBeenCalledWith(0);
    expect((await readRecoveryState(stateDir)).level).toBe("normal");
    expect(await readReplacedResetMarker(stateDir)).toEqual({ phase: "wiping", setAside: false });
    await start();
    const response = await fetch(
      "https://127.0.0.1:" + httpPort() + "/setup-api/status",
      transport.via,
    );
    expect(await response.json()).toMatchObject({
      provisioned: false,
      environment: "preproduction",
    });
    expect(await readFile(tls.certFile)).toEqual(leaf);
    expect(await readFile(join(saved, "copy"), "utf8")).toBe("kept");
  } finally {
    await transport.close();
    await server?.close();
  }
});

it.each(["demo", "prepare"])(
  "offers the reset on a %s box made by a real first setup",
  async (mode) => {
    await using dir = await mkdtempDisposable(join(tmpdir(), "reset-setup-"));
    const root = await realpath(dir.path);
    const stateDir = join(root, "state"),
      venueDir = join(root, "venue"),
      migrations = join(root, "migrations");
    await mkdir(stateDir);
    await copyMigrationsRoot(migrations);
    const baseEnv = {
      WAITRON_ENV: "dev",
      WAITRON_HTTP_HOST: "127.0.0.1",
      WAITRON_HTTP_PORT: "3000",
      WAITRON_HTTP_LANDING_PORT: "0",
      WAITRON_STATE_DIR: stateDir,
      WAITRON_VENUE_DIR: venueDir,
      WAITRON_MIGRATIONS_DIR: migrations,
    };
    const restart = vi.fn();
    const setup = await startServer(await loadBoxEnv(baseEnv, stateDir), baseEnv, { restart });
    try {
      const transport = httpsVia(await readFile(join(stateDir, "tls/ca.crt")));
      try {
        const response = await fetch(`https://127.0.0.1:${httpPort()}/setup-api/provision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode, venue: provisionVenueBody("60000010W") }),
          ...transport.via,
        });
        expect(response.status, await response.text()).toBe(200);
        await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
      } finally {
        await transport.close();
      }
    } finally {
      await setup.close();
    }
    await (await startServer(await loadBoxEnv(baseEnv, stateDir), baseEnv)).close();
    await writeRecoveryState(stateDir, {
      ...FRESH,
      level: "recovery",
      failures: 3,
      lastErrorCode: "server.internal",
    });
    expect(
      await recoveryResetStatus({ roots: { stateDir, venueDir }, baseEnv, onFinished: vi.fn() }),
    ).toBe("available");
  },
);
