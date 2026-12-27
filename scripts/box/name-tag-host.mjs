import { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { changeDiskMasterSlot, inspectEncryptedHostState, runDiskCommand } from "./disk-start.mjs";
import { planNameTagWrite, NAME_TAG_METADATA_MAX_BYTES } from "./name-tag.mjs";
import { parseHostRequest, formatHostReply } from "./host-protocol.mjs";

function requestDeadline(now, limitMs) {
  const deadline = now() + limitMs;
  return () => {
    const remaining = Math.floor(deadline - now());
    if (remaining <= 0) throw new Error("tag deadline");
    return remaining;
  };
}

export function tagCommand({
  now = () => performance.now(),
  exec = execFileSync,
  remainingMs = requestDeadline(now, 12_000),
} = {}) {
  return (command, args, input) =>
    exec(command, args, {
      input,
      encoding: "utf8",
      timeout: remainingMs(),
      maxBuffer: NAME_TAG_METADATA_MAX_BYTES,
      env: { ...process.env, LC_ALL: "C" },
    });
}

export async function handleDiskRequest(
  line,
  { run, inspect, disk = {}, now = () => performance.now(), exec } = {},
) {
  const answer = (value) => formatHostReply("tag.write", value);
  const refuse = (reason) => answer({ ok: false, reason });
  const parsed = line === "disk.status" ? null : parseHostRequest(line);
  if (parsed && !parsed.ok) return refuse(parsed.reason);
  const changesDisk = parsed?.request.verb === "disk.master_slot";
  const remainingMs = requestDeadline(now, changesDisk ? 50_000 : 12_000);
  run ??= tagCommand({ exec, remainingMs });
  inspect ??= () => inspectEncryptedHostState({ run });
  if (changesDisk) {
    const answerDisk = (value) => formatHostReply("disk.master_slot", value);
    try {
      await changeDiskMasterSlot(parsed.request.fields, {
        run,
        inspect,
        command: (name, args, secret, otherSecret) =>
          runDiskCommand(name, args, secret, { otherSecret, timeoutMs: remainingMs() }),
        ...disk,
      });
      return answerDisk({ ok: true });
    } catch {
      return answerDisk({ ok: false, reason: "host_failed" });
    }
  }
  if (parsed && parsed.request.verb !== "tag.write") return refuse("unknown_request");
  let device, plan;
  try {
    const { diskUuid } = await inspect();
    device = `/dev/disk/by-uuid/${diskUuid}`;
    const metadata = await run("cryptsetup", ["luksDump", "--dump-json-metadata", device]);
    if (!parsed) {
      const marked = Object.values(JSON.parse(metadata).tokens).some(
        (token) => token.type === "waitron-disk-not-locked",
      );
      return marked ? '{"ok":true,"notLocked":true}\n' : '{"ok":true}\n';
    }
    plan = planNameTagWrite(Buffer.from(metadata), parsed.request.fields.tag);
  } catch {
    return refuse("header_unreadable");
  }
  if (plan.kind === "refused")
    return refuse(plan.reason === "no-free-token" ? "no_free_token" : "header_unreadable");
  try {
    for (const step of plan.steps) {
      const args = [
        "token",
        step.op === "remove" ? "remove" : "import",
        "--token-id",
        String(step.tokenId),
      ];
      if (step.op === "replace") args.push("--token-replace");
      if (step.op !== "remove") args.push("--json-file", "-");
      args.push(device);
      await run("cryptsetup", args, step.op === "remove" ? undefined : step.json);
    }
    return answer({
      ok: true,
      tag: plan.kind === "write" ? "written" : plan.kind === "remove" ? "removed" : "unchanged",
    });
  } catch {
    return refuse("host_failed");
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(await handleDiskRequest(readFileSync(0, "utf8")));
  } catch {
    process.stdout.write('{"ok":false,"reason":"host_failed"}\n');
  }
}
