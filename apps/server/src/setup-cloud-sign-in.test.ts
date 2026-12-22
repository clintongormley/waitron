import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { cloudFixture } from "../test/cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import { saveSetupTrading } from "./setup-cloud-sign-in.js";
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
