import { expect, it } from "vitest";
import { probe } from "./installer-cable.mjs";

const ok = "301 https://github.com/";
function network(ports) {
  const calls = [];
  const bus = {
    call: async () => Object.keys(ports),
    get: async (name) => [name.startsWith("w") ? 2 : 1, 100, name, "/", "/", "/"],
  };
  async function run(cmd, args) {
    calls.push([cmd, ...args]);
    if (cmd === "curl") {
      const reply = ports[args[args.indexOf("--interface") + 1].slice(3)];
      if (!reply) throw new Error("timeout");
      return reply;
    }
  }
  return { calls, check: () => probe({ bus, run }) };
}
it.each([
  [{ wifi: ok, eth0: null, eth1: ok }, "eth1"],
  [{ wifi: ok, eth0: "302 https://portal.example/" }, "wifi"],
  [{ wifi: ok }, "wifi"],
])(
  "prefers reachable cables and routes both families through the winner %j",
  async (ports, winner) => {
    const { check, calls } = network(ports);
    expect(await check()).toBe(winner);
    const probes = calls.filter(([cmd]) => cmd === "curl");
    if ("eth0" in ports) expect(probes[0]).toContain("if!eth0");
    expect(probes.at(-1)).toContain("if!" + winner);
    expect(probes[0]).toContain("15");
    expect(probes[0]).not.toContain("--location");
    for (const name of Object.keys(ports)) {
      const metric = name === winner ? "1" : "600";
      expect(calls).toContainEqual([
        "nmcli",
        "device",
        "modify",
        name,
        "ipv4.route-metric",
        metric,
        "ipv6.route-metric",
        metric,
      ]);
    }
  },
);
it("leaves a login page and a dead cable offline", async () => {
  expect(await network({ eth0: null, wifi: "200 https://github.com/" }).check()).toBeNull();
});
