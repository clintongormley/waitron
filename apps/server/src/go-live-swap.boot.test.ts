// Go live on the real server, there and back. The tax agency is `testing/go-live-agency.ts`, and no
// connection may leave this machine.
import { execFile } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { nodes, openVenueDatabase, removePackRecord, withTransaction } from "@waitron/db";
import { chainPlaceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { openGoLiveSwap, readGoLiveSwap } from "@waitron/provisioning";
import { PASSWORD, request } from "../test/first-fiscal.js";
import { startServer } from "./boot.js";
import { boxHostRequests, type BoxHostRequests } from "./box-host-client.js";
import { writeCloudConnection } from "./cloud-client.js";
import { connectedStart } from "./testing/connected-start.js";
import type { BuiltLive } from "./go-live-build.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { expectChildKilled } from "./testing/child-process-death.js";
import * as box from "./testing/go-live-box.js";
import { diskHost, sell } from "./testing/go-live.js";
import { mintMasterKey, WRONG_MASTER_KEY } from "./testing/master-key.js";
import { rowsIn } from "./testing/missing-ids.js";
import { sessionHolding } from "./testing/session-holding.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./testing/synchronised-box-host.js";

vi.mock("@waitron/composition", async (original) =>
  (await import("./testing/go-live-agency.js")).withAgency(await original()),
);
/** Holds the write of "opened" for as long as it takes. */
const opening = vi.hoisted(() => ({ held: async () => {} }));
vi.mock("@waitron/provisioning", async (original) => {
  const real = await original<typeof import("@waitron/provisioning")>();
  const openGoLiveSwap: typeof real.openGoLiveSwap = async (...asked) => {
    await opening.held();
    return real.openGoLiveSwap(...asked);
  };
  return { ...real, openGoLiveSwap };
});
/** Makes the clean-up's looks follow at once, each a minute after the last by its own clock. */
const cleanup = vi.hoisted(() => ({ fast: false }));
vi.mock("./go-live-cleanup.js", async (original) => {
  const actual = await original<typeof import("./go-live-cleanup.js")>();
  const real = actual.goLiveCleanupJob;
  const goLiveCleanupJob: typeof real = (deps) => {
    let minute = 0;
    if (!cleanup.fast) return real(deps);
    return { ...real({ ...deps, steadyMs: () => minute++ * 60_000 }), maxSleepMs: 1 };
  };
  return { ...actual, goLiveCleanupJob };
});
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
const outside: string[] = [];
const { connect } = Socket.prototype;
Socket.prototype.connect = function (this: Socket, ...asked: unknown[]) {
  const [to, name] = asked.flat() as [{ host?: string } | number, unknown];
  const host = String((typeof to === "object" ? to.host : name) ?? "localhost");
  if (["127.0.0.1", "localhost", "::1"].includes(host)) return Reflect.apply(connect, this, asked);
  outside.push(host);
  throw new Error(`a connection to ${host}`);
};

const run = promisify(execFile);
const LONG = { timeout: 120_000 };
const [NEW, ASIDE] = ["go-live/live", "go-live/practice"];
/** Of both restaurants, or of the program that runs. */
const SHARED =
  /^(go-live|scratch|logs|tls|disk-root|secrets\.env|recovery\.|stop-mark|venue\/(venue|migrations)\.(lock|holder))/;
/** What Go live makes for itself, and the swap leaves behind. */
const LEFT = /^(flows|fiscal-readiness-db-)/;
const at = (path: string) => join(box.stateDir, path);
const { entry, sale } = box;
let built: BuiltLive;
let slots: string[];

const files = (folder = "") => box.fileHashes((name) => !SHARED.test(name), at(folder));
const liveFiles = (folder: string) =>
  box.fileHashes((name) => !SHARED.test(name) && !LEFT.test(name), at(folder));
const diskKeys = async () => (await readdir(at("disk-root"))).sort();

/** Saves the live restaurant in a process that is killed after so many renames. */
function killedAfter(renames: number) {
  const script = fileURLToPath(new URL("./testing/go-live-kill-child.ts", import.meta.url));
  const node = ["--import", import.meta.resolve("tsx"), script];
  return run(process.execPath, [...node, box.stateDir, JSON.stringify(built), `${renames}`]);
}

/** Starts the real server through the box's own entry. `files` is read once the moves are done and
 * before the server opens a database; `arrange` runs then. */
async function start(arrange = async () => {}) {
  let found!: { files: Record<string, string>; planned?: boolean };
  await entry({
    startServer: async (merged, base, stop) => {
      found = { files: await files(), planned: stop?.previousStop.restart };
      await arrange();
      const server = await startServer(merged, base, { boxHost: synchronisedBoxHost(), ...stop });
      expect(await box.ask().finally(() => server.close())).toBe(200);
      return server;
    },
  });
  return found;
}

/** The failed-start page of a live restaurant that failed three times to start, each time just
 * before it would have been written down as opened. */
async function failedLive() {
  opening.held = () => Promise.reject(new Error("live does not start"));
  try {
    for (let n = 0; n < 3; n++) await expect(start()).rejects.toThrow("live does not start");
  } finally {
    opening.held = async () => {};
  }
  let page!: Parameters<EntryDeps["serveRecovery"]>[0];
  const restarted = vi.fn();
  const serveRecovery = async (served: typeof page) => void (page = served);
  const startServer = () => Promise.reject(new Error("the page is due"));
  await entry({ startServer, serveRecovery, exit: restarted });
  const ask = async (path: string, asked?: { origin?: string; body: Record<string, string> }) => {
    const [scheme] = path.split(":");
    const socket = scheme === "https" ? new TLSSocket(new Socket()) : new Socket();
    const post = asked && {
      method: "POST",
      headers: { Origin: asked.origin ?? new URL(path).origin },
      body: new URLSearchParams(asked.body),
    };
    try {
      const answer = await page.request(path, post, { incoming: { socket } });
      // An answer to a form holds the other languages too.
      const html = (await answer.text()).split("<template")[0]!;
      return { status: answer.status, html };
    } finally {
      socket.destroy();
    }
  };
  return { ask, restarted };
}
const BACK = "https://box.test/recovery-api/go-live/back";
const right = { body: { choice: "move", email: request.admin.email, password: PASSWORD } };
const CAUSE = 'action="/recovery-api/retry';
const OWN_ADDRESS = 'history.replaceState(null, "", "/")';
/** The value of the control that takes the focus. */
const focused = (html: string) => / value="([^"]*)"[^>]* autofocus/.exec(html)?.[1];

/** The invoice name of the restaurant in `folder`, and its records in the order of their chain. */
async function records(folder = "") {
  const { venue, close } = await openVenueDatabase(at(join(folder, "venue")));
  const { code } = rowsIn(venue, "invoice_series").find((row) => row.purpose === "standard")!;
  const chain = rowsIn(venue, "verifactu_records")
    .map((row) => ({ box: row.node_id, ...chainPlaceOf(venue, String(row.sale_id)) }))
    .sort((a, b) => a.sequence - b.sequence);
  await close();
  return { code: String(code), chain };
}
/** What each record of a whole chain must hold: its box, place and number, and the one before it. */
const whole = (nodeId: string, { code, chain }: Awaited<ReturnType<typeof records>>) =>
  chain.map((_, n) => {
    const { number, hash } = chain[n - 1] ?? {};
    const previous = n === 0 ? null : { number, hash };
    return { box: nodeId, sequence: n + 1, number: `${code}/${n + 1}`, previous };
  });

async function boxAs(kept: "practice" | "ready" | "saved") {
  await rm(box.stateDir, { recursive: true, force: true });
  cpSync(join(box.root, kept), box.stateDir, { recursive: true });
}

beforeAll(async () => {
  cpSync(join(box.root, "practice"), box.stateDir, { recursive: true });
  const practice = await box.openBox();
  await sell(practice.venue, "preproduction");
  await practice.close();
  ({ slots } = await box.goLive([box.slot], undefined, async (keep, live) => {
    built = live;
    // Reading `venue.lock` in this process would let go of the lock it holds there.
    await run("cp", ["-R", box.stateDir, join(box.root, "ready")]);
    await keep.save(live);
  }));
  cpSync(box.stateDir, join(box.root, "saved"), { recursive: true });
}, LONG.timeout);
afterAll(() => {
  Socket.prototype.connect = connect;
  expect(outside).toEqual([]);
});

it(
  "keeps the pending Live request across failed starts and restores the practice connection on rollback",
  LONG,
  async () => {
    await boxAs("practice");
    const cloud = await connectedStart();
    await writeCloudConnection(box.stateDir, cloud.practice);
    const connection = async (folder = "") =>
      JSON.parse(await readFile(at(join(folder, "cloud/connection.json")), "utf8"));
    const practice = await connection();
    const { live } = await box.goLive([box.slot], undefined, undefined, {
      status: cloud.client.status,
      sameTaxId: async () => undefined,
      startGoLive: async (...args) => ({
        ...(await cloud.client.startGoLive(...args)),
        origin: "https://cloud.example.test",
      }),
    });
    cloud.restoreFetch();
    const pending = await connection(NEW);
    expect(pending.goLive).toMatchObject({
      nodeId: live!.nodeId,
      tunnelPublicKey: cloud.tunnelPublicKey,
    });
    const { ask } = await failedLive();
    expect(await connection()).toEqual(pending);
    expect(await connection(ASIDE)).toEqual(practice);
    expect((await ask(BACK, right)).status).toBe(200);
    await start();
    expect(await connection()).toEqual(practice);
  },
);

it("sells as live, with practice set aside", LONG, async () => {
  await boxAs("saved");
  const [practice, live] = [await files(), await liveFiles(NEW)];
  expect(await start()).toEqual({ files: live, planned: true });
  expect(existsSync(at("stop-mark.json"))).toBe(false);
  // One key, practice's, with a slot for each box id.
  expect(slots).toEqual([box.slot, box.slot.replace(built.practiceNodeId, built.nodeId)]);
  expect(await diskKeys()).toEqual([box.slot.split("/")[1]]);
  expect(await sale()).toMatchObject({ fiscalRecords: 1 });
  expect((await start()).planned).toBe(false);
  const first = await records();
  expect(first.chain).toMatchObject(whole(built.nodeId, first));
  expect(await files(ASIDE)).toEqual(practice);
});

it(
  "goes back to practice from a live restaurant that never opened, and goes live again",
  LONG,
  async () => {
    await boxAs("saved");
    const practice = await files();
    const [kept, first] = [await records(), await records(NEW)];
    const { ask, restarted } = await failedLive();

    const done = await ask(BACK, right);
    expect(done.status).toBe(200);
    expect(done.html).toContain("<h1>The box is restarting</h1>");
    expect(done.html).not.toContain(CAUSE);
    expect(done.html).toContain(OWN_ADDRESS);
    await vi.waitFor(() => expect(restarted).toHaveBeenCalledWith(0));
    expect((await start()).files).toEqual(practice);
    expect(existsSync(at("go-live"))).toBe(false);
    expect(await diskKeys()).toEqual([box.slot.split("/")[1]]);
    expect(await sale()).toMatchObject({ fiscalRecords: 2 });
    const after = await records();
    expect(after.chain[0]).toEqual(kept.chain[0]);
    expect(after.chain).toMatchObject(whole(built.practiceNodeId, after));

    const again = await box.goLive(slots);
    expect(again.slots).toEqual([box.slot, expect.stringContaining(again.live!.nodeId)]);
    const second = await records(NEW);
    expect(new Set([after.code, first.code, second.code]).size).toBe(3);
  },
);

it.each([
  { renames: 0, stand: [true, false, true] },
  { renames: 8, stand: [true, true, true] },
  { renames: 12, stand: [false, true, false] },
  { renames: 99, stand: [true, true, false], opened: true },
])("starts live after a kill once $renames pieces had moved", LONG, async (row) => {
  const { renames, stand, opened } = row;
  await boxAs("ready");
  const [practice, live] = [await files(), await liveFiles("scratch/go-live")];
  await expectChildKilled(killedAfter(renames), { signal: "SIGKILL" });
  // One of practice's last pieces to go out, then each restaurant's database in its folder.
  const pieces = ["backup.env", `${ASIDE}/venue/venue.db`, `${NEW}/venue/venue.db`];
  expect(pieces.map((piece) => existsSync(at(piece)))).toEqual(stand);
  expect((await readGoLiveSwap(box.stateDir))!.opened).toBe(opened);
  expect((await start()).files).toEqual(live);
  expect(await files(ASIDE)).toEqual(practice);
});

it("lets no till connect before live is written down as opened", LONG, async () => {
  await boxAs("saved");
  const lock = () => chmod(at("go-live"), 0o500);
  const opened = async () => (await readGoLiveSwap(box.stateDir))!.opened;
  try {
    await expect(start(lock)).rejects.toMatchObject({ code: "EACCES" });
  } finally {
    await chmod(at("go-live"), 0o700);
  }
  expect(await opened()).toBeUndefined();
  await expect(box.ask()).rejects.toThrow("fetch failed");

  opening.held = vi.fn(async () => {
    // As long as a till would need to connect to a server that already listens.
    await new Promise((done) => setTimeout(done, 1_000));
    await expect(box.ask()).rejects.toThrow("fetch failed");
    expect(await opened()).toBeUndefined();
  });
  await start();
  expect(opening.held).toHaveBeenCalledOnce();
  opening.held = async () => {};
  expect(await opened()).toBe(true);

  const { venue, close } = await box.openBox();
  await venue.insert(nodes).values({ name: "a spare box" });
  await close();
  await start();
  expect(await sale()).toMatchObject({ fiscalRecords: 1 });
});

it("deletes practice once live has opened, then has no job on an open disk", LONG, async () => {
  await boxAs("saved");
  await start();
  expect(await sale()).toMatchObject({ fiscalRecords: 1 });
  const host = diskHost(...slots);
  const diskMasterSlot: BoxHostRequests["diskMasterSlot"] = async (slot) => {
    await host.writeDiskMasterSlot(slot);
    return { available: true };
  };
  const usb = { WAITRON_INSTALLATION_ORIGIN: "usb" };
  const requests = { ...boxHostRequests({ socketPath: "/nonexistent/sock" }), diskMasterSlot };
  const jobs = async (held = async () => {}, synchronised = true, origin = usb) => {
    const clockStatus = async () => clockServiceAnswer(synchronised);
    const server = await startServer({ ...(await box.boxEnv()), ...origin }, box.env, {
      boxHost: { ...synchronisedBoxHost(), clockStatus },
      boxHostRequests: requests,
    });
    try {
      await held();
      return Object.keys(server.health.readJobs!());
    } finally {
      await server.close();
    }
  };
  const untouched = async () => {
    expect(await readdir(at("go-live"))).toEqual(["live", "practice", "swap.json"]);
    expect(host.slots).toEqual(slots);
  };
  await untouched();
  const { venue, close } = await box.openBox();
  const { cookie } = await sessionHolding(venue, ["system.manage"]);
  await close();
  const lostPack = async () => {
    const { alerts } = (await box.read("/management-api/alerts", { headers: { cookie } })) as {
      alerts: { code: string }[];
    };
    return alerts.some(({ code }) => code === "backup.recovery_pack_not_received");
  };
  cleanup.fast = true;
  await jobs(async () => expect(await lostPack()).toBe(true), false);
  const saved = await box.openBox();
  await withTransaction(saved.venue, removePackRecord);
  await saved.close();
  await jobs(async () => {
    expect(await lostPack()).toBe(false);
    // Long enough for a job that does not ask whether the time is confirmed.
    await sleep(2_000);
  }, false);
  await untouched();
  const emptied = () =>
    vi.waitFor(async () => expect(await readdir(at("go-live"))).toEqual([]), 20_000);
  expect(await jobs(emptied)).toContain("go_live.cleanup");
  expect(host.slots).toEqual([slots[1]]);
  expect(await diskKeys()).toEqual([slots[1]!.split("/")[1]]);
  cleanup.fast = false;
  const open = { WAITRON_INSTALLATION_ORIGIN: "" };
  expect(await jobs(undefined, true, open)).not.toContain("go_live.cleanup");
  host.slots.push(slots[0]!);
  await writeFile(at("disk-root/0123456789abcdef"), "left");
  await jobs(() => vi.waitFor(async () => expect(await diskKeys()).toHaveLength(1), 20_000));
  expect(host.slots).toEqual([slots[1]]);
  expect(await sale()).toMatchObject({ fiscalRecords: 2 });
});

it("starts and sells with no swap, though its folder cannot be written", LONG, async () => {
  for (const kept of ["practice", "saved"] as const) {
    await boxAs(kept);
    if (kept === "saved") await start();
    await rm(at("go-live"), { recursive: true, force: true });
    await mkdir(at("go-live"), { mode: 0o500 });
    await start();
    expect(await sale()).toMatchObject({ fiscalRecords: 1 });
    expect(await readdir(at("go-live"))).toEqual([]);
  }
});

it("checks the master key of Preparation before going back", LONG, async () => {
  await boxAs("saved");
  const { ask } = await failedLive();
  const practice = await openVenueDatabase(at(join(ASIDE, "venue")));
  const { secret } = await mintMasterKey(practice.venue).finally(() => practice.close());
  const back = (masterKey: string) => ask(BACK, { body: { choice: "move", masterKey } });
  expect((await back(WRONG_MASTER_KEY)).status).toBe(403);
  expect((await back(secret)).status).toBe(200);
});

it("offers the way back only for a live restaurant that never sold", LONG, async () => {
  await boxAs("saved");
  const { ask, restarted } = await failedLive();
  const swapFile = () => readFile(at("go-live/swap.json"), "utf8");
  const saved = await swapFile();
  const [home, form] = ["https://box.test/", "https://box.test/?go-back"];
  const forms = async (path: string) =>
    [...(await ask(path)).html.matchAll(/<form[^>]* action="([^"?]*)/g)].map(([, to]) => to);
  const first = ["/recovery-api/retry"];
  expect(await forms(home)).toEqual(first);
  const row = /href="[^"]*go-back="><span><strong>Go back to Preparation</;
  expect((await ask(home)).html).toMatch(row);
  expect(await forms(form)).toEqual(["/recovery-api/go-live/back"]);
  expect(await forms(form.replace("https", "http"))).toEqual(first);
  expect((await ask(home.replace("https", "http"))).html).not.toContain("go-back");
  const opened = (await ask(form)).html;
  expect(opened).toContain("as it was before going live.</p><form");
  expect(opened).toContain("<h1>Go back to Preparation</h1>");
  expect(opened).not.toContain(CAUSE);
  // The log and the last failure are in the report alone.
  expect(opened).not.toContain("live does not start");
  expect(focused(opened)).toBe("keep");
  // Enter in the password field sends the first button.
  expect(/<button[^>]* value="([^"]*)"/.exec(opened)?.[1]).toBe("keep");
  expect(focused((await ask(home)).html)).toBeUndefined();

  expect(opened).toContain('name="email"');
  expect((await ask(form + "&key")).html).toContain('name="masterKey"');
  expect((await ask(BACK, { body: { choice: "move", password: PASSWORD } })).status).toBe(400);
  expect((await ask(BACK, { body: { ...right.body, email: "other@example.test" } })).status).toBe(
    403,
  );
  const wrong = { body: { ...right.body, password: "not hers" } };
  const { status, html } = await ask(BACK, wrong);
  expect(status).toBe(403);
  expect(html).toContain("That email and password are not an administrator&#39;s.");
  expect(html).toContain("<h1>Go back to Preparation</h1>");
  expect(html.match(/ autofocus/g)).toHaveLength(1);
  expect(html).toMatch(/<input[^>]* autofocus/);
  expect(html).not.toContain(OWN_ADDRESS);
  expect((await ask(BACK.replace("https", "http"), right)).status).toBe(403);
  expect((await ask(BACK, { ...right, origin: "https://elsewhere.test" })).status).toBe(403);
  const stopped = await ask(BACK, { body: { choice: "keep" } });
  expect(stopped.status).toBe(200);
  expect(stopped.html).toMatch(row);
  expect(stopped.html).not.toContain("Nothing was changed");
  expect(await swapFile()).toBe(saved);

  const refused = async (sentence: string) => {
    const before = await swapFile();
    expect((await ask(home)).html).not.toContain("go-back");
    expect(await forms(form)).toEqual(first);
    const { status, html } = await ask(BACK, right);
    expect(status).toBe(409);
    // Right above Try again.
    expect(html).toMatch(new RegExp(`<span>${sentence}</span></p>\\s*<form [^>]*/retry[?"]`));
    expect(await swapFile()).toBe(before);
  };
  const OPENED = "This box has already opened for sales, so it cannot go back to Preparation.";
  const FAILED = "Request unsuccessful, please try again.";
  await rename(at("trading.env"), at(`${NEW}/trading.env`));
  await refused(FAILED);
  await rename(at(`${NEW}/trading.env`), at("trading.env"));
  await writeFile(at("go-live/swap.json"), "not a swap file");
  await refused(FAILED);
  await writeFile(at("go-live/swap.json"), saved);
  await openGoLiveSwap(box.stateDir, built.nodeId);
  await refused(OPENED);
  await writeFile(at("go-live/swap.json"), saved);
  expect(await forms(form)).toEqual(["/recovery-api/go-live/back"]);
  const live = await box.openBox();
  await sell(live.venue, "production");
  await live.close();
  await refused(OPENED);
  expect(restarted).not.toHaveBeenCalled();
});
