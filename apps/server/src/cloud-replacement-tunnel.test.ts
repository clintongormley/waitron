import { chmod, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { AppError } from "@waitron/shared";
import { restoredBox } from "../test/restored-cloud-box.js";
import { publishFreshKey } from "./testing/tunnel-program.js";

const absent = { code: "ENOENT" };

it.each([
  { environment: "test", sameMachine: false },
  { environment: "test", sameMachine: true },
  { environment: "production", sameMachine: false },
  { environment: "production", sameMachine: true },
] as const)(
  "opens the printed menu address again after a restore ($environment, same machine: $sameMachine)",
  async ({ environment, sameMachine }) => {
    const box = await restoredBox({ environment, sameMachine });
    const press = box.replacement.prepare();
    const fresh = await publishFreshKey(box.directory);
    expect((await press).state).toBe("awaiting_owner");
    box.approve();
    expect((await box.replacement.check()).state).toBe("complete");
    if (environment === "production") await box.connection.setRemoteAccess(true, async () => {});

    await box.connection.refresh();

    expect(box.placed).toEqual({ installationId: box.cloud.installationId, key: fresh });
    expect(box.tunnelAnswers).not.toContain(409);
    expect((await box.tunnelSettings()).address).toBe("10.77.17.2");
  },
);

it("sends and saves nothing while the tunnel program is silent, and a later press works", async () => {
  const box = await restoredBox();
  const limit = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(limit.signal);
  onTestFinished(() => timeout.mockRestore());
  const press = expect(box.replacement.prepare()).rejects.toMatchObject({
    code: "cloud.tunnel_unavailable",
  });
  await vi.waitFor(() => stat(join(box.directory, "rotate-key")));
  limit.abort();
  await press;
  expect(box.replacements).toEqual([]);
  await expect(stat(box.replacementFile)).rejects.toMatchObject(absent);

  await publishFreshKey(box.directory);
  const again = box.replacement.prepare();
  const fresh = await publishFreshKey(box.directory);
  expect((await again).peerPublicKey).toBe(fresh);
});

it("sends and saves nothing when the person's rights end while the tunnel program makes a key", async () => {
  const box = await restoredBox();
  let allowed = true;
  const press = expect(
    box.replacement.prepare(async () => {
      if (!allowed) throw new AppError("cloud.not_primary", {});
    }),
  ).rejects.toMatchObject({ code: "cloud.not_primary" });
  await vi.waitFor(() => stat(join(box.directory, "rotate-key")));
  allowed = false;
  await publishFreshKey(box.directory);
  await press;
  expect(box.replacements).toEqual([]);
  await expect(stat(box.replacementFile)).rejects.toMatchObject(absent);
});

it("asks a connected box's tunnel program for nothing", async () => {
  const box = await restoredBox({ connected: true });
  await expect(box.replacement.prepare()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  await expect(stat(join(box.directory, "rotate-key"))).rejects.toMatchObject(absent);
});

it("gives Connect to Cloud a key Cloud accepts after a reconnection nobody approved", async () => {
  const box = await restoredBox();
  const press = box.replacement.prepare();
  const abandoned = await publishFreshKey(box.directory);
  await press;

  const pairing = box.connection.start();
  const fresh = await publishFreshKey(box.directory);
  await pairing;
  await box.finishPairing();
  await box.connection.refresh();

  expect(fresh).not.toBe(abandoned);
  expect(box.placed.key).toBe(fresh);
  expect(box.tunnelAnswers).toEqual([200]);
});

it("asks for no new key when a box that requested no reconnection connects to Cloud", async () => {
  const box = await restoredBox();
  expect((await box.connection.start()).state).toBe("awaiting_cloud");
  await expect(stat(join(box.directory, "rotate-key"))).rejects.toMatchObject(absent);
});

/** A restored box whose reconnection request nobody has approved, and the key that request names. */
async function abandonedRequest() {
  const box = await restoredBox();
  const press = box.replacement.prepare();
  const abandoned = await publishFreshKey(box.directory);
  await press;
  return { ...box, abandoned };
}

it("keeps the original request's key when Connect to Cloud cannot save its pairing", async () => {
  const box = await abandonedRequest();
  const folder = dirname(box.replacementFile);
  await chmod(folder, 0o500);
  onTestFinished(() => chmod(folder, 0o700));
  await expect(box.connection.start()).rejects.toMatchObject({ code: "EACCES" });
  await chmod(folder, 0o700);
  await expect(stat(join(box.directory, "rotate-key"))).rejects.toMatchObject(absent);

  box.approve();
  expect((await box.replacement.check()).state).toBe("complete");
  await box.connection.refresh();
  expect(box.placed.key).toBe(box.abandoned);
  expect((await box.tunnelSettings()).address).toBe("10.77.17.2");
}, 15_000);

it("refuses the original request, once approved, from the moment Connect to Cloud changes the key", async () => {
  const box = await abandonedRequest();
  const pairing = box.connection.start();
  await vi.waitFor(() => stat(join(box.directory, "rotate-key")));
  box.approve();
  await expect(box.replacement.check()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(box.replacements).toEqual(["prepare"]);
  await publishFreshKey(box.directory);
  await pairing;
  expect((await box.connection.status()).state).toBe("awaiting_cloud");
});

it("connects by code while the tunnel program is silent, with the key it publishes afterwards", async () => {
  const box = await abandonedRequest();
  const limit = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(limit.signal);
  onTestFinished(() => timeout.mockRestore());
  const pairing = box.connection.start();
  await vi.waitFor(() => stat(join(box.directory, "rotate-key")));
  limit.abort();
  expect((await pairing).state).toBe("awaiting_cloud");
  await box.finishPairing();
  await box.connection.refresh();
  expect(box.tunnelAnswers).toEqual([]);

  const fresh = await publishFreshKey(box.directory);
  await box.connection.refresh();
  expect(fresh).not.toBe(box.abandoned);
  expect(box.placed.key).toBe(fresh);
  expect(box.tunnelAnswers).toEqual([200]);
});
