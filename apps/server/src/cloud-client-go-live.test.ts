import { jobFailingAlertSource } from "./alert-sources.js";
import { runTestJob } from "./testing/run-job.js";
import { cloudConnectionJob } from "./cloud-worker.js";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";

async function pending(automatic = true) {
  const f = await installationFixture(undefined, { environment: "production", unpaired: true });
  onTestFinished(() => f.close());
  await f.client.start();
  f.approve();
  await f.client.check();
  await f.options.forgetVenueId();
  const file = join(f.stateDir, "cloud/connection.json");
  const saved = JSON.parse(await readFile(file, "utf8"));
  const nodeId = randomUUID(),
    confirmedBy = randomUUID();
  const source = {
    nodeId,
    venueId: f.venueId,
    origin: f.options.origin,
    installationId: randomUUID(),
    remoteAccess: false,
  };
  const tunnelDir = join(f.stateDir, "tunnel");
  await mkdir(tunnelDir);
  const tunnelPublicKey = Buffer.alloc(32, 3).toString("base64");
  await writeFile(join(tunnelDir, "public-key"), tunnelPublicKey);
  saved.goLive = {
    sourceInstallationId: source.installationId,
    nodeId,
    tunnelPublicKey,
    confirmedBy,
    ...(automatic && { automatic: true }),
  };
  saved.remoteAccessEnabled = false;
  saved.view.expiresAt = new Date(0).toISOString();
  await writeFile(file, JSON.stringify(saved));
  const finish = vi.fn(f.options.recordVenueId);
  const resume = vi.fn(async () => true);
  const options = {
    ...f.options,
    tunnelDir,
    preparation: { nodeId, read: async () => source, finish, resume },
  };
  f.pairingRequests.length = 0;
  const tick = () =>
    createCloudConnection(options).refresh(
      new AbortController().signal,
      undefined,
      undefined,
      () => true,
    );
  return {
    ...f,
    options,
    tick,
    finish,
    resume,
    confirmedBy,
    actions: () => f.pairingRequests.map((r) => r[2]),
  };
}

it("recovers a lost Live reply by signed status and refreshes the new installation", async () => {
  const f = await pending();
  f.loseCompletion();
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.actions()).toEqual(["status", "complete"]);
  expect(f.finish).not.toHaveBeenCalled();
  expect((await f.tick()).installation?.state).toBe("active");
  await f.tick();
  expect(f.actions()).toEqual(["status", "complete", "status"]);
  expect(f.finish).toHaveBeenCalledExactlyOnceWith(f.venueId, f.confirmedBy);
  expect(f.resume).toHaveBeenCalledTimes(1);
});

it("leaves a confirmed import and a foreground refresh out of automatic completion", async () => {
  const manual = await pending(false);
  await manual.tick();
  expect(manual.actions()).toEqual([]);
  const f = await pending();
  await createCloudConnection(f.options).refresh();
  expect(f.actions()).toEqual([]);
  await f.tick();
  expect(f.actions()).toEqual(["status", "complete"]);
});

it("polls a refused tunnel key without submitting it again after restart", async () => {
  const f = await pending();
  f.conflict("placement_conflict");
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  f.conflict(false);
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(f.actions()).toEqual(["status", "complete", "status"]);
  expect(await f.options.readVenueId()).toBeNull();
});

it.each([
  ["billing_business_change", "cloud.binding_conflict"],
  ["business_match_ambiguous", "cloud.binding_conflict"],
  ["backup_settings_missing", "cloud.unavailable"],
  ["pairing_unavailable", "cloud.request_unavailable"],
])("checks status before retrying %s", async (error, code) => {
  const f = await pending();
  const send = globalThis.fetch;
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((url, init) =>
      String(url).endsWith("/complete")
        ? Promise.resolve(Response.json({ error }, { status: 400 }))
        : send(url, init),
    );
  try {
    await expect(f.tick()).rejects.toMatchObject({
      code,
    });
  } finally {
    spy.mockRestore();
  }
  expect((await f.tick()).state).toBe("complete");
  expect(f.actions()).toEqual(["status", "status", "complete"]);
});

it("accepts a changed Live business only on the completed registration", async () => {
  const f = await pending();
  const legalBusinessId = randomUUID();
  f.patchReply({ legalBusinessId });
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.actions()).toEqual(["status"]);
  f.patchReply({
    state: "complete",
    legalBusinessId,
    registration: {
      legalBusinessId,
      organisationId: f.organisationId,
      installationId: f.installationId,
      venueId: f.venueId,
    },
  });
  await f.tick();
  expect((await createCloudConnection(f.options).status()).registration?.legalBusinessId).toBe(
    legalBusinessId,
  );
});

it("keeps the signed attempt out of the manual flow until Cloud refuses it", async () => {
  const f = await pending();
  const client = createCloudConnection(f.options);
  const waiting = await client.status();
  expect(waiting).toMatchObject({ automaticGoLive: "waiting", code: "" });
  expect(waiting.openCloudUrl).toBeUndefined();
  await expect(client.start(true)).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  await expect(
    client.complete(
      {
        requestId: waiting.requestId!,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
      },
      async () => {},
      async () => randomUUID(),
    ),
  ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  await client.check();
  expect(f.actions()).toEqual([]);
  f.unavailable();
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.request_unavailable" });
  expect((await client.status()).automaticGoLive).toBe("refused");
  f.available();
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(f.actions()).toEqual(["status", "status"]);
});

it("starts a browser import with a new key after a permanent refusal", async () => {
  const f = await pending();
  f.conflict("placement_conflict");
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  const client = createCloudConnection(f.options);
  const restart = client.start(true);
  const rotated = join(f.options.tunnelDir, "rotate-key");
  const key = Buffer.alloc(32, 5).toString("base64");
  await vi.waitFor(() => readFile(rotated));
  await writeFile(join(f.options.tunnelDir, "public-key"), key);
  await unlink(rotated);
  expect((await restart).automaticGoLive).toBeUndefined();
  expect(f.pairingRequests.at(-1)?.[10]).toBe(key);
  await f.tick();
  expect(f.actions()).toEqual(["status", "complete", "status", "start"]);
});

it("does not complete when the box stops being primary during status", async () => {
  const f = await pending();
  let primary = true;
  f.onStatus(async () => {
    primary = false;
  });
  const control = new AbortController();
  const job = cloudConnectionJob({
    connection: createCloudConnection(f.options),
    isPrimary: () => primary,
  });
  await runTestJob(job, control.signal, { sleep: async () => control.abort() }).done;
  expect(f.actions()).toEqual(["status"]);
});

it("shows a bell alert after ten minutes of failed switches and clears it on recovery", async () => {
  const f = await pending();
  f.reject();
  const control = new AbortController();
  let minute = 0;
  const now = () => new Date(minute * 60000);
  const seen: string[][] = [];
  const job = cloudConnectionJob({
    connection: createCloudConnection(f.options),
    isPrimary: () => true,
  });
  const { runner, done } = runTestJob(job, control.signal, {
    now,
    sleep: async () => {
      const source = jobFailingAlertSource({ views: () => runner.views(), now });
      const alerts = await source.read({ tx: {} as never, now: now() });
      seen.push(alerts.map((a) => a.key));
      if (minute === 10) f.accept();
      if (++minute === 12) control.abort();
    },
  });
  await done;
  expect(seen.slice(9)).toEqual([[], ["job.failing:cloud.connection"], []]);
  expect(f.finish).toHaveBeenCalledOnce();
});
