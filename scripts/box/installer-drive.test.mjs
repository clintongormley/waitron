import { storageCommand } from "./storage-host.mjs";
import { openSync, closeSync, unlinkSync } from "node:fs";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { MICROSOFT_RESERVED_TYPE, WAITRON_LAYOUTS, classifyDisk } from "./disk-state.mjs";
import { readInstallerDrive } from "./installer-drive.mjs";
import { createInstallerState, nextInstallerStep } from "./installer-policy.mjs";

const layout = WAITRON_LAYOUTS[0];
const basic = "ebd0a0a2-b9e5-4433-87c0-68b6b72699c7";
const linux = "0fc63daf-8483-4772-8e79-3d69d8477de4";
const efi = "c12a7328-f81f-11d2-ba4b-00a0c93ec93b";
const sector = 4096;
const span = 32 * sector;

function drive(parts = [], label = "gpt", missing = false) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "drive-")));
  onTestFinished(() => rmSync(dir, { recursive: true }));
  const path = join(dir, "disk");
  const diskId = "ata-example";
  symlinkSync(path, join(dir, diskId));
  const bytes = Buffer.alloc(span * (1 + parts.length));
  const row = {
    path,
    type: "disk",
    vendor: " Acme ",
    model: " SSD ",
    size: bytes.length,
    "log-sec": sector,
  };
  const table = {
    device: path,
    label,
    unit: "sectors",
    sectorsize: sector,
    partitions: parts.map(([type, , name], i) => ({ type, name, start: 32 * (i + 1), size: 32 })),
  };
  const calls = [];
  function run(cmd, args) {
    calls.push(cmd);
    if (cmd === "lsblk") return JSON.stringify({ blockdevices: missing ? [] : [row] });
    if (cmd === "sfdisk") return JSON.stringify({ partitiontable: table });
    if (cmd === "blkid") {
      const offset = Number(args[args.indexOf("-O") + 1]);
      if (offset === 0 && parts.length) return "PTTYPE=" + label + "\n";
      const fs = parts[offset / span - 1]?.[1];
      if (fs === "error") throw Object.assign(new Error(), { status: 8 });
      if (!fs) throw Object.assign(new Error(), { status: 2 });
      return "TYPE=" + fs + "\n";
    }
    if (cmd === "cmp") return execFileSync(cmd, args, { encoding: "utf8" });
    throw new Error(cmd);
  }
  function read() {
    writeFileSync(path, bytes);
    const result = readInstallerDrive({ path, diskId, attachment: "internal" }, run, dir, run);
    expect(readFileSync(path).equals(bytes)).toBe(true);
    return result;
  }
  return { read, bytes, row, table, calls, dir };
}

it("reports the named disk and only calls an exact, all-zero disk blank", () => {
  const { read, bytes, row, calls } = drive();
  expect(read()).toEqual({
    maker: "Acme",
    model: "SSD",
    sizeBytes: bytes.length,
    contents: "blank",
    observation: {
      diskId: "ata-example",
      attachment: "internal",
      table: "none",
      partitions: [],
      whole: { content: "none", luks: null },
      nameTag: null,
    },
  });
  expect(calls).toEqual(["lsblk", "blkid", "cmp"]);
  bytes[bytes.length - 1] = 1;
  expect(read().contents).toBe("unknown");
  bytes.fill(0);
  for (const size of [0, bytes.length - sector, bytes.length + sector]) {
    row.size = size;
    expect(read().contents).toBe("unknown");
  }
  row.path += "2";
  expect(() => read()).toThrow();
});

const fat = [efi, "vfat"];
const ext = [linux, "ext4"];

it.each([
  ["windows", [fat, [MICROSOFT_RESERVED_TYPE, null], [basic, "ntfs"]]],
  ["bitlocker", [fat, [basic, "BitLocker"]]],
  ["other-system", [fat, ext]],
  ["unknown", [ext, [basic, "xfs"]]],
  ["unknown", [[linux, "xfs"]]],
  ["unknown", [[basic, "ext4"]]],
  [
    "unknown",
    [
      [basic, "ntfs"],
      [MICROSOFT_RESERVED_TYPE, "error"],
    ],
  ],
  ["damaged-waitron", [[layout.typeGuid, "ext4", layout.partitionName]]],
  ["damaged-waitron", [[layout.typeGuid, "btrfs", layout.partitionName]]],
  ["unknown", [[basic, null, "Windows"]]],
  [
    "unknown",
    [
      [basic, "ntfs"],
      [linux, "ext3"],
    ],
  ],
  ["unknown", [[linux, "crypto_LUKS"]]],
  ["unknown", [[basic, "error"]]],
  ["damaged-waitron", [[basic, "ntfs", layout.partitionName]]],
])("reports %s from bounded partition probes %j", (contents, parts) => {
  const result = drive(parts).read();
  expect(result.contents).toBe(contents);
  const classification = classifyDisk({
    tpm: "enabled",
    secureBoot: "user-mode",
    disks: [result.observation],
  });
  expect(classification.recognised).toBe(
    ["windows", "bitlocker"].includes(contents) ? contents : null,
  );
});

it("reads MBR and refuses partitions outside the disk", () => {
  const { read, table } = drive([["7", "ntfs"]], "dos");
  expect(read().contents).toBe("windows");
  table.partitions[0].size++;
  expect(read().contents).toBe("unknown");
});

it("accepts either sound header, refusing conflicting identities or two broken checksums", () => {
  const { read, bytes } = drive([
    [layout.typeGuid.toUpperCase(), "crypto_LUKS", layout.partitionName],
  ]);
  function header(offset, first = "a") {
    const b = bytes.subarray(span + offset, span + offset + (offset || 16384));
    b.fill(0);
    b.write(offset ? "SKUL" : "LUKS");
    b.writeUInt16BE(0xbabe, 4);
    b.writeUInt16BE(2, 6);
    b.writeBigUInt64BE(BigInt(offset || 16384), 8);
    b.write("sha256", 72);
    b.write(first + "b0e8c1a-5b7d-4e3f-9a6c-1d2b3c4d5e6f", 168);
    b.write(layout.subsystem, 208);
    b.writeBigUInt64BE(BigInt(offset), 256);
    createHash("sha256").update(b).digest().copy(b, 448);
  }
  header(32768);
  expect(read().contents).toBe("waitron");
  bytes.fill(0);
  header(0);
  header(16384);
  expect(read().contents).toBe("waitron");
  header(0, "b");
  expect(read().contents).toBe("damaged-waitron");
  bytes[span + 5000]++;
  expect(read().contents).toBe("waitron");
  bytes[span + 16384 + 5000]++;
  expect(read().contents).toBe("damaged-waitron");
  header(0);
  expect(read().contents).toBe("waitron");
});

it("keeps the model when the vendor is only the bus name", () => {
  const { read, row } = drive();
  row.vendor = "ATA ";
  expect(read()).toMatchObject({ maker: null, model: "SSD" });
});

it("rejects a by-id link pointing elsewhere", () => {
  const { read, dir } = drive();
  unlinkSync(join(dir, "ata-example"));
  symlinkSync(dir, join(dir, "ata-example"));
  expect(read).toThrow("Unclear drive");
});

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal();
  return { ...fs, openSync: vi.fn(fs.openSync), closeSync: vi.fn(fs.closeSync) };
});

it("opens read-only and closes even when probing fails", () => {
  const { read, row, table } = drive([[basic, "error"]]);
  table.partitions[0].size++;
  openSync.mockClear();
  closeSync.mockClear();
  expect(read().contents).toBe("unknown");
  expect(openSync).toHaveBeenCalledWith(row.path, "r");
  expect(closeSync).toHaveBeenCalledWith(openSync.mock.results[0].value);
});

it("retains a drive that disappears from lsblk as unknown", () => {
  expect(drive([], "gpt", true).read().contents).toBe("unknown");
});

it("keeps a Waitron marker after an unclear boot probe", () => {
  const { read } = drive([
    [linux, "error"],
    [layout.typeGuid, "crypto_LUKS", layout.partitionName],
  ]);
  const result = read();
  expect(result.contents).toBe("damaged-waitron");
  expect(result.observation.partitions[0].content).toBe("unreadable");
  expect(
    classifyDisk({ tpm: "enabled", secureBoot: "user-mode", disks: [result.observation] }).kind,
  ).toBe("unknown");
});

it("requires the erase word when the Waitron partition entry is lost", () => {
  const { read, table } = drive([fat, ext, [layout.typeGuid, "crypto_LUKS", layout.partitionName]]);
  table.partitions.pop();
  const result = read();
  expect(result.contents).toBe("other-system");
  const state = createInstallerState({
    atMs: 0,
    clockFloorMs: 1700000000000,
    eraseWord: "ERASE-CONFIRM",
  });
  const observation = { tpm: "enabled", secureBoot: "user-mode", disks: [result.observation] };
  const event = {
    kind: "observed",
    sizeBytes: 121_000_000_000,
    atMs: 1000,
    observation,
    venueTag: null,
  };
  expect(nextInstallerStep(state, event)).toMatchObject({
    action: "confirm-erase",
    state: { phase: "awaiting-erase-word" },
  });
});

it("keeps the short probe deadline off the full comparison", () => {
  const { row, dir, bytes } = drive();
  writeFileSync(row.path, bytes);
  const probe = storageCommand({
    exec(command, args, options) {
      if (command === "lsblk") return JSON.stringify({ blockdevices: [row] });
      if (command === "blkid") throw Object.assign(new Error(), { status: 2 });
      throw new Error("comparison given " + options.timeout + " ms");
    },
  });
  expect(
    readInstallerDrive(
      { path: row.path, diskId: "ata-example", attachment: "internal" },
      probe,
      dir,
    ).contents,
  ).toBe("blank");
});
