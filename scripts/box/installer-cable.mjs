import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { networkBus, networkDevices } from "./network-manager.mjs";

const exec = promisify(execFile);
async function command(cmd, args) {
  return (await exec(cmd, args, { timeout: 16000 })).stdout;
}

async function reachable(run, name) {
  try {
    const reply = await run("curl", [
      "-q",
      "--noproxy",
      "*",
      "--interface",
      "if!" + name,
      "--max-time",
      "15",
      "--head",
      "--silent",
      "--output",
      "/dev/null",
      "--write-out",
      "%{http_code} %{redirect_url}",
      "http://github.com/",
    ]);
    return /^30[1278] https:\/\/github\.com\/$/.test(reply);
  } catch {
    return false;
  }
}

export async function probe({ run = command, bus = networkBus(run) } = {}) {
  const ports = (await networkDevices(bus))
    .filter(({ type, state }) => state === 100 && (type === 1 || type === 2))
    .sort((a, b) => a.type - b.type);
  for (const { name } of ports) {
    if (!(await reachable(run, name))) continue;
    // A previous winner may still have the lowest metric after losing internet.
    for (const port of ports) {
      const metric = port.name === name ? "1" : "600";
      await run("nmcli", [
        "device",
        "modify",
        port.name,
        "ipv4.route-metric",
        metric,
        "ipv6.route-metric",
        metric,
      ]);
    }
    return name;
  }
  return null;
}
