import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { download } from "./installer-download.mjs";
import { Buffer } from "node:buffer";
import { generateKeyPairSync, sign } from "node:crypto";
import { expect, it, vi } from "vitest";
import { signReleaseList } from "./release-list.mjs";
import {
  buildInstallerRelease,
  verifyInstallerRelease,
  checkInstallerRelease,
} from "./installer-release.mjs";

const release = {
  format: 1,
  kind: "release",
  version: "1.2.3",
  prerelease: false,
  sourceSha: "a".repeat(40),
  platform: "linux/amd64",
  images: {
    app: "sha256:" + "a".repeat(64),
    printAgent: "sha256:" + "b".repeat(64),
    tunnel: "sha256:" + "c".repeat(64),
  },
};
const disk = {
  format: 1,
  kind: "installer",
  version: release.version,
  sourceSha: release.sourceSha,
  platform: release.platform,
  minimumInstaller: 1,
  asset: "waitron-disk",
  size: 3,
  sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
};
const refusal = { outcome: "signature", releaseVersion: null };
const longest = "1.0." + "9".repeat(28);

function pair() {
  return generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

function signed(value, key) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
  return Buffer.from(
    JSON.stringify({
      payload: bytes.toString("base64url"),
      signature: sign(null, bytes, key).toString("base64url"),
    }),
  );
}

function fixture(selected = release) {
  const current = pair();
  const spare = pair();
  const keys = [current.publicKey, spare.publicKey];
  const list = signReleaseList(selected, current.privateKey);
  const document = (fields = {}) =>
    signed({ ...disk, version: selected.version, ...fields }, spare.privateKey);
  const check = (fields = {}) =>
    checkInstallerRelease("v" + selected.version, list, document(fields), keys);
  return { current, spare, keys, list, document, check };
}

it("builds the signed fields in publication order from the compressed stream", async () => {
  const built = await buildInstallerRelease(release, [Buffer.from("a"), Buffer.from("bc")], 1);
  expect(JSON.stringify(built)).toBe(JSON.stringify(disk));
  const { keys, current, spare } = fixture();
  for (const key of [current, spare]) {
    expect(verifyInstallerRelease(signed(built, key.privateKey), keys)).toEqual(disk);
  }
  const list = signReleaseList(release, spare.privateKey);
  const download = checkInstallerRelease("v1.2.3", list, signed(built, current.privateKey), keys);
  expect(download.asset).toBe("waitron-disk");
});

it("retains the checked bytes across chunk reuse and hands them out once", async () => {
  const { checkDisk, asset } = fixture().check();
  expect(asset).toBe("waitron-disk");
  const source = Buffer.from("ab");
  async function* chunks() {
    yield source;
    source.write("cx");
    yield source.subarray(0, 1);
  }
  const result = await checkDisk(chunks());
  source.fill(0);
  expect(result.answer).toEqual({ outcome: "verified", releaseVersion: null });
  expect(result.read()).toEqual(Buffer.from("abc"));
  expect(result.read()).toBeNull();
  expect(await checkDisk([Buffer.from("abc")])).toBeNull();
});

it("accepts a 32 character version through the builder and both readers", async () => {
  const selected = { ...release, version: longest };
  const built = await buildInstallerRelease(selected, [Buffer.from("abc")], 1);
  const { check } = fixture(selected);
  expect(check(built).asset).toBe(disk.asset);
});

it.each([{ version: longest + "1" }, { version: "1.2.3-rc.1", prerelease: true }])(
  "refuses a matching list and disk for $version",
  async (fields) => {
    const selected = { ...release, ...fields };
    await expect(buildInstallerRelease(selected, [Buffer.from("x")], 1)).rejects.toThrow();
    expect(fixture(selected).check()).toEqual(refusal);
  },
);

it("refuses an empty disk or an invalid minimum at publication", async () => {
  await expect(buildInstallerRelease(release, [], 1)).rejects.toThrow();
  await expect(buildInstallerRelease(release, [Buffer.from("a")], 0)).rejects.toThrow();
});

it.each([
  { format: 2 },
  { kind: "offer" },
  { version: "1.2.4" },
  { sourceSha: "b".repeat(40) },
  { platform: "linux/arm64" },
  { minimumInstaller: 0 },
  { minimumInstaller: 1.5 },
  { minimumInstaller: Number.MAX_SAFE_INTEGER + 1 },
  { minimumInstaller: "2" },
  { minimumInstaller: undefined },
  { asset: "other" },
  { size: 0 },
  { size: 1.2 },
  { size: 2 ** 31 },
  { size: "3" },
  { sha256: "a".repeat(63) },
  { sha256: "A".repeat(64) },
  { sha256: undefined },
  { extra: true },
])("does not offer a download for signed %j", (fields) => {
  expect(fixture().check(fields)).toEqual(refusal);
});

it.each([1, 2 ** 31 - 1])("accepts a signed size of %i before download", (size) => {
  expect(fixture().check({ size }).asset).toBe(disk.asset);
});

it("reports an old stick before interpreting a future disk format", () => {
  const { check, keys, document } = fixture();
  const future = { format: 2, extra: true, minimumInstaller: 2 };
  expect(check(future)).toEqual({ outcome: "installer-too-old", releaseVersion: "1.2.3" });
  expect(check({ ...future, minimumInstaller: 1 })).toEqual(refusal);
  expect(() => verifyInstallerRelease(document(future), keys)).toThrow();
  expect(verifyInstallerRelease(document({ minimumInstaller: 2 }), keys).minimumInstaller).toBe(2);
});

it.each([
  { kind: "release" },
  { sourceSha: "c".repeat(40) },
  { version: "2.0.0" },
  { platform: "linux/arm64" },
])("checks identity before a future minimum %j", (fields) => {
  expect(fixture().check({ ...fields, minimumInstaller: 2 })).toEqual(refusal);
});

it("matches the selected numbered tag", () => {
  const { keys, list, document } = fixture();
  for (const tag of ["v1.2.4", "1.2.3"]) {
    expect(checkInstallerRelease(tag, list, document(), keys)).toEqual(refusal);
  }
});

it("requires both distinct trusted keys and valid signatures on both documents", () => {
  const { keys, list, document, current } = fixture();
  const foreign = pair();
  for (const trust of [
    [],
    [keys[0]],
    [keys[0], keys[0].trim()],
    [...keys, foreign.publicKey],
    [keys[0], "bad"],
  ]) {
    expect(checkInstallerRelease("v1.2.3", list, signed(disk, current.privateKey), trust)).toEqual(
      refusal,
    );
  }
  expect(checkInstallerRelease("v1.2.3", list, signed(disk, foreign.privateKey), keys)).toEqual(
    refusal,
  );
  expect(
    checkInstallerRelease("v1.2.3", signReleaseList(release, foreign.privateKey), document(), keys),
  ).toEqual(refusal);
});

it("refuses changed signed bytes even when the JSON has the same meaning", () => {
  const { keys, list, document } = fixture();
  const envelope = JSON.parse(document().toString());
  envelope.payload = Buffer.from(JSON.stringify(disk) + " ").toString("base64url");
  expect(
    checkInstallerRelease("v1.2.3", list, Buffer.from(JSON.stringify(envelope)), keys),
  ).toEqual(refusal);
});

it("limits each envelope including whitespace to 16 KiB", () => {
  const { keys, list, document } = fixture();
  const pad = (bytes, extra = 0) => Buffer.from(bytes.toString().padEnd(16384 + extra));
  expect(checkInstallerRelease("v1.2.3", pad(list), pad(document()), keys).asset).toBe(disk.asset);
  expect(checkInstallerRelease("v1.2.3", pad(list, 1), document(), keys)).toEqual(refusal);
  expect(checkInstallerRelease("v1.2.3", list, pad(document(), 1), keys)).toEqual(refusal);
});

it("refuses malformed envelopes, encoding and signed JSON", () => {
  const { keys, list, spare } = fixture();
  for (const bytes of [
    Buffer.from("{"),
    Buffer.from([255]),
    signed(Buffer.from("{"), spare.privateKey),
    signed(Buffer.from([255]), spare.privateKey),
  ]) {
    expect(checkInstallerRelease("v1.2.3", list, bytes, keys)).toEqual(refusal);
  }
});

it.each([
  ["ab", "truncated"],
  ["abcd", "too-large"],
  ["abd", "checksum"],
])("withholds the reader for %s", async (input, outcome) => {
  const { checkDisk } = fixture().check();
  expect(await checkDisk([Buffer.from(input)])).toEqual({
    answer: { outcome, releaseVersion: null },
  });
  expect(await checkDisk([Buffer.from("abc")])).toBeNull();
});

it("does not hand out a complete buffer if the stream fails at the end", async () => {
  async function* interrupted() {
    yield Buffer.from("abc");
    throw new Error("disconnected");
  }
  expect(await fixture().check().checkDisk(interrupted())).toEqual({
    answer: { outcome: "unavailable", releaseVersion: null },
  });
});

it("refuses a missing spare even when both files use the current key", () => {
  const { current, list, keys } = fixture();
  delete keys[1];
  expect(checkInstallerRelease("v1.2.3", list, signed(disk, current.privateKey), keys)).toEqual(
    refusal,
  );
});

it("refuses a non-byte stream without releasing the buffer", async () => {
  expect(await fixture().check().checkDisk(["abc"])).toEqual({
    answer: { outcome: "unavailable", releaseVersion: null },
  });
});

it("reports an old stick even if the signed release adds another image", () => {
  const { current, keys, document } = fixture();
  const future = { ...release, images: { ...release.images, extra: "sha256:" + "d".repeat(64) } };
  const list = signed(future, current.privateKey);
  const check = (bytes) =>
    checkInstallerRelease("v1.2.3", bytes, document({ minimumInstaller: 2 }), keys);
  expect(check(list)).toEqual({ outcome: "installer-too-old", releaseVersion: "1.2.3" });
  expect(check(signed({ ...future, platform: "linux/arm64" }, current.privateKey))).toEqual(
    refusal,
  );
  expect(check(signed({ ...future, kind: "offer" }, current.privateKey))).toEqual(refusal);
  expect(check(signed(future, pair().privateKey))).toEqual(refusal);
  expect(checkInstallerRelease("v1.2.3", list, document(), keys)).toEqual(refusal);
});

it("refuses a list for a different version even if the disk matches the tag", () => {
  const { current, keys, document } = fixture();
  const list = signReleaseList({ ...release, version: "1.2.4" }, current.privateKey);
  expect(checkInstallerRelease("v1.2.3", list, document(), keys)).toEqual(refusal);
});

it("stops counting at 2 GiB before hashing the excess", async () => {
  await expect(buildInstallerRelease(release, [{ byteLength: 2 ** 31 }], 1)).rejects.toThrow(
    "Installer disk too large",
  );
});

it("leaves allocation failure to the caller instead of requesting a network retry", async () => {
  const { checkDisk } = fixture().check();
  const failure = new RangeError("disk buffer");
  const allocate = vi.spyOn(Buffer, "alloc").mockImplementationOnce(() => {
    throw failure;
  });
  try {
    await expect(checkDisk([])).rejects.toBe(failure);
  } finally {
    allocate.mockRestore();
  }
});

const releases = "https://github.com/clintongormley/waitron/releases";
function attempt({
  redirect = "302 " + releases + "/tag/v1.2.3",
  fields = {},
  oversize = false,
} = {}) {
  const { keys, list, document } = fixture();
  const requests = [];
  const replies = [
    Buffer.from(redirect),
    oversize ? Buffer.alloc(16385) : list,
    document(fields),
    Buffer.from("abc"),
  ];
  async function* curl(args) {
    requests.push(args.at(-1));
    yield replies.shift();
  }
  return { requests, start: () => download(42, { curl, keys: () => keys, now: () => 789 }) };
}

it("checks one stable tag and hands the bytes only to its matching write once", async () => {
  const { start, requests } = attempt();
  const { event, take } = await start();
  expect(event).toEqual({
    kind: "release-checked",
    requestId: 42,
    atMs: 789,
    outcome: "verified",
    releaseVersion: null,
  });
  expect(requests).toEqual([
    releases + "/latest",
    ...["waitron-release.json", "waitron-installer.json", "waitron-disk"].map(
      (file) => releases + "/download/v1.2.3/" + file,
    ),
  ]);
  const write = { action: "write-owned-target", state: { requestId: 42 } };
  expect(take({ ...write, action: "wait" })).toBeNull();
  expect(take({ ...write, state: { requestId: 41 } })).toBeNull();
  expect(take(write)).toEqual(Buffer.from("abc"));
  expect(take(write)).toBeNull();
});
it.each([
  [{ redirect: "302 " + releases }, "unavailable"],
  [{ redirect: "302 " + releases + "/tag/v1.2.3-rc.1" }, "signature"],
  [{ redirect: "302 https://example.org/tag/v1.2.3" }, "signature"],
  [{ oversize: true }, "signature"],
  [{ fields: { minimumInstaller: 2 } }, "installer-too-old"],
])("requests no disk after %j", async (options, outcome) => {
  const { start, requests } = attempt(options);
  const { event, take } = await start();
  expect(event.outcome).toBe(outcome);
  expect(requests.some((url) => url.endsWith("/waitron-disk"))).toBe(false);
  expect(take).toBeUndefined();
});
it("stops before requesting the disk if it cannot reserve memory", async () => {
  const { start, requests } = attempt();
  const allocate = vi.spyOn(Buffer, "alloc").mockImplementationOnce(() => {
    throw new RangeError("disk buffer");
  });
  try {
    const { event, take } = await start();
    expect(event.outcome).toBe("too-large");
    expect(requests).toHaveLength(3);
    expect(take).toBeUndefined();
  } finally {
    allocate.mockRestore();
  }
});

it.each([
  ["abc", 0, "verified"],
  ["abc", 18, "unavailable"],
  ["abcd", 0, "too-large"],
])("checks curl output %s and exit %i", async (bytes, code, outcome) => {
  const { keys, list, document } = fixture();
  const bin = mkdtempSync(join(tmpdir(), "transfer-"));
  try {
    vi.stubEnv("PATH", bin);
    const log = join(bin, "requests");
    const command = [
      "#!/bin/sh",
      'echo "$*" >> "' + log + '"',
      'case "$*" in',
      "*latest) printf '%s' '302 " + releases + "/tag/v1.2.3' ;;",
      "*waitron-release.json) printf '%s' '" + list + "' ;;",
      "*waitron-installer.json) printf '%s' '" + document() + "' ;;",
      "*waitron-disk) printf '%s' '" + bytes + "'; exit " + code + " ;;",
      "*) exit 22 ;;",
      "esac",
    ].join("\n");
    writeFileSync(join(bin, "curl"), command, { mode: 0o700 });
    const { event, take } = await download(7, { keys: () => keys });
    expect(event.outcome).toBe(outcome);
    if (outcome !== "verified") expect(take).toBeUndefined();
    const calls = readFileSync(log, "utf8").trim().split("\n");
    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call).toContain("--fail");
      expect(call).toContain("--proto =https --proto-redir =https");
    }
    expect(calls[3]).toContain("--speed-limit 1 --speed-time 60");
  } finally {
    vi.unstubAllEnvs();
    rmSync(bin, { recursive: true });
  }
});
