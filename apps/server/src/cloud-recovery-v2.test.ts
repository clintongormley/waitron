import { stageRestoreRequest, type ArchiveFileRestoreRequest } from "./restore-request.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import { recoveryVerificationTarget as target } from "./testing/recovery-verification-target.js";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdir } from "node:fs/promises";
import { hashPassword } from "@waitron/identity";
import { endRestoreFlow, publishRestoreFlow } from "./restore-flow.js";
import { recoveryApp } from "./recovery-surface.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { FRESH } from "./recovery-state.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash, createPublicKey, verify } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCloudRecoveryClient,
  reportSavedCloudRestore,
  type CloudRecoveryOptions,
} from "./cloud-recovery.js";
import {
  backupVerificationTargetDigests,
  type BackupTargetModule,
  type BackupVerificationTarget,
} from "./backup-verification-protocol.js";
import * as verificationRuntime from "./backup-verification-target.js";
import * as v2 from "./cloud-recovery-v2.js";

vi.mock("./backup-verification-target.js", { spy: true });

const origin = "https://cloud.example.test";
const unavailable = "Cloud recovery is unavailable. Try again.";
const cloudUnavailable = { name: "AppError", code: "cloud.unavailable" };
async function refusedLocally(promise: Promise<unknown>) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe(unavailable);
  expect(error).not.toHaveProperty("code");
}
const point = {
  id: "047bacd4-df70-4881-a835-c6dd75ae7ecf",
  venueId: "374cac38-cc58-46d5-8d3b-8443fc4343a4",
  capturedAt: "2026-09-24T10:00:00.000Z",
  modules: { core: 1 },
  digest: createHash("sha256").update("archive").digest("hex"),
  size: 7,
  objectKey: "snapshots/047bacd4-df70-4881-a835-c6dd75ae7ecf",
  verification: "verified",
  kind: "snapshot",
  deleting: false,
  deletedAt: null,
};
function verification(selected = point, t = target()) {
  return {
    protocol: "backup-data-restore/v1",
    target: t,
    policyDigest: t.policyDigest,
    requestDigest: "1".repeat(64),
    archiveSha256: selected.digest,
    archiveBytes: 7,
    pointId: selected.id,
  };
}
/** The description of a checker whose database is newer than this box's. */
function newerTarget() {
  const t = target();
  t.modules = [{ ...t.modules[0]!, schema: 3 }];
  return Object.assign(t, backupVerificationTargetDigests(t));
}
const olderId = "715955bb-2dbd-4481-9746-f6d3e95a8651";
const older = {
  ...point,
  id: olderId,
  capturedAt: "2026-09-23T10:00:00.000Z",
  objectKey: `snapshots/${olderId}`,
};
const operationExpiresAt = () => new Date(Date.now() + 60 * 60_000).toISOString();
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture() {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-recovery-v2-"));
  dirs.push(stateDir);
  const calls: { action: string; body: Record<string, unknown>; payload: unknown[] }[] = [];
  let localTarget = target();
  const f = {
    stateDir,
    calls,
    localTarget: () => localTarget,
    changeTarget: () => {
      localTarget = target("d".repeat(40));
    },
    rewrite: (_action: string, result: Record<string, unknown>): Record<string, unknown> => result,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    expired: false,
  };
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const action = String(url).split("/").at(-1)!;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const payload = JSON.parse(
      Buffer.from(String(body.payload), "base64url").toString(),
    ) as unknown[];
    calls.push({ action, body, payload });
    if (f.expired && action === "status") return new Response(null, { status: 410 });
    const requestId = payload[2];
    let result: Record<string, unknown>;
    if (action === "start" || action === "status")
      result = {
        version: 2,
        requestId,
        state: action === "start" ? "awaiting_owner" : "approved",
        operationId: action === "start" ? null : requestId,
        expiresAt: f.expiresAt,
      };
    else if (action === "restored") result = { version: 2, status: "restored" };
    else if (action === "points")
      result = {
        version: 2,
        venueId: point.venueId,
        operationExpiresAt: operationExpiresAt(),
        points: [point, older],
      };
    else
      result = {
        version: 2,
        point,
        verification: verification(),
        operationExpiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        ...(action === "read"
          ? {
              location: {
                endpoint: "https://store.example.test",
                bucket: "backup",
                region: "local",
              },
              credentials: {
                accessKeyId: "access",
                secretAccessKey: "secret",
                sessionToken: "session",
              },
              recoveryKey: "archive-key",
              expiresAt: f.expiresAt,
            }
          : {}),
      };
    return Response.json(f.rewrite(action, result));
  });
  const options: CloudRecoveryOptions = {
    stateDir,
    origin,
    environment: "preproduction",
    snapshotProtocol: 2,
    target: f.localTarget,
    fetch: fetchImpl as typeof fetch,
    download: vi.fn(async (_grant, path: string) => writeFile(path, "archive")),
  };
  return {
    ...f,
    get rewrite() {
      return f.rewrite;
    },
    set rewrite(value) {
      f.rewrite = value;
    },
    get expired() {
      return f.expired;
    },
    set expired(value) {
      f.expired = value;
    },
    options,
    fetchImpl,
    saved: async () =>
      JSON.parse(await readFile(join(stateDir, "cloud/recovery.json"), "utf8")) as Record<
        string,
        unknown
      >,
  };
}

describe("older months awaiting a current check", () => {
  const month = {
    id: olderId,
    venueId: point.venueId,
    capturedAt: older.capturedAt,
    status: "unchecked",
  };
  it("keeps a pending choice separate from the saved backup and refreshes the proof on each read", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    const before = await f.saved();
    const deadline = operationExpiresAt();
    let row = month;
    f.rewrite = (action, result) =>
      action === "points"
        ? { ...result, points: [point], monthsToCheck: [row] }
        : action === "select"
          ? { version: 2, checking: olderId, operationExpiresAt: deadline }
          : result;
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const list = await client.points();
    expect(list.points?.map((p) => p.id)).toEqual([point.id]);
    expect(list.monthsToCheck).toEqual([month]);
    const pending = await client.select(olderId, point.venueId);
    expect(pending).toMatchObject({ checking: olderId, expiresAt: deadline });
    expect(pending.point).toBeUndefined();
    await expect(client.select(point.id, point.venueId)).rejects.toMatchObject(cloudUnavailable);
    clock.mockReturnValue(now + 5000);
    row = { ...month, status: "damaged" };
    expect((await client.points()).monthsToCheck).toEqual([row]);
    expect(f.calls.filter((c) => c.action === "points").map((c) => c.payload[6])).toEqual([
      now,
      now + 5000,
    ]);
    const stage = vi.fn();
    await expect(client.restore(stage, olderId)).rejects.toMatchObject({
      code: "setup.operation_conflict",
    });
    expect(stage).not.toHaveBeenCalled();
    expect(f.calls.some((c) => c.action === "read")).toBe(false);
    expect(await f.saved()).toEqual(before);
  });

  it.each([
    ["duplicate", [month, month]],
    ["missing time", [{ ...month, capturedAt: "" }]],
    ["wrong venue", [{ ...month, venueId: olderId }]],
    ["already verified", [{ ...month, id: point.id }]],
    ["unknown status", [{ ...month, status: "verified" }]],
    [
      "too many",
      Array.from({ length: 50 }, (_, i) => ({
        ...month,
        id: olderId.slice(0, -2) + String(i).padStart(2, "0"),
      })),
    ],
  ] as const)("rejects a month list with %s", async (_, rows) => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    f.rewrite = (_, result) => ({ ...result, points: [point], monthsToCheck: rows });
    await expect(client.points()).rejects.toMatchObject(cloudUnavailable);
  });
});

describe("live Cloud selection", () => {
  const source = {
    kind: "continuous",
    sourceNodeId: "c0000000-0000-4000-8000-000000000008",
    sourceDigest: "b".repeat(64),
    recoverableAt: point.capturedAt,
  };
  it("lists 50 snapshots plus a continuous copy", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient({ ...f.options, live: true });
    const points = Array.from({ length: 50 }, (_, i) => {
      const id = point.id.slice(0, -2) + String(i).padStart(2, "0");
      return { ...point, id, objectKey: "snapshots/" + id };
    });
    f.rewrite = (action, result) =>
      action === "points" ? { ...result, live: source, points, monthsToCheck: [] } : result;
    await client.start();
    expect((await client.points()).points).toHaveLength(51);
  });

  it("puts a newer scheduled backup ahead of a stalled continuous copy", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient({ ...f.options, live: true });
    const recoverableAt = "2026-09-23T12:00:00.000Z";
    f.rewrite = (action, result) =>
      action === "points"
        ? {
            ...result,
            live: { ...source, recoverableAt },
            points: [
              { ...point, retention: "weekly" },
              { ...older, retention: "monthly" },
            ],
          }
        : result;
    await client.start();
    expect((await client.points()).points).toMatchObject([
      { id: point.id, kind: "weekly" },
      { id: source.sourceDigest, capturedAt: recoverableAt, kind: "continuous" },
      { id: older.id, kind: "monthly" },
    ]);
  });
  it("renews temporary access only for the same approved live copy and location", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient({ ...f.options, live: true });
    const bucket = {
      endpoint: "https://store.example.test",
      region: "local",
      bucket: "backup",
      prefix: "streams/" + point.venueId + "/",
      accessKeyId: "access",
      secretAccessKey: "temporary-secret",
      sessionToken: "first",
      expiresAt: new Date(Date.now() + 30000).toISOString(),
    };
    let granted = source;
    let reviewed = source;
    f.rewrite = (action, result) => {
      if (action === "points") return { ...result, live: source };
      const info = { version: 2, source, operationExpiresAt: operationExpiresAt() };
      if (action === "info") return { ...info, source: reviewed };
      if (action === "select") return info;
      if (action !== "read") return result;
      const kit = { version: 2, streamId: point.venueId, pointerSignerPublicKey: "signer", bucket };
      return {
        ...info,
        source: granted,
        recoveryKit:
          "WAITRON-RECOVERY-KIT-2:" + Buffer.from(JSON.stringify(kit)).toString("base64url"),
      };
    };
    await client.start();
    await client.select(source.sourceDigest, point.venueId);
    const scratch = await mkdtemp(join(f.stateDir, "review-"));
    const requestId = (await f.saved()).requestId as string;
    const held = {
      scratch,
      requestId,
      point: { id: source.sourceDigest },
      until: Date.now() + 60000,
    };
    client.useDownloadSlot({ current: () => held, take: () => held, keep: async () => {} });
    const refused = new Error("refused answer");
    const retry = client.readLive(source.sourceDigest, () => Promise.reject(refused));
    await expect(retry).rejects.toBe(refused);
    expect((await stat(scratch)).isDirectory()).toBe(true);
    await client.readLive(source.sourceDigest, async ({ bucket: store, cloud }) => {
      expect(f.calls.at(-1)?.payload.slice(3, 5)).toEqual(["read", source.sourceDigest]);
      expect(cloud).toMatchObject({
        issuedAt: f.calls.at(-1)?.payload[6],
        streamId: point.venueId,
        pointerSignerPublicKey: "signer",
        sourceDigest: source.sourceDigest,
      });
      bucket.sessionToken = "renewed";
      expect(await store.credentials!()).toMatchObject({ sessionToken: "renewed" });
      granted = { ...source, sourceDigest: "c".repeat(64) };
      await expect(store.credentials!()).rejects.toMatchObject(cloudUnavailable);
      granted = source;
      bucket.bucket = "different";
      await expect(store.credentials!()).rejects.toMatchObject(cloudUnavailable);
    });
    bucket.bucket = "backup";
    const place = vi.fn(async () => {});
    const stage = () => client.readLive(source.sourceDigest, place, "stage");
    for (reviewed of [
      { ...source, recoverableAt: new Date(0).toISOString() },
      { ...source, sourceDigest: "a".repeat(64) },
    ]) {
      await expect(stage()).rejects.toMatchObject(cloudUnavailable);
    }
    expect(place).not.toHaveBeenCalled();
    reviewed = source;
    place.mockRejectedValueOnce(refused);
    await expect(stage()).rejects.toBe(refused);
    expect((await f.saved()).phase).toBeUndefined();
    for (const invalid of [
      { prefix: "other/" },
      { endpoint: "http://store.example.test" },
      { expiresAt: new Date(0).toISOString() },
    ]) {
      const original = { ...bucket };
      Object.assign(bucket, invalid);
      await expect(client.readLive(source.sourceDigest, async () => true)).rejects.toMatchObject(
        cloudUnavailable,
      );
      Object.assign(bucket, original);
    }
    await expect(stat(scratch)).rejects.toMatchObject({ code: "ENOENT" });
    await stage();
    expect(place).toHaveBeenCalledTimes(2);
    expect((await f.saved()).phase).toBe("staged");
    expect(JSON.stringify(await f.saved())).not.toContain("temporary-secret");
    await client.markRestored({ requestId, pointId: source.sourceDigest });
    const restarted = createCloudRecoveryClient(f.options);
    f.calls.length = 0;
    for (reviewed of [
      { ...source, sourceNodeId: olderId },
      { ...source, sourceDigest: "a".repeat(64) },
    ]) {
      await expect(restarted.reportRestored()).rejects.toMatchObject(cloudUnavailable);
      expect((await f.saved()).phase).toBe("restored");
    }
    reviewed = source;
    await restarted.reportRestored();
    expect(f.calls.map((call) => call.action)).toEqual(["info", "info", "info", "restored"]);
    expect(f.calls.at(-1)?.payload[4]).toBe(source.sourceDigest);
    expect((await f.saved()).phase).toBe("reported");
  });

  it("offers the remaining choices after a live upload and passes through expiry", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient({ ...f.options, live: true });
    await client.start();
    f.fetchImpl.mockResolvedValueOnce(new Response(null, { status: 410 }));
    expect((await client.select(source.sourceDigest, point.venueId)).state).toBe("expired");
    expect(await client.select(source.sourceDigest, point.venueId)).toMatchObject({
      selectionNotice: "stale",
      points: [{ id: point.id }, { id: older.id }],
    });
    const info = { version: 2, source, operationExpiresAt: operationExpiresAt() };
    let listed = true;
    let answer = "live";
    f.rewrite = (action, result) => {
      if (action === "points" && listed) return { ...result, live: source };
      if (action === "info" && answer === "offline") throw new Error("unavailable");
      if (action === "select" || (action === "info" && answer === "live")) return info;
      return result;
    };
    expect((await client.status()).selectionNotice).toBe("stale");
    await client.select(source.sourceDigest, point.venueId);
    answer = "snapshot";
    expect((await client.status()).selectionNotice).toBe("stale");
    answer = "offline";
    await expect(client.status()).rejects.toMatchObject(cloudUnavailable);
    listed = false;
    expect(await client.status()).toMatchObject({ selectionNotice: "stale", state: "approved" });
  });
  it("resumes a selected live copy without another listing and rejects a changed source", async () => {
    const f = await fixture();
    const options = { ...f.options, live: true };
    const client = createCloudRecoveryClient(options);
    let current = source;
    f.rewrite = (action, result) => {
      if (action === "points") return { ...result, live: source };
      if (action === "select" || action === "info")
        return { version: 2, source: current, operationExpiresAt: operationExpiresAt() };
      return result;
    };
    await client.start();
    const summary = {
      kind: "continuous",
      id: source.sourceDigest,
      venueId: point.venueId,
      capturedAt: point.capturedAt,
      modules: {},
    };
    expect((await client.points()).points?.[0]).toEqual(summary);
    await expect(client.select(source.sourceDigest, olderId)).rejects.toMatchObject(
      cloudUnavailable,
    );
    expect((await client.select(source.sourceDigest, point.venueId)).point).toEqual(summary);
    expect(f.calls.at(-1)?.payload[4]).toBe(source.sourceDigest);
    expect(await f.saved()).toMatchObject({
      pointId: source.sourceDigest,
      live: {
        sourceNodeId: source.sourceNodeId,
        recoverableAt: source.recoverableAt,
        venueId: point.venueId,
      },
    });
    f.calls.length = 0;
    const restarted = createCloudRecoveryClient(options);
    expect((await restarted.status()).point).toEqual(summary);
    expect(f.calls.map((c) => c.action)).toEqual(["status", "info"]);
    expect(f.calls[0]?.payload[8]).toBe("live");
    current = { ...source, sourceNodeId: olderId };
    await expect(restarted.status()).rejects.toMatchObject(cloudUnavailable);
    const saved = await f.saved();
    for (const change of [
      { pointId: point.id },
      { live: null },
      { snapshotVerification: verification() },
    ]) {
      await writeFile(
        join(f.stateDir, "cloud/recovery.json"),
        JSON.stringify({ ...saved, ...change }),
      );
      await refusedLocally(restarted.binding());
    }
  });

  it("resumes an existing snapshot with the original signed request even when live is enabled", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    const saved = await f.saved();
    expect(saved).not.toHaveProperty("live");
    const restarted = createCloudRecoveryClient({ ...f.options, live: true });
    expect((await restarted.status()).point?.id).toBe(point.id);
    expect(f.calls.find((c) => c.action === "status")?.payload).toHaveLength(8);
    expect(await f.saved()).toEqual(saved);
  });
});

describe("choosing the approved venue's snapshot", () => {
  it("offers the newest checked snapshot first when Cloud approval names no copy", async () => {
    const f = await fixture();
    const fetchCloud = f.options.fetch!;
    f.options.fetch = async (url, init) => {
      const response = await fetchCloud(url, init);
      return f.calls.at(-1)?.action === "info"
        ? Response.json({ error: "selection_required" }, { status: 409 })
        : response;
    };
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    const approved = await client.status();
    expect(approved.state).toBe("approved");
    expect(approved.point).toBeUndefined();
    expect(f.calls.map(({ action }) => action)).toEqual(["start", "status", "info"]);
    const list = await client.points();
    expect(list.points?.map(({ id }) => id)).toEqual([point.id, olderId]);
    expect(list.points?.[0]).toEqual({
      id: point.id,
      venueId: point.venueId,
      capturedAt: point.capturedAt,
      modules: { core: 1 },
    });
    expect(f.calls.at(-1)?.payload.slice(3, 5)).toEqual(["points", ""]);
    expect((await f.saved()).pointId).toBeUndefined();
  });

  it.each([{ verification: "unchecked" }, { venueId: olderId }])(
    "refuses a list containing a point with %j",
    async (fault) => {
      const f = await fixture();
      const client = createCloudRecoveryClient(f.options);
      await client.start();
      f.rewrite = (action, result) =>
        action === "points" ? { ...result, points: [point, { ...older, ...fault }] } : result;
      await expect(client.points()).rejects.toMatchObject(cloudUnavailable);
    },
  );

  it.each([
    { status: 400, error: "invalid_input", notice: "stale", actions: ["select", "points"] },
    { status: 403, error: "proof_required", notice: "approve_again", actions: ["select"] },
    { status: 409, error: "conflict", notice: "fixed", actions: ["select"] },
    { status: 410, error: "unavailable", notice: undefined, actions: ["select"] },
  ])("keeps the saved selection on a $status $error response", async (refusal) => {
    const f = await fixture();
    const fetchCloud = f.options.fetch!;
    f.options.fetch = async (url, init) => {
      const reply = await fetchCloud(url, init);
      return f.calls.at(-1)?.payload[4] === olderId
        ? Response.json({ error: refusal.error }, { status: refusal.status })
        : reply;
    };
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    const confirmed = await f.saved();
    f.calls.length = 0;
    const result = await client.select(olderId, point.venueId);
    expect(result.state).toBe(refusal.status === 410 ? "expired" : "approved");
    expect(result.selectionNotice).toBe(refusal.notice);
    expect(f.calls.map(({ action }) => action)).toEqual(refusal.actions);
    expect(await f.saved()).toEqual(confirmed);
  });

  it("repeats the same choice once after a lost reply and restores that archive", async () => {
    const f = await fixture();
    let lost = false,
      chosen = point;
    const fetchCloud = f.options.fetch!;
    f.options.fetch = async (url, init) => {
      const reply = await fetchCloud(url, init);
      if (f.calls.at(-1)?.action === "select" && !lost) {
        lost = true;
        throw new TypeError("connection reset after selection");
      }
      return reply;
    };
    f.rewrite = (action, result) => {
      if (action === "select") chosen = older;
      return ["select", "info", "read"].includes(action)
        ? { ...result, point: chosen, verification: verification(chosen) }
        : result;
    };
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    expect((await client.select(olderId, point.venueId)).point?.id).toBe(olderId);
    expect(
      f.calls.filter(({ action }) => action === "select").map(({ payload }) => payload[4]),
    ).toEqual([olderId, olderId]);
    const staged = vi.fn(async () => {});
    await client.restore(staged, olderId);
    expect(staged).toHaveBeenCalledWith(
      expect.objectContaining({
        managedCloud: { requestId: (await f.saved()).requestId, pointId: olderId },
        snapshotVerification: verification(older),
      }),
    );
  });

  it("allows the operator to pick again if Cloud accepted a choice but the proxy lost its reply", async () => {
    const f = await fixture();
    let chosen = point;
    let proxyLosesReply = true;
    const fetchCloud = f.options.fetch!;
    f.options.fetch = async (url, init) => {
      const reply = await fetchCloud(url, init);
      const call = f.calls.at(-1);
      return proxyLosesReply && call?.action === "select" && call.payload[4] === olderId
        ? new Response("Gateway timeout", { status: 504 })
        : reply;
    };
    f.rewrite = (action, result) => {
      if (action === "select" && f.calls.at(-1)?.payload[4] === olderId) chosen = older;
      return {
        ...result,
        ...(result.point ? { point: chosen, verification: verification(chosen) } : {}),
      };
    };
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    const confirmed = await f.saved();
    await expect(client.select(olderId, point.venueId)).rejects.toMatchObject(cloudUnavailable);
    const status = await client.status();
    expect(status).toMatchObject({ state: "approved", selectionNotice: "stale" });
    expect(status.point).toBeUndefined();
    await expect(client.preview(async () => {}, point.id)).rejects.toMatchObject(cloudUnavailable);
    expect(await f.saved()).toEqual(confirmed);
    proxyLosesReply = false;
    expect((await client.select(olderId, point.venueId)).point?.id).toBe(olderId);
    expect(await f.saved()).toMatchObject({
      pointId: olderId,
      snapshotVerification: verification(older),
    });
  });

  it("refuses a selected copy from outside the venue shown on the box", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    f.rewrite = (action, result) =>
      action === "select" ? { ...result, point: { ...point, venueId: olderId } } : result;
    await expect(client.select(point.id, point.venueId)).rejects.toMatchObject(cloudUnavailable);
    expect((await f.saved()).pointId).toBeUndefined();
  });
});

describe("target-bound snapshot recovery v2", () => {
  it("exports a strict saved-target reader and target comparator", () => {
    expect(v2.readSavedSnapshotRecoveryTarget).toBeTypeOf("function");
    expect(v2.assertSnapshotRecoveryTarget).toBeTypeOf("function");
  });
  it("binds the fresh request key, request ID and complete target before contacting Cloud", async () => {
    const f = await fixture();
    const view = await createCloudRecoveryClient(f.options).start();
    const saved = await f.saved();
    const call = f.calls[0]!;
    expect(saved).toMatchObject({
      version: 2,
      protocol: "backup-data-restore/v1",
      target: target(),
      requestId: view.requestId,
    });
    expect((await stat(join(f.stateDir, "cloud/recovery.json"))).mode & 0o777).toBe(0o600);
    expect(call.body).toEqual({
      version: 2,
      target: target(),
      payload: expect.any(String),
      signature: expect.any(String),
    });
    expect(call.payload).toEqual([
      "waitron-cloud-recovery-request-v2",
      origin,
      view.requestId,
      "start",
      saved.publicKey,
      view.code,
      target().digest,
      expect.any(Number),
    ]);
    expect(
      verify(
        null,
        Buffer.from(String(call.body.payload), "base64url"),
        createPublicKey({
          key: Buffer.from(String(saved.publicKey), "base64url"),
          type: "spki",
          format: "der",
        }),
        Buffer.from(String(call.body.signature), "base64url"),
      ),
    ).toBe(true);
    expect(JSON.stringify(view)).not.toContain(String(saved.privateKey));
    expect(await v2.readSavedSnapshotRecoveryTarget(f.stateDir)).toEqual({
      requestId: view.requestId,
      pointId: undefined,
      target: target(),
    });
  });
  it("uses bound proofs for status, select, info, read and restored and carries exact verification into the restore request", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    f.rewrite = (action, result) =>
      action === "info" ? { ...result, point: older, verification: verification(older) } : result;
    const named = await client.status();
    expect(named.point).toEqual({
      id: olderId,
      venueId: older.venueId,
      capturedAt: older.capturedAt,
      modules: { core: 1 },
    });
    expect(await f.saved()).toMatchObject({
      pointId: olderId,
      snapshotVerification: verification(older),
    });
    f.rewrite = (_action, result) => result;
    await client.select(point.id, point.venueId);
    let staged: unknown;
    await client.restore(async (request) => {
      expect(await readFile(request.artifactPath, "utf8")).toBe("archive");
      staged = request;
    }, point.id);
    const saved = await f.saved();
    expect(staged).toEqual({
      kind: "archive-file",
      artifactPath: expect.any(String),
      recoveryKey: "archive-key",
      environment: "preproduction",
      managedCloud: { requestId: saved.requestId, pointId: point.id },
      snapshotVerification: verification(),
    });
    await client.markRestored({ requestId: String(saved.requestId), pointId: point.id });
    const readTarget = vi.spyOn(verificationRuntime, "currentBackupVerificationTarget").mockClear();
    await readTarget.withImplementation(target, () =>
      reportSavedCloudRestore({
        stateDir: f.stateDir,
        origin,
        environment: "preproduction",
        fetch: f.options.fetch,
      }),
    );
    expect(readTarget).toHaveBeenCalledOnce();
    for (const call of f.calls.slice(1)) {
      const early = call.action === "status";
      expect(call.body).toEqual({
        version: 2,
        ...(early ? {} : { id: saved.requestId }),
        target: target(),
        payload: expect.any(String),
        signature: expect.any(String),
      });
      expect(call.payload).toEqual(
        early
          ? [
              "waitron-cloud-recovery-request-v2",
              origin,
              saved.requestId,
              "status",
              saved.publicKey,
              saved.code,
              target().digest,
              expect.any(Number),
            ]
          : [
              "waitron-cloud-recovery-v2",
              origin,
              saved.requestId,
              call.action,
              (
                { read: point.digest, restored: point.digest, select: point.id } as Record<
                  string,
                  string
                >
              )[call.action] ?? "",
              target().digest,
              expect.any(Number),
            ],
      );
      expect(
        verify(
          null,
          Buffer.from(String(call.body.payload), "base64url"),
          createPublicKey({
            key: Buffer.from(String(saved.publicKey), "base64url"),
            type: "spki",
            format: "der",
          }),
          Buffer.from(String(call.body.signature), "base64url"),
        ),
      ).toBe(true);
    }
    expect((await f.saved()).phase).toBe("reported");
    const legacy = createCloudRecoveryClient({
      ...f.options,
      snapshotProtocol: undefined,
      target: undefined,
    });
    expect(await legacy.replacementIdentity()).toMatchObject({
      requestId: saved.requestId,
      pointId: point.id,
      phase: "reported",
    });
  });
  it.each(["production", "preproduction"] as const)(
    "a blank box stages and reports the verified copy as %s",
    async (environment) => {
      const f = await fixture();
      vi.spyOn(verificationRuntime, "currentBackupVerificationTarget").mockImplementation(target);
      const options = { ...f.options, environment: "copy" } as const;
      await createCloudRecoveryClient(options).start();
      const client = createCloudRecoveryClient(options);
      await client.select(point.id, point.venueId);
      expect(await client.preview(async (request) => request.environment, point.id)).toBe("copy");
      await client.restore(
        (request) =>
          stageRestoreRequest(f.stateDir, request, async () => ({
            environment,
            adminVerifiers: [],
            masterKeyName: null,
          })),
        point.id,
      );
      const saved = await f.saved();
      expect(saved).toMatchObject({ environment, phase: "staged" });
      const restarted = createCloudRecoveryClient({ ...f.options, environment });
      await restarted.markRestored({ requestId: String(saved.requestId), pointId: point.id });
      await restarted.reportRestored();
      expect(await f.saved()).toMatchObject({ environment, phase: "reported" });
    },
  );
  it("a blank box retries after a stop between binding the mode and publishing the restore", async () => {
    const f = await fixture();
    vi.spyOn(verificationRuntime, "currentBackupVerificationTarget").mockImplementation(target);
    const options = { ...f.options, environment: "copy" } as const;
    const client = createCloudRecoveryClient(options);
    await client.start();
    await client.select(point.id, point.venueId);
    const stage = (request: ArchiveFileRestoreRequest<"copy">) =>
      stageRestoreRequest(f.stateDir, request, async () => ({
        environment: "production" as const,
        adminVerifiers: [],
        masterKeyName: null,
      }));
    await client.restore(stage, point.id);
    await endRestoreFlow(f.stateDir);
    const restarted = createCloudRecoveryClient(options);
    await restarted.status();
    await restarted.restore(stage, point.id);
    expect(await f.saved()).toMatchObject({ environment: "production", phase: "staged" });
  });
  it("restarts production recovery in the same environment and stages a production archive", async () => {
    const f = await fixture();
    const options = { ...f.options, environment: "production" } as const;
    await createCloudRecoveryClient(options).start();
    const restarted = createCloudRecoveryClient(options);
    expect(await restarted.status()).toMatchObject({ state: "approved", point: { id: point.id } });
    const calls = f.calls.length;
    await refusedLocally(createCloudRecoveryClient(f.options).status());
    expect(f.calls).toHaveLength(calls);
    await restarted.restore(async (request) => {
      expect(request.environment).toBe("production");
    }, point.id);
    expect(await f.saved()).toMatchObject({
      version: 2,
      environment: "production",
      phase: "staged",
    });
  });
  it("leaves a version 2 restore pending without contacting Cloud from a different build", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    await client.restore(async () => {}, point.id);
    const saved = await f.saved();
    await client.markRestored({ requestId: String(saved.requestId), pointId: point.id });
    const pending = await f.saved();
    expect(pending.phase).toBe("restored");
    f.fetchImpl.mockClear();

    await vi.spyOn(verificationRuntime, "currentBackupVerificationTarget").withImplementation(
      () => target("d".repeat(40)),
      () =>
        refusedLocally(
          reportSavedCloudRestore({
            stateDir: f.stateDir,
            origin,
            environment: "preproduction",
            fetch: f.options.fetch,
          }),
        ),
    );
    expect(f.fetchImpl).not.toHaveBeenCalled();
    expect(await f.saved()).toEqual(pending);
  });
  it.each([undefined, 1, 3])(
    "never downgrades after response negotiation version %s",
    async (version) => {
      const f = await fixture();
      f.rewrite = (_action, result) => ({ ...result, version });
      await expect(createCloudRecoveryClient(f.options).start()).rejects.toMatchObject(
        cloudUnavailable,
      );
      expect(f.calls).toHaveLength(1);
      expect((await f.saved()).version).toBe(2);
    },
  );
  it.each(["status", "info", "read", "after", "restored"])(
    "requires v2 negotiation at %s",
    async (where) => {
      const f = await fixture();
      const client = createCloudRecoveryClient(f.options);
      await client.start();
      await client.select(point.id, point.venueId);
      let infos = 0;
      f.rewrite = (action, result) => {
        if (action === "info") infos++;
        return action === where || (where === "after" && action === "info" && infos === 3)
          ? { ...result, version: 1 }
          : result;
      };
      if (where === "restored") {
        await client.restore(async () => {}, point.id);
        const s = await f.saved();
        await client.markRestored({ requestId: String(s.requestId), pointId: point.id });
        await expect(client.reportRestored()).rejects.toMatchObject(cloudUnavailable);
        expect((await f.saved()).phase).toBe("restored");
      } else {
        const stage = vi.fn(async () => {});
        await expect(client.restore(stage, point.id)).rejects.toMatchObject(cloudUnavailable);
        expect(stage).not.toHaveBeenCalled();
      }
    },
  );
  it.each([
    "missing",
    "v1",
    "extra",
    "point",
    "digest",
    "size",
    "policy",
    "request",
    "target",
    "forged-target",
  ])("refuses a %s verification descriptor before exposing the selected point", async (fault) => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    f.rewrite = (action, result) => {
      if (action !== "select") return result;
      const descriptor: Record<string, unknown> = { ...verification() };
      if (fault === "missing") delete result.verification;
      else {
        if (fault === "v1") descriptor.protocol = "backup-data-restore/v0";
        if (fault === "extra") descriptor.secret = "private";
        if (fault === "point") descriptor.pointId = "715955bb-2dbd-4481-9746-f6d3e95a8651";
        if (fault === "digest") descriptor.archiveSha256 = "2".repeat(64);
        if (fault === "size") descriptor.archiveBytes = 8;
        if (fault === "policy") descriptor.policyDigest = "2".repeat(64);
        if (fault === "request") descriptor.requestDigest = "bad";
        if (fault === "target") Object.assign(descriptor, verification(point, newerTarget()));
        if (fault === "forged-target")
          descriptor.target = {
            ...target(),
            runtime: { ...target().runtime, revision: "d".repeat(40) },
          };
        result.verification = descriptor;
      }
      return result;
    };
    await expect(
      createCloudRecoveryClient(f.options).select(point.id, point.venueId),
    ).rejects.toMatchObject(cloudUnavailable);
    expect((await f.saved()).pointId).toBeUndefined();
    expect(f.options.download).not.toHaveBeenCalled();
  });
  it.each(["read", "after"])(
    "rechecks the complete verification descriptor at %s",
    async (where) => {
      const f = await fixture();
      const client = createCloudRecoveryClient(f.options);
      await client.start();
      await client.select(point.id, point.venueId);
      let infos = 0;
      f.rewrite = (action, result) => {
        if (action === "info") infos++;
        if (action === where || (where === "after" && action === "info" && infos === 3))
          result.verification = { ...verification(), requestDigest: "2".repeat(64) };
        return result;
      };
      const stage = vi.fn(async () => {});
      await expect(client.restore(stage, point.id)).rejects.toMatchObject(cloudUnavailable);
      expect(stage).not.toHaveBeenCalled();
    },
  );
  it.each(["before-info", "during-info", "during-download"])(
    "rejects a local binary changed %s",
    async (where) => {
      const f = await fixture();
      const client = createCloudRecoveryClient(f.options);
      await client.start();
      await client.select(point.id, point.venueId);
      if (where === "before-info") f.changeTarget();
      if (where === "during-info")
        f.rewrite = (action, result) => {
          if (action === "info") f.changeTarget();
          return result;
        };
      if (where === "during-download")
        f.options.download = vi.fn(async (_grant, path) => {
          f.changeTarget();
          await writeFile(path, "archive");
        });
      const stage = vi.fn(async () => {});
      await refusedLocally(client.restore(stage, point.id));
      expect(stage).not.toHaveBeenCalled();
      expect((await f.saved()).target).toEqual(target());
    },
  );
  it("pins the complete descriptor across later status polls", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    f.rewrite = (action, result) =>
      action === "info"
        ? { ...result, verification: { ...verification(), requestDigest: "2".repeat(64) } }
        : result;
    await expect(client.status()).rejects.toMatchObject(cloudUnavailable);
    expect((await f.saved()).snapshotVerification).toEqual(verification());
  });
  it("does not qualify old v1 state or silently send v1 proofs for a saved v2 request", async () => {
    const f = await fixture();
    f.rewrite = (_action, result) => {
      const r = { ...result };
      delete r.version;
      return r;
    };
    await createCloudRecoveryClient({
      ...f.options,
      snapshotProtocol: undefined,
      target: undefined,
    }).start();
    f.calls.length = 0;
    expect(await v2.readSavedSnapshotRecoveryTarget(f.stateDir)).toBeNull();
    await refusedLocally(createCloudRecoveryClient(f.options).start());
    expect(f.calls).toEqual([]);
    await rm(join(f.stateDir, "cloud/recovery.json"));
    f.rewrite = (_action, result) => result;
    await createCloudRecoveryClient(f.options).start();
    f.calls.length = 0;
    await refusedLocally(
      createCloudRecoveryClient({
        ...f.options,
        snapshotProtocol: undefined,
        target: undefined,
      }).status(),
    );
    expect(f.calls).toEqual([]);
  });
  it.each(["extra", "protocol", "digest", "key", "phase", "point", "permissions", "size"])(
    "strictly refuses damaged v2 saved %s",
    async (fault) => {
      const f = await fixture();
      await createCloudRecoveryClient(f.options).start();
      const s = await f.saved();
      if (fault === "extra") s.extra = true;
      if (fault === "protocol") s.protocol = "v1";
      if (fault === "digest") s.target = { ...target(), digest: "0".repeat(64) };
      if (fault === "key") s.publicKey = "bad";
      if (fault === "phase") s.phase = "trading";
      if (fault === "point") s.pointId = "bad";
      if (fault === "size") s.code = "1".repeat(65536);
      await writeFile(join(f.stateDir, "cloud/recovery.json"), JSON.stringify(s));
      if (fault === "permissions") await chmod(join(f.stateDir, "cloud/recovery.json"), 0o644);
      await expect(v2.readSavedSnapshotRecoveryTarget(f.stateDir)).rejects.toThrow(unavailable);
    },
  );
  it("returns no saved target when no request exists", async () => {
    const f = await fixture();
    expect(await v2.readSavedSnapshotRecoveryTarget(f.stateDir)).toBeNull();
  });
  it("requires both opt-in and a valid locally computed target before persisting or networking", async () => {
    const f = await fixture();
    for (const options of [
      { ...f.options, target: undefined },
      { ...f.options, snapshotProtocol: undefined },
      { ...f.options, target: () => ({ ...target(), digest: "0".repeat(64) }) },
    ])
      await refusedLocally(
        Promise.resolve().then(() => createCloudRecoveryClient(options).start()),
      );
    expect(f.calls).toEqual([]);
    await expect(readFile(join(f.stateDir, "cloud/recovery.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
  it("only replaces an expired request with a fresh key and target", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    const old = await f.saved();
    f.expired = true;
    await client.startAgain();
    const next = await f.saved();
    expect(next.requestId).not.toBe(old.requestId);
    expect(next.publicKey).not.toBe(old.publicKey);
    expect(next.target).toEqual(target());
  });
  it("refuses duplicate response keys instead of accepting the last target", async () => {
    const f = await fixture();
    f.options.fetch = (async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const id = JSON.parse(Buffer.from(body.payload, "base64url").toString())[2];
      return new Response(
        '{"version":1,"version":2,"requestId":' +
          JSON.stringify(id) +
          ',"state":"awaiting_owner","operationId":null,"expiresAt":"2099-01-01T00:00:00.000Z"}',
      );
    }) as typeof fetch;
    await expect(createCloudRecoveryClient(f.options).start()).rejects.toMatchObject(
      cloudUnavailable,
    );
  });
  it.each(["duplicate", "downgrade"])("refuses %s saved protocol keys", async (fault) => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    const raw = await readFile(join(f.stateDir, "cloud/recovery.json"), "utf8");
    await writeFile(
      join(f.stateDir, "cloud/recovery.json"),
      fault === "duplicate"
        ? raw.replace('"version":2', '"version":1,"version":2')
        : raw.replace('"version":2', '"version":1'),
    );
    await expect(v2.readSavedSnapshotRecoveryTarget(f.stateDir)).rejects.toThrow(unavailable);
  });
  it("accepts this box's own description and refuses a malformed one", () => {
    expect(() =>
      v2.assertSnapshotRecoveryTarget(verification() as v2.SnapshotRecoveryVerification, target()),
    ).not.toThrow();
    expect(() =>
      v2.assertSnapshotRecoveryTarget(
        { ...verification(), target: null } as unknown as v2.SnapshotRecoveryVerification,
        target(),
      ),
    ).toThrow(unavailable);
  });
  describe("a copy checked by a build whose description is not this box's own", () => {
    const module = (name: string, over: Partial<BackupTargetModule> = {}): BackupTargetModule => ({
      ...target().modules[0]!,
      name,
      migrationTable: `__${name}`,
      ...over,
    });
    const describedBy = (
      modules: readonly BackupTargetModule[],
      runtime = { release: "older", revision: "d".repeat(40), fingerprint: "e".repeat(64) },
    ): BackupVerificationTarget => ({
      version: 1,
      runtime,
      modules,
      ...backupVerificationTargetDigests({ runtime, modules }),
    });
    const box = describedBy([module("core"), module("payments")], target().runtime);
    const checkedBy = (
      core: Partial<BackupTargetModule>,
      payments: Partial<BackupTargetModule> = {},
    ) => describedBy([module("core", core), module("payments", payments)]);
    const accepts = (checker: BackupVerificationTarget) => {
      try {
        v2.assertSnapshotRecoveryTarget(
          verification(point, checker) as v2.SnapshotRecoveryVerification,
          box,
        );
        return true;
      } catch (error) {
        expect(error).toMatchObject({ message: unavailable });
        return false;
      }
    };

    it("accepts the same database from another release", () => {
      expect(accepts(checkedBy({}))).toBe(true);
    });
    it("accepts a lower number in one module, whose data checks then differ", () => {
      expect(accepts(checkedBy({ schema: 1, policyDigest: "c".repeat(64) }))).toBe(true);
    });
    it("accepts a module only this box has", () => {
      expect(accepts(describedBy([module("core")]))).toBe(true);
    });
    it("refuses a module this box lacks", () => {
      expect(accepts(describedBy([module("core"), module("payments"), module("workforce")]))).toBe(
        false,
      );
    });
    it("refuses a higher number in one module beside a lower one in another", () => {
      expect(accepts(checkedBy({ schema: 1 }, { schema: 3 }))).toBe(false);
    });
    it("refuses other migration contents under the same number beside a lower number in another module", () => {
      expect(accepts(checkedBy({ schema: 1 }, { migrationDigest: "c".repeat(64) }))).toBe(false);
    });
    it("refuses other data checks under the same number", () => {
      expect(accepts(checkedBy({ policyDigest: "c".repeat(64) }))).toBe(false);
    });
    it.each<Partial<BackupTargetModule>>([
      { packageVersion: "1.2.4" },
      { requires: { payments: "*" } },
      { migrationTable: "__renamed" },
      { semanticsVersion: 2 },
    ])("refuses %j even under a lower number", (other) => {
      expect(accepts(checkedBy(other))).toBe(false);
      expect(accepts(checkedBy({ schema: 1, ...other }))).toBe(false);
    });

    it("saves the checker's description beside this box's own, signs with this box's own and hands on the checker's", async () => {
      const f = await fixture();
      const checker = describedBy([
        { ...target().modules[0]!, schema: 1, migrationDigest: "c".repeat(64) },
      ]);
      const descriptor = verification(point, checker);
      f.rewrite = (_action, result) =>
        result.verification ? { ...result, verification: descriptor } : result;
      const client = createCloudRecoveryClient(f.options);
      await client.start();
      await client.select(point.id, point.venueId);
      const stage = vi.fn(async () => {});
      await client.restore(stage, point.id);
      expect(stage).toHaveBeenCalledWith(
        expect.objectContaining({ snapshotVerification: descriptor }),
      );
      const { requestId } = await client.binding();
      await client.markRestored({ requestId, pointId: point.id });
      await client.reportRestored();
      expect(await f.saved()).toMatchObject({
        target: target(),
        snapshotVerification: descriptor,
        phase: "reported",
      });
      expect(f.calls.at(-1)!.action).toBe("restored");
      expect(f.calls.every(({ payload }) => payload.at(-2) === target().digest)).toBe(true);
    });
  });
  it("admits the bounded complete composition beyond the old v1 state and response limits", async () => {
    const f = await fixture();
    const t = target();
    t.modules = Array.from({ length: 32 }, (_, i) => ({
      ...t.modules[0]!,
      name: `owner-${i}`,
      migrationTable: `__owner_${i}`,
    }));
    Object.assign(t, backupVerificationTargetDigests(t));
    f.options.target = () => t;
    f.rewrite = (_action, result) => ({
      ...result,
      ...(result.verification
        ? { verification: { ...verification(), target: t, policyDigest: t.policyDigest } }
        : {}),
    });
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    await client.select(point.id, point.venueId);
    expect((await stat(join(f.stateDir, "cloud/recovery.json"))).size).toBeGreaterThan(16384);
    const saved = await v2.readSavedSnapshotRecoveryTarget(f.stateDir);
    expect(saved?.target.modules).toHaveLength(32);
    let staged = false;
    await client.restore(async () => {
      staged = true;
    }, point.id);
    expect(staged).toBe(true);
  });
  it("bounds v2 responses before selected-point acceptance", async () => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    f.rewrite = (_action, result) => ({ ...result, padding: "x".repeat(65536) });
    await expect(createCloudRecoveryClient(f.options).status()).rejects.toMatchObject(
      cloudUnavailable,
    );
  });
  it("keeps unreadable restore state and sends no completion", async () => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    const recoveryFile = join(f.stateDir, "cloud/recovery.json");
    await writeFile(recoveryFile, "{");
    f.calls.length = 0;
    await refusedLocally(reportSavedCloudRestore(f.options));
    expect(f.calls).toEqual([]);
    expect(await readFile(recoveryFile, "utf8")).toBe("{");
  });
  it("refuses a saved production recovery written in the legacy format", async () => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    const saved = await f.saved();
    delete saved.protocol;
    delete saved.target;
    const path = join(f.stateDir, "cloud/recovery.json");
    await writeFile(path, JSON.stringify({ ...saved, version: 1, environment: "production" }));
    await expect(v2.readCloudRecoveryState(f.stateDir)).rejects.toThrow(unavailable);
  });

  it("preserves v1 request and completion proof bytes without target fields", async () => {
    const f = await fixture();
    const options = { ...f.options, snapshotProtocol: undefined, target: undefined };
    const client = createCloudRecoveryClient(options);
    await client.start();
    await client.restore(async () => {}, point.id);
    const saved = await f.saved();
    await client.markRestored({ requestId: String(saved.requestId), pointId: point.id });
    const readTarget = vi.spyOn(verificationRuntime, "currentBackupVerificationTarget").mockClear();
    await reportSavedCloudRestore(options);
    expect(readTarget).not.toHaveBeenCalled();
    for (const call of f.calls) {
      const early = call.action === "start" || call.action === "status";
      expect(call.body).toEqual({
        ...(!early ? { id: saved.requestId } : {}),
        payload: expect.any(String),
        signature: expect.any(String),
      });
      expect(call.payload).toEqual(
        early
          ? [
              "waitron-cloud-recovery-request-v1",
              origin,
              saved.requestId,
              call.action,
              saved.publicKey,
              saved.code,
              expect.any(Number),
            ]
          : [
              "waitron-cloud-recovery-v1",
              origin,
              saved.requestId,
              call.action,
              ["read", "restored"].includes(call.action) ? point.digest : "",
              expect.any(Number),
            ],
      );
    }
    expect(saved).toMatchObject({ version: 1 });
    expect(saved.target).toBeUndefined();
  });
  it("accepts an approved point at the 5 GiB encrypted limit", async () => {
    expect(
      v2.readSnapshotRecoveryVerification({ ...verification(), archiveBytes: 5_368_709_120 }),
    ).toMatchObject({ archiveBytes: 5_368_709_120 });
    expect(() =>
      v2.readSnapshotRecoveryVerification({ ...verification(), archiveBytes: 5_368_709_121 }),
    ).toThrow(unavailable);
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    f.rewrite = (action, result) =>
      action === "select"
        ? {
            ...result,
            point: { ...point, size: 5_368_709_120 },
            verification: { ...verification(), archiveBytes: 5_368_709_120 },
          }
        : result;
    await expect(client.select(point.id, point.venueId)).resolves.toMatchObject({
      state: "approved",
      point: { id: point.id },
    });
  });

  it.each(["empty", "fraction", "negative", "over-limit", "non-number", "bad-hash", "bad-point"])(
    "refuses verification archive %s",
    async (fault) => {
      const f = await fixture();
      await createCloudRecoveryClient(f.options).start();
      f.rewrite = (action, result) => {
        if (action !== "select") return result;
        const v: Record<string, unknown> = { ...verification() };
        if (fault === "empty") v.archiveBytes = 0;
        if (fault === "fraction") v.archiveBytes = 7.5;
        if (fault === "negative") v.archiveBytes = -1;
        if (fault === "over-limit") v.archiveBytes = 5_368_709_121;
        if (fault === "non-number") v.archiveBytes = "7";
        if (fault === "bad-hash") v.archiveSha256 = "bad";
        if (fault === "bad-point") v.pointId = "bad";
        return {
          ...result,
          point: fault === "over-limit" ? { ...point, size: v.archiveBytes } : point,
          verification: v,
        };
      };
      await expect(
        createCloudRecoveryClient(f.options).select(point.id, point.venueId),
      ).rejects.toMatchObject(cloudUnavailable);
    },
  );
  it.each([
    "null",
    "version",
    "origin",
    "environment",
    "request",
    "code-type",
    "code-value",
    "public-key",
    "private-key",
    "expiry",
    "phase-without-point",
    "point-without-verification",
    "verification-without-point",
    "wrong-verification-target",
    "wrong-verification-point",
  ])("refuses saved %s before returning target identity", async (fault) => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    const s = await f.saved();
    if (fault === "version") s.version = 3;
    if (fault === "origin") s.origin = null;
    if (fault === "environment") s.environment = "test";
    if (fault === "request") s.requestId = "bad";
    if (fault === "code-type") s.code = 12345678;
    if (fault === "code-value") s.code = "123";
    if (fault === "public-key") s.publicKey = null;
    if (fault === "private-key") s.privateKey = null;
    if (fault === "expiry") s.expiresAt = "bad";
    if (fault === "phase-without-point") s.phase = "staged";
    if (fault === "point-without-verification") s.pointId = point.id;
    if (fault === "verification-without-point") s.snapshotVerification = verification();
    if (fault === "wrong-verification-target") {
      s.snapshotVerification = verification(point, newerTarget());
      s.pointId = point.id;
    }
    if (fault === "wrong-verification-point") {
      s.snapshotVerification = verification();
      s.pointId = "715955bb-2dbd-4481-9746-f6d3e95a8651";
    }
    await writeFile(
      join(f.stateDir, "cloud/recovery.json"),
      JSON.stringify(fault === "null" ? null : s),
    );
    await expect(v2.readSavedSnapshotRecoveryTarget(f.stateDir)).rejects.toThrow(unavailable);
  });
  it("refuses a changed local binary before contacting Cloud again", async () => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    await client.start();
    f.calls.length = 0;
    f.changeTarget();
    await refusedLocally(client.status());
    expect(f.calls).toEqual([]);
  });
  it("refuses a target that cannot fit its saved approval before creating a request", async () => {
    const f = await fixture();
    const t = target();
    const names = Array.from({ length: 32 }, (_, i) => `owner-${i}`);
    t.modules = names.map((name, i) => ({
      ...t.modules[0]!,
      name,
      migrationTable: `__owner_${i}`,
      requires: Object.fromEntries(
        names.filter((other) => other !== name).map((other) => [other, "1".repeat(16)]),
      ),
    }));
    Object.assign(t, backupVerificationTargetDigests(t));
    f.options.target = () => t;
    await refusedLocally(createCloudRecoveryClient(f.options).start());
    expect(f.calls).toEqual([]);
    await expect(readFile(join(f.stateDir, "cloud/recovery.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
  it("keeps private state bounded when a permitted-size response would overflow it", async () => {
    const f = await fixture();
    f.rewrite = (_action, result) => ({ ...result, expiresAt: "2099-01-01" + " ".repeat(65000) });
    await refusedLocally(createCloudRecoveryClient(f.options).start());
    const saved = await f.saved();
    expect(saved.expiresAt).toBeUndefined();
    expect((await stat(join(f.stateDir, "cloud/recovery.json"))).size).toBeLessThanOrEqual(65536);
  });
});

it.each([false, true])(
  "starts a fresh Cloud recovery after discarding a restore, marked restored=%s",
  async (marked) => {
    const f = await fixture();
    const client = createCloudRecoveryClient(f.options);
    const original = await client.start();
    await client.select(point.id, point.venueId);
    const venueDir = join(f.stateDir, "venue");
    await mkdir(venueDir);
    const password = "backup administrator password";
    await client.restore(async () => {
      await publishRestoreFlow(f.stateDir, { version: 1, phase: "placing" }, async (dir) => {
        await writeFile(join(dir, "admin-verifiers"), JSON.stringify([hashPassword(password)]));
      });
    }, point.id);
    if (marked) await client.markRestored({ requestId: original.requestId, pointId: point.id });
    await writeFile(join(f.stateDir, "flows/restore/record.json"), "broken");
    const app = recoveryApp({
      knownSecrets: NO_SECRETS,
      state: { ...FRESH, level: "recovery" },
      logDir: f.stateDir,
      onRetry: async () => {},
      restore: { roots: { stateDir: f.stateDir, venueDir }, onFinished: async () => {} },
    });
    const socket = new TLSSocket(new Socket());
    try {
      const answer = await app.request(
        "https://box.test/recovery-api/restore/discard",
        {
          method: "POST",
          headers: { Origin: "https://box.test" },
          body: new URLSearchParams({ choice: "move", password }),
        },
        { incoming: { socket } },
      );
      expect(answer.status).toBe(200);
      const next = await client.start();
      expect(next.requestId).not.toBe(original.requestId);
      expect(next.state).toBe("awaiting_owner");
    } finally {
      socket.destroy();
    }
  },
);

it.each([{ version: 1 }, { version: 2 }])(
  "refuses a saved list-valued phase in version $version",
  async ({ version }) => {
    const f = await fixture();
    await createCloudRecoveryClient(f.options).start();
    const saved = await f.saved();
    saved.version = version;
    if (version === 1) {
      delete saved.protocol;
      delete saved.target;
    } else {
      saved.pointId = point.id;
      saved.snapshotVerification = verification();
    }
    const path = join(f.stateDir, "cloud/recovery.json");
    await writeFile(path, JSON.stringify(saved));
    await expect(v2.readCloudRecoveryState(f.stateDir)).resolves.toMatchObject({ version });
    saved.phase = ["staged"];
    await writeFile(path, JSON.stringify(saved));
    await expect(v2.readCloudRecoveryState(f.stateDir)).rejects.toThrow(unavailable);
  },
);

it.each([
  { bytes: 65536, accepted: true },
  { bytes: 65537, accepted: false },
])(
  "bounds streamed recovery JSON before strict parsing at $bytes bytes",
  async ({ bytes, accepted }) => {
    const f = await fixture();
    const original = f.options.fetch!;
    let cancelled = false;
    f.options.fetch = (async (url, init) => {
      const response = await original(url, init);
      const text = await response.text();
      let sent = false;
      return new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              if (sent) controller.close();
              else {
                sent = true;
                controller.enqueue(Buffer.from(text + " ".repeat(bytes - Buffer.byteLength(text))));
              }
            },
            cancel() {
              cancelled = true;
            },
          },
          { highWaterMark: 0 },
        ),
      );
    }) as typeof fetch;
    const result = createCloudRecoveryClient(f.options).start();
    if (accepted) expect((await result).state).toBe("awaiting_owner");
    else {
      await expect(result).rejects.toMatchObject(cloudUnavailable);
      expect(cancelled, "the HTTP cap must cancel before the strict JSON parser runs").toBe(true);
    }
  },
);

describe("the approved Cloud download", () => {
  const other = {
    artifactPath: "other",
    byteLength: 1,
    fields: new Map<string, string>(),
    dispose: async () => {},
  };
  async function selected() {
    const f = await fixture();
    const options = f.options;
    const client = createCloudRecoveryClient(options);
    const preparation = createSetupRecoveryPreparation({
      cloudRecovery: client,
      stateDir: options.stateDir,
      venueDir: "/unused/venue",
      stagingDir: options.stateDir,
      modules: [],
      migrationsRoot: null,
      coordinator: createFirstSetupCoordinator(),
      bucket: { litestreamBin: "/unused", now: () => new Date(), log: () => {} },
    });
    await client.start();
    await client.select(point.id, point.venueId);
    return { f, client, preparation };
  }
  async function reviewed() {
    const { f, client, preparation } = await selected();
    const file = await client.preview(async (request) => request.artifactPath, point.id);
    return { f, client, file, preparation };
  }

  it("downloads once through Review and restore but uses fresh authority each time", async () => {
    const { f, client, file } = await reviewed();
    await client.preview(async (request) => {
      expect(await readFile(request.artifactPath, "utf8")).toBe("archive");
    }, point.id);
    f.rewrite = (action, result) =>
      action === "read" ? { ...result, recoveryKey: "fresh" } : result;
    await client.restore(async (request) => {
      expect(request.recoveryKey).toBe("fresh");
      expect(await readFile(request.artifactPath, "utf8")).toBe("archive");
    }, point.id);
    expect(f.options.download).toHaveBeenCalledOnce();
    await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each(["revoked", "changed", "cancelled", "damaged", "checker"])(
    "discards the reviewed download when %s and obtains a new grant on retry",
    async (fault) => {
      const { f, client, file } = await reviewed();
      await expect(readFile(file, "utf8")).resolves.toBe("archive");
      const stop = new AbortController();
      if (fault === "revoked") f.expired = true;
      if (fault === "changed")
        f.rewrite = (action, result) =>
          action === "info"
            ? { ...result, point: older, verification: verification(older) }
            : result;
      if (fault === "checker")
        f.rewrite = (action, result) =>
          action === "info" ? { ...result, verification: null } : result;
      if (fault === "cancelled") stop.abort();
      if (fault === "damaged") await writeFile(file, "invalid");
      const use = vi.fn(async () => {});
      await expect(client.preview(use, point.id, stop.signal)).rejects.toThrow();
      expect(use).not.toHaveBeenCalled();
      await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
      f.expired = false;
      f.rewrite = (action, result) =>
        action === "read" ? { ...result, recoveryKey: "retry" } : result;
      await client.restore(async (request) => {
        expect(request.recoveryKey).toBe("retry");
      }, point.id);
      expect(f.options.download).toHaveBeenCalledTimes(2);
    },
  );

  it("retries the approval check after a download without repeating the transfer", async () => {
    const { f, client } = await selected();
    f.options.download = vi.fn(async (_grant, file) => {
      await writeFile(file, "archive");
      if (vi.mocked(f.options.download!).mock.calls.length === 1)
        f.fetchImpl.mockResolvedValueOnce(new Response(null, { status: 503 }));
    });
    const stage = vi.fn(async () => {});
    await expect(client.restore(stage, point.id)).rejects.toMatchObject(cloudUnavailable);
    expect(stage).not.toHaveBeenCalled();
    await client.restore(stage, point.id);
    expect(f.options.download).toHaveBeenCalledOnce();
  });

  it.each(["offline", 503, 429, 408, "reset"] as const)(
    "keeps the file through one failed status check (%s)",
    async (fault) => {
      const { f, client } = await reviewed();
      if (fault === "offline") f.fetchImpl.mockRejectedValueOnce(new Error("offline"));
      else if (fault === "reset") {
        const stream = new ReadableStream({ start: (c) => c.error(new Error("reset")) });
        f.fetchImpl.mockResolvedValueOnce(new Response(stream));
      } else f.fetchImpl.mockResolvedValueOnce(new Response(null, { status: fault }));
      await expect(client.status()).rejects.toMatchObject(cloudUnavailable);
      await client.restore(async (request) => {
        expect(await readFile(request.artifactPath, "utf8")).toBe("archive");
      }, point.id);
      expect(f.options.download).toHaveBeenCalledOnce();
    },
  );

  it.each(["promotion.break_glass_invalid", "restore.stream_source_live"])(
    "keeps verified bytes when Review refuses %s",
    async (code) => {
      const { f, client } = await selected();
      if (code === "restore.stream_source_live") await client.preview(async () => {}, point.id);
      await expect(
        client.preview(async () => {
          throw Object.assign(new Error(code), { code });
        }, point.id),
      ).rejects.toMatchObject({ code });
      await client.preview(async () => {}, point.id);
      await client.restore(async () => {}, point.id);
      expect(f.options.download).toHaveBeenCalledOnce();
    },
  );

  it.each(["clear", "replace", "select", "restart", "abort during review"])(
    "drops the Cloud download on %s",
    async (action) => {
      const { f, client, file, preparation } = await reviewed();
      if (action === "abort during review") {
        const stop = new AbortController();
        await client.preview(async () => stop.abort(), point.id, stop.signal);
      }
      if (action === "clear") await preparation.clearStaged();
      if (action === "replace") await preparation.keepDownload(other);
      if (action === "select") {
        f.rewrite = (name, result) =>
          name === "select"
            ? { ...result, point: older, verification: verification(older) }
            : result;
        await client.select(older.id, point.venueId);
      }
      if (action === "restart") {
        f.expired = true;
        await client.startAgain();
      }
      await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
      await preparation.clearStaged();
    },
  );

  it("drops the reviewed archive when reopening setup shows approval is pending", async () => {
    const { client, file } = await reviewed();
    expect((await client.start()).state).toBe("awaiting_owner");
    await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("does not lose the Review refusal when the replaced file fails to delete", async () => {
    const { client, preparation } = await reviewed();
    await preparation.keepDownload({
      ...other,
      dispose: async () => Promise.reject(new Error("cleanup")),
    });
    const refuse = async () => Promise.reject(new Error("key"));
    await expect(client.preview(refuse, point.id)).rejects.toThrow("key");
    await preparation.clearStaged();
  });

  it.each(["clock jump", "operation deadline"])("expires the download on %s", async (reason) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      const { f, client } = await selected();
      const jump = reason === "clock jump";
      const operationExpiresAt = new Date(Date.now() + (jump ? 7200000 : 600000)).toISOString();
      f.rewrite = (action, result) => ({
        ...result,
        operationExpiresAt,
        ...(action === "read" ? { expiresAt: operationExpiresAt } : {}),
      });
      const file = await client.preview(async (request) => request.artifactPath, point.id);
      expect(await readFile(file, "utf8")).toBe("archive");
      if (jump) {
        vi.setSystemTime(Date.now() + 3600001);
        await client.restore(async () => {}, point.id);
        expect(f.options.download).toHaveBeenCalledTimes(2);
      } else await vi.advanceTimersByTimeAsync(600001);
      await vi.waitFor(async () => {
        await expect(stat(file)).rejects.toMatchObject({ code: "ENOENT" });
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
