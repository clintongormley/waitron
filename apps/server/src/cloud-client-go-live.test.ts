import { startConnected } from "./cloud-pairing.js";
import { connectedStart } from "./testing/connected-start.js";
import { jobFailingAlertSource } from "./alert-sources.js";
import { runTestJob } from "./testing/run-job.js";
import { cloudConnectionJob } from "./cloud-worker.js";
import { createPublicKey, randomUUID, verify } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import { AppError } from "@waitron/shared";
import { publishFreshKey } from "./testing/tunnel-program.js";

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
    file,
    saved,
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
  const key = join(f.options.tunnelDir, "public-key");
  const before = await readFile(key, "utf8");
  f.loseCompletion();
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(await readFile(key, "utf8")).toBe(before);
  expect(f.actions()).toEqual(["status", "complete"]);
  expect(f.finish).not.toHaveBeenCalled();
  expect((await f.tick()).installation?.state).toBe("active");
  await f.tick();
  expect(f.actions()).toEqual(["status", "complete", "status"]);
  expect(f.finish).toHaveBeenCalledExactlyOnceWith(f.venueId, f.confirmedBy);
  expect(f.resume).toHaveBeenCalledTimes(1);
  expect(await readFile(key, "utf8")).toBe(before);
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

it.each([true, "placement_conflict"] as const)(
  "polls a refused key (%s) without submitting it again after restart",
  async (conflict) => {
    const f = await pending();
    f.conflict(conflict);
    await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    f.conflict(false);
    await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(f.actions()).toEqual(["status", "complete", "status"]);
    expect(await f.options.readVenueId()).toBeNull();
  },
);

it.each([
  ["transfer_pending", "cloud.binding_conflict"],
  ["billing_business_change", "cloud.binding_conflict"],
  ["permission_denied", "cloud.binding_conflict"],
  ["backup_settings_missing", "cloud.binding_conflict"],
  ["pairing_unavailable", "cloud.request_unavailable"],
])("checks status before retrying %s", async (error, code) => {
  const f = await pending();
  const send = globalThis.fetch;
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((url, init) =>
      String(url).endsWith("/complete")
        ? Promise.resolve(
            Response.json(
              { error },
              {
                status:
                  error === "transfer_pending" ? 409 : error === "permission_denied" ? 403 : 400,
              },
            ),
          )
        : send(url, init),
    );
  try {
    await expect(f.tick()).rejects.toMatchObject({
      code,
    });
  } finally {
    spy.mockRestore();
  }
  if (error !== "pairing_unavailable") {
    const client = createCloudConnection(f.options);
    expect(await client.status()).toMatchObject({
      automaticGoLive: error,
      accountUrl: f.options.origin + "/account",
    });
    await expect(client.start(true)).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect((await client.refresh(undefined, undefined, async () => {})).state).toBe("complete");
  } else expect((await f.tick()).state).toBe("complete");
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

it("recovers a completed switch to another business and group after losing the reply", async () => {
  const f = await pending();
  f.loseCompletion();
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.pairingRequests.at(-1)?.[11]).toEqual([f.organisationId, f.legalBusinessId]);
  const business = { organisationId: randomUUID(), legalBusinessId: randomUUID() };
  const registration = { ...business, venueId: f.venueId, installationId: f.installationId };
  f.patchReply({ ...business, registration });
  await f.tick();
  expect(f.actions()).toEqual(["status", "complete", "status"]);
  const client = createCloudConnection(f.options);
  expect((await client.status()).registration).toEqual(registration);
  expect(f.finish).toHaveBeenCalledExactlyOnceWith(f.venueId, f.confirmedBy);

  f.patchReply({ ...business, registration: { ...registration, installationId: randomUUID() } });
  await expect(client.check()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect((await createCloudConnection(f.options).status()).registration).toEqual(registration);
});

it.each([
  "manual group",
  "manual business",
  "pending group",
  "same business",
  "registration group",
  "registration business",
  "registration venue",
  "venue",
  "request",
] as const)("refuses a changed Go live reply (%s)", async (change) => {
  const manual = change.startsWith("manual");
  const f = await pending(!manual);
  const business = {
    organisationId: change === "manual business" ? f.organisationId : randomUUID(),
    legalBusinessId: ["manual group", "pending group", "same business"].includes(change)
      ? f.legalBusinessId
      : randomUUID(),
  };
  const registration = { ...business, venueId: f.venueId, installationId: f.installationId };
  if (change === "registration group") registration.organisationId = f.organisationId;
  if (change === "registration business") registration.legalBusinessId = f.legalBusinessId;
  if (change === "registration venue") registration.venueId = randomUUID();
  f.patchReply({
    ...business,
    ...(change !== "pending group" && { state: "complete", registration }),
    ...(change === "venue" && { venueId: randomUUID() }),
    ...(change === "request" && { requestId: randomUUID() }),
  });
  const result = manual ? createCloudConnection(f.options).check() : f.tick();
  await expect(result).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.actions()).toEqual(["status"]);
  expect(f.finish).not.toHaveBeenCalled();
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

it("saves and sends no new Go live request when rights end while the tunnel program makes a key", async () => {
  const f = await pending();
  f.conflict("placement_conflict");
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  const before = await readFile(f.file, "utf8");
  const press = expect(
    createCloudConnection(f.options).start(true, undefined, undefined, async () => {
      throw new AppError("cloud.not_primary", {});
    }),
  ).rejects.toMatchObject({ code: "cloud.not_primary" });
  await publishFreshKey(f.options.tunnelDir);
  await press;
  expect(await readFile(f.file, "utf8")).toBe(before);
  expect(f.actions()).toEqual(["status", "complete", "status"]);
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
      seen.push(alerts.map((a) => a.key + "/" + a.screen));
      if (minute === 10) f.accept();
      if (++minute === 12) control.abort();
    },
  });
  await done;
  expect(seen.slice(9)).toEqual([[], ["job.failing:cloud.connection/cloud"], []]);
  expect(f.finish).toHaveBeenCalledOnce();
});

it("reports a changed local tunnel key and lets the owner restart with a fresh one", async () => {
  const f = await pending();
  const file = join(f.options.tunnelDir, "public-key");
  await writeFile(file, Buffer.alloc(32, 6).toString("base64"));
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.tunnel_unavailable" });
  const client = createCloudConnection(f.options);
  expect((await client.status()).automaticGoLive).toBe("refused");
  const restart = client.start(true);
  const marker = join(f.options.tunnelDir, "rotate-key");
  await vi.waitFor(() => readFile(marker));
  await writeFile(file, Buffer.alloc(32, 7).toString("base64"));
  await unlink(marker);
  expect((await restart).automaticGoLive).toBeUndefined();
  expect(f.actions()).toEqual(["start"]);
});

it("finishes an automatic switch without making a later menu edit block Cloud", async () => {
  const f = await pending();
  const read = f.options.preparation.read;
  const client = createCloudConnection({
    ...f.options,
    preparation: {
      ...f.options.preparation,
      read: async (check) => {
        if (check) throw new Error("changed menu");
        return read();
      },
    },
  });
  expect(
    (await client.refresh(new AbortController().signal, undefined, undefined, () => true)).state,
  ).toBe("complete");
});

it("rechecks the primary after reading the source and after receiving a registration", async () => {
  const f = await pending();
  let primary = true;
  const read = f.options.preparation.read;
  let reads = 0;
  const client = createCloudConnection({
    ...f.options,
    preparation: {
      ...f.options.preparation,
      read: async () => {
        if (++reads === 2) primary = false;
        return read();
      },
    },
  });
  const run = () =>
    client.refresh(new AbortController().signal, undefined, undefined, () => primary);
  await expect(run()).rejects.toMatchObject({ code: "cloud.not_primary" });
  expect(f.actions()).toEqual(["status"]);
  primary = true;
  const send = globalThis.fetch;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const response = await send(url, init);
    if (String(url).endsWith("/complete")) primary = false;
    return response;
  });
  try {
    await expect(run()).rejects.toMatchObject({ code: "cloud.not_primary" });
  } finally {
    spy.mockRestore();
  }
  expect(f.finish).not.toHaveBeenCalled();
  primary = true;
  expect((await run()).state).toBe("complete");
  expect(f.actions()).toEqual(["status", "status", "complete", "status"]);
});

it("releases the connection turn when shutdown interrupts a silent status read", async () => {
  const f = await pending();
  const controller = new AbortController();
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  f.onStatus(async () => {
    controller.abort();
    await held;
  });
  const client = createCloudConnection(f.options);
  const tick = client
    .refresh(controller.signal, undefined, undefined, () => true)
    .catch(() => undefined);
  try {
    await vi.waitFor(() => expect(controller.signal.aborted).toBe(true));
    await vi.waitFor(async () => expect((await client.check()).automaticGoLive).toBe("waiting"));
  } finally {
    release();
    await tick;
  }
});

it("refuses to contact Cloud without the saved confirming person", async () => {
  const f = await pending();
  const { file, saved } = f;
  delete saved.goLive.confirmedBy;
  await writeFile(file, JSON.stringify(saved));
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  expect(f.actions()).toEqual([]);
});

it("keeps trying a saved switch when Cloud refuses it without a reason", async () => {
  const f = await pending();
  const client = createCloudConnection(f.options);
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ error: "invalid_proof" }, { status: 401 }));
  try {
    await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  } finally {
    spy.mockRestore();
  }
  expect((await client.status()).automaticGoLive).toBe("waiting");
});

it("keeps the bell failure when completion returns no registration", async () => {
  const f = await pending();
  f.patchReply({ state: "awaiting_local", registration: undefined });
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.actions()).toEqual(["status", "complete"]);
});

it("reports a changed source on Try again and retires the billing message on a different refusal", async () => {
  const f = await pending();
  const { file, saved } = f;
  saved.goLive.retryReason = "billing_business_change";
  await writeFile(file, JSON.stringify(saved));
  const client = createCloudConnection({
    ...f.options,
    preparation: { ...f.options.preparation, nodeId: randomUUID() },
  });
  await expect(client.refresh(undefined, undefined, async () => {})).rejects.toMatchObject({
    code: "cloud.binding_conflict",
  });
  f.loseCompletion();
  await expect(f.tick()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect((await createCloudConnection(f.options).status()).automaticGoLive).toBe("waiting");
});

it("signs one start with both installations and checks status with Live alone", async () => {
  const f = await connectedStart();
  const live = await f.start();
  await f.unchanged();
  expect(live.publicKey).not.toBe(f.practice.publicKey);
  expect(live.goLive).toEqual({
    automatic: true,
    confirmedBy: f.confirmedBy,
    nodeId: f.nodeId,
    sourceInstallationId: f.registration.installationId,
    tunnelPublicKey: f.tunnelPublicKey,
  });
  const { organisationName, ...kept } = f.reply;
  expect(organisationName).toBe("Cafe");
  expect(live.view).toEqual({ requestId: live.requestId, ...kept });
  expect(f.sent).toHaveLength(2);
  for (const [i, body] of f.sent.entries()) {
    const bytes = Buffer.from(body.payload, "base64url");
    const valid = (key: string, signature: string) =>
      verify(
        null,
        bytes,
        createPublicKey({ key: Buffer.from(key, "base64url"), format: "der", type: "spki" }),
        Buffer.from(signature, "base64url"),
      );
    expect(valid(live.publicKey, body.signature)).toBe(true);
    if (i === 0) expect(valid(f.practice.publicKey, body.sourceSignature!)).toBe(true);
    else expect(body.sourceSignature).toBeUndefined();
    expect(JSON.parse(bytes.toString())).toEqual([
      "waitron-cloud-pair-go-live-v1",
      live.origin,
      i === 0 ? "start" : "status",
      live.requestId,
      live.publicKey,
      "production",
      expect.any(Number),
      f.reply.venueId,
      f.registration.installationId,
      f.nodeId,
      f.tunnelPublicKey,
      i === 0
        ? [
            live.code,
            "Bar Pepe",
            f.reply.organisationId,
            f.reply.legalBusinessId,
            "ES",
            "B12345674",
            "Oak Ltd",
          ]
        : [],
    ]);
  }
});

it.each(["production", "demo", "revoked", "installationId", "venueId"] as const)(
  "refuses a changed practice connection before sending anything (%s)",
  async (change) => {
    const f = await connectedStart();
    const saved = structuredClone(f.practice);
    if (change === "production") saved.environment = change;
    else if (change === "demo") saved.demo = true;
    else if (change === "revoked") saved.lifecycle.revoked = true;
    else saved.view.registration[change] = randomUUID();
    await expect(
      startConnected(
        f.options,
        saved,
        f.request,
        () => ({
          ...f.reply,
          requestId: randomUUID(),
          state: "awaiting_local",
          environment: "production",
        }),
        async () => {},
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "cloud.registration_conflict" });
    expect(f.sent).toEqual([]);
  },
);

it("keeps practice when Cloud already completed the switch", async () => {
  const f = await connectedStart();
  Object.assign(f.reply, {
    state: "complete",
    registration: { ...f.registration, installationId: randomUUID() },
  });
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.sent).toHaveLength(1);
  await f.unchanged();
});

it.each([
  { state: "awaiting_cloud" },
  { expiresAt: new Date(0).toISOString() },
  { organisationId: randomUUID() },
  { legalBusinessId: randomUUID() },
])("keeps practice when Cloud answers %o", async (patch) => {
  const f = await connectedStart();
  Object.assign(f.reply, patch);
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.sent).toHaveLength(1);
  await f.unchanged();
});

it.each([
  [400, "pairing_unavailable"],
  [401, "invalid_proof"],
  [409, "binding_conflict"],
])("reports a refusal before shutdown when Cloud answers %s %s", async (status, error) => {
  const f = await connectedStart();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error }, { status }));
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.binding_conflict", params: {} });
  await f.unchanged();
});

it.each<[string, () => Promise<Response>]>([
  ["nothing", () => Promise.reject(new TypeError("fetch failed"))],
  ["503", async () => Response.json({ error: "unavailable" }, { status: 503 })],
  ["408", async () => Response.json({ error: "timeout" }, { status: 408 })],
  ["429", async () => Response.json({ error: "rate_limited" }, { status: 429 })],
  ["404 with a page", async () => new Response("<h1>Not found</h1>", { status: 404 })],
  ["404 without an error", async () => Response.json({}, { status: 404 })],
])("reports Cloud as unreached before shutdown when it answers %s", async (_, answer) => {
  const f = await connectedStart();
  vi.mocked(fetch).mockImplementationOnce(answer);
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.unavailable" });
  await f.unchanged();
});

/** A connected Preparation box whose Cloud refuses `refusedKey` and holds `held` for the venue. */
async function refusedKeyStart(error: string) {
  let held: string | undefined;
  const f = await connectedStart(undefined, undefined, {
    remoteAccess: () => ({
      state: held ? "ready" : "unconfigured",
      configuration: held ? { peerPublicKey: held } : {},
    }),
  });
  const pairing = vi.mocked(fetch).getMockImplementation()!;
  f.restoreFetch();
  const real = globalThis.fetch;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (!String(url).includes("/api/pairing/")) return real(url, init);
    const reply = await pairing(url, init);
    const { payload } = f.sent.at(-1)!;
    const key = JSON.parse(Buffer.from(payload, "base64url").toString())[10];
    return key === f.tunnelPublicKey ? Response.json({ error }, { status: 409 }) : reply;
  });
  onTestFinished(() => spy.mockRestore());
  const path = (name: string) => join(f.tunnelDir, name);
  return {
    ...f,
    hold: (key: string) => void (held = key),
    /** What the box's own connection file says, changed. */
    async mark(marks: object) {
      Object.assign(f.practice.lifecycle, marks);
      await writeFile(f.file, JSON.stringify(f.practice));
    },
    marks: async () => JSON.parse(await readFile(f.file, "utf8")).lifecycle,
    key: () => readFile(path("public-key"), "utf8"),
    rotating: () =>
      readFile(path("rotate-key")).then(
        () => true,
        () => false,
      ),
    async makeKey(key: string) {
      await vi.waitFor(() => readFile(path("rotate-key")));
      await writeFile(path("public-key"), key);
      await unlink(path("rotate-key"));
    },
  };
}
const refusedByCloud = { code: "cloud.binding_conflict", params: {} };

it("starts again with a new remote-access key when Cloud refused the box's and holds none", async () => {
  const f = await refusedKeyStart("placement_conflict");
  await f.mark({ tunnelConflict: true });
  const fresh = Buffer.alloc(32, 7).toString("base64");
  await Promise.all([expect(f.start()).rejects.toMatchObject(refusedByCloud), f.makeKey(fresh)]);
  // Preparation may offer Cloud the new key too.
  expect(await f.marks()).not.toHaveProperty("tunnelConflict");
  const live = await f.start();
  expect(live.goLive?.tunnelPublicKey).toBe(fresh);
  expect(live.view?.state).toBe("awaiting_local");
});

it.each([
  ["Cloud holds the box's key", "placement_conflict", 3, {}],
  ["Cloud holds another key", "placement_conflict", 9, {}],
  // Cloud then shows no service at all, whatever it holds.
  [
    "the plan leaves remote access out",
    "placement_conflict",
    undefined,
    { tunnelPlanRequired: true },
  ],
  ["the refusal is about something else", "binding_conflict", undefined, {}],
])("keeps the remote-access key when %s", async (_, error, held, marks) => {
  const f = await refusedKeyStart(error);
  // Cloud's answer at the refusal counts, not the one the box saved before.
  if (held) f.hold(Buffer.alloc(32, held).toString("base64"));
  await f.mark(marks);
  await expect(f.start()).rejects.toMatchObject(refusedByCloud);
  expect(await f.key()).toBe(f.tunnelPublicKey);
  expect(await f.rotating()).toBe(false);
});

it.each(["Cloud goes silent", "the run ends"])(
  "keeps the remote-access key when %s after the refusal",
  async (then) => {
    const f = await refusedKeyStart("placement_conflict");
    const send = vi.mocked(fetch).getMockImplementation()!;
    const controller = new AbortController();
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const pairing = String(url).includes("/api/pairing/");
      if (!pairing && then === "Cloud goes silent") throw new TypeError("fetch failed");
      const reply = await send(url, init);
      if (!pairing) controller.abort();
      return reply;
    });
    await expect(f.client.startGoLive(f.request, controller.signal)).rejects.toMatchObject(
      refusedByCloud,
    );
    expect(await f.key()).toBe(f.tunnelPublicKey);
    expect(await f.rotating()).toBe(false);
  },
);

it("waits for other Cloud work before checking and starting Go live", async () => {
  const f = await connectedStart();
  const [, status, live] = await Promise.all([
    f.client.syncTunnel(),
    f.client.status("go-live"),
    f.start(),
  ]);
  expect(status.installation?.state).toBe("active");
  expect(live.view?.state).toBe("awaiting_local");
});

it("cancels the Go live check while another Cloud job has the turn", async () => {
  const f = await connectedStart();
  const controller = new AbortController();
  const busy = f.client.syncTunnel();
  const check = f.client.status("go-live", controller.signal);
  controller.abort();
  await expect(check).rejects.toBe(controller.signal.reason);
  await busy;
});

it("reports an outage if refresh fails while preparing Live", async () => {
  const f = await connectedStart();
  vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));
  await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.unavailable" });
});

it.each([
  ["transfer_pending", true],
  ["billing_business_change", true],
  ["permission_denied", true],
  ["backup_settings_missing", false],
])("passes %s to the Go live page, with the account's address: %s", async (reason, account) => {
  const f = await connectedStart();
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({ error: reason }, { status: reason === "transfer_pending" ? 409 : 400 }),
  );
  const refusal: unknown = await f.start().catch((error: unknown) => error);
  expect(refusal).toMatchObject({ code: "cloud.binding_conflict" });
  expect((refusal as { params: object }).params).toEqual({
    reason,
    ...(account && { accountUrl: `${f.options.origin}/account` }),
  });
});

it("refuses a registration still waiting for its first lease", async () => {
  const f = await connectedStart();
  delete f.practice.lifecycle;
  await writeFile(f.file, JSON.stringify(f.practice));
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.sent).toEqual([]);
});

it("leaves practice connected while the tunnel service replaces its key", async () => {
  const f = await connectedStart();
  await writeFile(join(f.tunnelDir, "rotate-key"), "");
  await expect(f.start()).rejects.toMatchObject({ code: "cloud.unavailable" });
  expect(f.sent).toEqual([]);
  await f.unchanged();
});
