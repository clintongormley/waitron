// Preloaded into the measured server (`node --import tsx --import <this>`): records publication
// delays, heartbeat times, memory and processor use as JSON lines in LIVE_MEASURE_PROBE_FILE.
import { appendFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setImmediate } from "node:timers";
import { LiveEvents } from "../../src/live-api.ts";

const file = process.env.LIVE_MEASURE_PROBE_FILE;
if (!file) throw new Error("live-measure-probe: LIVE_MEASURE_PROBE_FILE is not set");
const stallMs = Number(process.env.LIVE_MEASURE_CONTROL_STALL_MS || "0");

const now = () => performance.timeOrigin + performance.now();
let lines = [];
const record = (entry) => void lines.push(JSON.stringify(entry));
const flush = () => {
  if (lines.length === 0) return;
  appendFileSync(file, lines.join("\n") + "\n");
  lines = [];
};

record({ kind: "start", at: now(), pid: process.pid, stallMs });

const originalPublish = LiveEvents.prototype.publish;
LiveEvents.prototype.publish = function publish(change) {
  const started = performance.now();
  const at = now();
  try {
    return originalPublish.call(this, change);
  } finally {
    if (stallMs > 0) while (performance.now() - started < stallMs);
    const listeners = this.subscriberCount;
    setImmediate(() =>
      record({ kind: "publish", at, delayMs: performance.now() - started, listeners }),
    );
  }
};

const originalSetInterval = globalThis.setInterval;
globalThis.setInterval = function setInterval(callback, delay, ...args) {
  if (delay !== 15_000 || typeof callback !== "function") {
    return originalSetInterval.call(this, callback, delay, ...args);
  }
  if (!(new Error().stack ?? "").includes("live-stream")) {
    return originalSetInterval.call(this, callback, delay, ...args);
  }
  const timed = function (...callArgs) {
    const started = performance.now();
    const at = now();
    try {
      return callback.apply(this, callArgs);
    } finally {
      setImmediate(() => record({ kind: "heartbeat", at, ms: performance.now() - started }));
    }
  };
  return originalSetInterval.call(this, timed, delay, ...args);
};

let lastCpu = process.cpuUsage();
let lastAt = now();
const sampler = originalSetInterval(() => {
  const cpu = process.cpuUsage();
  const at = now();
  record({
    kind: "sample",
    at,
    rss: process.memoryUsage().rss,
    cpuUs: cpu.user - lastCpu.user + (cpu.system - lastCpu.system),
    wallMs: at - lastAt,
  });
  lastCpu = cpu;
  lastAt = at;
  flush();
}, 1000);
sampler.unref();
process.on("exit", flush);
