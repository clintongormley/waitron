import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { networkBus, networkDevices, networkRadio } from "./network-manager.mjs";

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

async function priority(run, name, metric) {
  try {
    await run("nmcli", [
      "device",
      "modify",
      name,
      "ipv4.route-metric",
      metric,
      "ipv6.route-metric",
      metric,
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function probe({ run = command, bus = networkBus(run) } = {}) {
  const ports = [];
  for (const device of await networkDevices(bus)) {
    if (device.state !== 100) continue;
    if (
      device.type === 1 ||
      (device.type === 2 && (await networkRadio(bus, [device]).catch(() => null))?.active)
    )
      ports.push(device);
  }
  ports.sort((a, b) => a.type - b.type);
  for (const { name } of ports) {
    if (!(await reachable(run, name)) || !(await priority(run, name, "1"))) continue;
    // A former winner may still have priority, or may have been unplugged during the probe.
    for (const port of ports) {
      if (port.name === name || (await priority(run, port.name, "600"))) continue;
      if (
        (await networkDevices(bus)).some((other) => other.name === port.name && other.state === 100)
      )
        return null;
    }
    return name;
  }
  return null;
}
