// The stream loop (`./testing/stream-loop-scenario.ts`) with the real pinned Litestream against a real
// S3-compatible server: versitygw, run as a plain child process (`./testing/s3-test-server.ts`) and
// frozen with SIGSTOP for stage 8b. Install both binaries with
// `node scripts/setup-litestream.mjs && node scripts/setup-s3-test-server.mjs`. Without them this case
// is reported SKIPPED, with the reason in its note. With CI=true (GitHub sets it on every job) or
// WAITRON_REQUIRE_TEST_TOOLS=1, a missing binary FAILS the case instead.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, describe, expect, it, vi } from "vitest";
import { processStartTime } from "./testing/aws-rehearsal-journal.js";
import { LOOP_APIS } from "./testing/aws-rehearsal-plans.js";
import { endLocalPlans, runUnderPlan } from "./testing/local-request-plan.js";
import {
  READY_TIMEOUT_MS as S3_READY_MS,
  VERSITYGW_VERSION,
  resolveLitestream,
  resolveVersitygw,
  startS3TestServer,
  type S3TestServer,
} from "./testing/s3-test-server.js";
import { settleWithin } from "./testing/settle-within.js";
import { trackedSpawn } from "./testing/transport-gate.js";
import {
  STREAM_LOOP_PHASES,
  STREAM_LOOP_SCENARIO_MS,
  runStreamLoopScenario,
  runCloudRestart,
  runLiveReplacement,
  type StreamLoopEvent,
} from "./testing/stream-loop-scenario.js";
import { STREAM_LOOP_SPARE_MS, type StartedFollow } from "./testing/stream-loop-spare.js";

// The spare's phases stop C's real follower for a switch, through the object its start made.
const followers = vi.hoisted(() => [] as StartedFollow[]);
vi.mock("./spare-follow.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./spare-follow.js")>();
  return {
    ...actual,
    startSpareFollow: (deps: Parameters<typeof actual.startSpareFollow>[0]) => {
      const follow = actual.startSpareFollow(deps);
      followers.push({ deps, follow });
      return follow;
    },
  };
});

const INSTALL = "node scripts/setup-litestream.mjs && node scripts/setup-s3-test-server.mjs";
const REQUIRED = process.env.CI === "true" || process.env.WAITRON_REQUIRE_TEST_TOOLS === "1";

// The helper enforces the S3 server's start; the scenario's own waits are in its sum, and this
// case passes versitygw, so the spare phases run too.
const LOOP_TIMEOUT_MS = S3_READY_MS + STREAM_LOOP_SCENARIO_MS + STREAM_LOOP_SPARE_MS;
// After an abort the scenario may still be inside one restore, which its abort cannot cut short.
const ABORT_SETTLE_MS = 60_000;

// A Litestream stopped with SIGKILL is listed by `ps` until this process reaps it.
const REAP_MS = 5_000;

/** The reported children still listed as the process each was when reported, after up to REAP_MS. */
async function stillRunning<T extends { pid: number; startTime: string | null }>(
  children: readonly T[],
): Promise<T[]> {
  const until = Date.now() + REAP_MS;
  for (;;) {
    const left = children.filter(
      ({ pid, startTime }) => startTime !== null && processStartTime(pid) === startTime,
    );
    if (left.length === 0 || Date.now() > until) return left;
    await delay(100);
  }
}

const litestream = await resolveLitestream(process.env);
const versitygw = await resolveVersitygw(process.env);
const missing = [litestream, versitygw].flatMap((lookup) => (lookup.ok ? [] : [lookup.reason]));
if (missing.length > 0 && !REQUIRED) {
  console.warn(`stream loop test SKIPPED: ${missing.join("; ")}. Install with: ${INSTALL}`);
}

describe("the stream loop: stream, rebuild from the bucket, sell under a fresh chain, stream again, add a spare", () => {
  let scratch: string | undefined;
  let s3: S3TestServer | undefined;
  const stop = new AbortController();
  let running: Promise<void> | undefined;

  afterAll(async () => {
    const failures: unknown[] = [];
    // A test that hit its time limit is still running: its servers close before versitygw stops.
    stop.abort();
    if (running !== undefined && !(await settleWithin(running, ABORT_SETTLE_MS))) {
      failures.push(new Error(`the stream loop did not stop within ${ABORT_SETTLE_MS} ms`));
    }
    // Each cleanup runs even when an earlier one rejects, so a failed stop cannot leave scratch behind.
    for (const cleanup of [
      async () => {
        if (s3 !== undefined) await s3.stop();
      },
      async () => {
        if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
      },
      endLocalPlans,
    ]) {
      try {
        await cleanup();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, "stream loop teardown failed");
  });

  it(
    "box A streams, dies, box B is rebuilt with the master key, sells on a fresh chain and moves the pointer; B's generation restores to B's database",
    async (ctx) => {
      if (!litestream.ok || !versitygw.ok) {
        if (REQUIRED) {
          throw new Error(
            `stream loop test cannot run: ${missing.join("; ")}. CI installs both with: ${INSTALL}`,
          );
        }
        // `return` so TypeScript narrows both lookups below; `ctx.skip` throws either way.
        return ctx.skip(`${missing.join("; ")} — install with: ${INSTALL}`);
      }
      const folder = await mkdtemp(join(tmpdir(), "waitron-stream-loop-"));
      scratch = folder;
      const server = await startS3TestServer({ bin: versitygw.bin, root: join(folder, "s3") });
      s3 = server;
      const events: StreamLoopEvent[] = [];
      // Which box's `replicate` children the seam was told of.
      const following: Array<{ pid: number; startTime: string | null }> = [];
      const replicating: Array<{ box: string; pid: number; startTime: string | null }> = [];
      running = runUnderPlan({ bucket: server.bucket, apis: LOOP_APIS, prefixes: ["loop/"] }, () =>
        runStreamLoopScenario({
          bucket: {
            endpoint: server.endpoint,
            region: server.region,
            bucket: server.bucket,
            prefix: "loop/",
            accessKeyId: server.accessKeyId,
            secretAccessKey: server.secretAccessKey,
          },
          scratch: folder,
          litestreamBin: litestream.bin,
          describeTransport: () => `versitygw ${VERSITYGW_VERSION}. Server log: ${server.log()}`,
          freeze: { pause: () => server.pause(), resume: () => server.resume() },
          signal: stop.signal,
          versitygwBin: versitygw.bin,
          spareFollowers: () => followers,
          record: (event) => {
            events.push(event);
            console.log(
              `stream loop phase ${event.phase}: ${event.outcome}, ${Math.round(event.elapsedMs)} ms`,
            );
          },
          serverSeams: {
            spawn: trackedSpawn((pid, args) => {
              if (args[0] === "restore" && args.includes("-f")) {
                following.push({ pid, startTime: processStartTime(pid) });
                console.log(`native follower child ${pid}`);
              }
              if (args[0] !== "replicate") return;
              const box = /[/\\](box-[ab])[/\\]/.exec(args.at(-1) ?? "")?.[1] ?? "unknown";
              replicating.push({ box, pid, startTime: processStartTime(pid) });
            }),
          },
        }),
      );
      await running;
      expect(events.map(({ phase, outcome }) => [phase, outcome])).toEqual(
        STREAM_LOOP_PHASES.map((phase) => [phase, "ok"]),
      );
      expect([...new Set(replicating.map(({ box }) => box))].sort()).toEqual(["box-a", "box-b"]);
      // The scenario's closes stopped every Litestream it started.
      expect(replicating.every(({ startTime }) => startTime !== null)).toBe(true);
      expect(await stillRunning(replicating)).toEqual([]);
      expect(following.length).toBeGreaterThan(0);
      expect(following.every(({ startTime }) => startTime !== null)).toBe(true);
      expect(await stillRunning(following)).toEqual([]);
    },
    LOOP_TIMEOUT_MS,
  );
});

const replacements =
  process.env.WAITRON_LARGE_CLOUD_BACKUP_TEST === "1" ? ["blank replacement" as const] : [];
for (const immediate of [false, true, "offline", ...replacements] as const) {
  it(
    `resumes Cloud and restores the sale with immediate stop ${immediate}`,
    { timeout: immediate === "offline" ? 300000 : 120000 },
    async (ctx) => {
      if (!litestream.ok || !versitygw.ok) {
        if (REQUIRED) throw new Error(missing.join("; "));
        return ctx.skip(missing.join("; "));
      }
      const folder = await mkdtemp(join(tmpdir(), "waitron-cloud-loop-"));
      try {
        const server = await startS3TestServer({ bin: versitygw.bin, root: join(folder, "s3") });
        try {
          if (immediate === "blank replacement")
            await runLiveReplacement(folder, litestream.bin, server);
          else await runCloudRestart(folder, litestream.bin, server, immediate);
        } finally {
          await server.stop();
        }
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  );
}
