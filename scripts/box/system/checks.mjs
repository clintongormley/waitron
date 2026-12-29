import { readDiskOpening } from "../disk-start.mjs";
import {
  networkAddresses,
  networkBus,
  networkCommand,
  networkDevices,
} from "../network-manager.mjs";

const BOX = "/opt/waitron";
const COMPOSE = ["compose", "--project-directory", BOX, "-f", `${BOX}/compose.yml`];

/**
 * The names of the checks that pass now, in the order in which one failure explains the next. A
 * name holds what must stay the same: the disk's opening, each kind of network, each container.
 */
export async function passingChecks({
  run = (...command) => networkCommand({ budget: 20_000 })(...command),
  openedBy = readDiskOpening,
} = {}) {
  const when = (passes, name) => (passes ? [name] : []);
  const checks = [
    async () => {
      const opening = await openedBy();
      return when(opening === "chip" || opening === "bootstrap", `disk:${opening}`);
    },
    async () => {
      const bus = networkBus(run);
      const kinds = new Set();
      for (const device of await networkDevices(bus)) {
        // Docker's own networks have addresses without any network.
        const kind = { 1: "network:cable", 2: "network:wifi" }[device.type];
        if (!kind || device.state !== 100) continue;
        const addresses = await networkAddresses(bus, device).catch(() => []);
        if (addresses.length > 0) kinds.add(kind);
      }
      return [...kinds];
    },
    async () => {
      const synced = await run("timedatectl", ["show", "-p", "NTPSynchronized", "--value"]);
      return when(synced.trim() === "yes", "clock");
    },
    async () => {
      await run("docker", ["version", "--format", "{{.Server.Version}}"]);
      return ["docker"];
    },
    async () => {
      const format = "{{.Service}}:{{.Health}}";
      const running = ["ps", "--status", "running", "--format", format];
      const containers = await run("docker", [...COMPOSE, ...running]);
      // Nothing after the colon: a container without a health check.
      return [...containers.matchAll(/^(.+):(?:healthy)?$/gm)].map(
        ([, name]) => `container:${name}`,
      );
    },
    async () => {
      const url = "https://127.0.0.1/health";
      await run("curl", ["-qkfsS", "--noproxy", "*", "--max-time", "15", "-o", "/dev/null", url]);
      return ["waitron"];
    },
  ];
  const passing = [];
  for (const check of checks) passing.push(...(await check().catch(() => [])));
  return passing;
}
