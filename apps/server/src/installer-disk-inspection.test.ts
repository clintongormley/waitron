import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { sales, stampDeployment } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedCashSale } from "@waitron/db/testing/seed.js";
import { seedPendingSubmissions } from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { selectFiscalModule } from "@waitron/module";
import { VENUE_FILE, WAL_SUFFIX, SHM_SUFFIX, JOURNAL_SUFFIX } from "@waitron/store";
import { ALL_MODULES } from "./modules.js";
import { writeModuleConfig } from "./module-config.js";
import { expect, it, onTestFinished } from "vitest";
import { readDiskSnapshot, readSnapshotVenue } from "./installer-disk-inspection.js";
import { readdir, rename } from "node:fs/promises";
import { encodeMasterKeyCode } from "@waitron/shared";
import { diskKeyId } from "./disk-root.js";
import { inspectDisk } from "./installer-disk-inspection.js";

it("replays the filesystem log only on a memory snapshot and releases it after a failed read", async () => {
  const commands: string[] = [];
  const run = async (command: string, args: string[]) => {
    commands.push([command, ...args].join(" "));
    if (command === "stat") return "tmpfs\n";
    if (command === "blockdev") return "491520\n";
    if (command === "losetup") return "/dev/loop7\n";
    return "";
  };
  await expect(
    readDiskSnapshot(run, "old", "/run/trial", async (mount) => {
      commands.push("read " + mount);
      throw new Error("unreadable");
    }),
  ).rejects.toThrow("unreadable");
  expect(commands).toEqual([
    "stat -f -c %T /run/trial",
    "blockdev --getsz /dev/mapper/old",
    "truncate -s 64M /run/trial/cow",
    "losetup -f --show /run/trial/cow",
    "dmsetup create old-view --table 0 491520 snapshot /dev/mapper/old /dev/loop7 N 8",
    "mount -t btrfs -o nodev,nosuid,noexec,subvol=@volumes /dev/mapper/old-view /run/trial/volumes",
    "read /run/trial/volumes",
    "umount /run/trial/volumes",
    "dmsetup remove --retry old-view",
    "losetup -d /dev/loop7",
  ]);
});

it("refuses a disk-backed scratch directory before creating a writable layer", async () => {
  await expect(
    readDiskSnapshot(
      async () => "ext4",
      "old",
      "/run/trial",
      async () => "sale",
    ),
  ).rejects.toThrow("tmpfs");
});

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function snapshot() {
  const mount = await mkdtemp(join(tmpdir(), "inspection-"));
  onTestFinished(() => rm(mount, { recursive: true, force: true }));
  const venue = join(mount, "waitron_state", "_data", "venue");
  await mkdir(venue, { recursive: true });
  const source = suite.db
    .all<{ name: string; file: string }>(sql`pragma database_list`)
    .find((row) => row.name === "main")!.file;
  const file = join(venue, VENUE_FILE);
  await copyFile(source, file);
  return { mount, file, source };
}

async function prepare(environment: "production" | "preproduction", backend = "verifactu") {
  await stampDeployment(suite.db, environment);
  await writeModuleConfig(
    suite.db,
    selectFiscalModule(ALL_MODULES, backend, { overrides: new Map() }),
    null,
  );
}

it("reads the newest correction and filing from the WAL with or without shared memory", async () => {
  await prepare("production");
  await seedCashSale(suite.db);
  const [original] = await suite.db.select().from(sales);
  suite.db.all(sql`pragma wal_checkpoint(truncate)`);
  const { mount, file, source } = await snapshot();
  const latest = "2026-10-17T10:00:00.000Z";
  await suite.db.insert(sales).values({
    ...original!,
    id: randomUUID(),
    invoiceNumber: 2,
    issuedAt: latest,
    total: -1000,
    correctsSaleId: original!.id,
    correctionReason: "article_80",
  });
  await seedPendingSubmissions(suite.db, { count: 1 });
  await expect(readSnapshotVenue(mount)).resolves.toEqual({
    lastSaleAt: original!.issuedAt,
    unsentRecords: 0,
  });
  await copyFile(source + WAL_SUFFIX, file + WAL_SUFFIX);
  await copyFile(source + SHM_SUFFIX, file + SHM_SUFFIX);
  const expected = { lastSaleAt: latest, unsentRecords: 1 };
  await expect(readSnapshotVenue(mount)).resolves.toEqual(expected);
  await rm(file + SHM_SUFFIX);
  await expect(readSnapshotVenue(mount)).resolves.toEqual(expected);
});

it.each([
  ["production", "verifactu", 0],
  ["production", "none", null],
  ["preproduction", "verifactu", null],
] as const)("reads an empty %s %s disk", async (environment, backend, unsentRecords) => {
  await prepare(environment, backend);
  suite.db.all(sql`pragma wal_checkpoint(truncate)`);
  const { mount } = await snapshot();
  await expect(readSnapshotVenue(mount)).resolves.toEqual({ lastSaleAt: null, unsentRecords });
});

it("refuses a linked volume and a rollback journal", async () => {
  await prepare("production");
  suite.db.all(sql`pragma wal_checkpoint(truncate)`);
  const { mount, file } = await snapshot();
  await writeFile(file + JOURNAL_SUFFIX, "");
  await expect(readSnapshotVenue(mount)).rejects.toThrow();
  await rm(file + JOURNAL_SUFFIX);
  await expect(readSnapshotVenue(mount)).resolves.toMatchObject({ unsentRecords: 0 });
  const linked = join(mount, "linked");
  await mkdir(linked);
  await symlink(join(mount, "waitron_state"), join(linked, "waitron_state"));
  await expect(readSnapshotVenue(linked)).rejects.toThrow();
});

const master = new Uint8Array(16).fill(7);
const uuid = randomUUID();
const token = {
  type: "waitron-master-key",
  keyslots: ["1"],
  boxId: randomUUID(),
  masterKeyId: diskKeyId(master),
};

async function inspect(scenario: string) {
  const root = await mkdtemp(join(tmpdir(), "disk-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const calls: string[] = [];
  let secret: Uint8Array | undefined;
  const command = async (name: string, args: string[], input?: Uint8Array) => {
    calls.push([name, ...args].join(" "));
    let stdout = "";
    if (name === "losetup" && args.includes("--show"))
      stdout = args.includes("--read-only") ? "/dev/loop3" : "/dev/loop4";
    if (args[0] === "luksUUID") stdout = scenario === "changed" ? randomUUID() : uuid;
    if (args[0] === "luksDump")
      stdout = JSON.stringify({
        tokens:
          scenario === "missing"
            ? {}
            : {
                0: {
                  ...token,
                  keyslots: ["0"],
                  masterKeyId: diskKeyId(new Uint8Array(16).fill(8)),
                },
                1: token,
              },
        keyslots: scenario === "retired" ? {} : { 0: {}, 1: {} },
      });
    if (args[0] === "open") {
      secret = input;
      if (scenario === "wrong") return { status: 2, stdout: "" };
      if (scenario === "io") return { status: 4, stdout: "" };
    }
    if (name === "stat") stdout = "tmpfs";
    if (name === "blockdev") stdout = "491520";
    if (name === "mount" && scenario === "ok") {
      await prepare("production");
      suite.db.all(sql`pragma wal_checkpoint(truncate)`);
      const { mount } = await snapshot();
      await rename(join(mount, "waitron_state"), join(args.at(-1)!, "waitron_state"));
    }
    if (name === "umount")
      await rm(join(args[0]!, "waitron_state"), { recursive: true, force: true });
    return { status: 0, stdout };
  };
  const result = await inspectDisk(
    "/dev/vda",
    uuid,
    scenario === "invalid"
      ? "bad"
      : encodeMasterKeyCode(scenario === "unknown" ? new Uint8Array(16).fill(9) : master),
    command,
    root,
  );
  expect(await readdir(root)).toEqual([]);
  expect(calls.at(-1)).toBe("losetup -d /dev/loop3");
  return { calls, result, secret };
}

it("opens only the selected read-only loop and releases both mappings before answering", async () => {
  const { calls, result, secret } = await inspect("ok");
  expect(result).toEqual({ status: "ok", lastSaleAt: null, unsentRecords: 0 });
  expect(calls.slice(0, 3)).toEqual([
    "losetup --read-only -f --show /dev/vda",
    "cryptsetup luksUUID /dev/loop3",
    "cryptsetup luksDump --dump-json-metadata /dev/loop3",
  ]);
  expect(calls[3]).toMatch(
    /^cryptsetup open --readonly --key-slot 1 --key-file \/proc\/self\/fd\/3 \/dev\/loop3 waitron-inspect-\w+$/,
  );
  expect(secret).toEqual(new Uint8Array(71));
  expect(calls.join(" ")).not.toContain(encodeMasterKeyCode(master));
  expect(calls.at(-2)).toMatch(/^cryptsetup close waitron-inspect-/);
});

it.each([
  ["changed", "unavailable"],
  ["missing", "no-master-slot"],
  ["retired", "no-master-slot"],
  ["unknown", "wrong-key"],
  ["invalid", "wrong-key"],
  ["wrong", "wrong-key"],
  ["io", "unavailable"],
  ["unreadable", "unavailable"],
])("reports %s and unwinds only acquired devices", async (scenario, expected) => {
  const { calls, result } = await inspect(scenario!);
  expect(result).toEqual({ status: expected });
  expect(calls.some((c) => c.startsWith("cryptsetup open"))).toBe(
    ["wrong", "io", "unreadable"].includes(scenario!),
  );
  expect(calls.some((c) => c.startsWith("cryptsetup close"))).toBe(scenario === "unreadable");
});
