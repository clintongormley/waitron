import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { checkDisk, classifyOne, hasMarker, hasWaitronSubsystem } from "./disk-state.mjs";
import { storageCommand } from "./storage-host.mjs";

const linuxTypes = ["0fc63daf-8483-4772-8e79-3d69d8477de4", "4f68bce3-e8cd-4db1-96e7-fbcaf984b709"];
const offsets = Array.from({ length: 9 }, (_, i) => 16384 * 2 ** i);

function requireKnown(ok) {
  if (!ok) throw new Error("Unclear drive");
}

function header(fd, start, length, offset) {
  const absent = { state: "absent", uuid: null, subsystem: null };
  const damaged = { ...absent, state: "damaged" };
  if (offset + 512 > length) return absent;
  function read(size) {
    const data = Buffer.alloc(size);
    requireKnown(readSync(fd, data, 0, size, start + offset) === size);
    return data;
  }
  const prefix = read(512);
  if (
    prefix.toString("latin1", 0, 4) !== (offset ? "SKUL" : "LUKS") ||
    prefix.readUInt16BE(4) !== 0xbabe
  )
    return absent;
  const size = Number(prefix.readBigUInt64BE(8));
  if (
    prefix.readUInt16BE(6) !== 2 ||
    !offsets.includes(size) ||
    (offset && offset !== size) ||
    size * 2 > length ||
    prefix.readBigUInt64BE(256) !== BigInt(offset)
  )
    return damaged;
  const data = read(size);
  if (!data.subarray(0, 512).equals(prefix)) return damaged;
  const field = (i, n) => data.toString("latin1", i, i + n).split("\0")[0];
  const uuid = field(168, 40);
  if (field(72, 32) !== "sha256" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(uuid))
    return damaged;
  const digest = createHash("sha256")
    .update(data.fill(0, 448, 512))
    .digest();
  if (!digest.equals(prefix.subarray(448, 480))) return damaged;
  return { state: "valid", uuid, subsystem: field(208, 48) };
}

function probe(run, path, start, length) {
  let output;
  try {
    output = run("blkid", [
      "-p",
      "-O",
      String(start),
      "-S",
      String(length),
      "-s",
      "TYPE",
      "-s",
      "PTTYPE",
      "-o",
      "export",
      path,
    ]);
  } catch (error) {
    if (error.status === 2) return {};
    throw error;
  }
  const tags = output.split("\n").filter((line) => /^(TYPE|PTTYPE)=.+/.test(line));
  requireKnown(tags.length === 1);
  return Object.fromEntries(tags.map((tag) => tag.split("=")));
}

function signature(fd, start, length, type) {
  const first = header(fd, start, length, 0);
  const copies = offsets
    .map((offset) => header(fd, start, length, offset))
    .filter((h) => h.state !== "absent");
  requireKnown(copies.length <= 1);
  if (first.state !== "absent" || copies.length || type === "crypto_LUKS") {
    requireKnown(!type || type === "crypto_LUKS");
    return {
      content: "luks2",
      luks: [first, copies[0] ?? { state: "absent", uuid: null, subsystem: null }],
    };
  }
  const content = { ntfs: "ntfs", BitLocker: "bitlocker", vfat: "vfat" }[type];
  return { content: type ? (content ?? "other") : "none", luks: null };
}

function inspect(fd, path, row, run, compare, disk) {
  const size = row.size;
  const sector = row["log-sec"];
  requireKnown(
    Number.isSafeInteger(size) && size > 0 && [512, 4096].includes(sector) && size % sector === 0,
  );
  const stat = fstatSync(fd);
  requireKnown(stat.isBlockDevice() || stat.size === size);
  const { TYPE, PTTYPE } = probe(run, path, 0, size);
  disk.whole = signature(fd, 0, size, TYPE);
  if (!PTTYPE) {
    disk.table = "none";
    // A missing signature alone says nothing about data after the first blocks.
    if (disk.whole.content === "none") {
      requireKnown(disk.attachment === "internal");
      compare("cmp", ["-s", "-n", String(size), path, "/dev/zero"]);
    }
    return false;
  }
  requireKnown(["gpt", "dos"].includes(PTTYPE) && disk.whole.content === "none");
  const table = JSON.parse(run("sfdisk", ["--json", path])).partitiontable;
  requireKnown(
    table.device === path &&
      table.label === PTTYPE &&
      table.unit === "sectors" &&
      table.sectorsize === sector &&
      Array.isArray(table.partitions),
  );
  disk.table = PTTYPE === "dos" ? "mbr" : "gpt";
  let end = sector;
  let linux = false;
  let other = false;
  for (const part of table.partitions.sort((a, b) => a.start - b.start)) {
    const start = part.start * sector;
    const length = part.size * sector;
    requireKnown(
      Number.isSafeInteger(part.start) &&
        Number.isSafeInteger(part.size) &&
        start >= end &&
        length > 0 &&
        start + length <= size,
    );
    end = start + length;
    const typeGuid = disk.table === "gpt" ? part.type.toLowerCase() : null;
    let sig;
    try {
      const tags = probe(run, path, start, length);
      requireKnown(!tags.PTTYPE);
      sig = signature(fd, start, length, tags.TYPE);
      if (sig.content === "other") {
        if (linuxTypes.includes(typeGuid) && ["ext2", "ext3", "ext4"].includes(tags.TYPE))
          linux = true;
        else other = true;
      }
    } catch {
      sig = { content: "unreadable", luks: null };
    }
    disk.partitions.push({ ...sig, typeGuid, name: part.name ?? "" });
  }
  return linux && !other && disk.partitions.every((p) => ["other", "vfat"].includes(p.content));
}

/** Run in a separate process from the download and controls. A full blank check can take minutes. */
export function readInstallerDrive(
  { path, diskId, attachment },
  run,
  byId = "/dev/disk/by-id",
  compare = execFileSync,
) {
  const unknown = {
    diskId,
    attachment,
    table: "unreadable",
    partitions: [],
    whole: { content: "unreadable", luks: null },
    nameTag: null,
  };
  checkDisk(unknown);
  requireKnown(realpathSync(join(byId, diskId)) === path);
  run ??= storageCommand();
  let maker = null,
    model = null,
    sizeBytes = null;
  const unclear = () => ({ maker, model, sizeBytes, contents: "unknown", observation: unknown });
  let rows;
  try {
    rows = JSON.parse(
      run("lsblk", ["-Jbd", "-o", "PATH,TYPE,VENDOR,MODEL,SIZE,LOG-SEC", path]),
    ).blockdevices;
  } catch {
    return unclear();
  }
  if (!Array.isArray(rows) || !rows[0]) return unclear();
  const [row] = rows;
  requireKnown(rows.length === 1 && row.path === path && row.type === "disk");
  maker = row.vendor?.trim() || null;
  if (maker === "ATA") maker = null;
  model = row.model?.trim() || null;
  sizeBytes = row.size;
  const observation = { ...unknown, partitions: [] };
  try {
    const fd = openSync(path, "r");
    let linux;
    try {
      linux = inspect(fd, path, row, run, compare, observation);
    } finally {
      closeSync(fd);
    }
    checkDisk(observation);
    const { kind, recognised } = classifyOne(observation);
    let contents = recognised ?? kind;
    if (kind === "unknown") {
      if (observation.partitions.some(hasMarker) || hasWaitronSubsystem(observation.whole))
        contents = "damaged-waitron";
      else if (linux) contents = "other-system";
    }
    return { maker, model, sizeBytes, contents, observation };
  } catch {
    return unclear();
  }
}
