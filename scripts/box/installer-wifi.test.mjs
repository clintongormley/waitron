import { mkdtemp, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { createInstallerWifi } from "./installer-wifi.mjs";

const fields = { ssidHex: "41", psk: "private password" };
async function setup() {
  const root = await mkdtemp(join(tmpdir(), "installer-radio-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const target = join(root, "etc/NetworkManager/system-connections");
  await mkdir(target, { recursive: true });
  const profilesRoot = join(root, "ram");
  await mkdir(profilesRoot);
  const calls = [];
  let scan = 0;
  const env = { time: 0, route: null, radio: true, ssid: 65, flags: 256 };
  const run = async (cmd, args) => {
    const line = [cmd, ...args].join(" ");
    calls.push(line);
    if (cmd === "busctl") {
      const rows = (...values) => values.map((data) => JSON.stringify({ data })).join("\n");
      if (args.includes("GetDevices")) return rows([env.radio ? ["/radio"] : []]);
      if (args.includes("DeviceType")) return rows(2, 30, "wlan1", "/", "/", "/");
      if (args.includes("Mode")) return rows(2, "/");
      if (args.includes("LastScan")) return rows(scan++);
      if (args.includes("GetAllAccessPoints")) return rows([["/ap"]]);
      if (args.includes("Ssid")) return rows([env.ssid], 90, 0, env.flags);
      throw Error(line);
    }
    if (line.includes("connection up uuid")) return env.activate?.();
    if (env.fail && line.includes(env.fail)) throw Error(line);
  };
  const wifi = createInstallerWifi({
    profilesRoot,
    run,
    now: () => env.time,
    probe: async () => env.route,
  });
  async function open() {
    await wifi.find(7);
    env.time = 59999;
    await wifi.tick();
    expect(calls).toEqual([]);
    env.time = 60000;
    await wifi.tick();
  }
  return { wifi, env, calls, open, root, target, profilesRoot };
}

it("returns the current request once and writes nothing for cable", async () => {
  const { env, wifi, root, target, calls } = await setup();
  env.route = "eth0";
  expect(await wifi.find(2)).toEqual({ kind: "online", requestId: 2, atMs: 0 });
  expect(await wifi.routeChanged()).toBeNull();
  await wifi.handoff({ root });
  expect(await readdir(target)).toEqual([]);
  expect(calls).toEqual([]);
});

it("isolates before opening, binds only local services and closes before releasing rules", async () => {
  const { env, wifi, open, calls } = await setup();
  await open();
  expect(wifi.networkStatus()).toEqual({ stage: "hotspot", failure: null });
  const rules = calls.find((line) => line.startsWith("nft "));
  expect(rules).toContain('iifname "wlan1" drop');
  expect(rules).toContain('oifname "wlan1" drop');
  expect(rules).toContain("tcp dport 80");
  const ap = calls.find((line) => line.includes("mode ap"));
  expect(ap).toContain("save no");
  expect(ap).toContain("Waitron-Instalar");
  expect(ap).toContain("10.42.0.1/24");
  expect(ap).toContain("ap-isolation yes");
  expect(ap).toContain("band bg");
  expect(ap).toContain("ipv6.method disabled");
  expect(calls.indexOf(rules)).toBeLessThan(calls.indexOf(ap));
  const dns = calls.find((line) => line.includes("--dhcp-range"));
  for (const arg of [
    "--interface=wlan1",
    "--bind-interfaces",
    "--no-resolv",
    "--address=/#/10.42.0.1",
  ])
    expect(dns).toContain(arg);
  env.route = "usb0";
  expect(await wifi.routeChanged()).toEqual({ kind: "online", requestId: 7, atMs: 60000 });
  expect(calls.slice(-3).join(" ")).toMatch(/stop .*connection delete .*nft delete table/);
});

it.each(["nft ", "--dhcp-range"])(
  "cleans up after %s failure and still checks cable",
  async (fail) => {
    const { env, wifi, open, calls } = await setup();
    env.fail = fail;
    await open();
    expect(wifi.networks()).toEqual([]);
    if (fail === "nft ") expect(calls.join(" ")).not.toContain("mode ap");
    else expect(calls.slice(-2).join(" ")).toMatch(/connection delete .*nft delete/);
    env.route = "eth0";
    env.time = 120000;
    expect(await wifi.tick()).toMatchObject({ kind: "online" });
  },
);

it("probes every minute even without a radio", async () => {
  const { env, wifi, open } = await setup();
  env.radio = false;
  await open();
  expect(await wifi.join(fields)).toBeNull();
  env.route = "usb0";
  env.time = 119999;
  expect(await wifi.tick()).toBeNull();
  env.time++;
  expect(await wifi.tick()).toMatchObject({ requestId: 7 });
});

it("rescans after closing and refuses open, stale and invalid choices", async () => {
  const { env, wifi, open, calls } = await setup();
  await open();
  expect(wifi.networks()).toEqual([{ ssidHex: "41", signal: 90, security: "wpa-psk" }]);
  await wifi.join({ ...fields, psk: "bad" });
  env.flags = 0;
  await wifi.rescan();
  expect(wifi.networks()).toEqual([]);
  env.ssid = 66;
  env.flags = 1024;
  await wifi.rescan();
  expect(wifi.networks()[0]).toMatchObject({ ssidHex: "42", security: "sae" });
  await wifi.join(fields);
  expect(calls.join(" ")).not.toContain("connection load");
  expect(
    calls.filter((line) => /connection delete|wifi rescan|mode ap/.test(line)).join(" "),
  ).toMatch(
    /mode ap.*connection delete.*wifi rescan.*mode ap.*connection delete.*wifi rescan.*mode ap/s,
  );
});

it("refreshes choices on rejection and on internet timeout, then hands off only the verified profile", async () => {
  const { env, wifi, open, calls, profilesRoot, root, target } = await setup();
  await open();
  env.activate = () => {
    env.ssid = 66;
    throw Error(fields.psk);
  };
  await wifi.join(fields);
  expect(wifi.networkStatus()).toEqual({ stage: "hotspot", failure: "join-failed" });
  expect(wifi.networks()[0].ssidHex).toBe("42");
  expect(await readdir(profilesRoot)).toEqual([]);
  env.activate = undefined;
  await wifi.join({ ...fields, ssidHex: "42" });
  expect(wifi.networkStatus().stage).toBe("joined");
  env.ssid = 67;
  env.flags = 1024;
  env.time = 120000;
  await wifi.tick();
  expect(wifi.networkStatus().failure).toBe("no-internet");
  expect(await readdir(profilesRoot)).toEqual([]);
  env.route = "wlan1";
  expect(await wifi.join({ ...fields, ssidHex: "43" })).toEqual({
    kind: "online",
    requestId: 7,
    atMs: 120000,
  });
  const [name] = await readdir(profilesRoot);
  const file = join(profilesRoot, name);
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const profile = await readFile(file, "utf8");
  expect(profile).toContain("autoconnect=false");
  expect(profile).toContain("ssid=67;");
  expect(profile).toContain("key-mgmt=sae");
  expect(profile).toContain("psk=private\\spassword");
  expect(profile).not.toContain("interface-name");
  expect(calls.join(" ")).toContain("ifname wlan1");
  expect(JSON.stringify([calls, wifi.networkStatus()])).not.toContain("private password");
  expect(await wifi.find(9)).toMatchObject({ requestId: 9 });
  await expect(wifi.handoff({ root: target })).rejects.toThrow();
  await wifi.handoff({ root });
  expect(await readdir(target)).toEqual([name]);
  expect((await stat(join(target, name))).mode & 0o777).toBe(0o600);
  expect(await readFile(join(target, name), "utf8")).toBe(
    profile.replace("autoconnect=false", "autoconnect=true"),
  );
});

it("accepts a cable while activation is pending and ignores its late success even on another request", async () => {
  const { env, wifi, open, profilesRoot, root, target } = await setup();
  await open();
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  env.activate = () => {
    started.resolve();
    return pending.promise;
  };
  const joining = wifi.join(fields);
  await started.promise;
  env.route = "eth0";
  expect(await wifi.routeChanged()).toMatchObject({ kind: "online", requestId: 7 });
  expect(await readdir(profilesRoot)).toEqual([]);
  env.route = null;
  await wifi.find(8);
  pending.resolve();
  expect(await joining).toBeNull();
  expect(wifi.networkStatus().stage).toBe("probing");
  await wifi.handoff({ root });
  expect(await readdir(target)).toEqual([]);
}, 3000);

it("creates the runtime profile directory on a fresh stick and removes a rejected load", async () => {
  const { env, wifi, open, profilesRoot, calls } = await setup();
  await open();
  await rm(profilesRoot, { recursive: true });
  env.fail = "connection load";
  await wifi.join(fields);
  expect(calls.join(" ")).toContain("connection load");
  expect(await readdir(profilesRoot)).toEqual([]);
  expect(wifi.networkStatus().failure).toBe("join-failed");
});

it("still opens for a rescan if the initial scan is refused", async () => {
  const { env, wifi, open, calls } = await setup();
  env.fail = "wifi rescan";
  await open();
  expect(calls.join(" ")).toContain("mode ap");
  expect(wifi.networks()).toEqual([]);
  env.fail = null;
  await wifi.rescan();
  expect(wifi.networks()).toHaveLength(1);
});

it("discards a timed-out activation even when its command succeeds later", async () => {
  const { env, wifi, open, profilesRoot } = await setup();
  await open();
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  env.activate = () => {
    started.resolve();
    return pending.promise;
  };
  const result = wifi.join(fields);
  await started.promise;
  env.time = 120000;
  await wifi.tick();
  expect(wifi.networkStatus()).toEqual({ stage: "hotspot", failure: "join-failed" });
  pending.resolve();
  expect(await result).toBeNull();
  expect(await readdir(profilesRoot)).toEqual([]);
});
