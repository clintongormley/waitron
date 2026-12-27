import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import { createNetworkState, networkStatus, nextNetworkStep } from "./installer-network.mjs";
import { installerHotspot } from "./installer-hotspot.mjs";
import { networkCommand } from "./network-manager.mjs";
import { wifiProfile, loadWifi, activateWifi } from "./network-change.mjs";
import { formatWifiRecord } from "./wifi-record.mjs";
import { writeFileDurable } from "./upgrades/transaction.mjs";

const execAsync = promisify(execFile);
function command(cmd, args) {
  return networkCommand({
    budget: args.includes("up") ? 60000 : 15000,
    exec: async (...params) => (await execAsync(...params)).stdout,
  })(cmd, args);
}

export function createInstallerWifi({
  now = () => Math.floor(performance.now()),
  run = command,
  probe,
  profilesRoot = "/run/NetworkManager/system-connections",
}) {
  const hotspot = installerHotspot(run);
  let state, requestId, candidate, working;
  let tail = Promise.resolve();
  function serial(task) {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  }
  function step(event) {
    const decision = nextNetworkStep(state, { ...event, atMs: now() });
    state = decision.state;
    return decision;
  }
  async function removeProfile(profile) {
    if (profile.loaded) {
      await run("nmcli", ["connection", "delete", "uuid", profile.uuid]);
      profile.loaded = false;
    }
    await rm(profile.file, { force: true });
  }
  async function discard() {
    if (candidate) await removeProfile(candidate);
    candidate = null;
  }
  async function check() {
    if (!state || state.phase === "online") return null;
    const route = await Promise.try(probe).catch(() => null);
    const own = candidate && route === candidate.ifname;
    if (!route || (own && state.phase !== "joined")) {
      step({ kind: "link", internet: false });
      return null;
    }
    await hotspot.close();
    if (own) {
      if (working) await removeProfile(working);
      working = candidate;
      candidate = null;
    } else await discard();
    step({ kind: "link", internet: true });
    return { kind: "online", requestId, atMs: state.atMs };
  }
  async function advance(decision) {
    if (decision.action === "open-hotspot") {
      await discard();
      await hotspot.open();
    }
    if (decision.action === "probe") {
      const result = await check();
      if (!result && state.phase === "hotspot" && !(await hotspot.running())) await hotspot.open();
      return result;
    }
    return null;
  }
  async function start({ ssidHex, psk }) {
    if (state?.phase !== "hotspot" || !hotspot.active()) return null;
    const choice = hotspot.networks().find((item) => item.ssidHex === ssidHex);
    if (!choice)
      throw Object.assign(new Error("network unavailable"), { code: "network.unavailable" });
    const fields = { ssidHex, keyMgmt: choice.security, psk, hidden: false };
    formatWifiRecord(fields);
    const { joinId } = step({ kind: "join-requested", ssidHex });
    await hotspot.close();
    const uuid = randomUUID();
    const file = join(profilesRoot, `waitron-${uuid}.nmconnection`);
    candidate = { requestId, joinId, uuid, file, fields, ifname: hotspot.device() };
    try {
      await mkdir(profilesRoot, { recursive: true, mode: 0o700 });
      await writeFileDurable(file, wifiProfile(uuid, fields));
      await loadWifi(run, file);
      candidate.loaded = true;
    } catch {
      await advance(step({ kind: "join-result", joinId, ok: false }));
      return null;
    }
    return candidate;
  }
  return {
    async find(id) {
      const { result, retry } = await serial(async () => {
        await hotspot.close();
        await discard();
        requestId = id;
        state = createNetworkState({ atMs: now() });
        const result = await check();
        return {
          result,
          retry: !result && working ? activateWifi(run, working).catch(() => {}) : null,
        };
      });
      if (!retry) return result;
      await retry;
      return serial(() => (requestId === id && state.phase === "probing" ? check() : null));
    },
    tick: () =>
      serial(async () => {
        if (!state) return null;
        if (state.phase === "joined") {
          const result = await check().catch((error) => {
            if (now() < state.deadlineMs) throw error;
            return null;
          });
          if (result) return result;
        }
        return advance(step({ kind: "tick" }));
      }),
    routeChanged: () => serial(check),
    rescan: () =>
      serial(async () => {
        if (state?.phase === "hotspot") await hotspot.open();
      }),
    networks: hotspot.networks,
    hotspotActive: hotspot.active,
    networkStatus: () => (state ? networkStatus(state) : null),
    async join(fields) {
      const attempt = await serial(() => start(fields));
      if (!attempt) return null;
      // Activation can take a minute. Cable events and deadlines must still run.
      const ok = await activateWifi(run, attempt).then(
        () => true,
        () => false,
      );
      return serial(() => {
        if (attempt !== candidate || attempt.requestId !== requestId) return null;
        if (now() >= state.deadlineMs) return advance(step({ kind: "tick" }));
        return advance(step({ kind: "join-result", joinId: attempt.joinId, ok }));
      });
    },
    async handoff({ root }) {
      if (!working) return;
      const { uuid, fields } = working;
      await writeFileDurable(
        join(root, "etc/NetworkManager/system-connections", `waitron-${uuid}.nmconnection`),
        wifiProfile(uuid, fields, true),
      );
    },
  };
}
