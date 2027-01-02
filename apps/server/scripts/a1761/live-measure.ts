import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { devices, deviceProfiles, openVenueDatabase } from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import {
  DEVICE_COOKIE,
  assertDeviceStillProven,
  deviceBindingColumns,
  deviceProfileJoin,
  toDeviceBinding,
  type DeviceProof,
} from "../../src/device-session.js";
import {
  Client,
  confirmClock,
  counterSale,
  type CounterSale,
  enrolTills,
  fromEnvFile,
  machine,
  percentile,
  round,
  seconds,
  sell,
} from "../measure/helpers.js";

interface Enrolled {
  personId: string;
  pin: string;
  seller: string;
  streams: string[];
}

const LIMITS = { addedRssMb: 20, cpuPp: 1, heartbeatMs: 20, delayIncreaseMs: 20 };

async function enrol(envFile: string, outFile: string): Promise<void> {
  const count = seconds("LIVE_MEASURE_STREAMS", 20);
  const names = ["Measure seller"];
  for (let i = 1; i <= count; i++) names.push(`Measure stream ${i}`);
  const { personId, pin, cookies } = await enrolTills(envFile, names);
  const [seller, ...streams] = cookies;
  const enrolled: Enrolled = { personId, pin, seller: seller!, streams };
  writeFileSync(outFile, JSON.stringify(enrolled, null, 2));
  console.log(`enrolled ${streams.length} stream devices and one seller`);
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

async function window(
  name: string,
  durationS: number,
  sale?: { seller: Client; item: CounterSale; everyS: number },
): Promise<Window> {
  const from = Date.now();
  let to = from + durationS * 1000;
  let sales = 0;
  console.log(`${new Date(from).toISOString()} ${name}: ${durationS} s`);
  if (sale !== undefined) {
    for (let at = from; at < from + durationS * 1000; at += sale.everyS * 1000) {
      await sleep(Math.max(0, at - Date.now()));
      await sell(sale.seller, sale.item);
      sales += 1;
    }
    // A sale publishes some changes after it answers; the last one gets the same gap as the others
    // before the window closes, so its publications are counted.
    to = Math.max(to, Date.now() + sale.everyS * 1000);
  }
  await sleep(Math.max(0, to - Date.now()));
  return { name, from, to, sales };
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
  const item = counterSale(await seller.request("GET", "/api/default-service-zone/offers"));
  await sell(seller, item);
  const types = await tillInterests();
  const sale = { seller, item, everyS: durations.saleEveryS };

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
  if (report.json.overall === "FAIL") process.exitCode = 1;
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
      maxMs: Math.max(...values),
      p95Ms: percentile(values, 0.95),
      p50Ms: percentile(values, 0.5),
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
  const beats = heartbeatCycles(bIdle!);
  const heartbeatMax = beats.sums.length === 0 ? NaN : Math.max(...beats.sums);
  const delayA = delays(aSales!);
  const delayB = delays(bSales!);
  const delayIncrease = delayB.maxMs - delayA.maxMs;
  const minChanges = Math.min(...input.changesPerStream);
  const verdict = (pass: boolean) => (pass ? "PASS" : "FAIL");
  const pairs = [
    { name: "idle", a: aIdle!, b: bIdle! },
    { name: "sales", a: aSales!, b: bSales! },
  ];
  const rows = [
    ...pairs.map(({ name, a, b }) => {
      const added = medianRssMb(b) - medianRssMb(a);
      return {
        measure: `Added RSS, median B ${name} − median A ${name} (MB, 1 MB = 1e6 bytes)`,
        value: round(added),
        limit: `≤ ${LIMITS.addedRssMb}`,
        result: verdict(added <= LIMITS.addedRssMb),
      };
    }),
    ...pairs.map(({ name, a, b }) => {
      const cpuA = cpuPercent(a);
      const cpuB = cpuPercent(b);
      return {
        measure: `Processor, mean % of one core: A ${name} ${round(cpuA)} %, B ${name} ${round(cpuB)} %; increase (pp)`,
        value: round(cpuB - cpuA),
        limit: `≤ ${LIMITS.cpuPp}`,
        result: verdict(cpuB - cpuA <= LIMITS.cpuPp),
      };
    }),
    {
      measure: `Summed heartbeat time per 15 s cycle, including the keepalive write, max over B idle (ms; ${beats.cycles} whole cycles, ${beats.beats} heartbeats)`,
      value: round(heartbeatMax),
      limit: "—",
      result: "info",
    },
    {
      measure: `Publication delay, A sales: max ${round(delayA.maxMs)} / p95 ${round(delayA.p95Ms)} / p50 ${round(delayA.p50Ms)} ms over ${delayA.count} publishes; B sales: max ${round(delayB.maxMs)} / p95 ${round(delayB.p95Ms)} / p50 ${round(delayB.p50Ms)} ms over ${delayB.count}; increase of the max (ms)`,
      value: round(delayIncrease, 4),
      limit: `≤ ${LIMITS.delayIncreaseMs}`,
      result: verdict(delayIncrease <= LIMITS.delayIncreaseMs),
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
    ...machine(),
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
    `# Live connections (A1761): overall ${overall} on memory, processor, publication delay and change events; session-check time is judged by LIVE_MEASURE_MODE=checks`,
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
    "The heartbeat row is information only.",
    "",
  ].join("\n");
  return { json: { header, rows, overall, changesPerStream: input.changesPerStream }, markdown };
}

async function checks(envFile: string, cookiesFile: string, outDir: string): Promise<void> {
  const rounds = seconds("LIVE_MEASURE_CHECK_ROUNDS", 200);
  if (!Number.isInteger(rounds) || rounds < 2)
    throw new Error("LIVE_MEASURE_CHECK_ROUNDS must be a whole number of at least 2");
  const pauseMs = seconds("LIVE_MEASURE_CHECK_PAUSE_MS", 50);
  const limitMs = LIMITS.heartbeatMs;
  const enrolled = JSON.parse(readFileSync(cookiesFile, "utf8")) as Enrolled;
  const deviceIds = enrolled.streams.map(
    (cookie) => cookie.slice(`${DEVICE_COOKIE}=`.length).split(".")[0]!,
  );
  const store = await openVenueDatabase(fromEnvFile(envFile, "WAITRON_VENUE_DIR"));
  try {
    const db = store.venue;
    const proofs: DeviceProof[] = [];
    for (const id of deviceIds) {
      const [row] = await db
        .select({ tokenHash: devices.tokenHash, ...deviceBindingColumns })
        .from(devices)
        .innerJoin(deviceProfiles, deviceProfileJoin)
        .where(eq(devices.id, id));
      if (row?.tokenHash == null) throw new Error(`device ${id} has no token hash`);
      proofs.push({ device: toDeviceBinding(id, row), tokenHash: row.tokenHash });
    }
    const sums: number[] = [];
    const each: number[] = [];
    for (let r = 0; r < rounds; r++) {
      let sum = 0;
      for (const proof of proofs) {
        const started = performance.now();
        await assertDeviceStillProven(db, proof);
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
        await assertDeviceStillProven(db, { ...proofs[0]!, tokenHash: wrongHash });
        refusals.set("none", (refusals.get("none") ?? 0) + 1);
      } catch (error) {
        refusals.set(codeOf(error), (refusals.get(codeOf(error)) ?? 0) + 1);
      }
    }
    const warm = sums.slice(1);
    const maxMs = Math.max(...sums);
    const result = maxMs <= limitMs ? "PASS" : "FAIL";
    const unauthorized = refusals.get("device.unauthorized") ?? 0;
    const json = {
      header: machine(),
      devices: deviceIds.length,
      rounds,
      pauseMs,
      coldRoundMs: round(sums[0]!, 3),
      warmRounds: warm.length,
      maxRoundMs: round(maxMs, 3),
      roundSumMs: {
        max: round(Math.max(...warm), 3),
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
      `- ${rounds} rounds of assertDeviceStillProven over ${deviceIds.length} devices, each awaited in turn, ${pauseMs} ms between rounds; the server is not running`,
      `- First round (cold): ${json.coldRoundMs} ms`,
      `- Rounds 2–${rounds}: per-round sum max ${json.roundSumMs.max} / p95 ${json.roundSumMs.p95} / p50 ${json.roundSumMs.p50} ms; per-check median ${json.perCheckMedianMs} ms`,
      `- Control: ${deviceIds.length} calls with a wrong token hash, ${unauthorized} refused with device.unauthorized (${JSON.stringify(json.control.refusals)})`,
      "",
      "| Measure | Value | Limit | Result |",
      "| --- | --- | --- | --- |",
      `| Summed session-check time, max round over all ${rounds} rounds, the first included (ms) | ${json.maxRoundMs} | ≤ ${limitMs} | ${result} |`,
      "",
      "A max round over the limit shows FAIL in the row and the first line.",
      "",
    ].join("\n");
    writeFileSync(join(outDir, "checks-report.json"), JSON.stringify(json, null, 2));
    writeFileSync(join(outDir, "checks-report.md"), markdown);
    console.log(markdown);
    if (result === "FAIL") process.exitCode = 1;
    if (unauthorized !== deviceIds.length)
      throw new Error("control: the wrong token hash was not refused on every call");
  } finally {
    await store.close();
  }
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
