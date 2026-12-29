import { readDiskOpening, runDiskCommand } from "../disk-start.mjs";
import { networkAddresses, networkBus, networkDevices } from "../network-manager.mjs";

const BOX = "/opt/waitron";
const COMPOSE = ["compose", "--project-directory", BOX, "-f", `${BOX}/compose.yml`];

/**
 * The names of the checks that pass now, in the order in which one failure explains the next. A
 * name holds what must stay the same: how the disk was opened, and each container.
 * @param {{
 *   command?:(name:string, args:string[]) => Promise<{status:number, stdout:string}>,
 *   openedBy?:() => Promise<string|null>,
 * }} [box]
 * @returns {Promise<string[]>}
 */
export async function passingChecks({
  command = (name, args) => runDiskCommand(name, args, undefined, { timeoutMs: 20_000 }),
  openedBy = readDiskOpening,
} = {}) {
  const run = async (name, args) => {
    const { status, stdout } = await command(name, args);
    if (status !== 0) throw new Error(`${name} failed`);
    return stdout;
  };
  const when = (passes, name) => (passes ? [name] : []);
  const checks = [
    async () => {
      const opening = await openedBy();
      return when(opening === "chip" || opening === "bootstrap", `disk:${opening}`);
    },
    async () => {
      const bus = networkBus(run);
      for (const device of await networkDevices(bus)) {
        // A cable or Wi-Fi: Docker's own networks have addresses without any network.
        if (![1, 2].includes(device.type) || device.state !== 100) continue;
        if ((await networkAddresses(bus, device)).length > 0) return ["network"];
      }
      return [];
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
