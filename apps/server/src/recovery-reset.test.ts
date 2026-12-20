import * as reset from "./replaced-reset.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { holdVenueElsewhere } from "./testing/venue-held-elsewhere.js";
import { recoveryApp } from "./recovery-surface.js";
import { writeRecoveryState } from "./recovery-state.js";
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
  const refused = async (expected: number, word?: string, secure?: boolean, origin?: string) => {
    const response = await confirmReset(app, word, secure, origin);
    expect(response.status).toBe(expected);
    expect(await reset.readReplacedResetMarker(roots.stateDir)).toBeNull();
    expect(restart).not.toHaveBeenCalled();
  };
  return { ...roots, baseEnv, refused, app };
}
it("requires the exact confirmation on this box over HTTPS", async () => {
  const f = await fixture();
  await f.refused(400, "reset ");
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
  } finally {
    write.mockRestore();
  }
});
