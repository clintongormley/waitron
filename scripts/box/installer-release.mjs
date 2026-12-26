import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { exactRecord } from "./upgrades/contracts.mjs";
import {
  isStableVersion,
  MAX_SIGNED_RELEASE_BYTES,
  readSignedPayload,
  verifyReleaseList,
} from "./release-list.mjs";
import { versionFromTag } from "./verify-release.mjs";

const INSTALLER_VERSION = 1;
const SIZE_LIMIT = 2 ** 31;

function checkIdentity(value) {
  if (
    value.kind !== "installer" ||
    !isStableVersion(value.version) ||
    value.version.length > 32 ||
    typeof value.sourceSha !== "string" ||
    !/^[a-f0-9]{40}$/.test(value.sourceSha) ||
    value.platform !== "linux/amd64" ||
    !Number.isSafeInteger(value.minimumInstaller) ||
    value.minimumInstaller < 1
  )
    throw new Error("Invalid installer identity");
}

function checkedFields(value) {
  checkIdentity(value);
  if (
    !exactRecord(value, [
      "format",
      "kind",
      "version",
      "sourceSha",
      "platform",
      "minimumInstaller",
      "asset",
      "size",
      "sha256",
    ]) ||
    value.format !== 1 ||
    value.asset !== "waitron-disk" ||
    !Number.isInteger(value.size) ||
    value.size < 1 ||
    value.size >= SIZE_LIMIT ||
    typeof value.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.sha256)
  )
    throw new Error("Invalid installer disk");
  return value;
}

export async function buildInstallerRelease(release, disk, minimumInstaller) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of disk) {
    size += chunk.byteLength;
    if (size >= SIZE_LIMIT) throw new Error("Installer disk too large");
    hash.update(chunk);
  }
  return checkedFields({
    format: 1,
    kind: "installer",
    version: release.version,
    sourceSha: release.sourceSha,
    platform: release.platform,
    minimumInstaller,
    asset: "waitron-disk",
    size,
    sha256: hash.digest("hex"),
  });
}

function readDocument(bytes, keys) {
  if (!Array.isArray(keys) || keys.length !== 2 || !keys[0] || !keys[1])
    throw new Error("Expected both installer keys");
  if (bytes.byteLength > MAX_SIGNED_RELEASE_BYTES) throw new Error("Signed file exceeds 16 KiB");
  return readSignedPayload(bytes, keys);
}

export function verifyInstallerRelease(bytes, keys) {
  return checkedFields(readDocument(bytes, keys));
}

function answer(outcome, releaseVersion = null) {
  return { outcome, releaseVersion };
}

export function checkInstallerRelease(tag, list, document, keys) {
  try {
    const version = versionFromTag(tag);
    const value = readDocument(document, keys);
    checkIdentity(value);
    // Future releases can add fields to either document. Check both identities first.
    const tooOld = value.minimumInstaller > INSTALLER_VERSION;
    const release = tooOld ? readDocument(list, keys) : verifyReleaseList(list, keys);
    if (
      release.kind !== "release" ||
      version !== release.version ||
      value.version !== version ||
      value.sourceSha !== release.sourceSha ||
      value.platform !== release.platform
    )
      return answer("signature");

    if (tooOld) return answer("installer-too-old", version);
    const { asset, size, sha256 } = checkedFields(value);
    return { asset, checkDisk: once((chunks) => checkDisk(chunks, size, sha256)) };
  } catch {
    return answer("signature");
  }
}

function once(action) {
  return (...args) => {
    const run = action;
    action = null;
    return run === null ? null : run(...args);
  };
}

async function checkDisk(chunks, size, sha256) {
  const bytes = Buffer.alloc(size);
  const hash = createHash("sha256");
  try {
    let offset = 0;
    for await (const chunk of chunks) {
      if (!(chunk instanceof Uint8Array)) return { answer: answer("unavailable") };
      if (chunk.byteLength > size - offset) return { answer: answer("too-large") };
      bytes.set(chunk, offset);
      hash.update(bytes.subarray(offset, offset + chunk.byteLength));
      offset += chunk.byteLength;
    }
    if (offset !== size) return { answer: answer("truncated") };
    if (hash.digest("hex") !== sha256) return { answer: answer("checksum") };
    return { answer: answer("verified"), read: once(() => bytes) };
  } catch {
    return { answer: answer("unavailable") };
  }
}
