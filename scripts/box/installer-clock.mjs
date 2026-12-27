import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, statSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { networkCommand } from "./network-manager.mjs";

const exec = promisify(execFile);
export function clockFloorMs(stat = statSync) {
  return Math.floor(stat("/usr/lib/clock-epoch").mtimeMs);
}

export async function setClock(
  requestId,
  {
    now = () => Math.floor(performance.now()),
    utc = Date.now,
    sleep = delay,
    exists = existsSync,
    run = networkCommand({ budget: 60000, exec: async (...args) => (await exec(...args)).stdout }),
  } = {},
) {
  const deadline = now() + 60000;
  function reply(ok) {
    return { kind: "clock-set", requestId, atMs: now(), ok, utcMs: ok ? utc() : null };
  }
  try {
    await run("systemctl", ["start", "systemd-timesyncd"]);
    while (now() < deadline) {
      if (
        exists("/run/systemd/timesync/synchronized") &&
        (await run("timedatectl", ["show", "-p", "NTPSynchronized", "--value"])).trim() === "yes"
      )
        return reply(true);
      await sleep(Math.min(1000, Math.max(0, deadline - now())));
    }
  } catch {
    return reply(false);
  }
  return reply(false);
}
