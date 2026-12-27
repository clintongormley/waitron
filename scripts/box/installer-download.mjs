import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import { checkInstallerRelease } from "./installer-release.mjs";
import { isStableVersion, MAX_SIGNED_RELEASE_BYTES } from "./release-list.mjs";
import { readKeys, versionFromTag } from "./verify-release.mjs";

const releases = "https://github.com/clintongormley/waitron/releases";
const options = [
  "-q",
  "--silent",
  "--fail",
  "--proto",
  "=https",
  "--proto-redir",
  "=https",
  "--connect-timeout",
  "15",
];
const small = [...options, "--max-time", "60"];
const invalid = new Error("Invalid installer document");

async function* transfer(args) {
  const child = spawn("curl", args, { stdio: ["ignore", "pipe", "ignore"] });
  const done = new Promise((resolve) => {
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
  try {
    yield* child.stdout;
    if (!(await done)) throw new Error("Download failed");
  } finally {
    if (child.exitCode === null) child.kill();
    await done;
  }
}

async function document(chunks) {
  const parts = [];
  let size = 0;
  for await (const part of chunks) {
    size += part.length;
    if (size > MAX_SIGNED_RELEASE_BYTES) throw invalid;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function latest(curl) {
  const reply = await document(
    curl([
      ...small,
      "--head",
      "--output",
      "/dev/null",
      "--write-out",
      "%{http_code} %{redirect_url}",
      releases + "/latest",
    ]),
  );
  const redirect = reply.toString();
  if (!/^30[1278] /.test(redirect)) throw invalid;
  const url = redirect.slice(4);
  if (url === releases) return null;
  const prefix = releases + "/tag/";
  if (!url.startsWith(prefix)) throw invalid;
  const tag = url.slice(prefix.length);
  try {
    if (isStableVersion(versionFromTag(tag))) return tag;
  } catch {
    throw invalid;
  }
  throw invalid;
}

export async function download(
  requestId,
  {
    now = () => Math.floor(performance.now()),
    directory = "/opt/waitron-host/release-trust",
    keys = readKeys,
    curl = transfer,
  } = {},
) {
  function reply(outcome, releaseVersion = null) {
    return { event: { kind: "release-checked", requestId, atMs: now(), outcome, releaseVersion } };
  }
  let trusted;
  try {
    trusted = keys(directory);
  } catch {
    return reply("signature");
  }
  try {
    const tag = await latest(curl);
    if (!tag) return reply("unavailable");
    const base = releases + "/download/" + tag + "/";
    const get = (name) => document(curl([...small, "--location", base + name]));
    const checked = checkInstallerRelease(
      tag,
      await get("waitron-release.json"),
      await get("waitron-installer.json"),
      trusted,
    );
    if (!checked.checkDisk) return reply(checked.outcome, checked.releaseVersion);
    // Start curl lazily so allocation failure cannot leave a running transfer.
    const disk = curl([
      ...options,
      "--location",
      "--speed-limit",
      "1",
      "--speed-time",
      "60",
      base + checked.asset,
    ]);
    const { answer, read } = await checked
      .checkDisk(disk)
      .catch(() => ({ answer: { outcome: "too-large" } }));
    const result = reply(answer.outcome, answer.releaseVersion);
    if (read)
      result.take = ({ action, state }) =>
        action === "write-owned-target" && state.requestId === requestId ? read() : null;
    return result;
  } catch (error) {
    return reply(error === invalid ? "signature" : "unavailable");
  }
}
