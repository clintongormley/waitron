import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

const script = resolve("deploy/tunnel/peer.sh");
const key = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
const configuration = {
  address: "10.77.17.2",
  gatewayPublicKey: key,
  endpoint: "gateway.test.waitron.io:51820",
};
let root;
let bin;
let staff;
let customer;
const runs = [];
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "waitron-tunnel-test-"));
  staff = createServer().listen(join(root, "staff.sock"));
  await once(staff, "listening");
  customer = createServer().listen(join(root, "customer-menu.sock"));
  await once(customer, "listening");
  bin = join(root, "bin");
  await mkdir(bin);
  const stub = `#!${process.execPath}
const fs=require("node:fs"), path=require("node:path");
const name=path.basename(process.argv[1]), args=process.argv.slice(2);
fs.appendFileSync(process.env.TRACE, JSON.stringify([name,...args])+"\\n");
if(name==="wg"&&args[0]==="genkey") {
 const previous=fs.readFileSync(process.env.TRACE,"utf8").split('\\n').filter(line=>line==='["wg","genkey"]');
 process.stdout.write((previous.length===1 ? "${key}" : "rotated-private-key")+"\\n");
}
if(name==="wg"&&args[0]==="pubkey") {
 const privateKey=fs.readFileSync(0,"utf8").trim();
 process.stdout.write((privateKey==="${key}" ? "public-key" : "rotated-public-key")+"\\n");
}
if(name==="wg"&&["setconf","set"].includes(args[0])&&process.env.WG_GATE&&!fs.existsSync(process.env.WG_GATE)) process.exit(1);
if(name==="wg"&&args[0]==="setconf") fs.copyFileSync(args[2], process.env.SNAPSHOT);
if(name==="wg"&&args.join(" ")==="show wg-cloud latest-handshakes"&&process.env.MOVE) {
 const count=fs.readFileSync(process.env.TRACE,"utf8").split("latest-handshakes").length-1;
 const last=count===1 ? 0 : Math.floor(Date.now()/1000)-(count===2 ? 10 : 240);
 console.log("${key}",last);
}
if(name==="wg"&&args[0]==="set"&&args[2]==="peer") {
 const attempts=fs.readFileSync(process.env.TRACE,"utf8").split('"wg-cloud","peer"').length-1;
 if(attempts<=2) {console.error("lookup failed"); process.exit(1);}
 setTimeout(()=>fs.writeFileSync(process.env.SNAPSHOT,"second gateway"),4500);
 return;
}
if(name==="wg"&&args[0]==="set") {
 const values={}; for(let i=2;i<args.length;i+=2) values[args[i]]=args[i+1];
 fs.writeFileSync(process.env.SNAPSHOT, "[Interface]\\nPrivateKey = "+fs.readFileSync(values["private-key"],"utf8").trim()+"\\n\\n[Peer]\\nPublicKey = "+values.peer+"\\nEndpoint = "+values.endpoint+"\\nAllowedIPs = "+values["allowed-ips"]+"\\nPersistentKeepalive = "+values["persistent-keepalive"]+"\\n");
}
if(name==="ss"&&process.env.SS_GATE&&fs.existsSync(process.env.SS_GATE)) process.stdout.write("0 0 10.77.17.2:443 10.77.17.1:40000\\n");
if(name==="socat"&&args[0]==="-u") process.exit(process.env.PROBE_EXIT==="1" ? 1 : 0);
if(name==="socat"&&(process.env.SOCAT_EXIT==="1" || (process.env.CUSTOMER_EXIT==="1" && args[0].startsWith("TCP4-LISTEN:8443")))) process.exit(1);
if(name==="socat") {process.on("SIGTERM",()=>{fs.appendFileSync(process.env.TRACE,'["closed"]\\n');process.exit();});setInterval(()=>{},1000);}
`;
  for (const name of ["wg", "ip", "iptables", "socat", "ss"]) {
    const file = join(bin, name);
    await writeFile(file, stub);
    await chmod(file, 0o755);
  }
  const setsid = join(bin, "setsid");
  await writeFile(
    setsid,
    `#!/bin/sh\nexec python3 -c 'import os,sys,time; gate=os.getenv("SETSID_GATE"); gate and open(gate,"w").close(); gate and time.sleep(60); os.setsid(); os.execvp(sys.argv[1],sys.argv[1:])' "$@"\n`,
  );
  await chmod(setsid, 0o755);
  const fastPoll = join(bin, "fast-poll");
  await mkdir(fastPoll);
  const sleep = join(fastPoll, "sleep");
  await writeFile(
    sleep,
    `#!${process.execPath}
const fs = require("node:fs");
const { RECONNECT_CONTROL: control, TRACE: trace } = process.env;
const seconds = process.argv[2];
const offline = control && seconds === "2" && fs.existsSync(trace + ".disconnected")
  && !fs.existsSync(control + "/peer.json");
setTimeout(() => {
  if (offline) fs.appendFileSync(trace, '["offline-poll"]\\n');
}, control && !offline ? Number(seconds) * 1000 : 100);
`,
  );
  await chmod(sleep, 0o755);
  const timeout = join(bin, "timeout");
  await writeFile(
    timeout,
    '#!/bin/sh\nif [ "$2" = wg ]; then [ "$1" = 8 ] || exit 1; exec python3 -c \'import subprocess,sys; sys.exit(subprocess.call(sys.argv[2:],timeout=int(sys.argv[1])))\' "$@"; fi\n[ "$1" = 1 ] || exit 1\nshift\nexec "$@"\n',
  );
  await chmod(timeout, 0o755);
});
afterEach(async () => {
  for (const run of runs.splice(0)) {
    run.child.kill("SIGTERM");
    await run.exit;
  }
});
afterAll(async () => {
  if (customer?.listening) await new Promise((resolve) => customer.close(resolve));
  if (staff?.listening) await new Promise((resolve) => staff.close(resolve));
  if (root !== undefined) await rm(root, { recursive: true, force: true });
});

async function start(
  config,
  {
    unavailable = false,
    deadProxy = false,
    delayedProxy = false,
    reconnect = false,
    failedProbe = false,
    move = false,
    openConnection = false,
    deadCustomer = false,
  } = {},
) {
  const dir = await mkdtemp(join(root, "run-"));
  const control = join(dir, "control"),
    keys = join(dir, "keys");
  await mkdir(control);
  await symlink(join(root, "staff.sock"), join(control, "staff.sock"));
  if (deadCustomer)
    await symlink(join(root, "customer-menu.sock"), join(control, "customer-menu.sock"));
  if (config !== undefined)
    await writeFile(
      join(control, "peer.json"),
      typeof config === "string" ? config : JSON.stringify(config),
    );
  const trace = join(dir, "trace"),
    snapshot = join(dir, "snapshot");
  await writeFile(trace, "");
  if (openConnection) await writeFile(trace + ".open", "");
  const child = spawn("sh", [script, control, keys], {
    env: {
      ...process.env,
      MOVE: move ? "yes" : "",
      ...(reconnect ? { RECONNECT_CONTROL: control } : {}),
      PATH:
        (failedProbe || move || reconnect ? join(bin, "fast-poll") + ":" : "") +
        bin +
        ":" +
        process.env.PATH,
      TRACE: trace,
      SNAPSHOT: snapshot,
      ...(unavailable ? { WG_GATE: trace + ".gate" } : {}),
      CUSTOMER_EXIT: deadCustomer ? "1" : "0",
      SOCAT_EXIT: deadProxy ? "1" : "0",
      PROBE_EXIT: failedProbe ? "1" : "0",
      ...(delayedProxy ? { SETSID_GATE: trace + ".setsid" } : {}),
      ...(openConnection ? { SS_GATE: trace + ".open" } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const run = {
    child,
    exit: once(child, "exit"),
    output: "",
    error: "",
    control,
    keys,
    trace,
    snapshot,
  };
  child.stdout.on("data", (data) => {
    run.output += data;
  });
  child.stderr.on("data", (data) => {
    run.error += data;
  });
  runs.push(run);
  await expect.poll(() => run.output + run.error, { timeout: 10000 }).toContain("tunnel.");
  return run;
}
async function events(run) {
  return (await readFile(run.trace, "utf8"))
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const isForwarder = ([command, address]) =>
  command === "socat" && address.startsWith("TCP4-LISTEN:");
const isProbe = ([command, option]) => command === "socat" && option === "-u";

it("limits the customer forwarder and keeps the staff forwarder alive when it exits", async () => {
  const run = await start(configuration, { deadCustomer: true });
  const guest = [
    "socat",
    "TCP4-LISTEN:8443,bind=10.77.17.2,reuseaddr,fork,max-children=8",
    `UNIX-CONNECT:${run.control}/customer-menu.sock`,
  ];
  await expect.poll(() => events(run), { timeout: 10000 }).toContainEqual(guest);
  const calls = await events(run);
  const accept = [
    "iptables",
    "-A",
    "INPUT",
    "-i",
    "wg-cloud",
    "-s",
    "10.77.17.1/32",
    "-p",
    "tcp",
    "--dport",
    "8443",
    "-j",
    "ACCEPT",
  ];
  expect(calls).toContainEqual(accept);
  expect(calls.findIndex((call) => call.join(" ") === accept.join(" "))).toBeLessThan(
    calls.findIndex((call) => call.join(" ") === "iptables -A INPUT -i wg-cloud -j DROP"),
  );
  await expect
    .poll(
      async () =>
        (await events(run)).filter(
          ([cmd, arg]) => cmd === "socat" && arg.startsWith("TCP4-LISTEN:8443"),
        ).length,
      { timeout: 10000 },
    )
    .toBeGreaterThan(1);
  expect(run.child.exitCode).toBeNull();
  expect(
    (await events(run)).filter(
      ([cmd, arg]) => cmd === "socat" && arg.startsWith("TCP4-LISTEN:443"),
    ),
  ).toHaveLength(1);
});

it("makes and retains a private box key while staying off without configuration", async () => {
  const run = await start();
  expect(run.output).toContain("tunnel.off");
  expect(await readFile(join(run.control, "public-key"), "utf8")).toBe("public-key\n");
  expect(await readFile(join(run.keys, "private-key"), "utf8")).toBe(key + "\n");
  expect((await events(run)).some((e) => e[0] === "ip")).toBe(false);
  run.child.kill("SIGTERM");
  await run.exit;
  await symlink(join(run.keys, "private-key"), join(run.control, "public-key.new"));
  const child = spawn("sh", [script, run.control, run.keys], {
    env: {
      ...process.env,
      PATH: bin + ":" + process.env.PATH,
      TRACE: run.trace,
      SNAPSHOT: run.snapshot,
    },
    stdio: "ignore",
  });
  const exit = once(child, "exit");
  runs.push({ child, exit });
  await expect
    .poll(async () => (await events(run)).filter((e) => e[1] === "pubkey").length)
    .toBe(2);
  expect((await events(run)).filter((e) => e[1] === "genkey")).toHaveLength(1);
  expect(await readFile(join(run.keys, "private-key"), "utf8")).toBe(key + "\n");
  expect((await stat(join(run.keys, "private-key"))).mode & 0o777).toBe(0o600);
});

it("stops the previous peer and replaces its keys after a box reset requests rotation", async () => {
  const run = await start(configuration);
  expect(await readFile(join(run.control, "public-key"), "utf8")).toBe("public-key\n");
  await rm(join(run.control, "peer.json"));
  await writeFile(join(run.control, "rotate-key"), "");

  await expect.poll(() => run.output, { timeout: 10_000 }).toContain("tunnel.off");
  await expect
    .poll(() => readFile(join(run.control, "public-key"), "utf8"), { timeout: 10_000 })
    .toBe("rotated-public-key\n");
  await expect(readFile(join(run.keys, "private-key"), "utf8")).resolves.toBe(
    "rotated-private-key\n",
  );
  await expect.poll(() => readdir(run.control)).not.toContain("rotate-key");
  const commands = await events(run);
  const stopped = commands.findIndex((e) => e.join(" ") === "ip link del wg-cloud");
  expect(stopped).toBeGreaterThan(-1);
  expect(stopped).toBeLessThan(commands.findLastIndex((e) => e[1] === "genkey"));
});

it("routes only its gateway and fixes the proxy destination to the staff entrance", async () => {
  const run = await start(configuration);
  expect(run.output).toContain("tunnel.configured");
  const calls = await events(run);
  expect(calls).toContainEqual(["ip", "route", "add", "10.77.17.1/32", "dev", "wg-cloud"]);
  expect(calls).toContainEqual([
    "iptables",
    "-A",
    "INPUT",
    "-i",
    "wg-cloud",
    "-s",
    "10.77.17.1/32",
    "-p",
    "tcp",
    "--dport",
    "443",
    "-j",
    "ACCEPT",
  ]);
  expect(calls).toContainEqual(["iptables", "-A", "INPUT", "-i", "wg-cloud", "-j", "DROP"]);
  expect(calls).toContainEqual(["iptables", "-P", "FORWARD", "DROP"]);
  await expect
    .poll(async () => (await events(run)).some(isForwarder), { timeout: 10000 })
    .toBe(true);
  expect(await events(run)).toContainEqual([
    "socat",
    "TCP4-LISTEN:443,bind=10.77.17.2,reuseaddr,fork",
    `UNIX-CONNECT:${run.control}/staff.sock`,
  ]);
  expect(await readFile(run.snapshot, "utf8")).toBe(
    `[Interface]\nPrivateKey = ${key}\n\n[Peer]\nPublicKey = ${key}\nEndpoint = gateway.test.waitron.io:51820\nAllowedIPs = 10.77.17.1/32\nPersistentKeepalive = 25\n`,
  );
  expect(run.output + run.error).not.toContain(key);
});

it.each([
  { ...configuration, address: "192.168.10.10" },
  { ...configuration, address: "10.77.17.1" },
  { ...configuration, address: "10.77.256.2" },
  { ...configuration, gatewayPublicKey: "not-a-key" },
  { ...configuration, endpoint: "gateway.test.waitron.io:51820\nAllowedIPs = 0.0.0.0/0" },
  { ...configuration, upstreamPort: 443 },
  { ...configuration, privateKey: key },
])("leaves invalid input disconnected: %j", async (config) => {
  const run = await start(config);
  expect(run.output).toContain("tunnel.off");
  expect((await events(run)).some((e) => e[0] === "ip")).toBe(false);
});

it("closes the proxy and interface when configuration is removed, then reconnects with the same key", async () => {
  const run = await start(configuration, { reconnect: true });
  await expect
    .poll(async () => (await events(run)).some(isForwarder), { timeout: 10000 })
    .toBe(true);
  await expect
    .poll(async () => (await events(run)).filter(isProbe))
    .toEqual([["socat", "-u", "-", "UDP4-SENDTO:10.77.17.1:9,bind=10.77.17.2"]]);
  await rm(join(run.control, "peer.json"));
  await expect
    .poll(async () => (await events(run)).some((e) => e[0] === "closed"), { timeout: 10000 })
    .toBe(true);
  await expect
    .poll(async () => (await events(run)).some((e) => e.join(" ") === "ip link del wg-cloud"))
    .toBe(true);
  await expect
    .poll(async () => (await events(run)).some((e) => e.join(" ") === "iptables -F INPUT"))
    .toBe(true);
  await writeFile(run.trace + ".disconnected", "");
  // Cross a full ten-poll probe cycle while the configuration is absent.
  await expect
    .poll(async () => (await events(run)).filter(([name]) => name === "offline-poll").length, {
      timeout: 10000,
    })
    .toBeGreaterThanOrEqual(11);
  expect((await events(run)).filter(isProbe)).toHaveLength(1);
  await writeFile(join(run.control, "peer.json"), JSON.stringify(configuration));
  await expect
    .poll(async () => (await events(run)).filter(isForwarder).length, {
      timeout: 10000,
    })
    .toBe(2);
  await expect.poll(async () => (await events(run)).filter(isProbe).length).toBe(2);
  expect((await events(run)).filter((e) => e[1] === "genkey")).toHaveLength(1);
}, 60000);

it("keeps the interface until the box reports the held stream closed", async () => {
  const run = await start(configuration, { openConnection: true });
  await expect
    .poll(async () => (await events(run)).some(isForwarder), { timeout: 10000 })
    .toBe(true);
  await rm(join(run.control, "peer.json"));
  await expect
    .poll(async () => (await events(run)).filter(([command]) => command === "ss").length, {
      timeout: 10000,
    })
    .toBeGreaterThanOrEqual(2);
  expect((await events(run)).some((e) => e.join(" ") === "ip link del wg-cloud")).toBe(false);
  await rm(run.trace + ".open");
  await expect
    .poll(async () => (await events(run)).some((e) => e.join(" ") === "ip link del wg-cloud"), {
      timeout: 10000,
    })
    .toBe(true);
  const calls = await events(run);
  const closed = calls.findIndex(([command]) => command === "closed");
  const firstCheck = calls.findIndex(([command]) => command === "ss");
  const deleted = calls.findIndex((e) => e.join(" ") === "ip link del wg-cloud");
  expect(closed).toBeGreaterThan(-1);
  expect(closed).toBeLessThan(firstCheck);
  expect(firstCheck).toBeLessThan(deleted);
  expect(calls.findLastIndex(([command]) => command === "ss")).toBeLessThan(deleted);
  expect(calls[firstCheck]).toEqual([
    "ss",
    "-Htn",
    "state",
    "established",
    "state",
    "syn-recv",
    "state",
    "fin-wait-1",
    "state",
    "closing",
    "state",
    "last-ack",
    "state",
    "close-wait",
    "src",
    "10.77.17.2",
  ]);
  await expect.poll(() => run.output, { timeout: 10000 }).toContain("tunnel.off");
}, 30000);

it("deletes the interface after a bounded wait when the held stream never closes", async () => {
  const run = await start(configuration, { openConnection: true });
  await expect
    .poll(async () => (await events(run)).some(isForwarder), { timeout: 10000 })
    .toBe(true);
  await rm(join(run.control, "peer.json"));
  await expect
    .poll(async () => (await events(run)).some((e) => e.join(" ") === "ip link del wg-cloud"), {
      timeout: 15000,
    })
    .toBe(true);
  await expect.poll(() => run.output, { timeout: 10000 }).toContain("tunnel.off");
  const calls = await events(run);
  expect(calls.filter(([command]) => command === "ss")).toHaveLength(30);
  expect(calls.findLastIndex(([command]) => command === "ss")).toBeLessThan(
    calls.findIndex((e) => e.join(" ") === "ip link del wg-cloud"),
  );
  expect(run.child.exitCode).toBeNull();
}, 40000);

it("waits for a stale handshake and retries a failed gateway lookup even when DNS is slow", async () => {
  const run = await start(configuration, { move: true });
  await expect
    .poll(() => readFile(run.snapshot, "utf8"), { timeout: 30000 })
    .toBe("second gateway");
  const calls = await events(run);
  const refresh = ["wg", "set", "wg-cloud", "peer", key, "endpoint", configuration.endpoint];
  const first = calls.findIndex((call) => call.join(" ") === refresh.join(" "));
  expect(calls.slice(0, first).filter((call) => call[3] === "latest-handshakes")).toHaveLength(3);
  expect(calls.filter((call) => call[3] === "peer")).toEqual([refresh, refresh, refresh]);
  expect(calls.filter(isForwarder)).toHaveLength(1);
  expect(run.error).toBe("tunnel.lookup_failed\n");
}, 40000);

it("reports a failed datagram send and keeps managing the staff forwarder", async () => {
  const run = await start(configuration, { failedProbe: true });
  await expect
    .poll(async () => (await events(run)).some(isForwarder), { timeout: 10000 })
    .toBe(true);
  await expect
    .poll(async () => (await events(run)).filter(isProbe).length, { timeout: 10000 })
    .toBeGreaterThanOrEqual(2);
  await rm(join(run.control, "peer.json"));
  await expect.poll(() => run.output, { timeout: 10000 }).toContain("tunnel.off");
  expect(run.error.split("\n").filter((line) => line === "tunnel.probe_failed")).toHaveLength(1);
  expect((await events(run)).filter(([command]) => command === "closed")).toHaveLength(1);
  expect(run.child.exitCode).toBeNull();
  await writeFile(
    join(run.control, "peer.json"),
    JSON.stringify({ ...configuration, address: "10.77.17.3" }),
  );
  await expect
    .poll(() => run.error.split("\n").filter((line) => line === "tunnel.probe_failed").length, {
      timeout: 10000,
    })
    .toBe(2);
}, 45000);

it("rejects two complete JSON documents and an oversized valid document", async () => {
  for (const raw of [
    JSON.stringify(configuration) + "\n" + JSON.stringify(configuration),
    " ".repeat(2100) + JSON.stringify(configuration),
  ]) {
    const run = await start(raw);
    expect(run.output).toContain("tunnel.off");
    expect((await events(run)).some((e) => e[0] === "ip")).toBe(false);
  }
}, 30000);

it("stays running with no copied key on configuration failure and retries with the same key", async () => {
  const run = await start(configuration, { unavailable: true });
  expect(run.output).toContain("tunnel.off");
  expect(run.child.exitCode).toBeNull();
  await expect(readFile(join(run.keys, "wg.conf"))).rejects.toMatchObject({ code: "ENOENT" });
  await writeFile(run.trace + ".gate", "available");
  await expect.poll(() => run.output, { timeout: 10000 }).toContain("tunnel.configured");
  expect((await events(run)).filter((e) => e[1] === "genkey")).toHaveLength(1);
}, 30000);

it("exits when the proxy dies so the container supervisor can restart it", async () => {
  const run = await start(configuration, { deadProxy: true });
  await expect.poll(() => run.child.exitCode, { timeout: 10000 }).toBe(1);
}, 30000);

it("stops a proxy that has not made its process group yet", async () => {
  const run = await start(configuration, { delayedProxy: true });
  await expect
    .poll(async () =>
      readFile(run.trace + ".setsid").then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);
  run.child.kill("SIGTERM");
  await expect.poll(() => run.child.exitCode, { timeout: 5000 }).toBe(0);
}, 30000);
