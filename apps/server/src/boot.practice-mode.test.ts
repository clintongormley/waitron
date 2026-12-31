import { AppError } from "@waitron/shared";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadKeyRing } from "@waitron/credentials";
import { readSettings, saveSettings, stampDeployment, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { PAYMENTS_SETTINGS, listBackupPayments } from "@waitron/payments";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as cloudClient from "./cloud-client.js";
import * as onlinePayment from "./online-payment.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { provisionBillVenue, tabWith, type BillVenue } from "./testing/bill-venue.js";
import {
  TRADING_BOOT_KEY_ENV,
  copyMigrationsRoot,
  tradingBootEnv,
} from "./testing/boot-trading-fixture.js";
import {
  ephemeralServerFixture,
  withTradingBootServer,
} from "./testing/ephemeral-server-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { connectSumUp, standInForSumUp } from "./testing/sumup-stand-in.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import * as tillApi from "./till-api.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const CLOUD = {
  WAITRON_CLOUD_ORIGIN: "https://cloud.example.test",
  WAITRON_DEMO_CLOUD_SIGN_IN: "enabled",
  WAITRON_MANAGEMENT_RP_ID: "dashboard.example.com",
  WAITRON_MANAGEMENT_ORIGIN: "https://dashboard.example.com",
};

it.each(["demo", "prepare"] as const)(
  "a box whose settings file names no mode starts in the %s its database records",
  async (practice) => {
    const venue = await setupVenue(suite.db);
    await stampDeployment(suite.db, "preproduction", practice);
    const connect = vi.spyOn(cloudClient, "createCloudConnection");
    try {
      await withTradingBootServer(
        {
          db: suite.db,
          nodeId: venue.cfg.nodeId,
          scratchPrefix: "waitron-boot-practice-",
          start: (env) => startServer({ ...env, ...CLOUD }),
          httpPort,
        },
        async (base) => {
          const read = await fetch(`${base}/management-api/locales`);
          expect(await read.json()).toMatchObject({ onboardingIntent: practice });
          const signIn = connect.mock.calls[0]![0].signIn;
          expect({ demo: signIn?.demo, prepare: signIn?.prepare }).toEqual({
            demo: practice === "demo",
            prepare: practice === "prepare",
          });
          expect((await fetch(`${base}/setup-api/cloud/result`)).status).toBe(200);
        },
      );
    } finally {
      connect.mockRestore();
    }
  },
);

it("a box that knows no mode does not tell a caller who is not signed in whether it reached Cloud", async () => {
  const venue = await setupVenue(suite.db);
  await stampDeployment(suite.db, "preproduction");
  await withTradingBootServer(
    {
      db: suite.db,
      nodeId: venue.cfg.nodeId,
      scratchPrefix: "waitron-boot-practice-",
      start: (env) => startServer({ ...env, ...CLOUD }),
      httpPort,
    },
    async (base) => {
      expect((await fetch(`${base}/setup-api/cloud/result`)).status).toBe(404);
    },
  );
});

it("a box whose settings file and database name different modes refuses to start", async () => {
  const venue = await setupVenue(suite.db);
  await stampDeployment(suite.db, "preproduction", "prepare");
  await expect(
    withTradingBootServer(
      {
        db: suite.db,
        nodeId: venue.cfg.nodeId,
        scratchPrefix: "waitron-boot-practice-",
        start: (env) => startServer({ ...env, WAITRON_ONBOARDING_INTENT: "demo" }),
        httpPort,
      },
      async () => {},
    ),
  ).rejects.toMatchObject({
    code: "server.config_invalid",
    params: { variable: "WAITRON_ONBOARDING_INTENT", reason: "intent_database_mismatch" },
  });
});

it("a box that is not set up takes no mode from a Demo setup that failed half way", async () => {
  await stampDeployment(suite.db, "preproduction", "demo");
  const connect = vi.spyOn(cloudClient, "createCloudConnection");
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-practice-"));
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const migrationsRoot = join(scratch, "migrations");
    await copyMigrationsRoot(migrationsRoot);
    const [port] = await freePorts(1);
    const env: Record<string, string> = {
      ...tradingBootEnv(suite.db, scratch, "", migrationsRoot),
      ...CLOUD,
      WAITRON_HTTP_PORT: String(port),
    };
    delete env.WAITRON_NODE_ID;
    server = await startServer(env);
    expect(connect.mock.calls[0]![0].signIn).toMatchObject({ demo: false, prepare: false });
  } finally {
    await server?.close();
    connect.mockRestore();
    await rm(scratch, { recursive: true, force: true });
  }
});

const MARK = "DOCUMENTO DE PRUEBA";
const LIVE = { WAITRON_ENV: "dev", WAITRON_ONBOARDING_INTENT: "live" };

describe("a box with a real SumUp account connected", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Runs the box with `env` in place of a settings file, and answers what its start logged. */
  async function onBox(
    venue: BillVenue,
    env: Record<string, string>,
    use: (ask: Awaited<ReturnType<typeof asker>>) => Promise<void>,
  ): Promise<string[]> {
    const logged: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(((
      chunk: string | Uint8Array,
    ) => {
      logged.push(String(chunk));
      return write(chunk);
    }) as typeof process.stdout.write);
    try {
      await withTradingBootServer(
        {
          db: suite.db,
          nodeId: venue.cfg.nodeId,
          scratchPrefix: "waitron-boot-practice-",
          start: (base) =>
            startServer({ ...base, ...env }, undefined, { boxHost: synchronisedBoxHost() }),
          httpPort,
        },
        async (base) => use(await asker(venue, base, env.WAITRON_ONBOARDING_INTENT)),
      );
    } finally {
      stdout.mockRestore();
    }
    return logged.filter((line) => line.includes("server.mode_unknown"));
  }

  async function asker(venue: BillVenue, base: string, mode: string | undefined) {
    const headers = {
      "content-type": "application/json",
      cookie: venue.cookie,
      ...(mode === undefined ? {} : { "x-waitron-venue-mode": mode }),
    };
    const post = async (path: string, body: object) => {
      const answer = await fetch(base + path, {
        method: "POST",
        headers,
        body: JSON.stringify(await observedPaymentBody(suite.db, path, body)),
      });
      return { status: answer.status, json: (await answer.json()) as Record<string, unknown> };
    };
    return {
      base,
      post,
      pay: (billId: string, amount: string, how: object) =>
        post(`/api/working-orders/${billId}/payments`, {
          submissionId: randomUUID(),
          kind: "contribution",
          amount,
          applied: amount,
          tip: "0.00",
          ...how,
        }),
      receipt: async (billId: string) => {
        const answer = await fetch(`${base}/api/sales/${billId}?receiptPreview=1`, { headers });
        const { receiptPreview } = (await answer.json()) as { receiptPreview: unknown };
        return JSON.stringify(receiptPreview);
      },
    };
  }

  it("takes cash in Prepare after Cloud refuses the setup connection", async () => {
    const venue = await provisionBillVenue(suite.db);
    await stampDeployment(suite.db, "preproduction", "prepare");
    const bill = await tabWith(venue, "Steak");
    const create = cloudClient.createCloudConnection;
    const refresh = vi
      .fn()
      .mockRejectedValue(
        new AppError("cloud.binding_conflict", {}, { reason: "transfer_pending" }),
      );
    vi.spyOn(cloudClient, "createCloudConnection").mockImplementation((options) => ({
      ...create(options),
      refresh,
    }));
    await onBox(venue, { ...CLOUD, WAITRON_ONBOARDING_INTENT: "prepare" }, async ({ pay }) => {
      await expect.poll(() => refresh.mock.calls.length).toBeGreaterThan(0);
      const paid = await pay(bill, "25.00", { method: "cash", tendered: "25.00" });
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    });
  });

  it.each([LIVE, { WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled" }])(
    "keeps a waiting sale in the real report with %j",
    async (settings) => {
      const venue = await provisionBillVenue(suite.db);
      const bill = await tabWith(venue, "Steak");
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId: venue.adminId }),
      );
      await onBox(venue, settings, async ({ base, pay }) => {
        const paid = await pay(bill, "25.00", { method: "cash", tendered: "25.00" });
        expect(paid.status, JSON.stringify(paid.json)).toBe(200);
        const response = await fetch(base + "/management-api/fiscal-filing", {
          headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
        });
        const report = await response.json();
        expect(report).not.toHaveProperty("practice");
        expect(report).toMatchObject({ progress: { counts: { pendiente: 1, aceptado: 0 } } });
      });
    },
  );

  it.each([
    ["is live", LIVE],
    ["does not know its mode", {}],
  ])(
    "records a card staff took on another machine as paid into that account when the box %s",
    async (_, env) => {
      const venue = await provisionBillVenue(suite.db);
      await stampDeployment(suite.db, "preproduction");
      await connectSumUp(suite.db, loadKeyRing(TRADING_BOOT_KEY_ENV));
      const machine = { id: "patio", name: "Patio", paysInto: "connected_account" } as const;
      await withTransaction(suite.db, async (tx) => {
        const { doc, revision } = await readSettings(tx, PAYMENTS_SETTINGS);
        await saveSettings(tx, PAYMENTS_SETTINGS, {
          doc: { ...doc, otherCardMachines: [machine] },
          expectedRevision: revision,
          personId: null,
        });
      });
      const sumup = standInForSumUp();
      const bill = await tabWith(venue, "Steak");
      await onBox(venue, env, async ({ pay }) => {
        const paid = await pay(bill, "25.00", {
          method: "card",
          entry: "manual",
          otherCardMachineId: machine.id,
          externalRef: "PATIO-123",
        });
        expect(paid.status, JSON.stringify(paid.json)).toBe(200);
        expect(paid.json.payment).toMatchObject({ externalProvider: "connected_account" });
      });
      const reconciled = await listBackupPayments(suite.db, {
        from: new Date("2020-01-01"),
        to: new Date("2100-01-01"),
      });
      expect(reconciled.map(({ externalRef }) => externalRef)).toEqual(["PATIO-123"]);
      expect(sumup.checkouts()).toEqual([]);
    },
    60_000,
  );

  const READER = { method: "card", entry: "reader" };

  it("charges a card when live; once its mode is unknown, charges none, marks receipts as practice, and still refunds that card", async () => {
    const venue = await provisionBillVenue(suite.db);
    await stampDeployment(suite.db, "preproduction");
    await connectSumUp(suite.db, loadKeyRing(TRADING_BOOT_KEY_ENV));
    const [paid, refunded, unknown] = [
      await tabWith(venue, "Steak"),
      await tabWith(venue, "Steak"),
      await tabWith(venue, "Steak"),
    ];
    const sumup = standInForSumUp();
    const routes = vi.spyOn(onlinePayment, "guestPaymentRoutes");
    const till = vi.spyOn(tillApi, "mountTillApi");
    let paymentId = "";

    const liveWarnings = await onBox(venue, LIVE, async ({ pay, receipt }) => {
      const charged = await pay(paid, "25.00", READER);
      expect(charged.status, JSON.stringify(charged.json)).toBe(200);
      expect(await receipt(paid)).toContain("ribeye");
      expect(await receipt(paid)).not.toContain(MARK);
      const part = await pay(refunded, "20.00", READER);
      expect(part.status, JSON.stringify(part.json)).toBe(200);
      paymentId = (part.json.payment as { id: string }).id;
    });
    expect(sumup.checkouts()).toHaveLength(2);
    expect(liveWarnings).toEqual([]);
    expect(routes.mock.lastCall![0].paymentsEnabled).toBe(true);
    expect(till.mock.lastCall![1].takesOnlinePayments).toBe(true);

    const warnings = await onBox(venue, {}, async ({ post, pay, receipt }) => {
      expect(await pay(unknown, "25.00", READER)).toMatchObject({
        status: 409,
        json: { error: { code: "module.disabled", params: { module: "payments" } } },
      });
      expect(sumup.checkouts()).toHaveLength(2);
      const cash = await pay(unknown, "25.00", { method: "cash", tendered: "25.00" });
      expect(cash.status, JSON.stringify(cash.json)).toBe(200);
      expect(await receipt(unknown)).toContain(MARK);
      const back = await post(`/api/working-orders/${refunded}/payments/${paymentId}/refunds`, {
        submissionId: randomUUID(),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Customer overpaid",
        override: { personId: venue.adminId, pin: "1234" },
      });
      expect(back.status, JSON.stringify(back.json)).toBe(200);
      expect(back.json.refund).toMatchObject({ state: "completed" });
    });
    expect(sumup.refunds()).toHaveLength(1);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"warn"');
    expect(routes.mock.lastCall![0].paymentsEnabled).toBe(false);
    expect(till.mock.lastCall![1].takesOnlinePayments).toBe(false);
  }, 60_000);
});
