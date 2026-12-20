import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  githubRequest,
  healthCommand,
  main,
  serverRoute,
  serverHealth,
} from "./ci-server-health.mjs";

const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
function workflowEnvironment(capacity) {
  const step = workflow.match(/^ {6}- id: server-route\n((?: {8}[^\n]*\n|[ \t]*\n)+)/m)?.[1];
  const condition = step.match(/^ {8}if: (.+)$/m)?.[1] ?? "true";
  expect(runInNewContext(condition, { vars: { DISPOSABLE_TESTS_MODE: "hosted" } })).toBe(true);
  const expression = workflow.match(/^ {10}CAPACITY: \$\{\{ (.+) \}\}$/m)?.[1];
  expect(expression).toBe("vars.DISPOSABLE_TESTS_CAPACITY");
  return {
    CAPACITY: runInNewContext(expression, { vars: { DISPOSABLE_TESTS_CAPACITY: capacity } }),
  };
}

function fixture(running = 0, queued = 0) {
  const run = {
    id: 50,
    run_attempt: 2,
    head_sha: "b".repeat(40),
    repository: { id: 42 },
    head_repository: { id: 99 },
    event: "pull_request",
  };
  const jobs = Array.from({ length: running + queued }, (_, index) => ({
    id: index + 1,
    run_id: 50,
    run_attempt: 2,
    head_sha: run.head_sha,
    status: index < running ? "in_progress" : "queued",
    runner_id: index < running ? index + 1 : 0,
    labels: ["ubuntu-latest"],
  }));
  const calls = [];
  const options = {
    repository: "fixture/waitron",
    repositoryId: 42,
    runId: 51,
    attempt: 1,
    capacity: { observedAt: 1, slots: 6, serverRunning: 6, serverWaiting: 0 },
    request: async (path, requestOptions) => {
      calls.push([path, requestOptions]);
      if (path.includes("/workflows/ci.yml/runs?")) return { total_count: 0, workflow_runs: [] };
      if (path.includes("/actions/runs?"))
        return {
          total_count: path.includes("status=in_progress") ? 1 : 0,
          workflow_runs: path.includes("status=in_progress") ? [run] : [],
        };
      if (path.includes("/runs/50/attempts/2/jobs?")) {
        const params = new URL("https://fixture.test" + path).searchParams;
        const page = Number(params.get("page")),
          size = Number(params.get("per_page"));
        return { total_count: jobs.length, jobs: jobs.slice((page - 1) * size, page * size) };
      }
      throw new Error("Unexpected request " + path);
    },
  };
  return { options, jobs, run, calls };
}

function showInHealthInventory(options, run) {
  run.head_repository.id = options.repositoryId;
  const read = options.request;
  options.request = (path, requestOptions) => {
    if (path.includes("/workflows/ci.yml/runs?status=in_progress"))
      return { total_count: 1, workflow_runs: [run] };
    if (path.includes("/actions/runs?")) throw new Error("Unexpected hosted queue read");
    return read(path, requestOptions);
  };
}

function labelServerJobs(jobs) {
  for (const job of jobs) job.labels = ["self-hosted", `dt-42-50-2-test-server-${job.id}`];
}

describe("queue-pressure routing", () => {
  it("fills free server slots without reading GitHub queue pressure on the first attempt", async () => {
    const { options } = fixture();
    options.capacity = { observedAt: 1, slots: 12, serverRunning: 6, serverWaiting: 1 };
    const read = options.request;
    options.request = async (path, requestOptions) => {
      if (!path.includes("/workflows/ci.yml/runs?")) throw new Error("GitHub queue unavailable");
      return read(path, requestOptions);
    };
    options.families = [
      { id: "typecheck", count: 1, enabled: true },
      { id: "root-guards", count: 1, enabled: true },
      { id: "lint", count: 1, enabled: true },
      { id: "test-server", count: 24, enabled: true },
      { id: "test-server-stream", count: 1, enabled: true },
    ];
    const outputs = [];
    await healthCommand("route", options, {
      output: (line) => outputs.push(line),
      report: () => {},
    });
    expect(outputs).toContain("server_route=hosted");
    expect(outputs).toContain("server_route_attempt=1");
    expect(outputs).toContain(
      'server_jobs={"typecheck":1,"root-guards":1,"lint":1,"test-server":2}',
    );
  });

  it("places no more of a family on the server than its server limit", async () => {
    const { options } = fixture();
    options.capacity = { observedAt: 1, slots: 40, serverRunning: 0, serverWaiting: 0 };
    options.families = [
      { id: "test-till", count: 12, server: 9, matrix: true, enabled: true },
      { id: "test-dashboard", count: 6, matrix: true, enabled: true },
    ];
    const outputs = [];
    await healthCommand("route", options, {
      output: (line) => outputs.push(line),
      report: () => {},
    });
    expect(outputs).toContain('server_jobs={"test-till":9,"test-dashboard":6}');
  });

  it("counts no more of a family as server jobs than its server limit", async () => {
    const { options } = fixture();
    options.now = 2;
    options.capacity = {
      observedAt: 1,
      slots: 40,
      serverRunning: 0,
      serverWaiting: 0,
      hostedRunning: 0,
      hostedWaiting: 0,
    };
    options.families = [{ id: "test-till", count: 12, server: 9, matrix: true, enabled: true }];

    const answer = await serverRoute(options);
    expect(answer.serverJobLimit).toBe(9);
    expect(answer.reason).toContain("9 of 12 jobs on server");
  });

  it.each([
    [
      20,
      19,
      {
        "test-server": 24,
        "test-server-stream": 1,
        "test-ui": 1,
        "test-till": 7,
        "bundle-smoke": 1,
      },
    ],
    [19, 19, { "test-server": 24, "test-server-stream": 1 }],
    [20, 0, { "test-server": 18 }],
  ])(
    "places a new batch with spare server slots and %i running, %i waiting on GitHub",
    async (hostedRunning, hostedWaiting, selected) => {
      const { options, run, jobs } = fixture(1);
      showInHealthInventory(options, run);
      labelServerJobs(jobs);
      options.now = Date.parse("2026-12-02T05:33:25Z");
      options.capacity = {
        observedAt: options.now - 49_993,
        slots: 12,
        serverRunning: 1,
        serverWaiting: 0,
        hostedRunning,
        hostedWaiting,
      };
      options.families = [
        { id: "typecheck", count: 1, enabled: true },
        { id: "root-guards", count: 1, enabled: true },
        { id: "lint", count: 1, enabled: true },
        { id: "test-server", count: 24, enabled: true },
        { id: "test-server-stream", count: 1, enabled: true },
        { id: "test-ui", count: 1, enabled: true },
        { id: "test-till", count: 7, enabled: true },
        { id: "bundle-smoke", count: 1, enabled: true },
      ];
      const outputs = [];
      await healthCommand("route", options, {
        output: (line) => outputs.push(line),
        report: () => {},
      });
      expect(outputs.find((line) => line.startsWith("server_jobs="))).toBe(
        `server_jobs=${JSON.stringify({ typecheck: 1, "root-guards": 1, lint: 1, ...selected })}`,
      );
    },
  );

  it.each([
    [37, 11, 1, 16],
    [80, 11, 1, 32],
    [80, 11, 19, 39],
    [80, 1, 1, 39],
  ])(
    "bounds a batch of %i jobs with %i server slots occupied and %i jobs waiting on a full GitHub",
    async (batch, serverRunning, hostedWaiting, selected) => {
      const { options } = fixture();
      options.now = 2;
      options.capacity = {
        observedAt: 1,
        slots: 12,
        serverRunning,
        serverWaiting: 0,
        hostedRunning: 20,
        hostedWaiting,
      };
      options.families = [{ id: "test-server", count: batch, enabled: true }];

      expect((await serverRoute(options)).serverJobLimit).toBe(selected);
    },
  );

  it.each([
    ["a first batch", true],
    ["a later attempt", false],
  ])(
    "sends %s to GitHub while the server offers no slots and jobs run",
    async (_case, firstBatch) => {
      const { options } = fixture();
      options.now = 2;
      options.capacity = {
        observedAt: 1,
        slots: 0,
        serverRunning: 12,
        serverWaiting: 0,
        hostedRunning: 0,
        hostedWaiting: 0,
      };
      if (firstBatch) options.families = [{ id: "test-server", count: 30, enabled: true }];
      else options.attempt = 2;

      const answer = await serverRoute(options);
      expect(answer.route).toBe("hosted");
      expect(answer.serverJobLimit).toBe(firstBatch ? 0 : undefined);
    },
  );

  it.each([
    ["a lively hosted queue", [20, 39], 1_000, 0, 31],
    ["earlier server assignments visible in the queue", [20, 39], 1_000, 25, 16],
    ["a full batch worth moving", [20, 119], 1_000, 0, 45],
    ["a quiet GitHub pool", [0, 0], 1_000, 0, 9],
    ["missing hosted waiting count", [20, undefined], 1_000, 0, 0],
    ["unreadable hosted running count", [null, 39], 1_000, 0, 0],
    ["negative hosted running count", [-1, 39], 1_000, 0, 0],
    ["an expired snapshot", [20, 39], 300_000, 0, 0],
    ["a future snapshot", [20, 39], -1, 0, 0],
  ])("places first-batch jobs with %s", async (_case, hosted, age, visible, selected) => {
    const [hostedRunning, hostedWaiting] = hosted;
    const { options, run, jobs } = fixture(visible ? 12 : 0, visible);
    options.now = Date.parse("2026-01-01T00:10:00Z");
    options.capacity = {
      observedAt: options.now - age,
      slots: 12,
      serverRunning: 12,
      serverWaiting: 1,
      hostedRunning,
      hostedWaiting,
    };
    options.families = [
      { id: "typecheck", count: 1, enabled: true },
      { id: "test-server", count: 24, enabled: true },
      { id: "test-server-stream", count: 1, enabled: true },
      { id: "test-ui", count: 1, enabled: true },
      { id: "test-till", count: 7, enabled: true },
      { id: "test-dashboard", count: 6, enabled: true },
      { id: "test-venue-service", count: 4, enabled: true },
      { id: "bundle-smoke", count: 1, enabled: true },
      { id: "test-heavy", count: 3, enabled: false },
    ];
    labelServerJobs(jobs);
    for (const job of jobs) job.created_at = "2026-01-01T00:09:00Z";
    if (visible) jobs[12].status = "pending";
    showInHealthInventory(options, run);
    const outputs = [];
    await healthCommand("route", options, {
      output: (line) => outputs.push(line),
      report: () => {},
    });
    expect(outputs).toContain("server_route=hosted");
    const expected = {
      0: {},
      9: { typecheck: 1, "test-server": 8 },
      16: { typecheck: 1, "test-server": 15 },
      31: {
        typecheck: 1,
        "test-server": 24,
        "test-server-stream": 1,
        "test-ui": 1,
        "test-till": 4,
      },
      45: Object.fromEntries(
        options.families
          .filter((family) => family.enabled)
          .map((family) => [family.id, family.count]),
      ),
    };
    expect(outputs).toContain(`server_jobs=${JSON.stringify(expected[selected])}`);
  });

  it.each([
    ["six admitted jobs being prepared", 6, 0, 6],
    ["six admitted jobs and two new jobs waiting", 8, 0, 4],
    ["six admitted jobs with one runner assigned", 6, 1, 6],
  ])("fills free server slots with %s", async (_case, visible, runnerId, selected) => {
    const { options, run, jobs } = fixture(0, visible);
    showInHealthInventory(options, run);
    labelServerJobs(jobs);
    jobs[0].runner_id = runnerId;
    options.now = 2;
    options.capacity = {
      observedAt: 1,
      slots: 12,
      serverRunning: 6,
      serverWaiting: 0,
      hostedRunning: 0,
      hostedWaiting: 0,
    };
    options.families = [{ id: "test-server", count: 10, enabled: true }];

    expect((await serverRoute(options)).serverJobLimit).toBe(selected);
  });

  it("keeps two successive batches balanced as both queues grow between snapshots", async () => {
    const { options, run, jobs } = fixture(32, 49);
    showInHealthInventory(options, run);
    labelServerJobs(jobs.slice(0, 12));
    const firstBatch = jobs.splice(36);
    for (const job of jobs.slice(32)) job.status = "completed";
    labelServerJobs(firstBatch.slice(0, 17));
    options.now = 2;
    options.capacity = {
      observedAt: 1,
      slots: 12,
      serverRunning: 12,
      serverWaiting: 0,
      hostedRunning: 20,
      hostedWaiting: 0,
    };
    options.families = [{ id: "test-server", count: 45, enabled: true }];

    expect((await serverRoute(options)).serverJobLimit).toBe(17);
    jobs.push(...firstBatch);
    expect((await serverRoute({ ...options, runId: 52 })).serverJobLimit).toBe(17);
  });

  it("fills free server slots even when GitHub has less work per slot", async () => {
    const { options } = fixture();
    options.now = 2;
    options.capacity = {
      observedAt: 1,
      slots: 12,
      serverRunning: 11,
      serverWaiting: 0,
      hostedRunning: 0,
      hostedWaiting: 0,
    };
    options.families = [
      { id: "typecheck", count: 1, enabled: true },
      { id: "lint", count: 1, enabled: true },
    ];
    const outputs = [];
    await healthCommand("route", options, {
      output: (line) => outputs.push(line),
      report: () => {},
    });
    expect(outputs).toContain('server_jobs={"typecheck":1}');
  });

  it.each([
    ["one stalled job", 1, 299_999, 11],
    ["capacity observed at the decision time", 1, 0, 11],
    ["twelve stalled jobs", 12, 1_000, 0],
    ["stale capacity", 1, 300_000, 0],
    ["future capacity", 1, -1, 0],
    ["missing capacity", 1, null, 0],
  ])("assigns first-batch jobs with %s", async (_case, waiting, age, selected) => {
    const { options, run, jobs } = fixture(0, waiting);
    run.head_repository.id = 42;
    options.now = Date.parse("2026-01-01T00:10:00Z");
    options.capacity =
      age === null
        ? undefined
        : {
            observedAt: options.now - age,
            slots: 12,
            serverRunning: 0,
            serverWaiting: waiting,
            hostedRunning: 20,
            hostedWaiting: 119,
          };
    options.families = [{ id: "test-server", count: 24, enabled: true }];
    for (const [index, job] of jobs.entries()) {
      job.labels = ["self-hosted", `dt-42-50-2-test-server-${index + 1}`];
      job.created_at = "2026-01-01T00:00:00Z";
    }
    const read = options.request;
    options.request = (path, requestOptions) =>
      path.includes("/workflows/ci.yml/runs?status=in_progress")
        ? { total_count: 1, workflow_runs: [run] }
        : read(path, requestOptions);
    const outputs = [],
      reports = [];
    await healthCommand("route", options, {
      output: (line) => outputs.push(line),
      report: (line) => reports.push(line),
    });
    expect(outputs).toContain(
      selected ? `server_jobs={"test-server":${selected}}` : "server_jobs={}",
    );
    expect(reports.join("\n")).toContain("server work has waited five minutes in runs 50");
    if (age === null) expect(reports.join("\n")).toContain("CI capacity could not be verified");
  });

  it("logs the whole route on a fresh rerun without a first-batch candidate list", async () => {
    const { options, run } = fixture(20);
    const read = options.request;
    options.attempt = 2;
    options.families = [{ id: "lint", count: 1, enabled: true }];
    options.request = async (path, requestOptions) => {
      if (path.endsWith("/runs/51")) return { ...run, id: 51, head_repository: { id: 42 } };
      if (path.includes("/runs/51/attempts/1/jobs?")) return { total_count: 0, jobs: [] };
      return read(path, requestOptions);
    };
    const reports = [];
    await healthCommand("route", options, {
      output: () => {},
      report: (line) => reports.push(line),
    });
    expect(reports.join("\n")).toContain("CI route: server;");
    expect(reports.join("\n")).not.toContain("CI server job candidates:");
  });

  it.each(["health", "hosted"])(
    "routes past an old queued-list mismatch in the %s read but refuses differing fresh rows",
    async (scope) => {
      const f = fixture(20),
        request = f.options.request,
        now = Date.parse("2026-11-14T09:20:00Z"),
        cutoff = "2026-11-13T09:20:00.000Z",
        oldRun = {
          ...f.run,
          id: 49,
          head_repository: { id: 42 },
          status: "queued",
          created_at: "2026-11-11T20:00:00Z",
        },
        freshRun = {
          ...f.run,
          id: 52,
          head_repository: { id: 42 },
          status: "queued",
          created_at: "2026-11-14T09:18:00Z",
        };
      f.options.now = now;
      let missingFresh = false,
        missingReads = 0;
      const recentReads = [];
      f.options.request = async (path, options) => {
        if (
          path.includes("/runs?status=queued") &&
          path.includes("/workflows/ci.yml/") === (scope === "health")
        ) {
          const params = new URL("https://fixture.test" + path).searchParams;
          const recent = params.get("created") === ">=" + cutoff;
          if (recent) recentReads.push(path);
          if (missingFresh && params.get("page") === "1") missingReads++;
          const row = recent ? freshRun : oldRun;
          return {
            total_count: recent && !missingFresh ? 1 : 2,
            workflow_runs:
              params.get("page") === "1"
                ? [{ ...row, id: missingFresh && missingReads === 2 ? 53 : row.id }]
                : [],
          };
        }
        if (path.includes("/runs/52/attempts/2/jobs?")) return { total_count: 0, jobs: [] };
        return request(path, options);
      };
      const outputs = [],
        reports = [];
      await healthCommand("route", f.options, {
        output: (line) => outputs.push(line),
        report: (line) => reports.push(line),
      });
      expect(outputs).toEqual(["server_route=server"]);
      expect(recentReads).toHaveLength(1);
      expect(reports.join("\n")).not.toContain("CI_ROUTE_BLIND");

      missingFresh = true;
      outputs.length = 0;
      reports.length = 0;
      await healthCommand("route", f.options, {
        output: (line) => outputs.push(line),
        report: (line) => reports.push(line),
      });
      expect(outputs).toEqual(["server_route=hosted"]);
      expect(reports.join("\n")).toContain("CI_ROUTE_BLIND run=51 attempt=1");
      expect(reports.join("\n")).toContain("empty page after 1 of 2");
    },
  );

  it.each([
    [6, "hosted", "server"],
    [0, "hosted", "hosted"],
    [6, "health", "hosted"],
  ])(
    "routes idle capacity with %i slots and unreadable %s inventory to %s",
    async (slots, fault, route) => {
      const f = fixture(),
        request = f.options.request,
        outputs = [];
      f.options.capacity = { observedAt: 1, slots, serverRunning: 0, serverWaiting: 0 };
      f.options.request = async (path, options) => {
        if (path.includes(fault === "health" ? "/workflows/ci.yml/runs?" : "/actions/runs?"))
          return { total_count: 1, workflow_runs: [] };
        return request(path, options);
      };
      await healthCommand("route", f.options, {
        output: (line) => outputs.push(line),
        report: () => {},
      });
      expect(outputs).toEqual([`server_route=${route}`]);
    },
  );

  it.each([
    [0, 0, 6, 0, 0, "server"],
    [0, 1, 6, 0, 0, "hosted"],
    [6, 0, 6, 19, 0, "hosted"],
    [1, 5, 6, 20, 0, "server"],
    [6, 12, 6, 0, 1, "hosted"],
    [0, 3, 6, 20, 43, "server"],
    [0, 0, 0, 20, 0, "hosted"],
  ])(
    "compares server %i + %i over %i with hosted %i + %i",
    async (serverRunning, serverWaiting, slots, running, waiting, route) => {
      const f = fixture(running, waiting);
      f.options.capacity = { observedAt: 1, slots, serverRunning, serverWaiting };
      expect((await serverRoute(f.options)).route).toBe(route);
      expect(f.calls.every(([, options]) => !options?.method)).toBe(true);
    },
  );

  it("uses measured hosted capacity after one transient API failure", async () => {
    const f = fixture(),
      request = f.options.request,
      outputs = [],
      reports = [];
    let failed = false;
    f.options.request = async (path, options) => {
      const body = await request(path, options);
      return githubRequest(path, options, () => {
        if (!failed) {
          failed = true;
          throw Object.assign(new Error("HTTP 502"), { stderr: "gh: Bad Gateway (HTTP 502)" });
        }
        return JSON.stringify(body);
      });
    };
    await healthCommand("route", f.options, {
      output: (line) => outputs.push(line),
      report: (line) => reports.push(line),
    });
    expect(outputs).toEqual(["server_route=hosted"]);
    expect(reports.join("\n")).toContain("6 running, 0 queued / 6 slots");
    expect(reports.join("\n")).not.toContain("could not be verified");
  });

  it.each([
    ["health", 2, ["CI_ROUTE_BLIND run=51 attempt=2"]],
    ["capacity", 1, ["CI_ROUTE_BLIND run=51 attempt=1"]],
    ["measured", 1, []],
  ])(
    "logs one identified BLIND decision only for unreadable %s inputs",
    async (fault, attempt, expected) => {
      const f = fixture(),
        reports = [];
      f.options.attempt = attempt;
      if (fault === "health")
        f.options.request = async () => {
          throw new Error("HTTP 502");
        };
      if (fault === "capacity") f.options.capacity = undefined;
      await healthCommand("route", f.options, {
        output: () => {},
        report: (line) => reports.push(line),
      });
      expect(reports.filter((line) => line.startsWith("CI_ROUTE_BLIND "))).toEqual(expected);
    },
  );

  it("includes its own running changes job when resolving a tie", async () => {
    const f = fixture(19),
      request = f.options.request;
    const own = { ...f.run, id: 51, head_repository: { id: 42 } };
    f.options.request = async (path, options) => {
      if (path.includes("/actions/runs?status=in_progress"))
        return { total_count: 2, workflow_runs: [f.run, own] };
      if (path.includes("/runs/51/attempts/2/jobs?"))
        return { total_count: 1, jobs: [{ ...f.jobs[0], id: 99, run_id: 51, name: "changes" }] };
      return request(path, options);
    };
    expect((await serverRoute(f.options)).route).toBe("server");
  });
  it.each([
    [0, 0, "hosted"],
    [19, 0, "hosted"],
    [20, 0, "server"],
    [21, 0, "server"],
    [0, 1, "hosted"],
    [19, 1, "server"],
  ])("routes %i running and %i queued hosted jobs to %s", async (running, queued, expected) => {
    const f = fixture(running, queued);
    const answer = await serverRoute(f.options);
    expect(answer.route).toBe(expected);
    expect(answer.reason).toContain(`${running} running`);
    expect(answer.reason).toContain(`${queued} queued`);
    expect(f.calls.every(([, options]) => !options?.method)).toBe(true);
  });

  it.each(["pending", "waiting", "requested"])("counts hosted %s work", async (status) => {
    const f = fixture(19, 1);
    f.jobs[19].status = status;
    expect((await serverRoute(f.options)).route).toBe("server");
  });
  it("names the chosen side in its summary", async () => {
    const f = fixture(20),
      reports = [];
    await healthCommand("route", f.options, {
      output: () => {},
      report: (line) => reports.push(line),
    });
    expect(reports.join("\n")).toContain("CI route: server");
  });
  it.each([
    "not JSON",
    "{}",
    "null",
    JSON.stringify({ observedAt: 1, slots: -1, serverRunning: 0, serverWaiting: 0 }),
    JSON.stringify({ slots: 6, serverRunning: 1, serverWaiting: 5 }),
    JSON.stringify({ observedAt: 1, slots: 6, serverRunning: 1, serverWaiting: 5 }),
  ])("reads the workflow capacity variable: %s", async (capacity) => {
    const f = fixture(20),
      directory = mkdtempSync(tmpdir() + "/route-capacity-");
    try {
      await main(
        "route",
        {
          GITHUB_REPOSITORY: "fixture/waitron",
          GITHUB_REPOSITORY_ID: "42",
          GITHUB_RUN_ID: "51",
          GITHUB_RUN_ATTEMPT: "1",
          GITHUB_OUTPUT: directory + "/output",
          GITHUB_STEP_SUMMARY: directory + "/summary",
          ...workflowEnvironment(capacity),
        },
        f.options.request,
      );
      expect(readFileSync(directory + "/output", "utf8")).toBe(
        capacity.startsWith('{"observedAt":1,"slots":6')
          ? "server_route=server\n"
          : "server_route=hosted\n",
      );
      expect(readFileSync(directory + "/summary", "utf8")).toContain(
        capacity.startsWith('{"observedAt":1,"slots":6') ? "snapshot age" : "could not be verified",
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    [{}, "server"],
    [{ serverWaiting: 1 }, "hosted"],
    [{ serverRunning: 6 }, "hosted"],
    [{ mutationFree: 0 }, "hosted"],
    [{ mutationFree: undefined }, "hosted"],
    [{ observedAt: 700_000 }, "hosted"],
    [{ observedAt: 1_000_001 }, "hosted"],
    [null, "hosted"],
  ])("places a mutation shard only with live spare capacity %j", async (changes, route) => {
    const output = [];
    const capacity = {
      slots: 6,
      serverRunning: 5,
      serverWaiting: 0,
      mutationFree: 1,
      observedAt: 700_001,
      ...changes,
    };
    await healthCommand(
      "mutation-route",
      { now: 1_000_000 },
      {
        refreshCapacity: async () => ({ live: changes !== null, read: () => capacity }),
        output: (line) => output.push(line),
        report: () => {},
      },
    );
    expect(output).toEqual([`server_route=${route}`]);
  });

  it("counts all hosted jobs when GitHub refuses job pages over 30 records", async () => {
    const f = fixture(61),
      request = f.options.request;
    f.options.request = async (path, options) => {
      if (
        path.includes("/jobs?") &&
        Number(new URL("https://fixture.test" + path).searchParams.get("per_page")) > 30
      )
        throw new Error("HTTP 502 oversized job page");
      return request(path, options);
    };
    const answer = await serverRoute(f.options);
    expect(answer.route).toBe("server");
    expect(answer.reason).toContain("61 running, 0 queued");
    expect(f.calls.filter(([path]) => path.includes("/jobs?"))).toHaveLength(3);
  });

  it("skips the hosted capacity scan after health inventory becomes uncertain", async () => {
    const f = fixture(),
      request = f.options.request;
    f.options.request = async (path, options) => {
      if (path.includes("/workflows/ci.yml/runs?")) throw new Error("HTTP 502 health inventory");
      return request(path, options);
    };
    expect((await serverRoute(f.options)).route).toBe("hosted");
    expect(f.calls.filter(([path]) => path.includes("/actions/runs?"))).toHaveLength(0);
  });

  it("counts hosted work in a run visible only in the queued run list", async () => {
    const f = fixture(0, 1),
      request = f.options.request;
    f.options.request = async (path, options) =>
      path.includes("/actions/runs?")
        ? {
            total_count: path.includes("status=queued") ? 1 : 0,
            workflow_runs: path.includes("status=queued") ? [f.run] : [],
          }
        : request(path, options);
    expect((await serverRoute(f.options)).route).toBe("hosted");
  });

  it("counts a run only once when it moves between active run lists", async () => {
    const f = fixture(19),
      request = f.options.request;
    f.options.request = async (path, options) =>
      path.includes("/actions/runs?")
        ? { total_count: 1, workflow_runs: [f.run] }
        : request(path, options);
    const answer = await serverRoute(f.options);
    expect(answer.route).toBe("hosted");
    expect(answer.reason).toContain("19 running, 0 queued");
  });

  it("uses hosted when hosted capacity names a different repository", async () => {
    const f = fixture(20),
      outputs = [],
      reports = [];
    f.run.repository.id = 99;
    await healthCommand("route", f.options, {
      output: (line) => outputs.push(line),
      report: (line) => reports.push(line),
    });
    expect(outputs).toEqual(["server_route=hosted"]);
    expect(reports[0]).toContain("Foreign hosted run inventory");
  });

  it("ignores self-hosted, completed and jobs without assigned runner labels", async () => {
    const f = fixture(19);
    for (const job of [
      { status: "queued", labels: ["self-hosted", "custom"] },
      { status: "in_progress", labels: ["self-hosted", "custom"] },
      { status: "completed", labels: ["ubuntu-latest"] },
      { status: "queued", labels: [] },
    ])
      f.jobs.push({ ...f.jobs[0], id: f.jobs.length + 1, ...job });
    expect((await serverRoute(f.options)).route).toBe("hosted");
  });

  it("reads later job pages before deciding that GitHub has room", async () => {
    const f = fixture();
    f.jobs.push(
      ...Array.from({ length: 100 }, (_, index) => ({
        id: index + 1,
        run_id: 50,
        run_attempt: 2,
        head_sha: f.run.head_sha,
        status: "completed",
        runner_id: 1,
        labels: ["ubuntu-latest"],
      })),
      ...Array.from({ length: 20 }, (_, index) => ({
        ...f.jobs[0],
        id: 101 + index,
        run_id: 50,
        run_attempt: 2,
        head_sha: f.run.head_sha,
        status: "queued",
        runner_id: 0,
        labels: ["ubuntu-latest"],
      })),
    );
    expect((await serverRoute(f.options)).route).toBe("server");
  });

  it.each(["HTTP 502", "empty page"])(
    "isolates one run's %s and still checks readable server work",
    async (fault) => {
      const f = fixture(),
        request = f.options.request;
      f.run.head_repository.id = 42;
      const readable = { ...f.run, id: 60, run_attempt: 1 };
      let stalled = false;
      f.options.request = async (path, options) => {
        if (path.includes("/workflows/ci.yml/runs?"))
          return {
            total_count: path.includes("status=in_progress") ? 2 : 0,
            workflow_runs: path.includes("status=in_progress") ? [f.run, readable] : [],
          };
        if (path.includes("/runs/50/attempts/2/jobs?")) {
          if (fault === "HTTP 502") throw new Error(fault);
          return { total_count: 1, jobs: [] };
        }
        if (path.includes("/runs/60/attempts/1/jobs?")) {
          f.calls.push([path, options]);
          return {
            total_count: stalled ? 1 : 0,
            jobs: stalled
              ? [
                  {
                    id: 600,
                    run_id: 60,
                    run_attempt: 1,
                    head_sha: readable.head_sha,
                    status: "queued",
                    runner_id: 0,
                    labels: ["self-hosted", "dt-42-60-1-lint-1"],
                    started_at: "2026-01-01T00:00:00Z",
                  },
                ]
              : [],
          };
        }
        return request(path, options);
      };
      const answer = await serverRoute(f.options);
      expect(answer.route).toBe("hosted");
      expect(answer.reason).toMatch(/could not be verified|unavailable/i);
      expect(f.calls.some(([path]) => path.includes("/runs/60/attempts/1/jobs?"))).toBe(true);
      stalled = true;
      const knownStall = await serverRoute(f.options);
      expect(knownStall.route).toBe("hosted");
      expect(knownStall.reason).toContain("could not be verified");
      expect(f.calls.every(([, options]) => !options?.method)).toBe(true);

      f.options.now = Date.parse("2026-01-01T00:10:00Z");
      f.options.capacity = {
        observedAt: f.options.now,
        slots: 12,
        serverRunning: 0,
        serverWaiting: 1,
      };
      f.options.families = [{ id: "test-server", count: 24, enabled: true }];
      const firstBatch = await serverRoute(f.options);
      expect(firstBatch.serverJobLimit).toBeUndefined();
      expect(firstBatch.reason).toContain("server work has waited five minutes in runs 60");
      expect(firstBatch.reason).toContain("Other CI inventory could not be verified");
    },
  );

  it.each(["own run", "previous attempt"])(
    "still checks readable stalls after a retry's %s read fails",
    async (fault) => {
      const f = fixture(),
        request = f.options.request;
      f.run.head_repository.id = 42;
      let stalled = false;
      f.options.runId = 50;
      f.options.attempt = 3;
      f.options.request = async (path, options) => {
        if (path.endsWith("/runs/50")) {
          if (fault === "own run") throw new Error("HTTP 502 own run");
          return f.run;
        }
        if (path.includes("/runs/50/attempts/2/jobs?"))
          throw new Error("HTTP 502 previous attempt");
        if (path.includes("/workflows/ci.yml/runs?"))
          return {
            total_count: path.includes("status=in_progress") ? 1 : 0,
            workflow_runs: path.includes("status=in_progress")
              ? [{ ...f.run, id: 60, run_attempt: 1 }]
              : [],
          };
        if (path.includes("/runs/60/attempts/1/jobs?"))
          return {
            total_count: stalled ? 1 : 0,
            jobs: stalled
              ? [
                  {
                    id: 600,
                    run_id: 60,
                    run_attempt: 1,
                    head_sha: f.run.head_sha,
                    status: "queued",
                    runner_id: 0,
                    labels: ["self-hosted", "dt-42-60-1-lint-1"],
                    started_at: "2026-01-01T00:00:00Z",
                  },
                ]
              : [],
          };
        return request(path, options);
      };
      for (const expectedBlind of [1, 0]) {
        const outputs = [],
          reports = [];
        await healthCommand("route", f.options, {
          output: (line) => outputs.push(line),
          report: (line) => reports.push(line),
        });
        expect(outputs).toEqual(["server_route=hosted"]);
        expect(reports[0]).toContain("could not be verified");
        expect(reports.filter((line) => line.startsWith("CI_ROUTE_BLIND "))).toHaveLength(
          expectedBlind,
        );
        stalled = true;
      }
    },
  );

  it.each(["empty page", "changed count"])(
    "uses only a fresh whole inventory after a transient %s",
    async (fault) => {
      const f = fixture(20),
        request = f.options.request,
        pages = [];
      f.options.request = async (path, options) => {
        if (path.includes("/runs/50/attempts/2/jobs?")) {
          pages.push(Number(new URL("https://fixture.test" + path).searchParams.get("page")));
          if (pages.length === 1)
            return { total_count: 2, jobs: [{ ...f.jobs[0], id: 999, run_id: 999 }] };
          if (pages.length === 2)
            return fault === "empty page"
              ? { total_count: 2, jobs: [] }
              : { total_count: 3, jobs: [f.jobs[1], f.jobs[2]] };
        }
        return request(path, options);
      };
      expect((await serverRoute(f.options)).route).toBe("server");
      expect(pages).toEqual([1, 2, 1]);
      expect(f.calls.some(([, options]) => options?.method)).toBe(false);
    },
  );

  it.each(["settles", "persists", "ends short", "appears in a second run", "appears in a rerun"])(
    "limits a planner to one delayed full job inventory read when count drift %s",
    async (drift) => {
      const f = fixture(0, 39),
        request = f.options.request;
      f.run.head_repository.id = 42;
      f.options.families = [{ id: "test-server", count: 24, enabled: true }];
      f.options.capacity = { observedAt: 1, slots: 12, serverRunning: 0, serverWaiting: 0 };
      const rerun = drift === "appears in a rerun";
      if (rerun) f.options.attempt = 2;
      const waits = [],
        pages = [],
        nextPages = [],
        reports = [];
      f.options.wait = async (ms) => {
        waits.push(ms);
      };
      f.options.report = (line) => reports.push(line);
      const secondRun = { ...f.run, id: 60 };
      f.options.request = async (path, options) => {
        if (rerun && path.endsWith("/runs/51")) return { ...f.run, id: 51 };
        if (rerun && path.includes("/runs/51/attempts/1/jobs?"))
          return { total_count: 0, jobs: [] };
        if (path.includes("/workflows/ci.yml/runs?status=in_progress")) {
          const runs = drift === "appears in a second run" ? [f.run, secondRun] : [f.run];
          return { total_count: runs.length, workflow_runs: runs };
        }
        const match = path.match(/\/runs\/(50|60)\/attempts\/2\/jobs\?/);
        if (!match) return request(path, options);
        const page = Number(new URL("https://fixture.test" + path).searchParams.get("page"));
        const firstRun = match[1] === "50";
        const reads = firstRun ? pages : nextPages;
        reads.push(page);
        const total = page === 1 && (!firstRun || !waits.length || drift === "persists") ? 37 : 39;
        if (page === 2 && waits.length && drift === "ends short")
          return { total_count: 39, jobs: [] };
        return {
          total_count: total,
          jobs: f.jobs.slice((page - 1) * 30, page * 30).map((job) => ({
            ...job,
            run_id: Number(match[1]),
          })),
        };
      };
      const result = await serverRoute(f.options);
      if (drift === "settles") expect(result.serverJobLimit).toBe(12);
      else expect(result).toMatchObject({ route: "hosted", blind: true });
      expect(waits).toEqual(rerun ? [] : [10_000]);
      expect(reports).toEqual(
        rerun ? [] : [expect.stringContaining("starting_total=37; reply_total=39")],
      );
      expect(pages).toEqual(rerun ? [1, 2, 1, 2] : [1, 2, 1, 2, 1, 2]);
      expect(nextPages).toEqual(drift === "appears in a second run" ? [1, 2, 1, 2] : []);
    },
  );

  it.each([
    ["queued count changes", true, false, false, true],
    ["running list ends short", false, true, false, true],
    ["running list stays short", false, true, true, false],
    ["queued and running lists compete", true, true, false, false],
    ["queued list and job list compete", true, false, false, false],
    ["queued short lists agree", true, false, false, true],
    ["job list stays short", false, false, false, false],
  ])(
    "shares one delayed inventory read when the %s",
    async (scenario, queued, running, persists, routes) => {
      const { options, run, jobs } = fixture(0, 32);
      const read = options.request;
      const jobDrift = scenario === "queued list and job list compete";
      const shortJobs = scenario === "job list stays short";
      const agreeing = scenario === "queued short lists agree";
      options.families = [{ id: "test-server", count: 4, enabled: true }];
      options.capacity = { observedAt: 1, slots: 6, serverRunning: 0, serverWaiting: 0 };
      run.head_repository.id = options.repositoryId;
      const queuedRuns = Array.from({ length: 6 }, (_, i) => ({
        ...run,
        id: 100 + i,
        head_repository: { id: 99 },
      }));
      const pages = { queued: [], in_progress: [], jobs: [] };
      const waits = [],
        reports = [],
        outputs = [];
      options.wait = async (ms) => {
        waits.push(ms);
      };
      options.request = async (path, requestOptions) => {
        const params = new URL("https://fixture.test" + path).searchParams;
        const page = Number(params.get("page"));
        const status = params.get("status");
        if (path.includes("/workflows/ci.yml/runs?") && status === "queued" && queued) {
          pages.queued.push(page);
          const complete = pages.queued.length === 5;
          return {
            total_count: (!agreeing && page === 2) || complete ? 6 : 7,
            workflow_runs: page === 1 ? queuedRuns : [],
          };
        }
        if (path.includes("/workflows/ci.yml/runs?") && status === "in_progress" && running) {
          pages.in_progress.push(page);
          const complete = !queued && !persists && pages.in_progress.length === 5;
          return { total_count: complete ? 1 : 2, workflow_runs: page === 1 ? [run] : [] };
        }
        if ((jobDrift || shortJobs) && status === "in_progress")
          return { total_count: 1, workflow_runs: [run] };
        if ((jobDrift || shortJobs) && path.includes("/runs/50/attempts/2/jobs?")) {
          pages.jobs.push(page);
          return {
            total_count: jobDrift && page === 1 ? 31 : 32,
            jobs: shortJobs && page === 2 ? [] : jobs.slice((page - 1) * 30, page * 30),
          };
        }
        return read(path, requestOptions);
      };
      await healthCommand("route", options, {
        output: (line) => outputs.push(line),
        report: (line) => reports.push(line),
      });
      expect(outputs).toContain(routes ? 'server_jobs={"test-server":4}' : "server_jobs={}");
      expect(waits).toEqual(agreeing || shortJobs ? [] : [10_000]);
      expect(pages.queued).toEqual(queued ? (agreeing ? [1, 2, 1, 2] : [1, 2, 1, 2, 1]) : []);
      expect(pages.in_progress).toEqual(
        !running ? [] : queued ? [1, 2, 1, 2] : persists ? [1, 2, 1, 2, 1, 2] : [1, 2, 1, 2, 1],
      );
      expect(pages.jobs).toEqual(jobDrift || shortJobs ? [1, 2, 1, 2] : []);
      expect(shortJobs ? reports.join("\n") : reports[0]).toContain(
        shortJobs
          ? "empty page after 30 of 32 entries"
          : agreeing
            ? "Stale queued CI inventory count"
            : queued
              ? "CI workflow count changed on reread"
              : "CI workflow list ended short on reread",
      );
      expect(reports.some((line) => line.includes("CI_ROUTE_BLIND"))).toBe(!routes);
    },
  );

  it.each([
    "same",
    "reordered",
    "first count drift",
    "first populated drift",
    "second count drift",
    "different id",
    "changed row",
  ])("uses two agreeing short queued CI lists, or falls back for %s rows", async (change) => {
    const f = fixture(),
      request = f.options.request,
      pages = [],
      reports = [],
      outputs = [];
    f.options.now = Date.parse("2026-11-15T12:00:00Z");
    const runs = [
      { ...f.run, head_repository: { id: 42 } },
      { ...f.run, id: 52, head_repository: { id: 42 } },
    ];
    f.options.capacity = { observedAt: 1, slots: 6, serverRunning: 0, serverWaiting: 0 };
    let reads = 0;
    f.options.request = async (path, options) => {
      if (path.includes("/workflows/ci.yml/runs?status=queued")) {
        const page = Number(new URL("https://fixture.test" + path).searchParams.get("page"));
        pages.push(page);
        if (page === 1) reads++;
        if (reads > 2) throw new Error("Unexpected third enumeration");
        let rows = runs.map((run) => ({ ...run }));
        if (reads === 2) {
          if (change === "reordered") rows.reverse();
          if (change === "different id") rows[1] = { ...rows[1], id: 53 };
          if (change === "changed row") rows[1] = { ...rows[1], run_attempt: 3 };
        }
        if (change === "first populated drift" && reads === 1)
          return { total_count: page === 1 ? 3 : 4, workflow_runs: [rows[page - 1]] };
        return {
          total_count:
            reads === 1
              ? change === "first count drift" && page === 2
                ? 2
                : 3
              : change === "second count drift" && page === 2
                ? 5
                : 4,
          workflow_runs: page === 1 ? rows : [],
        };
      }
      if (path.includes("/attempts/2/jobs?")) return { total_count: 0, jobs: [] };
      return request(path, options);
    };
    await healthCommand("route", f.options, {
      output: (line) => outputs.push(line),
      report: (line) => reports.push(line),
    });
    expect(pages).toEqual([1, 2, 1, 2]);
    if (["same", "reordered", "first count drift"].includes(change)) {
      expect(outputs).toEqual(["server_route=server"]);
      expect(reports.join("\n")).toContain("Stale queued CI inventory count");
      expect(reports.join("\n")).toContain("run ids=50,52; rows=2; counts=3,4");
      expect(reports.join("\n")).toContain("created>=2026-11-14T12:00:00.000Z");
      expect(reports.join("\n")).not.toContain("CI_ROUTE_BLIND");
    } else {
      expect(outputs).toEqual(["server_route=hosted"]);
      expect(reports.join("\n")).toContain("CI_ROUTE_BLIND run=51 attempt=1");
      expect(reports.join("\n")).not.toContain("Stale queued CI inventory count");
    }
    expect(f.calls.some(([, options]) => options?.method)).toBe(false);
    if (change === "same") {
      reads = 0;
      await expect(serverHealth(f.options)).rejects.toThrow("empty page after 2 of 4");
    }
  });

  it("uses two agreeing empty queued CI lists despite an inflated count", async () => {
    const f = fixture(),
      request = f.options.request,
      reports = [];
    f.options.capacity = { observedAt: 1, slots: 6, serverRunning: 0, serverWaiting: 0 };
    f.options.report = (line) => reports.push(line);
    let reads = 0;
    f.options.request = async (path, options) => {
      if (path.includes("/workflows/ci.yml/runs?") && path.includes("status=queued")) {
        reads++;
        if (reads > 2) throw new Error("Unexpected third enumeration");
        return { total_count: 1, workflow_runs: [] };
      }
      return request(path, options);
    };
    expect((await serverRoute(f.options)).route).toBe("server");
    expect(reads).toBe(2);
    expect(reports.join("\n")).toContain("run ids=; rows=0; counts=1,1");
  });

  it.each(["unavailable", "duplicate", "foreign", "empty page"])(
    "uses hosted on %s unreadable capacity inventory",
    async (fault) => {
      const f = fixture(20),
        request = f.options.request,
        outputs = [],
        reports = [];
      f.options.request = async (path, options) => {
        if (fault === "empty page" && path.includes("/actions/runs?"))
          return { total_count: 1, workflow_runs: [] };
        if (path.includes("/runs/50/attempts/2/jobs?")) {
          if (fault === "unavailable") throw new Error("HTTP 503");
          if (fault === "duplicate") return { total_count: 2, jobs: [f.jobs[0], f.jobs[0]] };
          return { total_count: 1, jobs: [{ ...f.jobs[0], run_attempt: 1 }] };
        }
        return request(path, options);
      };
      await healthCommand("route", f.options, {
        output: (line) => outputs.push(line),
        report: (line) => reports.push(line),
      });
      expect(outputs).toEqual(["server_route=hosted"]);
      expect(reports[0]).toContain("could not be verified; using GitHub");
    },
  );
});
