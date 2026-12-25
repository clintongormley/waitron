import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { AppError } from "@waitron/shared";
import { expect, it, vi } from "vitest";
import { cloudFixture } from "../test/cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import {
  mountSetupCloudSignIn,
  saveSetupTrading,
  type SetupCloudSignIn,
} from "./setup-cloud-sign-in.js";
import type { TradingConfig } from "./trading-config.js";

const passwordHash = "scrypt$" + "0".repeat(32) + "$" + "0".repeat(64);
const admin = {
  displayName: "Sam",
  firstNames: null,
  lastNames: null,
  email: "admin@example.test",
  passwordHash,
  pinHash: passwordHash,
};
const binding = { kind: "setup", tab: randomUUID(), session: randomUUID() } as const;
const live: TradingConfig = {
  nodeId: randomUUID(),
  environment: "production",
  onboardingIntent: "live",
};

async function unusedKeyFixture() {
  const f = await cloudFixture(undefined, "test", async (_values, _saved, _req, res) => {
    res.writeHead(400);
    res.end('{"error":"pairing_unavailable"}');
  });
  const connection = createCloudConnection({
    ...f.options,
    signIn: {
      callback: "https://box.test/cloud/pairing/callback",
      setup: true,
      readProfile: async () => {
        throw new Error("no venue yet");
      },
    },
  });
  const log = vi.fn();
  return {
    ...f,
    log,
    connection,
    key: () => readFile(join(f.stateDir, "cloud/connection.json"), "utf8"),
    save: async (cfg: TradingConfig) => {
      await saveSetupTrading({ origin: "https://box.test", connection }, f.stateDir, cfg, log);
      return readFile(join(f.stateDir, "trading.env"), "utf8");
    },
  };
}

it("discards an unused key for a Live box or a spare, and keeps it for Prepare, Demo and development Live", async () => {
  const f = await unusedKeyFixture();
  const preproduction = { nodeId: live.nodeId, environment: "preproduction" } as const;
  const start = () =>
    f.connection.startSignIn(
      binding,
      async () => {},
      () => admin,
    );
  try {
    await expect(start()).rejects.toMatchObject({ code: "cloud.request_unavailable" });
    const key = await f.key();
    for (const kept of [
      { ...preproduction, onboardingIntent: "prepare" },
      { ...preproduction, onboardingIntent: "demo" },
      { ...preproduction, onboardingIntent: "live", developmentMode: true },
    ] as const) {
      expect(await f.save(kept)).toContain(`WAITRON_ONBOARDING_INTENT=${kept.onboardingIntent}`);
      expect(await f.key()).toBe(key);
    }
    for (const discarded of [live, preproduction]) {
      await expect(start()).rejects.toMatchObject({ code: "cloud.request_unavailable" });
      await f.key();
      await f.save(discarded);
      await expect(f.key()).rejects.toMatchObject({ code: "ENOENT" });
    }
    expect(f.log).not.toHaveBeenCalled();
  } finally {
    await f.close();
  }
});

it("saves a Live box when the unused key cannot be deleted", async () => {
  const f = await unusedKeyFixture();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const starting = f.connection.startSignIn(
    binding,
    () => held,
    () => admin,
  );
  try {
    expect(await f.save(live)).toContain("WAITRON_ONBOARDING_INTENT=live");
    expect(f.log).toHaveBeenCalledExactlyOnceWith("warn", "setup.cloud_admin_clear_failed", {
      errorCode: "cloud.busy",
    });
  } finally {
    release();
    await starting.catch(() => {});
    await f.close();
  }
});

function signInRoutes(connection: Partial<SetupCloudSignIn["connection"]>) {
  const origin = "https://box.test";
  const log = vi.fn();
  const app = new Hono();
  mountSetupCloudSignIn(
    app,
    { origin, connection: connection as SetupCloudSignIn["connection"] },
    async () => {},
    () => admin,
    log,
  );
  const cookie = `__Host-waitron-setup-cloud=${"A".repeat(43)}`;
  const post = async (
    action: string,
    body: object,
    { headers = {}, remoteStaff = false }: { headers?: object; remoteStaff?: boolean } = {},
  ) => {
    const socket = new TLSSocket(new Socket());
    try {
      return await app.request(
        `${origin}/setup-api/cloud/sign-in/${action}`,
        {
          method: "POST",
          headers: { origin, cookie, "content-type": "application/json", ...headers },
          body: JSON.stringify(body),
        },
        { incoming: { socket }, ...(remoteStaff && { remoteStaff }) },
      );
    } finally {
      socket.destroy();
    }
  };
  return { log, post };
}

const cloudAccount = "owner@cloud.example.test";

it("gives the account's address to the signed-in browser alone, and never logs it", async () => {
  const setupStaffEmailStatus = vi.fn(async (asked: { tab: string }) => {
    if (asked.tab !== binding.tab) throw new AppError("cloud.binding_conflict", {});
    return { status: "available" as const, accountEmail: cloudAccount };
  });
  const { log, post } = signInRoutes({ setupStaffEmailStatus });
  const answer = await post("account", { tab: binding.tab });
  expect([answer.status, await answer.json()]).toEqual([200, { accountEmail: cloudAccount }]);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(setupStaffEmailStatus).toHaveBeenCalledWith({
    kind: "setup",
    tab: binding.tab,
    session: "A".repeat(43),
  });
  const refused = [
    await post("account", { tab: randomUUID() }),
    await post("account", { tab: binding.tab }, { headers: { cookie: "" } }),
    await post("account", { tab: binding.tab }, { headers: { origin: "https://other.test" } }),
    await post("account", { tab: binding.tab }, { remoteStaff: true }),
    await post("account", { tab: binding.tab, more: 1 }),
  ];
  expect(refused.map(({ status }) => status)).toEqual([409, 403, 403, 403, 400]);
  for (const reply of refused) expect(await reply.text()).not.toContain(cloudAccount);
  expect(await (await post("staff-email", { tab: binding.tab })).json()).toEqual({
    status: "available",
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain(cloudAccount);
});

it("answers no address when Cloud named none", async () => {
  const { post } = signInRoutes({ setupStaffEmailStatus: async () => ({ status: "available" }) });
  expect(await (await post("account", { tab: binding.tab })).json()).toEqual({});
});

it("asks for another account only when the press says so", async () => {
  const startSignIn = vi.fn(async () => ({ authorizationUrl: "https://cloud.test/login" }));
  const { post } = signInRoutes({ startSignIn });
  const body = { tab: binding.tab, prepare: true, admin };
  await post("start", body);
  await post("start", { ...body, otherAccount: true });
  expect(startSignIn.mock.calls.map((call: unknown[]) => call[3])).toEqual([false, true]);
  expect((await post("start", { ...body, otherAccount: "yes" })).status).toBe(400);
});
