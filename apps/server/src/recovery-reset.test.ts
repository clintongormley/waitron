import * as space from "./free-bytes.js";
import * as reset from "./replaced-reset.js";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { holdVenueElsewhere } from "./testing/venue-held-elsewhere.js";
import { recoveryApp } from "./recovery-surface.js";
import { readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { confirmReset, useFailedBox } from "./testing/recovery-reset.js";

const failedBox = useFailedBox();
async function fixture(...args: Parameters<typeof failedBox>) {
  const roots = await failedBox(...args);
  const baseEnv: NodeJS.ProcessEnv = {};
  const restart = vi.fn();
  const app = recoveryApp({
    knownSecrets: NO_SECRETS,
    state: roots.state,
    logDir: roots.stateDir,
    onRetry: vi.fn(),
    failedStart: { roots, baseEnv, onFinished: restart },
  });
  const refused = async (
    expected: number,
    word?: string | URLSearchParams,
    secure?: boolean,
    origin?: string,
  ) => {
    const response = await confirmReset(app, word, secure, origin);
    expect(response.status).toBe(expected);
    expect(await reset.readReplacedResetMarker(roots.stateDir)).toBeNull();
    expect(restart).not.toHaveBeenCalled();
    return response;
  };
  return { ...roots, baseEnv, refused, app };
}
it("requires the exact confirmation on this box over HTTPS", async () => {
  const f = await fixture();
  await f.refused(400, "reset ");
  await f.refused(400, new URLSearchParams("confirmation=reset&confirmation=stop"));
  await f.refused(403, "reset", false);
  await f.refused(403, "reset", true, "https://other.test");
});
it.each([
  ["production", true],
  [null, true],
  ["preproduction", false],
] as const)(
  "requires a preproduction stamp and recorded primary role (%s, %s)",
  async (stamp, role) => {
    await (await fixture(stamp, role)).refused(409);
  },
);
it("checks host overrides independently of trading settings", async () => {
  const f = await fixture();
  for (const env of [
    { WAITRON_ENV: "production" },
    { WAITRON_ONBOARDING_INTENT: "live" },
    { WAITRON_NODE_ID: "11111111-1111-4111-8111-111111111111" },
  ]) {
    Object.assign(f.baseEnv, env);
    await f.refused(409);
    for (const key of Object.keys(env)) delete f.baseEnv[key];
  }
});
it("checks for a join after the page opened", async () => {
  const f = await fixture();
  expect((await f.app.request("/")).status).toBe(200);
  await mkdir(join(f.stateDir, "tls"));
  await writeFile(join(f.stateDir, "tls/joined.json"), "{}");
  await f.refused(409);
});
it("refuses a superseded primary", async () => {
  await (await fixture("preproduction", "restricted")).refused(409);
});
it("checks current disk space even after an unrelated startup failure", async () => {
  const f = await fixture();
  const probe = vi.spyOn(space, "freeBytes").mockResolvedValue(0);
  try {
    expect(await (await f.refused(409)).json()).toEqual({ reason: "full" });
  } finally {
    probe.mockRestore();
  }
});
it("respects the venue lock", async () => {
  const f = await fixture();
  const hold = await holdVenueElsewhere(f.venueDir);
  try {
    await f.refused(409);
  } finally {
    await hold.stop();
  }
});
it.each([
  "environment-recovery-move.json",
  "reset-request.json",
  "pending-adoption.json",
  "replaced.json",
  "flows/restore/record.json",
])("leaves %s alone", async (name) => {
  const f = await fixture();
  await mkdir(join(f.stateDir, "flows/restore"), { recursive: true });
  await writeFile(join(f.stateDir, name), "{}");
  await f.refused(409);
});
it("rechecks a safety refusal and a full disk", async () => {
  const f = await fixture();
  await writeRecoveryState(f.stateDir, { ...f.state, refused: true });
  await f.refused(409);
  await writeRecoveryState(f.stateDir, { ...f.state, lastErrorCode: "storage.disk_full" });
  await f.refused(409);
});
it("does not restart when staging fails", async () => {
  const f = await fixture();
  const write = vi
    .spyOn(reset, "writeReplacedResetMarker")
    .mockRejectedValueOnce(new Error("write failed"));
  try {
    await f.refused(500);
    expect(await readRecoveryState(f.stateDir)).toEqual(f.state);
  } finally {
    write.mockRestore();
  }
});

it("refuses production in trading settings even with a preproduction database", async () => {
  const f = await fixture();
  const file = join(f.stateDir, "trading.env");
  await writeFile(file, (await readFile(file, "utf8")).replace("preproduction", "production"));
  await f.refused(409);
});
it.each([false, true])(
  "clears only the dedicated Demo inbox before staging (development %s)",
  async (dev) => {
    const f = await fixture();
    const file = join(f.stateDir, "trading.env");
    await writeFile(file, (await readFile(file, "utf8")).replace("prepare", "demo"));
    if (dev) f.baseEnv.WAITRON_ENV = "dev";
    const inbox = ["previous venue"];
    let available = false;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url !== "http://127.0.0.1:8025/api/v1/messages" || init?.method !== "DELETE")
        throw new Error("Unexpected request");
      if (!available) return new Response(null, { status: 503 });
      inbox.length = 0;
      return new Response("ok");
    });
    try {
      if (!dev) {
        await f.refused(500);
        expect(await readRecoveryState(f.stateDir)).toEqual(f.state);
        expect(await readFile(file, "utf8")).toContain("demo");
      }
      available = true;
      expect((await confirmReset(f.app)).status).toBe(202);
      expect(inbox).toEqual(dev ? ["previous venue"] : []);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
