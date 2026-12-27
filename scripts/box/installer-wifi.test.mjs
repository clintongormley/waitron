import { mkdtemp, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { createInstallerWifi } from "./installer-wifi.mjs";

const fields = { ssidHex: "41", psk: "private password" };
function pauseActivation(env) {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  env.activate = () => {
    started.resolve();
    return pending.promise;
  };
  return { pending, started };
}
async function setup(openNow = false) {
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
    if (line.startsWith("systemctl stop")) env.time += env.delay ?? 0;
    if (line.startsWith("systemctl show")) return env.load ?? "not-found";
    if (line.startsWith("systemctl is-active")) return env.service ?? "active";
    if (cmd === "busctl") {
      const rows = (...values) => values.map((data) => JSON.stringify({ data })).join("\n");
      if (args.includes("GetDevices")) return rows([env.radio ? ["/radio"] : []]);
      if (args.includes("DeviceType")) return rows(2, 30, "wlan1", "/", "/", "/");
      if (args.includes("Mode")) return rows(2, "/");
      if (args.includes("LastScan")) return rows(scan++);
      if (args.includes("GetAllAccessPoints")) return rows([["/open", "/ap"]]);
      if (args.includes("/open")) return rows([env.ssid], 99, 0, 0);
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
    probe: () => env.route,
  });
  async function open() {
    await wifi.find(7);
    env.time = 59999;
    await wifi.tick();
    expect(calls).toEqual([]);
    env.time = 60000;
    await wifi.tick();
  }
  if (openNow) await open();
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
  const { env, wifi, calls } = await setup(true);
  expect(wifi.networkStatus()).toEqual({ stage: "hotspot", failure: null });
  const rules = calls.find((line) => line.startsWith("nft "));
  const [forward, input] = rules.split("chain input");
  expect(forward).toContain("hook forward");
  expect(forward).toContain('iifname "wlan1" drop');
  const lines = input.trim().split(/\s*\n\s*/);
  expect(lines).toEqual([
    "{",
    "type filter hook input priority -100; policy accept;",
    'iifname "wlan1" udp dport 67 accept',
    'iifname "wlan1" ip daddr 224.0.0.251 udp dport 5353 accept',
    'iifname "wlan1" ip daddr 10.42.0.1 udp dport 53 accept',
    'iifname "wlan1" ip daddr 10.42.0.1 tcp dport 53 accept',
    'iifname "wlan1" ip daddr 10.42.0.1 tcp dport 80 accept',
    'iifname "wlan1" drop',
    "}",
    "}",
  ]);
  expect(rules).toContain('oifname "wlan1" drop');
  const ap = calls.find((line) => line.includes("mode ap"));
  for (const value of ["save no", "Waitron-Instalar", "10.42.0.1/24"]) expect(ap).toContain(value);
  expect(ap).toContain("ap-isolation yes");
  expect(ap).toContain("band bg");
  expect(ap).toContain("ipv6.method disabled");
  expect(calls.indexOf(rules)).toBeLessThan(calls.indexOf(ap));
  const dns = calls.find((line) => line.includes("--dhcp-range"));
  for (const arg of ["--interface=wlan1", "--bind-interfaces", "--no-resolv"])
    expect(dns).toContain(arg);
  expect(dns).toContain("--address=/#/10.42.0.1");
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
  const { env, wifi, calls } = await setup(true);
  expect(wifi.networks()).toEqual([{ ssidHex: "41", signal: 90, security: "wpa-psk" }]);
  await expect(wifi.join({ ...fields, psk: "bad" })).rejects.toMatchObject({
    code: "wifi_record.network_invalid",
  });
  env.flags = 0;
  await wifi.rescan();
  expect(wifi.networks()).toEqual([]);
  env.ssid = 66;
  env.flags = 1024;
  await wifi.rescan();
  expect(wifi.networks()[0]).toMatchObject({ ssidHex: "42", security: "sae" });
  await expect(wifi.join(fields)).rejects.toMatchObject({
    message: "network unavailable",
    code: "network.unavailable",
  });
  expect(calls.join(" ")).not.toContain("connection load");
  expect(
    calls.filter((line) => /connection delete|wifi rescan|mode ap/.test(line)).join(" "),
  ).toMatch(
    /mode ap.*connection delete.*wifi rescan.*mode ap.*connection delete.*wifi rescan.*mode ap/s,
  );
});

it("refreshes choices on rejection and on internet timeout, then hands off only the verified profile", async () => {
  const { env, wifi, calls, profilesRoot, root, target } = await setup(true);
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
  const online = await wifi.join({ ...fields, ssidHex: "43" });
  expect(online).toEqual({ kind: "online", requestId: 7, atMs: 120000 });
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
  const { env, wifi, profilesRoot, root, target } = await setup(true);
  const { pending, started } = pauseActivation(env);
  const joining = wifi.join(fields);
  await started.promise;
  env.route = "wlan1";
  expect(await wifi.routeChanged()).toBeNull();
  await wifi.rescan();
  expect(wifi.networks()).toEqual([]);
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
  const { env, wifi, profilesRoot, calls } = await setup(true);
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
  const { env, wifi, profilesRoot } = await setup(true);
  const { pending, started } = pauseActivation(env);
  const result = wifi.join(fields);
  await started.promise;
  env.time = 120000;
  await wifi.tick();
  expect(wifi.networkStatus()).toEqual({ stage: "hotspot", failure: "join-failed" });
  pending.resolve();
  expect(await result).toBeNull();
  expect(await readdir(profilesRoot)).toEqual([]);
});

it("reports cable after cleanup even if the transient DNS service has exited", async () => {
  const { env, wifi, calls } = await setup(true);
  env.route = "eth0";
  env.fail = "systemctl stop";
  env.load = "loaded";
  await expect(wifi.routeChanged()).rejects.toThrow();
  env.load = "not-found";
  env.delay = 300;
  expect(await wifi.routeChanged()).toEqual({ kind: "online", requestId: 7, atMs: 60300 });
  expect(calls.at(-1)).toContain("nft delete");
});

it("keeps isolation and retries a refused hotspot removal before reporting online", async () => {
  const { env, wifi, calls } = await setup(true);
  env.route = "eth0";
  env.fail = "connection delete";
  await expect(wifi.routeChanged()).rejects.toThrow();
  expect(calls.at(-1)).toContain("connection delete");
  env.fail = null;
  expect(await wifi.routeChanged()).toMatchObject({ kind: "online" });
  expect(calls.at(-1)).toContain("nft delete");
});

it("checks again before giving up when internet follows the route", async () => {
  const { env, wifi } = await setup(true);
  await wifi.join(fields);
  env.time = 120000;
  env.route = "wlan1";
  expect(await wifi.tick()).toEqual({ kind: "online", requestId: 7, atMs: 120000 });
});

it("reports an unavailable hotspot and retries once the radio appears", async () => {
  const { env, wifi, open } = await setup();
  expect(await wifi.tick()).toBeNull();
  expect(wifi.networkStatus()).toBeNull();
  env.radio = false;
  await open();
  expect(wifi.hotspotActive()).toBe(false);
  env.radio = true;
  env.time = 120000;
  await wifi.tick();
  expect(wifi.hotspotActive()).toBe(true);
  env.service = "inactive";
  env.ssid = 66;
  env.time += 60000;
  await wifi.tick();
  expect(wifi.networks()[0].ssidHex).toBe("42");
});

it("refuses activation after its minute even before the next timer tick", async () => {
  const { env, wifi } = await setup(true);
  env.activate = () => {
    env.time = 120001;
    env.route = "wlan1";
  };
  expect(await wifi.join(fields)).toBeNull();
  expect(wifi.networkStatus().failure).toBe("join-failed");
});

it("replaces the first profile when a different network works on a download retry", async () => {
  const { env, wifi, profilesRoot } = await setup(true);
  env.route = "wlan1";
  await wifi.join(fields);
  env.route = null;
  env.ssid = 66;
  await wifi.find(8);
  env.time += 60000;
  await wifi.tick();
  env.route = "wlan1";
  expect(await wifi.join({ ...fields, ssidHex: "42" })).toMatchObject({ requestId: 8 });
  const names = await readdir(profilesRoot);
  expect(names).toHaveLength(1);
  expect(await readFile(join(profilesRoot, names[0]), "utf8")).toContain("ssid=66;");
});

it("retries verified Wi-Fi only on a fresh offline search", async () => {
  const { env, wifi, calls } = await setup(true);
  env.route = "wlan1";
  await wifi.join(fields);
  const attempts = () => calls.filter((line) => line.includes("connection up uuid"));
  await wifi.find(8);
  expect(attempts()).toHaveLength(1);
  env.route = null;
  await wifi.find(9);
  expect(attempts()).toHaveLength(2);
  for (env.time = 120000; env.time <= 180000; env.time += 60000) await wifi.tick();
  expect(attempts()).toEqual([attempts()[0], attempts()[0]]);
  env.activate = () => (env.route = "wlan1");
  expect(await wifi.find(10)).toMatchObject({ requestId: 10 });
});

it("returns to the hotspot when the final internet probe fails", async () => {
  const { env, wifi } = await setup(true);
  await wifi.join(fields);
  env.time += 60000;
  env.route = Promise.reject(Error("offline"));
  await wifi.tick();
  expect(wifi.hotspotActive()).toBe(true);
});
