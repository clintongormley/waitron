import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  diskRoot,
  makeMasterKey,
  masterKeyId,
  masterKeyNameOf,
  packetMasterKeyId,
  sealingPublicKey,
} from "@waitron/credentials";
import {
  masterKeys,
  readCurrentMasterKey,
  readPackRecord,
  readSettings,
  RECOVERY_PACK_SETTINGS,
  savePackRecord,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { openManagementSession } from "@waitron/identity/test/fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ProvisionedNode } from "@waitron/module";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { AppError, decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { decryptBackupFile, readArtifactFileHeader } from "./artifact-cipher-file.js";
import { mountBackupApi } from "./backup-api.js";
import { loadBackupSettings, loadRecoveryKey } from "./backup-config.js";
import { writeBackupKey } from "./backup-env-writer.js";
import { keyFingerprint } from "./backup-key-fingerprint.js";
import { mountBackupRecoveryPackMakeApi } from "./backup-recovery-pack-api.js";
import { createTurns, type Turns } from "./backup-turns.js";
import { loadBoxEnv } from "./box-env.js";
import { currentDiskKeyId, saveDiskRoot } from "./disk-root.js";
import { formatEnvFile, parseEnvFile } from "./env-file.js";
import { loadRecoveryPackFonts } from "./invoice-font.js";
import { ALL_MODULES } from "./modules.js";
import {
  createSealedStateRefresher,
  readSealedStateRow,
  readSealingKeyFrom,
  unsealNodeState,
  type SealedStateRefresher,
} from "./sealed-state.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { BACKUP_NODE_ID } from "./testing/backup-node.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { supervisorWithJob } from "./testing/backup-supervisor.js";
import { mintMasterKey } from "./testing/master-key.js";
import {
  PACK_ARCHIVES as ARCHIVES,
  PACK_RING,
  packRequests,
  seedPackVenue,
} from "./testing/recovery-pack-make.js";
import { WaitingMasterKeyHolder } from "./waiting-master-key.js";

const MADE_AT = "2026-10-30T09:00:00.000Z";
const OLD_ROTATED_AT = "2026-09-20T08:00:00.000Z";
const OLD_MASTER = makeMasterKey();

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let node: ProvisionedNode;
let admin: { personId: string; token: string };
const scratch: string[] = [];
const sockets: TLSSocket[] = [];
const stops: (() => Promise<void>)[] = [];
let logs: unknown[][];

afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
  for (const socket of sockets.splice(0)) socket.destroy();
  for (const dir of scratch.splice(0)) {
    await chmod(dir, 0o700).catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

beforeEach(async () => {
  logs = [];
  ({ node, admin } = await seedPackVenue(suite.db));
  await mintMasterKey(suite.db, { bytes: OLD_MASTER });
});

async function folder(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** A state folder whose `backup.env` holds backup key `n` of the old master key, unless `n` is 0. */
async function stateFolder(n = 3): Promise<string> {
  const dir = await folder("pack-backup-key-state-");
  await mkdir(join(dir, "tls"), { recursive: true });
  for (const rel of RECOVERY_FILES) await writeFile(join(dir, rel), `dummy ${rel}`);
  if (n > 0)
    await writeBackupKey(dir, { ...heldBackupKey(OLD_MASTER, n), rotatedAt: OLD_ROTATED_AT });
  return dir;
}

function fixture(
  stateDir: string,
  options: {
    reloadBackups?: () => Promise<void>;
    masterKeyTaken?: () => Promise<void>;
    loadFonts?: typeof loadRecoveryPackFonts;
    /** The stream refuses to start again after the key file is written. */
    streamStartFails?: boolean;
    now?: () => Date;
    turns?: Turns;
    sealedState?: SealedStateRefresher;
    readBoxEnv?: () => Promise<Readonly<Record<string, string | undefined>>>;
    /** The key the running backups hold; unknown when absent. */
    backups?: () => { recoveryKey: string | undefined };
    writeDiskMasterKey?: (boxId: string, key: Uint8Array, retire: boolean) => Promise<void>;
  } = {},
) {
  const steps: string[] = [];
  const app = new Hono();
  const waitingMasterKey = new WaitingMasterKeyHolder();
  mountBackupRecoveryPackMakeApi(
    app,
    {
      waitingMasterKey,
      writeDiskMasterKey: options.writeDiskMasterKey,
      db: suite.db,
      ring: PACK_RING,
      node,
      turns: options.turns ?? createTurns(),
      readBoxEnv: options.readBoxEnv ?? (() => loadBoxEnv({}, stateDir)),
      backups: options.backups ?? (() => ({ recoveryKey: undefined })),
      loadFonts: options.loadFonts ?? loadRecoveryPackFonts,
      now: options.now ?? (() => new Date(MADE_AT)),
      stateDir,
      stream: {
        reload: async (write) => {
          steps.push("stream stopped");
          await write?.();
          if (options.streamStartFails === true) throw new Error("stream did not start");
          steps.push("stream started");
        },
      },
      sealedState: {
        refresh: async () => {
          steps.push("sealed");
          return options.sealedState === undefined ? "sealed" : options.sealedState.refresh();
        },
      },
      reloadBackups: async () => {
        steps.push("backups reloaded");
        await options.reloadBackups?.();
      },
      masterKeyTaken: options.masterKeyTaken ?? (async () => {}),
    },
    (...values) => logs.push(values),
  );
  const requests = packRequests(app, { token: () => admin.token, sockets });
  return {
    steps,
    waitingMasterKey,
    make: requests.make,
    received: requests.received,
    confirm: requests.confirm,
    /** Says, signed out, that the pack showing this key was downloaded, printed or copied. */
    used: (masterKey: string) =>
      requests.post("/api/backup/recovery-pack/used", { masterKey }, { token: null }),
    status: async () => {
      const response = await requests.status();
      expect(response.status).toBe(200);
      return (await response.json()) as {
        backupKey: unknown;
        masterKey: unknown;
        newKeyWaiting?: boolean;
      };
    },
  };
}

/** The master key a "Make a new master key" response shows, as bytes. */
const shownBytes = (response: Response) =>
  decodeMasterKeyCode(response.headers.get("x-waitron-master-key")!);
async function poll<T>(fn: () => Promise<T | undefined>, timeoutMs = 20_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value !== undefined) return value;
    if (Date.now() >= end) throw new Error("poll timed out");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
const keyFile = async (stateDir: string) =>
  parseEnvFile(await readFile(join(stateDir, "backup.env"), "utf8"));

const idOf = (key: Uint8Array) => masterKeyId(sealingPublicKey(key)).toString("hex");
const shownCode = (response: Response) => response.headers.get("x-waitron-master-key")!;
const packPending = async () =>
  (await readSettings(suite.db, RECOVERY_PACK_SETTINGS)).doc.pending === true;

describe("the old master key's disk entry goes only once the new key's pack is used", () => {
  /** A box whose encrypted disk opens with `OLD_MASTER`. `asked` holds each write to the disk. */
  async function encryptedBox(onRetire = async () => {}) {
    const stateDir = await stateFolder();
    await saveDiskRoot(stateDir, OLD_MASTER);
    const asked: string[] = [];
    const keys: Uint8Array[] = [];
    const queue = createTurns();
    let handed = 0;
    const turns: Turns = (body) => {
      handed += 1;
      return queue(body);
    };
    const f = fixture(stateDir, {
      turns,
      writeDiskMasterKey: async (_box, key, retire) => {
        asked.push(`${retire ? "keep only" : "add"} ${idOf(key)}`);
        keys.push(key);
        if (retire) await onRetire();
      },
    });
    const roots = join(stateDir, "disk-root");
    return {
      ...f,
      asked,
      keys,
      roots,
      files: async () => (await readdir(roots)).sort(),
      /** Ends once every turn handed over so far has. */
      settled: () => queue(async () => {}),
      queue,
      handed: () => handed,
      newKey: async () => {
        const made = await f.make(true);
        expect((await f.confirm(made)).status).toBe(204);
        return { made, code: shownCode(made), id: idOf(shownBytes(made)) };
      },
    };
  }

  it("a confirmation, first or repeated, removes nothing and marks the pack unsaved", async () => {
    const box = await encryptedBox();
    const saved = { number: 1, madeAt: MADE_AT, madeBy: null, cloudQr: false, masterKeyPack: 1 };
    await withTransaction(suite.db, (tx) => savePackRecord(tx, saved));
    expect(await packPending()).toBe(false);
    const { made, id } = await box.newKey();
    expect(await packPending()).toBe(true);
    expect((await box.confirm(made)).status).toBe(204);
    await box.settled();
    expect(box.asked).toEqual([`add ${id}`]);
    expect(await box.files()).toEqual([idOf(OLD_MASTER), id].sort());
    expect(await packPending()).toBe(true);
  });

  it("the use that ends the mark asks the disk even with no old key file, a repeat only with one", async () => {
    const box = await encryptedBox();
    const { code, id } = await box.newKey();
    await rm(join(box.roots, idOf(OLD_MASTER)));
    const wanted = [`add ${id}`, `keep only ${id}`];
    expect((await box.used(code)).status).toBe(204);
    await box.settled();
    expect(box.asked).toEqual(wanted);
    expect(box.keys.at(-1)!.every((byte) => byte === 0)).toBe(true);
    expect((await box.used(code)).status).toBe(204);
    await box.settled();
    expect(box.asked).toEqual(wanted);
    await writeFile(join(box.roots, idOf(OLD_MASTER)), diskRoot(OLD_MASTER));
    expect((await box.used(code)).status).toBe(204);
    await box.settled();
    expect(box.asked).toEqual([...wanted, `keep only ${id}`]);
    expect(await box.files()).toEqual([id]);
  });

  it("with no old key file, the next use repeats a removal the disk refused, and none follows it", async () => {
    let refuse = true;
    const box = await encryptedBox(async () => {
      if (refuse) throw new AppError("box_host.busy", {});
    });
    const { code, id } = await box.newKey();
    await rm(join(box.roots, idOf(OLD_MASTER)));
    const refused = [`add ${id}`, `keep only ${id}`];
    expect((await box.used(code)).status).toBe(204);
    await box.settled();
    expect(await packPending()).toBe(false);
    expect(box.asked).toEqual(refused);
    refuse = false;
    for (let use = 0; use < 2; use += 1) {
      expect((await box.used(code)).status).toBe(204);
      await box.settled();
      expect(box.asked).toEqual([...refused, `keep only ${id}`]);
    }
  });

  it("the use of the key brought from practice removes nothing while the mark stands", async () => {
    const box = await encryptedBox();
    const other = makeMasterKey();
    await saveDiskRoot(dirname(box.roots), other);
    await withTransaction(suite.db, (tx) => savePackRecord(tx, { pending: true, carriedKey: 1 }));
    expect((await box.used(encodeMasterKeyCode(OLD_MASTER))).status).toBe(204);
    await box.settled();
    expect(await packPending()).toBe(true);
    expect(box.asked).toEqual([]);
    expect(await box.files()).toEqual([idOf(OLD_MASTER), idOf(other)].sort());
  });

  it("the use answers while the disk is still silent", async () => {
    let answer!: () => void;
    const silent = new Promise<void>((done) => (answer = done));
    const box = await encryptedBox(() => silent);
    const { code, id } = await box.newKey();
    try {
      expect((await box.used(code)).status).toBe(204);
      await vi.waitFor(() => expect(box.asked).toContain(`keep only ${id}`));
      expect(await box.files()).toHaveLength(2);
    } finally {
      answer();
    }
    await box.settled();
    expect(await box.files()).toEqual([id]);
  });

  it("a newer key taken before the removal's turn is never removed by it", async () => {
    const box = await encryptedBox();
    const first = await box.newKey();
    const made = await box.make(true);
    const second = idOf(shownBytes(made));
    let begin!: () => void;
    const held = box.queue(() => new Promise<void>((done) => (begin = done)));
    const before = box.handed();
    const answers: Promise<Response>[] = [];
    try {
      const next = [
        () => box.used(first.code),
        () => box.confirm(made),
        () => box.used(shownCode(made)),
      ];
      for (const ask of next) {
        answers.push(Promise.resolve(ask()));
        await vi.waitFor(() => expect(box.handed()).toBe(before + answers.length));
      }
    } finally {
      begin();
      await held;
    }
    expect((await Promise.all(answers)).map((answer) => answer.status)).toEqual([204, 204, 204]);
    await box.settled();
    expect(box.asked).toEqual([`add ${first.id}`, `add ${second}`, `keep only ${second}`]);
    expect(await box.files()).toEqual([second]);
  });

  it("the use on a box whose disk is not encrypted logs nothing", async () => {
    const turns = createTurns();
    const f = fixture(await stateFolder(), { turns });
    const made = await f.make(true);
    expect((await f.confirm(made)).status).toBe(204);
    logs = [];
    expect((await f.used(shownCode(made))).status).toBe(204);
    await turns(async () => {});
    expect(logs).toEqual([]);
  });
});

describe("Make a new master key moves the backup key to N+1 of the new master key", () => {
  it.each(["box_host.unavailable", "box_host.busy"] as const)(
    "keeps the previous key current when its new disk slot answers %s",
    async (code) => {
      const stateDir = await stateFolder();
      const f = fixture(stateDir, {
        writeDiskMasterKey: async () => {
          throw new AppError(
            code,
            code === "box_host.unavailable"
              ? { reason: "unsupported", detail: "unknown_request" }
              : {},
          );
        },
      });
      const made = await f.make(true);
      expect(made.status).toBe(200);
      const answer = await f.confirm(made);
      expect(answer.status).toBe(409);
      expect(await answer.json()).toMatchObject({ error: { code } });
      expect((await readCurrentMasterKey(suite.db))?.publicKey).toEqual(
        new Uint8Array(sealingPublicKey(OLD_MASTER)),
      );
      expect((await keyFile(stateDir)).WAITRON_BACKUP_MASTER_KEY_ID).toBe(
        masterKeyId(sealingPublicKey(OLD_MASTER)).toString("hex"),
      );
    },
  );

  it("saves a new key's disk root before its disk slot, and keeps the current one if that is refused", async () => {
    const stateDir = await stateFolder();
    const roots = join(stateDir, "disk-root");
    const oldId = masterKeyId(sealingPublicKey(OLD_MASTER)).toString("hex");
    await mkdir(roots, { mode: 0o700 });
    await writeFile(join(roots, oldId), diskRoot(OLD_MASTER), { mode: 0o600 });
    const atWrite: string[][] = [];
    const f = fixture(stateDir, {
      writeDiskMasterKey: async () => {
        atWrite.push((await readdir(roots)).sort());
        if (atWrite.length === 1) throw new AppError("box_host.busy", {});
      },
    });
    const made = await f.make(true);
    const newId = masterKeyId(sealingPublicKey(shownBytes(made))).toString("hex");
    expect((await f.confirm(made)).status).toBe(409);
    expect(atWrite).toEqual([[oldId, newId].sort()]);
    expect(await currentDiskKeyId(suite.db)).toBe(oldId);
    expect(await readFile(join(roots, oldId))).toEqual(diskRoot(OLD_MASTER));
    expect((await f.confirm(made)).status).toBe(204);
    expect(atWrite).toHaveLength(2);
    expect(await currentDiskKeyId(suite.db)).toBe(newId);
    expect((await readdir(roots)).sort()).toEqual([oldId, newId].sort());
    expect(await readFile(join(roots, newId))).toEqual(diskRoot(shownBytes(made)));
  });

  it("tells the prepared download once the venue holds the new key, before the key file changes", async () => {
    const stateDir = await stateFolder(3);
    const seen: unknown[] = [];
    const f = fixture(stateDir, {
      masterKeyTaken: async () => {
        const current = (await readCurrentMasterKey(suite.db))!.publicKey;
        const held = (await keyFile(stateDir)).WAITRON_BACKUP_KEY_NUMBER;
        seen.push([masterKeyId(current).toString("hex"), held]);
      },
    });
    const made = await f.make(true);
    expect(seen).toEqual([]);
    expect((await f.confirm(made)).status).toBe(204);
    const taken = masterKeyId(sealingPublicKey(shownBytes(made))).toString("hex");
    expect(seen).toEqual([[taken, "3"]]);
  });

  it("rotates during venue writes and installs backup key N+1, and the pack's next use repeats a refused old-slot cleanup", async () => {
    const stateDir = await stateFolder(3);
    const oldId = masterKeyId(sealingPublicKey(OLD_MASTER)).toString("hex");
    const roots = join(stateDir, "disk-root");
    await mkdir(roots, { mode: 0o700 });
    await writeFile(join(roots, oldId), diskRoot(OLD_MASTER), { mode: 0o600 });
    let release!: () => void;
    const waitForDisk = new Promise<void>((done) => (release = done));
    const calls: boolean[] = [];
    const turns = createTurns();
    const f = fixture(stateDir, {
      turns,
      writeDiskMasterKey: async (_box, _key, retire) => {
        calls.push(retire);
        if (!retire) await waitForDisk;
        if (retire && calls.length === 2) throw new AppError("box_host.busy", {});
      },
    });
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const confirm = f.confirm(response);
    let attempt: Promise<void> | undefined;
    try {
      await vi.waitFor(() => expect(calls).toEqual([false]));
      let current: Uint8Array | undefined;
      attempt = withTransaction(suite.db, readCurrentMasterKey).then((row) => {
        current = row?.publicKey;
      });
      const previous = new Uint8Array(sealingPublicKey(OLD_MASTER));
      await vi.waitFor(() => expect(current).toEqual(previous), { timeout: 500 });
    } finally {
      release();
      await Promise.all([confirm, attempt]);
    }
    expect((await confirm).status).toBe(204);
    const next = heldBackupKey(shownBytes(response), 4);
    const shownName = decodeURIComponent(response.headers.get("x-waitron-master-key-name")!);
    const file = await readRecoveryPackPdf(new Uint8Array(await response.arrayBuffer()));
    expect(file).toMatchObject({
      bucketCode: null,
      masterKey: encodeMasterKeyCode(shownBytes(response)),
    });
    const held = await keyFile(stateDir);
    expect(held).toMatchObject({
      WAITRON_BACKUP_RECOVERY_KEY: next.key,
      WAITRON_BACKUP_KEY_NUMBER: "4",
      WAITRON_BACKUP_MASTER_KEY_ID: next.masterKeyId,
      WAITRON_BACKUP_MASTER_KEY_DAY: MADE_AT.slice(0, 10),
      WAITRON_BACKUP_KEY_ROTATED_AT: MADE_AT,
    });
    expect(
      masterKeyNameOf(
        Buffer.from(held.WAITRON_BACKUP_MASTER_KEY_ID!, "hex"),
        held.WAITRON_BACKUP_MASTER_KEY_DAY!,
      ),
    ).toBe(shownName);
    // The stream is stopped around the write and the sealed copy follows it, as a key change does.
    expect(f.steps).toEqual(["stream stopped", "sealed", "stream started", "backups reloaded"]);
    expect((await readCurrentMasterKey(suite.db))?.publicKey).toEqual(
      new Uint8Array(sealingPublicKey(shownBytes(response))),
    );
    expect(calls).toEqual([false]);
    const shown = response.headers.get("x-waitron-master-key")!;
    expect((await f.used(shown)).status).toBe(204);
    await turns(async () => {});
    expect(logs).toContainEqual([
      "warn",
      "backup.disk_slot_retire_failed",
      { errorCode: "box_host.busy" },
    ]);
    expect(await readFile(join(roots, next.masterKeyId))).toEqual(diskRoot(shownBytes(response)));
    expect(await readFile(join(roots, oldId))).toEqual(diskRoot(OLD_MASTER));
    expect((await f.used(shown)).status).toBe(204);
    await turns(async () => {});
    expect(await readdir(roots)).toEqual([next.masterKeyId]);
    expect(calls).toEqual([false, true, true]);
  });

  it("printing with the current master key repairs a missing disk root on an installed box", async () => {
    const stateDir = await stateFolder();
    const id = masterKeyId(sealingPublicKey(OLD_MASTER)).toString("hex");
    const writeDiskMasterKey = vi.fn(async () => {});
    writeDiskMasterKey.mockRejectedValueOnce(new AppError("box_host.busy", {}));
    const f = fixture(stateDir, { writeDiskMasterKey });
    const typed = encodeMasterKeyCode(OLD_MASTER);
    const target = join(stateDir, "disk-root", id);
    expect((await f.make(typed)).status).toBe(200);
    await expect(readFile(target)).rejects.toMatchObject({ code: "ENOENT" });
    expect((await f.make(typed)).status).toBe(200);
    expect(await readFile(target)).toEqual(diskRoot(OLD_MASTER));
    expect(writeDiskMasterKey).toHaveBeenCalledTimes(2);
    expect((await f.make(typed)).status).toBe(200);
    expect(writeDiskMasterKey).toHaveBeenCalledTimes(2);
  });

  it("Print on a box without disk-slot support leaves the backup key as it is", async () => {
    const stateDir = await stateFolder(3);
    const before = await readFile(join(stateDir, "backup.env"), "utf8");
    const f = fixture(stateDir);
    const response = await f.make(encodeMasterKeyCode(OLD_MASTER));
    expect(response.status).toBe(200);
    const file = await readRecoveryPackPdf(new Uint8Array(await response.arrayBuffer()));
    expect(file).toMatchObject({ bucketCode: null, masterKey: encodeMasterKeyCode(OLD_MASTER) });
    expect(await readFile(join(stateDir, "backup.env"), "utf8")).toBe(before);
    await expect(readdir(join(stateDir, "disk-root"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.steps).toEqual([]);
  });

  it("with no backup key held, a new master key writes its key 1", async () => {
    const stateDir = await stateFolder(0);
    const f = fixture(stateDir);
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const next = heldBackupKey(shownBytes(response), 1);
    await response.arrayBuffer();
    expect((await f.confirm(response)).status).toBe(204);
    expect(await keyFile(stateDir)).toMatchObject({
      WAITRON_BACKUP_RECOVERY_KEY: next.key,
      WAITRON_BACKUP_KEY_NUMBER: "1",
      WAITRON_BACKUP_MASTER_KEY_ID: next.masterKeyId,
    });
  });

  it("with a backup key held whose number backup.env lacks, a new master key writes its key 1", async () => {
    const stateDir = await stateFolder(3);
    const held = await keyFile(stateDir);
    delete held.WAITRON_BACKUP_KEY_NUMBER;
    await writeFile(join(stateDir, "backup.env"), formatEnvFile(held), { mode: 0o600 });
    const f = fixture(stateDir);
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const next = heldBackupKey(shownBytes(response), 1);
    await response.arrayBuffer();
    expect((await f.confirm(response)).status).toBe(204);
    expect(await keyFile(stateDir)).toMatchObject({
      WAITRON_BACKUP_RECOVERY_KEY: next.key,
      WAITRON_BACKUP_KEY_NUMBER: "1",
    });
  });

  it("a pack made with a new master key is recorded as the key's pack", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const response = await f.make(true);
    const next = heldBackupKey(shownBytes(response), 4);
    await response.arrayBuffer();
    expect((await f.confirm(response)).status).toBe(204);
    expect(await readPackRecord(suite.db)).toMatchObject({ number: 1, masterKeyPack: 1 });
    const status = await f.status();
    expect(status.backupKey).toEqual({
      number: 4,
      fingerprint: keyFingerprint(next.key),
      changedAt: MADE_AT,
      fromCurrentMasterKey: true,
    });
  });

  it("a failed backup.env write after the confirm's commit answers that the backup key did not change, and the status says it is not from the current master key", async () => {
    const stateDir = await stateFolder(3);
    const before = await readFile(join(stateDir, "backup.env"), "utf8");
    const f = fixture(stateDir);
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const shown = shownBytes(response);
    const file = await readRecoveryPackPdf(new Uint8Array(await response.arrayBuffer()));
    expect(file.number).toBe(1);
    // A folder nothing can be written into: the key file cannot be replaced.
    await chmod(stateDir, 0o500);
    const confirmed = await f.confirm(response);
    await chmod(stateDir, 0o700);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ backupKeyChanged: false });
    const current = await withTransaction(suite.db, (tx) => readCurrentMasterKey(tx));
    expect(Buffer.from(current!.publicKey)).toEqual(sealingPublicKey(shown));
    expect(await readFile(join(stateDir, "backup.env"), "utf8")).toBe(before);
    expect(logs).toContainEqual([
      "warn",
      "backup.key_change_after_master_key_failed",
      { errorCode: "EACCES" },
    ]);
    expect((await f.status()).backupKey).toEqual({
      number: 3,
      fingerprint: keyFingerprint(heldBackupKey(OLD_MASTER, 3).key),
      changedAt: OLD_ROTATED_AT,
      fromCurrentMasterKey: false,
    });
    // The same confirm again, as after a lost answer, still says so.
    const again = await f.confirm(response);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ backupKeyChanged: false });
  });

  it("after a failed backup.env write, Change the backup key with the new master key writes the next backup key from the pack’s master key", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const typed = response.headers.get("x-waitron-master-key")!;
    const file = await readRecoveryPackPdf(new Uint8Array(await response.arrayBuffer()));
    await chmod(stateDir, 0o500);
    const confirmed = await f.confirm(response);
    await chmod(stateDir, 0o700);
    expect(confirmed.status).toBe(200);
    const printed = heldBackupKey(decodeMasterKeyCode(file.masterKey!), 4).key;
    expect((await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY).toBe(
      heldBackupKey(OLD_MASTER, 3).key,
    );

    const changed = await (
      await rotateApp(stateDir)
    ).post("/api/backup/rotate", { masterKey: typed });
    expect(changed.status).toBe(200);
    await changed.arrayBuffer();
    expect(await keyFile(stateDir)).toMatchObject({
      WAITRON_BACKUP_RECOVERY_KEY: printed,
      WAITRON_BACKUP_KEY_NUMBER: "4",
      WAITRON_BACKUP_MASTER_KEY_ID: masterKeyId(
        sealingPublicKey(decodeMasterKeyCode(typed)),
      ).toString("hex"),
    });
    expect((await f.status()).backupKey).toMatchObject({
      number: 4,
      fingerprint: keyFingerprint(printed),
      fromCurrentMasterKey: true,
    });
  }, 60_000);
});

/** The backup routes, whose "Change the backup key" writes to `stateDir`'s `backup.env`. */
async function rotateApp(
  stateDir: string,
  waitingMasterKey: WaitingMasterKeyHolder = new WaitingMasterKeyHolder(),
) {
  const dest = await folder("pack-backup-key-dest-");
  const venueDir = await folder("pack-backup-key-venue-");
  const sup = supervisorWithJob({
    nodeId: BACKUP_NODE_ID,
    buildConfig: async () =>
      loadBackupSettings({
        env: await loadBoxEnv({}, stateDir),
        readSealed: async () => ({
          ...ARCHIVES,
          revision: "1",
          destinations: [{ kind: "local-fs", id: "local", dir: dest }],
        }),
      }),
    readSingletonRole: () => "primary",
    venueDir,
    modules: ALL_MODULES,
    environment: "production",
    stateDir,
    jitterSeed: "seed",
    readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    log: () => {},
  });
  stops.push(() => sup.stop());
  await sup.reload();
  const app = new Hono();
  mountBackupApi(
    app,
    {
      supervisor: sup,
      db: suite.db,
      ring: PACK_RING,
      stateDir,
      readRecoveryKey: async () => loadRecoveryKey(await loadBoxEnv({}, stateDir)),
      readBoxEnv: () => loadBoxEnv({}, stateDir),
      sealedState: { refresh: async () => "sealed" },
      readStream: () => ({ state: "off" }),
      stream: { reload: async (write) => void (await write?.()) },
      turns: createTurns(),
      waitingMasterKey,
    },
    () => {},
  );
  return packRequests(app, { token: () => admin.token, sockets });
}

describe("a new master key whose pack never arrived", () => {
  it("never becomes current, and a second new master key needs only the sign-in", async () => {
    const stateDir = await stateFolder(3);
    let at = Date.parse(MADE_AT);
    const f = fixture(stateDir, { now: () => new Date((at += 60_000)) });
    const oldName = (await withTransaction(suite.db, (tx) => readCurrentMasterKey(tx)))!.name;
    const first = await f.make(true);
    expect(first.status).toBe(200);
    const firstName = decodeURIComponent(first.headers.get("x-waitron-master-key-name")!);
    await first.arrayBuffer();
    expect(await f.status()).toMatchObject({
      masterKey: { name: oldName, pack: null },
      newKeyWaiting: true,
    });
    expect(await readPackRecord(suite.db)).toBeNull();

    const second = await f.make(true, {}, { locale: "en", newMasterKey: true });
    expect(second.status).toBe(200);
    // The first key was never confirmed, so its number is reserved again.
    expect(second.headers.get("x-waitron-recovery-pack")).toBe("1");
    const secondBytes = shownBytes(second);
    const secondName = decodeURIComponent(second.headers.get("x-waitron-master-key-name")!);
    await second.arrayBuffer();
    expect(secondName).not.toBe(firstName);
    expect((await f.confirm(second)).status).toBe(204);
    const current = await withTransaction(suite.db, (tx) => readCurrentMasterKey(tx));
    expect(Buffer.from(current!.publicKey)).toEqual(sealingPublicKey(secondBytes));
    expect(await keyFile(stateDir)).toMatchObject({
      WAITRON_BACKUP_RECOVERY_KEY: heldBackupKey(secondBytes, 4).key,
      WAITRON_BACKUP_KEY_NUMBER: "4",
    });
    expect(await f.status()).toMatchObject({ masterKey: { name: secondName, pack: 1 } });
    expect(await readPackRecord(suite.db)).toMatchObject({ number: 1, masterKeyPack: 1 });
  });
});

describe("the backup key is written only once the pack and its master key are saved", () => {
  const masterKeyRows = () => suite.db.select().from(masterKeys);

  it("a refused pack writes no backup key and restarts no stream", async () => {
    const stateDir = await stateFolder(3);
    const before = await readFile(join(stateDir, "backup.env"), "utf8");
    const rowsBefore = await masterKeyRows();
    const f = fixture(stateDir, {
      loadFonts: async () => {
        throw new Error("no fonts");
      },
    });
    const response = await f.make(true);
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.has("x-waitron-master-key")).toBe(false);
    expect(await readFile(join(stateDir, "backup.env"), "utf8")).toBe(before);
    expect(f.steps).toEqual([]);
    expect(await masterKeyRows()).toEqual(rowsBefore);
    expect(await readPackRecord(suite.db)).toBeNull();
  });

  it("a failed backup reload after the key is written is logged, and answers that backups still use the old backup key", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir, {
      reloadBackups: async () => {
        throw new Error("reload refused");
      },
      // A refused reload leaves the running backups on the key they held.
      backups: () => ({ recoveryKey: heldBackupKey(OLD_MASTER, 3).key }),
    });
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const next = heldBackupKey(shownBytes(response), 4);
    await response.arrayBuffer();
    const confirmed = await f.confirm(response);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ backupKeyChanged: false });
    expect((await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY).toBe(next.key);
    const events = logs.filter(([level]) => level === "warn").map(([, event]) => event);
    expect(events).toEqual(["backup.reload_after_write_failed"]);
    expect((await f.status()).backupKey).toMatchObject({ number: 4, fromCurrentMasterKey: true });
  });

  it("reloads the backups when a step after the key file's write fails", async () => {
    const stateDir = await stateFolder(3);
    let running = heldBackupKey(OLD_MASTER, 3).key;
    const f = fixture(stateDir, {
      streamStartFails: true,
      reloadBackups: async () => {
        running = (await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY!;
      },
      backups: () => ({ recoveryKey: running }),
    });
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const next = heldBackupKey(shownBytes(response), 4);
    await response.arrayBuffer();
    expect((await f.confirm(response)).status).toBe(204);
    expect((await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY).toBe(next.key);
    expect(f.steps).toEqual(["stream stopped", "sealed", "backups reloaded"]);
    expect(logs).toContainEqual([
      "warn",
      "backup.key_change_after_master_key_failed",
      { errorCode: "unknown" },
    ]);
  });

  it("answers that the backup key did not change when backup.env cannot be read after a failed step", async () => {
    const stateDir = await stateFolder(3);
    let refuseRead = false;
    const f = fixture(stateDir, {
      streamStartFails: true,
      readBoxEnv: async () => {
        if (refuseRead) {
          refuseRead = false;
          throw new Error("backup.env unreadable");
        }
        return loadBoxEnv({}, stateDir);
      },
    });
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const next = heldBackupKey(shownBytes(response), 4);
    await response.arrayBuffer();
    refuseRead = true;
    const confirmed = await f.confirm(response);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({ backupKeyChanged: false });
    expect(refuseRead).toBe(false);
    expect((await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY).toBe(next.key);
  });
});

describe("the status's backup key", () => {
  it("is from the current master key when backup.env names its id", async () => {
    const stateDir = await stateFolder(2);
    expect((await fixture(stateDir).status()).backupKey).toEqual({
      number: 2,
      fingerprint: keyFingerprint(heldBackupKey(OLD_MASTER, 2).key),
      changedAt: OLD_ROTATED_AT,
      fromCurrentMasterKey: true,
    });
  });

  it("is not from the current master key when backup.env names another master key's id", async () => {
    const stateDir = await stateFolder(0);
    const other = heldBackupKey(makeMasterKey(), 1);
    await writeBackupKey(stateDir, other);
    expect((await fixture(stateDir).status()).backupKey).toEqual({
      number: 1,
      fingerprint: keyFingerprint(other.key),
      changedAt: null,
      fromCurrentMasterKey: false,
    });
  });

  it("is null when there is no backup.env", async () => {
    const stateDir = await stateFolder(0);
    expect((await fixture(stateDir).status()).backupKey).toBeNull();
  });
});

describe("a backup written after a new master key", () => {
  async function newMasterKeyThenBackup() {
    const stateDir = await stateFolder(3);
    const dest = await folder("pack-backup-key-dest-");
    const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
    const sup = supervisorWithJob({
      nodeId: node.nodeId,
      buildConfig: async () =>
        loadBackupSettings({
          env: await loadBoxEnv({}, stateDir),
          readSealed: async () => ({
            ...ARCHIVES,
            revision: "1",
            destinations: [{ kind: "local-fs", id: "local", dir: dest }],
          }),
        }),
      readSingletonRole: () => "primary",
      venueDir: dirname(database),
      modules: ALL_MODULES,
      environment: "preproduction",
      stateDir,
      jitterSeed: "seed",
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
      log: () => {},
    });
    stops.push(() => sup.stop());
    await sup.reload();
    const f = fixture(stateDir, { reloadBackups: () => sup.reload() });
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const newBytes = shownBytes(response);
    await response.arrayBuffer();
    expect((await f.confirm(response)).status).toBe(204);
    // The reload after the change starts a backup under the new key.
    const written = await poll(async () => {
      const names = (await readdir(dest)).filter((name) => name.endsWith(".backup.enc"));
      for (const name of names) {
        const header = await readArtifactFileHeader(join(dest, name));
        if (header.version === 2 && header.keyNumber === 4) return { name, header };
      }
      return undefined;
    });
    return { path: join(dest, written.name), header: written.header, newBytes, out: dest };
  }

  it("opens with the new key and names it", async () => {
    const { path, header, newBytes, out } = await newMasterKeyThenBackup();
    expect(header).toEqual({
      version: 2,
      masterKeyId: masterKeyId(sealingPublicKey(newBytes)),
      keyNumber: 4,
      masterKeyDay: MADE_AT.slice(0, 10),
    });
    expect(masterKeyNameOf(header.masterKeyId, header.masterKeyDay)).toBe(
      (await withTransaction(suite.db, (tx) => readCurrentMasterKey(tx)))!.name,
    );
    await expect(
      decryptBackupFile(path, join(out, "opened"), heldBackupKey(newBytes, 4).key),
    ).resolves.toMatch(/^[0-9a-f]{64}$/);
  }, 60_000);

  it("the old master key does not open it", async () => {
    const { path, out } = await newMasterKeyThenBackup();
    for (const n of [4, 3]) {
      await expect(
        decryptBackupFile(path, join(out, `old-${n}`), heldBackupKey(OLD_MASTER, n).key),
      ).rejects.toMatchObject({ code: "recovery.passphrase_invalid" });
    }
  }, 60_000);
});

describe("this box's sealed row after a new master key", () => {
  it("a confirmed new master key reseals this box's row to it at once", async () => {
    const stateDir = await stateFolder(3);
    const refresher = createSealedStateRefresher({
      db: suite.db,
      node: suite.node,
      nodeId: node.nodeId,
      stateDir,
      modules: ALL_MODULES,
      resolvers: {},
      environment: "preproduction",
      readSealingKey: () => readSealingKeyFrom(suite.db, stateDir, {}),
      now: () => new Date(MADE_AT),
      log: () => {},
      status: { failedSince: null, errorCode: null },
    });
    const row = async () =>
      (await withTransaction(suite.db, (tx) => readSealedStateRow(tx, node.nodeId)))!;
    expect(await refresher.refresh()).toBe("sealed");
    expect(packetMasterKeyId(await row()).equals(masterKeyId(sealingPublicKey(OLD_MASTER)))).toBe(
      true,
    );

    const f = fixture(stateDir, { sealedState: refresher });
    const response = await f.make(true);
    expect(response.status).toBe(200);
    const newBytes = shownBytes(response);
    await response.arrayBuffer();
    expect((await f.confirm(response)).status).toBe(204);

    const sealed = await row();
    expect(packetMasterKeyId(sealed).equals(masterKeyId(sealingPublicKey(newBytes)))).toBe(true);
    expect(unsealNodeState(sealed, newBytes).map((e) => e.name)).toContain("secrets/backup.env");
    expect(() => unsealNodeState(sealed, OLD_MASTER)).toThrow(
      expect.objectContaining({ code: "backup.artifact_invalid" }),
    );
  }, 60_000);
});

describe("a new master key takes over only once its pack's arrival is confirmed", () => {
  const masterKeyRows = () => suite.db.select().from(masterKeys).orderBy(masterKeys.number);
  /** What a refused or lost confirm must leave as it was. */
  async function snapshot(stateDir: string, f: { steps: string[] }) {
    return {
      backupEnv: await readFile(join(stateDir, "backup.env"), "utf8"),
      rows: await masterKeyRows(),
      record: await readPackRecord(suite.db),
      steps: [...f.steps],
    };
  }

  it("Make leaves the current master key and backup.env as they are, reloads nothing, and says a key waits", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    expect((await f.status()).newKeyWaiting).toBeUndefined();
    const before = await snapshot(stateDir, f);
    const response = await f.make(true);
    expect(response.status).toBe(200);
    await response.arrayBuffer();
    expect(await readFile(join(stateDir, "backup.env"), "utf8")).toBe(before.backupEnv);
    expect(await masterKeyRows()).toEqual(before.rows);
    expect(f.steps).toEqual([]);
    expect((await f.status()).newKeyWaiting).toBe(true);
  });

  it("the confirm with the shown key makes it current with the pack's time, writes the backup key derived from the printed master key and reloads backups", async () => {
    const stateDir = await stateFolder(3);
    let at = Date.parse(MADE_AT);
    const f = fixture(stateDir, { now: () => new Date((at += 60_000)) });
    const made = await f.make(true);
    const madeAt = made.headers.get("x-waitron-recovery-pack-made-at")!;
    const shown = shownBytes(made);
    const shownName = decodeURIComponent(made.headers.get("x-waitron-master-key-name")!);
    const file = await readRecoveryPackPdf(new Uint8Array(await made.arrayBuffer()));
    const printed = heldBackupKey(decodeMasterKeyCode(file.masterKey!), 4).key;
    expect(f.steps).toEqual([]);

    const confirmed = await f.confirm(made);
    expect(confirmed.status).toBe(204);
    const current = await withTransaction(suite.db, (tx) => readCurrentMasterKey(tx));
    expect(current).toMatchObject({
      number: 2,
      name: shownName,
      madeAt: new Date(madeAt),
      madeBy: admin.personId,
    });
    expect(Buffer.from(current!.publicKey)).toEqual(sealingPublicKey(shown));
    expect(await keyFile(stateDir)).toMatchObject({
      WAITRON_BACKUP_RECOVERY_KEY: printed,
      WAITRON_BACKUP_KEY_NUMBER: "4",
      WAITRON_BACKUP_MASTER_KEY_ID: masterKeyId(sealingPublicKey(shown)).toString("hex"),
      WAITRON_BACKUP_KEY_ROTATED_AT: madeAt,
    });
    expect(f.steps).toEqual(["stream stopped", "sealed", "stream started", "backups reloaded"]);
    expect(await readPackRecord(suite.db)).toEqual({
      number: 1,
      madeAt,
      madeBy: admin.personId,
      cloudQr: false,
      masterKeyPack: 1,
      copiesDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect((await f.status()).newKeyWaiting).toBeUndefined();
  });

  it("a Change the backup key between the make and the confirm forgets the waiting key, so the confirm is refused", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    await made.arrayBuffer();
    const changed = await (
      await rotateApp(stateDir, f.waitingMasterKey)
    ).post("/api/backup/rotate", { masterKey: encodeMasterKeyCode(OLD_MASTER) });
    expect(changed.status).toBe(200);
    await changed.arrayBuffer();
    expect((await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY).toBe(
      heldBackupKey(OLD_MASTER, 4).key,
    );
    expect((await f.status()).newKeyWaiting).toBeUndefined();
    const before = await snapshot(stateDir, f);
    expect(before.rows).toHaveLength(1);

    const response = await f.confirm(made);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
    expect(f.steps).toEqual([]);
  }, 60_000);

  it("a refused Change the backup key keeps the waiting key, and its confirm still takes it", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    const file = await readRecoveryPackPdf(new Uint8Array(await made.arrayBuffer()));
    const printed = heldBackupKey(decodeMasterKeyCode(file.masterKey!), 4).key;
    const refused = await (
      await rotateApp(stateDir, f.waitingMasterKey)
    ).post("/api/backup/rotate", { masterKey: encodeMasterKeyCode(makeMasterKey()) });
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "promotion.break_glass_invalid",
    );
    expect((await f.status()).newKeyWaiting).toBe(true);

    expect((await f.confirm(made)).status).toBe(204);
    expect((await keyFile(stateDir)).WAITRON_BACKUP_RECOVERY_KEY).toBe(printed);
  }, 60_000);

  it("a Print while a new key waits ends the wait, and that key's confirm is refused", async () => {
    const stateDir = await stateFolder(3);
    let at = Date.parse(MADE_AT);
    const f = fixture(stateDir, { now: () => new Date((at += 60_000)) });
    const made = await f.make(true);
    await made.arrayBuffer();
    const plain = await f.make(encodeMasterKeyCode(OLD_MASTER));
    // The waiting key reserved number 1 without recording it, so the Print takes it too.
    expect(plain.headers.get("x-waitron-recovery-pack")).toBe("1");
    const file = await readRecoveryPackPdf(new Uint8Array(await plain.arrayBuffer()));
    expect(file).toMatchObject({ bucketCode: null, masterKey: encodeMasterKeyCode(OLD_MASTER) });
    expect((await f.status()).newKeyWaiting).toBeUndefined();
    const before = await snapshot(stateDir, f);

    const response = await f.confirm(made);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
    expect(before.record).toMatchObject({ number: 1, madeBy: admin.personId, masterKeyPack: 1 });
  });

  it.each([
    ["a wrong master key", "wrong"],
    ["a code that is not a master key", "garbage"],
    ["a key a later make replaced", "replaced"],
    ["a key the box forgot when it restarted", "restarted"],
  ] as const)("refuses %s, changing nothing", async (_name, kind) => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    await made.arrayBuffer();
    if (kind === "replaced") await (await f.make(true)).arrayBuffer();
    const before = await snapshot(stateDir, f);
    const masterKey = {
      wrong: encodeMasterKeyCode(makeMasterKey()),
      garbage: "not a master key",
      replaced: made.headers.get("x-waitron-master-key")!,
      restarted: made.headers.get("x-waitron-master-key")!,
    }[kind];
    const confirmer = kind === "restarted" ? fixture(stateDir) : f;
    const response = await confirmer.received(1, {}, { masterKey });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
    expect(confirmer.steps).toEqual([]);
  });

  it("refuses another manager's confirm of a waiting key, changing nothing", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    await made.arrayBuffer();
    const before = await snapshot(stateDir, f);
    const other = await openManagementSession(suite.db, "admin");
    const response = await f.confirm(made, { token: other.token });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
    expect((await f.status()).newKeyWaiting).toBe(true);
  });

  it("refuses a confirm with a field beside the master key, changing nothing", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    await made.arrayBuffer();
    const before = await snapshot(stateDir, f);
    const response = await f.received(
      1,
      {},
      { masterKey: made.headers.get("x-waitron-master-key"), more: 1 },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "shape" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
  });

  it("refuses a confirm whose body is not an object, changing nothing", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    await made.arrayBuffer();
    const before = await snapshot(stateDir, f);
    const response = await f.received(1, {}, null);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "shape" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
  });

  it("refuses a repeated confirm from another person, or for a pack that did not show the current key", async () => {
    const stateDir = await stateFolder(3);
    let at = Date.parse(MADE_AT);
    const f = fixture(stateDir, { now: () => new Date((at += 60_000)) });
    await (await f.make(encodeMasterKeyCode(OLD_MASTER))).arrayBuffer();
    const made = await f.make(true);
    await made.arrayBuffer();
    expect((await f.confirm(made)).status).toBe(204);
    const after = await snapshot(stateDir, f);
    const other = await openManagementSession(suite.db, "admin");
    const shown = made.headers.get("x-waitron-master-key");
    for (const [number, token] of [
      [2, other.token],
      [1, admin.token],
    ] as const) {
      const response = await f.received(number, { token }, { masterKey: shown });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
      });
    }
    expect(await snapshot(stateDir, f)).toEqual(after);
  });

  it("a confirm whose request is gone before its backup turn comes changes nothing", async () => {
    const stateDir = await stateFolder(3);
    const queue = createTurns();
    let handed = 0;
    const turns: Turns = (body) => {
      handed += 1;
      return queue(body);
    };
    const f = fixture(stateDir, { turns });
    const made = await f.make(true);
    await made.arrayBuffer();
    const before = await snapshot(stateDir, f);
    const handedBefore = handed;
    let release!: () => void;
    const held = turns(() => new Promise<void>((resolve) => (release = resolve)));
    const aborted = new AbortController();
    const confirming = f.confirm(made, { signal: aborted.signal });
    await vi.waitFor(() => expect(handed).toBe(handedBefore + 2), { timeout: 30_000 });
    aborted.abort();
    release();
    await held;
    expect((await confirming).status).toBe(400);
    expect(await snapshot(stateDir, f)).toEqual(before);
    expect((await f.status()).newKeyWaiting).toBe(true);
  });

  it("a confirm whose request is gone while it waits for the venue's write lock changes nothing", async () => {
    const stateDir = await stateFolder(3);
    const f = fixture(stateDir);
    const made = await f.make(true);
    await made.arrayBuffer();
    const before = await snapshot(stateDir, f);
    const lockCalls = vi.spyOn(suite.db, "withWriteLock");
    let held!: () => void;
    const holding = new Promise<void>((resolve) => (held = resolve));
    let release!: () => void;
    const lock = suite.db.withWriteLock(async () => {
      held();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await holding;
    const aborted = new AbortController();
    const confirming = f.confirm(made, { signal: aborted.signal });
    try {
      await vi.waitFor(() => expect(lockCalls).toHaveBeenCalledTimes(2), { timeout: 30_000 });
    } finally {
      aborted.abort();
      release();
      await lock;
      lockCalls.mockRestore();
    }
    const response = await confirming;
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(before);
    expect((await f.status()).newKeyWaiting).toBe(true);
  });

  it("a repeated confirm, after the first answer was lost, answers again and writes nothing more", async () => {
    const stateDir = await stateFolder(3);
    let at = Date.parse(MADE_AT);
    const f = fixture(stateDir, { now: () => new Date((at += 60_000)) });
    const made = await f.make(true);
    await made.arrayBuffer();
    expect((await f.confirm(made)).status).toBe(204);
    const after = await snapshot(stateDir, f);
    expect(after.rows).toHaveLength(2);
    expect(after.steps).toEqual(["stream stopped", "sealed", "stream started", "backups reloaded"]);

    const again = await f.confirm(made);
    expect(again.status).toBe(204);
    expect(await snapshot(stateDir, f)).toEqual(after);
    const wrong = await f.received(1, {}, { masterKey: encodeMasterKeyCode(OLD_MASTER) });
    expect(wrong.status).toBe(400);
    expect(await snapshot(stateDir, f)).toEqual(after);
  });

  it("a repeated confirm after a Print still answers 204; another person's is refused", async () => {
    const stateDir = await stateFolder(3);
    let at = Date.parse(MADE_AT);
    const f = fixture(stateDir, { now: () => new Date((at += 60_000)) });
    const made = await f.make(true);
    await made.arrayBuffer();
    expect((await f.confirm(made)).status).toBe(204);
    const shown = made.headers.get("x-waitron-master-key")!;
    const printed = await f.make(shown);
    expect(printed.headers.get("x-waitron-recovery-pack")).toBe("2");
    await printed.arrayBuffer();
    expect(await readPackRecord(suite.db)).toMatchObject({ number: 2, masterKeyPack: 1 });
    const after = await snapshot(stateDir, f);

    expect((await f.confirm(made)).status).toBe(204);
    const other = await openManagementSession(suite.db, "admin");
    const theirs = await f.confirm(made, { token: other.token });
    expect(theirs.status).toBe(400);
    expect(await theirs.json()).toEqual({
      error: { code: "recovery.pack_invalid", params: { reason: "unknown_pack" } },
    });
    expect(await snapshot(stateDir, f)).toEqual(after);
  });
});
