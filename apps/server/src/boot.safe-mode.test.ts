import { eq } from "drizzle-orm";
import { endSafeMode } from "./safe-mode.js";
import { zonePaymentVenue } from "./testing/zone-payment-venue.js";
import { takeReaderBillPayment } from "./bill-reader-payment.js";
import { refundPayment } from "./bill-refunds.js";
import { loadKeyRing } from "@waitron/credentials";
import { refunds, menus, withTransaction, saveCloudVenueId } from "@waitron/db";
import { seedNode } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { drain } from "@waitron/fiscal-verifactu";
import { expectRepeatedSales } from "@waitron/fiscal-verifactu/test/repeated-sales.js";
import { openFreshManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { randomUUID } from "node:crypto";
import { mkdtempDisposable, readFile, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { dirname, join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { signDocumentBody, type NodeStanding } from "@waitron/membership";
import { readHandoverRestriction } from "@waitron/node-db";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { establishNodeIdentity, readNodeIdentityKey } from "./node-identity.js";
import { TRADING_BOOT_KEY_ENV } from "./testing/boot-trading-fixture.js";
import { TEST_PRODUCER } from "./testing/test-producer.js";
import { decodeConfigurationBundle } from "./configuration-transfer.js";
import { BOOKINGS_CUSTOMERS } from "@waitron/bookings";
import { afterFailure, readRecoveryState } from "./recovery-state.js";
import * as alerts from "./alert-sources.js";
import * as menuAlerts from "./customer-menu-alert.js";
import * as copies from "./customer-copy-api.js";
import * as cloud from "./cloud-client.js";
import * as menu from "./customer-menu-public-view.js";
import { ALL_MODULES } from "./modules.js";
import { provisionBillVenue } from "./testing/bill-venue.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { seedSessionDevice } from "./testing/session-device.js";
import { setupVenue } from "./testing/venue-fixtures.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it.each([true, false, "damaged"] as const)(
  "safe mode belongs to this box (%s) and leaves saved modules on",
  async (saved) => {
    using backups = vi.spyOn(alerts, "backupAlertSource");
    using online = vi.spyOn(menuAlerts, "createCustomerMenuAlert");
    using copy = vi.spyOn(copies, "mountCustomerCopyApi");
    const own = saved === true;
    const { cfg } = await setupVenue(suite.db);
    const { token } = await openFreshManagementSession(suite.db, "admin");
    const cookie = await deviceCookieForTest(suite.db, await seedSessionDevice(suite.db));
    const marker = JSON.stringify({
      nodeId: own ? cfg.nodeId : randomUUID(),
      startedAt: new Date().toISOString(),
    });
    const restart = vi.fn();
    let file: string;
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId: cfg.nodeId,
        scratchPrefix: "boot-safe-mode-",
        httpPort,
        start: async (env) => {
          env.WAITRON_ONBOARDING_INTENT = "prepare";
          file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
          await writeFile(file, saved === "damaged" ? "{" : marker);
          return startServer(env, env, { restart });
        },
      },
      async (base) => {
        expect.soft(backups.mock.calls[0]?.[0].safeMode).toBe(own);
        expect.soft(online.mock.calls[0]?.[0].safeMode).toBe(own);
        expect(copy.mock.calls[0]?.[1].customerBookings).toBe(BOOKINGS_CUSTOMERS);
        const session = await fetch(base + "/management-api/session/me", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect(session.status).toBe(200);
        const me = (await session.json()) as { safeMode?: boolean; stoppedModules?: string[] };
        expect(me.safeMode).toBe(own || undefined);
        expect.soft(me.stoppedModules?.sort()).toEqual(own ? ["bookings", "payments"] : undefined);
        const equipment = await fetch(base + "/api/device/equipment", { headers: { cookie } });
        expect(equipment.status).toBe(200);
        const { notices } = (await equipment.json()) as { notices: { code: string }[] };
        expect(notices.filter((n) => n.code === "box.safe_mode")).toEqual(
          own
            ? [
                {
                  owner: "box-mode",
                  key: "box.safe_mode",
                  code: "box.safe_mode",
                  severity: "warning",
                  params: { parts: "payments,bookings,orders,cloud" },
                },
              ]
            : [],
        );
        const response = await fetch(base + "/management-api/modules", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect(response.status).toBe(200);
        const rows = await response.json();
        expect
          .soft(rows)
          .toContainEqual(expect.objectContaining({ category: "card-provider", enabled: true }));
        expect
          .soft(rows)
          .toEqual(
            expect.arrayContaining(
              ["bookings", "payments"].map((id) =>
                expect.objectContaining({ id, enabled: true, applied: !own }),
              ),
            ),
          );
        const bookings = await fetch(base + "/management-api/bookings?date=2026-12-29", {
          headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
        });
        expect.soft(bookings.status).toBe(own ? 404 : 200);
        const end = (session: string) =>
          fetch(base + "/api/box/end-safe-mode", {
            method: "POST",
            headers: {
              cookie: MANAGEMENT_COOKIE + "=" + session,
              origin: base,
              "content-type": "application/json",
            },
            body: JSON.stringify({ turnOn: ["payments", "bookings", "orders", "cloud"] }),
          });
        if (own) {
          const passphrase = "a strong passphrase";
          const exported = await fetch(base + "/management-api/configuration-export", {
            method: "POST",
            headers: {
              cookie: MANAGEMENT_COOKIE + "=" + token,
              origin: base,
              "content-type": "application/json",
            },
            body: JSON.stringify({ passphrase }),
          });
          expect(exported.status).toBe(200);
          const bundle = decodeConfigurationBundle(
            new Uint8Array(await exported.arrayBuffer()),
            passphrase,
          );
          expect(Object.keys(bundle.modules)).toEqual(
            expect.arrayContaining(["bookings", "payments"]),
          );
          const manager = await openFreshManagementSession(suite.db, "manager");
          expect((await end(manager.token)).status).toBe(403);
          expect(await readFile(file, "utf8")).toBe(marker);
          expect(restart).not.toHaveBeenCalled();
          expect((await readRecoveryState(dirname(file))).triedAgain).toBeUndefined();
          expect((await end(token)).status).toBe(202);
          const failure = afterFailure(
            await readRecoveryState(dirname(file)),
            "unknown",
            new Date(),
          );
          expect(failure.level).toBe("normal");
          expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({
            nodeId: cfg.nodeId,
            next: [],
          });
          expect(failure.triedSafeMode).toBeUndefined();
          expect(restart).toHaveBeenCalledExactlyOnceWith("restart");
        } else {
          expect((await end(token)).status).toBe(404);
          expect(restart).not.toHaveBeenCalled();
        }
        if (!own) await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
      },
    );
  },
);

it("keeps orders and Cloud off when only readers and bookings resume before registration", async () => {
  const {
    cfg: { nodeId },
  } = await setupVenue(suite.db);
  await using state = await mkdtempDisposable(join(tmpdir(), "safe-parts-"));
  const file = join(state.path, "safe-mode.json");
  await writeFile(file, JSON.stringify({ nodeId }));
  await endSafeMode(state.path, ["payments", "bookings"], suite.db);
  expect(JSON.parse(await readFile(file, "utf8")).next).toEqual(["orders", "cloud"]);
});

it("rejects unknown or empty choices and includes Cloud when restarting for online orders", async () => {
  const {
    cfg: { nodeId },
  } = await setupVenue(suite.db);
  const { token } = await openFreshManagementSession(suite.db, "admin");
  await withTransaction(suite.db, (tx) =>
    saveCloudVenueId(tx, "0193b4cc-984a-7f73-8cab-b5373af6720f"),
  );
  const restart = vi.fn();
  let file: string;
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId,
      scratchPrefix: "boot-choice-",
      httpPort,
      start: async (env) => {
        file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
        await writeFile(file, JSON.stringify({ nodeId }));
        return startServer(env, env, { restart });
      },
    },
    async (base) => {
      const session = async () =>
        (
          (await (
            await fetch(base + "/management-api/session/me", {
              headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
            })
          ).json()) as { safeModeParts: string[] }
        ).safeModeParts;
      expect(await session()).toEqual(["payments", "bookings", "orders", "cloud"]);
      const [lunch] = await suite.db
        .select({ id: menus.id })
        .from(menus)
        .where(eq(menus.active, true))
        .limit(1);
      await suite.db
        .update(menus)
        .set({ onlineEnabled: true, onlineAddress: "lunch" })
        .where(eq(menus.id, lunch!.id));
      expect(await session()).toEqual(["payments", "bookings", "orders", "cloud"]);
      const choose = (turnOn?: string[]) =>
        fetch(base + "/api/box/end-safe-mode", {
          method: "POST",
          headers: {
            cookie: MANAGEMENT_COOKIE + "=" + token,
            origin: base,
            "content-type": "application/json",
          },
          body: JSON.stringify({ turnOn }),
        });
      expect.soft((await choose()).status).toBe(400);
      expect((await choose([])).status).toBe(400);
      expect((await choose(["other"])).status).toBe(400);
      expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ nodeId });
      expect(restart).not.toHaveBeenCalled();
      expect((await choose(["orders"])).status).toBe(202);
      expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({
        nodeId,
        next: ["payments", "bookings"],
      });
      expect(restart).toHaveBeenCalledExactlyOnceWith("restart");
    },
  );
});

it.each([
  ["readers", ["bookings", "orders", "cloud"]],
  ["Cloud without orders", ["payments", "bookings", "orders"]],
  ["orders without readers", ["payments"]],
] as const)("starts %s while the remaining parts stay off", async (_, off) => {
  using backups = vi.spyOn(alerts, "backupAlertSource");
  using online = vi.spyOn(menuAlerts, "createCustomerMenuAlert");
  using view = vi.spyOn(menu, "createPublicMenuView");
  const {
    cfg: { nodeId },
  } = await setupVenue(suite.db);
  const { token } = await openFreshManagementSession(suite.db, "admin");
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId,
      scratchPrefix: "boot-parts-",
      httpPort,
      start: async (env) => {
        env.WAITRON_CLOUD_ORIGIN = "https://cloud.example.test";
        env.WAITRON_CUSTOMER_MENU_APP_DIR = env.WAITRON_STATE_DIR!;
        env.WAITRON_CUSTOMER_MENU_SOCKET = join(env.WAITRON_STATE_DIR!, "customer.sock");
        await writeFile(
          join(env.WAITRON_STATE_DIR!, "safe-mode.json"),
          JSON.stringify({ nodeId, off }),
        );
        return startServer(env, env);
      },
    },
    async (base) => {
      const held = new Set<string>(off);
      expect.soft(view).toHaveBeenCalledTimes(held.has("orders") ? 0 : 1);
      const response = await fetch(base + "/management-api/modules", {
        headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
      });
      const rows = await response.json();
      for (const id of ["payments", "bookings"])
        expect
          .soft(rows)
          .toContainEqual(expect.objectContaining({ id, enabled: true, applied: !held.has(id) }));
      expect.soft(backups.mock.calls[0]?.[0].safeMode).toBe(held.has("cloud"));
      expect.soft(online.mock.calls[0]?.[0].safeMode).toBe(held.has("orders"));
    },
  );
});

it("keeps one cash sale series and chain through startup faults in ordering, bookings and Cloud", async () => {
  const db = suite.db;
  const {
    cfg: { nodeId },
    cookie,
    offerFor,
  } = await provisionBillVenue(db, { printReceipts: true });
  const sell = async (base: string, safe: boolean) => {
    const equipment = await fetch(base + "/api/device/equipment", { headers: { cookie } });
    expect(equipment.status).toBe(200);
    const { notices } = (await equipment.json()) as { notices: { code: string }[] };
    expect(notices.some((n) => n.code === "box.safe_mode")).toBe(safe);
    const id = randomUUID();
    const response = await fetch(base + "/api/working-orders/" + id + "/payments", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        basket: { lines: [{ menuItemId: offerFor("Small beer"), quantity: "1" }] },
      }),
    });
    expect(response.status, await response.text()).toBe(200);
  };
  await withTradingBootServer(
    {
      db,
      nodeId,
      scratchPrefix: "safe-sales-",
      httpPort,
      start: async (env) => {
        const file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
        const boot = () => startServer(env, env, { boxHost: synchronisedBoxHost() });
        const sellOnce = async (server: Awaited<ReturnType<typeof boot>>, safe: boolean) => {
          try {
            await sell("http://127.0.0.1:" + httpPort(), safe);
          } finally {
            await server.close();
          }
        };
        await sellOnce(await boot(), false);
        const bookings = ALL_MODULES.find((m) => m.name === "bookings")!.routes!;
        const fail = (part: string) => () => {
          throw new Error(part);
        };
        const broken = {
          ...env,
          WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
          WAITRON_CUSTOMER_MENU_APP_DIR: env.WAITRON_STATE_DIR!,
          WAITRON_CUSTOMER_MENU_SOCKET: join(env.WAITRON_STATE_DIR!, "customer.sock"),
        };
        const restart = () => startServer(broken, broken, { boxHost: synchronisedBoxHost() });
        {
          using orders = vi.spyOn(menu, "createPublicMenuView");
          using routes = vi.spyOn(bookings, "mount");
          using connection = vi.spyOn(cloud, "createCloudConnection");
          orders.mockImplementation(fail("ordering"));
          await expect(restart()).rejects.toThrow("ordering");
          routes.mockImplementation(fail("bookings"));
          await expect(restart()).rejects.toThrow("bookings");
          connection.mockImplementation(fail("Cloud"));
          await expect(restart()).rejects.toThrow("Cloud");
          await writeFile(file, JSON.stringify({ nodeId }));
          await sellOnce(await restart(), true);
          await sellOnce(await restart(), true);
        }
        await unlink(file);
        return boot();
      },
    },
    (base) => sell(base, false),
  );
  expectRepeatedSales(db, 4);
  const now = new Date();
  const client = createFakeAeat({ serverNow: now }).client();
  const result = await drain(
    { db, environment: "preproduction", resolveClient: async () => client, skipRetryMs: 300_000 },
    now,
  );
  expect(result.recordsAccepted).toBe(4);
}, 60_000);

it.each([false, true])("last module disabled, Cloud registered: %s", async (registered) => {
  const {
    cfg: { nodeId },
  } = await setupVenue(suite.db);
  const { token } = await openFreshManagementSession(suite.db, "admin");
  const cookie = await deviceCookieForTest(suite.db, await seedSessionDevice(suite.db));
  if (registered)
    await withTransaction(suite.db, (tx) =>
      saveCloudVenueId(tx, "0193b4cc-984a-7f73-8cab-b5373af6720f"),
    );
  let file: string;
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId,
      scratchPrefix: "boot-last-",
      httpPort,
      start: async (env) => {
        file = join(env.WAITRON_STATE_DIR!, "safe-mode.json");
        await writeFile(
          file,
          JSON.stringify({
            nodeId,
            off: registered ? ["bookings", "orders"] : ["bookings"],
            failed: ["bookings", "orders", "cloud"],
            stopped: true,
          }),
        );
        return startServer(env, env);
      },
    },
    async (base) => {
      const headers = { cookie: MANAGEMENT_COOKIE + "=" + token, origin: base };
      const session = async () =>
        (await fetch(base + "/management-api/session/me", { headers })).json();
      const notices = async () => {
        const equipment = await fetch(base + "/api/device/equipment", { headers: { cookie } });
        const { notices } = (await equipment.json()) as { notices: { code: string }[] };
        return notices.filter((n) => n.code === "box.safe_mode");
      };
      expect.soft(await session()).toMatchObject({
        safeMode: true,
        safeModeParts: registered ? ["bookings", "orders"] : ["bookings"],
        safeModeFailure: {
          parts: registered ? ["bookings", "orders"] : ["bookings"],
          stopped: true,
        },
        stoppedModules: ["bookings"],
      });
      expect
        .soft(await notices())
        .toMatchObject([{ params: { parts: registered ? "bookings,orders" : "bookings" } }]);
      const rows = (await (await fetch(base + "/management-api/modules", { headers })).json()) as {
        id: string;
        revision: number;
      }[];
      const changed = await fetch(base + "/management-api/modules/bookings/state", {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          enabled: false,
          revision: rows.find((row) => row.id === "bookings")!.revision,
        }),
      });
      expect(changed.status, await changed.text()).toBe(200);
      if (registered) {
        expect.soft(await session()).toMatchObject({ safeModeParts: ["orders"] });
        expect.soft(await notices()).toMatchObject([{ params: { parts: "orders" } }]);
        expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({
          off: ["bookings", "orders"],
        });
        return;
      }
      await expect.soft(readFile(file, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
      const me = await session();
      expect.soft(me).not.toHaveProperty("safeMode");
      expect.soft(me).not.toHaveProperty("stoppedModules");
      expect.soft(await notices()).toEqual([]);
    },
  );
});

it("finishes a pending refund once with readers held off", async () => {
  const db = suite.db;
  const v = await zonePaymentVenue(db);
  const { nodeId } = v.cfg;
  const id = await v.bill();
  const { payment } = await takeReaderBillPayment(
    v.deps,
    v.cfg,
    id,
    await v.request(id, "card", "12.10"),
    v.operator,
  );
  v.card.scriptNextRefund({ made: "completed", answer: "throw" });
  const { refund } = await refundPayment(
    v.deps,
    v.cfg,
    id,
    payment.id,
    {
      submissionId: randomUUID(),
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Goodwill",
    },
    v.operator,
  );
  expect(refund.state).toBe("pending");
  await withTradingBootServer(
    {
      db,
      nodeId,
      scratchPrefix: "boot-refund-",
      httpPort,
      start: async (env) => {
        await writeFile(
          join(env.WAITRON_STATE_DIR!, "safe-mode.json"),
          JSON.stringify({ nodeId, off: ["payments"] }),
        );
        return startServer(env, env, {
          boxHost: synchronisedBoxHost(),
          cardPool: () => ({ get: async () => v.card, evict: () => {} }),
        });
      },
    },
    async () => {
      await vi.waitFor(
        async () => {
          expect(
            await db.select().from(refunds).where(eq(refunds.id, refund.id)).get(),
          ).toMatchObject({
            state: "completed",
            appliedAmount: 100,
          });
        },
        { timeout: 3000 },
      );
    },
  );
  expect(v.card.refundCalls).toHaveLength(1);
});

it.each(["running", "safe mode"])(
  "a live main box stops selling on its spare's list from Cloud (%s)",
  async (mode) => {
    const {
      cfg: { nodeId },
    } = await setupVenue(suite.db);
    const ring = loadKeyRing(TRADING_BOOT_KEY_ENV);
    const own = { db: suite.db, node: suite.node, ring, nodeId };
    const spare = await seedNode(suite.db);
    for (const id of [nodeId, spare])
      await establishNodeIdentity({ ...own, ownerDb: suite.db }, id);
    const list = async (term: number, signer: string, standings: NodeStanding[]) => {
      const body = {
        term,
        nodes: [nodeId, spare].map((id, i) => ({
          nodeId: id,
          contactUrl: `https://box-${i}.example`,
          standing: standings[i]!,
        })),
      };
      const key = await readNodeIdentityKey(suite.node, ring, signer);
      const signature = signDocumentBody(body, key);
      return { body, signerNodeId: signer, signature, endorsements: [] };
    };
    for (const [name, value] of Object.entries(TEST_PRODUCER)) vi.stubEnv(name, value);
    onTestFinished(() => void vi.unstubAllEnvs());
    const connected = await installationFixture(undefined, {
      environment: "production",
      startupRenewal: true,
    });
    onTestFinished(connected.close);
    await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, connected.venueId));
    const taken = await list(2, spare, ["sell-only", "serving-primary"]);
    connected.revoke(Buffer.from(JSON.stringify(taken)).toString("base64url"));
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    connected.delay(() => held);
    const origin = vi.spyOn(cloud, "loadCloudOrigin").mockReturnValue(connected.options.origin);
    onTestFinished(() => origin.mockRestore());
    const restart = vi.fn();
    await withTradingBootServer(
      {
        db: suite.db,
        nodeId,
        scratchPrefix: "boot-cloud-takeover-",
        httpPort,
        start: async (env) => {
          const vars = {
            ...env,
            WAITRON_STATE_DIR: connected.stateDir,
            WAITRON_ENV: "production",
            WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
            WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
            WAITRON_CLOUD_ORIGIN: connected.options.origin,
          };
          if (mode === "safe mode")
            await writeFile(join(connected.stateDir, "safe-mode.json"), JSON.stringify({ nodeId }));
          return startServer(vars, vars, { restart, boxHost: synchronisedBoxHost() });
        },
      },
      async (base) => {
        try {
          expect(await (await fetch(base + "/api/node")).json()).toMatchObject({
            acceptingSales: true,
          });
          const sent = await fetch(base + "/api/node/membership", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              document: await list(1, nodeId, ["serving-primary", "serving-secondary"]),
            }),
          });
          expect(await sent.json()).toEqual({ accepted: true });
        } finally {
          answer();
        }
        await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1), { timeout: 5000 });
        expect(await readHandoverRestriction(suite.node, nodeId)).toMatchObject({
          kind: "superseded",
          successorNodeId: spare,
          membershipTerm: 2,
        });
      },
    );
  },
);
