import { receiveRestoreArchive } from "./drive-backup-files.js";
import { placeOnDrive } from "./testing/drive-file.js";
import { nodeDumpEntry } from "./testing/node-copy.js";
import {
  suite,
  root,
  key,
  node,
  archiveHost,
  agreeInternet,
  clock,
} from "../test/hour-recovery-host.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { selectPastWaits } from "./testing/hour-test-clock.js";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { invoiceSeries } from "@waitron/db";
import { FISCAL_MIGRATIONS } from "@waitron/fiscal-verifactu/src/migrations.js";
import { ALL_MODULES } from "@waitron/composition";
import { createFirstSetupCoordinator } from "@waitron/provisioning";
import * as restore from "./restore.js";
import { createSetupRecoveryPreparation } from "./recovery-preparation.js";
import { mountSetup } from "./setup-api.js";
import { buildManifest } from "./backup-manifest.js";
import type { ArchiveFileRestoreRequest } from "./restore-request.js";
import { openingKeyFor } from "./backup-file-key.js";

import { decodeMasterKeyCode } from "@waitron/shared";
import { masterKeyArchiveBytes, packSealedArchive } from "./testing/master-key-archive.js";
import { WRONG_MASTER_KEY } from "./testing/master-key.js";
import { recoveryArchiveSourceId } from "./recovery-source.js";
import { migrationsRootWith } from "./testing/migrations-ahead.js";
import { withTransaction } from "@waitron/db";
import { loadKeyRing } from "@waitron/credentials";
import { generateNodeKeyPair } from "@waitron/membership";
import { generationPrefix, signPointer, type ObjectStore } from "@waitron/stream";
import type { MemoryObjectStore } from "@waitron/stream/testing/memory-store.js";
import { locationWrittenAt } from "./testing/stream-location.js";
import { deleteStreamSettings, readStreamSettings, writeStreamSettings } from "./stream-host.js";

const preview = vi.hoisted(() => ({ seen: [] as string[], fail: false }));
vi.mock("./recovery-backup-preview.js", async (original) => {
  const actual = await original<typeof import("./recovery-backup-preview.js")>();
  const path = await import("node:path");
  return {
    ...actual,
    readRecoveryCopyPreview: async (...args: Parameters<typeof actual.readRecoveryCopyPreview>) => {
      preview.seen.push(path.basename(path.dirname(args[0].databasePath)));
      if (preview.fail) throw new Error("thrown partway through a staged request");
      return actual.readRecoveryCopyPreview(...args);
    },
  };
});
vi.mock("./restore.js", async (original) => {
  const actual = await original<typeof import("./restore.js")>();
  return {
    ...actual,
    validateArtifactFile: vi.fn(actual.validateArtifactFile),
    readArtifactNode: vi.fn(actual.readArtifactNode),
  };
});
const recoveryState = vi.hoisted(() => ({ reads: 0 }));
vi.mock("@waitron/fiscal-verifactu/src/hour-recovery-state.js", async (original) => {
  type Reader = typeof import("@waitron/fiscal-verifactu/src/hour-recovery-state.js");
  const actual = await original<Reader>();
  return {
    ...actual,
    readHourRecoveryState: (...args: Parameters<Reader["readHourRecoveryState"]>) => {
      recoveryState.reads += 1;
      return actual.readHourRecoveryState(...args);
    },
  };
});

const codeAhead = migrationsRootWith(mkdtempSync(join(tmpdir(), "hour-recovery-ahead-")), {
  "fiscal-verifactu": [
    { tag: "9999_one_step_ahead", sql: "CREATE TABLE `one_step_ahead` (`id` integer);" },
  ],
});
afterAll(() => rmSync(codeAhead, { recursive: true, force: true }));

/** Today's fiscal-verifactu journal. */
async function fiscalJournal() {
  return JSON.parse(
    await readFile(join(FISCAL_MIGRATIONS.migrationsFolder, "meta/_journal.json"), "utf8"),
  ) as { entries: { idx: number; tag: string; when: number }[] };
}

/** The backup's schema and journal both end at today's last fiscal-verifactu step, one step
 * behind the code it is staged with. */
async function olderBackup() {
  await seedModuleSettings(suite.db, { "fiscal-verifactu": true, "fiscal-none": false });
  const manifest = await buildManifest({
    db: suite.db,
    node: suite.node,
    modules: ALL_MODULES,
    environment: "preproduction",
    now: new Date(),
  });
  const through = (await fiscalJournal()).entries.at(-1)!;
  const database = join(root, "older-backup.db");
  await suite.db.archiveTo(database);
  const raw = new DatabaseSync(database);
  raw.prepare("DELETE FROM __drizzle_migrations_fiscal WHERE created_at > ?").run(through.when);
  raw.close();
  manifest.modules["fiscal-verifactu"] = through.idx + 1;
  const dump = await readFile(database);
  const artifact = masterKeyArchiveBytes(
    packSealedArchive(
      [
        { name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) },
        { name: "db.dump", bytes: dump },
        await nodeDumpEntry(suite.node, root),
        {
          name: "secrets/trading.env",
          bytes: Buffer.from(`WAITRON_NODE_ID=${node.nodeId}\n`),
        },
        { name: "secrets/node-key.enc", bytes: Buffer.from("synthetic sealed node key") },
        { name: "secrets/cluster-id", bytes: Buffer.from("cluster") },
        {
          name: "secrets/credentials.key",
          bytes: Buffer.from(Buffer.alloc(32, 7).toString("base64")),
        },
      ],
      decodeMasterKeyCode(key.secret),
    ),
    decodeMasterKeyCode(key.secret),
  );
  return { artifact, dumpSha: createHash("sha256").update(dump).digest("hex") };
}

async function stagedHost(older = false, openStore?: () => ObjectStore) {
  const f = await archiveHost("archive", "master-key");
  const backup = older ? await olderBackup() : undefined;
  const artifact = backup?.artifact ?? f.restore.artifact;
  const sourceId = backup ? recoveryArchiveSourceId(artifact) : f.options.selected.sourceId;
  const bindingSourceId = backup ? sourceId : f.options.binding.sourceId;
  vi.setSystemTime(new Date("2026-10-16T13:40:00Z"));
  const stagingDir = join(root, "interactive-validation");
  const coordinator = createFirstSetupCoordinator();
  const cloudReads: string[] = [];
  const recovery = createSetupRecoveryPreparation({
    ...f.roots,
    stagingDir,
    modules: ALL_MODULES,
    migrationsRoot: older ? codeAhead : null,
    coordinator,
    cloudRecovery: {
      preview: async <T>(
        review: (request: ArchiveFileRestoreRequest) => Promise<T>,
        pointId: string,
      ) => {
        cloudReads.push(pointId);
        const artifactPath = join(await mkdtemp(join(root, "cloud-download-")), "artifact");
        await writeFile(artifactPath, artifact);
        return review({
          kind: "archive-file",
          artifactPath,
          recoveryKey: await openingKeyFor({ artifactPath }, key.secret),
          environment: "preproduction",
        });
      },
    },
    bucket: { litestreamBin: "/unused", now: () => new Date(), log: () => {}, openStore },
  });
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "preproduction",
      firstSetup: { coordinator, assertOtherAllowed: async () => {} },
      prepareRecovery: recovery,
      receiveArchive: receiveRestoreArchive(stagingDir, join(root, "drives"), undefined, recovery),
      stageRecovery: recovery.stage,
      discardStagedRecovery: recovery.discard,
    },
    () => {},
  );
  const request = (eventId = "browser-http") => ({
    binding: { ...f.options.binding, sourceId: bindingSourceId, eventId },
    context: {
      selectedSourceId: sourceId,
      oldBoxGone: true,
      soleRecovery: true,
    },
    nodeRecoverySecret: key.secret,
  });
  const call = async (route: string, init: RequestInit) => {
    const socket = new TLSSocket(new Socket());
    try {
      const response = await app.request(`https://box.test${route}`, init, {
        incoming: { socket },
      });
      return { status: response.status, body: (await response.json()) as Record<string, unknown> };
    } finally {
      socket.destroy();
    }
  };
  const stage = async (eventId = "browser-http", masterKey = key.secret, bytes = artifact) => {
    return call("/setup-api/recovery/stage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: await placeOnDrive(join(root, "drives"), bytes),
        request: { eventId, source: { kind: "archive", masterKey } },
      }),
    });
  };
  const bodies: string[] = [];
  const send = async (stagedId: unknown, proposal: unknown, eventId = "browser-http") => {
    const body = JSON.stringify({
      source: { kind: "staged", stagedId },
      preparation: { ...request(eventId), proposal },
    });
    bodies.push(body);
    return call("/setup-api/recovery/preparation", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
  };
  const ok = async (result: Promise<{ status: number; body: Record<string, unknown> }>) => {
    const { status, body } = await result;
    expect(status, JSON.stringify(body)).toBe(200);
    return body;
  };
  const stagedDatabase = async () => {
    const dirs = await readdir(join(stagingDir, "staged-recovery"));
    expect(dirs).toHaveLength(1);
    return join(stagingDir, "staged-recovery", dirs[0]!, "venue.db");
  };
  return {
    f,
    call,
    recovery,
    stagingDir,
    artifact,
    stage,
    send,
    ok,
    bodies,
    stagedDatabase,
    backup,
    cloudReads,
  };
}

const sha = async (path: string) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
// A request that wrote would change the database file or leave rows in its write-ahead log.
const workingBytes = async (working: string) => {
  const names = (await readdir(working)).filter((name) => /^venue\.db(-wal)?$/.test(name));
  const hash = createHash("sha256");
  for (const name of names.sort()) hash.update(name).update(await readFile(join(working, name)));
  return hash.digest("hex");
};
const refusal = { error: { code: "setup.request_invalid", params: { field: "stagedId" } } };
const missing = {
  status: 409,
  body: { error: { code: "restore.staged_copy_missing", params: {} } },
};

describe("a staged backup for the restore's clock requests", () => {
  it("keeps the backup through today's last fiscal step when another release is recorded", async () => {
    await suite.db.execute(sql`
      insert into __drizzle_migrations_fiscal (hash, created_at)
      values ('synthetic-later-release', 1893456000000)
    `);
    try {
      await olderBackup();
      const today = (await fiscalJournal()).entries;
      const raw = new DatabaseSync(join(root, "older-backup.db"), { readOnly: true });
      try {
        expect(
          raw
            .prepare(
              "select count(*) as count, max(created_at) as latest from __drizzle_migrations_fiscal",
            )
            .get(),
        ).toEqual({ count: today.length, latest: today.at(-1)!.when });
      } finally {
        raw.close();
      }
    } finally {
      await suite.db.execute(sql`
        delete from __drizzle_migrations_fiscal where hash = 'synthetic-later-release'
      `);
    }
  });

  it("checks a backup from an older release once and takes the name through small JSON requests", async () => {
    const h = await stagedHost(true);
    vi.mocked(restore.validateArtifactFile).mockClear();
    const { stagedId } = await h.ok(h.stage());
    expect(stagedId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    const database = await h.stagedDatabase();
    expect((await stat(join(h.stagingDir, "staged-recovery"))).mode & 0o777).toBe(0o700);
    expect((await stat(database)).mode & 0o777).toBe(0o600);
    const before = await sha(database);
    expect(before).toBe(h.backup!.dumpSha);
    const rows = await suite.db.select().from(invoiceSeries);
    agreeInternet();
    const selected = await selectPastWaits(clock, async () => {
      const challenge = await h.ok(h.send(stagedId, { action: "clock-challenge" }));
      const compared = await h.ok(
        h.send(stagedId, {
          action: "compare-clocks",
          browser: { challengeId: challenge.id, instantMs: Date.now() },
        }),
      );
      return h.ok(h.send(stagedId, { action: "select", comparisonId: compared.id }));
    });
    expect(selected).toMatchObject({ status: "selected" });
    expect(restore.validateArtifactFile).toHaveBeenCalledTimes(1);
    expect(await sha(database)).toBe(before);
    expect(await readdir(join(h.stagingDir, "staged-recovery"))).toHaveLength(1);
    expect(await suite.db.select().from(invoiceSeries)).toEqual(rows);
    expect(h.bodies.length).toBeGreaterThanOrEqual(3);
    for (const body of h.bodies) expect(Buffer.byteLength(body)).toBeLessThan(2048);
  });

  it("clock challenge refuses a missing working node.db", async () => {
    const h = await stagedHost();
    const { stagedId } = await h.ok(h.stage());
    const original = join(dirname(await h.stagedDatabase()), "node.db");
    const saved = await readFile(original);
    const open = restore.openStagedCopy;
    const spy = vi.spyOn(restore, "openStagedCopy").mockImplementationOnce(async (folder) => {
      rmSync(join(folder, "node.db"));
      try {
        return await open(folder);
      } finally {
        expect(await readdir(folder)).not.toContain("node.db");
      }
    });
    try {
      expect(await h.send(stagedId, { action: "clock-challenge" })).toMatchObject({
        body: { error: { code: "restore.archive_incomplete", params: { missing: "node.dump" } } },
      });
      expect(await readFile(original)).toEqual(saved);
    } finally {
      spy.mockRestore();
    }
  });

  it("refuses a staged id from another restore event, and answers a copy it no longer holds as missing", async () => {
    const h = await stagedHost();
    const { stagedId } = await h.ok(h.stage());
    expect(await h.send(stagedId, { action: "clock-challenge" }, "another-page")).toEqual({
      status: 400,
      body: refusal,
    });
    // An id this process never staged: what every page's id is after the box restarts.
    expect(
      await h.send("5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11", { action: "clock-challenge" }),
    ).toEqual(missing);
    await h.ok(h.send(stagedId, { action: "clock-challenge" }));
    vi.setSystemTime(Date.now() + 60 * 60_000);
    await h.ok(h.send(stagedId, { action: "clock-challenge" }));
    vi.setSystemTime(Date.now() + 60 * 60_000 + 1);
    expect(await h.send(stagedId, { action: "clock-challenge" })).toEqual(missing);
    expect(await readdir(join(h.stagingDir, "staged-recovery"))).toEqual([]);

    const again = await h.ok(h.stage());
    await h.recovery.discard(again.stagedId as string);
    expect(await h.send(again.stagedId, { action: "clock-challenge" })).toEqual(missing);
    expect(await readdir(join(h.stagingDir, "staged-recovery"))).toEqual([]);

    const resumed = await h.ok(h.stage());
    await h.ok(h.send(resumed.stagedId, { action: "clock-challenge" }));
  });

  it("lets the newest restore event's checked file replace the copy, and keeps it when a file fails its check", async () => {
    const h = await stagedHost();
    const first = await h.ok(h.stage("event-a"));
    const damaged = Buffer.from(h.artifact);
    damaged[damaged.length - 1]! ^= 0xff;
    expect(await h.stage("event-b", key.secret, damaged)).toEqual({
      status: 422,
      body: { error: { code: "recovery.passphrase_invalid", params: {} } },
    });
    expect(await h.stage("event-b", WRONG_MASTER_KEY)).toMatchObject({
      status: 400,
      body: { error: { code: "promotion.break_glass_invalid" } },
    });
    await h.ok(h.send(first.stagedId, { action: "clock-challenge" }, "event-a"));
    const second = await h.ok(h.stage("event-b"));
    expect(second.stagedId).not.toBe(first.stagedId);
    expect(await h.send(first.stagedId, { action: "clock-challenge" }, "event-a")).toEqual({
      status: 400,
      body: refusal,
    });
    await h.ok(h.send(second.stagedId, { action: "clock-challenge" }, "event-b"));
    const third = await h.ok(h.stage("event-b"));
    expect(await h.send(second.stagedId, { action: "clock-challenge" }, "event-b")).toEqual({
      status: 400,
      body: refusal,
    });
    await h.ok(h.send(third.stagedId, { action: "clock-challenge" }, "event-b"));
    expect(await readdir(join(h.stagingDir, "staged-recovery"))).toHaveLength(1);
  });

  it("leaves no rejection unhandled when the unused-hour timer cannot delete the copy", async () => {
    const h = await stagedHost();
    const actual = await vi.importActual<typeof import("./restore.js")>("./restore.js");
    vi.mocked(restore.validateArtifactFile).mockImplementationOnce(async (deps) => ({
      ...(await actual.validateArtifactFile(deps)),
      discard: async () => {
        throw new Error("disk went away");
      },
    }));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] });
    try {
      await h.ok(h.stage());
      vi.advanceTimersByTime(60 * 60_000 + 2);
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      vi.useFakeTimers({ toFake: ["Date", "performance"] });
      process.off("unhandledRejection", onUnhandled);
    }
    expect(unhandled).toEqual([]);
  });

  it("leaves no copy behind when staging throws partway, and keeps the copy usable when a request does", async () => {
    const h = await stagedHost();
    preview.fail = true;
    try {
      expect((await h.stage()).status).toBe(500);
    } finally {
      preview.fail = false;
    }
    expect(await readdir(join(h.stagingDir, "staged-recovery"))).toEqual([]);

    const { stagedId } = await h.ok(h.stage());
    const staged = await readdir(join(h.stagingDir, "staged-recovery"));
    vi.mocked(restore.readArtifactNode).mockImplementationOnce(() => {
      throw new Error("thrown partway through a staged request");
    });
    expect((await h.send(stagedId, { action: "clock-challenge" })).status).toBe(500);
    expect(await readdir(join(h.stagingDir, "staged-recovery"))).toEqual(staged);
    await h.ok(h.send(stagedId, { action: "clock-challenge" }));
  });

  it("reads the backup's preview and recovery state once, and never writes the copy requests read", async () => {
    const h = await stagedHost(true);
    preview.seen.length = 0;
    recoveryState.reads = 0;
    const { stagedId } = await h.ok(h.stage());
    const working = join(dirname(await h.stagedDatabase()), "working");
    const before = await workingBytes(working);
    agreeInternet();
    const selected = await selectPastWaits(clock, async () => {
      const challenge = await h.ok(h.send(stagedId, { action: "clock-challenge" }));
      const compared = await h.ok(
        h.send(stagedId, {
          action: "compare-clocks",
          browser: { challengeId: challenge.id, instantMs: Date.now() },
        }),
      );
      return h.ok(h.send(stagedId, { action: "select", comparisonId: compared.id }));
    });
    expect(selected).toMatchObject({ status: "selected" });
    expect(h.bodies.length).toBeGreaterThanOrEqual(3);
    expect(preview.seen).toEqual(["working"]);
    expect(recoveryState.reads).toBe(1);
    expect(await workingBytes(working)).toBe(before);
  });

  it("clears a leftover staging folder when the box starts", async () => {
    const h = await stagedHost();
    const leftover = join(h.stagingDir, "staged-recovery", "archive-validate-left");
    await mkdir(leftover, { recursive: true });
    await writeFile(join(leftover, "venue.db"), "decrypted venue");
    await h.recovery.clearStaged();
    await expect(readdir(join(h.stagingDir, "staged-recovery"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});

describe("the old-box check on a staged copy or a Cloud backup", () => {
  // The vault key archiveHost's backup carries in secrets/secrets.env.
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const signer = generateNodeKeyPair();
  /** A staged copy whose settings name a backup location last written `minutesAgo` minutes ago. */
  async function locationHost(minutesAgo: number) {
    await withTransaction(suite.db, (tx) =>
      writeStreamSettings(
        tx,
        ring,
        {
          region: "eu-west-1",
          bucket: "venue-copy",
          prefix: "",
          accessKeyId: "AKIA",
          secretAccessKey: "secret-0123456789",
        },
        null,
      ),
    );
    const { streamId } = (await readStreamSettings(suite.db, ring))!;
    const location: { store?: MemoryObjectStore } = {};
    let h;
    try {
      h = await stagedHost(false, () => location.store!);
    } finally {
      await withTransaction(suite.db, (tx) => deleteStreamSettings(tx, null));
    }
    const lastChangeAt = new Date(Date.now() - minutesAgo * 60_000);
    const generation = `gen-0-${node.nodeId}-20261016T090000Z`;
    const memory = await locationWrittenAt(
      signPointer(
        {
          streamId,
          term: 0,
          nodeId: node.nodeId,
          generation,
          writtenAt: lastChangeAt.toISOString(),
          recovery: {
            signerPublicKey: signer.publicKey,
            keyNumber: 2,
            masterKeyId: "1caa45f2d2fe567b",
          },
        },
        signer.privateKey,
      ),
      lastChangeAt,
    );
    location.store = memory;
    return { ...h, lastChangeAt, memory, generation };
  }

  it("checks a staged copy's backup location without staging it again", async () => {
    const h = await locationHost(2);
    const { stagedId } = await h.ok(h.stage());
    await expect(
      h.recovery.checkSource({ kind: "staged", stagedId: stagedId as string }),
    ).rejects.toMatchObject({
      code: "restore.stream_source_live",
      params: { lastChangeAt: h.lastChangeAt.toISOString() },
    });
    await h.ok(h.send(stagedId, { action: "clock-challenge" }));
  });

  it("a staged copy whose location is quiet is clear", async () => {
    const h = await locationHost(11);
    const { stagedId } = await h.ok(h.stage());
    const folder = dirname(await h.stagedDatabase());
    const files = async () => {
      const entries = await readdir(folder, { withFileTypes: true });
      const hashed: Record<string, string> = {};
      for (const entry of entries)
        if (entry.isFile()) hashed[entry.name] = await sha(join(folder, entry.name));
      return hashed;
    };
    const before = await files();
    const workingBefore = await workingBytes(join(folder, "working"));
    expect(Object.keys(before)).toContain("venue.db");
    await expect(
      h.recovery.checkSource({ kind: "staged", stagedId: stagedId as string }),
    ).resolves.toBeUndefined();
    expect(await files()).toEqual(before);
    expect(await workingBytes(join(folder, "working"))).toBe(workingBefore);
  });

  const pointId = "047bacd4-df70-4881-a835-c6dd75ae7ecf";
  it("passes the request's cancellation to the location's listing", async () => {
    const h = await locationHost(11);
    const { stagedId } = await h.ok(h.stage());
    const { signal } = new AbortController();
    const listings = () =>
      h.memory.calls.filter(
        (call) => call.operation === "list" && call.key === generationPrefix(h.generation),
      );
    await h.recovery.checkSource({ kind: "staged", stagedId: stagedId as string }, signal);
    await h.recovery.checkSource({ kind: "cloud", pointId, masterKey: key.secret }, signal);
    expect(listings()).toEqual([
      expect.objectContaining({ signal }),
      expect.objectContaining({ signal }),
    ]);
  });

  it("checks the location a Cloud backup names", async () => {
    const h = await locationHost(2);
    await expect(
      h.recovery.checkSource({ kind: "cloud", pointId, masterKey: key.secret }),
    ).rejects.toMatchObject({
      code: "restore.stream_source_live",
      params: { lastChangeAt: h.lastChangeAt.toISOString() },
    });
    expect(h.cloudReads).toEqual([pointId]);
  });

  it("a Cloud backup whose location is quiet is clear", async () => {
    const h = await locationHost(11);
    await expect(
      h.recovery.checkSource({ kind: "cloud", pointId, masterKey: key.secret }),
    ).resolves.toBeUndefined();
    expect(h.cloudReads).toEqual([pointId]);
  });

  it("a replaced or missing staged copy is refused as for preparation", async () => {
    const h = await stagedHost();
    const first = await h.ok(h.stage("event-a"));
    await h.ok(h.stage("event-b"));
    await expect(
      h.recovery.checkSource({ kind: "staged", stagedId: first.stagedId as string }),
    ).rejects.toMatchObject({ code: "setup.request_invalid", params: { field: "stagedId" } });
    await expect(
      h.recovery.checkSource({ kind: "staged", stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" }),
    ).rejects.toMatchObject({ code: "restore.staged_copy_missing" });
  });
});

it("keeps a download through clock preparation and removes it on discard", async () => {
  const h = await stagedHost();
  const artifactPath = join(h.stagingDir, "encrypted");
  await mkdir(h.stagingDir, { recursive: true });
  await writeFile(artifactPath, h.artifact);
  const downloaded = await h.recovery.keepDownload({
    artifactPath,
    byteLength: h.artifact.length,
    fields: new Map(),
    dispose: async () => {
      rmSync(artifactPath);
    },
  });
  const { stagedId } = await h.ok(
    h.call("/setup-api/recovery/stage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        file: { downloaded },
        request: { eventId: "browser-http", source: { kind: "archive", masterKey: key.secret } },
      }),
    }),
  );
  await h.ok(h.send(stagedId, { action: "clock-challenge" }));
  const held = await h.recovery.takeDownload(downloaded);
  expect(await readFile(held.artifactPath)).toEqual(Buffer.from(h.artifact));
  await h.recovery.discard(String(stagedId));
  expect(await readFile(held.artifactPath)).toEqual(Buffer.from(h.artifact));
  await held.dispose();
  await expect(stat(artifactPath)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(h.recovery.takeDownload(downloaded)).rejects.toMatchObject({
    code: "restore.copy_changed",
  });
});
