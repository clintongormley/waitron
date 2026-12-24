import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { URL } from "node:url";
import { performance } from "node:perf_hooks";
import * as health from "./ci-server-health.mjs";

const now = Date.parse("2026-11-08T17:00:00Z");
const date = (minutes) => new Date(now - minutes * 60_000).toISOString();
const timedOut = Object.assign(new Error("spawnSync gh ETIMEDOUT"), {
  code: "ETIMEDOUT",
  status: null,
  signal: "SIGTERM",
  stdout: "",
  stderr: "",
});
const emptyAnswer = Object.assign(
  new Error("Command failed: gh api /repos/o/r --method GET\nunexpected end of JSON input\n"),
  { status: 1, signal: null, stdout: "", stderr: "unexpected end of JSON input\n" },
);
const forbiddenEmptyAnswer = Object.assign(
  new Error(
    "Command failed: gh api /repos/o/r --method GET\ngh: unexpected end of JSON input (HTTP 403)\n",
  ),
  { status: 1, stdout: "", stderr: "gh: unexpected end of JSON input (HTTP 403)\n" },
);

function fixture() {
  const run = {
    id: 12,
    run_attempt: 1,
    head_sha: "a".repeat(40),
    repository: { id: 42 },
    head_repository: { id: 42 },
    event: "push",
    status: "in_progress",
    created_at: date(6),
    run_started_at: date(6),
  };
  const job = {
    id: 123,
    run_id: 12,
    run_attempt: 1,
    head_sha: run.head_sha,
    status: "queued",
    runner_id: 0,
    labels: ["self-hosted", "dt-42-12-1-lint-1"],
    started_at: date(6),
  };
  const calls = [];
  const request = async (path, options = {}) => {
    calls.push([path, options]);
    if (path.includes("/actions/runs?"))
      return {
        total_count: path.includes("status=in_progress") ? 1 : 0,
        workflow_runs: path.includes("status=in_progress")
          ? [{ ...run, id: 13, run_attempt: 1 }]
          : [],
      };
    if (path.includes("/runs/13/attempts/1/jobs?"))
      return {
        total_count: 20,
        jobs: Array.from({ length: 20 }, (_, id) => ({
          ...job,
          id: 200 + id,
          run_id: 13,
          run_attempt: 1,
          status: "in_progress",
          runner_id: 200 + id,
          labels: ["ubuntu-latest"],
        })),
      };
    if (path.includes("/runs?"))
      return {
        total_count: path.includes("status=in_progress") ? 1 : 0,
        workflow_runs: path.includes("status=in_progress") ? [{ ...run }] : [],
      };
    if (path.endsWith("/runs/12")) return { ...run };
    if (path.includes("/attempts/1/jobs?")) return { total_count: 1, jobs: [{ ...job }] };
    if (path.endsWith("/force-cancel")) {
      run.status = "completed";
      run.conclusion = "cancelled";
      job.status = "completed";
      job.conclusion = "cancelled";
      return null;
    }
    if (path.endsWith("/rerun") || path.endsWith("/rerun-failed-jobs")) {
      run.run_attempt++;
      return null;
    }
    throw new Error("Unexpected request " + path);
  };
  return {
    run,
    job,
    calls,
    request,
    options: {
      request,
      repository: "fixture/waitron",
      repositoryId: 42,
      now,
      capacity: { observedAt: now, slots: 6, serverRunning: 6, serverWaiting: 0 },
    },
  };
}

function replyJobs(f, reply, after = 0) {
  const request = f.options.request;
  let reads = 0;
  f.options.request = (path, options) =>
    path.includes("/runs/12/attempts/1/jobs?") && ++reads > after
      ? typeof reply === "function"
        ? reply(path)
        : { total_count: reply.length, jobs: reply }
      : request(path, options);
}
function sibling(f, fields, after = 0) {
  replyJobs(f, [f.job, { ...f.job, id: 124, ...fields }], after);
}

describe("server health recovery", () => {
  it.each([
    ["closed", false],
    ["fork", false],
    ["moved during cancellation", "cancel only"],
    ["failed cancellation", "cancel only"],
    ["retry rejected", "cancel only"],
    ["served on reread", false],
    ["other workflow", false],
    ["future", false],
    ["completed hosted", false],
    ["completed foreign", false],
    ["completed limit", false],
    ["active newer run", true],
    ["planner", false],
    ["completed newer run", true],
    ["early active pickup and later completed pickup", true],
    ["exactly thirty minutes", false],
    ["older run", false],
    ["no pickup", false],
    ["pickup before the wait", false],
    ["hosted sibling starts on reread", false],
    ["retry", false],
  ])("recovers stranded lint with completed siblings — %s", async (scenario, recover) => {
    const f = fixture();
    f.run.event = "pull_request";
    f.run.pull_requests = [{ number: 7 }, { number: 8 }];
    f.run.created_at = f.run.run_started_at = date(88);
    f.run.run_attempt = scenario === "retry" ? 2 : 1;
    const name = scenario === "planner" ? "changes" : "lint";
    Object.assign(f.job, {
      name,
      run_attempt: f.run.run_attempt,
      labels: ["self-hosted", `dt-42-12-${f.run.run_attempt}-${name}-1`],
      started_at: scenario === "exactly thirty minutes" ? date(30) : date(76),
    });
    let reads = 0;
    const done = scenario.startsWith("completed");
    f.options.request = (path, options) => {
      if (path.includes("/pulls/")) {
        const number = Number(path.split("/").at(-1));
        const moved = scenario.startsWith("moved") && f.run.status === "completed";
        const repo = { id: scenario === "fork" ? 9 : 42 };
        return {
          number,
          state: number === 7 || scenario === "closed" ? "closed" : "open",
          head: { sha: moved ? "new" : f.run.head_sha, repo },
          base: { repo: { id: 42 } },
        };
      }
      if (path.endsWith("/runs/12") && scenario === "other workflow")
        return { ...f.run, workflow_id: 9 };
      if (scenario === "failed cancellation" && f.run.status === "completed")
        return { ...f.run, conclusion: "failure" };
      if (path.endsWith("/rerun-failed-jobs") && scenario === "retry rejected")
        throw new Error("refused");
      if (path.includes("/runs?")) {
        const runs = path.includes("status=in_progress") ? [f.run] : [];
        if (path.includes(done ? "status=completed" : "status=in_progress"))
          runs.push({
            ...f.run,
            id: 14,
            run_attempt: 1,
            created_at: date(scenario === "older run" ? 90 : 20),
            updated_at: date(9),
          });
        if (runs[0]?.id === 14 && scenario === "completed foreign")
          runs[0].head_repository = { id: 4 };
        if (runs[0]?.id === 14 && scenario === "completed limit")
          for (let id = 15; id <= 24; id++) runs.unshift({ ...runs[0], id });
        if (scenario.startsWith("early") && path.includes("status=completed"))
          runs.push({ ...f.run, id: 15, created_at: date(19) });
        return { total_count: runs.length, workflow_runs: runs };
      }
      const runId = Number(/runs\/(\d+)\/attempts/.exec(path)?.[1]);
      if (runId >= 14) {
        const early =
          runId === 14 && (scenario.startsWith("early") || scenario === "pickup before the wait");
        const job = {
          ...f.job,
          id: runId * 10,
          run_id: runId,
          run_attempt: 1,
          labels:
            scenario === "completed hosted" || (runId > 14 && scenario === "completed limit")
              ? ["ubuntu-latest"]
              : ["self-hosted", `dt-42-${runId}-1-lint-1`],
          runner_id: scenario === "no pickup" ? 0 : 44,
          status: done || runId === 15 ? "completed" : "in_progress",
          started_at: date(scenario === "future" ? -1 : early ? 80 : 15),
        };
        return { total_count: 1, jobs: [job] };
      }
      if (runId === 12) {
        const active = ++reads > 1 && scenario === "hosted sibling starts on reread";
        if (reads > 1 && scenario === "served on reread")
          Object.assign(f.job, { status: "completed", runner_id: 11, conclusion: "success" });
        const sibling = {
          ...f.job,
          id: 124,
          labels: ["ubuntu-latest"],
          runner_id: 42,
          status: active ? "in_progress" : "completed",
          conclusion: active ? null : "failure",
        };
        const timeout = { ...sibling, id: 125, status: "completed", conclusion: "timed_out" };
        return { total_count: 3, jobs: [f.job, sibling, timeout] };
      }
      return f.request(path, options);
    };
    const report = vi.fn();
    const action = health.healthCommand("recover-stranded", f.options, { report });
    const cancelled = recover === "cancel only";
    if (cancelled && !scenario.startsWith("moved"))
      await expect(action).rejects.toThrow(/12.*intervention/);
    else await action;
    expect(
      f.calls.filter(([, o]) => o.method === "POST").map(([url]) => url.split("/").at(-1)),
    ).toEqual(cancelled ? ["force-cancel"] : recover ? ["force-cancel", "rerun-failed-jobs"] : []);
    if (scenario.startsWith("moved"))
      expect(report).toHaveBeenCalledWith("Cancelled CI run 12 is obsolete.");
    if (scenario === "closed")
      expect(report).toHaveBeenCalledWith("Skipped CI run 12. Run or PR changed.");
    if (recover === true)
      expect(report).toHaveBeenCalledWith(
        "Stranded CI run 12, retry includes earlier failures: 124, 125.",
      );
  });

  it.each([
    ["finished sibling", true],
    ["pending run", true],
    ["pending run with a running sibling", false],
    ["scheduled", true],
    ["expired share observation", true],
    ["share exhausted", false],
    ["hosted sibling started on reread", false],
    ["picked up on reread", false],
    ["different label", false],
    ["ordinary workflow", false],
    ["push", false],
    ["only a newer shard still waiting", false],
    ["under five minutes", false],
  ])(
    "recovers only stalled mutation shards with no active siblings — %s",
    async (scenario, retry) => {
      const f = fixture();
      Object.assign(f.run, {
        event:
          scenario === "scheduled"
            ? "schedule"
            : scenario === "push"
              ? "push"
              : "workflow_dispatch",
        workflow_id: 322140533,
        path:
          scenario === "ordinary workflow"
            ? ".github/workflows/ci.yml"
            : ".github/workflows/mutation.yml",
      });
      f.job.name = "mutation-db / mutation (2) / shard";
      if (scenario.startsWith("pending run")) {
        f.run.status = "pending";
        f.options.request = async (path, options) => {
          const reply = await f.request(path, options);
          if (!path.includes("/runs?")) return reply;
          const runs = path.includes("status=pending") ? [f.run] : [];
          return { total_count: runs.length, workflow_runs: runs };
        };
      }
      if (scenario !== "different label") f.job.labels[1] = "dt-42-12-1-mutation-db-2";
      if (scenario === "under five minutes") f.job.started_at = date(4);
      const active =
        scenario === "hosted sibling started on reread" ||
        scenario === "pending run with a running sibling";
      sibling(
        f,
        {
          labels: ["ubuntu-latest"],
          status: active ? "in_progress" : "completed",
          conclusion: active ? null : "success",
          runner_id: 9,
        },
        active ? 1 : 0,
      );
      if (scenario === "picked up on reread") replyJobs(f, [{ ...f.job, runner_id: 11 }], 1);
      if (scenario === "only a newer shard still waiting")
        replyJobs(f, [{ ...f.job, id: 125, started_at: date(1) }], 1);
      const reports = [];
      await health.healthCommand("recover-mutation", f.options, {
        report: (line) => reports.push(line),
        refreshCapacity: async () => ({
          live: true,
          read: () => ({
            ...f.options.capacity,
            serverRunning: 3,
            mutationAtLimit: ["share exhausted", "expired share observation"].includes(scenario),
            observedAt: scenario === "expired share observation" ? now - 300_000 : now,
          }),
        }),
      });
      expect(f.calls[0][0]).toContain("/workflows/mutation.yml/runs?");
      if (scenario === "pending run with a running sibling")
        expect(f.calls.some(([url]) => url.includes("/runs/12/attempts/1/jobs?"))).toBe(true);
      expect(f.calls.filter(([, o]) => o.method).map(([url]) => url)).toEqual(
        retry
          ? [
              "/repos/fixture/waitron/actions/runs/12/force-cancel",
              "/repos/fixture/waitron/actions/runs/12/rerun-failed-jobs",
            ]
          : [],
      );
      if (scenario === "share exhausted") expect(reports.join(" ")).not.toContain("SERVER STUCK");
    },
  );

  it.each(["free", "zero", "stale", "future", "text-running", "missing", "invalid", "full"])(
    "checks a stalled queue without writes when capacity is %s",
    async (state) => {
      const f = fixture(),
        reports = [];
      f.options.capacity =
        state === "missing"
          ? undefined
          : state === "invalid"
            ? () => {
                throw new SyntaxError("bad capacity");
              }
            : {
                observedAt:
                  state === "stale" ? now - 300_000 : state === "future" ? now + 2000 : now,
                slots: state === "zero" ? 0 : 6,
                serverRunning: state === "free" ? 5 : state === "text-running" ? "6" : 6,
              };
      const check = health.healthCommand("check", f.options, {
        report: (line) => reports.push(line),
      });
      if (state === "full") {
        await check;
        expect(reports.join("\n")).toMatch(/Server runner pool is full.*12/);
      } else await expect(check).rejects.toThrow(/SERVER STUCK.*12/);
      if (state === "free")
        expect(reports).toContain(
          "Queue check capacity: 5/6 server slots occupied; observation age 0 ms.",
        );
      if (["missing", "invalid", "text-running"].includes(state))
        expect(reports).toContain("Queue check capacity unavailable.");
      expect(f.calls.every(([, options]) => !options.method)).toBe(true);
    },
  );

  it.each([
    ["13 runners already busy", {}, {}, true],
    ["older publisher with 13 runners busy", {}, { serverOccupancyObservedAt: undefined }, true],
    [
      "13 running jobs on 12 distinct runners",
      { runner_id: 211 },
      { serverRunning: 12, serverOccupied: 12 },
      false,
    ],
    ["one job completed before its read", { status: "completed" }, {}, false],
    [
      "only one runner started after the controller counted 11 of 13",
      { started_at: "2026-12-04T11:40:00Z" },
      {},
      false,
    ],
    [
      "all 13 jobs started before the controller counted 11",
      {},
      { serverOccupancyObservedAt: Date.parse("2026-12-04T11:42:00Z") },
      false,
    ],
    [
      "only the fallback snapshot reports 12 slots",
      { status: "completed" },
      { slots: 12 },
      false,
      true,
    ],
    [
      "one job starts in the scan's first second",
      { started_at: "2026-12-04T11:42:17Z" },
      {},
      false,
    ],
    [
      "a newer controller reading still shows room",
      {},
      { serverOccupancyObservedAt: Date.parse("2026-12-04T11:42:18Z") },
      false,
    ],
  ])("checks the queue with %s", async (_case, lastJob, capacityFields, full, fallback) => {
    const f = fixture(),
      calls = [];
    f.job.started_at = "2026-12-04T11:36:36Z";
    const earlierRun = { ...f.run, id: 13, event: "pull_request" };
    const runningJobs = Array.from({ length: 13 }, (_, index) => ({
      ...f.job,
      id: 200 + index,
      run_id: earlierRun.id,
      labels: ["self-hosted", `dt-42-13-1-server-${index + 1}`],
      status: "in_progress",
      runner_id: 200 + index,
      started_at: index < 11 ? "2026-12-04T11:40:00Z" : "2026-12-04T11:41:53Z",
      ...(index === 12 ? lastJob : {}),
    }));
    const capacity = {
      observedAt: Date.parse("2026-12-04T11:40:44.497Z"),
      slots: 13,
      serverRunning: 11,
      serverWaiting: 26,
      serverOccupied: 11,
      serverPromised: 0,
      serverOccupancyObservedAt: Date.parse("2026-12-04T11:41:14.348Z"),
      ...capacityFields,
    };
    const request = async (path, options = {}) => {
      calls.push([path, options]);
      if (path.endsWith("/variables/DISPOSABLE_TESTS_CAPACITY")) {
        if (fallback) throw new Error("capacity read refused");
        return { value: JSON.stringify(capacity) };
      }
      if (path.includes("status=in_progress"))
        return { total_count: 2, workflow_runs: [earlierRun, f.run] };
      if (path.includes("/runs/13/attempts/1/jobs?"))
        return { total_count: runningJobs.length, jobs: runningJobs };
      return f.request(path, options);
    };
    const directory = mkdtempSync(tmpdir() + "/health-queue-check-");
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-04T11:42:17.325Z"));
    try {
      const summary = directory + "/summary";
      const check = health.main(
        "check",
        {
          GITHUB_REPOSITORY: f.options.repository,
          GITHUB_REPOSITORY_ID: String(f.options.repositoryId),
          CAPACITY_READ_TOKEN: "capacity-token",
          CAPACITY: JSON.stringify(capacity),
          GITHUB_STEP_SUMMARY: summary,
        },
        request,
      );
      if (full) {
        await check;
        expect(readFileSync(summary, "utf8")).toMatch(/pool is full.*13.*11:42:17.*12.*waiting/i);
      } else {
        await check;
        const report = readFileSync(summary, "utf8");
        expect(report).toMatch(/Server queue is moving:.*runs 12 are still waiting/);
        expect(report).not.toMatch(/pool is full/);
      }
      expect(calls.every(([, options]) => !options.method)).toBe(true);
    } finally {
      clock.mockRestore();
      rmSync(directory, { recursive: true });
    }
  });

  const pickups = (count, fields = {}) =>
    Array.from({ length: count }, () => ({
      status: "in_progress",
      started_at: "2026-12-04T23:12:00Z",
      created_at: "2026-12-04T23:05:00Z",
      ...fields,
    }));
  const finished = (count, fields = {}) => pickups(count, { status: "completed", ...fields });
  const room = (occupied) => ({ serverRunning: occupied, serverOccupied: occupied });
  it.each([
    [
      "12 of 13 slots occupied while two other runs start jobs",
      [
        ...pickups(8, { created_at: "2026-12-04T23:11:30Z" }),
        ...finished(6, { created_at: "2026-12-04T23:11:30Z" }),
      ],
      { ...room(12), slots: 13 },
      false,
      /18 server jobs.*runs 12 are still waiting;.*1 of 13 slots free/,
      { otherActive: pickups(4) },
    ],
    [
      "the 23:16 incident",
      [...pickups(11), ...finished(10)],
      {},
      false,
      /queue is moving: 21 server jobs.*runs 12, 14 are still waiting;.*1 of 12 slots free/,
      { older: "2026-12-04T23:08:29Z", history: true },
    ],
    [
      "the 21:06 shape",
      [...pickups(10), ...finished(10)],
      {
        ...room(10),
        observedAt: Date.parse("2026-12-04T23:13:05Z"),
        serverOccupancyObservedAt: Date.parse("2026-12-04T23:13:05Z"),
      },
      false,
      /queue is moving: 20 server jobs.*runs 12 are still waiting;.*2 of 12 slots free/,
    ],
    [
      "a reading over five minutes old",
      pickups(11),
      { observedAt: Date.parse("2026-12-04T23:10:00Z") },
      true,
      /SERVER STUCK: runs 12 have/,
      { history: false },
    ],
    [
      "no pickup in the last five minutes",
      pickups(11, { started_at: "2026-12-04T23:10:00Z" }),
      {},
      true,
      /SERVER STUCK: runs 12 have/,
    ],
    [
      "fewer pickups than free slots",
      [...pickups(1), ...pickups(2, { started_at: "2026-12-04T23:10:00Z" })],
      room(3),
      true,
      /SERVER STUCK: runs 12 have/,
    ],
    [
      "exactly enough pickups, including a job with no creation time",
      [...pickups(10), ...pickups(1, { created_at: undefined })],
      room(1),
      false,
      /queue is moving: 11 server jobs.*runs 12 are still waiting;.*11 of 12 slots free/,
    ],
    [
      "two waiting runs while other jobs start",
      [...pickups(10), ...pickups(1, { created_at: "2026-12-04T23:04:30Z" })],
      {},
      false,
      /queue is moving: 11 server jobs.*runs 12, 14 are still waiting/,
      { older: "2026-12-04T23:04:00Z" },
    ],
    [
      "a later-created job picked up in a completed run",
      pickups(11),
      {},
      false,
      /queue is moving: 12 server jobs.*runs 12 are still waiting/,
      { completed: finished(1, { created_at: "2026-12-04T23:11:30Z" }) },
    ],
    [
      "pickups in a completed run making up the free slots",
      pickups(5),
      room(3),
      false,
      /queue is moving: 9 server jobs.*runs 12 are still waiting;.*9 of 12 slots free/,
      { completed: finished(4) },
    ],
    [
      "a running run listed again as completed",
      pickups(5),
      room(3),
      true,
      /SERVER STUCK: runs 12 have/,
      { completedId: 13 },
    ],
    [
      "a completed run's job started over five minutes before the scan",
      pickups(5),
      room(3),
      true,
      /SERVER STUCK: runs 12 have/,
      { completed: [...finished(3), ...finished(1, { started_at: "2026-12-04T23:11:00Z" })] },
    ],
    [
      "completed pickups near the window's edge while the clock moves on",
      pickups(5),
      room(3),
      false,
      /queue is moving: 9 server jobs.*runs 12 are still waiting;.*9 of 12 slots free/,
      { completed: finished(4, { started_at: "2026-12-04T23:11:20Z" }), advance: 10_000 },
    ],
    [
      "every waiting run with a pickup of its own",
      pickups(11),
      {},
      false,
      /Recent server pickup in waiting runs 12\./,
      { own: true, history: false },
    ],
    [
      "a held pool with one job running and no recent start",
      pickups(1, { started_at: "2026-12-04T23:10:00Z" }),
      { slots: 0, serverSlots: 12, ...room(1) },
      true,
      /SERVER STUCK: runs 12 have.*Controller occupancy: 1 occupied, 0 promised/,
      { history: true },
    ],
    [
      "a held pool whose free slot recent starts cover",
      pickups(11),
      { slots: 0, serverSlots: 12 },
      false,
      /Queue check capacity: 11\/12 server slots occupied; observation age \d+ ms; no slots offered to new work\.[\s\S]*queue is moving: 11 server jobs.*runs 12 are still waiting;.*1 of 12 slots free/,
      { history: true },
    ],
    [
      "completed runs that cannot be read",
      pickups(11),
      {},
      true,
      /SERVER STUCK: runs 12 have/,
      { history: "fails" },
    ],
    [
      "an unreadable job inventory",
      pickups(11),
      {},
      false,
      /queue is moving: 11 server jobs.*runs 12 are still waiting;.*1 of 12 slots free/,
      { unreadable: true, history: true },
    ],
    [
      "a short queued workflow list",
      pickups(11),
      {},
      false,
      /queue is moving: 11 server jobs.*runs 12 are still waiting;.*1 of 12 slots free[\s\S]*Queued workflow inventory was short/,
      { short: true, history: true },
    ],
    [
      "one start covering the free slot while the queued list is a row short",
      pickups(1),
      {},
      false,
      /queue is moving: 1 server jobs.*runs 12 are still waiting;.*1 of 12 slots free/,
      { short: true, history: true },
    ],
    [
      "an unreadable job inventory and no recent start",
      pickups(11, { started_at: "2026-12-04T23:10:00Z" }),
      {},
      true,
      /SERVER STUCK: runs 12 have.*Unreadable job inventory for run IDs 16\./,
      { unreadable: true, history: true },
    ],
    [
      "a short queued workflow list and no recent start",
      pickups(11, { started_at: "2026-12-04T23:10:00Z" }),
      {},
      true,
      /SERVER STUCK: runs 12 have/,
      { short: true, history: true },
    ],
    [
      "a recent start on a job with no runner",
      [...pickups(8), ...pickups(1, { status: "queued", runner_id: 0 })],
      room(3),
      true,
      /SERVER STUCK: runs 12 have/,
    ],
    [
      "a pickup dated after the scan",
      [...pickups(8), ...pickups(1, { started_at: "2026-12-04T23:17:00Z" })],
      room(3),
      true,
      /SERVER STUCK: runs 12 have/,
    ],
  ])(
    "checks a moving queue with %s",
    async (_case, recent, capacityFields, stuck, outcome, extra = {}) => {
      const f = fixture(),
        calls = [];
      f.job.started_at = "2026-12-04T23:10:56Z";
      const earlierRun = { ...f.run, id: 13, event: "pull_request" };
      const olderRun = { ...f.run, id: 14 };
      const unreadableRun = { ...f.run, id: 16 };
      const completedRun = {
        ...f.run,
        id: extra.completedId ?? 15,
        status: "completed",
        updated_at: "2026-12-04T23:14:00Z",
      };
      const olderJob = {
        ...f.job,
        id: 300,
        run_id: 14,
        labels: ["self-hosted", "dt-42-14-1-lint-1"],
        started_at: extra.older,
      };
      const jobsIn = (runId, rows, firstId) =>
        rows.map((fields, index) => ({
          ...f.job,
          id: firstId + index,
          run_id: runId,
          labels: ["self-hosted", `dt-42-${runId}-1-server-${index + 1}`],
          runner_id: firstId + index,
          ...fields,
        }));
      const runningJobs = jobsIn(13, recent, 200);
      const completedJobs = jobsIn(15, extra.completed ?? [], 400);
      const otherRunningJobs = jobsIn(17, extra.otherActive ?? [], 600);
      const activeRuns = [
        earlierRun,
        f.run,
        ...(extra.otherActive ? [{ ...f.run, id: 17 }] : []),
        ...(extra.older ? [olderRun] : []),
        ...(extra.unreadable ? [unreadableRun] : []),
      ];
      const capacity = {
        observedAt: Date.parse("2026-12-04T23:15:28Z"),
        slots: 12,
        serverRunning: 11,
        serverWaiting: 44,
        serverOccupied: 11,
        serverPromised: 0,
        serverOccupancyObservedAt: Date.parse("2026-12-04T23:15:28Z"),
        ...capacityFields,
      };
      const listed = extra.completed || extra.completedId ? [completedRun] : [];
      const scanAt = Date.parse("2026-12-04T23:16:17Z");
      const request = async (path, options = {}) => {
        calls.push([path, options]);
        if (path.endsWith("/variables/DISPOSABLE_TESTS_CAPACITY")) {
          if (extra.advance) clock.mockReturnValue(scanAt + extra.advance);
          return { value: JSON.stringify(capacity) };
        }
        if (path.includes("status=in_progress"))
          return { total_count: activeRuns.length, workflow_runs: activeRuns };
        if (path.includes("status=completed")) {
          if (extra.history === "fails") throw new Error("completed runs refused");
          return { total_count: listed.length, workflow_runs: listed };
        }
        if (extra.own && path.includes("/runs/12/attempts/1/jobs?"))
          return { total_count: 2, jobs: [{ ...f.job }, ...jobsIn(12, pickups(1), 500)] };
        if (extra.short && path.includes("status=queued"))
          return { total_count: 1, workflow_runs: [] };
        if (path.includes("/runs/13/attempts/1/jobs?"))
          return { total_count: runningJobs.length, jobs: runningJobs };
        if (path.includes("/runs/14/attempts/1/jobs?")) return { total_count: 1, jobs: [olderJob] };
        if (path.includes("/runs/15/attempts/1/jobs?"))
          return { total_count: completedJobs.length, jobs: completedJobs };
        if (path.includes("/runs/17/attempts/1/jobs?"))
          return { total_count: otherRunningJobs.length, jobs: otherRunningJobs };
        if (path.includes("/runs/16/attempts/1/jobs?"))
          return health.githubRequest(path, options, () => {
            throw Object.assign(new Error("Bad Gateway"), { stderr: "gh: Bad Gateway (HTTP 502)" });
          });
        return f.request(path, options);
      };
      const directory = mkdtempSync(tmpdir() + "/health-moving-queue-");
      const clock = vi.spyOn(Date, "now").mockReturnValue(scanAt);
      try {
        const summary = directory + "/summary";
        const check = health.main(
          "check",
          {
            GITHUB_REPOSITORY: f.options.repository,
            GITHUB_REPOSITORY_ID: String(f.options.repositoryId),
            CAPACITY_READ_TOKEN: "capacity-token",
            CAPACITY: JSON.stringify(capacity),
            GITHUB_STEP_SUMMARY: summary,
          },
          request,
        );
        if (stuck) await expect(check).rejects.toThrow(outcome);
        else {
          await check;
          expect(readFileSync(summary, "utf8")).toMatch(outcome);
        }
        if (extra.history !== undefined)
          expect(calls.some(([path]) => path.includes("status=completed"))).toBe(
            extra.history !== false,
          );
        expect(calls.every(([, options]) => !options.method)).toBe(true);
      } finally {
        clock.mockRestore();
        rmSync(directory, { recursive: true });
      }
    },
  );

  const breakout = {
    serverOccupied: 9,
    serverPromised: 2,
    serverOccupancyObservedAt: now - 13_000,
  };
  const printed = "Controller occupancy: 9 occupied, 2 promised; read 2026-11-08T16:59:47.000Z.";
  const unavailable = "Controller occupancy breakdown unavailable.";
  it.each([
    ["fresh observation", now - 15_000, breakout, printed],
    ["old observation", now - 300_000, breakout, printed],
    ["older publisher", now, {}, unavailable],
    ["negative count", now, { ...breakout, serverOccupied: -1 }, unavailable],
    ["invalid timestamp", now, { ...breakout, serverOccupancyObservedAt: -1 }, unavailable],
  ])(
    "includes the controller's capacity breakdown in the queue alert and summary for %s",
    async (_case, observedAt, controller, detail) => {
      const f = fixture(),
        reports = [];
      const capacity = {
        slots: 12,
        serverRunning: 11,
        serverWaiting: 13,
        observedAt,
        ...controller,
      };
      await expect(
        health.healthCommand("check", f.options, {
          report: (line) => reports.push(line),
          refreshCapacity: async () => ({ read: () => capacity, live: true }),
        }),
      ).rejects.toThrow(
        `SERVER STUCK: runs 12 have jobs waiting at least five minutes for a server runner. ${detail}`,
      );
      expect(reports.at(-1)).toBe(detail);
    },
  );

  function threeWaitingRuns() {
    const f = fixture(),
      calls = [];
    const ids = [12, 14, 15];
    const request = f.options.request;
    f.options.request = (path, options = {}) => {
      calls.push([path, options]);
      if (path.includes("/runs?") && !path.includes("/actions/runs?"))
        return {
          total_count: path.includes("status=in_progress") ? ids.length : 0,
          workflow_runs: path.includes("status=in_progress")
            ? ids.map((id) => ({ ...f.run, id }))
            : [],
        };
      const own = /\/runs\/(1[45])\/attempts\/1\/jobs\?/.exec(path);
      if (own) {
        const runId = Number(own[1]);
        return {
          total_count: 1,
          jobs: [
            {
              ...f.job,
              id: runId * 10,
              run_id: runId,
              labels: ["self-hosted", `dt-42-${runId}-1-lint-1`],
            },
          ],
        };
      }
      return request(path, options);
    };
    return { f, calls };
  }
  const stuckThree = /SERVER STUCK: runs 12, 14, 15 have jobs waiting/;
  it.each([
    [
      "while every usable slot runs a job",
      { serverSlots: 12, serverRunning: 12, serverOccupied: 12 },
      "12/12 server slots occupied; observation age 20000 ms; no slots offered to new work.",
      "Server runner pool is full. Runs 12, 14, 15 are still waiting.",
    ],
    [
      "while one usable slot runs a job",
      { serverSlots: 12, serverRunning: 1, serverOccupied: 1 },
      "1/12 server slots occupied; observation age 20000 ms; no slots offered to new work.",
      stuckThree,
    ],
    [
      "while one usable slot is only promised",
      { serverSlots: 12, serverRunning: 1, serverOccupied: 0, serverPromised: 1 },
      "1/12 server slots occupied; observation age 20000 ms; no slots offered to new work.",
      stuckThree,
    ],
    [
      "from an older controller while jobs run",
      { serverRunning: 12, serverOccupied: 12 },
      "12/0 server slots occupied; observation age 20000 ms.",
      stuckThree,
    ],
    [
      "from an older controller with nothing running",
      {},
      "0/0 server slots occupied; observation age 20000 ms.",
      stuckThree,
    ],
  ])("reads a fresh reading offering no server slots %s", async (_case, fields, line, outcome) => {
    const { f, calls } = threeWaitingRuns(),
      reports = [];
    const capacity = {
      observedAt: now - 20_000,
      slots: 0,
      serverRunning: 0,
      serverWaiting: 30,
      serverOccupied: 0,
      serverPromised: 0,
      serverOccupancyObservedAt: now - 20_000,
      ...fields,
    };
    const check = health.healthCommand("check", f.options, {
      report: (line) => reports.push(line),
      refreshCapacity: async () => ({ read: () => capacity, live: true }),
    });
    if (outcome instanceof RegExp) await expect(check).rejects.toThrow(outcome);
    else {
      await check;
      expect(reports).toContain(outcome);
    }
    expect(reports).toContain(`Queue check capacity: ${line}`);
    expect(calls.every(([, options]) => !options.method)).toBe(true);
  });

  it("defers the incident's queue alarm while that run is picking up jobs", async () => {
    const f = fixture(),
      reports = [];
    f.options.now = Date.parse("2026-12-04T06:13:02.901Z");
    const observedAt = Date.parse("2026-12-04T06:12:56.144Z");
    f.options.capacity = { observedAt, slots: 12, serverRunning: 10, serverWaiting: 13 };
    f.job.started_at = "2026-12-04T06:02:34Z";
    sibling(f, { status: "in_progress", runner_id: 4, started_at: "2026-12-04T06:12:45Z" });
    await health.healthCommand("check", f.options, { report: (line) => reports.push(line) });
    expect(reports.join("\n")).toMatch(/recent server pickup.*12/i);
    expect(f.calls.every(([, options]) => !options.method)).toBe(true);
  });

  it.each([
    ["no pickup", undefined],
    ["pickup five minutes ago", { status: "in_progress", runner_id: 8, started_at: date(5) }],
    [
      "recent completion of an older pickup",
      { status: "completed", runner_id: 8, started_at: date(6), completed_at: date(1) },
    ],
    [
      "a freshly queued sibling without a runner",
      { status: "queued", runner_id: null, started_at: date(1) },
    ],
    [
      "a sibling start in the future",
      { status: "in_progress", runner_id: 8, started_at: date(-1) },
    ],
  ])("alarms when the pool has room and the waiting run has %s", async (_activity, fields) => {
    const f = fixture();
    f.options.capacity = { observedAt: now, slots: 12, serverRunning: 10 };
    if (fields) sibling(f, fields);
    await expect(health.healthCommand("check", f.options, { report: () => {} })).rejects.toThrow(
      /SERVER STUCK: runs 12 have jobs waiting/,
    );
  });

  it("clears the queue alarm when the waiting job itself has an assigned runner", async () => {
    const f = fixture(),
      reports = [];
    f.options.capacity = { observedAt: now, slots: 12, serverRunning: 10 };
    f.job.runner_id = 7;
    await health.healthCommand("check", f.options, { report: (line) => reports.push(line) });
    expect(reports.join("\n")).toContain("No stalled server queue needs attention.");
  });

  it("alarms only for the waiting run with no recent server pickup", async () => {
    const f = fixture(),
      reports = [];
    f.options.capacity = { observedAt: now - 60_000, slots: 12, serverRunning: 10 };
    const noPickup = {
      ...f.job,
      id: 125,
      run_id: 13,
      labels: ["self-hosted", "dt-42-13-1-lint-1"],
    };
    f.options.request = (path, options) => {
      if (path.includes("status=in_progress"))
        return { total_count: 2, workflow_runs: [f.run, { ...f.run, id: 13 }] };
      if (path.includes("/runs/13/attempts/1/jobs?")) return { total_count: 1, jobs: [noPickup] };
      return f.request(path, options);
    };
    sibling(f, {
      status: "completed",
      runner_id: 8,
      started_at: date(0.5),
      completed_at: date(0.25),
    });
    await expect(
      health.healthCommand("check", f.options, { report: (line) => reports.push(line) }),
    ).rejects.toThrow(/SERVER STUCK: runs 13 have jobs waiting/);
    expect(reports.join("\n")).toMatch(/recent server pickup.*12/i);
  });
  it.each([
    ["changes", "success", 7, true],
    ["changes", "failure", 7, false],
    ["bundle-smoke", "success", 7, false],
    ["bundle-smoke", "cancelled", 7, false],
    ["bundle-smoke", "skipped", 7, false],
    ["bundle-smoke", "skipped", 0, true],
    ["bundle-smoke", "cancelled", 0, true],
  ])(
    "completed %s with %s and runner %i allows a move: %s",
    async (name, conclusion, runner_id, move) => {
      const f = fixture();
      sibling(f, { name, conclusion, status: "completed", runner_id });
      expect((await health.recoverServer(f.options)).retried).toEqual(move ? [12] : []);
      expect(f.calls.some(([, options]) => options.method)).toBe(move);
      expect(f.calls.filter(([path]) => path.includes("/runs?")).map(([path]) => path)).not.toEqual(
        [],
      );
      expect(f.calls.every(([path]) => !path.includes("created="))).toBe(true);
    },
  );
  it("never moves a later attempt again", async () => {
    const f = fixture();
    f.run.run_attempt = 2;
    f.job.run_attempt = 2;
    f.job.labels = ["self-hosted", "dt-42-12-2-lint-1"];
    const request = f.options.request;
    f.options.request = (path, options) =>
      request(path.replace("/attempts/2/", "/attempts/1/"), options);
    expect(await health.recoverServer(f.options)).toEqual({ retried: [], preserved: [12] });
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });
  it.each(["server", "hosted", "finished"])(
    "checks a %s sibling in the final inventory",
    async (pool) => {
      const f = fixture();
      sibling(
        f,
        {
          labels: pool === "hosted" ? ["ubuntu-latest"] : f.job.labels,
          status: pool === "finished" ? "completed" : "in_progress",
          runner_id: pool === "hosted" ? 0 : 7,
          completed_at: date(10),
        },
        2,
      );
      expect((await health.recoverServer(f.options)).retried).toEqual([]);
    },
  );
  it.each(["run_id", "run_attempt", "head_sha"])(
    "rejects a foreign %s at the final read",
    async (field) => {
      const f = fixture();
      replyJobs(f, [{ ...f.job, [field]: field === "head_sha" ? "b".repeat(40) : 99 }], 2);
      await expect(health.recoverServer(f.options)).rejects.toThrow(/Foreign.*inventory/);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );
  it.each([false, true])(
    "requires all final inventory pages when the last page is empty: %s",
    async (empty) => {
      const f = fixture();
      const jobs = Array.from({ length: 31 }, (_, i) => ({
        ...f.job,
        id: 1000 + i,
        labels: ["ubuntu-latest"],
        status: i === 30 ? "in_progress" : "completed",
        conclusion: i === 30 ? null : "skipped",
        runner_id: i === 30 ? 7 : 0,
      }));
      replyJobs(
        f,
        (path) => ({
          total_count: 31,
          jobs: path.endsWith("page=1") ? jobs.slice(0, 30) : empty ? [] : jobs.slice(30),
        }),
        2,
      );
      if (empty) await expect(health.recoverServer(f.options)).rejects.toThrow(/Incomplete.*empty/);
      else expect((await health.recoverServer(f.options)).retried).toEqual([]);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );
  it("preserves an assigned sibling found by a fresh final inventory", async () => {
    const f = fixture(),
      pages = [];
    replyJobs(
      f,
      (path) => {
        pages.push(Number(new URL("https://fixture.test" + path).searchParams.get("page")));
        return {
          total_count: 2,
          jobs:
            pages.length === 1
              ? [f.job]
              : pages.length === 2
                ? []
                : [f.job, { ...f.job, id: 124, runner_id: 7, status: "in_progress" }],
        };
      },
      3,
    );
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(pages).toEqual([1, 2, 1]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });
  it("keeps an unstarted job's creation time when selecting a cancelled retry", async () => {
    const f = fixture();
    Object.assign(f.run, { status: "completed", conclusion: "cancelled" });
    Object.assign(f.job, {
      status: "completed",
      conclusion: "cancelled",
      started_at: null,
      created_at: date(6),
      completed_at: date(0.5),
    });
    expect((await health.serverRoute({ ...f.options, runId: 12, attempt: 2 })).route).toBe(
      "hosted",
    );
  });
  it("reports the run kept for a hosted sibling", async () => {
    const f = fixture(),
      reports = [];
    sibling(f, { labels: ["ubuntu-latest"], status: "in_progress", runner_id: 7 });
    await health.healthCommand("recover", f.options, {
      report: (message) => reports.push(message),
    });
    expect(reports).toEqual([
      "Preserved runs 12 because work has started or completed, or this is already a retry.",
    ]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });
  it("preserves twenty runs without rescanning the whole queue for each", async () => {
    const f = fixture(),
      runs = Array.from({ length: 20 }, (_, i) => ({ ...f.run, id: 12 + i }));
    let reads = 0;
    f.options.request = async (path, options) => {
      if (!options?.method) reads++;
      if (path.includes("/workflows/ci.yml/runs?status=in_progress"))
        return { total_count: runs.length, workflow_runs: runs };
      const run = runs.find(
        (run) => path.includes(`/runs/${run.id}/`) || path.endsWith(`/runs/${run.id}`),
      );
      if (run && path.includes("/jobs?"))
        return {
          total_count: 2,
          jobs: [
            {
              ...f.job,
              id: run.id * 10,
              run_id: run.id,
              labels: ["self-hosted", `dt-42-${run.id}-1-lint-1`],
            },
            {
              ...f.job,
              id: run.id * 10 + 1,
              run_id: run.id,
              name: "bundle-smoke",
              labels: ["ubuntu-latest"],
              status: "completed",
              conclusion: "success",
              runner_id: 7,
            },
          ],
        };
      return run ?? f.request(path, options);
    };
    expect(await health.recoverServer(f.options)).toEqual({
      retried: [],
      preserved: runs.map((run) => run.id),
    });
    expect(reads).toBeLessThan(100);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });
  it("recovers a younger drained run while the oldest has a hosted sibling", async () => {
    const f = fixture();
    sibling(f, { labels: ["ubuntu-latest"], status: "in_progress", runner_id: 7 });
    const request = f.options.request,
      younger = { ...f.run, id: 13, created_at: date(5.5), run_started_at: date(5.5) };
    f.options.request = async (path, options) => {
      if (path.includes("/workflows/ci.yml/runs?status=in_progress"))
        return { total_count: 2, workflow_runs: [f.run, younger] };
      if (path.includes("/runs/13/attempts/1/jobs?"))
        return {
          total_count: 1,
          jobs: [{ ...f.job, id: 125, run_id: 13, labels: ["self-hosted", "dt-42-13-1-lint-1"] }],
        };
      if (path.endsWith("/runs/13")) return { ...younger };
      if (path.endsWith("/runs/13/force-cancel")) {
        younger.status = "completed";
        younger.conclusion = "cancelled";
        return null;
      }
      if (path.endsWith("/runs/13/rerun")) return null;
      return request(path, options);
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([13]);
  });
  it.each(["in_progress", "queued"])(
    "preserves a hosted sibling with an assigned runner while it is %s",
    async (status) => {
      const f = fixture();
      sibling(f, { name: "bundle-smoke", labels: ["ubuntu-latest"], status, runner_id: 7 });
      expect((await health.recoverServer(f.options)).retried).toEqual([]);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );
  it.each(["server-queue-watchdog", "server-queue-watchdog-copy"])(
    "exempts only the exact recovery control job: %s",
    async (name) => {
      const f = fixture();
      sibling(f, { name, labels: ["ubuntu-latest"], status: "in_progress", runner_id: 7 });
      expect((await health.recoverServer(f.options)).retried).toEqual(
        name === "server-queue-watchdog" ? [12] : [],
      );
    },
  );
  it("preserves a hosted assignment appearing in the final cancellation inventory", async () => {
    const f = fixture();
    sibling(f, { labels: ["ubuntu-latest"], status: "queued", runner_id: 9 }, 2);
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });
  it.each([date(1), undefined])(
    "does not date an unstarted job from an old workflow when created_at is %s",
    async (created_at) => {
      const f = fixture();
      Object.assign(f.job, { started_at: null, created_at });
      expect((await health.recoverServer(f.options)).retried).toEqual([]);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );
  it("recovers an unstarted job whose own creation was more than five minutes ago", async () => {
    const f = fixture();
    Object.assign(f.job, { started_at: null, created_at: date(6) });
    expect((await health.recoverServer(f.options)).retried).toEqual([12]);
  });
  it.each(["started_at", "completed_at"])(
    "preserves queued work after recent server %s activity",
    async (field) => {
      const f = fixture(),
        request = f.request;
      const finished = {
        ...f.job,
        id: 124,
        status: "completed",
        conclusion: "success",
        runner_id: 7,
        started_at: date(7),
        completed_at: null,
        [field]: date(0.5),
      };
      f.options.request = async (path, options) =>
        path.includes("/jobs?")
          ? { total_count: 2, jobs: [f.job, finished] }
          : request(path, options);
      expect((await health.recoverServer(f.options)).retried).toEqual([]);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
      finished[field] = date(5.1);
      expect((await health.serverHealth(f.options)).stuck.map((run) => run.id)).toEqual([12]);
    },
  );
  it("writes the real workflow output and summary files", async () => {
    const directory = mkdtempSync(tmpdir() + "/health-output-");
    try {
      const f = fixture();
      f.job.started_at = new Date(Date.now() - 360_000).toISOString();
      await health.main(
        "route",
        {
          GITHUB_REPOSITORY: "fixture/waitron",
          GITHUB_REPOSITORY_ID: "42",
          GITHUB_RUN_ID: "13",
          GITHUB_RUN_ATTEMPT: "1",
          GITHUB_OUTPUT: directory + "/output",
          GITHUB_STEP_SUMMARY: directory + "/summary",
        },
        f.request,
      );
      expect(readFileSync(directory + "/output", "utf8")).toBe("server_route=hosted\n");
      expect(readFileSync(directory + "/summary", "utf8")).toContain("five minutes");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each(["fresh", "missing", "empty", "refused", "malformed"])(
    "chooses with fresh capacity or the retained snapshot: %s",
    async (mode) => {
      const directory = mkdtempSync(tmpdir() + "/capacity-read-");
      const logged = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        const f = fixture();
        f.job.status = "in_progress";
        f.job.runner_id = 7;
        const env = {
          GITHUB_REPOSITORY: "fixture/waitron",
          GITHUB_REPOSITORY_ID: "42",
          GITHUB_RUN_ID: "13",
          GITHUB_RUN_ATTEMPT: "1",
          GITHUB_OUTPUT: directory + "/output",
          GITHUB_STEP_SUMMARY: directory + "/summary",
          CAPACITY: JSON.stringify({
            observedAt: now,
            slots: 6,
            serverRunning: 6,
            serverWaiting: 50,
          }),
          ...(mode === "missing"
            ? {}
            : { CAPACITY_READ_TOKEN: mode === "empty" ? "" : "capacity-only" }),
        };
        const reads = [];
        await health.main("route", env, async (path, options = {}) => {
          if (path === "/repos/fixture/waitron/actions/variables/DISPOSABLE_TESTS_CAPACITY") {
            reads.push(options);
            if (mode === "refused") throw new Error("HTTP 403");
            return {
              name: "DISPOSABLE_TESTS_CAPACITY",
              value:
                mode === "malformed"
                  ? '{"slots":6}'
                  : JSON.stringify({
                      observedAt: now,
                      slots: 6,
                      serverRunning: 0,
                      serverWaiting: 0,
                    }),
            };
          }
          expect(options).not.toHaveProperty("token");
          return f.request(path, options);
        });
        expect(reads).toEqual(
          ["missing", "empty"].includes(mode) ? [] : [{ token: "capacity-only" }],
        );
        expect(readFileSync(directory + "/output", "utf8")).toBe(
          `server_route=${mode === "fresh" ? "server" : "hosted"}\n`,
        );
        const source =
          mode === "fresh"
            ? "fresh"
            : ["missing", "empty"].includes(mode)
              ? "snapshot (no read token)"
              : "snapshot (fresh read failed)";
        expect(readFileSync(directory + "/summary", "utf8")).toContain(
          `CI capacity source: ${source}`,
        );
        expect(logged).toHaveBeenCalledWith(`CI capacity source: ${source}`);
      } finally {
        logged.mockRestore();
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it.each(["check", "route", "check with old waiting work"])(
    "reports the source only when capacity is consulted: %s",
    async (mode) => {
      const command = mode === "route" ? "route" : "check";
      const waiting = mode === "check with old waiting work";
      const clock = vi.spyOn(Date, "now").mockReturnValue(now);
      const directory = mkdtempSync(tmpdir() + "/unused-capacity-");
      try {
        const f = fixture();
        if (!waiting) f.job.runner_id = 8;
        let reads = 0;
        await health.main(
          command,
          {
            GITHUB_REPOSITORY: "fixture/waitron",
            GITHUB_REPOSITORY_ID: "42",
            GITHUB_RUN_ID: "13",
            GITHUB_RUN_ATTEMPT: "1",
            CAPACITY_READ_TOKEN: "capacity-only",
            GITHUB_OUTPUT: directory + "/output",
            GITHUB_STEP_SUMMARY: directory + "/summary",
          },
          async (path, options) => {
            if (path.endsWith("/actions/variables/DISPOSABLE_TESTS_CAPACITY")) {
              reads++;
              return {
                value: JSON.stringify({
                  observedAt: now - 13_000,
                  slots: 2,
                  serverRunning: 2,
                  serverWaiting: 0,
                }),
              };
            }
            if (command === "route") throw new Error("HTTP 404");
            return f.request(path, options);
          },
        );
        expect(reads).toBe(command === "route" || waiting ? 1 : 0);
        const summary = readFileSync(directory + "/summary", "utf8");
        if (waiting)
          expect(summary).toContain(
            "CI capacity source: fresh\nQueue check capacity: 2/2 server slots occupied; observation age 13000 ms.",
          );
        else {
          expect(summary).not.toContain("CI capacity source:");
          expect(summary).toContain(
            command === "route" ? "CI route: hosted" : "No stalled server queue",
          );
        }
      } finally {
        clock.mockRestore();
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it("limits a capacity credential to the explicit child request and keeps its inherited environment", () => {
    const calls = [];
    const execute = (...args) => (calls.push(args), '{"value":"{}"}');
    const originalToken = process.env.GH_TOKEN;
    health.githubRequest(
      "/repos/o/r/actions/variables/DISPOSABLE_TESTS_CAPACITY",
      { token: "capacity-only" },
      execute,
    );
    health.githubRequest("/repos/o/r/actions/runs", undefined, execute);
    expect(calls[0][2].env?.GH_TOKEN === "capacity-only").toBe(true);
    expect(calls[0][2].env?.PATH === process.env.PATH).toBe(true);
    expect(
      Object.entries(process.env).every(
        ([key, value]) => key === "GH_TOKEN" || calls[0][2].env?.[key] === value,
      ),
    ).toBe(true);
    expect("env" in calls[1][2]).toBe(false);
    expect(process.env.GH_TOKEN === originalToken).toBe(true);
  });

  it("sends bounded GitHub requests with structured dispatch inputs", () => {
    const calls = [],
      execute = (...args) => (calls.push(args), "");
    expect(
      health.githubRequest(
        "/repos/o/r/dispatches",
        { method: "POST", body: { ref: "main" } },
        execute,
      ),
    ).toBeNull();
    expect(calls).toEqual([
      [
        "gh",
        ["api", "/repos/o/r/dispatches", "--method", "POST", "--input", "-"],
        { encoding: "utf8", timeout: 15000, maxBuffer: 2 * 1024 * 1024, input: '{"ref":"main"}' },
      ],
    ]);
    expect(health.githubRequest("/repos/o/r", undefined, () => '{"id":42}')).toEqual({ id: 42 });
  }, 20_000);

  it.each([
    [
      "HTTP 502",
      Object.assign(new Error("gh: Bad Gateway (HTTP 502)"), {
        stderr: "gh: Bad Gateway (HTTP 502)",
      }),
    ],
    ["timed out", timedOut],
    ["unexpected end of JSON input", emptyAnswer],
  ])("retries one GitHub read (%s) with the same bounded request", (_cause, failure) => {
    const calls = [],
      times = [];
    const answer = health.githubRequest("/repos/o/r", undefined, (...args) => {
      calls.push(args);
      times.push(performance.now());
      if (calls.length === 1) throw failure;
      return '{"id":42}';
    });
    expect(answer).toEqual({ id: 42 });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(calls[1][2].timeout).toBe(15000);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(1000);
  });

  it.each([
    ["GET", "HTTP 503", 2],
    ["GET", "HTTP 403", 1],
    ["GET", "ETIMEDOUT", 2, timedOut],
    ["GET", "unexpected end of JSON input", 2, emptyAnswer],
    ["GET", "unexpected end of JSON input (HTTP 403)", 1, forbiddenEmptyAnswer],
    ["POST", "HTTP 502", 1],
    ["POST", "ETIMEDOUT", 1, timedOut],
  ])("keeps the final %s %s failure after %i attempts", (method, message, attempts, error) => {
    const failure = error ?? Object.assign(new Error(message), { stderr: message });
    let calls = 0;
    expect(() =>
      health.githubRequest("/repos/o/r", { method }, () => {
        calls++;
        throw failure;
      }),
    ).toThrow(failure);
    expect(calls).toBe(attempts);
  });

  it("fails a health-inventory read on its first 4xx with the original error", () => {
    let calls = 0;
    expect(() =>
      health.githubRequest("/repos/o/r", { healthInventory: true }, () => {
        calls++;
        throw forbiddenEmptyAnswer;
      }),
    ).toThrow(forbiddenEmptyAnswer);
    expect(calls).toBe(1);
  });

  it("does not replay a successful request with invalid JSON", () => {
    let calls = 0;
    expect(() =>
      health.githubRequest("/repos/o/r", undefined, () => {
        calls++;
        return "{";
      }),
    ).toThrow(SyntaxError);
    expect(calls).toBe(1);
  });

  it("uses hosted when the health read fails and never changes shared settings", async () => {
    const outputs = [],
      reports = [];
    await health.healthCommand(
      "route",
      {
        ...fixture().options,
        request: async () => {
          throw new Error("HTTP 503");
        },
      },
      { report: (line) => reports.push(line), output: (line) => outputs.push(line) },
    );
    expect(outputs).toEqual(["server_route=hosted"]);
    expect(reports[0]).toContain("could not be verified; using GitHub");
  });

  it("rejects a changed run identity while waiting for cancellation", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) => {
      const result = await request(path, options);
      if (path.endsWith("/force-cancel")) f.run.run_attempt = 2;
      return result;
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow(/changed during cancellation/);
    expect(f.calls.some(([path]) => path.endsWith("/rerun"))).toBe(false);
  });

  it.each(["id", "run_attempt", "head_sha", "status"])(
    "leaves a run alone when its %s changes before cancellation",
    async (field) => {
      const f = fixture(),
        request = f.request;
      f.options.request = async (path, options) =>
        path.endsWith("/runs/12")
          ? {
              ...f.run,
              [field]:
                field === "status" ? "completed" : field === "head_sha" ? "b".repeat(40) : 99,
            }
          : request(path, options);
      expect((await health.recoverServer(f.options)).retried).toEqual([]);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );

  it("rejects duplicate and foreign job inventories before a cancellation", async () => {
    for (const jobs of [
      [fixture().job, fixture().job],
      [{ ...fixture().job, head_sha: "b".repeat(40) }],
    ]) {
      const f = fixture(),
        request = f.request;
      f.options.request = async (path, options) =>
        path.includes("/jobs?") ? { total_count: jobs.length, jobs } : request(path, options);
      await expect(health.recoverServer(f.options)).rejects.toThrow(/inventory/);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    }
  });

  it("reports a routing refusal and the GitHub output without changing the human switch", async () => {
    const f = fixture(),
      reports = [],
      outputs = [];
    await health.healthCommand("route", f.options, {
      report: (line) => reports.push(line),
      output: (line) => outputs.push(line),
    });
    expect(outputs).toEqual(["server_route=hosted"]);
    expect(reports.join("\n")).toContain("five minutes");
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });

  it("reports recovery and dispatches only an idle probe", async () => {
    const f = fixture(),
      request = f.request,
      reports = [];
    f.options.request = async (path, options) =>
      path.endsWith("/dispatches") ? (f.calls.push([path, options]), null) : request(path, options);
    await health.healthCommand(
      "recover",
      { ...f.options, ref: "main" },
      { report: (line) => reports.push(line) },
    );
    expect(reports.join("\n")).toContain("12");
    expect(f.calls.filter(([path]) => path.endsWith("/dispatches"))).toHaveLength(0);
    const probe = fixture(),
      probeRequest = probe.request;
    probe.job.labels = ["ubuntu-latest"];
    probe.options.request = async (path, options) =>
      path.endsWith("/dispatches")
        ? (probe.calls.push([path, options]), null)
        : probeRequest(path, options);
    await health.healthCommand(
      "probe",
      { ...probe.options, ref: "main" },
      { report: (line) => reports.push(line) },
    );
    expect(probe.calls.at(-1)).toEqual([
      "/repos/fixture/waitron/actions/workflows/ci.yml/dispatches",
      { method: "POST", body: { ref: "main", inputs: { server_probe: true } } },
    ]);
  });
  it("uses GitHub for a new run without first-batch families while an old queue is stuck", async () => {
    const f = fixture();
    expect(await health.serverRoute(f.options)).toMatchObject({ route: "hosted" });
  });

  it("probes an idle server and suppresses another probe while its first job is queued", async () => {
    const f = fixture();
    f.job.labels = ["ubuntu-latest"];
    expect(await health.needsServerProbe(f.options)).toBe(true);
    f.job.labels = ["self-hosted", "dt-42-12-1-server-probe-1"];
    f.job.started_at = date(1);
    expect(await health.needsServerProbe(f.options)).toBe(false);
  });

  it("does not probe within five minutes of completed server traffic", async () => {
    const f = fixture(),
      request = f.request;
    f.job.status = "completed";
    f.job.completed_at = date(4);
    f.job.runner_id = 7;
    f.run.status = "completed";
    f.options.request = async (path, options) =>
      path.includes("/runs?")
        ? {
            total_count: path.includes("status=completed") ? 1 : 0,
            workflow_runs: path.includes("status=completed") ? [f.run] : [],
          }
        : request(path, options);
    expect(await health.needsServerProbe(f.options)).toBe(false);
    f.job.completed_at = date(6);
    expect(await health.needsServerProbe(f.options)).toBe(true);
  });

  it("probes at the next fifteen-minute tick after a two-minute idle probe", async () => {
    const f = fixture(),
      request = f.request;
    f.run.status = "completed";
    Object.assign(f.job, {
      status: "completed",
      runner_id: 7,
      started_at: date(15),
      completed_at: date(13),
      labels: ["self-hosted", "dt-42-12-1-server-probe-1"],
    });
    f.options.request = async (path, options) =>
      path.includes("/runs?")
        ? {
            total_count: path.includes("status=completed") ? 1 : 0,
            workflow_runs: path.includes("status=completed") ? [f.run] : [],
          }
        : request(path, options);
    expect(await health.needsServerProbe(f.options)).toBe(true);
  });

  it("does not treat a short cancelled wait as five minutes when retried later", async () => {
    const f = fixture();
    Object.assign(f.run, { status: "completed", conclusion: "cancelled" });
    Object.assign(f.job, {
      status: "completed",
      conclusion: "cancelled",
      started_at: date(10),
      completed_at: new Date(now - 595_000).toISOString(),
    });
    expect((await health.serverRoute({ ...f.options, runId: 12, attempt: 2 })).route).toBe(
      "server",
    );
  });

  it("does not count an unassigned cancellation or a hosted retry as server traffic", async () => {
    const f = fixture(),
      request = f.request;
    f.run.status = "completed";
    f.job.status = "completed";
    f.job.conclusion = "cancelled";
    f.job.completed_at = date(1);
    f.options.request = async (path, options) =>
      path.includes("/runs?")
        ? {
            total_count: path.includes("status=completed") ? 1 : 0,
            workflow_runs: path.includes("status=completed") ? [f.run] : [],
          }
        : request(path, options);
    expect(await health.needsServerProbe(f.options)).toBe(true);
    f.job.labels = ["ubuntu-latest"];
    f.job.runner_id = 8;
    f.job.conclusion = "success";
    expect(await health.needsServerProbe(f.options)).toBe(true);
  });

  it("recognises completed server traffic while the workflow's hosted summary still runs", async () => {
    const f = fixture();
    f.job.status = "completed";
    f.job.runner_id = 7;
    f.job.completed_at = date(1);
    expect(await health.needsServerProbe(f.options)).toBe(false);
  });

  it("does not retry before cancellation settles", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) =>
      path.endsWith("/force-cancel") ? null : request(path, options);
    let waits = 0;
    f.options.wait = async () => {
      waits++;
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow(/cancellation did not finish/);
    expect(waits).toBe(24);
    expect(f.calls.some(([path]) => path.endsWith("/rerun"))).toBe(false);
  });

  it("does not cancel a job assigned during the final queue read", async () => {
    const f = fixture(),
      request = f.request;
    let reads = 0;
    f.options.request = async (path, options) => {
      if (path.includes("/jobs?") && ++reads === 2) f.job.runner_id = 7;
      return request(path, options);
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
  });

  it.each([false, true])(
    "recovers only the oldest run per invocation when rerun refusal is %s",
    async (refused) => {
      const f = fixture(),
        g = fixture();
      g.run.id = 13;
      f.run.run_started_at = date(7);
      Object.assign(g.job, { id: 124, run_id: 13, labels: ["self-hosted", "dt-42-13-1-lint-1"] });
      const writes = [];
      const request = async (path, options = {}) => {
        const target = path.includes("/runs/13") ? g : f;
        if (path.includes("/runs?")) {
          const runs = [g.run, f.run].filter((run) => path.includes("status=" + run.status));
          return { total_count: runs.length, workflow_runs: runs.map((run) => ({ ...run })) };
        }
        if (options.method) {
          writes.push(path);
          if (path.endsWith("/force-cancel")) {
            target.run.status = "completed";
            target.run.conclusion = "cancelled";
          }
          if (refused && path.endsWith("/12/rerun")) throw new Error("rerun refused");
          return null;
        }
        if (path.includes("/jobs?")) return { total_count: 1, jobs: [{ ...target.job }] };
        return { ...target.run };
      };
      if (refused)
        await expect(health.recoverServer({ ...f.options, request })).rejects.toThrow(
          /rerun refused/,
        );
      else expect((await health.recoverServer({ ...f.options, request })).retried).toEqual([12]);
      expect(writes).not.toContain("/repos/fixture/waitron/actions/runs/13/force-cancel");
      expect((await health.recoverServer({ ...f.options, request })).retried).toEqual([13]);
      expect(writes).toContain("/repos/fixture/waitron/actions/runs/13/rerun");
    },
  );

  it("reads CI workflow inventories without listing unrelated workflows", async () => {
    const f = fixture();
    f.options.request = async (path, options) => {
      if (path.includes("/actions/runs?")) throw new Error("Unrelated workflow inventory");
      return f.request(path, options);
    };
    expect((await health.serverHealth(f.options)).stuck.map((run) => run.id)).toEqual([12]);
  });

  it("ignores unassigned cancellations in an active run when deciding whether to probe", async () => {
    const f = fixture();
    Object.assign(f.job, { status: "completed", conclusion: "cancelled", completed_at: date(1) });
    expect(await health.needsServerProbe(f.options)).toBe(true);
  });

  it("refuses a changed head while cancellation is settling", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) => {
      const result = await request(path, options);
      if (path.endsWith("/force-cancel")) f.run.head_sha = "b".repeat(40);
      return result;
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow(/changed during cancellation/);
    expect(f.calls.some(([path]) => path.endsWith("/rerun"))).toBe(false);
  });

  it("moves a five-minute unassigned queue to a completed cancellation before requesting its retry", async () => {
    const f = fixture();
    const result = await health.recoverServer(f.options);
    expect(result.retried).toEqual([12]);
    expect(
      f.calls.filter(([, options]) => options.method === "POST").map(([path]) => path),
    ).toEqual([
      "/repos/fixture/waitron/actions/runs/12/force-cancel",
      "/repos/fixture/waitron/actions/runs/12/rerun",
    ]);
    expect(f.run.status).toBe("completed");
  });

  it.each(["running", "assigned", "young", "foreign-label", "fork", "hosted"])(
    "leaves a %s job alone",
    async (kind) => {
      const f = fixture();
      if (kind === "running") {
        f.job.status = "in_progress";
        f.job.runner_id = 7;
      }
      if (kind === "assigned") f.job.runner_id = 7;
      if (kind === "young") f.job.started_at = date(4);
      if (kind === "foreign-label") f.job.labels[1] = "dt-99-12-1-lint-1";
      if (kind === "fork") f.run.head_repository.id = 99;
      if (kind === "hosted") f.job.labels = ["ubuntu-latest"];
      expect((await health.recoverServer(f.options)).retried).toEqual([]);
      expect(f.calls.filter(([, options]) => options.method === "POST")).toEqual([]);
    },
  );

  it("keeps the retry hosted after its cancelled server queue has disappeared", async () => {
    const f = fixture();
    f.run.status = "completed";
    f.run.conclusion = "cancelled";
    f.job.status = "completed";
    f.job.conclusion = "cancelled";
    f.job.completed_at = date(0);
    expect(await health.serverRoute({ ...f.options, runId: 12, attempt: 2 })).toMatchObject({
      route: "hosted",
      reason: expect.stringContaining("previous"),
    });
  });

  it("leaves healthy retries on the server and reports no recovery or idle probe", async () => {
    const f = fixture(),
      reports = [];
    f.job.started_at = date(1);
    expect(await health.serverRoute({ ...f.options, runId: 12, attempt: 2 })).toMatchObject({
      route: "server",
    });
    for (const command of ["recover", "probe"])
      await health.healthCommand(command, f.options, { report: (line) => reports.push(line) });
    expect(reports).toEqual([
      "No stalled server run needed recovery.",
      "Server traffic was observed; no idle probe is needed.",
    ]);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });

  it("does not rerun work that completed successfully during cancellation", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) => {
      const answer = await request(path, options);
      if (path.endsWith("/force-cancel")) f.run.conclusion = "success";
      return answer;
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.some(([path]) => path.endsWith("/rerun"))).toBe(false);
  });

  it("reads later pages before deciding that the server is idle", async () => {
    const f = fixture(),
      request = f.request;
    const foreign = Array.from({ length: 100 }, (_, i) => ({
      ...f.run,
      id: i + 100,
      head_repository: { id: 99 },
    }));
    f.options.request = async (path, options) =>
      path.includes("status=in_progress")
        ? { total_count: 101, workflow_runs: path.endsWith("&page=1") ? foreign : [f.run] }
        : request(path, options);
    expect((await health.serverHealth(f.options)).stuck.map((run) => run.id)).toEqual([12]);
  });

  it("reads a later run page after GitHub returns a short non-final page", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) =>
      path.includes("status=in_progress")
        ? {
            total_count: 2,
            workflow_runs: path.endsWith("&page=1")
              ? [{ ...f.run, id: 99, head_repository: { id: 99 } }]
              : [f.run],
          }
        : request(path, options);
    expect((await health.serverHealth(f.options)).stuck.map((run) => run.id)).toEqual([12]);
  });

  it("finds recent server traffic after a short completed-run page", async () => {
    const f = fixture(),
      request = f.request;
    Object.assign(f.run, { status: "completed" });
    Object.assign(f.job, { status: "completed", runner_id: 7, completed_at: date(1) });
    f.options.request = async (path, options) => {
      if (path.includes("status=completed"))
        return {
          total_count: 2,
          workflow_runs: path.endsWith("&page=1")
            ? [{ ...f.run, id: 99, head_repository: { id: 99 } }]
            : [f.run],
        };
      if (path.includes("/runs?")) return { total_count: 0, workflow_runs: [] };
      return request(path, options);
    };
    expect(await health.needsServerProbe(f.options)).toBe(false);
  });

  it("preserves a waiting run after another workflow finished server work recently", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) => {
      if (path.includes("status=completed"))
        return { total_count: 1, workflow_runs: [{ ...f.run, id: 13, status: "completed" }] };
      if (path.includes("/runs/13/attempts/"))
        return {
          total_count: 1,
          jobs: [
            {
              ...f.job,
              id: 124,
              run_id: 13,
              labels: ["self-hosted", "dt-42-13-1-lint-1"],
              status: "completed",
              runner_id: 7,
              completed_at: date(0.5),
            },
          ],
        };
      return request(path, options);
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });

  it("reads the later assigned job through small pages before allowing recovery", async () => {
    const f = fixture(),
      request = f.request;
    const jobs = Array.from({ length: 31 }, (_, index) => ({
      ...f.job,
      id: 1000 + index,
      runner_id: index === 30 ? 7 : 0,
    }));
    f.options.request = async (path, options) => {
      if (path.includes("/jobs?")) {
        const params = new URL("https://fixture.test" + path).searchParams;
        const size = Number(params.get("per_page")),
          page = Number(params.get("page"));
        if (size > 30) throw new Error("HTTP 502 oversized job page");
        return { total_count: jobs.length, jobs: jobs.slice((page - 1) * size, page * size) };
      }
      return request(path, options);
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });

  it("finds assigned server work on a short later jobs page", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) =>
      path.includes("/jobs?")
        ? {
            total_count: 2,
            jobs: path.endsWith("&page=1")
              ? [f.job]
              : [{ ...f.job, id: 124, runner_id: 7, status: "in_progress" }],
          }
        : request(path, options);
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });

  it("refuses an empty page before the advertised inventory is complete", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) =>
      path.includes("/jobs?")
        ? { total_count: 2, jobs: path.endsWith("&page=1") ? [f.job] : [] }
        : request(path, options);
    await expect(health.recoverServer(f.options)).rejects.toThrow(/Incomplete.*empty.*1.*2/);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });

  it("does not cancel a waiting run while another run has server work", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) => {
      if (path.includes("status=in_progress"))
        return { total_count: 2, workflow_runs: [f.run, { ...f.run, id: 13 }] };
      if (path.includes("/runs/13/attempts/"))
        return {
          total_count: 1,
          jobs: [
            {
              ...f.job,
              id: 124,
              run_id: 13,
              runner_id: 9,
              labels: ["self-hosted", "dt-42-13-1-lint-1"],
            },
          ],
        };
      return request(path, options);
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.some(([, options]) => options.method)).toBe(false);
  });

  it("does not call a partial inventory a stalled server", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) =>
      path.includes("/jobs?") ? { total_count: 2, jobs: [f.job] } : request(path, options);
    await expect(health.recoverServer(f.options)).rejects.toThrow(/inventory/);
    expect(f.calls.filter(([, options]) => options.method === "POST")).toEqual([]);
  });
  it.each(["recover", "probe"])(
    "reports an incomplete inventory without writes or a failed %s command",
    async (command) => {
      const f = fixture(),
        request = f.request,
        reports = [];
      f.options.request = async (path, options) =>
        path.includes("/jobs?")
          ? { total_count: 2, jobs: path.endsWith("&page=1") ? [f.job] : [] }
          : request(path, options);
      await health.healthCommand(command, f.options, {
        report: (line) => reports.push(line),
        output: () => {},
      });
      expect(reports.join("\n")).toMatch(/inventory.*unavailable/i);
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );

  it("keeps an API permission refusal visible during recovery", async () => {
    const f = fixture();
    f.options.request = async () => {
      throw new Error("HTTP 403 forbidden");
    };
    await expect(
      health.healthCommand("recover", f.options, { report: () => {}, output: () => {} }),
    ).rejects.toThrow("HTTP 403");
  });

  it("does not count a recently cancelled unassigned job as server progress", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) =>
      path.includes("/jobs?")
        ? {
            total_count: 2,
            jobs: [
              f.job,
              {
                ...f.job,
                id: 124,
                status: "completed",
                runner_id: 0,
                conclusion: "cancelled",
                started_at: date(0.5),
                completed_at: date(0.5),
              },
            ],
          }
        : request(path, options);
    expect((await health.recoverServer(f.options)).retried).toEqual([12]);
  });

  it("stops completed CI history at 100 even when more than 1000 runs exist", async () => {
    const f = fixture(),
      reads = [];
    f.options.request = async (path) => {
      reads.push(path);
      if (path.includes("status=completed")) {
        expect(path).toContain("/actions/workflows/ci.yml/runs?");
        expect(path).toMatch(/page=[12]$/);
        const second = path.endsWith("&page=2");
        return {
          total_count: 1500,
          workflow_runs: Array.from({ length: second ? 100 : 50 }, (_, i) => ({
            ...f.run,
            id: i + (second ? 150 : 100),
            head_repository: { id: second && i === 50 ? 42 : 99 },
          })),
        };
      }
      expect(path).toContain("/runs?");
      return { total_count: 0, workflow_runs: [] };
    };
    expect(await health.needsServerProbe(f.options)).toBe(true);
    expect(reads.filter((path) => path.includes("status=completed"))).toHaveLength(2);
  });
  it("does not read completed history when the active queue needs no recovery", async () => {
    const f = fixture(),
      request = f.request;
    f.job.runner_id = 7;
    f.options.request = async (path, options) => {
      if (path.includes("status=completed")) throw new Error("Unnecessary history request");
      return request(path, options);
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
  });

  it.each(["duplicate", "duplicate-changed-count", "changed-count", "malformed-count", "excess"])(
    "reports a moving completed history as unavailable: %s",
    async (change) => {
      const f = fixture(),
        request = f.request,
        reports = [],
        pages = [];
      f.options.request = async (path, options) => {
        if (path.includes("status=completed")) {
          const page = Number(new URL("https://fixture.test" + path).searchParams.get("page"));
          pages.push(page);
          return {
            total_count:
              page !== 2 || change === "duplicate"
                ? 2
                : change === "malformed-count"
                  ? null
                  : change === "excess"
                    ? 0
                    : 3,
            workflow_runs:
              change === "excess" && page === 2
                ? []
                : [
                    {
                      ...f.run,
                      id: change.startsWith("duplicate") || page === 1 ? 98 : 99,
                      head_repository: { id: 99 },
                    },
                  ],
          };
        }
        return request(path, options);
      };
      await health.healthCommand("recover", f.options, {
        report: (line) => reports.push(line),
        output: () => {},
      });
      expect(reports.join("\n")).toMatch(/inventory.*unavailable/i);
      expect(pages).toEqual(change === "changed-count" ? [1, 2, 1, 2] : [1, 2]);
      if (change === "excess") expect(reports.join("\n")).toContain("Incomplete server inventory");
      expect(f.calls.some(([, options]) => options.method)).toBe(false);
    },
  );
  it.each(["old", "boundary", "recent", "missing", "invalid"])(
    "bounds completed-history job reads for an %s update",
    async (state) => {
      const f = fixture(),
        request = f.request,
        reads = [];
      f.options.request = async (path, options) => {
        if (path.includes("status=completed"))
          return {
            total_count: 1,
            workflow_runs: [
              {
                ...f.run,
                id: 13,
                status: "completed",
                updated_at: {
                  old: date(5.001),
                  boundary: date(5),
                  recent: date(1),
                  missing: undefined,
                  invalid: "invalid",
                }[state],
              },
            ],
          };
        if (path.includes("/runs/13/attempts/")) {
          reads.push(path);
          return {
            total_count: 1,
            jobs: [
              {
                ...f.job,
                id: 124,
                run_id: 13,
                labels: ["self-hosted", "dt-42-13-1-lint-1"],
                status: "completed",
                runner_id: 7,
                completed_at: state === "old" ? date(6) : date(1),
              },
            ],
          };
        }
        return request(path, options);
      };
      expect((await health.recoverServer(f.options)).retried).toEqual(state === "old" ? [12] : []);
      expect(reads).toHaveLength(state === "old" ? 0 : 1);
    },
  );

  it("names the stuck run when force-cancel needs intervention", async () => {
    const f = fixture(),
      request = f.request;
    f.options.request = async (path, options) => {
      if (path.endsWith("/force-cancel")) throw new Error("HTTP 403 forbidden");
      return request(path, options);
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow(
      /Stuck run 12.*force-cancel.*HTTP 403/,
    );
    expect(f.calls.some(([path]) => path.endsWith("/rerun"))).toBe(false);
  });

  it("imports cleanly when the process was started from no file", async () => {
    const originalArgv = process.argv;
    try {
      process.argv = [process.execPath, "-"];
      vi.resetModules();
      await expect(import("./ci-server-health.mjs")).resolves.toHaveProperty("main");
    } finally {
      process.argv = originalArgv;
      vi.resetModules();
    }
  });
});

describe("scheduled PR planner recovery", () => {
  function planner() {
    const f = fixture();
    Object.assign(f.run, { event: "pull_request", workflow_id: 9, pull_requests: [{ number: 7 }] });
    Object.assign(f.job, { name: "changes", labels: ["self-hosted", "dt-42-12-1-changes-1"] });
    Object.assign(f.options, { plannersOnly: true, capacity: undefined, hostedAttempts: {} });
    f.pull = {
      number: 7,
      state: "open",
      head: { sha: f.run.head_sha, repo: { id: 42 } },
      base: { repo: { id: 42 } },
    };
    f.options.request = async (path, options) =>
      path.endsWith("/pulls/7") ? f.pull : f.request(path, options);
    return f;
  }

  const badGateway = Object.assign(new Error("Bad Gateway"), {
    stderr: "gh: Bad Gateway (HTTP 502)",
  });
  const activeJobs = "/repos/fixture/waitron/actions/runs/12/attempts/1/jobs?per_page=30&page=1";

  it.each(
    [
      { command: "recover-planners", failures: 3, endpoint: activeJobs },
      { command: "check", failures: 3, endpoint: activeJobs },
      {
        command: "check",
        failures: 3,
        endpoint: activeJobs,
        cause: "timed out",
        failure: timedOut,
      },
      {
        command: "check",
        failures: 3,
        endpoint: activeJobs,
        cause: "unexpected end of JSON input",
        failure: emptyAnswer,
      },
      { command: "check", failures: 2, endpoint: activeJobs },
      {
        command: "check",
        failures: 3,
        endpoint:
          "/repos/fixture/waitron/actions/workflows/ci.yml/runs?status=queued&per_page=100&page=1",
      },
      {
        command: "probe",
        failures: 3,
        endpoint:
          "/repos/fixture/waitron/actions/workflows/ci.yml/runs?status=completed&per_page=100&page=1",
      },
    ].map((row) => ({ cause: "HTTP 502", failure: badGateway, ...row })),
  )(
    "handles $failures failed GitHub reads ($cause) in $command at $endpoint",
    async ({ command, failures, endpoint, cause, failure }) => {
      const f = planner(),
        reports = [];
      let attempts = 0;
      const request = (path, options) => {
        if (path !== endpoint)
          return command === "probe" && path.includes("/runs?")
            ? { total_count: 0, workflow_runs: [] }
            : f.options.request(path, options);
        return health.githubRequest(path, options, () => {
          attempts++;
          if (attempts <= failures) throw failure;
          return JSON.stringify({ total_count: 1, jobs: [f.job] });
        });
      };
      const check = health.healthCommand(
        command,
        { ...f.options, request },
        {
          report: (line) => reports.push(line),
        },
      );
      if (failures === 2) {
        await expect(check).rejects.toThrow("SERVER STUCK: runs 12");
      } else {
        await check;
        expect(reports.join("\n")).toContain(`GitHub unreadable: ${endpoint} (${cause})`);
        expect(reports.join("\n")).not.toMatch(/SERVER STUCK|No stalled server queue/);
      }
      expect(attempts).toBe(3);
      expect(f.calls.filter(([, options]) => options?.method === "POST")).toEqual([]);
    },
  );

  it.each(["full", "free", "read refused"])(
    "uses current capacity for planner rescue when the read is %s",
    async (capacity) => {
      const f = planner();
      const directory = mkdtempSync(tmpdir() + "/planner-capacity-");
      const reads = [];
      const snapshot = {
        observedAt: now - 447_000,
        slots: 12,
        serverRunning: 1,
        serverWaiting: 1,
      };
      const clock = vi.spyOn(Date, "now").mockReturnValue(now);
      try {
        await health.main(
          "recover-planners",
          {
            GITHUB_REPOSITORY: "fixture/waitron",
            GITHUB_REPOSITORY_ID: "42",
            GITHUB_STEP_SUMMARY: directory + "/summary",
            CAPACITY_READ_TOKEN: "capacity-only",
            CAPACITY: JSON.stringify(snapshot),
          },
          async (path, options = {}) => {
            if (path === "/repos/fixture/waitron/actions/variables/DISPOSABLE_TESTS_CAPACITY") {
              reads.push(options);
              if (capacity === "read refused") throw new Error("HTTP 403");
              return {
                value: JSON.stringify({
                  ...snapshot,
                  observedAt: now - 13_000,
                  serverRunning: capacity === "full" ? 12 : 1,
                }),
              };
            }
            expect(options).not.toHaveProperty("token");
            return f.options.request(path, options);
          },
        );
        const writes = f.calls.filter(([, options]) => options.method === "POST");
        const runPath = "/repos/fixture/waitron/actions/runs/12";
        expect(writes.map(([path]) => path)).toEqual(
          capacity === "full" ? [] : [`${runPath}/force-cancel`, `${runPath}/rerun`],
        );
        expect(reads).toEqual([{ token: "capacity-only" }]);
        const summary = readFileSync(directory + "/summary", "utf8");
        expect(summary).toContain(
          `CI capacity source: ${capacity === "read refused" ? "snapshot (fresh read failed)" : "fresh"}`,
        );
        const occupancy = capacity === "full" ? "12/12" : "1/12";
        expect(summary).toContain(`Planner rescue capacity: ${occupancy} server slots occupied`);
        expect(summary).toContain(
          `observation age ${capacity === "read refused" ? 447000 : 13000} ms.`,
        );
        if (capacity === "full")
          expect(summary).toContain("server is full in a fresh capacity snapshot");
      } finally {
        clock.mockRestore();
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );
  it.each([
    { command: "recover-planners", key: "jobs" },
    { command: "check", key: "workflow_runs" },
    { command: "check", key: "jobs" },
    { command: "recover", key: "workflow_runs" },
    { command: "probe", key: "workflow_runs" },
  ])("identifies the refused $key read in $command without writes", async ({ command, key }) => {
    const f = planner(),
      reports = [],
      calls = [];
    const path =
      key === "jobs"
        ? "/repos/fixture/waitron/actions/runs/12/attempts/1/jobs"
        : "/repos/fixture/waitron/actions/workflows/ci.yml/runs?status=in_progress";
    const suffix = key === "jobs" ? "?per_page=30&page=" : "&per_page=100&page=";
    const row = key === "jobs" ? f.job : f.run;
    const request = (endpoint, options) => {
      calls.push([endpoint, options]);
      return endpoint.startsWith(path)
        ? { total_count: 2, [key]: endpoint.endsWith("page=1") ? [row] : [] }
        : f.options.request(endpoint, options);
    };
    await health.healthCommand(
      command,
      { ...f.options, request },
      {
        report: (line) => reports.push(line),
      },
    );
    expect(reports.join("\n")).toContain(
      "Incomplete server inventory: empty page after 1 of 2 entries",
    );
    expect(reports.join("\n")).toContain(
      `path=${path}${suffix}2; page=2; read=2; starting_total=2; reply_total=2; rows=1; ids=${row.id}; page_ids=`,
    );
    if (command === "check" && key === "jobs")
      expect(reports).toEqual([
        expect.stringContaining("Server inventory unavailable; check made no change:"),
      ]);
    expect(
      calls.filter(([endpoint]) => endpoint.startsWith(path)).map(([endpoint]) => endpoint),
    ).toEqual([1, 2, 1, 2].map((page) => path + suffix + page));
    expect(calls.filter(([, options]) => options?.method)).toEqual([]);
  });
  it("checks the returned runs in the captured eleven-of-twelve queued inventory", async () => {
    const f = fixture(),
      reports = [],
      calls = [];
    const ids = [
      43095940549, 43096065293, 43096221831, 43096377363, 43096385123, 43097250695, 43098097375,
      43098155829, 43098484124, 43880735755, 43882249019,
    ];
    const request = (path, options) => {
      calls.push([path, options]);
      if (path.includes("/workflows/ci.yml/runs?"))
        return {
          total_count: path.includes("status=queued") ? 12 : 0,
          workflow_runs:
            path.includes("status=queued") && path.endsWith("page=1")
              ? ids.map((id) => ({ ...f.run, id, status: "queued" }))
              : [],
        };
      if (path.includes("/jobs?")) return { total_count: 0, jobs: [] };
      return f.request(path, options);
    };
    await health.healthCommand(
      "check",
      { ...f.options, request },
      {
        report: (line) => reports.push(line),
      },
    );
    expect(
      calls
        .filter(([path]) => path.includes("/jobs?"))
        .map(([path]) => Number(/\/runs\/(\d+)\//.exec(path)[1])),
    ).toEqual(ids);
    expect(
      calls
        .filter(([path]) => path.includes("status=queued"))
        .map(([path]) => Number(/page=(\d+)$/.exec(path)[1])),
    ).toEqual([1, 2, 1, 2]);
    expect(reports.join("\n")).toContain("Queued workflow discovery count shortfall");
    expect(reports.join("\n")).toContain("read=2; starting_total=12; reply_total=12; rows=11;");
    expect(reports.at(-1)).toContain("unread runs may contain waiting work");
    expect(reports.join("\n")).not.toContain("No stalled server queue");
    expect(calls.filter(([, options]) => options?.method)).toEqual([]);
  });
  it("reports an observed stalled job when the queued workflow list ends short", async () => {
    const f = fixture(),
      reports = [],
      calls = [];
    const request = (path, options) => {
      calls.push([path, options]);
      if (path.includes("/workflows/ci.yml/runs?"))
        return {
          total_count: path.includes("status=queued") ? 2 : 0,
          workflow_runs:
            path.includes("status=queued") && path.endsWith("page=1")
              ? [{ ...f.run, status: "queued" }]
              : [],
        };
      return f.request(path, options);
    };
    await expect(
      health.healthCommand(
        "check",
        {
          ...f.options,
          request,
          capacity: { observedAt: now, slots: 6, serverRunning: 0, serverWaiting: 1 },
        },
        { report: (line) => reports.push(line) },
      ),
    ).rejects.toThrow("SERVER STUCK: runs 12");
    expect(reports.join("\n")).toContain("Queued workflow discovery count shortfall");
    expect(calls.some(([path]) => path.includes("/runs/12/attempts/1/jobs?"))).toBe(true);
    expect(calls.filter(([, options]) => options?.method)).toEqual([]);
  });

  it.each(["queued", "in_progress"])(
    "recovers an observed planner despite a short %s workflow list",
    async (status) => {
      const f = planner(),
        reports = [],
        calls = [];
      const path = `/repos/fixture/waitron/actions/workflows/ci.yml/runs?status=${status}`;
      const request = (endpoint, options) => {
        calls.push([endpoint, options]);
        return endpoint.startsWith(path)
          ? { total_count: 2, workflow_runs: endpoint.endsWith("page=1") ? [{ ...f.run }] : [] }
          : endpoint.includes("/workflows/ci.yml/runs?")
            ? { total_count: 0, workflow_runs: [] }
            : f.options.request(endpoint, options);
      };
      await health.healthCommand(
        "recover-planners",
        { ...f.options, request },
        {
          report: (line) => reports.push(line),
        },
      );
      expect(calls.filter(([, options]) => options?.method).map(([endpoint]) => endpoint)).toEqual([
        "/repos/fixture/waitron/actions/runs/12/force-cancel",
        "/repos/fixture/waitron/actions/runs/12/rerun",
      ]);
      expect(reports.join("\n")).toContain("Retried PR run 12 on GitHub.");
      expect(reports.join("\n")).toContain(
        `Planner discovery count shortfall; path=${path}&per_page=100&page=2; page=2; read=2; starting_total=2; reply_total=2; rows=1; ids=12; page_ids=`,
      );
      expect(
        calls.filter(([endpoint]) => endpoint.startsWith(path)).map(([endpoint]) => endpoint),
      ).toEqual([1, 2, 1, 2].map((page) => `${path}&per_page=100&page=${page}`));
    },
  );
  it("rescues the planner found by the existing reread after a transient discovery gap", async () => {
    const f = planner(),
      reports = [];
    const request = f.options.request;
    let reads = 0;
    f.options.request = (path, options) => {
      if (path.includes("/workflows/ci.yml/runs?"))
        return {
          total_count: path.includes("status=queued") ? 1 : 0,
          workflow_runs: path.includes("status=queued") && ++reads > 1 ? [{ ...f.run }] : [],
        };
      return request(path, options);
    };
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(f.calls.filter(([, options]) => options.method).map(([path]) => path)).toEqual([
      "/repos/fixture/waitron/actions/runs/12/force-cancel",
      "/repos/fixture/waitron/actions/runs/12/rerun",
    ]);
    expect(reads).toBe(2);
    expect(reports.join("\n")).not.toContain("Planner discovery count shortfall");
  });
  it("limits the no-recovery summary to observed rows when discovery ends empty and short", async () => {
    const f = planner(),
      reports = [];
    const request = f.options.request;
    f.options.request = (path, options) =>
      path.includes("/workflows/ci.yml/runs?")
        ? { total_count: path.includes("status=queued") ? 1 : 0, workflow_runs: [] }
        : request(path, options);
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(reports.join("\n")).toContain("Planner discovery count shortfall");
    expect(reports.at(-1)).toBe("No planner was retried.");
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it("refuses incomplete final planner jobs without writes", async () => {
    const f = planner(),
      reports = [];
    replyJobs(f, () => ({ total_count: 2, jobs: [] }), 1);
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(reports.join("\n")).toContain(
      "Server inventory unavailable; planner recovery stopped: Incomplete server inventory",
    );
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it.each(["excess", "changed"])("locates the %s-count refusal", async (kind) => {
    const f = planner(),
      reports = [];
    f.options.request = (path, options) => {
      if (!path.includes("/jobs?")) return f.request(path, options);
      const page = Number(new URL("https://fixture.test" + path).searchParams.get("page"));
      return {
        total_count: kind === "excess" ? 0 : page === 1 ? 2 : 3,
        jobs: [{ ...f.job, id: page === 1 ? 124 : 123 }],
      };
    };
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    const context =
      kind === "excess"
        ? "page=1; read=1; starting_total=0; reply_total=0; rows=1; ids=124; page_ids=124"
        : "page=2; read=2; starting_total=2; reply_total=3; rows=2; ids=123,124; page_ids=123";
    expect(reports.join("\n")).toContain(
      "Incomplete server inventory; path=/repos/fixture/waitron/actions/runs/12/attempts/1/jobs?per_page=30&",
    );
    expect(reports.join("\n")).toContain(context);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it("reports a malformed count without printing nonnumeric count or id values", async () => {
    const f = planner(),
      reports = [],
      calls = [];
    const request = (path, options) => {
      calls.push([path, options]);
      return path.includes("/jobs?")
        ? { total_count: "private-count", jobs: [{ id: "private-id" }] }
        : f.options.request(path, options);
    };
    await health.healthCommand(
      "recover-planners",
      { ...f.options, request },
      {
        report: (line) => reports.push(line),
      },
    );
    expect(reports.join("\n")).toContain(
      "Incomplete server inventory; path=/repos/fixture/waitron/actions/runs/12/attempts/1/jobs?per_page=30&page=1; page=1; read=1; starting_total=none; reply_total=invalid; rows=0; ids=; page_ids=",
    );
    expect(reports.join("\n")).not.toContain("private-");
    expect(calls.filter(([, options]) => options?.method)).toEqual([]);
  });
  it("recovers an untouched PR planner despite unrelated server progress", async () => {
    const f = planner();
    const request = f.options.request;
    f.options.request = async (path, options) => {
      if (path.includes("/runs/13/attempts/1/jobs?"))
        return {
          total_count: 1,
          jobs: [
            {
              ...f.job,
              id: 124,
              run_id: 13,
              name: "lint",
              status: "in_progress",
              runner_id: 8,
              labels: ["self-hosted", "dt-42-13-1-lint-1"],
            },
          ],
        };
      const reply = await request(path, options);
      if (path.includes("/workflows/ci.yml/runs?status=in_progress"))
        return { total_count: 2, workflow_runs: [...reply.workflow_runs, { ...f.run, id: 13 }] };
      return reply;
    };
    expect((await health.recoverServer(f.options)).retried).toEqual([12]);
    expect(f.calls.filter(([, options]) => options.method).map(([path]) => path)).toEqual([
      "/repos/fixture/waitron/actions/runs/12/force-cancel",
      "/repos/fixture/waitron/actions/runs/12/rerun",
    ]);
  });
  it.each(["push", "schedule", "workflow_dispatch"])("leaves %s planners alone", async (event) => {
    const f = planner();
    f.run.event = event;
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it.each([
    "assigned",
    "obsolete",
    "closed",
    "foreign-base",
    "fork",
    "marked",
    "full",
    "retry",
    "non-planner",
  ])("preserves %s work", async (kind) => {
    const f = planner();
    if (kind === "assigned") f.job.runner_id = 8;
    if (kind === "obsolete") f.pull.head.sha = "b".repeat(40);
    if (kind === "closed") f.pull.state = "closed";
    if (kind === "foreign-base") f.pull.base.repo.id = 99;
    if (kind === "fork") f.run.head_repository.id = 99;
    if (kind === "marked") f.options.hostedAttempts = { 12: 2 };
    if (kind === "full") f.options.capacity = { observedAt: now, slots: 6, serverRunning: 6 };
    if (kind === "retry") {
      f.run.run_attempt = 2;
      f.job.run_attempt = 2;
      f.job.labels = ["self-hosted", "dt-42-12-2-changes-1"];
    }
    if (kind === "non-planner") f.job.name = "lint";
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it("preserves a planner assigned during the final inventory read", async () => {
    const f = planner();
    replyJobs(f, () => ({ total_count: 1, jobs: [{ ...f.job, runner_id: 8 }] }), 1);
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it("allows rescue with a stale full snapshot", async () => {
    const f = planner();
    f.options.capacity = { observedAt: now - 300_000, slots: 6, serverRunning: 6 };
    expect((await health.recoverServer(f.options)).retried).toEqual([12]);
  });
  function pair() {
    const f = planner(),
      g = planner();
    Object.assign(g.run, { id: 13, pull_requests: [{ number: 8 }] });
    g.pull.number = 8;
    Object.assign(g.job, { id: 124, run_id: 13, labels: ["self-hosted", "dt-42-13-1-changes-1"] });
    const request = async (path, options) => {
      if (path.endsWith("/pulls/8")) return g.pull;
      if (path.includes("/runs?")) {
        const runs = [f.run, g.run].filter((run) => path.includes("status=" + run.status));
        return { total_count: runs.length, workflow_runs: runs.map((run) => ({ ...run })) };
      }
      const target = path.includes("/runs/13") ? g : f;
      if (path.includes("/runs/13")) path = path.replace("/runs/13", "/runs/12");
      if (path.includes("/jobs?")) return { total_count: 1, jobs: [{ ...target.job }] };
      return target.options.request(path, options);
    };
    return { f, g, request };
  }
  it.each([
    { command: "check", stage: "discovery" },
    { command: "recover-planners", stage: "discovery" },
    { command: "recover-planners", stage: "before cancellation" },
    { command: "recover-planners", stage: "after cancellation" },
  ])("handles unreadable jobs in $command $stage", async ({ command, stage }) => {
    const { f, g, request } = pair(),
      reports = [],
      writes = [];
    let attempts = 0;
    const read = (path, options) => {
      if (options?.method === "POST") writes.push(path);
      const unreadable =
        stage === "discovery" ||
        (stage === "before cancellation" ? attempts > 0 : f.run.status === "completed");
      if (path !== activeJobs || !unreadable) {
        if (path === activeJobs) attempts++;
        return request(path, options);
      }
      return health.githubRequest(path, options, () => {
        throw badGateway;
      });
    };
    const check = health.healthCommand(
      command,
      { ...f.options, request: read },
      {
        report: (line) => reports.push(line),
      },
    );
    if (command === "check") {
      await expect(check).rejects.toThrow(
        /SERVER STUCK: runs 13 have jobs waiting.*Unreadable job inventory for run IDs 12\./,
      );
      expect(writes).toEqual([]);
    } else if (stage === "after cancellation") {
      await expect(check).rejects.toThrow(
        `Cancelled PR run 12; intervention needed: GitHub unreadable: ${activeJobs}`,
      );
      expect(writes).toEqual(["/repos/fixture/waitron/actions/runs/12/force-cancel"]);
    } else {
      await check;
      expect(g.run.run_attempt).toBe(2);
      expect(writes).toEqual([
        "/repos/fixture/waitron/actions/runs/13/force-cancel",
        "/repos/fixture/waitron/actions/runs/13/rerun",
      ]);
    }
    if (stage !== "after cancellation")
      expect(reports.join("\n")).toContain(`GitHub unreadable: ${activeJobs}`);
  });
  it("recovers every eligible PR without rescanning unrelated run inventories", async () => {
    const { f, request } = pair();
    const lists = [];
    const counted = (path, options) => {
      if (path.includes("/runs?")) lists.push(path);
      return request(path, options);
    };
    expect((await health.recoverServer({ ...f.options, request: counted })).retried).toEqual([
      12, 13,
    ]);
    expect(lists).toHaveLength(2);
  });
  it("does not retry an obsolete cancelled head and still recovers the next PR", async () => {
    const { f, g, request } = pair(),
      writes = [],
      reports = [];
    const changed = async (path, options) => {
      if (options?.method) writes.push(path);
      const reply = await request(path, options);
      if (path.endsWith("/runs/12/force-cancel")) f.pull.head.sha = "b".repeat(40);
      return reply;
    };
    expect(
      (
        await health.recoverServer({
          ...f.options,
          request: changed,
          report: (line) => reports.push(line),
        })
      ).retried,
    ).toEqual([13]);
    expect(reports).toContain("Cancelled PR run 12 is obsolete; not retried.");
    expect(reports.some((line) => line.startsWith("Planner rescue skipped:"))).toBe(false);
    expect(writes).not.toContain("/repos/fixture/waitron/actions/runs/12/rerun");
    expect(g.run.run_attempt).toBe(2);
  });
  it("retains a successful retry report if a later planner inventory is incomplete", async () => {
    const { f, request } = pair(),
      reports = [];
    let reads = 0;
    const incomplete = (path, options) =>
      path.includes("/runs/13/attempts/1/jobs?") && ++reads > 1
        ? { total_count: 2, jobs: [] }
        : request(path, options);
    await health.healthCommand(
      "recover-planners",
      { ...f.options, request: incomplete },
      { report: (line) => reports.push(line) },
    );
    expect(reports.join("\n")).toMatch(/Retried PR run 12/);
    expect(reports.join("\n")).toContain("Server inventory unavailable");
    expect(reports.join("\n")).not.toContain("made no change");
  });
  it("reports intervention before an interrupted cancellation finishes", async () => {
    const f = planner(),
      request = f.options.request,
      reports = [];
    f.options.report = (line) => reports.push(line);
    f.options.request = async (path, options) => {
      const reply = await request(path, options);
      if (path.endsWith("/force-cancel")) f.run.status = "in_progress";
      return reply;
    };
    f.options.wait = async () => {
      f.run.status = "completed";
      throw new Error("step timeout");
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow("step timeout");
    expect(reports.join("\n")).toMatch(/PR run 12.*intervention/);
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.run.run_attempt).toBe(1);
  });
  it.each([
    ["missing-link", "PR link missing or changed"],
    ["obsolete", "PR head changed or identity is not an open owned PR"],
    ["young", "waiting 60000 ms from started_at; five minutes required"],
    ["unknown-age", "job age unknown"],
    ["missing-age", "job age unknown"],
    ["created-age", "waiting 60000 ms from created_at; five minutes required"],
    ["label", "planning label mismatch"],
    ["marked", "run marked for hosted recovery"],
    ["retry", "retry run"],
    ["changed-run", "run identity changed or completed"],
    ["assigned-later", "planning job no longer queued unassigned and old"],
    ["sibling", "other work has started or completed"],
  ])("names the job and reason for %s without recovery", async (kind, reason) => {
    const f = planner(),
      reports = [],
      request = f.options.request;
    if (kind === "missing-link") f.run.pull_requests = [];
    if (kind === "obsolete") f.pull.head.sha = "b".repeat(40);
    if (kind === "young") f.job.started_at = date(1);
    if (kind === "unknown-age") f.job.started_at = "invalid";
    if (kind === "missing-age") delete f.job.started_at;
    if (kind === "created-age") {
      delete f.job.started_at;
      f.job.created_at = date(1);
    }
    if (kind === "label") f.job.labels = ["self-hosted", "dt-42-12-1-changes-2"];
    if (kind === "marked") f.options.hostedAttempts = { 12: 2 };
    if (kind === "retry") {
      f.run.run_attempt = f.job.run_attempt = 2;
      f.job.labels = ["self-hosted", "dt-42-12-2-changes-1"];
      f.options.request = (path, options) =>
        request(path.replace("/attempts/2/", "/attempts/1/"), options);
    }
    if (kind === "changed-run")
      f.options.request = (path, options) =>
        path.endsWith("/runs/12") ? { ...f.run, head_sha: "b".repeat(40) } : request(path, options);
    if (kind === "assigned-later")
      replyJobs(f, () => ({ total_count: 1, jobs: [{ ...f.job, runner_id: 8 }] }), 1);
    if (kind === "sibling") sibling(f, { name: "lint", status: "in_progress", runner_id: 8 });
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(reports).toContain(
      `Planner rescue skipped: run=12 attempt=${kind === "retry" ? 2 : 1} job=123; ${reason}.`,
    );
    expect(reports.some((line) => /Recovering/.test(line))).toBe(false);
    if (kind === "sibling")
      expect(reports.at(-1)).toBe(
        "Preserved runs 12 because work has started or completed, or this is already a retry.",
      );
    else expect(reports.some((line) => /Preserved/.test(line))).toBe(false);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it.each(["normal", "marked", "retry"])(
    "names only server full for an old %s planner",
    async (kind) => {
      const f = planner(),
        reports = [],
        request = f.options.request;
      f.options.capacity = { observedAt: now, slots: 6, serverRunning: 6 };
      if (kind === "marked") f.options.hostedAttempts = { 12: 2 };
      if (kind === "retry") {
        f.run.run_attempt = f.job.run_attempt = 2;
        f.job.labels = ["self-hosted", "dt-42-12-2-changes-1"];
      }
      f.options.request = (path, options) => {
        expect(reports[0]).toContain("full in a fresh capacity snapshot");
        expect(path).not.toContain("/pulls/");
        return request(path.replace("/attempts/2/", "/attempts/1/"), options);
      };
      await health.healthCommand("recover-planners", f.options, {
        report: (line) => reports.push(line),
      });
      expect(reports).toEqual([
        "Planner rescue skipped: server is full in a fresh capacity snapshot.",
        `Planner rescue skipped: run=12 attempt=${kind === "retry" ? 2 : 1} job=123; server full.`,
        "No planner was retried.",
      ]);
      expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
    },
  );
  it("keeps the full-server skip when a diagnostic job read throws", async () => {
    const f = planner(),
      reports = [],
      request = f.options.request;
    f.options.capacity = { observedAt: now, slots: 6, serverRunning: 6 };
    f.options.request = (path, options) => {
      if (path.includes("/jobs?")) throw new Error("diagnostic refused");
      return request(path, options);
    };
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(reports).toEqual([
      "Planner rescue skipped: server is full in a fresh capacity snapshot.",
      "Planner diagnostics unavailable: run=12 attempt=1; diagnostic refused",
      "No planner was retried.",
    ]);
    expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
  });
  it.each(["marked", "retry"])(
    "continues recovery after a %s diagnostic read fails",
    async (kind) => {
      const { f, request } = pair(),
        reports = [],
        writes = [];
      if (kind === "retry") f.run.run_attempt = 2;
      const read = (path, options) => {
        if (path.includes("/runs/12/") && path.includes("/jobs?"))
          throw new Error("diagnostic refused");
        if (options?.method) writes.push(path);
        return request(path, options);
      };
      await health.healthCommand(
        "recover-planners",
        { ...f.options, hostedAttempts: kind === "marked" ? { 12: 2 } : {}, request: read },
        { report: (line) => reports.push(line) },
      );
      expect(reports).toEqual([
        "Recovering PR run 13; cancellation/retry pending. If this pass stops, intervention is needed.",
        "Retried PR run 13 on GitHub.",
        `Planner diagnostics unavailable: run=12 attempt=${kind === "retry" ? 2 : 1}; diagnostic refused`,
        "SERVER STUCK: cancelled and retried runs 13 after five minutes without assigned work.",
      ]);
      expect(reports.some((line) => /Preserved|Recovering PR run 12/.test(line))).toBe(false);
      expect(writes).toEqual([
        "/repos/fixture/waitron/actions/runs/13/force-cancel",
        "/repos/fixture/waitron/actions/runs/13/rerun",
      ]);
    },
  );
  it("keeps the full-server skip after a run-list error", async () => {
    const f = planner(),
      reports = [];
    await health.healthCommand(
      "recover-planners",
      {
        ...f.options,
        capacity: { observedAt: now, slots: 6, serverRunning: 6 },
        request: () => {
          throw new Error("list refused");
        },
      },
      { report: (line) => reports.push(line) },
    );
    expect(reports).toEqual([
      "Planner rescue skipped: server is full in a fresh capacity snapshot.",
      "Planner diagnostics unavailable: list refused",
      "No planner was retried.",
    ]);
  });
  it.each(["marked", "retry"])("rescues before reading %s diagnostics", async (kind) => {
    const { f, request } = pair(),
      reports = [],
      events = [];
    if (kind === "retry") {
      f.run.run_attempt = f.job.run_attempt = 2;
      f.job.labels = ["self-hosted", "dt-42-12-2-changes-1"];
    }
    const read = (path, options) => {
      if (path.includes("/runs/12/") && path.includes("/jobs?")) events.push("diagnostic job read");
      if (options?.method) events.push(path);
      return request(path, options);
    };
    await health.healthCommand(
      "recover-planners",
      { ...f.options, hostedAttempts: kind === "marked" ? { 12: 2 } : {}, request: read },
      { report: (line) => reports.push(line) },
    );
    expect(events).toEqual([
      "/repos/fixture/waitron/actions/runs/13/force-cancel",
      "/repos/fixture/waitron/actions/runs/13/rerun",
      "diagnostic job read",
    ]);
    expect(reports).toContain(
      kind === "retry"
        ? "Planner rescue skipped: run=12 attempt=2 job=123; retry run."
        : "Planner rescue skipped: run=12 attempt=1 job=123; run marked for hosted recovery.",
    );
  });
  it.each(["incomplete", "refused"])(
    "retains the ordinary planner failure for a %s job read",
    async (kind) => {
      const f = planner(),
        reports = [];
      replyJobs(f, () => {
        if (kind === "refused") throw new Error("read refused");
        return { total_count: 2, jobs: [] };
      });
      const command = health.healthCommand("recover-planners", f.options, {
        report: (line) => reports.push(line),
      });
      if (kind === "refused") await expect(command).rejects.toThrow("read refused");
      else {
        await command;
        expect(reports).toHaveLength(1);
        expect(reports[0]).toMatch(/^Server inventory unavailable; planner recovery stopped:/);
      }
      expect(f.calls.filter(([, options]) => options.method)).toEqual([]);
    },
  );
  it("explains the fresh full-capacity skip", async () => {
    const f = planner(),
      reports = [];
    f.options.capacity = { observedAt: now, slots: 6, serverRunning: 6 };
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(reports.join("\n")).toMatch(/full.*snapshot/);
  });
  it.each([
    [
      "skips planner rescue while every usable slot is occupied",
      { serverSlots: 12, serverRunning: 12 },
      true,
    ],
    [
      "rescues planners while one usable slot is occupied",
      { serverSlots: 12, serverRunning: 1 },
      false,
    ],
    ["rescues planners when an older controller shows jobs running", { serverRunning: 12 }, false],
  ])("%s during a quota hold", async (_case, fields, full) => {
    const f = planner(),
      reports = [];
    f.options.capacity = { observedAt: now, slots: 0, serverWaiting: 0, ...fields };
    await health.healthCommand("recover-planners", f.options, {
      report: (line) => reports.push(line),
    });
    expect(
      reports.includes("Planner rescue skipped: server is full in a fresh capacity snapshot."),
    ).toBe(full);
    expect(f.calls.filter(([, options]) => options?.method).map(([path]) => path)).toEqual(
      full
        ? []
        : [
            "/repos/fixture/waitron/actions/runs/12/force-cancel",
            "/repos/fixture/waitron/actions/runs/12/rerun",
          ],
    );
  });
  it.each(["check", "probe"])("keeps malformed recovery markers out of %s", async (command) => {
    const f = fixture(),
      directory = mkdtempSync(tmpdir() + "/planner-marker-");
    f.job.runner_id = 8;
    try {
      await expect(
        health.main(
          command,
          {
            GITHUB_REPOSITORY: "fixture/waitron",
            GITHUB_REPOSITORY_ID: "42",
            HOSTED_ATTEMPTS: "{",
            GITHUB_STEP_SUMMARY: directory + "/summary",
          },
          f.request,
        ),
      ).resolves.toBeUndefined();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it.each([
    ["planning job is missing or its label changed", { labels: [] }],
    ["planning job did not complete as cancelled", { conclusion: "failure" }],
    ["cancelled planning job age is unknown or below five minutes", { started_at: date(1) }],
  ])("requires intervention after cancellation when the %s", async (reason, change) => {
    const f = planner(),
      reports = [],
      request = f.options.request;
    let cancelledPullReads = 0;
    f.options.report = (line) => reports.push(line);
    f.options.request = async (path, options) => {
      if (path.endsWith("/pulls/7") && !f.job.labels.length && ++cancelledPullReads > 1)
        throw new Error("HTTP 503");
      const reply = await request(path, options);
      if (path.endsWith("/force-cancel")) Object.assign(f.job, change);
      return reply;
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow(
      /Cancelled PR run 12.*intervention/,
    );
    expect(reports).toContain(
      `Planner rescue skipped: run=12 attempt=1 job=123; post-cancel verification: ${reason}.`,
    );
    expect(f.calls.some(([path]) => path.endsWith("/rerun"))).toBe(false);
    expect(f.run.run_attempt).toBe(1);
  });
  it("reports an interrupted cancelled PR for a person without resuming it from history", async () => {
    const f = planner(),
      request = f.options.request;
    f.options.request = async (path, options) => {
      if (path.endsWith("/rerun")) throw new Error("connection lost");
      return request(path, options);
    };
    await expect(health.recoverServer(f.options)).rejects.toThrow(
      /Cancelled PR run 12.*intervention.*connection lost/,
    );
    expect(f.run.status).toBe("completed");
    expect((await health.recoverServer(f.options)).retried).toEqual([]);
    expect(f.run.run_attempt).toBe(1);
  });
});
