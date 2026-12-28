import { savedBackupConfirmation, saveBackupConfirmation } from "./backup-confirmation.js";
import { AppError } from "@waitron/shared";
import { gunzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { CloudConnectionStatus } from "./cloud-client.js";
import type { CloudCaptureGrant, CloudCaptureMetadata, CloudCapturePoint } from "./cloud-backup.js";
import type { ScheduleClock } from "./backup-schedule.js";
import { createCloudArchiveTarget } from "./cloud-archive-target.js";
import { decryptArtifactAsync } from "./artifact-cipher.js";
const roots: string[] = [];
const unavailable = { stored: false, errorCode: "cloud.unavailable" };
const failed = { stored: false, errorCode: "unknown" };
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "cloud-snapshot-"));
  roots.push(root);
  const installationId = randomUUID(),
    venueId = randomUUID();
  let now = Date.parse("2026-09-24T12:00:00Z"),
    primary = true,
    lostReply = false;
  let captures = 0;
  const points = new Map<string, CloudCapturePoint>(),
    uploaded = new Map<string, Buffer>();
  const reservations: string[] = [],
    uploads: string[] = [];
  const status: CloudConnectionStatus = {
    state: "complete",
    code: "",
    environment: "test",
    registration: {
      installationId,
      venueId,
      organisationId: randomUUID(),
      legalBusinessId: randomUUID(),
    },
    installation: {
      state: "active",
      revision: 1,
      lastContactAt: null,
      leaseExpiresAt: null,
      services: [
        {
          service: "retained_snapshots",
          state: "ready",
          health: "unknown",
          failure: null,
          observedAt: null,
        },
      ],
    },
  };
  const connection = {
    async status() {
      return status;
    },
    async reserveCapture(id: string): Promise<CloudCaptureGrant> {
      reservations.push(id);
      return {
        id,
        installationId,
        venueId,
        keyVersion: 1,
        location: { endpoint: "https://storage.example", bucket: "venue", region: "local" },
        incomingKey: "incoming/" + id,
        recoveryKey: "secret-key",
        credentials: {
          accessKeyId: "private-access-id",
          secretAccessKey: "private-access-secret",
          sessionToken: "private-session-token",
        },
        expiresAt: new Date(now + 900000).toISOString(),
      };
    },
    async publishCapture(id: string, metadata: CloudCaptureMetadata): Promise<CloudCapturePoint> {
      if (points.has(id)) return points.get(id)!;
      const bytes = uploaded.get(id);
      if (!bytes) throw Error("not uploaded");
      expect(metadata.digest).toBe(createHash("sha256").update(bytes).digest("hex"));
      const point = {
        ...metadata,
        id,
        installationId,
        venueId,
        keyVersion: 1,
        verification: "pending" as const,
      };
      points.set(id, point);
      if (lostReply) {
        lostReply = false;
        throw Error("lost response");
      }
      return point;
    },
  };
  const clock: ScheduleClock = {
    timeZone: "Europe/Madrid",
    dayCutover: "04:00",
    cutoverChanges: [],
  };
  const deps = {
    stateDir: root,
    connection,
    sourceNodeId: randomUUID(),
    isPrimary: () => primary,
    now: () => new Date(now),
    async upload(grant: CloudCaptureGrant, file: string) {
      uploaded.set(grant.id, await readFile(file));
      uploads.push(grant.id);
    },
  };
  function input(signal = new AbortController().signal) {
    const at = new Date(now);
    const staged = Buffer.from("staged archive " + at.toISOString());
    return {
      at,
      clock,
      signal,
      plaintextBytes: staged.length,
      modules: { core: 1 },
      async *entries() {
        captures++;
        yield staged;
      },
    };
  }
  return {
    root,
    deps,
    status,
    points,
    uploaded,
    reservations,
    uploads,
    input,
    advance: (ms: number) => {
      now += ms;
    },
    primary: (v: boolean) => {
      primary = v;
    },
    loseReply: () => {
      lostReply = true;
    },
    captures: () => captures,
  };
}
it("keeps exact encrypted bytes across a failed upload and restart, without persisting secrets", async () => {
  const f = await fixture();
  let fail = true;
  const upload = f.deps.upload;
  f.deps.upload = async (g, p) => {
    if (fail) throw Error("network");
    await upload(g, p);
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual({
    stored: false,
    errorCode: "unknown",
  });
  expect(f.captures()).toBe(1);
  const files = await readdir(join(f.root, "cloud/snapshots"));
  expect(files.sort()).toEqual(["archive.enc", "state.json"]);
  const saved = await readFile(join(f.root, "cloud/snapshots/state.json"), "utf8");
  expect(saved).not.toContain("secret-key");
  for (const secret of ["private-access-id", "private-access-secret", "private-session-token"])
    expect(saved).not.toContain(secret);
  const bytes = await readFile(join(f.root, "cloud/snapshots/archive.enc"));
  fail = false;
  f.advance(60_000);
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(f.captures()).toBe(2);
  expect(f.uploaded.get(f.reservations[0]!)).toEqual(bytes);
  expect(f.points.size).toBe(2);
  const [old, fresh] = [...f.points.keys()];
  expect(f.reservations).toEqual([old, old, fresh]);
  expect(f.uploads).toEqual([old, fresh]);
  expect(gunzipSync(await decryptArtifactAsync(f.uploaded.get(fresh!)!, "secret-key"))).toEqual(
    Buffer.from("staged archive 2026-09-24T12:01:00.000Z"),
  );
  expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual(["state.json"]);
});
it("discards a refused oversized file without packing again on the same retry", async () => {
  const f = await fixture();
  f.deps.upload = async () => {
    throw Error("offline");
  };
  const target = createCloudArchiveTarget(f.deps);
  await target.store(f.input());
  f.deps.upload = async () => {
    throw new AppError("cloud.unavailable", {}, { reason: "archive_too_large" });
  };
  expect(await target.store(f.input())).toEqual(unavailable);
  expect(f.captures()).toBe(1);
  expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual(["state.json"]);
  expect(await target.readCaptureState?.()).toMatchObject({ pending: false });
});

it("reconciles a lost publication reply after expiry without requesting another grant", async () => {
  const f = await fixture();
  f.loseReply();
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual({
    stored: false,
    errorCode: "unknown",
  });
  const pending = [...f.points.keys()][0]!;
  f.advance(25 * 3600000);
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(f.points.size).toBe(2);
  expect(f.reservations).toEqual([pending, [...f.points.keys()][1]]);
  expect(f.uploads).toEqual(f.reservations);
  expect(f.captures()).toBe(2);
});
it.each(["test", "production"] as const)(
  "retries %s publication without another grant or upload for the old capture",
  async (environment) => {
    const f = await fixture();
    f.status.environment = environment;
    const publish = f.deps.connection.publishCapture;
    f.deps.connection.publishCapture = async () => {
      throw Error("publication unavailable");
    };
    for (let n = 0; n < 3; n++)
      await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual({
        stored: false,
        errorCode: "unknown",
      });
    expect(f.uploads).toEqual(f.reservations);
    expect(f.reservations).toHaveLength(1);
    expect(f.captures()).toBe(1);
    f.deps.connection.publishCapture = publish;
    await createCloudArchiveTarget(f.deps).store(f.input());
    expect(f.points.size).toBe(2);
    expect(f.reservations).toEqual([...f.points.keys()]);
    expect(f.uploads).toEqual(f.reservations);
  },
);

it("refuses a Cloud Demo even if its snapshot service is ready", async () => {
  const f = await fixture();
  f.status.demo = true;
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual({
    stored: false,
    errorCode: "cloud.unavailable",
  });
  expect(f.captures()).toBe(0);
  expect(f.reservations).toEqual([]);
});

it("refuses an archive whose expanded size is over 20 GiB before reserving", async () => {
  const f = await fixture();
  await expect(
    createCloudArchiveTarget(f.deps).store({
      ...f.input(),
      plaintextBytes: 21_474_836_481,
    }),
  ).resolves.toEqual({ stored: false, errorCode: "cloud.unavailable" });
  expect(f.captures()).toBe(0);
  expect(f.reservations).toEqual([]);
});

it("records cloud.unavailable with no connection", async () => {
  const f = await fixture();
  await expect(
    createCloudArchiveTarget({ ...f.deps, connection: undefined }).store(f.input()),
  ).resolves.toEqual({ stored: false, errorCode: "cloud.unavailable" });
  expect(f.captures()).toBe(0);
});

it("counts the fixed overhead and a waiting ciphertext in the space needed", async () => {
  const f = await fixture();
  f.deps.upload = async () => {
    throw Error("offline");
  };
  const target = createCloudArchiveTarget(f.deps);
  await expect(target.roomNeeded(20 * 1024 ** 3)).resolves.toBe(5 * 1024 ** 3);
  await expect(target.roomNeeded(20 * 1024 ** 3 + 1)).resolves.toBe(0);
  await expect(target.roomNeeded(10)).resolves.toBe(92);
  await target.store(f.input());
  const waiting = await readFile(join(f.root, "cloud/snapshots/archive.enc"));
  await expect(target.roomNeeded(10)).resolves.toBe(92 + waiting.length);
});

it("retains the confirmed time when a replacement Cloud registration cannot upload", async () => {
  const f = await fixture();
  const target = createCloudArchiveTarget({
    ...f.deps,
    onConfirmed: (at: string) => saveBackupConfirmation(f.root, at, () => {}),
  });
  const first = f.input();
  await target.store(first);
  f.advance(86400000);
  f.status.registration!.installationId = randomUUID();
  expect((await target.store(f.input())).stored).toBe(false);
  expect(await target.readLastStoredAt?.()).toBeNull();
  expect(await savedBackupConfirmation(f.root)).toBe(first.at.toISOString());
});

it("labels the first capture of a month monthly and later captures daily", async () => {
  const f = await fixture();
  const w = createCloudArchiveTarget(f.deps);
  await w.store(f.input());
  expect(await createCloudArchiveTarget(f.deps).readCaptureState?.()).toEqual({
    storedAt: f.input().at.getTime(),
    pending: false,
  });
  expect([...f.points.values()].map((p) => p.retention)).toEqual(["monthly"]);
  f.advance(86400000);
  await w.store(f.input());
  expect([...f.points.values()].map((p) => p.retention)).toEqual(["monthly", "daily"]);
  f.advance(9 * 86400000);
  await w.store(f.input());
  expect([...f.points.values()].map((p) => p.retention)).toEqual(["monthly", "daily", "monthly"]);
  expect(f.captures()).toBe(3);
});
it("does not capture for secondary, unconfigured or revoked installations", async () => {
  const f = await fixture();
  const w = createCloudArchiveTarget(f.deps);
  f.primary(false);
  await w.store(f.input());
  f.primary(true);
  f.status.installation!.services[0]!.state = "unconfigured";
  await w.store(f.input());
  f.status.installation!.services[0]!.state = "ready";
  f.status.installation!.state = "revoked";
  await w.store(f.input());
  expect(f.captures()).toBe(0);
  expect(f.reservations).toEqual([]);
});
it("discards an expired unpublished capture and creates a fresh archive", async () => {
  const f = await fixture();
  const upload = f.deps.upload;
  f.deps.upload = async () => {
    throw Error("network");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  f.advance(25 * 3600000);
  f.deps.upload = upload;
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(f.captures()).toBe(2);
  expect(new Set(f.reservations).size).toBe(2);
  expect(f.points.size).toBe(1);
});
it("serialises stores and stops before upload if the primary role changes during capture", async () => {
  const f = await fixture();
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const input = f.input();
  const target = createCloudArchiveTarget(f.deps);
  const first = target.store({
    ...input,
    async *entries() {
      entered();
      await gate;
      f.primary(false);
      yield* input.entries();
    },
  });
  await started;
  try {
    await expect(target.store(f.input())).resolves.toEqual(unavailable);
  } finally {
    release();
  }
  await expect(first).resolves.toEqual(unavailable);
  expect(f.uploaded.size).toBe(0);
  expect(f.captures()).toBe(1);
});
it("clears an archive after revocation and never delivers it into a new installation", async () => {
  const f = await fixture();
  f.status.environment = "production";
  const upload = f.deps.upload;
  f.deps.upload = async () => {
    throw Error("network");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  f.status.installation!.state = "revoked";
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual([]);
  f.status.installation!.state = "active";
  f.status.registration!.installationId = randomUUID();
  f.deps.upload = upload;
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
  expect(f.captures()).toBe(1);
  expect(f.points.has(f.reservations[0]!)).toBe(false);
});
it("rejects a renewed grant with a different archive key version", async () => {
  const f = await fixture();
  f.deps.upload = async () => {
    throw Error("network");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  const reserve = f.deps.connection.reserveCapture;
  f.deps.connection.reserveCapture = async (id) => ({ ...(await reserve(id)), keyVersion: 2 });
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
  expect(f.captures()).toBe(1);
});
it("leaves malformed state visible rather than silently resetting capture state", async () => {
  const f = await fixture();
  await createCloudArchiveTarget(f.deps).store(f.input());
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(f.root, "cloud/snapshots/state.json"), "{}");
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
  expect(await readFile(join(f.root, "cloud/snapshots/state.json"), "utf8")).toBe("{}");
});
it("removes a stale temporary-file symlink without changing its target", async () => {
  const f = await fixture();
  const { mkdir, writeFile, symlink } = await import("node:fs/promises");
  await mkdir(join(f.root, "cloud/snapshots"), { recursive: true });
  await writeFile(join(f.root, "keep"), "untouched");
  await symlink(join(f.root, "keep"), join(f.root, "cloud/snapshots/state.json.tmp"));
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(f.points.size).toBe(1);
  expect(await readFile(join(f.root, "keep"), "utf8")).toBe("untouched");
});
it("uses the real clock when no clock override is supplied and honours an already-aborted signal", async () => {
  const f = await fixture();
  const { now: unused, ...deps } = f.deps;
  void unused;
  const worker = createCloudArchiveTarget(deps),
    controller = new AbortController();
  controller.abort();
  await worker.store(f.input(controller.signal));
  expect(f.captures()).toBe(0);
  await worker.store(f.input());
  expect(f.points.size).toBe(1);
});
it("pauses pending delivery while service is unconfigured and discards it when pairing is removed", async () => {
  const f = await fixture();
  f.deps.upload = async () => {
    throw Error("offline");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  f.status.installation!.services[0]!.state = "unconfigured";
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(await readdir(join(f.root, "cloud/snapshots"))).toContain("archive.enc");
  delete f.status.registration;
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual([]);
});
it("refuses malformed pending metadata and a symlinked spool directory", async () => {
  const f = await fixture();
  f.deps.upload = async () => {
    throw Error("offline");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  const { writeFile, symlink } = await import("node:fs/promises"),
    path = join(f.root, "cloud/snapshots/state.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  saved.pending.metadata.size = -1;
  await writeFile(path, JSON.stringify(saved));
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
  await rm(join(f.root, "cloud/snapshots"), { recursive: true });
  await symlink(f.root, join(f.root, "cloud/snapshots"));
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
});
it("refuses a changed installation grant and empty archives before uploading", async () => {
  const f = await fixture();
  const reserve = f.deps.connection.reserveCapture;
  f.deps.connection.reserveCapture = async (id) => ({
    ...(await reserve(id)),
    installationId: randomUUID(),
  });
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
  expect(f.captures()).toBe(0);
  f.deps.connection.reserveCapture = reserve;
  await expect(
    createCloudArchiveTarget(f.deps).store({
      ...f.input(),
      plaintextBytes: 0,
      async *entries() {
        yield Buffer.alloc(0);
      },
    }),
  ).resolves.toEqual(unavailable);
  expect(f.uploaded.size).toBe(0);
});
it("makes reused temporary files private and removes abandoned plaintext staging on startup", async () => {
  const f = await fixture();
  const { mkdir, writeFile, stat, chmod } = await import("node:fs/promises");
  await mkdir(join(f.root, "cloud/snapshots/staging"), { recursive: true });
  await writeFile(join(f.root, "cloud/snapshots/staging/venue.db"), "plaintext");
  await writeFile(join(f.root, "cloud/snapshots/state.json.tmp"), "old", { mode: 0o666 });
  await chmod(join(f.root, "cloud/snapshots/state.json.tmp"), 0o666);
  await createCloudArchiveTarget(f.deps).store(f.input());
  expect((await stat(join(f.root, "cloud/snapshots/state.json"))).mode & 0o777).toBe(0o600);
  expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual(["state.json"]);
});
it("writes temporary ciphertext in scratch and leaves no partial archive on failure", async () => {
  const f = await fixture();
  const input = f.input();
  let scratchEntries: string[] = [];
  let spoolEntries: string[] = [];
  await expect(
    createCloudArchiveTarget(f.deps).store({
      ...input,
      async *entries() {
        scratchEntries = await readdir(join(f.root, "scratch")).catch(() => []);
        spoolEntries = await readdir(join(f.root, "cloud/snapshots"));
        yield* input.entries();
        throw Error("copy interrupted");
      },
    }),
  ).resolves.toEqual(failed);
  expect(scratchEntries).toHaveLength(1);
  expect(spoolEntries).toEqual(["state.json"]);
  expect(await readdir(join(f.root, "scratch"))).toEqual([]);
  expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual(["state.json"]);
});

it("stops packing when the ciphertext reaches its byte limit and removes the partial file", async () => {
  const f = await fixture();
  const input = f.input();
  vi.resetModules();
  vi.doMock("./cloud-backup-limits.js", async (original) => ({
    ...(await original<typeof import("./cloud-backup-limits.js")>()),
    MAX_CLOUD_ARCHIVE_BYTES: 65_536,
  }));
  try {
    const { createCloudArchiveTarget } = await import("./cloud-archive-target.js");
    let entireSourceRead = false;
    await expect(
      createCloudArchiveTarget(f.deps).store({
        ...input,
        plaintextBytes: 4 * 1024 ** 2,
        async *entries() {
          for (let i = 0; i < 64; i++) yield randomBytes(65_536);
          entireSourceRead = true;
        },
      }),
    ).resolves.toEqual(unavailable);
    expect(entireSourceRead).toBe(false);
    expect(f.uploads).toEqual([]);
    expect(await readdir(join(f.root, "scratch"))).toEqual([]);
    expect(await readdir(join(f.root, "cloud/snapshots"))).toEqual(["state.json"]);
  } finally {
    vi.doUnmock("./cloud-backup-limits.js");
    vi.resetModules();
  }
});

it.each([1, 2])("renews a grant after packing, with key version %i", async (keyVersion) => {
  const f = await fixture();
  const input = f.input();
  const reserve = f.deps.connection.reserveCapture;
  f.deps.connection.reserveCapture = async (id) => {
    const grant = await reserve(id);
    return f.reservations.length === 1 ? grant : { ...grant, keyVersion };
  };
  await expect(
    createCloudArchiveTarget(f.deps).store({
      ...input,
      async *entries() {
        f.advance(120_000);
        yield* input.entries();
      },
    }),
  ).resolves.toEqual(keyVersion === 1 ? { stored: true, errorCode: null } : unavailable);
  expect(f.reservations).toEqual([f.reservations[0], f.reservations[0]]);
  expect(f.captures()).toBe(1);
  expect(f.uploads).toEqual(keyVersion === 1 ? [f.reservations[0]] : []);
});

it("refuses oversized state files and invalid pending identifiers", async () => {
  const f = await fixture();
  await createCloudArchiveTarget(f.deps).store(f.input());
  const { writeFile } = await import("node:fs/promises"),
    path = join(f.root, "cloud/snapshots/state.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, " ".repeat(65537));
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
  saved.pending = { id: "not-an-id", createdAt: Date.now() };
  await writeFile(path, JSON.stringify(saved));
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(unavailable);
});
it("keeps an expired pending archive when shutdown interrupts the final publication attempt", async () => {
  const f = await fixture();
  f.deps.upload = async () => {
    throw Error("offline");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  const before = await readFile(join(f.root, "cloud/snapshots/state.json"), "utf8"),
    bytes = await readFile(join(f.root, "cloud/snapshots/archive.enc"));
  f.advance(25 * 3600000);
  const c = new AbortController();
  f.deps.connection.publishCapture = async () => {
    c.abort();
    throw Error("offline");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input(c.signal))).resolves.toEqual(
    unavailable,
  );
  expect(await readFile(join(f.root, "cloud/snapshots/state.json"), "utf8")).toBe(before);
  expect(await readFile(join(f.root, "cloud/snapshots/archive.enc"))).toEqual(bytes);
});

it("abandons an unpublished capture made more than a day ahead, and takes a fresh one", async () => {
  const f = await fixture();
  f.deps.connection.publishCapture = async () => {
    throw Error("refused");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  f.advance(-86_400_000 - 1);
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  expect(f.captures()).toBe(2);
  expect(new Set(f.reservations).size).toBe(2);
});

it("keeps an uploaded capture made exactly a day ahead, still waiting on its publication", async () => {
  const f = await fixture();
  f.deps.connection.publishCapture = async () => {
    throw Error("refused");
  };
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  f.advance(-86_400_000);
  await expect(createCloudArchiveTarget(f.deps).store(f.input())).resolves.toEqual(failed);
  expect(f.captures()).toBe(1);
  expect(new Set(f.reservations).size).toBe(1);
});

it("uses the registered venue for a weekly file after restart", async () => {
  const f = await fixture();
  await createCloudArchiveTarget(f.deps).store(f.input());
  f.status.installation!.weekly = true;
  f.status.installation!.state = "unavailable";
  const refresh = vi.fn(async () => f.status);
  const target = createCloudArchiveTarget({
    ...f.deps,
    connection: { ...f.deps.connection, refresh },
  });
  expect(await target.readCaptureState?.()).toMatchObject({
    storedAt: f.input().at.getTime(),
    weeklyVenueId: f.status.registration!.venueId,
  });
  expect(refresh).not.toHaveBeenCalled();
  const signal = new AbortController().signal;
  expect(await target.readCaptureState?.(signal)).toBeNull();
  refresh.mockImplementationOnce(async () => {
    f.status.installation!.state = "active";
    return f.status;
  });
  expect(await target.readCaptureState?.(signal)).toMatchObject({
    weeklyVenueId: f.status.registration!.venueId,
  });
  expect(refresh).toHaveBeenCalledTimes(2);
  f.status.installation!.state = "unavailable";
  refresh.mockImplementationOnce(async () => {
    f.status.installation!.state = "active";
    throw Error("tunnel configuration failed after renewal");
  });
  expect(await target.readCaptureState?.(signal)).toMatchObject({
    weeklyVenueId: f.status.registration!.venueId,
  });
});

it("reconciles weekly publication across restart and requests fresh bytes only after expiry", async () => {
  const f = await fixture();
  f.status.installation!.weekly = true;
  f.loseReply();
  const first = f.input();
  expect(await createCloudArchiveTarget(f.deps).store(first)).toEqual(failed);
  expect((await createCloudArchiveTarget(f.deps).readCaptureState?.())?.pendingAt).toBe(
    first.at.getTime(),
  );
  f.advance(25 * 3600000);
  const target = createCloudArchiveTarget(f.deps);
  expect(await target.reconcile?.(first.signal)).toEqual({ stored: true, errorCode: null });
  expect(await target.readCaptureState?.()).toMatchObject({
    pending: false,
    storedAt: first.at.getTime(),
  });
  expect(f.reservations).toHaveLength(1);
  const upload = f.deps.upload;
  f.deps.upload = async () => {
    throw Error("offline");
  };
  expect(await target.store(f.input())).toEqual(failed);
  f.advance(12 * 3600000);
  expect(await target.reconcile?.(first.signal)).toEqual(failed);
  expect((await createCloudArchiveTarget(f.deps).readCaptureState?.())?.pendingAt).toBe(
    f.input().at.getTime(),
  );
  f.advance(12 * 3600000);
  f.deps.upload = upload;
  expect(await target.reconcile?.(first.signal)).toBeUndefined();
  expect(await target.readCaptureState?.()).toMatchObject({ pending: false });
  expect((await target.store(f.input())).stored).toBe(true);
  expect(f.uploads).toHaveLength(2);
  expect(f.uploads).not.toContain(f.reservations[1]);
});

it("checks once per Madrid date and keeps the first loss until a replacement is confirmed", async () => {
  const f = await fixture();
  f.status.installation!.weekly = true;
  const checkCapture = vi.fn<() => Promise<"present" | "failed" | "gone" | "unknown">>();
  const restart = () =>
    createCloudArchiveTarget({
      ...f.deps,
      connection: { ...f.deps.connection, checkCapture },
    });
  const first = f.input();
  const check = () => restart().checkWeekly?.(first.clock, first.signal);
  await restart().store(first);
  checkCapture.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce("present");
  expect(await check()).toBe(false);
  f.advance(9 * 3600000);
  expect(await check()).toBe(false);
  expect(checkCapture).toHaveBeenCalledTimes(1);
  f.advance(3600000);
  expect(await check()).toBe(false);
  expect(checkCapture).toHaveBeenLastCalledWith(f.uploads[0], first.signal);
  f.advance(86400000);
  await restart().store(f.input());
  const due = f.input().at.getTime();
  for (const result of ["failed", "gone", "failed"] as const) {
    checkCapture.mockResolvedValueOnce(result);
    expect(await check()).toBe(true);
    expect(checkCapture).toHaveBeenLastCalledWith(f.uploads.at(-1), first.signal);
    await restart().store(f.input());
    expect(await check()).toBe(false);
    expect(await restart().readCaptureState?.()).toMatchObject({
      replacementDueAt: due,
      confirmedAt: first.at.getTime(),
    });
    f.advance(86400000);
  }
  checkCapture.mockResolvedValueOnce("unknown").mockResolvedValueOnce("present");
  expect(await check()).toBe(false);
  expect((await restart().readCaptureState?.())?.replacementDueAt).toBe(due);
  f.advance(86400000);
  expect(await check()).toBe(false);
  expect((await restart().readCaptureState?.())?.replacementDueAt).toBeUndefined();
  f.advance(86400000);
  checkCapture.mockResolvedValueOnce("gone");
  expect(await check()).toBe(true);
  const lost = await restart().readCaptureState?.();
  expect(lost?.replacementDueAt).toBe(f.input().at.getTime());
  expect(lost?.confirmedAt).toBeUndefined();
  // Staging failed before a pending file could be saved.
  expect(await check()).toBe(false);
  f.advance(86400000);
  expect(await check()).toBe(true);
  expect(await check()).toBe(false);
});
