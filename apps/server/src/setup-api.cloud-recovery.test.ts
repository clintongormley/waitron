import type { ArchiveRequest } from "./restore-request.js";
import type { RestoreTarget } from "./restore-gate.js";
import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError } from "@waitron/shared";
import { mountSetup as mountSetupBase } from "./setup-api.js";
import { createCloudRecoveryClient, type CloudRecoveryView } from "./cloud-recovery.js";
import { createSetupOperationStore } from "./setup-operation.js";
import { HELD_MASTER_KEY_TEXT } from "./testing/recovery-key.js";

function mountSetup(...[app, deps, log]: Parameters<typeof mountSetupBase>) {
  mountSetupBase(app, { recoveryOperationPath: "/run/recovery-operation.json", ...deps }, log);
}

const requestId = "3728e560-fbb2-41aa-8c2b-d21f3ce1ce92";
const pointId = "9f41b8b8-b14e-472a-8eb4-f9259b80f0d1";
const view: CloudRecoveryView = {
  requestId,
  code: "12345678",
  openCloudUrl: `https://cloud.example.test/recover#request=${requestId}`,
  expiresAt: "2026-09-24T12:00:00.000Z",
  state: "approved",
  point: {
    id: pointId,
    venueId: "a7f570e8-e510-49eb-b1a7-096ff72171f5",
    capturedAt: "2026-09-24T10:00:00.000Z",
    modules: { core: 1 },
  },
};
function setup(stageLive = vi.fn(async () => {})) {
  const cloudRecovery = {
    start: vi.fn(async () => view),
    status: vi.fn(async () => view),
    points: vi.fn(async () => ({ ...view, point: undefined, points: [view.point!] })),
    select: vi.fn(async () => view),
    startAgain: vi.fn(async () => view),
    binding: vi.fn(async () => ({ requestId, pointId })),
    restore: vi.fn(
      async (
        _stage: (request: ArchiveRequest<RestoreTarget>) => Promise<void>,
        _pointId: string,
      ) => {
        void _stage;
        void _pointId;
      },
    ),
    markRestored: vi.fn(async () => {}),
    reportRestored: vi.fn(async () => {}),
  };
  const stageRestore = vi.fn(async () => {});
  const requestRestart = vi.fn();
  const app = new Hono();
  mountSetup(
    app,
    { environment: "preproduction", cloudRecovery, stageRestore, requestRestart, stageLive },
    vi.fn(),
  );
  return { app, cloudRecovery, stageRestore, requestRestart };
}
const cloudPointId = "047bacd4-df70-4881-a835-c6dd75ae7ecf";
const cloudPoint = {
  id: cloudPointId,
  venueId: "374cac38-cc58-46d5-8d3b-8443fc4343a4",
  kind: "snapshot",
  objectKey: `snapshots/${cloudPointId}`,
  digest: createHash("sha256").update("archive").digest("hex"),
  size: 7,
  capturedAt: "2026-09-24T10:00:00.000Z",
  modules: { core: 1 },
  verification: "verified",
  deleting: false,
  deletedAt: null,
};
/** A real client over a fake Cloud that has approved `cloudPoint`; `answer` overrides a reply. */
async function approvedCloudRecovery() {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-cloud-setup-conflict-"));
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  const later = () => new Date(Date.now() + 60 * 60_000).toISOString();
  let infos = 0;
  const cloud = {
    awaitingOwner: false,
    answer: undefined as undefined | ((action: string, info: number) => Response | undefined),
  };
  const cloudFetch = vi.fn(async (url: string, init?: RequestInit) => {
    const action = new URL(url).pathname.split("/").at(-1)!;
    if (action === "info") infos++;
    const replaced = cloud.answer?.(action, infos);
    if (replaced) return replaced;
    const payload = String((JSON.parse(String(init?.body)) as { payload: unknown }).payload);
    const id = (JSON.parse(Buffer.from(payload, "base64url").toString()) as string[])[2];
    if (action === "start")
      return Response.json({
        requestId: id,
        state: "awaiting_owner",
        expiresAt,
        operationId: null,
      });
    if (action === "status")
      return cloud.awaitingOwner
        ? Response.json({ requestId: id, state: "awaiting_owner", expiresAt, operationId: null })
        : Response.json({ requestId: id, state: "approved", expiresAt, operationId: id });
    if (action === "info") return Response.json({ point: cloudPoint, operationExpiresAt: later() });
    if (action === "read")
      return Response.json({
        point: cloudPoint,
        location: { endpoint: "https://store.example.test", bucket: "backup", region: "local" },
        credentials: { accessKeyId: "access", secretAccessKey: "secret", sessionToken: "session" },
        recoveryKey: "archive-key",
        expiresAt,
        operationExpiresAt: later(),
      });
    throw new Error(action);
  });
  const download = vi.fn(async (_grant: unknown, path: string) => writeFile(path, "archive"));
  const client = createCloudRecoveryClient({
    stateDir,
    origin: "https://cloud.example.test",
    environment: "preproduction",
    fetch: cloudFetch as typeof fetch,
    download,
  });
  await client.start();
  expect((await client.status()).state).toBe("approved");
  infos = 0;
  const review = vi.fn(async () => ({}));
  const stageRestore = vi.fn(async () => {});
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      cloudRecovery: client,
      previewCloudRestore: (pointId) => client.preview(review as never, pointId),
      stageRestore,
      requestRestart: vi.fn(),
    },
    vi.fn(),
  );
  const close = () => rm(stateDir, { recursive: true, force: true });
  return { app, cloud, download, review, stageRestore, close };
}
const operationConflict = { error: { code: "setup.operation_conflict", params: {} } };

describe("setup Cloud recovery", () => {
  it.each(["preview", "restore"])("requires the master key before Cloud %s", async (action) => {
    const f = await approvedCloudRecovery();
    try {
      const response = await f.app.request(`/setup-api/cloud-recovery/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pointId: cloudPointId }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "setup.request_invalid", params: { field: "masterKey" } },
      });
      expect(f.download).not.toHaveBeenCalled();
      expect(f.stageRestore).not.toHaveBeenCalled();
    } finally {
      await f.close();
    }
  });
  it("lists summaries and selects one copy by its point and venue IDs", async () => {
    const { app, cloudRecovery } = setup();
    const listed = await app.request("/setup-api/cloud-recovery/points");
    expect(listed.status).toBe(200);
    expect(listed.headers.get("content-type")).toContain("application/json");
    expect(await listed.json()).toMatchObject({ points: [view.point] });
    const select = (point: unknown, venue: unknown = view.point!.venueId) =>
      app.request("/setup-api/cloud-recovery/select", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pointId: point, venueId: venue }),
      });
    const invalid = await select([pointId]);
    expect(invalid.status).toBe(400);
    expect((await select(pointId, "wrong venue")).status).toBe(400);
    expect((await select("a".repeat(63))).status).toBe(400);
    expect((await select("g".repeat(64))).status).toBe(400);
    expect(cloudRecovery.select).not.toHaveBeenCalled();
    const selected = await select(pointId);
    expect(selected.status).toBe(200);
    expect(await selected.json()).toEqual(view);
    expect(cloudRecovery.select).toHaveBeenCalledWith(pointId, view.point!.venueId);
    const digest = "b".repeat(64);
    expect((await select(digest)).status).toBe(200);
    expect(cloudRecovery.select).toHaveBeenLastCalledWith(digest, view.point!.venueId);
  });
  it("starts and refreshes through a browser-safe view", async () => {
    const { app, cloudRecovery } = setup();
    const started = await app.request("/setup-api/cloud-recovery/start", { method: "POST" });
    expect(started.status).toBe(200);
    expect(await started.json()).toEqual(view);
    const status = await app.request("/setup-api/cloud-recovery/status");
    expect(await status.json()).toEqual(view);
    expect(cloudRecovery.start).toHaveBeenCalledOnce();
    expect(cloudRecovery.status).toHaveBeenCalledOnce();
  });
  it("answers cloud.unavailable 503 when Cloud refuses the start request", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cloud-setup-unavailable-"));
    try {
      const cloudFetch = vi.fn(async () => new Response("bad gateway", { status: 502 }));
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          cloudRecovery: createCloudRecoveryClient({
            stateDir: dir,
            origin: "https://cloud.example.test",
            environment: "preproduction",
            fetch: cloudFetch as typeof fetch,
          }),
        },
        vi.fn(),
      );
      const answer = await app.request("/setup-api/cloud-recovery/start", { method: "POST" });
      expect(cloudFetch).toHaveBeenCalledOnce();
      expect(answer.status).toBe(503);
      expect(await answer.json()).toEqual({ error: { code: "cloud.unavailable", params: {} } });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it.each([
    { change: "is waiting for the owner again", awaitingOwner: true, answer: () => undefined },
    {
      change: "has expired",
      answer: (action: string) =>
        action === "status" ? new Response(null, { status: 410 }) : undefined,
    },
    {
      change: "has an operation Cloud says expired",
      answer: (action: string) =>
        action === "info" ? new Response(null, { status: 410 }) : undefined,
    },
    {
      change: "expires before the archive is read",
      answer: (action: string, info: number) =>
        action === "info" && info === 2 ? new Response(null, { status: 410 }) : undefined,
    },
    {
      change: "expires after the archive is downloaded",
      downloaded: true,
      answer: (action: string, info: number) =>
        action === "info" && info === 3 ? new Response(null, { status: 410 }) : undefined,
    },
  ])(
    "answers 409 to preview and restore when Cloud's request $change",
    async ({ answer, awaitingOwner, downloaded }) => {
      for (const route of ["preview", "restore"]) {
        const f = await approvedCloudRecovery();
        try {
          f.cloud.answer = answer;
          f.cloud.awaitingOwner = awaitingOwner === true;
          const response = await f.app.request(`/setup-api/cloud-recovery/${route}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ pointId: cloudPointId, masterKey: HELD_MASTER_KEY_TEXT }),
          });
          expect([route, response.status]).toEqual([route, 409]);
          expect(await response.json()).toEqual(operationConflict);
          expect(f.review).not.toHaveBeenCalled();
          expect(f.download).toHaveBeenCalledTimes(downloaded ? 1 : 0);
          expect(f.stageRestore).not.toHaveBeenCalled();
        } finally {
          await f.close();
        }
      }
    },
  );
  it.each([pointId, "b".repeat(64)])("refuses preview of unapproved %s", async (pointId) => {
    const f = await approvedCloudRecovery();
    try {
      const response = await f.app.request("/setup-api/cloud-recovery/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pointId, masterKey: HELD_MASTER_KEY_TEXT }),
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(operationConflict);
      expect(f.review).not.toHaveBeenCalled();
    } finally {
      await f.close();
    }
  });
  it.each(["awaiting_owner", "approved"])(
    "answers 409 to start-again while the request is %s",
    async (state) => {
      const f = await approvedCloudRecovery();
      try {
        f.cloud.awaitingOwner = state === "awaiting_owner";
        const response = await f.app.request("/setup-api/cloud-recovery/start-again", {
          method: "POST",
        });
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(operationConflict);
      } finally {
        await f.close();
      }
    },
  );
  it("stages the displayed live copy only after shutdown confirmation", async () => {
    const stageLive = vi.fn(async () => {});
    const { app, cloudRecovery } = setup(stageLive);
    const digest = "a".repeat(64);
    cloudRecovery.binding.mockResolvedValue({ requestId, pointId: digest });
    const body = { pointId: digest, masterKey: HELD_MASTER_KEY_TEXT };
    const restore = (oldBoxGone: boolean) =>
      app.request("/setup-api/cloud-recovery/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, oldBoxGone }),
      });
    expect((await restore(false)).status).toBe(409);
    expect(stageLive).not.toHaveBeenCalled();
    expect((await restore(true)).status).toBe(202);
    expect(stageLive).toHaveBeenCalledWith(
      expect.objectContaining({ ...body, oldBoxGone: true }),
      expect.any(AbortSignal),
    );
    expect(cloudRecovery.restore).not.toHaveBeenCalled();
  });

  it("requires the displayed snapshot binding before local restore", async () => {
    const { app, cloudRecovery, stageRestore, requestRestart } = setup();
    const invalid = await app.request("/setup-api/cloud-recovery/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pointId: "wrong" }),
    });
    expect(invalid.status).toBe(400);
    expect(cloudRecovery.restore).not.toHaveBeenCalled();
    const result = await app.request("/setup-api/cloud-recovery/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pointId, masterKey: HELD_MASTER_KEY_TEXT }),
    });
    expect(result.status).toBe(202);
    expect(cloudRecovery.restore).toHaveBeenCalledWith(expect.any(Function), pointId);
    const wrappedStage = cloudRecovery.restore.mock.calls[0]![0];
    const candidate = {
      artifact: Uint8Array.from([1]),
      recoveryKey: "key",
      environment: "preproduction" as const,
      managedCloud: { requestId, pointId },
    };
    await wrappedStage(candidate);
    expect(stageRestore).toHaveBeenCalledWith(
      { ...candidate, masterKey: HELD_MASTER_KEY_TEXT },
      { oldBoxGone: false },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(requestRestart).toHaveBeenCalledOnce();
  });
  // #646: a snapshot whose database holds bucket settings gets the old-box check.
  it.each([
    [new AppError("restore.stream_source_live", { lastChangeAt: "2026-09-24T11:58:00.000Z" })],
    [new AppError("restore.stream_source_unchecked", { reason: "bucket" })],
  ])(
    "answers a refused old-box check (%s) with 409 and stages the retry that says the old server is gone",
    async (error) => {
      for (const keepsProgress of [false, true]) {
        const dir = await mkdtemp(join(tmpdir(), "waitron-cloud-setup-refused-"));
        try {
          const { cloudRecovery, requestRestart } = setup();
          cloudRecovery.restore.mockImplementation(async (stage) => {
            await stage({
              artifact: Uint8Array.from([1]),
              recoveryKey: "key",
              environment: "preproduction",
              managedCloud: { requestId, pointId },
            });
          });
          const stageRestore = vi
            .fn()
            .mockRejectedValueOnce(error)
            .mockResolvedValueOnce(undefined);
          const app = new Hono();
          mountSetup(
            app,
            {
              environment: "preproduction",
              cloudRecovery,
              stageRestore,
              requestRestart,
              ...(keepsProgress ? { operations: createSetupOperationStore(dir) } : {}),
            },
            vi.fn(),
          );
          const send = (extra: Record<string, unknown>) =>
            app.request("/setup-api/cloud-recovery/restore", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ pointId, masterKey: HELD_MASTER_KEY_TEXT, ...extra }),
            });
          const refused = await send({});
          expect([keepsProgress, refused.status]).toEqual([keepsProgress, 409]);
          expect(await refused.json()).toEqual({
            error: { code: error.code, params: error.params },
          });
          expect(stageRestore).toHaveBeenLastCalledWith(expect.anything(), { oldBoxGone: false });
          const retried = await send({ oldBoxGone: true });
          expect([keepsProgress, retried.status]).toEqual([keepsProgress, 202]);
          expect(stageRestore).toHaveBeenCalledTimes(2);
          expect(stageRestore).toHaveBeenLastCalledWith(expect.anything(), { oldBoxGone: true });
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
    },
  );
  it.each([["yes"], [1], [null]])(
    "refuses an old-server answer that is not a boolean (%o) without staging",
    async (oldBoxGone) => {
      const { app, cloudRecovery, stageRestore } = setup();
      const response = await app.request("/setup-api/cloud-recovery/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pointId, masterKey: HELD_MASTER_KEY_TEXT, oldBoxGone }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field: "oldBoxGone" } },
      });
      expect(cloudRecovery.restore).not.toHaveBeenCalled();
      expect(stageRestore).not.toHaveBeenCalled();
    },
  );
  it("does not replay an unconfirmed Cloud restore's completion for the confirmed one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cloud-setup-confirmed-"));
    try {
      const first = setup();
      const operations = createSetupOperationStore(dir);
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          cloudRecovery: first.cloudRecovery,
          stageRestore: first.stageRestore,
          requestRestart: first.requestRestart,
          operations,
        },
        vi.fn(),
      );
      const send = (target: Hono, body: Record<string, unknown>) =>
        target.request("/setup-api/cloud-recovery/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ masterKey: HELD_MASTER_KEY_TEXT, ...body }),
        });
      expect((await send(app, { pointId })).status).toBe(202);
      const hash = (await operations.read())?.requestHash;
      const second = setup();
      const restarted = new Hono();
      mountSetup(
        restarted,
        {
          environment: "preproduction",
          cloudRecovery: second.cloudRecovery,
          stageRestore: second.stageRestore,
          requestRestart: second.requestRestart,
          operations: createSetupOperationStore(dir),
        },
        vi.fn(),
      );
      const confirmed = await send(restarted, { pointId, oldBoxGone: true });
      expect(confirmed.status).toBe(409);
      expect((await confirmed.json()).error.code).toBe("setup.operation_conflict");
      expect(second.cloudRecovery.restore).not.toHaveBeenCalled();
      expect((await operations.read())?.requestHash).toBe(hash);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("refuses a different valid snapshot without an operation store", async () => {
    const { app, cloudRecovery, stageRestore, requestRestart } = setup();
    const response = await app.request("/setup-api/cloud-recovery/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        pointId: "715955bb-2dbd-4481-9746-f6d3e95a8651",
        masterKey: HELD_MASTER_KEY_TEXT,
      }),
    });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("setup.operation_conflict");
    expect(cloudRecovery.restore).not.toHaveBeenCalled();
    expect(stageRestore).not.toHaveBeenCalled();
    expect(requestRestart).not.toHaveBeenCalled();
  });
  it("does not replay a completed restore for a different request to the same snapshot", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cloud-setup-"));
    try {
      const first = setup();
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          cloudRecovery: first.cloudRecovery,
          stageRestore: first.stageRestore,
          requestRestart: first.requestRestart,
          operations: createSetupOperationStore(dir),
        },
        vi.fn(),
      );
      const body = JSON.stringify({ pointId, masterKey: HELD_MASTER_KEY_TEXT });
      expect(
        (
          await app.request("/setup-api/cloud-recovery/restore", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
          })
        ).status,
      ).toBe(202);
      const second = setup();
      second.cloudRecovery.binding.mockResolvedValue({
        requestId: "734c805e-70e1-4d0b-b5f2-37a4efc431e8",
        pointId,
      });
      const restarted = new Hono();
      mountSetup(
        restarted,
        {
          environment: "preproduction",
          cloudRecovery: second.cloudRecovery,
          stageRestore: second.stageRestore,
          requestRestart: second.requestRestart,
          operations: createSetupOperationStore(dir),
        },
        vi.fn(),
      );
      expect(
        (
          await restarted.request("/setup-api/cloud-recovery/restore", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
          })
        ).status,
      ).toBe(409);
      expect(second.cloudRecovery.restore).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("restarts after a completed restore response is replayed on a fresh setup API", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waitron-cloud-setup-replay-"));
    try {
      const first = setup();
      const app = new Hono();
      mountSetup(
        app,
        {
          environment: "preproduction",
          cloudRecovery: first.cloudRecovery,
          stageRestore: first.stageRestore,
          requestRestart: first.requestRestart,
          operations: createSetupOperationStore(dir),
        },
        vi.fn(),
      );
      const body = JSON.stringify({ pointId, masterKey: HELD_MASTER_KEY_TEXT });
      const initial = await app.request("/setup-api/cloud-recovery/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      expect(initial.status).toBe(202);
      await vi.waitFor(() => expect(first.requestRestart).toHaveBeenCalledOnce());

      const second = setup();
      const restarted = new Hono();
      mountSetup(
        restarted,
        {
          environment: "preproduction",
          cloudRecovery: second.cloudRecovery,
          stageRestore: second.stageRestore,
          requestRestart: second.requestRestart,
          operations: createSetupOperationStore(dir),
        },
        vi.fn(),
      );
      const replay = await restarted.request("/setup-api/cloud-recovery/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      expect(replay.status).toBe(202);
      expect(second.cloudRecovery.restore).not.toHaveBeenCalled();
      expect(second.stageRestore).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(second.requestRestart).toHaveBeenCalledOnce());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
