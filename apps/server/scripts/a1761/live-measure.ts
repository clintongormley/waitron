import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { openVenueDatabase, withTransaction } from "@waitron/db";
import { listDeviceProfiles } from "@waitron/layouts";
import { nodeId as brandNodeId, PERSON_HEADER } from "@waitron/shared";
import { codeOf } from "@waitron/server-kit";
import { DEVICE_COOKIE } from "../../src/device-session.js";
import { parseEnvFile } from "../../src/env-file.js";
import { enrolDeviceForTest } from "../../src/testing/enrol.js";
import { checkDeviceStillProven, SESSION_COOKIE } from "../../src/till-session.js";
import { ADMIN_PIN } from "../dev-setup.js";
import { describeRuntime, runtime } from "../bench/runtime.js";

interface Enrolled {
  personId: string;
  pin: string;
  seller: string;
  streams: string[];
}

const LIMITS = { addedRssMb: 20, cpuPp: 1, heartbeatMs: 20, delayIncreaseMs: 20 };

function seconds(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

async function enrol(envFile: string, outFile: string): Promise<void> {
  const env = parseEnvFile(readFileSync(envFile, "utf8"));
  const venueDir = env.WAITRON_VENUE_DIR!;
  const cfg = {
    nodeId: brandNodeId(env.WAITRON_NODE_ID!),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
  const count = seconds("LIVE_MEASURE_STREAMS", 20);
  const store = await openVenueDatabase(venueDir);
  try {
    const db = store.venue;
    const profiles = await withTransaction(db, (tx) => listDeviceProfiles(tx));
    const till = profiles.find((profile) => profile.formFactor === "till");
    if (till === undefined) throw new Error("no till profile in the demo venue");
    const { rows } = await db.execute<{ id: string }>(
      sql`select id from persons where display_name = 'Administrator'`,
    );
    const personId = rows[0]?.id;
    if (personId === undefined) throw new Error("no Administrator in the demo venue");
    const cookieOf = async (name: string) => {
      const device = await enrolDeviceForTest(db, cfg, { name, profileId: till.id });
      return `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
    };
    const seller = await cookieOf("Measure seller");
    const streams: string[] = [];
    for (let i = 1; i <= count; i++) streams.push(await cookieOf(`Measure stream ${i}`));
    const enrolled: Enrolled = { personId, pin: ADMIN_PIN, seller, streams };
    writeFileSync(outFile, JSON.stringify(enrolled, null, 2));
    console.log(`enrolled ${streams.length} stream devices and one seller`);
  } finally {
    await store.close();
  }
}

class Client {
  #cookie: string;
  #person: string | undefined;
  constructor(
    readonly base: string,
    cookie: string,
  ) {
    this.#cookie = cookie;
  }
  async request(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const response = await fetch(this.base + path, {
      method,
      headers: {
        cookie: this.#cookie,
        "content-type": "application/json",
        ...(this.#person === undefined ? {} : { [PERSON_HEADER]: this.#person }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text}`);
    const json = (text === "" ? null : JSON.parse(text)) as Record<string, unknown>;
    const session = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(
      response.headers.get("set-cookie") ?? "",
    );
    if (session !== null) this.#cookie = `${SESSION_COOKIE}=${session[1]}; ${this.#cookie}`;
    return json;
  }
  signedInAs(personId: string): void {
    this.#person = personId;
  }
}

async function tillInterests(): Promise<string[]> {
  const { TILL_LIVE_TYPES } = (await import(
    new URL("../../../till/src/api/live-connection.ts", import.meta.url).href
  )) as { TILL_LIVE_TYPES: Record<string, readonly string[]> };
  return [
    ...new Set(
      Object.entries(TILL_LIVE_TYPES)
        .filter(([name]) => name !== "transfers" && name !== "clocking")
        .flatMap(([, types]) => types),
    ),
  ];
}

interface Stream {
  changes: number[];
  ready: boolean;
  failure?: string;
  abort: AbortController;
}

function openStream(base: string, cookie: string, types: string[]): Stream {
  const stream: Stream = { changes: [], ready: false, abort: new AbortController() };
  const resources = encodeURIComponent(JSON.stringify(types.map((type) => ({ type }))));
  void (async () => {
    const response = await fetch(`${base}/api/live/events?resources=${resources}`, {
      headers: { cookie, accept: "text/event-stream" },
      signal: stream.abort.signal,
    });
    if (!response.ok || response.body === null)
      throw new Error(`stream answered ${response.status}: ${await response.text()}`);
    const decoder = new TextDecoder();
    let buffered = "";
    for await (const chunk of response.body) {
      buffered += decoder.decode(chunk as Uint8Array, { stream: true });
      let end;
      while ((end = buffered.indexOf("\n\n")) !== -1) {
        const block = buffered.slice(0, end);
        buffered = buffered.slice(end + 2);
        const event = /^event: ?(.*)$/m.exec(block)?.[1];
        if (event === "ready") stream.ready = true;
        else if (event === "change") stream.changes.push(Date.now());
        else if (event !== "keepalive") stream.failure = `unexpected event ${event}`;
      }
    }
    if (!stream.abort.signal.aborted) stream.failure = "stream ended";
  })().catch((error: unknown) => {
    if (!stream.abort.signal.aborted) stream.failure = String(error);
  });
  return stream;
}

interface Window {
  name: string;
  from: number;
  to: number;
  sales: number;
}

async function sell(seller: Client, menuItemId: string): Promise<void> {
  const id = randomUUID();
  await seller.request("POST", `/api/working-orders/${id}/payments`, {
    dining: "eat_in",
    submissionId: id,
    kind: "share",
    shareOf: 1,
    basket: { lines: [{ menuItemId, quantity: "1" }] },
    method: "cash",
    tendered: "100.00",
  });
}

async function window(
  name: string,
  durationS: number,
  sale?: { seller: Client; menuItemId: string; everyS: number },
): Promise<Window> {
  const from = Date.now();
  const to = from + durationS * 1000;
  let sales = 0;
  console.log(`${new Date(from).toISOString()} ${name}: ${durationS} s`);
  if (sale !== undefined) {
    for (let at = from; at < to; at += sale.everyS * 1000) {
      await sleep(Math.max(0, at - Date.now()));
      await sell(sale.seller, sale.menuItemId);
      sales += 1;
    }
  }
  await sleep(Math.max(0, to - Date.now()));
  return { name, from, to, sales };
}

function firstMenuItem(offers: unknown): string {
  const found = JSON.stringify(offers).match(/"menuItemId":"([0-9a-f-]{36})"/);
  if (found === null) throw new Error(`no menu item in the counter's offers`);
  return found[1]!;
}

async function run(cookiesFile: string, probeFile: string, outDir: string): Promise<void> {
  const base = `http://127.0.0.1:${process.env.LIVE_MEASURE_PORT ?? "18480"}`;
  const durations = {
    warmupS: seconds("LIVE_MEASURE_WARMUP_S", 120),
    idleS: seconds("LIVE_MEASURE_IDLE_S", 300),
    salesS: seconds("LIVE_MEASURE_SALES_S", 300),
    saleEveryS: seconds("LIVE_MEASURE_SALE_EVERY_S", 20),
    settleS: seconds("LIVE_MEASURE_SETTLE_S", 30),
  };
  const enrolled = JSON.parse(readFileSync(cookiesFile, "utf8")) as Enrolled;
  const seller = new Client(base, enrolled.seller);
  await seller.request("POST", "/api/session", { personId: enrolled.personId, pin: enrolled.pin });
  seller.signedInAs(enrolled.personId);
  await confirmClock(seller);
  const menuItemId = firstMenuItem(await seller.request("GET", "/api/default-service-zone/offers"));
  await sell(seller, menuItemId);
  const types = await tillInterests();
  const sale = { seller, menuItemId, everyS: durations.saleEveryS };

  const windows: Window[] = [];
  windows.push(await window("warm-up", durations.warmupS));
  windows.push(await window("A idle", durations.idleS));
  windows.push(await window("A sales", durations.salesS, sale));
  const streams = enrolled.streams.map((cookie) => openStream(base, cookie, types));
  windows.push(await window("settle", durations.settleS));
  const notReady = streams.filter((stream) => !stream.ready || stream.failure !== undefined);
  if (notReady.length > 0)
    throw new Error(`${notReady.length} streams not open: ${notReady[0]!.failure ?? "no ready"}`);
  windows.push(await window("B idle", durations.idleS));
  windows.push(await window("B sales", durations.salesS, sale));
  const failed = streams.filter((stream) => stream.failure !== undefined);
  for (const stream of streams) stream.abort.abort();
  if (failed.length > 0) throw new Error(`${failed.length} streams failed: ${failed[0]!.failure}`);
  await sleep(2500);

  const report = buildReport({
    windows,
    durations,
    streams: streams.length,
    interests: types.length,
    probe: readFileSync(probeFile, "utf8"),
    changesPerStream: streams.map((stream) => {
      const bSales = windows.find((w) => w.name === "B sales")!;
      return stream.changes.filter((at) => at >= bSales.from && at <= bSales.to + 2000).length;
    }),
  });
  writeFileSync(join(outDir, "live-measure-report.json"), JSON.stringify(report.json, null, 2));
  writeFileSync(join(outDir, "live-measure-report.md"), report.markdown);
  console.log(report.markdown);
}

async function confirmClock(seller: Client): Promise<void> {
  try {
    const { challengeId } = await seller.request("POST", "/api/box-clock/challenge", {});
    await seller.request("POST", "/api/box-clock/confirm", { challengeId, deviceAt: Date.now() });
    console.log("confirmed the box's clock from the seller till");
  } catch (error) {
    console.log(`clock not confirmed (${String(error)}); continuing`);
  }
}

interface ProbeLine {
  kind: "start" | "publish" | "heartbeat" | "sample";
  at: number;
  delayMs?: number;
  ms?: number;
  rss?: number;
  cpuUs?: number;
  wallMs?: number;
}

const percentile = (values: number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? NaN : sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]!;
};
const round = (value: number, places = 2): number => Number(value.toFixed(places));

function buildReport(input: {
  windows: Window[];
  durations: Record<string, number>;
  streams: number;
  interests: number;
  probe: string;
  changesPerStream: number[];
}) {
  const lines = input.probe
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as ProbeLine);
  const byName = (name: string) => input.windows.find((w) => w.name === name)!;
  const inside = (w: Window, kind: ProbeLine["kind"]) =>
    lines.filter((line) => line.kind === kind && line.at >= w.from && line.at < w.to);
  const medianRssMb = (w: Window) =>
    percentile(
      inside(w, "sample").map((s) => s.rss!),
      0.5,
    ) / 1e6;
  const cpuPercent = (w: Window) => {
    const samples = inside(w, "sample");
    const cpu = samples.reduce((sum, s) => sum + s.cpuUs!, 0);
    const wall = samples.reduce((sum, s) => sum + s.wallMs! * 1000, 0);
    return (100 * cpu) / wall;
  };
  const delays = (w: Window) => {
    const values = inside(w, "publish").map((p) => p.delayMs!);
    return {
      count: values.length,
      maxMs: round(Math.max(...values)),
      p95Ms: round(percentile(values, 0.95)),
      p50Ms: round(percentile(values, 0.5)),
    };
  };
  const cycleMs = 15_000;
  const heartbeatCycles = (w: Window) => {
    const sums = new Map<number, number>();
    for (const beat of inside(w, "heartbeat")) {
      const cycle = Math.floor((beat.at - w.from) / cycleMs);
      if (w.from + (cycle + 1) * cycleMs > w.to) continue;
      sums.set(cycle, (sums.get(cycle) ?? 0) + beat.ms!);
    }
    return { cycles: sums.size, beats: inside(w, "heartbeat").length, sums: [...sums.values()] };
  };

  const [aIdle, bIdle, aSales, bSales] = ["A idle", "B idle", "A sales", "B sales"].map(byName);
  for (const w of [aSales!, bSales!])
    if (inside(w, "publish").length === 0)
      throw new Error(`probe not attached: ${w.name} made ${w.sales} sales and saw no publishes`);
  const addedRss = medianRssMb(bIdle!) - medianRssMb(aIdle!);
  const cpuA = cpuPercent(aIdle!);
  const cpuB = cpuPercent(bIdle!);
  const beats = heartbeatCycles(bIdle!);
  const heartbeatMax = beats.sums.length === 0 ? NaN : Math.max(...beats.sums);
  const delayA = delays(aSales!);
  const delayB = delays(bSales!);
  const minChanges = Math.min(...input.changesPerStream);
  const verdict = (pass: boolean) => (pass ? "PASS" : "FAIL");
  const rows = [
    {
      measure: "Added RSS, median B idle − median A idle (MB, 1 MB = 1e6 bytes)",
      value: round(addedRss),
      limit: `≤ ${LIMITS.addedRssMb}`,
      result: verdict(addedRss <= LIMITS.addedRssMb),
    },
    {
      measure: `Processor, mean % of one core: A idle ${round(cpuA)} %, B idle ${round(cpuB)} %; increase (pp)`,
      value: round(cpuB - cpuA),
      limit: `≤ ${LIMITS.cpuPp}`,
      result: verdict(cpuB - cpuA <= LIMITS.cpuPp),
    },
    {
      measure: `Summed heartbeat time per 15 s cycle, including the keepalive write, max over B idle (ms; ${beats.cycles} whole cycles, ${beats.beats} heartbeats)`,
      value: round(heartbeatMax),
      limit: "—",
      result: "info",
    },
    {
      measure: `Publication delay, A sales: max ${delayA.maxMs} / p95 ${delayA.p95Ms} / p50 ${delayA.p50Ms} ms over ${delayA.count} publishes; B sales: max ${delayB.maxMs} / p95 ${delayB.p95Ms} / p50 ${delayB.p50Ms} ms over ${delayB.count}; increase of the max (ms)`,
      value: round(delayB.maxMs - delayA.maxMs),
      limit: `≤ ${LIMITS.delayIncreaseMs}`,
      result: verdict(delayB.maxMs - delayA.maxMs <= LIMITS.delayIncreaseMs),
    },
    {
      measure: `Change events received per stream in B sales, minimum over ${input.streams} streams`,
      value: minChanges,
      limit: `≥ ${bSales!.sales} (sales in B)`,
      result: verdict(minChanges >= bSales!.sales),
    },
  ];
  const overall = rows.every((row) => row.result !== "FAIL") ? "PASS" : "FAIL";
  const header = {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    cpu: `${cpus()[0]?.model ?? "unknown"} × ${cpus().length}`,
    totalMemoryGb: round(totalmem() / 1e9),
    runtime: describeRuntime(runtime()),
    streams: input.streams,
    interestTypes: input.interests,
    durations: input.durations,
    windows: input.windows.map((w) => ({
      name: w.name,
      seconds: round((w.to - w.from) / 1000, 1),
      sales: w.sales,
    })),
  };
  const markdown = [
    `# Live connections measurement (A1761): overall ${overall}`,
    "",
    `- Commit: ${header.commit}`,
    `- Processor: ${header.cpu}; memory ${header.totalMemoryGb} GB (1 GB = 1e9 bytes)`,
    `- Runtime: ${header.runtime}`,
    `- Streams in B: ${header.streams}, each asking for ${header.interestTypes} resource types`,
    `- Windows: ${header.windows.map((w) => `${w.name} ${w.seconds} s (${w.sales} sales)`).join("; ")}`,
    "",
    "| Measure | Value | Limit | Result |",
    "| --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row.measure} | ${row.value} | ${row.limit} | ${row.result} |`),
    "",
    `A row over its limit shows FAIL, and any FAIL makes the first line read "overall FAIL".`,
    "The heartbeat row is information only: the session-check limit (summed time of the checks ≤ 20 ms) is judged by the `checks` subcommand.",
    "",
  ].join("\n");
  return { json: { header, rows, overall, changesPerStream: input.changesPerStream }, markdown };
}

async function checks(envFile: string, cookiesFile: string, outDir: string): Promise<void> {
  const rounds = seconds("LIVE_MEASURE_CHECK_ROUNDS", 200);
  const pauseMs = seconds("LIVE_MEASURE_CHECK_PAUSE_MS", 50);
  const limitMs = LIMITS.heartbeatMs;
  const env = parseEnvFile(readFileSync(envFile, "utf8"));
  const enrolled = JSON.parse(readFileSync(cookiesFile, "utf8")) as Enrolled;
  const deviceIds = enrolled.streams.map(
    (cookie) => cookie.slice(`${DEVICE_COOKIE}=`.length).split(".")[0]!,
  );
  const store = await openVenueDatabase(env.WAITRON_VENUE_DIR!);
  try {
    const db = store.venue;
    const hashes = new Map<string, string | null>();
    for (const id of deviceIds) {
      const { rows } = await db.execute<{ token_hash: string | null }>(
        sql`select token_hash from devices where id = ${id}`,
      );
      if (rows[0]?.token_hash == null) throw new Error(`device ${id} has no token hash`);
      hashes.set(id, rows[0].token_hash);
    }
    const sums: number[] = [];
    const each: number[] = [];
    for (let r = 0; r < rounds; r++) {
      let sum = 0;
      for (const id of deviceIds) {
        const started = performance.now();
        await checkDeviceStillProven(db, id, hashes.get(id)!);
        const ms = performance.now() - started;
        sum += ms;
        if (r > 0) each.push(ms);
      }
      sums.push(sum);
      await sleep(pauseMs);
    }
    const wrongHash = "0".repeat(64);
    const refusals = new Map<string, number>();
    for (let i = 0; i < deviceIds.length; i++) {
      try {
        await checkDeviceStillProven(db, deviceIds[0]!, wrongHash);
        refusals.set("none", (refusals.get("none") ?? 0) + 1);
      } catch (error) {
        refusals.set(codeOf(error), (refusals.get(codeOf(error)) ?? 0) + 1);
      }
    }
    const warm = sums.slice(1);
    const maxMs = warm.length === 0 ? NaN : Math.max(...warm);
    const result = maxMs <= limitMs ? "PASS" : "FAIL";
    const unauthorized = refusals.get("device.unauthorized") ?? 0;
    const json = {
      header: machine(),
      devices: deviceIds.length,
      rounds,
      pauseMs,
      coldRoundMs: round(sums[0]!, 3),
      warmRounds: warm.length,
      roundSumMs: {
        max: round(maxMs, 3),
        p95: round(percentile(warm, 0.95), 3),
        p50: round(percentile(warm, 0.5), 3),
      },
      perCheckMedianMs: round(percentile(each, 0.5), 4),
      limitMs,
      result,
      control: { calls: deviceIds.length, refusals: Object.fromEntries(refusals) },
    };
    const markdown = [
      `# Session-check time, ${deviceIds.length} devices per round (A1761): ${result}`,
      "",
      `- Commit: ${json.header.commit}`,
      `- Processor: ${json.header.cpu}; memory ${json.header.totalMemoryGb} GB (1 GB = 1e9 bytes)`,
      `- Runtime: ${json.header.runtime}`,
      `- ${rounds} rounds of checkDeviceStillProven over ${deviceIds.length} devices, each awaited in turn, ${pauseMs} ms between rounds; the server is not running`,
      `- First round (cold): ${json.coldRoundMs} ms`,
      `- Rounds 2–${rounds}: per-round sum max ${json.roundSumMs.max} / p95 ${json.roundSumMs.p95} / p50 ${json.roundSumMs.p50} ms; per-check median ${json.perCheckMedianMs} ms`,
      `- Control: ${deviceIds.length} calls with a wrong token hash, ${unauthorized} refused with device.unauthorized (${JSON.stringify(json.control.refusals)})`,
      "",
      "| Measure | Value | Limit | Result |",
      "| --- | --- | --- | --- |",
      `| Summed session-check time, max round over rounds 2–${rounds} (ms) | ${json.roundSumMs.max} | ≤ ${limitMs} | ${result} |`,
      "",
      "A max round over the limit shows FAIL in the row and the first line.",
      "",
    ].join("\n");
    writeFileSync(join(outDir, "checks-report.json"), JSON.stringify(json, null, 2));
    writeFileSync(join(outDir, "checks-report.md"), markdown);
    console.log(markdown);
    if (unauthorized !== deviceIds.length)
      throw new Error("control: the wrong token hash was not refused on every call");
  } finally {
    await store.close();
  }
}

function machine() {
  return {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    cpu: `${cpus()[0]?.model ?? "unknown"} × ${cpus().length}`,
    totalMemoryGb: round(totalmem() / 1e9),
    runtime: describeRuntime(runtime()),
  };
}

const [command, ...args] = process.argv.slice(2);
if (command === "enrol" && args.length === 2) await enrol(args[0]!, args[1]!);
else if (command === "run" && args.length === 3) await run(args[0]!, args[1]!, args[2]!);
else if (command === "checks" && args.length === 3) await checks(args[0]!, args[1]!, args[2]!);
else {
  console.error(
    "usage: live-measure.ts enrol <dev env file> <cookies.json> | run <cookies.json> <probe file> <out dir> | checks <dev env file> <cookies.json> <out dir>",
  );
  process.exitCode = 2;
}
process.exit();
