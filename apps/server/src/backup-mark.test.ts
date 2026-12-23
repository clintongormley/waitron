import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { backupKey, sealingPublicKey } from "@waitron/credentials";
import { invoiceSeries, nodes, taxpayer, withTransaction } from "@waitron/db";
import { seedBusinessDay, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { encryptArtifact, encryptArtifactUnderBackupKey } from "./artifact-cipher.js";
import { packArchive, unpackArchive, type ArchiveEntry } from "./backup-archive.js";
import { backupKeyFrameInput } from "./backup-key-record.js";
import { runOnce } from "./backup-sweep.js";
import { LocalFsBackend } from "./local-fs-backend.js";
import { ALL_MODULES } from "./modules.js";
import { validateArtifactFile, type ValidationFileDeps } from "./restore.js";
import { sealNodeState, unsealNodeState } from "./sealed-state.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { markSecret, markUnder, remarked } from "./testing/backup-mark.js";
import { heldBackupKey } from "./testing/backup-key.js";
import { mintMasterKey } from "./testing/master-key.js";
import {
  HELD_BACKUP_FRAME,
  HELD_BACKUP_KEY,
  HELD_MASTER_KEY,
  HELD_MASTER_KEY_TEXT,
  openUnderHeldKey,
} from "./testing/recovery-key.js";

const MARK = "backup-mark.json";
const COPY_KEY = "restore-key.json";
const CLOUD_KEY = "cloud key";
const nodeId = "b7000000-0000-4000-8000-000000000012";
const at = new Date("2026-12-23T00:00:00Z");

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});
const roots: string[] = [];
let captureRoot: string | undefined;
let boxFile: Buffer;
let boxCopy: ArchiveEntry[];
let copy: ArchiveEntry[];
let otherCopy: ArchiveEntry[];

/** One backup run with a folder and Cloud as destinations: the box's own file and Cloud's plaintext. */
async function backUp(frame = HELD_BACKUP_FRAME) {
  const root = await mkdtemp(join(captureRoot!, "run-"));
  const stateDir = join(root, "state");
  for (const rel of RECOVERY_FILES) {
    await mkdir(dirname(join(stateDir, rel)), { recursive: true });
    await writeFile(join(stateDir, rel), `${rel} ${randomUUID()}`);
  }
  await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${nodeId}\n`);
  const store = join(root, "store");
  await mkdir(store);
  const chunks: Uint8Array[] = [];
  await runOnce({
    nodeId,
    db: suite.db,
    node: suite.node,
    modules: ALL_MODULES,
    environment: "preproduction",
    resolvers: {},
    stateDir,
    stagingDir: join(root, "staging"),
    backupKey: frame,
    backends: [new LocalFsBackend("folder", store)],
    cloud: {
      target: {
        id: "cloud",
        roomNeeded: async () => 0,
        async store({ entries }) {
          for await (const chunk of entries()) chunks.push(chunk);
          return { stored: true, errorCode: null };
        },
      },
      readClock: async () => ({ timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] }),
    },
    retain: 1,
    retainDays: 1,
    destinationTimeoutMs: 60_000,
    archive: (path) => suite.db.archiveTo(path),
    signal: new AbortController().signal,
    now: () => at,
    log: () => {},
  });
  const files = (await readdir(store, { recursive: true, withFileTypes: true })).filter((entry) =>
    entry.isFile(),
  );
  expect(files).toHaveLength(1);
  return {
    file: await readFile(join(files[0]!.parentPath, files[0]!.name)),
    cloud: unpackArchive(Buffer.concat(chunks)),
  };
}

beforeAll(async () => {
  captureRoot = await mkdtemp(join(tmpdir(), "backup-mark-"));
  await mintMasterKey(suite.db, { bytes: HELD_MASTER_KEY });
  await withTransaction(suite.db, async (tx) => {
    await tx
      .insert(taxpayer)
      .values({ id: 1, country: "ES", taxId: "89890001K", legalName: "Real name" });
    await seedVenueSettings(tx, { name: "Marked venue", invoiceLocales: ["es"] });
    await seedBusinessDay(tx, {});
    await tx.insert(nodes).values({ id: nodeId, name: "Marked node" });
    await tx.insert(invoiceSeries).values({ nodeId, code: "MARK" });
  });
  const first = await backUp();
  boxFile = first.file;
  boxCopy = unpackArchive(gunzipSync(openUnderHeldKey(boxFile)));
  copy = first.cloud;
  otherCopy = (await backUp()).cloud;
}, 120_000);
afterAll(async () => {
  if (captureRoot !== undefined) await rm(captureRoot, { recursive: true, force: true });
});
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const named = (entries: readonly ArchiveEntry[], name: string) =>
  entries.find((entry) => entry.name === name)!;
const replaced = (entries: readonly ArchiveEntry[], name: string, bytes: Uint8Array) =>
  entries.map((entry) => (entry.name === name ? { name, bytes } : entry));
const without = (entries: readonly ArchiveEntry[], name: string) =>
  entries.filter((entry) => entry.name !== name);
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The key inside a Cloud copy, which writes files of that copy. */
const oneFileKey = (entries: readonly ArchiveEntry[]) =>
  Buffer.from(
    (JSON.parse(Buffer.from(named(entries, COPY_KEY).bytes).toString()) as { key: string }).key,
    "base64url",
  );

async function renamedBusiness(entries: readonly ArchiveEntry[]): Promise<ArchiveEntry[]> {
  const root = await mkdtemp(join(tmpdir(), "backup-mark-edit-"));
  roots.push(root);
  const path = join(root, "edited.db");
  await writeFile(path, named(entries, "db.dump").bytes);
  const db = new DatabaseSync(path);
  try {
    expect(db.prepare("update taxpayer set legal_name = 'Planted name'").run().changes).toBe(1);
  } finally {
    db.close();
  }
  return replaced(entries, "db.dump", await readFile(path));
}

type Wrapped = Pick<ValidationFileDeps, "recoveryKey"> & { bytes: Uint8Array };
const downloaded = (entries: readonly ArchiveEntry[]): Wrapped => ({
  bytes: encryptArtifactUnderBackupKey(packArchive([...entries]), HELD_BACKUP_FRAME),
  recoveryKey: HELD_BACKUP_KEY.key,
});
const fromCloud = (entries: readonly ArchiveEntry[]): Wrapped => ({
  bytes: encryptArtifact(packArchive([...entries]), CLOUD_KEY),
  recoveryKey: CLOUD_KEY,
});

async function restoring(
  { bytes, recoveryKey }: Wrapped,
  extra: Partial<ValidationFileDeps> = { masterKey: HELD_MASTER_KEY_TEXT },
) {
  const root = await mkdtemp(join(tmpdir(), "backup-mark-restore-"));
  roots.push(root);
  const artifactPath = join(root, "backup.enc");
  await writeFile(artifactPath, bytes);
  return {
    artifactPath,
    recoveryKey,
    stateDir: join(root, "state"),
    stagingDir: join(root, "staging"),
    migrationsRoot: null,
    modules: ALL_MODULES,
    environment: "preproduction" as const,
    ...extra,
  };
}
async function accepts(wrapped: Wrapped, extra?: Partial<ValidationFileDeps>) {
  const validated = await validateArtifactFile(await restoring(wrapped, extra));
  try {
    const db = new DatabaseSync(validated.databasePath, { readOnly: true });
    try {
      expect(db.prepare("select legal_name from taxpayer").get()).toEqual({
        legal_name: "Real name",
      });
    } finally {
      db.close();
    }
    return validated;
  } finally {
    await validated.discard();
  }
}
async function refuses(
  wrapped: Wrapped,
  reason: string,
  extra?: Partial<ValidationFileDeps>,
): Promise<void> {
  const deps = await restoring(wrapped, extra);
  await expect(validateArtifactFile(deps)).rejects.toMatchObject({
    code: "backup.archive_invalid",
    params: { reason },
  });
  expect(await readdir(deps.stagingDir)).toEqual([]);
  expect(await readdir(deps.stateDir)).toEqual([]);
}

it("marks the box's own file and its Cloud copy alike, after everything the mark covers", () => {
  expect(boxCopy.at(-1)).toEqual(markUnder(boxCopy, HELD_BACKUP_FRAME.backupKey));
  expect(boxCopy.map(({ name }) => name)).toEqual([
    "manifest.json",
    "db.dump",
    "node.dump",
    "secrets/trading.env",
    "sealed.wsp",
    MARK,
  ]);
  expect(without(copy, COPY_KEY)).toEqual(boxCopy);
  expect(copy.at(-1)!.name).toBe(COPY_KEY);
});

it("accepts the file the box itself wrote", async () => {
  await accepts({ bytes: boxFile, recoveryKey: HELD_BACKUP_KEY.key });
});

it("puts neither the backup key nor the mark's secret in a Cloud copy", () => {
  const { backupKey: key } = HELD_BACKUP_FRAME;
  const secret = markSecret(key);
  const whole = packArchive(copy);
  for (const held of [Buffer.from(key), secret])
    for (const form of [held, held.toString("hex"), held.toString("base64url")])
      expect(whole.includes(form)).toBe(false);
  expect(whole.includes(oneFileKey(copy).toString("base64url"))).toBe(true);
});

describe.each([
  ["a downloaded file", downloaded],
  ["Cloud's own copy", fromCloud],
])("%s", (_form, wrap) => {
  it("is accepted untouched", async () => {
    await accepts(wrap(copy));
  });

  it("is accepted without the copy key, which the mark does not cover", async () => {
    await accepts(wrap(without(copy, COPY_KEY)));
  });

  it("is refused with a changed business name", async () => {
    await refuses(wrap(await renamedBusiness(copy)), "mark_mismatch");
  });

  it("is refused with a changed business name and its mark stripped", async () => {
    await refuses(wrap(without(await renamedBusiness(copy), MARK)), "mark_missing");
  });

  it("is refused untouched but for a stripped mark", async () => {
    await refuses(wrap(without(copy, MARK)), "mark_missing");
  });

  it("is refused marked again with the key inside a Cloud copy", async () => {
    const changed = await renamedBusiness(copy);
    await refuses(wrap(remarked(changed, oneFileKey(copy))), "mark_mismatch");
  });

  it("is refused with a forged sealed.wsp carrying the sender's own backup key", async () => {
    const own = randomBytes(32);
    const recovery = unsealNodeState(named(copy, "sealed.wsp").bytes, HELD_MASTER_KEY).map(
      (entry) =>
        entry.name === "secrets/backup.env"
          ? {
              ...entry,
              bytes: Buffer.from(
                `WAITRON_BACKUP_RECOVERY_KEY=${own.toString("base64url")}\nWAITRON_BACKUP_KEY_NUMBER=1\n`,
              ),
            }
          : entry,
    );
    const forged = replaced(
      await renamedBusiness(copy),
      "sealed.wsp",
      sealNodeState(recovery, sealingPublicKey(HELD_MASTER_KEY)),
    );
    await refuses(wrap(remarked(forged, own)), "mark_mismatch");
  });

  it("is refused with another genuine copy's sealed part, or that copy's mark", async () => {
    await refuses(
      wrap(replaced(copy, "sealed.wsp", named(otherCopy, "sealed.wsp").bytes)),
      "mark_mismatch",
    );
    await refuses(wrap(replaced(copy, MARK, named(otherCopy, MARK).bytes)), "mark_mismatch");
  });

  it("is refused with a changed trading.env, and with its name spelled another way", async () => {
    const changed = Buffer.from(`WAITRON_NODE_ID=${randomUUID()}\n`);
    await refuses(wrap(replaced(copy, "secrets/trading.env", changed)), "mark_mismatch");
    const respelled = copy.map((entry) =>
      entry.name === "secrets/trading.env" ? { ...entry, name: "secrets/./trading.env" } : entry,
    );
    await refuses(wrap(respelled), "mark_mismatch");
  });

  it("is refused with an entry added, removed or moved", async () => {
    const extra = { name: "secrets/extra.env", bytes: Buffer.from("PLANTED=1\n") };
    await refuses(wrap([...copy, extra]), "mark_mismatch");
    const longer = remarked([...copy, extra], HELD_BACKUP_FRAME.backupKey);
    await accepts(wrap(longer));
    await refuses(wrap(without(longer, extra.name)), "mark_mismatch");
    await refuses(wrap([...copy].reverse()), "mark_mismatch");
  });

  it("is refused with an entry repeated", async () => {
    const deps = await restoring(wrap([...copy, named(copy, "secrets/trading.env")]));
    await expect(validateArtifactFile(deps)).rejects.toMatchObject({
      code: "restore.unsafe_entry_path",
      params: { name: "secrets/trading.env" },
    });
  });

  it.each<[string, string]>([
    ["text that is not JSON", "not JSON"],
    ["null", "null"],
    ["another version", '{"version":2,"keyNumber":1,"mac":"MAC"}'],
    ["key number 0", '{"version":1,"keyNumber":0,"mac":"MAC"}'],
    ["a key number past the largest", '{"version":1,"keyNumber":4294967296,"mac":"MAC"}'],
    ["half a key number", '{"version":1,"keyNumber":1.5,"mac":"MAC"}'],
    ["a key number in text", '{"version":1,"keyNumber":"1","mac":"MAC"}'],
    ["an empty key number", '{"version":1,"keyNumber":"","mac":"MAC"}'],
    ["no key number", '{"version":1,"mac":"MAC"}'],
    ["no checksum", '{"version":1,"keyNumber":1}'],
    ["a checksum cut short", '{"version":1,"keyNumber":1,"mac":"ab"}'],
    ["a checksum given as a list", '{"version":1,"keyNumber":1,"mac":["MAC"]}'],
  ])("is refused when its mark is or has %s", async (_name, text) => {
    const { mac } = JSON.parse(Buffer.from(named(copy, MARK).bytes).toString()) as { mac: string };
    const mark = Buffer.from(text.replace("MAC", mac));
    await refuses(wrap(replaced(copy, MARK, mark)), "mark_invalid");
  });

  it("is refused with two marks", async () => {
    await refuses(wrap([...copy, named(copy, MARK)]), "mark_invalid");
  });
});

it("accepts a backup made under backup key 2, and refuses it marked as key 1's", async () => {
  const second = backupKeyFrameInput(heldBackupKey(HELD_MASTER_KEY, 2));
  const { file, cloud } = await backUp(second);
  expect(JSON.parse(Buffer.from(named(cloud, MARK).bytes).toString())).toMatchObject({
    version: 1,
    keyNumber: 2,
  });
  await accepts({ bytes: file, recoveryKey: heldBackupKey(HELD_MASTER_KEY, 2).key });
  await accepts(fromCloud(cloud));
  const asFirst = remarked(cloud, backupKey(HELD_MASTER_KEY, 2), 1);
  await refuses(fromCloud(asFirst), "mark_mismatch");
});

it("refuses a file in the box's form under a key its sender chose, though that key is handed over", async () => {
  const own = randomBytes(32);
  const changed = remarked(await renamedBusiness(copy), own);
  const bytes = encryptArtifactUnderBackupKey(packArchive(changed), {
    ...HELD_BACKUP_FRAME,
    backupKey: own,
  });
  await refuses({ bytes, recoveryKey: own.toString("base64url") }, "mark_mismatch");
});

describe("with no master key typed", () => {
  const skipSecrets = { skipSecrets: true };

  it("checks a box's file with the held key that opened it", async () => {
    await accepts(downloaded(copy), skipSecrets);
    await refuses(downloaded(await renamedBusiness(copy)), "mark_mismatch", skipSecrets);
  });

  it("refuses Cloud's own copy, untouched or marked with the key that opened it", async () => {
    await refuses(fromCloud(copy), "mark_unchecked", skipSecrets);
    const cloudKey = randomBytes(32);
    const bytes = encryptArtifact(
      packArchive(remarked(copy, cloudKey)),
      cloudKey.toString("base64url"),
    );
    await refuses(
      { bytes, recoveryKey: cloudKey.toString("base64url") },
      "mark_unchecked",
      skipSecrets,
    );
  });

  it("checks Cloud's own copy with the backup key the caller holds", async () => {
    const held = { ...skipSecrets, markKey: HELD_BACKUP_FRAME.backupKey };
    await accepts(fromCloud(copy), held);
    await refuses(fromCloud(await renamedBusiness(copy)), "mark_mismatch", held);
  });

  it("accepts after the restart only the file checked before it", async () => {
    const checked = fromCloud(copy);
    const { openedRecovery } = await accepts(checked);
    expect(openedRecovery!.sourceId).toBe(sha256(checked.bytes));
    await accepts(checked, { openedRecovery });
    const swapped = await restoring(fromCloud(await renamedBusiness(copy)), { openedRecovery });
    await expect(validateArtifactFile(swapped)).rejects.toMatchObject({
      code: "backup.artifact_invalid",
      params: { reason: "staged_source_changed" },
    });
  });
});
