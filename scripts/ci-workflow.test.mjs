import { execFile, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { mutationCallers } from "./mutation-workflow.mjs";
import {
  LIGHT_A_PACKAGES,
  LIGHT_B_PACKAGES,
  OWN_SHARD_PACKAGES,
  PACKAGES_WITHOUT_TESTS,
  SCOPE_GATES,
} from "./changed-scope.mjs";

// Two properties of .github/workflows/ci.yml that nothing else can check:
//
//   * every job reports to `ci`. `ci` is the only job in ci.yml that branch protection requires,
//     so a job missing from its `needs` can fail while the pull request stays green.
//   * the test shards PARTITION the workspace. A package can fall through every shard's
//     `pnpm --filter` selection and never be tested, or land in two and be tested twice.
//
// The workflow side is extracted from ci.yml, except the cases
// reading mutation.yml, two reading codeql.yml, and a token-permissions case, a time-limit case,
// two apt cases, a `--with-deps` case, the push-concurrency, pnpm-setup, checkout and artifact-transfer cases reading every
// .yml file in .github/workflows/. The admission table is maintained against the Cloud runner release.
// Each extraction carries a guard that it found something, because a silently-empty
// extraction makes every assertion below pass against nothing. Nor are the SELECTIONS modelled:
// each shard's filters are handed to the real `pnpm ls` and the answer is read back.
//
// Most extractions match lines; the push-concurrency cases parse with the `yaml` package. If a line
// extraction ever disagrees with a workflow, compare it with `yaml`'s parse rather than reasoning
// about the regexes.

// eslint.config.js gives `scripts/**/*.mjs` only `console` and `process` as globals.
const { AbortController } = globalThis;

const repoRoot = join(import.meta.dirname, "..");
const lines = readFileSync(join(repoRoot, ".github", "workflows", "ci.yml"), "utf8").split("\n");

const DISPOSABLE_FAMILIES = [
  "server",
  "heavy",
  "fiscal-verifactu",
  "ui",
  "till",
  "dashboard",
  "setup",
  "customer-menu",
  "venue-service",
  "adjustments",
  "staffing",
  "bookings",
  "media",
  "payments-stripe",
  "payments-sumup",
];
const ADDITIONAL_ROUTES = [
  ["test-provisioning", "PROVISIONING", "provisioning"],
  ["test-identity", "IDENTITY", "identity"],
  ["test-workforce", "WORKFORCE", "workforce"],
  ["test-light-a", "LIGHT_A", "light_a"],
  ["test-light-b", "LIGHT_B", "light_b"],
  ["mutation-shared", "MUTATION_SHARED", "shared"],
  ["typecheck", "TYPECHECK", null],
  ["lint", "LINT", null, false],
  ["root-guards", "ROOT_GUARDS", null, false],
  ["bundle-smoke", "BUNDLE_SMOKE", null],
];
const allServerJobs = JSON.stringify(
  Object.fromEntries([
    ...DISPOSABLE_FAMILIES.map((family) => [`test-${family}`, 24]),
    ...ADDITIONAL_ROUTES.map(([id]) => [id, 24]),
    ["test-server-stream", 1],
  ]),
);
const familyCap = (family) => `DISPOSABLE_TESTS_${family.replaceAll("-", "_").toUpperCase()}_JOBS`;
function routingContext(family = "server") {
  return {
    inputs: { server_probe: false },
    github: {
      run_attempt: 1,
      sha: "a".repeat(40),
      workflow: "CI",
      event_name: "pull_request",
      repository_id: 42,
      repository: "o/r",
      run_id: 1234,
      event: {
        pull_request: { head: { sha: "a".repeat(40), repo: { id: 42, full_name: "o/r" } } },
      },
    },
    vars: {
      ...Object.fromEntries(DISPOSABLE_FAMILIES.map((name) => [familyCap(name), "0"])),
      DISPOSABLE_TESTS_MODE: "server",
      DISPOSABLE_TESTS_HEAD: "",
      DISPOSABLE_TESTS_LABEL_PREFIX: "dt",
      [familyCap(family)]: "1",
    },
    needs: {
      changes: {
        result: "success",
        outputs: {
          code: "true",
          server_route: "server",
          server_route_attempt: "1",
          server_jobs: allServerJobs,
          ...Object.fromEntries(
            DISPOSABLE_FAMILIES.map((name) => [
              name.replaceAll("-", "_"),
              name === family ? "true" : "false",
            ]),
          ),
        },
      },
    },
    matrix: { shard: 1 },
    always: () => true,
    cancelled: () => false,
    fromJSON: JSON.parse,
    toJSON: JSON.stringify,
    format: (template, ...values) => template.replace(/\{(\d+)\}/g, (_, at) => values[Number(at)]),
  };
}
function expressionValue(line, context) {
  const start = line.indexOf("${{ ");
  expect(start, line).toBeGreaterThan(-1);
  return runInNewContext(line.slice(start + 4, line.lastIndexOf(" }}")), context);
}
function jobCondition(body, context) {
  const expression = body.find((line) => /^ {4}if:/.test(line)).slice(8);
  return runInNewContext(expression.replace(/^\$\{\{\s*|\s*\}\}$/g, ""), context);
}
function neededJobs(body) {
  const inline = body.find((line) => /^ {4}needs:\s*\S/.test(line));
  if (inline === undefined) return needsOf(body);
  return inline
    .replace(/^ {4}needs:\s*/, "")
    .replace(/^\[|\]$/g, "")
    .split(",")
    .map((entry) => entry.trim());
}
// GitHub puts `success() &&` in front of an `if:` that calls no status function, and `success()`
// is false once any needed job did not succeed.
function runsAtGitHub(body, context) {
  let expression = body
    .find((line) => /^ {4}if:/.test(line))
    .slice(8)
    .replace(/^\$\{\{\s*|\s*\}\}$/g, "");
  if (!/\b(success|always|failure|cancelled)\(\)/.test(expression))
    expression = `success() && (${expression})`;
  const results = neededJobs(body).map((id) => context.needs[id]?.result);
  return runInNewContext(expression, {
    ...context,
    success: () => results.every((result) => result === "success"),
    failure: () => results.some((result) => result === "failure"),
    always: () => true,
    cancelled: () => false,
    startsWith: (text, prefix) => String(text ?? "").startsWith(prefix),
  });
}
function watchFamilies(context) {
  const body = job("changes").body;
  const at = body.indexOf("          FAMILIES: >-");
  expect(at).toBeGreaterThan(-1);
  const rows = [];
  for (const line of body.slice(at + 1)) {
    if (!line.startsWith("            ")) break;
    rows.push(line.trim());
  }
  const steps = { classify: { outputs: {} }, gates: { outputs: {} } };
  for (const line of body) {
    const binding = line.match(/^ {6}(\w+): \$\{\{ steps\.(classify|gates)\.outputs\.(\w+) \}\}$/);
    if (!binding) continue;
    const [, changeOutput, step, stepOutput] = binding;
    steps[step].outputs[stepOutput] = context.needs.changes.outputs[changeOutput];
  }
  return JSON.parse(
    rows.join(" ").replace(/\$\{\{ (.*?) \}\}/g, (_, source) =>
      JSON.stringify(
        runInNewContext(source, {
          steps,
          always: undefined,
          success: undefined,
          failure: undefined,
          cancelled: undefined,
        }),
      ),
    ),
  );
}

describe("disposable family routing", () => {
  it("places only selected shards of the first attempt on the server", () => {
    const context = routingContext();
    context.needs.changes.outputs.server_route = "hosted";
    context.needs.changes.outputs.server_jobs = '{"lint":1,"test-server":2}';
    const routing = job("test-server").body.find((line) => /^ {4}runs-on:/.test(line));
    for (const shard of [1, 2, 3, 24]) {
      context.matrix.shard = shard;
      expect(expressionValue(routing, context)).toEqual(
        shard <= 2 ? ["self-hosted", `dt-42-1234-1-test-server-${shard}`] : "ubuntu-latest",
      );
    }
    expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(true);
    context.github.run_attempt = 2;
    expect(expressionValue(routing, context)).toBe("ubuntu-latest");
    expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(false);
  });

  it("keeps dependent jobs on GitHub during the first attempt", () => {
    const context = routingContext();
    for (const { id, body } of jobs.filter(
      ({ id }) => id.endsWith("-merge") || id === "mutation-shared-aggregate",
    )) {
      const routing = body.find((line) => /^ {4}runs-on:/.test(line));
      expect(expressionValue(routing, context), id).toBe("ubuntu-latest");
    }
  });

  it("uses the old placement on a rerun only if that attempt ran its own planner", () => {
    const context = routingContext();
    context.github.run_attempt = 2;
    context.needs.changes.outputs.server_route_attempt = "2";
    for (const id of ["test-server", "test-server-merge", "lint", "root-guards"]) {
      const routing = job(id).body.find((line) => /^ {4}runs-on:/.test(line));
      expect(expressionValue(routing, context)).toEqual(["self-hosted", `dt-42-1234-2-${id}-1`]);
      expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(true);
      context.needs.changes.outputs.server_route_attempt = "1";
      expect(expressionValue(routing, context)).toBe("ubuntu-latest");
      expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(false);
      context.needs.changes.outputs.server_route_attempt = "2";
    }
  });

  it("evaluates watch-list environment expressions without job-status functions", () => {
    expect(() => watchFamilies(routingContext())).not.toThrow();
  });

  it.each([
    [1, "1", '{"typecheck":1}', ["self-hosted", "dt-42-1234-1-typecheck-1"]],
    [1, "1", "{}", "ubuntu-latest"],
    [2, "2", "{}", ["self-hosted", "dt-42-1234-2-typecheck-1"]],
    [2, "1", '{"typecheck":1}', "ubuntu-latest"],
  ])(
    "routes only the workspace typecheck on attempt %i with planner %s and jobs %s",
    (attempt, plannedAttempt, plannedJobs, placement) => {
      const { body } = job("typecheck");
      const context = routingContext();
      context.github.run_attempt = attempt;
      context.needs.changes.outputs.server_route_attempt = plannedAttempt;
      context.needs.changes.outputs.server_jobs = plannedJobs;
      const name = body.find((line) => /^ {4}name:/.test(line)) ?? "typecheck";
      const routing = body.find((line) => /^ {4}runs-on:/.test(line));
      expect(matrixShards(body)).toEqual(["1", "2"]);
      expect(body).toContain("      fail-fast: false");
      expect(expressionValue(name, context)).toBe("typecheck");
      expect(expressionValue(routing, context)).toEqual(placement);
      context.matrix.shard = 2;
      expect(expressionValue(name, context)).toBe("typecheck (Server)");
      expect(expressionValue(routing, context)).toBe("ubuntu-latest");
    },
  );

  it.each(DISPOSABLE_FAMILIES)("routes every %s shard independently of old type caps", (family) => {
    const entry = job(`test-${family}`);
    const routing = entry.body.find((line) => /^ {4}runs-on:/.test(line));
    const context = routingContext(family);
    const shards = matrixShards(entry.body, "false");
    if (!shards) delete context.matrix;
    for (const cap of ["", "0", "1", "invalid"]) {
      context.vars[familyCap(family)] = cap;
      for (const shard of shards ?? [1]) {
        if (shards) context.matrix.shard = shard;
        expect(expressionValue(routing, context)).toEqual(
          family === "till" && shard > 9
            ? "ubuntu-latest"
            : ["self-hosted", `dt-42-1234-1-test-${family}-${shard}`],
        );
      }
    }
    const row = () => watchFamilies(context).find((value) => value.id === `test-${family}`);
    expect(row().enabled).toBe(true);
    expect(row().count).toBe(shards?.length ?? 1);
    expect(row().matrix).toBe(!!shards);
    context.needs.changes.outputs[family.replaceAll("-", "_")] = "false";
    expect(row().enabled).toBe(false);
    context.needs.changes.outputs[family.replaceAll("-", "_")] = "true";
    context.needs.changes.outputs.code = "false";
    expect(row().enabled).toBe(false);
  });

  it("gives typecheck, root guards, lint and numbered server shards first claim on free slots", () => {
    expect(
      watchFamilies(routingContext())
        .slice(0, 5)
        .map(({ id }) => id),
    ).toEqual(["typecheck", "root-guards", "lint", "test-server", "test-server-stream"]);
  });

  it("ties every watched family to its actual job scope, label and inventory", () => {
    const rows = watchFamilies(routingContext());
    expect(rows.map((row) => row.id).sort()).toEqual(
      [
        ...DISPOSABLE_FAMILIES.map((family) => `test-${family}`),
        ...ADDITIONAL_ROUTES.map(([id]) => id),
        "test-server-stream",
      ].sort(),
    );
    for (const row of rows) {
      const body = job(row.id).body;
      const context = routingContext();
      for (const key of Object.keys(context.needs.changes.outputs))
        context.needs.changes.outputs[key] = "true";
      for (const match of body.join("\n").matchAll(/needs\.changes\.outputs\.(\w+)/g))
        context.needs.changes.outputs[match[1]] = "true";
      context.needs.changes.outputs.server_route = "server";
      context.needs.changes.outputs.server_jobs = allServerJobs;
      const routing = body.find((line) => /^ {4}runs-on:/.test(line));
      // The watchdog matches the one disposable-capable typecheck member by its exact name.
      const watchedShards = row.id === "typecheck" ? undefined : matrixShards(body, "false");
      expect(row.count).toBe(watchedShards?.length ?? 1);
      expect(row.matrix).toBe(watchedShards !== undefined);
      expect(jobCondition(body, context), row.id).toBe(true);
      expect(expressionValue(routing, context), row.id).toEqual([
        "self-hosted",
        `dt-42-1234-1-${row.id}-1`,
      ]);
      expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(true);
      context.needs.changes.result = "failure";
      context.needs.changes.outputs = {};
      if (jobCondition(body, context))
        expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(false);
    }
  });

  it.each([false, true])(
    "keeps lint and root guards hosted when planning fails (route set: %s)",
    (routed) => {
      const context = routingContext();
      context.needs.changes.result = "failure";
      if (!routed)
        Object.assign(context.needs.changes.outputs, { server_route: "", server_jobs: "" });
      for (const id of ["lint", "root-guards"]) {
        const body = job(id).body;
        expect(runsAtGitHub(body, context)).toBe(true);
        expect(
          expressionValue(
            body.find((line) => /^ {4}runs-on:/.test(line)),
            context,
          ),
        ).toBe("ubuntu-latest");
      }
      expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(false);
    },
  );

  it("keeps the watchdog on GitHub and starts it for every admitted event and attempt", () => {
    const body = job("server-queue-watchdog").body;
    expect(body).toContain("    runs-on: ubuntu-latest");
    for (const event of ["pull_request", "push", "schedule", "workflow_dispatch"]) {
      for (const attempt of [1, 2, 7]) {
        const context = routingContext();
        context.github.event_name = event;
        context.github.run_attempt = attempt;
        context.needs.changes.outputs.server_route_attempt = String(attempt);
        expect(jobCondition(body, context), `${event} ${attempt}`).toBe(true);
        expect(
          expressionValue(
            body.find((line) => line.includes("SHOULD_WATCH:")),
            context,
          ),
        ).toBe(true);
      }
    }
    for (const change of [
      (context) => {
        context.cancelled = () => true;
      },
      (context) => {
        context.github.event.pull_request.head.repo.id = 9;
      },
      (context) => {
        context.github.event.pull_request.head.repo.full_name = "other/repo";
      },
      (context) => {
        context.vars.DISPOSABLE_TESTS_MODE = "hosted";
      },
      (context) => {
        context.vars.DISPOSABLE_TESTS_HEAD = "b".repeat(40);
      },
      (context) => {
        context.vars.DISPOSABLE_TESTS_HOSTED_ATTEMPTS = '{"1234":1}';
      },
    ]) {
      const context = routingContext();
      change(context);
      expect(jobCondition(body, context)).toBe(false);
    }
  });
});

describe("the test-ui watch row", () => {
  it.each([
    ["true", "false"],
    ["false", "true"],
    ["true", "true"],
    ["false", "false"],
  ])("matches the job's own condition when ui=%s and ui_core=%s", (ui, uiCore) => {
    const context = routingContext("ui");
    Object.assign(context.needs.changes.outputs, { ui, ui_core: uiCore });
    const row = watchFamilies(context).find((value) => value.id === "test-ui");
    expect(row.enabled).toBe(ui === "true" || uiCore === "true");
    expect(jobCondition(job("test-ui").body, context)).toBe(row.enabled);
  });
});

describe("remaining disposable jobs", () => {
  it.each(ADDITIONAL_ROUTES)(
    "routes %s without a type cap and watches its scope",
    (id, suffix, scope, requiresCode = true) => {
      const body = job(id).body;
      const routing = body.find((line) => /^ {4}runs-on:/.test(line));
      const context = routingContext();
      if (scope) context.needs.changes.outputs[scope] = "true";
      const row = () => watchFamilies(context).find((value) => value.id === id);
      for (const cap of ["", "0", "1", "invalid"]) {
        context.vars[`DISPOSABLE_TESTS_${suffix}_JOBS`] = cap;
        expect(expressionValue(routing, context)).toEqual(["self-hosted", `dt-42-1234-1-${id}-1`]);
        expect(row().enabled).toBe(true);
      }
      if (scope) {
        context.needs.changes.outputs[scope] = "false";
        expect(row().enabled).toBe(false);
        context.needs.changes.outputs[scope] = "true";
      }
      context.needs.changes.outputs.code = "false";
      expect(row().enabled).toBe(!requiresCode);
    },
  );
});

describe("disposable server routing", () => {
  it("separates ui choices from db and ui-core choices and from the hosted shard limits", () => {
    const root = parse(readFileSync(join(workflowsDir, "mutation.yml"), "utf8")).jobs;
    const call = parse(readFileSync(join(workflowsDir, "mutation-sharded.yml"), "utf8")).jobs
      .mutation;
    expect(call.uses).toBe("./.github/workflows/mutation-shard.yml");
    const { choose, shard } = parse(readFileSync(join(repoRoot, call.uses), "utf8")).jobs;
    // Admission and recovery both match the nested job names observed on GitHub.
    expect(call.name).toBeUndefined();
    expect(shard.name).toBeUndefined();
    expect(Object.keys(call.strategy.matrix)).toEqual(["shard"]);
    expect(shard.needs).toBe("choose");
    expect(choose["runs-on"]).toBe("ubuntu-latest");
    expect(choose["timeout-minutes"]).toBe(2);
    const place = choose.steps.find((step) => step.id === "place");
    const context = routingContext();
    expect(runInNewContext(place.if, context)).toBe(true);
    context.vars.DISPOSABLE_TESTS_HEAD = "other";
    expect(runInNewContext(place.if, context)).toBe(false);
    context.vars.DISPOSABLE_TESTS_HEAD = context.github.sha;
    expect(runInNewContext(place.if, context)).toBe(true);
    context.vars.DISPOSABLE_TESTS_MODE = "hosted";
    expect(runInNewContext(place.if, context)).toBe(false);
    for (const [outcome, route] of [
      ["success", "server"],
      ["failure", "hosted"],
      ["skipped", "hosted"],
    ]) {
      const steps = { place: { outcome, outputs: { server_route: "server" } } };
      expect(expressionValue(choose.outputs.route, { steps })).toBe(route);
    }
    for (const step of shard.steps.filter((step) => step.uses?.startsWith("actions/setup-node"))) {
      expect(expressionValue(step.with.cache, { runner: { environment: "self-hosted" } })).toBe("");
      expect(expressionValue(step.with.cache, { runner: { environment: "github-hosted" } })).toBe(
        "pnpm",
      );
    }
    for (const job of [choose, shard])
      expect(job.concurrency).toMatchObject({ queue: "max", "cancel-in-progress": false });
    const groups = root.select.steps.find((step) => step.id === "groups");
    const dir = mkdtempSync(join(tmpdir(), "mutation-groups-"));
    let table;
    try {
      const output = join(dir, "output");
      const result = spawnSync("bash", ["-ec", groups.run], {
        encoding: "utf8",
        timeout: 10_000,
        env: { ...process.env, GITHUB_OUTPUT: output },
      });
      expect(result.status, result.stderr).toBe(0);
      table = readFileSync(output, "utf8").trim().split("=")[1];
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    for (const [pkg, count, released, cap] of [
      ["ui", 68, 11, 7],
      ["db", 28, 3, 2],
      ["ui-core", 13, 2, 1],
    ]) {
      const caller = root[`mutation-${pkg}`];
      expect(caller.name).toBeUndefined();
      expect(caller.uses).toBe("./.github/workflows/mutation-sharded.yml");
      const inputs = caller.with;
      const context = routingContext();
      context.needs.choose = { outputs: { route: "server" } };
      context.needs.select = { outputs: { groups: table } };
      context.inputs = { ...inputs, groups: expressionValue(inputs.groups, context) };
      expect(expressionValue(call.strategy["max-parallel"], context)).toBe(released);
      const numbers = expressionValue(call.strategy.matrix.shard, context);
      expect(numbers).toEqual(Array.from({ length: count }, (_, i) => i + 1));
      for (const number of numbers) {
        context.matrix.shard = number;
        context.strategy = { "job-total": count };
        const args = Object.fromEntries(
          Object.entries(call.with).map(([key, value]) => [key, expressionValue(value, context)]),
        );
        expect(args).toEqual({
          package: pkg,
          shard: number,
          total: count,
          hosted_group: number % cap,
          browser: inputs.browser,
          minutes: inputs.minutes,
        });
        const child = { ...context, inputs: args };
        const group = (job) => expressionValue(job.concurrency.group, child);
        const hosted = `mutation-1234-${pkg}-${number % cap}`;
        expect(group(choose)).toBe(`mutation-choice-1234-${pkg === "ui" ? "ui" : "other"}`);
        expect(group(shard)).toBe(`server-1234-${pkg}-${number}`);
        expect(expressionValue(shard["runs-on"], child)).toEqual([
          "self-hosted",
          `dt-42-1234-1-mutation-${pkg}-${number}`,
        ]);
        child.github.run_attempt = 2;
        expect(expressionValue(shard["runs-on"], child)).toBe("ubuntu-latest");
        expect(group(shard)).toBe(hosted);
        child.github.run_attempt = 1;
        child.needs.choose.outputs.route = "hosted";
        expect(expressionValue(shard["runs-on"], child)).toBe("ubuntu-latest");
        expect(group(shard)).toBe(hosted);
        child.needs.choose.outputs.route = "server";
      }
    }
  });

  it("gives every server job the name and label its runner accepts", () => {
    // Keep these pairs in step with Waitron Cloud's ci-canary.mjs, ci-identity.mjs and session.py.
    const singleJobs = (
      "changes server-probe lint root-guards bundle-smoke typecheck " +
      "test-server-stream test-ui test-setup test-customer-menu test-adjustments test-staffing test-bookings " +
      "test-media test-payments-stripe test-payments-sumup test-identity test-workforce " +
      "test-light-a test-light-b mutation-shared-aggregate test-server-merge test-heavy-merge " +
      "test-fiscal-verifactu-merge test-till-merge test-dashboard-merge test-venue-service-merge " +
      "test-provisioning-merge"
    ).split(" ");
    const admitted = new Map(singleJobs.map((name) => [name, `${name}-1`]));
    admitted.set("image / smoke", "image-smoke-1");
    for (const [family, count] of Object.entries({
      "test-server": 24,
      "test-heavy": 3,
      "test-fiscal-verifactu": 4,
      "test-till": 9,
      "test-dashboard": 6,
      "test-venue-service": 4,
      "test-provisioning": 6,
      "mutation-shared": 7,
    })) {
      for (let shard = 1; shard <= count; shard++) {
        admitted.set(`${family} (${shard})`, `${family}-${shard}`);
      }
    }

    const workflowJobs = parse(lines.join("\n")).jobs;
    const image = workflowJobs.image;
    const imageJobs = parse(readFileSync(join(repoRoot, image.uses), "utf8")).jobs;
    const routes = [
      ...Object.entries(workflowJobs),
      ...Object.entries(imageJobs).map(([id, entry]) => [
        `${image.name ?? "image"} / ${entry.name ?? id}`,
        entry,
      ]),
    ];
    const context = routingContext();
    const prefix = context.vars.DISPOSABLE_TESTS_LABEL_PREFIX;
    context.vars.DISPOSABLE_TESTS_CAPACITY = '{"slots":12,"serverRunning":0,"serverWaiting":0}';
    context.needs.changes.outputs.server_jobs = JSON.stringify(
      Object.fromEntries(routes.map(([id]) => [id, 256])),
    );
    const checked = new Set();
    const violations = new Set();
    for (const [event, full] of [
      ["pull_request", "false"],
      ["push", "false"],
      ["push", "true"],
      ["schedule", "true"],
      ["workflow_dispatch", "true"],
    ]) {
      context.github.event_name = event;
      context.needs.changes.outputs.full = full;
      for (const attempt of [1, 2]) {
        context.github.run_attempt = attempt;
        context.needs.changes.outputs.server_route_attempt = String(attempt);
        context.inputs.server_route = expressionValue(image.with.server_route, context);
        for (const [id, entry] of routes) {
          const route = entry["runs-on"];
          if (route === undefined) continue;
          const matrix = entry.strategy?.matrix;
          const numbers =
            typeof matrix?.shard === "string"
              ? expressionValue(matrix.shard, context)
              : matrix?.shard;
          for (const shard of numbers ?? [1]) {
            context.matrix.shard = shard;
            const selection =
              typeof route === "string" && route.startsWith("${{ ")
                ? expressionValue(route, context)
                : route;
            const labels = Array.isArray(selection) ? selection : [selection];
            const selfHosted = labels.includes("self-hosted");
            if (!selfHosted && !labels.some((label) => String(label).startsWith(`${prefix}-`)))
              continue;
            if (matrix) expect(Object.keys(matrix), id).toEqual(["shard"]);
            const template = workflowJobs[id]?.name ?? (matrix ? `${id} (${shard})` : id);
            const name = template.replace(/\$\{\{ .*? \}\}/g, (value) =>
              expressionValue(value, context),
            );
            checked.add(name);
            const expected = `${prefix}-42-1234-${attempt}-${admitted.get(name)}`;
            if (
              !selfHosted ||
              !admitted.has(name) ||
              labels.length !== 2 ||
              !labels.includes(expected)
            ) {
              violations.add(`${name}: ${JSON.stringify(labels)}`);
            }
          }
        }
      }
    }
    expect([...violations]).toEqual([]);
    expect(
      [...admitted.keys()].filter((name) => name !== "image / smoke" && !checked.has(name)),
    ).toEqual([]);
  });

  it.each([
    ["false", ["1"]],
    ["true", ["1", "2", "3"]],
  ])("database jobs match the selected coverage mode full=%s", (full, shards) => {
    const context = routingContext("heavy");
    context.needs.changes.outputs.full = full;
    const body = job("test-heavy").body;
    const row = watchFamilies(context).find(({ id }) => id === "test-heavy");
    expect(row).toMatchObject({ count: shards.length, matrix: true, enabled: true });
    expect(matrixShards(body, full)).toEqual(shards);
    expect(shardDenominator(body, full)).toBe(shards.length);
  });

  it.each([
    ["false", 6],
    ["true", 7],
  ])("splits Dashboard full=%s into %i parts with six server slots", (full, count) => {
    const context = routingContext("dashboard");
    context.needs.changes.outputs.full = full;
    const body = job("test-dashboard").body;
    const row = watchFamilies(context).find(({ id }) => id === "test-dashboard");
    expect([row.count, row.server]).toEqual([count, 6]);
    expect(matrixShards(body, full)).toEqual(
      Array.from({ length: count }, (_, i) => String(i + 1)),
    );
    expect(shardDenominator(body, full)).toBe(count);
    const routing = body.find((line) => /^ {4}runs-on:/.test(line));
    context.matrix.shard = 7;
    for (const attempt of [1, 2]) {
      context.github.run_attempt = attempt;
      context.needs.changes.outputs.server_route_attempt = String(attempt);
      expect(expressionValue(routing, context)).toBe("ubuntu-latest");
    }
  });

  it("keeps till shards above 9 on GitHub's runners on every attempt", () => {
    // Waitron Cloud admits only test-till-1 to test-till-9.
    const routing = job("test-till").body.find((line) => /^ {4}runs-on:/.test(line));
    const shards = parse(lines.join("\n")).jobs["test-till"].strategy.matrix.shard;
    expect(Math.max(...shards)).toBeGreaterThan(9);
    const row = watchFamilies(routingContext("till")).find(({ id }) => id === "test-till");
    expect([row.count, row.server]).toEqual([shards.length, 9]);
    for (const attempt of [1, 2]) {
      const context = routingContext("till");
      context.github.run_attempt = attempt;
      context.needs.changes.outputs.server_route_attempt = String(attempt);
      context.needs.changes.outputs.server_jobs = JSON.stringify({ "test-till": 256 });
      for (const shard of shards) {
        context.matrix.shard = shard;
        expect(expressionValue(routing, context), `attempt ${attempt} shard ${shard}`).toEqual(
          shard <= 9
            ? ["self-hosted", `dt-42-1234-${attempt}-test-till-${shard}`]
            : "ubuntu-latest",
        );
      }
    }
  });

  it.each([
    ["", true],
    ["a".repeat(40), true],
    ["b".repeat(40), false],
  ])("admits configured head %j only when empty or matching", (selectedHead, admitted) => {
    const routing = job("test-server").body.find((line) => /^ {4}runs-on:/.test(line));
    const context = routingContext();
    context.vars.DISPOSABLE_TESTS_HEAD = selectedHead;
    expect(Array.isArray(expressionValue(routing, context))).toBe(admitted);
    expect(jobCondition(job("server-queue-watchdog").body, context)).toBe(admitted);
  });

  it.each([
    [11, 0, 0, ["self-hosted", "dt-42-1234-1-changes-1"]],
    [12, 0, 20, "ubuntu-latest"],
    [12, 1, 21, ["self-hosted", "dt-42-1234-1-changes-1"]],
  ])(
    "routes PR planning with %i running, %i waiting on the server and %i waiting on GitHub",
    (serverRunning, serverWaiting, hostedWaiting, expected) => {
      const context = routingContext();
      context.vars.DISPOSABLE_TESTS_CAPACITY = JSON.stringify({
        slots: 12,
        serverRunning,
        serverWaiting,
        hostedWaiting,
      });
      const planner = job("changes").body.find((line) => /^ {4}runs-on:/.test(line));
      expect(expressionValue(planner, context)).toEqual(expected);
    },
  );

  it("keeps non-PR planning hosted and routes other jobs without old first-attempt limits", () => {
    const planner = job("changes").body.find((line) => /^ {4}runs-on:/.test(line));
    for (const [event, attempt, fork, expected] of [
      ["pull_request", 1, false, ["self-hosted", "dt-42-1234-1-changes-1"]],
      ["push", 1, false, "ubuntu-latest"],
      ["schedule", 1, false, "ubuntu-latest"],
      ["workflow_dispatch", 1, false, "ubuntu-latest"],
      ["pull_request", 2, false, "ubuntu-latest"],
      ["pull_request", 1, true, "ubuntu-latest"],
    ]) {
      const context = routingContext();
      context.vars.DISPOSABLE_TESTS_CAPACITY = '{"slots":12,"serverRunning":0,"serverWaiting":0}';
      context.github.event_name = event;
      context.github.run_attempt = attempt;
      if (fork) context.github.event.pull_request.head.repo.id = 99;
      expect(expressionValue(planner, context)).toEqual(expected);
    }
    for (const entry of jobs) {
      const routing = entry.body.find((line) => /^ {4}runs-on:/.test(line));
      if (
        !routing ||
        [
          "changes",
          "server-queue-watchdog",
          "publish",
          "release",
          "ci",
          "server-probe",
          "test-webkit-startup",
          "test-guides",
          "test-till-readers",
          "root-process-guards",
        ].includes(entry.id)
      )
        continue;
      for (const event of ["pull_request", "push", "workflow_dispatch", "schedule"]) {
        const context = routingContext();
        context.github.event_name = event;
        context.github.run_attempt = 2;
        context.needs.changes.outputs.server_route_attempt = "2";
        expect(expressionValue(routing, context), entry.id).toEqual([
          "self-hosted",
          `dt-42-1234-2-${entry.id}-1`,
        ]);
      }
    }
  });

  it("keeps watch inventory, prefix, permissions and bounded cleanup", () => {
    const server = job("test-server").body,
      watchdog = job("server-queue-watchdog").body;
    expect(jobCondition(server, routingContext())).toBe(true);
    expect(jobCondition(watchdog, routingContext())).toBe(true);
    expect(watchdog).toContain(
      "          LABEL_PREFIX: ${{ vars.DISPOSABLE_TESTS_LABEL_PREFIX || 'dt' }}",
    );
    expect(
      watchFamilies(routingContext()).find((family) => family.id === "test-server").count,
    ).toBe(matrixShards(server).length);
    expect(needsOf(job("ci").body)).toContain("server-queue-watchdog");
    expect(jobPermissions(watchdog)).toEqual(["actions: write"]);
    expect(watchdog).toContain("    timeout-minutes: 22");
    expect(watchdog.join("\n")).not.toContain("uses:");
    expect(watchdog.join("\n")).not.toContain("force-cancel");
  });
});

describe("the server queue watchdog shell", () => {
  let root;
  let bin;
  let realTimeout;
  beforeAll(() => {
    realTimeout = spawnSync(
      "sh",
      ["-c", "command -v gnutimeout || command -v gtimeout || command -v timeout"],
      { encoding: "utf8" },
    ).stdout.trim();
    expect(realTimeout).not.toBe("");
    root = mkdtempSync(join(tmpdir(), "waitron-server-queue-"));
    bin = join(root, "bin");
    mkdirSync(bin);
    const stubs = {
      gnutimeout:
        '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/deadlines"\nexec "$REAL_TIMEOUT" "$@"\n',
      date: '#!/bin/sh\ncat "$STUB_DIR/clock"\n',
      sleep:
        '#!/bin/sh\nclock=$(cat "$STUB_DIR/clock")\nprintf \'%s\\n\' "$1" >> "$STUB_DIR/sleeps"\nadvance=$(($1 + SLEEP_OVERRUN))\nif [ "$FREEZE_CLOCK" = true ]; then advance=0; fi\necho "$((clock + advance))" > "$STUB_DIR/clock"\n',
      gh: `#!/bin/bash
printf '%s\\n' "$*" >> "$STUB_DIR/calls"
if [ "$CHECK_STDIN" = true ] && [ ! /dev/stdin -ef /dev/null ]; then echo 'API command inherited shell input' >&2; exit 1; fi
endpoint=''
for arg in "$@"; do case "$arg" in repos/*) endpoint=$arg ;; esac; done
advance() {
  local kind=$1 n=0 max
  if [ -f "$STUB_DIR/$kind.count" ]; then read -r n < "$STUB_DIR/$kind.count"; fi
  n=$((n + 1))
  echo "$n" > "$STUB_DIR/$kind.count"
  read -r max < "$STUB_DIR/$kind.max"
  if [ "$n" -gt "$max" ]; then n=$max; fi
  selected=$n
}
case "$endpoint" in
  repos/o/r/actions/runs/1234/attempts/*/jobs\\?per_page=30\\&page=*)
    page=\${endpoint##*page=}
    if [ "$page" = 1 ]; then advance jobs; echo "$selected" > "$STUB_DIR/poll"; fi
    if [ "$page" = 1 ]; then read -r clock < "$STUB_DIR/clock"; echo "$((clock + PAGE_ONE_SECONDS))" > "$STUB_DIR/clock"; fi
    read -r selected < "$STUB_DIR/poll"
    response="$STUB_DIR/jobs.$selected.$page"
    if [ -f "$STUB_DIR/jobs-error.status" ]; then response="$STUB_DIR/jobs-error"; fi
    ;;
  repos/o/r/actions/runs/1234/cancel|repos/o/r/actions/workflows/server-health.yml/dispatches)
    case " $* " in *' POST '*) ;; *) echo 'Expected POST' >&2; exit 1 ;; esac
    advance cancel; response="$STUB_DIR/cancel.$selected" ;;
  repos/o/r/actions/runs/1234)
    advance runs; response="$STUB_DIR/runs.$selected" ;;
  *) echo "Unexpected endpoint: $endpoint" >&2; exit 1 ;;
esac
if [ ! -f "$response.status" ]; then echo 'Missing response' >&2; exit 1; fi
if [ -f "$response.out" ]; then cat "$response.out"; fi
if [ -f "$response.error" ]; then cat "$response.error" >&2; fi
read -r status < "$response.status"
exit "$status"
`,
    };
    for (const [name, source] of Object.entries(stubs)) {
      writeFileSync(join(bin, name), source);
      chmodSync(join(bin, name), 0o755);
    }
  });
  afterAll(() => {
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  });

  const identity = { id: 1234, run_attempt: 1, head_sha: "a".repeat(40), status: "in_progress" };
  const inventory = (change = () => {}) => {
    const entries = Array.from({ length: 24 }, (_, at) => ({
      id: at + 1,
      name: `test-server (${at + 1})`,
      run_id: 1234,
      run_attempt: 1,
      head_sha: "a".repeat(40),
      status: "queued",
      runner_id: 0,
      labels: at === 0 ? ["self-hosted", "dt-42-1234-1-test-server-1"] : ["ubuntu-latest"],
    }));
    change(entries);
    return entries;
  };
  const pages = (entries) =>
    Array.from({ length: Math.max(1, Math.ceil(entries.length / 30)) }, (_, page) => ({
      total_count: entries.length,
      jobs: entries.slice(page * 30, (page + 1) * 30),
    }));
  function runWatch(overrides = {}, env = {}) {
    const body = job("server-queue-watchdog").body;
    const at = body.indexOf("        run: |");
    expect(at).toBeGreaterThan(-1);
    const script = body
      .slice(at + 1)
      .map((line) => line.slice(10))
      .join("\n");
    const dir = mkdtempSync(join(root, "case-"));
    writeFileSync(join(dir, "clock"), `${overrides.now ?? 0}\n`);
    const fixture = {
      polls: [pages(inventory())],
      runs: [{ out: identity }],
      cancel: [{}],
      ...overrides,
    };
    const answer = (name, value) => {
      writeFileSync(join(dir, `${name}.status`), `${value.status ?? 0}\n`);
      if (value.out !== undefined)
        writeFileSync(
          join(dir, `${name}.out`),
          typeof value.out === "string" ? value.out : JSON.stringify(value.out),
        );
      if (value.error !== undefined) writeFileSync(join(dir, `${name}.error`), value.error);
    };
    writeFileSync(join(dir, "jobs.max"), `${fixture.polls.length}\n`);
    fixture.polls.forEach((poll, index) =>
      poll.forEach((page, at) =>
        answer(
          `jobs.${index + 1}.${at + 1}`,
          page.status !== undefined || page.out !== undefined || page.error !== undefined
            ? page
            : { out: page },
        ),
      ),
    );
    if (fixture.jobsError) answer("jobs-error", { status: 1, error: "HTTP 503" });
    for (const kind of ["runs", "cancel"]) {
      writeFileSync(join(dir, `${kind}.max`), `${fixture[kind].length}\n`);
      fixture[kind].forEach((response, index) => answer(`${kind}.${index + 1}`, response));
    }
    const result = spawnSync("bash", ["-e", "-c", script], {
      encoding: "utf8",
      timeout: 30_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        STUB_DIR: dir,
        REAL_TIMEOUT: realTimeout,
        FREEZE_CLOCK: "false",
        // Refusal cases model a descheduled runner; timing cases use exact sleeps.
        SLEEP_OVERRUN: "1170",
        PAGE_ONE_SECONDS: "0",
        CHECK_STDIN: "false",
        SHOULD_WATCH: "true",
        GH_TOKEN: "test-token",
        REPO: "o/r",
        REPO_ID: "42",
        RUN_ID: "1234",
        RUN_ATTEMPT: "1",
        HEAD_SHA: "a".repeat(40),
        LABEL_PREFIX: "dt",
        FAMILIES: JSON.stringify([{ id: "test-server", count: 24, matrix: true, enabled: true }]),
        ...env,
      },
    });
    expect(result.error, `${result.stdout}${result.stderr}`).toBeUndefined();
    const calls = existsSync(join(dir, "calls"))
      ? readFileSync(join(dir, "calls"), "utf8")
          .trim()
          .split("\n")
          .map((line) => line.split(" "))
      : [];
    const deadlines = existsSync(join(dir, "deadlines"))
      ? readFileSync(join(dir, "deadlines"), "utf8").trim().split("\n")
      : [];
    const sleeps = existsSync(join(dir, "sleeps"))
      ? readFileSync(join(dir, "sleeps"), "utf8").trim().split("\n")
      : [];
    const elapsed = Number(readFileSync(join(dir, "clock"), "utf8"));
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      calls,
      deadlines,
      sleeps,
      elapsed,
    };
  }
  const recoveryDispatches = (result) => result.calls.filter((args) => args.includes("POST"));

  it("delegates recovery to trusted main without cancelling its own workflow", () => {
    const result = runWatch({}, { SLEEP_OVERRUN: "0" });
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([
      [
        "api",
        "--method",
        "POST",
        "repos/o/r/actions/workflows/server-health.yml/dispatches",
        "-f",
        "ref=main",
      ],
    ]);
  });

  const familyRows = (id, count, matrix, firstId) =>
    Array.from({ length: count }, (_, at) => ({
      id: firstId + at,
      name: matrix ? `${id} (${at + 1})` : id,
      run_id: 1234,
      run_attempt: 1,
      head_sha: "a".repeat(40),
      status: "queued",
      runner_id: 0,
      labels: at === 0 ? ["self-hosted", `dt-42-1234-1-${id}-1`] : ["ubuntu-latest"],
    }));
  const familyEnvironment = (...families) => ({ FAMILIES: JSON.stringify(families) });
  it.each([false, true])(
    "requires heavy and unsharded browser jobs to leave their queues (both: %s)",
    (both) => {
      const heavy = familyRows("test-heavy", 3, true, 100);
      const ui = familyRows("test-ui", 1, false, 200);
      Object.assign(heavy[0], { status: "in_progress", runner_id: 9 });
      if (both) Object.assign(ui[0], { status: "in_progress", runner_id: 10 });
      const result = runWatch(
        { polls: [pages([...heavy, ...ui])] },
        familyEnvironment(
          { id: "test-heavy", count: 3, matrix: true, enabled: true },
          { id: "test-ui", count: 1, matrix: false, enabled: true },
          { id: "test-server", count: 24, matrix: true, enabled: false },
        ),
      );
      expect(result.status, result.output).toBe(0);
      expect(recoveryDispatches(result)).toHaveLength(both ? 0 : 1);
      if (!both) expect(result.output).toContain("test-ui");
    },
  );
  it("watches the server-capped first nine of twelve till jobs", () => {
    const till = familyRows("test-till", 12, true, 100);
    till.forEach((row, at) => {
      if (at < 9)
        Object.assign(row, {
          status: "in_progress",
          runner_id: 9 + at,
          labels: ["self-hosted", `dt-42-1234-1-test-till-${at + 1}`],
        });
      else row.labels = ["ubuntu-latest"];
    });
    const row = watchFamilies(routingContext("till")).find(({ id }) => id === "test-till");
    const result = runWatch(
      { polls: [pages(till)] },
      { ...familyEnvironment(row), SERVER_JOBS: '{"test-till":9}' },
    );
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain("missing or foreign");
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it("watches the server prefix of a mixed batch and allows a hosted-only family", () => {
    const server = inventory((rows) => {
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
      Object.assign(rows[1], {
        status: "in_progress",
        runner_id: 10,
        labels: ["self-hosted", "dt-42-1234-1-test-server-2"],
      });
    });
    const ui = familyRows("test-ui", 1, false, 100);
    ui[0].labels = ["ubuntu-latest"];
    const env = {
      ...familyEnvironment(
        { id: "test-server", count: 24, matrix: true, enabled: true },
        { id: "test-ui", count: 1, matrix: false, enabled: true },
      ),
      SERVER_JOBS: '{"test-server":2}',
    };
    const result = runWatch({ polls: [pages([...server, ...ui])] }, env);
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([]);

    server[1].labels = ["ubuntu-latest"];
    const missing = runWatch({ polls: [pages([...server, ...ui])] }, env);
    expect(missing.status, missing.output).not.toBe(0);
    expect(missing.output).toContain("unexpected test-server placement");
  });

  it("accepts a completed hosted family carried over in a partial rerun", () => {
    const ui = familyRows("test-ui", 1, false, 100);
    Object.assign(ui[0], {
      run_attempt: 2,
      status: "completed",
      labels: ["ubuntu-latest"],
    });
    const result = runWatch(
      { polls: [pages(ui)] },
      {
        ...familyEnvironment({ id: "test-ui", count: 1, matrix: false, enabled: true }),
        RUN_ATTEMPT: "2",
      },
    );
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([]);
  });

  it("fails an enabled all-hosted family even when another family is assigned", () => {
    const server = inventory((rows) =>
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 }),
    );
    const heavy = familyRows("test-heavy", 3, true, 100);
    heavy[0].labels = ["ubuntu-latest"];
    const result = runWatch(
      { polls: [pages([...server, ...heavy])] },
      familyEnvironment(
        { id: "test-server", count: 24, matrix: true, enabled: true },
        { id: "test-heavy", count: 3, matrix: true, enabled: true },
      ),
    );
    expect(result.status, result.output).not.toBe(0);
    expect(result.calls).toHaveLength(1);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it("matches an unsharded API name exactly while excluding its merge job", () => {
    const ui = familyRows("test-ui", 1, false, 100);
    Object.assign(ui[0], { status: "in_progress", runner_id: 9 });
    const result = runWatch(
      { polls: [pages([...ui, { id: 200, name: "test-ui-merge" }])] },
      familyEnvironment({ id: "test-ui", count: 1, matrix: false, enabled: true }),
    );
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it("names the waiting browser family when both recovery dispatches fail", () => {
    const ui = familyRows("test-ui", 1, false, 100);
    const result = runWatch(
      {
        polls: [pages(ui)],
        cancel: [
          { status: 1, error: "HTTP 503" },
          { status: 1, error: "HTTP 503" },
        ],
      },
      familyEnvironment({ id: "test-ui", count: 1, matrix: false, enabled: true }),
    );
    expect(result.status, result.output).not.toBe(0);
    expect(recoveryDispatches(result)).toHaveLength(2);
    expect(result.output).toContain(
      "Could not request a server health check for the queued test-ui jobs",
    );
  });
  it.each(["name", "head", "attempt", "label", "missing"])(
    "does not hide a browser %s fault behind assigned server jobs",
    (fault) => {
      const server = inventory((rows) =>
        Object.assign(rows[0], { status: "in_progress", runner_id: 9 }),
      );
      const ui = familyRows("test-ui", 1, false, 100);
      Object.assign(ui[0], { status: "in_progress", runner_id: 10 });
      if (fault === "name") ui[0].name = "test-ui (1)";
      if (fault === "head") ui[0].head_sha = "b".repeat(40);
      if (fault === "attempt") ui[0].run_attempt = 2;
      if (fault === "label") ui[0].labels[1] = "dt-42-1234-1-test-heavy-1";
      if (fault === "missing") ui.pop();
      const result = runWatch(
        { polls: [pages([...server, ...ui])] },
        familyEnvironment(
          { id: "test-server", count: 24, matrix: true, enabled: true },
          { id: "test-ui", count: 1, matrix: false, enabled: true },
        ),
      );
      expect(result.status, result.output).not.toBe(0);
      expect(recoveryDispatches(result)).toHaveLength(1);
    },
  );

  it("is a successful zero-API no-op with admission but no enabled family", () => {
    const result = runWatch({}, { SHOULD_WATCH: "true", FAMILIES: "[]" });
    expect(result.status, result.output).toBe(0);
    expect(result.calls).toEqual([]);
  });
  it("is a successful zero-API no-op when routing is disabled for this attempt", () => {
    const result = runWatch({}, { SHOULD_WATCH: "false" });
    expect(result.status, result.output).toBe(0);
    expect(result.calls).toEqual([]);
  });
  it("prefers GNU timeout for both the shell and its API requests", () => {
    const result = runWatch({
      polls: [
        pages(
          inventory((rows) => {
            Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
          }),
        ),
      ],
    });
    expect(result.status, result.output).toBe(0);
    expect(result.deadlines).toEqual(
      expect.arrayContaining([
        expect.stringContaining("-k 2s 1260 bash -e"),
        expect.stringContaining(
          "-k 1s 10 gh api repos/o/r/actions/runs/1234/attempts/1/jobs?per_page=30&page=1",
        ),
      ]),
    );
  });
  it("closes API command input rather than sharing the shell heredoc", () => {
    const result = runWatch(
      {
        polls: [
          pages(
            inventory((rows) => {
              Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
            }),
          ),
        ],
      },
      { CHECK_STDIN: "true" },
    );
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it.each(["assigned", "completed"])(
    "accepts a complete inventory with the routed job %s",
    (state) => {
      const entries = inventory((rows) => {
        Object.assign(
          rows[0],
          state === "assigned" ? { status: "in_progress", runner_id: 9 } : { status: "completed" },
        );
      });
      const result = runWatch({ polls: [pages(entries)] });
      expect(result.status, result.output).toBe(0);
      expect(recoveryDispatches(result)).toEqual([]);
    },
  );
  it.each([true, false])(
    "requires both routed shards to leave the queue (both assigned: %s)",
    (both) => {
      const rows = inventory((entries) => {
        Object.assign(entries[0], { status: "in_progress", runner_id: 9 });
        entries[1].labels = ["self-hosted", "dt-42-1234-1-test-server-2"];
        if (both) Object.assign(entries[1], { status: "in_progress", runner_id: 10 });
      });
      const result = runWatch({ polls: [pages(rows)] });
      expect(result.status, result.output).toBe(0);
      expect(recoveryDispatches(result)).toHaveLength(both ? 0 : 1);
    },
  );
  it("does not call an in-progress shard assigned without a positive runner ID", () => {
    const result = runWatch({
      polls: [
        pages(
          inventory((rows) => {
            rows[0].status = "in_progress";
          }),
        ),
      ],
    });
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toHaveLength(1);
  });
  it("allows an initial empty listing and legitimate inventory growth between paginated polls", () => {
    const ready = inventory((rows) => {
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
      rows.push(...Array.from({ length: 10 }, (_, at) => ({ id: 100 + at, name: `other-${at}` })));
    });
    const result = runWatch(
      {
        polls: [[{ total_count: 0, jobs: [] }], pages(inventory()), pages(ready)],
      },
      { SLEEP_OVERRUN: "0" },
    );
    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain("invalid response shape");
    expect(result.calls.some((args) => args.some((arg) => arg.endsWith("&page=2")))).toBe(true);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it("compares the configured label prefix as data", () => {
    const result = runWatch(
      {
        polls: [
          pages(
            inventory((rows) => {
              Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
              rows[0].labels[1] = 'dt"quoted-42-1234-1-test-server-1';
            }),
          ),
        ],
      },
      { LABEL_PREFIX: 'dt"quoted' },
    );
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it.each([
    "missing",
    "duplicate",
    "foreign identity",
    "foreign attempt",
    "foreign head",
    "zero job ID",
    "fractional job ID",
    "string labels",
    "wrong label",
    "changing total",
  ])("never accepts %s inventory and requests visible recovery after the allowance", (fault) => {
    const entries = inventory((rows) => {
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
      if (fault === "missing") rows.pop();
      if (fault === "duplicate") rows[1].id = rows[0].id;
      if (fault === "foreign identity") rows[0].run_id = 5678;
      if (fault === "foreign attempt") rows[0].run_attempt = 2;
      if (fault === "foreign head") rows[0].head_sha = "b".repeat(40);
      if (fault === "zero job ID") rows[0].id = 0;
      if (fault === "fractional job ID") rows[0].id = 1.5;
      if (fault === "string labels") rows[0].labels = "self-hosted dt-42-1234-1-test-server-1";
      if (fault === "wrong label") rows[0].labels[1] = "dt-42-5678-1-test-server-1";
      if (fault === "changing total")
        rows.push(
          ...Array.from({ length: 10 }, (_, at) => ({ id: 100 + at, name: `other-${at}` })),
        );
    });
    const listing = pages(entries);
    if (fault === "changing total") listing[1].total_count++;
    const result = runWatch({ polls: [listing] });
    expect(result.status, result.output).not.toBe(0);
    if (fault === "changing total") expect(result.output).toContain("total changed");
    expect(recoveryDispatches(result)).toHaveLength(1);
  });
  it("refuses more than thirty records in one API page", () => {
    const entries = inventory((rows) => {
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
      rows.push(...Array.from({ length: 10 }, (_, at) => ({ id: 100 + at, name: `other-${at}` })));
    });
    const result = runWatch({ polls: [[{ total_count: entries.length, jobs: entries }]] });
    expect(result.status, result.output).not.toBe(0);
    expect(result.output).toContain("invalid page size");
    expect(recoveryDispatches(result)).toHaveLength(1);
  });
  it("uses the remainder of one ten-second budget for subsequent pages", () => {
    const entries = inventory((rows) => {
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
      rows.push(...Array.from({ length: 10 }, (_, at) => ({ id: 100 + at, name: `other-${at}` })));
    });
    const result = runWatch({ polls: [pages(entries)] }, { PAGE_ONE_SECONDS: "6" });
    expect(result.status, result.output).toBe(0);
    expect(result.deadlines).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "-k 1s 4 gh api repos/o/r/actions/runs/1234/attempts/1/jobs?per_page=30&page=2",
        ),
      ]),
    );
  });
  it("fails a complete all-hosted inventory immediately without cancelling", () => {
    const result = runWatch({
      polls: [
        pages(
          inventory((rows) => {
            rows[0].labels = ["ubuntu-latest"];
          }),
        ),
      ],
    });
    expect(result.status, result.output).not.toBe(0);
    expect(result.calls).toHaveLength(1);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it("fails unreadable inventory but delegates a valid waiting queue", () => {
    for (const jobsError of [false, true]) {
      const result = runWatch({ jobsError });
      expect(result.status, result.output).toBe(jobsError ? 1 : 0);
      if (jobsError) expect(result.output).toContain("HTTP 503");
      expect(recoveryDispatches(result)).toHaveLength(1);
    }
  });
  it.each(["assigned", "waiting"])(
    "retries a failed final inventory and serves a %s result",
    (state) => {
      const rows = inventory((entries) => {
        if (state === "assigned")
          Object.assign(entries[0], { status: "in_progress", runner_id: 9 });
      });
      const result = runWatch({
        polls: [[{ status: 1, error: "HTTP 502 final jobs read" }], pages(rows)],
      });
      expect(result.status, result.output).toBe(0);
      expect(result.output).toContain("HTTP 502 final jobs read");
      expect(
        result.calls.filter((args) => args.some((arg) => arg.includes("/jobs?"))),
      ).toHaveLength(2);
      expect(recoveryDispatches(result)).toHaveLength(state === "assigned" ? 0 : 1);
    },
  );
  it.each([
    ["completed", 1, true],
    ["queued", 1, false],
    ["in_progress", 1, false],
    ["completed", 3, false],
  ])("checks retained label attempt %s/%i", (status, labelAttempt, accepted) => {
    const rows = inventory((entries) => {
      entries.forEach((entry) => {
        entry.run_attempt = 2;
      });
      Object.assign(entries[0], {
        status,
        runner_id: status === "queued" ? 0 : 9,
        labels: ["self-hosted", "dt-42-1234-" + labelAttempt + "-test-server-1"],
      });
    });
    const result = runWatch(
      { polls: [pages(rows)], runs: [{ out: { ...identity, run_attempt: 2 } }] },
      { RUN_ATTEMPT: "2" },
    );
    expect(result.status, result.output).toBe(accepted ? 0 : 1);
    expect(recoveryDispatches(result)).toHaveLength(accepted ? 0 : 1);
  });
  it("names a request timeout with no stderr before refusing the final inventory", () => {
    const result = runWatch({ polls: [[{ status: 124 }]] });
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/124/);
    expect(result.output).toContain("page=1");
  });
  it("reports an exhausted page deadline without stale request stderr", () => {
    const rows = inventory((entries) => {
      entries.push(
        ...Array.from({ length: 10 }, (_, at) => ({ id: 100 + at, name: "other-" + at })),
      );
    });
    const listing = pages(rows);
    const result = runWatch(
      { polls: [[{ out: listing[0], error: "stale stderr marker" }, listing[1]]] },
      { PAGE_ONE_SECONDS: "10" },
    );
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/[Dd]eadline/);
    expect(result.output).toContain("page=2");
    expect(result.output).not.toContain("stale stderr marker");
  });
  it("stops after one final invalid inventory without another sleep", () => {
    const result = runWatch({ jobsError: true }, { FREEZE_CLOCK: "true" });
    expect(result.status, result.output).toBe(1);
    expect(result.calls.filter((args) => args.some((arg) => arg.includes("/jobs?")))).toHaveLength(
      11,
    );
    expect(result.sleeps).toEqual(Array(10).fill("30"));
  });
  it("caps the final inventory read at the remaining outer deadline", () => {
    const ready = inventory((rows) => {
      Object.assign(rows[0], { status: "in_progress", runner_id: 9 });
    });
    const result = runWatch(
      { polls: [[{ status: 1, error: "HTTP 502" }], pages(ready)] },
      { SLEEP_OVERRUN: "1225" },
    );
    expect(result.status, result.output).toBe(0);
    expect(result.deadlines).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "-k 1s 5 gh api repos/o/r/actions/runs/1234/attempts/1/jobs?per_page=30&page=1",
        ),
      ]),
    );
  });
  it("makes no more than ten ordinary inventory polls even when the clock does not advance", () => {
    const result = runWatch({}, { FREEZE_CLOCK: "true" });
    expect(result.status, result.output).toBe(0);
    expect(result.calls.filter((args) => args.some((arg) => arg.includes("/jobs?")))).toHaveLength(
      10,
    );
    expect(recoveryDispatches(result)).toHaveLength(1);
    expect(result.sleeps).toEqual(Array(10).fill("30"));
  });
  it.each([
    [300, null, []],
    [299, "1970-01-01T00:01:41Z", ["30"]],
  ])("counts %i seconds already spent waiting for a server runner", (age, started, sleeps) => {
    const jobs = inventory((entries) => {
      entries[0].created_at = "1970-01-01T00:01:40Z";
      entries[0].started_at = started;
      entries[1].created_at = "1970-01-01T00:00:01Z";
    });
    const result = runWatch({ now: 400, polls: [pages(jobs)] }, { SLEEP_OVERRUN: "0" });
    expect(result.status, result.output).toBe(0);
    expect(result.sleeps).toEqual(sleeps);
    expect(recoveryDispatches(result)).toHaveLength(1);
  });
  it.each([
    ["in_progress", 0],
    ["queued", 9],
  ])("keeps polling an old %s job with runner id %i", (status, runner_id) => {
    const jobs = inventory((entries) => {
      Object.assign(entries[0], { status, runner_id, created_at: "1970-01-01T00:01:40Z" });
    });
    const result = runWatch({ now: 400, polls: [pages(jobs)] }, { SLEEP_OVERRUN: "0" });
    expect(result.status, result.output).toBe(0);
    expect(result.elapsed).toBe(700);
    expect(recoveryDispatches(result)).toHaveLength(1);
  });
  it("waits five minutes before requesting independent recovery of a queued run", () => {
    const result = runWatch({}, { SLEEP_OVERRUN: "0" });
    expect(result.status, result.output).toBe(0);
    expect(result.elapsed).toBe(300);
    expect(result.sleeps).toEqual(Array(10).fill("30"));
    expect(recoveryDispatches(result)).toHaveLength(1);
  });
  it("does not cancel a matching attempt that has already completed", () => {
    const result = runWatch({ runs: [{ out: { ...identity, status: "completed" } }] });
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toEqual([]);
  });
  it.each([{ id: 999 }, { run_attempt: 2 }, { head_sha: "b".repeat(40) }])(
    "refuses recovery dispatch after an identity change %j",
    (change) => {
      const result = runWatch({ runs: [{ out: { ...identity, ...change } }] });
      expect(result.status, result.output).not.toBe(0);
      expect(recoveryDispatches(result)).toEqual([]);
    },
  );
  it("retries a failed recovery dispatch once and passes only after it is accepted", () => {
    const result = runWatch({ cancel: [{ status: 1, error: "HTTP 503" }, {}] });
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toHaveLength(2);
  });
  it("stops retrying a refused recovery dispatch once the same run attempt has completed", () => {
    const result = runWatch({
      cancel: [{ status: 1, error: "HTTP 409" }],
      runs: [{ out: identity }, { out: { ...identity, status: "completed" } }],
    });
    expect(result.status, result.output).toBe(0);
    expect(recoveryDispatches(result)).toHaveLength(1);
    const rejected = runWatch({ cancel: [{ status: 1, error: "HTTP 409" }] });
    expect(rejected.status, rejected.output).not.toBe(0);
    expect(recoveryDispatches(rejected)).toHaveLength(2);
  });
  it("caps the complete watchdog at 200 HTTP requests, including pagination", () => {
    const entries = inventory((rows) => {
      rows.push(...Array.from({ length: 600 }, (_, at) => ({ id: 100 + at, name: `other-${at}` })));
    });
    const result = runWatch({ polls: [pages(entries)] }, { FREEZE_CLOCK: "true" });
    expect(result.status, result.output).not.toBe(0);
    expect(result.calls).toHaveLength(200);
    expect(result.output).toContain("API call limit");
  }, 60_000);
});

// `pnpm ls` runs two ways here, under two timeouts:
//   * `workspaceListing()` runs once, through `spawnSync`, while the file is collected
//     (`scriptsByPackage()` needs it then). `spawnSync` blocks the event loop, so no Vitest timer
//     can fire meanwhile; only its own `timeout`, `PNPM_LS_SPAWN_TIMEOUT_MS`, kills a hung child,
//     and `pnpmLs` turns the killed result into a thrown error.
//   * The shard cases' `selects(...)` calls run side by side through `execFile`, under the same
//     per-call kill. There the per-test bound, `PNPM_LS_TEST_TIMEOUT_MS`, can fail a case while a
//     call is still running, but it does not stop the child: the per-call kill does, and so does
//     the shards' `afterEach`, which aborts every call still running when a case ends. The per-call
//     kill is the smaller, so a hung call fails with its own error rather than a bare timeout.
const PNPM_LS_SPAWN_TIMEOUT_MS = 30_000;
const PNPM_LS_TEST_TIMEOUT_MS = 60_000;

const STREAM_JOB = "test-server-stream";
const STREAM_TEST_FILES = [
  "src/stream-loop.e2e.test.ts",
  "src/stream-pause.e2e.test.ts",
  "src/direct-bucket-shutdown.e2e.test.ts",
  "src/s3-rehearsal-scenarios.e2e.test.ts",
  "src/aws-send-gate.e2e.test.ts",
  "src/aws-rehearsal-interrupt.e2e.test.ts",
  "src/testing/s3-test-server.test.ts",
  "src/start-full-disk.e2e.test.ts",
  "src/start-again-full-disk.e2e.test.ts",
  "src/start-from-spare.e2e.test.ts",
  "src/backup-room.e2e.test.ts",
  "src/handover-refetch-full-disk.e2e.test.ts",
  "src/handover-placement-full-disk.e2e.test.ts",
  "src/restore-full-disk.e2e.test.ts",
  "src/pay-for-items-full-disk.e2e.test.ts",
  "src/spare-store.test.ts",
  "src/spare-join.e2e.test.ts",
  "src/spare-practice-mark.e2e.test.ts",
];
const STREAM_BINARY_INSTALLERS = [
  "node scripts/setup-litestream.mjs",
  "node scripts/setup-s3-test-server.mjs",
];

/**
 * ci.yml's jobs as `{id, body}`, in file order.
 *
 * A job id is the only KEY at two-space indent below `jobs:`: job bodies start at four, and
 * comments and `run: |` blocks go deeper still. Scanning from `jobs:` rather than from the top of
 * the file is what keeps `on:`'s own `push:` and `pull_request:` out — they sit at that same indent.
 */
const jobs = (() => {
  const jobsKey = lines.indexOf("jobs:");
  if (jobsKey === -1) throw new Error("ci.yml has no top-level `jobs:` key");

  const starts = [];
  for (let i = jobsKey + 1; i < lines.length; i++) {
    const id = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i])?.[1];
    if (id !== undefined) starts.push({ id, at: i });
  }

  return starts.map(({ id, at }, index) => ({
    id,
    body: lines.slice(at + 1, starts[index + 1]?.at ?? lines.length),
  }));
})();

/**
 * The workflow-level `concurrency:` block, as two strings: the group expression and the
 * cancel-in-progress expression. Missing block, or a missing key, throws — an extraction that
 * silently found nothing would make every case below pass against an empty string. A key that is
 * PRESENT but empty yields "" instead, which is why the cases assert on CONTENT rather than on
 * having found a line.
 */
const concurrency = (() => {
  const at = lines.indexOf("concurrency:");
  if (at === -1) throw new Error("ci.yml has no top-level `concurrency:` key");

  const body = [];
  for (let i = at + 1; i < lines.length && /^(\s|$)/.test(lines[i]); i++) body.push(lines[i]);

  const valueOf = (key) => {
    const line = body.find((entry) => entry.trimStart().startsWith(`${key}:`));
    if (line === undefined) throw new Error(`ci.yml's concurrency block has no \`${key}:\``);
    return line.slice(line.indexOf(":") + 1).trim();
  };

  return { group: valueOf("group"), cancelInProgress: valueOf("cancel-in-progress") };
})();

/** One job by id, throwing rather than returning undefined for a caller to read as "no needs". */
function job(id) {
  const found = jobs.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`ci.yml has no \`${id}\` job`);
  return found;
}

/** A job's `needs:` entries when written as a block list, which only `ci` uses. */
function needsOf(body) {
  const at = body.findIndex((line) => /^ {4}needs:\s*$/.test(line));
  if (at === -1) return [];

  const entries = [];
  for (const line of body.slice(at + 1)) {
    const entry = /^ {6}- (\S+)\s*$/.exec(line)?.[1];
    if (entry === undefined) break;
    entries.push(entry);
  }
  return entries;
}

/** A job's `outputs:` keys. */
function outputsOf(body) {
  const at = body.findIndex((line) => /^ {4}outputs:\s*$/.test(line));
  if (at === -1) return [];

  const keys = [];
  for (const line of body.slice(at + 1)) {
    const key = /^ {6}([A-Za-z0-9_-]+):/.exec(line)?.[1];
    if (key === undefined) break;
    keys.push(key);
  }
  return keys;
}

/** Package membership gates; coverage mode is checked separately. */
function gatesRead(body) {
  const ifLine = body.find((line) => /^ {4}if:/.test(line)) ?? "";
  return [...ifLine.matchAll(/needs\.changes\.outputs\.([A-Za-z0-9_-]+)/g)]
    .map(([, name]) => name)
    .filter((name) => name !== "full");
}

/**
 * The lines of a job's `Run the … shard` step, or undefined when it has none.
 *
 * Anchored on the step NAME rather than on the job's last `run:`, so the checkout, the install and
 * the Playwright steps cannot be mistaken for the one that runs the tests.
 */
function shardStep(body) {
  const at = body.findIndex((line) => /^ {6}- name: Run the .* shard\s*$/.test(line));
  if (at === -1) return undefined;

  const next = body.findIndex((line, index) => index > at && /^ {6}- /.test(line));
  return body.slice(at, next === -1 ? body.length : next);
}

/**
 * The literal `--filter "<value>"` arguments in a step, deduped, in file order.
 *
 * Two kinds of line are dropped first:
 *
 *   COMMENTS. ci.yml's prose quotes filter spellings that were tried and REJECTED; reading those as
 *   arguments would assert against a filter list nothing runs.
 *
 *   ANYTHING HOLDING A `$`. The scoped path builds `--filter "$pkg"` in a shell loop, one per
 *   changed package. On a GLOBAL scope that loop runs zero times, and a global scope is the case
 *   this suite is about: it is the run that has to cover every package.
 */
function literalFilters(step) {
  const found = new Set();
  for (const line of step) {
    if (line.trim().startsWith("#")) continue;
    for (const [, value] of line.matchAll(/--filter "([^"]+)"/g)) {
      if (!value.includes("$")) found.add(value);
    }
  }
  return [...found];
}

/** Every shard job in ci.yml, as `{id, filters}`. */
const shards = jobs
  .map(({ id, body }) => ({ id, step: shardStep(body) }))
  .filter(({ step }) => step !== undefined)
  .map(({ id, step }) => ({ id, filters: literalFilters(step) }));

// ---- Sharded jobs ----
//
// A package too big for one runner shards its test FILES with vitest's `--shard=i/N` (a matrix
// job), each shard emitting a PARTIAL-coverage `blob`; a paired merge job merges the blobs and
// enforces the coverage thresholds on the TOTAL. None of that is visible to the partition checks
// above — a sharded job still selects its one package, once.

/** A job's `needs:` in EITHER inline (`needs: [a, b]`) or block (`needs:\n  - a`) form. */
function allNeedsOf(body) {
  const inline = body.find((line) => /^ {4}needs:\s*\[/.test(line));
  if (inline !== undefined) {
    return [...inline.matchAll(/[[,]\s*([A-Za-z0-9_-]+)/g)].map(([, id]) => id);
  }
  return needsOf(body);
}

/** The package a non-comment line runs `pnpm --filter "<pkg>" <script>` for, or undefined. */
function packageRunning(body, script) {
  for (const line of body) {
    if (line.trim().startsWith("#")) continue;
    const found = new RegExp(`pnpm --filter "([^"]+)" ${script}\\b`).exec(line);
    if (found !== null) return found[1];
  }
  return undefined;
}

/** The inline `strategy.matrix.shard` list as strings, e.g. ["1","2","3"], or undefined. */
function matrixShards(body, full = "true") {
  const expression = body.find((line) => line.startsWith("        shard: ${{ "));
  if (expression) {
    const context = routingContext();
    context.needs.changes.outputs.full = full;
    return Array.from(expressionValue(expression, context), String);
  }
  const line = body.find((candidate) => /^ {8}shard:\s*\[/.test(candidate));
  if (line === undefined) return undefined;
  const inner = /\[([^\]]*)\]/.exec(line)?.[1] ?? "";
  return inner
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * The N in `--shard=${{ matrix.shard }}/N`, or undefined when absent. The regex requires the
 * numerator to be the matrix variable, so a constant numerator (every leg running one shard) makes
 * this undefined and fails the case rather than passing on a hidden bug.
 */
function shardDenominator(body, full = "true") {
  for (const line of body) {
    if (line.trim().startsWith("#")) continue;
    if (
      line.trim().replace(/\\$/, "").trim() ===
      "--shard=${{ matrix.shard }}/${{ strategy.job-total }}"
    )
      return matrixShards(body, full)?.length;
    const found = /--shard=\$\{\{\s*matrix\.shard\s*\}\}\/(\d+)/.exec(line);
    if (found !== null) return Number(found[1]);
  }
  return undefined;
}

/** The FIRST matrix-named upload's base name (`name: <base>-${{ matrix.shard }}`): the blob. */
function artifactUploadBase(body) {
  const line = body.find((candidate) =>
    /^ {10}name: \S+-\$\{\{\s*matrix\.shard\s*\}\}\s*$/.test(candidate),
  );
  return line === undefined ? undefined : /name: (\S+?)-\$\{\{/.exec(line)?.[1];
}

/** The non-comment lines of the FIRST matrix-named upload step (the blob), or undefined. */
function artifactUploadStep(body) {
  const named = body.findIndex((line) =>
    /^ {10}name: \S+-\$\{\{\s*matrix\.shard\s*\}\}\s*$/.test(line),
  );
  if (named === -1) return undefined;
  const start = body.findLastIndex((line, index) => index < named && /^ {6}- /.test(line));
  const next = body.findIndex((line, index) => index > named && /^ {6}- /.test(line));
  return body
    .slice(start, next === -1 ? body.length : next)
    .filter((line) => !line.trim().startsWith("#"));
}

/** The blob artifact's base name from the download action or coverage helper. */
function jobPermissions(body) {
  const permissionsAt = body.findIndex((line) => /^ {4}permissions:\s*$/.test(line));
  if (permissionsAt === -1) return null;
  const granted = [];
  for (const line of body.slice(permissionsAt + 1)) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if (!/^ {6}\S/.test(line)) break;
    granted.push(line.trim());
  }
  return granted;
}

function artifactDownloadBase(body) {
  const helper = body.find((candidate) =>
    candidate.includes("run: node scripts/download-coverage-blobs.mjs"),
  );
  if (helper !== undefined) return /download-coverage-blobs.mjs '(\S+?)-\*'/.exec(helper)?.[1];
  const line = body.find((candidate) => /^ {10}pattern: \S+-\*\s*$/.test(candidate));
  return line === undefined ? undefined : /pattern: (\S+?)-\*/.exec(line)?.[1];
}

const testShardJobs = jobs
  .map(({ id, body }) => ({ id, body, pkg: packageRunning(body, "test:shard") }))
  .filter(({ pkg }) => pkg !== undefined);
const shardedJobs = testShardJobs.filter(({ body }) => matrixShards(body) !== undefined);
const mergeJobs = jobs
  .map(({ id, body }) => ({ id, body, pkg: packageRunning(body, "test:merge") }))
  .filter(({ pkg }) => pkg !== undefined);

/** A job's `if:` gates read exactly `code` plus one SCOPE_GATES-defined gate. */
function expectGatedOnCodePlusOneScope(read) {
  const names = SCOPE_GATES.map((gate) => gate.output);
  expect(read).toContain("code");
  const own = read.filter((name) => name !== "code");
  expect(own).toHaveLength(1);
  expect(names).toContain(own[0]);
}

let listing;

/** `pnpm ls -r --depth -1 --json`, run once on first use and shared by every caller. */
function workspaceListing() {
  listing ??= pnpmLs(["ls", "-r", "--depth", "-1", "--json"]);
  return listing;
}

/** Every workspace member's package.json `scripts`, keyed by package name (never the root). */
function scriptsByPackage() {
  const map = new Map();
  for (const pkg of workspaceListing()) {
    if (resolve(pkg.path) === resolve(repoRoot)) continue;
    map.set(
      pkg.name,
      JSON.parse(readFileSync(join(pkg.path, "package.json"), "utf8")).scripts ?? {},
    );
  }
  return map;
}

/**
 * The default runner behind `pnpmLs`: `pnpm <args>` under the per-call kill timeout (see the
 * two-timeout note above). `spawn` is injected only so a test can assert the `timeout` is passed.
 */
function spawnPnpm(args, spawn = spawnSync) {
  return spawn("pnpm", args, {
    encoding: "utf8",
    cwd: repoRoot,
    timeout: PNPM_LS_SPAWN_TIMEOUT_MS,
  });
}

/**
 * Run `pnpm <args>` via `run` and return its parsed-JSON stdout, or throw an Error naming the
 * command, so a killed child fails loudly rather than as `expected null to be 0`.
 */
function pnpmLs(args, run = spawnPnpm) {
  return parsePnpm(args, run(args));
}

/**
 * The default runner behind `pnpmLsAsync`: `pnpm <args>` under the same per-call kill timeout,
 * without blocking, and killed when `signal` aborts. Resolves to `spawnSync`'s result shape.
 * `exec` is injected only so a test can assert what is passed.
 */
function execPnpm(args, signal, exec = execFile) {
  return new Promise((resolveRun) => {
    exec(
      "pnpm",
      args,
      { encoding: "utf8", cwd: repoRoot, timeout: PNPM_LS_SPAWN_TIMEOUT_MS, signal },
      (error, stdout, stderr) => {
        if (error === null) resolveRun({ status: 0, error: undefined, stdout, stderr });
        else if (typeof error.code === "number") {
          resolveRun({ status: error.code, error: undefined, stdout, stderr });
        } else resolveRun({ status: null, error, stdout, stderr });
      },
    );
  });
}

/** `pnpmLs`, run without blocking so several can run side by side. */
async function pnpmLsAsync(args, signal, run = execPnpm) {
  return parsePnpm(args, await run(args, signal));
}

function parsePnpm(args, result) {
  if (result.error !== undefined) {
    throw new Error(
      `\`pnpm ${args.join(" ")}\` failed to run (killed after ${PNPM_LS_SPAWN_TIMEOUT_MS}ms?): ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(`\`pnpm ${args.join(" ")}\` exited ${result.status}: ${result.stderr}`);
  }
  return JSON.parse(result.stdout);
}

/** Each filter set's answer from `selects`, kept only once it has succeeded. */
const selections = new Map();

/**
 * What `pnpm <filters> ls --depth -1 --json` really selects, minus the workspace ROOT.
 *
 * The root is dropped by PATH rather than by name, exactly as `workspacePackages`
 * (scripts/changed-packages.mjs) drops it, because a member's name is a manifest field anyone can
 * change while its path is a fact about the tree.
 *
 * Dropping it is not cosmetic: `pnpm ls` LISTS the root and `pnpm run` does NOT RUN it.
 */
async function selects(filters, signal) {
  const key = JSON.stringify(filters);
  const known = selections.get(key);
  if (known !== undefined) return known;
  const names = (
    await pnpmLsAsync(
      [...filters.flatMap((filter) => ["--filter", filter]), "ls", "--depth", "-1", "--json"],
      signal,
    )
  )
    .filter((pkg) => resolve(pkg.path) !== resolve(repoRoot))
    .map((pkg) => pkg.name);
  selections.set(key, names);
  return names;
}

/** Every workspace member (never the root) that declares a `test:coverage` script. */
function membersDeclaringTests() {
  return workspaceListing()
    .filter((pkg) => resolve(pkg.path) !== resolve(repoRoot))
    .filter(
      (pkg) =>
        JSON.parse(readFileSync(join(pkg.path, "package.json"), "utf8")).scripts?.[
          "test:coverage"
        ] !== undefined,
    )
    .map((pkg) => pkg.name);
}

let browserMembers;
/** Every workspace member that declares the Vitest browser provider, with its parsed package.json. */
function browserManifests() {
  browserMembers ??= workspaceListing()
    .filter((pkg) => resolve(pkg.path) !== resolve(repoRoot))
    .map((pkg) => ({
      name: pkg.name,
      manifest: JSON.parse(readFileSync(join(pkg.path, "package.json"), "utf8")),
    }))
    .filter(
      ({ manifest }) => manifest.devDependencies?.["@vitest/browser-playwright"] !== undefined,
    );
  return browserMembers;
}

/** Every workspace member that declares the Vitest browser provider. */
function browserPackages() {
  return browserManifests().map(({ name }) => name);
}

describe("the browser-mode packages' vite", () => {
  it("every package that declares the browser provider declares packages/ui's vite range, compared as exact text", () => {
    const uiManifest = JSON.parse(readFileSync(join(repoRoot, "packages/ui/package.json"), "utf8"));
    const range = uiManifest.devDependencies?.vite;
    expect(range).toEqual(expect.any(String));
    const browser = browserManifests();
    expect(browser.length).toBeGreaterThan(0);
    const missing = browser
      .filter(({ manifest }) => manifest.devDependencies?.vite !== range)
      .map(({ name }) => name)
      .sort();
    expect(missing, `these browser-mode packages do not declare vite ${range}`).toEqual([]);
  });
});

describe("pnpmLs (the subprocess guard)", () => {
  it("returns parsed stdout on a clean exit", () => {
    const ok = () => ({
      status: 0,
      error: undefined,
      stdout: '[{"name":"@waitron/x"}]',
      stderr: "",
    });
    expect(pnpmLs(["ls"], ok)).toEqual([{ name: "@waitron/x" }]);
  });

  it("throws, naming the command and stderr, on a non-zero exit", () => {
    const failed = () => ({ status: 1, error: undefined, stdout: "", stderr: "boom" });
    expect(() => pnpmLs(["ls", "-r"], failed)).toThrow(/pnpm ls -r.*exited 1.*boom/);
  });

  it("throws, naming the command, when the child errors (the timeout-kill shape)", () => {
    const killed = () => ({
      status: null,
      signal: "SIGTERM",
      error: Object.assign(new Error("spawnSync pnpm ETIMEDOUT"), { code: "ETIMEDOUT" }),
      stdout: "",
      stderr: "",
    });
    expect(() => pnpmLs(["ls"], killed)).toThrow(/pnpm ls.*failed to run.*ETIMEDOUT/);
  });

  it("the default runner passes the per-call kill timeout to spawnSync", () => {
    let opts;
    const spy = (_cmd, _args, options) => {
      opts = options;
      return { status: 0, error: undefined, stdout: "[]", stderr: "" };
    };
    spawnPnpm(["ls"], spy);
    expect(opts.timeout).toBe(PNPM_LS_SPAWN_TIMEOUT_MS);
  });

  it("really kills a hung child via spawnSync's own timeout", () => {
    const hang = () =>
      spawnSync("node", ["-e", "setTimeout(() => {}, 60000)"], { encoding: "utf8", timeout: 500 });
    expect(() => pnpmLs(["ls"], hang)).toThrow(/failed to run/);
  });
});

describe("pnpmLsAsync (the side-by-side subprocess guard)", () => {
  const hang = ["-e", "setTimeout(() => {}, 60000)"];
  /** `execPnpm`'s own option and result handling, running `node <args>` in place of pnpm. */
  const asNode =
    (nodeArgs, overrides = {}) =>
    (_cmd, _args, options, callback) =>
      execFile("node", nodeArgs, { ...options, ...overrides }, callback);

  it("returns parsed stdout on a clean exit", async () => {
    const ok = async () => ({
      status: 0,
      error: undefined,
      stdout: '[{"name":"@waitron/x"}]',
      stderr: "",
    });
    await expect(pnpmLsAsync(["ls"], undefined, ok)).resolves.toEqual([{ name: "@waitron/x" }]);
  });

  it("throws, naming the command and stderr, on a non-zero exit", async () => {
    const failed = async () => ({ status: 1, error: undefined, stdout: "", stderr: "boom" });
    await expect(pnpmLsAsync(["ls", "-r"], undefined, failed)).rejects.toThrow(
      /pnpm ls -r.*exited 1.*boom/,
    );
  });

  it("throws, naming the command, when the child errors (the timeout-kill shape)", async () => {
    const killed = async () => ({
      status: null,
      error: Object.assign(new Error("Command failed: pnpm ls"), { killed: true, code: null }),
      stdout: "",
      stderr: "",
    });
    await expect(pnpmLsAsync(["ls"], undefined, killed)).rejects.toThrow(
      /pnpm ls.*failed to run.*Command failed/,
    );
  });

  it("the default runner passes the per-call kill timeout and the signal to execFile", async () => {
    let seen;
    const spy = (cmd, args, options, callback) => {
      seen = { cmd, args, options };
      callback(null, "[]", "");
    };
    const { signal } = new AbortController();
    await expect(execPnpm(["ls"], signal, spy)).resolves.toEqual({
      status: 0,
      error: undefined,
      stdout: "[]",
      stderr: "",
    });
    expect(seen.cmd).toBe("pnpm");
    expect(seen.args).toEqual(["ls"]);
    expect(seen.options.timeout).toBe(PNPM_LS_SPAWN_TIMEOUT_MS);
    expect(seen.options.signal).toBe(signal);
    expect(seen.options.cwd).toBe(repoRoot);
  });

  it("the default runner reports a real child's exit status and stderr", async () => {
    const exits = asNode(["-e", "process.stderr.write('boom'); process.exit(3)"]);
    await expect(
      pnpmLsAsync(["ls"], undefined, (args) => execPnpm(args, undefined, exits)),
    ).rejects.toThrow(/pnpm ls.*exited 3.*boom/);
  });

  it("really kills a hung child via execFile's own timeout", async () => {
    const started = Date.now();
    const slow = asNode(hang, { timeout: 500 });
    await expect(
      pnpmLsAsync(["ls"], undefined, (args) => execPnpm(args, undefined, slow)),
    ).rejects.toThrow(/failed to run/);
    expect(Date.now() - started).toBeLessThan(PNPM_LS_SPAWN_TIMEOUT_MS);
  });

  it("really kills a hung child when its signal aborts", async () => {
    const calls = new AbortController();
    const started = Date.now();
    const run = pnpmLsAsync(["ls"], calls.signal, (args, signal) =>
      execPnpm(args, signal, asNode(hang)),
    );
    setTimeout(() => calls.abort(), 100);
    await expect(run).rejects.toThrow(/failed to run.*aborted/);
    expect(Date.now() - started).toBeLessThan(PNPM_LS_SPAWN_TIMEOUT_MS);
  });
});

describe("the workflow's concurrency group", () => {
  it("was parsed at all", () => {
    expect(concurrency.group).toContain("github.workflow");
    expect(concurrency.cancelInProgress).not.toBe("");
  });

  // GitHub allows only one PENDING run per group and a newer arrival cancels the one already
  // waiting, which `cancel-in-progress` does not reach. Receipt: `docs/developers/ci-and-gates.md`.
  // These cases pin how the expression is written, not what GitHub evaluates it to.
  //
  // The operand ORDER is pinned, not just the names: `push && github.ref || github.run_id` reads
  // plausibly, mentions both, and puts every push back into one group per branch.
  it("gives every push a group of its own, so one push cannot displace another", () => {
    expect(concurrency.group).toMatch(
      /github\.event_name\s*!=\s*'pull_request'\s*&&\s*github\.run_id\s*\|\|\s*github\.ref/,
    );
  });

  // Anchored at both ends, so an appended `|| true` — which would cancel pushes again — fails here.
  it("still lets a pull request's newer run supersede its own older one", () => {
    expect(concurrency.cancelInProgress).toMatch(
      /^\$\{\{\s*github\.event_name\s*==\s*'pull_request'\s*\}\}$/,
    );
  });

  // The script's own behaviour is `scripts/main-tag-guard.test.mjs`; this pins that the job ASKS.
  it("has the publish job ask before it moves the `:main` tag, and obey the answer", () => {
    const body = job("publish").body;
    const text = body.join("\n");
    expect(text).toMatch(/decision=\$\((?:timeout \d+ )?scripts\/main-tag-guard\.sh[^)]*\)/);

    // Asking is not obeying: a `tags=` line that added `:main` unconditionally would leave the call
    // above in place and still publish the backwards tag.
    const moveArm = body.findIndex((line) => /^\s*move\)\s*$/.test(line));
    const armEnd = body.findIndex((line, index) => index > moveArm && /^\s*;;\s*$/.test(line));
    expect(moveArm).toBeGreaterThan(-1);
    expect(armEnd).toBeGreaterThan(moveArm);

    // Matching the VARIABLE and the tag, rather than one exact line, catches a `:main` appended
    // somewhere else in the step.
    const setsMainTag = (line) => /[a-z_]*tags="[^"]*repo:main"/.test(line);
    const setters = body
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => setsMainTag(line));
    expect(setters.length).toBeGreaterThanOrEqual(3);
    expect(setters.filter(({ index }) => index < moveArm || index > armEnd)).toEqual([]);
  });
});

describe("ci.yml's job graph", () => {
  it("was parsed at all", () => {
    expect(jobs.length).toBeGreaterThan(1);
    expect(jobs.map((entry) => entry.id)).toContain("ci");
  });

  // `publish` and `release` are the deliberate exceptions: they run AFTER `ci` (`publish` needs
  // `ci`, `release` needs `publish`), so neither can be in `ci`'s needs without a cycle. The next
  // case pins publish's safety instead, and "the release job" pins release's.
  it("names every other job in `ci`'s needs, except the post-`ci` publish and release", () => {
    const others = jobs
      .map((entry) => entry.id)
      .filter((id) => !["ci", "publish", "release"].includes(id));
    expect(others.length).toBeGreaterThan(0);
    expect([...needsOf(job("ci").body)].sort()).toEqual([...others].sort());
  });

  it("gates the publish job downstream of the full `ci` aggregate", () => {
    const body = job("publish").body;
    expect(allNeedsOf(body)).toContain("ci");
    const ifLine = body.find((line) => /^ {4}if:/.test(line)) ?? "";
    // The success comparison itself, not a mention: `== 'failure'` also mentions `needs.ci.result`.
    expect(ifLine).toMatch(/needs\.ci\.result\s*==\s*'success'/);
  });

  it.each([
    ["ordinary main", "push", "false", "success", true, false, false],
    ["full main with skipped ancestors", "schedule", "true", "success", false, false, true],
    ["documentation", "push", "false", "success", false, false, false],
    ["pull request", "pull_request", "false", "success", false, false, false],
    ["manual recovery", "workflow_dispatch", "true", "success", true, false, true],
    ["failed aggregate", "push", "true", "failure", false, false, false],
    ["cancelled aggregate", "push", "true", "cancelled", false, false, false],
    ["skipped aggregate", "push", "true", "skipped", false, false, false],
    ["cancelled run", "push", "true", "success", false, true, false],
  ])(
    "publication condition serves %s",
    (_name, event, code, ci, ancestorsSucceeded, cancelled, expected) => {
      const line = job("publish").body.find((entry) => /^ {4}if:/.test(entry));
      expect(line).toBeDefined();
      let condition = line.replace(/^ {4}if:\s*/, "");
      // GitHub adds success() when no status function is present; skipped ancestors fail it.
      if (!/\b(?:always|success|failure|cancelled)\s*\(/.test(condition))
        condition = `success() && (${condition})`;
      const expression = condition
        .replace(/github\.event_name/g, JSON.stringify(event))
        .replace(/needs\.changes\.outputs\.full/g, JSON.stringify(code))
        .replace(/github\.ref/g, JSON.stringify("refs/heads/main"))
        .replace(/startsWith\(github.ref, [^)]*\)/g, "false")
        .replace(/needs\.ci\.result/g, JSON.stringify(ci))
        .replace(/always\(\)/g, "true")
        .replace(/success\(\)/g, JSON.stringify(ancestorsSucceeded && !cancelled))
        .replace(/cancelled\(\)/g, JSON.stringify(cancelled))
        .replace(/==/g, "===")
        .replace(/!=/g, "!==");
      expect(
        Boolean(
          new Function("startsWith", `return (${expression});`)((text, prefix) =>
            text.startsWith(prefix),
          ),
        ),
      ).toBe(expected);
    },
  );

  it("publishes the print-agent image from the gated publish job", () => {
    const body = job("publish").body.join("\n");
    expect(body).toContain("target: print-agent");
    expect(body).toContain("tags: ${{ steps.tags.outputs.agent_tags }}");
  });

  it("needs nothing that is not a job in this file", () => {
    const ids = jobs.map((entry) => entry.id);
    const needs = needsOf(job("ci").body);
    expect(needs.length).toBeGreaterThan(0);
    expect(needs.filter((entry) => !ids.includes(entry))).toEqual([]);
  });
});

const NEEDS_STEP =
  "Fail unless every needed job succeeded or was skipped, and no selected package's merge job was skipped";
const JOBS_API_STEP = "Fail unless GitHub's jobs API reports every needed job succeeded or skipped";

/**
 * One of the `ci` job's steps, found by its `name:`: its own keys (indent 8), every line of it, and
 * its `run: |` script, dedented. Weaker than GitHub: the `env:` values are read as text, so what
 * `${{ toJSON(needs) }}` and the other expressions evaluate to is GitHub's.
 */
function ciStepNamed(name) {
  const body = job("ci").body;
  const stepsAt = body.findIndex((line) => /^ {4}steps:\s*$/.test(line));
  if (stepsAt === -1) throw new Error("the `ci` job has no `steps:`");
  const starts = [];
  for (let at = stepsAt + 1; at < body.length; at++) if (/^ {6}- /.test(body[at])) starts.push(at);
  const steps = starts.map((at, index) => body.slice(at, starts[index + 1] ?? body.length));
  const named = steps.filter((lines) =>
    lines.some(
      (line, at) =>
        (at === 0 || /^ {8}\S/.test(line)) && line.trim().replace(/^- /, "") === `name: ${name}`,
    ),
  );
  if (named.length !== 1)
    throw new Error(`the \`ci\` job has ${named.length} steps named "${name}", not one`);

  const step = named[0];
  const keys = step.filter((line, at) => at === 0 || /^ {8}\S/.test(line));
  const runAt = step.findIndex((line) => /^ {8}run: \|\s*$/.test(line));
  if (runAt === -1) throw new Error(`the \`ci\` job's step "${name}" has no \`run: |\` block`);
  const script = [];
  for (const line of step.slice(runAt + 1)) {
    if (line.trim() !== "" && !line.startsWith(" ".repeat(10))) break;
    script.push(line.slice(10));
  }
  return { keys, step, script: script.join("\n") };
}

/** The `ci` job's first step, which reads `needs`. */
function ciVerdictStep() {
  return ciStepNamed(NEEDS_STEP);
}

/** The `ci` job's second step, which reads GitHub's jobs API. */
function ciJobsApiStep() {
  return ciStepNamed(JOBS_API_STEP);
}

// The slowest default-window case took 4.6 s in three root projects run at once beside eight CPU
// burners, and 3.2 s in an idle root run; a 10 s kill fired in lane G's loaded push on 2026-10-16
// (A751).
const VERDICT_SPAWN_TIMEOUT_MS = 30_000;

// A case's per-test bound clears the kill bound of every run it makes, plus five seconds for the
// rest.
const ONE_RUN_TEST_TIMEOUT_MS = 35_000;
const TWO_RUNS_TEST_TIMEOUT_MS = 65_000;
const THREE_RUNS_TEST_TIMEOUT_MS = 95_000;
const FOUR_RUNS_TEST_TIMEOUT_MS = 125_000;
const FIVE_RUNS_TEST_TIMEOUT_MS = 155_000;
// The merge-job cases run once, or three times, per merge job, and are bounded for this many.
const MERGE_JOBS_BOUNDED = 7;
const TWENTY_ONE_RUNS_TEST_TIMEOUT_MS = 635_000;
const SEVEN_RUNS_TEST_TIMEOUT_MS = 215_000;
// The leftover-call case waits three times for a step of the killed run and makes one other run.
const LEFTOVER_STEP_WAIT_MS = 15_000;
const LEFTOVER_CALL_TEST_TIMEOUT_MS = 3 * LEFTOVER_STEP_WAIT_MS + VERDICT_SPAWN_TIMEOUT_MS + 5_000;

/** Resolves once `check()` is true, polling; rejects naming `what` after `ms`. */
async function waitUntil(check, ms, what) {
  const giveUpAt = Date.now() + ms;
  while (!check()) {
    if (Date.now() >= giveUpAt) throw new Error(`gave up after ${ms}ms waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

/** `promise`'s value, or a rejection naming `what` after `ms`. */
async function within(promise, ms, what) {
  let timer;
  const late = new Promise((_, refuse) => {
    timer = setTimeout(() => refuse(new Error(`gave up after ${ms}ms waiting for ${what}`)), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

// jq's exit status for an `error(...)` or a failed `fromjson`. A jq compile error exits 3 and a
// missing jq 127, so neither can satisfy it; any error jq hits while running still exits 5, which
// is why every case also checks the message.
const JQ_REFUSED = 5;

/**
 * Runs the step's script as GitHub's default Linux shell does (`bash -e`), with `NEEDS` set, and
 * returns its stdout and stderr as ONE stream in the order written (`2>&1` inside the child), which
 * two separately captured streams joined afterwards cannot show. Throws on a killed child.
 */
function runVerdict(needs) {
  const env = { PATH: process.env.PATH, VERDICT_SCRIPT: ciVerdictStep().script };
  if (needs !== undefined) env.NEEDS = typeof needs === "string" ? needs : JSON.stringify(needs);
  // `exec` leaves one shell for the kill to hit, not two.
  const result = spawnSync("bash", ["-c", 'exec bash -e -c "$VERDICT_SCRIPT" 2>&1'], {
    encoding: "utf8",
    env,
    timeout: VERDICT_SPAWN_TIMEOUT_MS,
  });
  if (result.error !== undefined || result.status === null) {
    throw new Error(
      `the verdict script failed to run (killed after ${VERDICT_SPAWN_TIMEOUT_MS}ms?): ${result.error?.message ?? result.signal}`,
    );
  }
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe("the `ci` aggregate's verdict", () => {
  const results = (...values) =>
    Object.fromEntries(values.map((result, at) => [`job-${at}`, { result, outputs: {} }]));

  it("always runs, reading every needed job's result from the environment", () => {
    const { keys, step } = ciVerdictStep();
    expect(keys.filter((line) => /^ {6}(?:- | {2})if:/.test(line))).toEqual([]);
    expect(step).toContain("          NEEDS: ${{ toJSON(needs) }}");
  });

  it(
    "passes when every needed job succeeded or was skipped, printing each one",
    () => {
      expect(runVerdict(results("success", "success"))).toEqual({
        status: 0,
        output: "job-0: success\njob-1: success\n",
      });
      expect(runVerdict(results("success", "skipped", "skipped"))).toEqual({
        status: 0,
        output: "job-0: success\njob-1: skipped\njob-2: skipped\n",
      });
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "fails when one failed or was cancelled, printing every job before naming it",
    () => {
      for (const bad of ["failure", "cancelled"]) {
        const { status, output } = runVerdict(results("success", bad, "skipped"));
        expect(status, bad).toBe(JQ_REFUSED);
        const printed = output.split("\n");
        const errorAt = printed.findIndex((line) =>
          line.includes("not succeeded or skipped: job-1"),
        );
        expect(errorAt, output).toBeGreaterThan(-1);
        expect(printed.slice(0, errorAt), output).toEqual([
          "job-0: success",
          `job-1: ${bad}`,
          "job-2: skipped",
        ]);
      }
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "fails on a result nobody anticipated, or none at all",
    () => {
      for (const odd of ["neutral", "", null, "Success"]) {
        const { status, output } = runVerdict(results("success", odd));
        expect(status, String(odd)).toBe(JQ_REFUSED);
        expect(output, String(odd)).toContain("not succeeded or skipped: job-1");
      }
      const missing = runVerdict({ a: { result: "success" }, b: { outputs: {} } });
      expect(missing.status).toBe(JQ_REFUSED);
      expect(missing.output).toContain("not succeeded or skipped: b");
    },
    FIVE_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "fails when it was handed no results to read",
    () => {
      for (const needs of ["{}", "[]"]) {
        const { status, output } = runVerdict(needs);
        expect(status, needs).toBe(JQ_REFUSED);
        expect(output, needs).toContain("no needed job results to read");
      }
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "fails when NEEDS is unset or not JSON",
    () => {
      for (const [needs, message] of [
        [undefined, "only strings can be parsed"],
        ["", "(while parsing '')"],
        ["not json", "(while parsing 'not json')"],
      ]) {
        const { status, output } = runVerdict(needs);
        expect(status, String(needs)).toBe(JQ_REFUSED);
        expect(output, String(needs)).toContain(message);
      }
    },
    THREE_RUNS_TEST_TIMEOUT_MS,
  );

  const ciMergeJobs = mergeJobs.map(({ id, body }) => ({
    id,
    gate: gatesRead(body).find((name) => name !== "code"),
    pkg: packageRunning(body, "test:merge"),
  }));

  /** Every job `ci` needs, succeeded, with `changes` carrying `outputs` and `merge` skipped. */
  const scoped = (outputs, merge, mergeResult = "skipped") => {
    const needs = Object.fromEntries(
      needsOf(job("ci").body).map((id) => [id, { result: "success", outputs: {} }]),
    );
    needs.changes.outputs = { full: "true", ...outputs };
    needs[merge].result = mergeResult;
    return needs;
  };

  it.each(["false", "true"])(
    "refuses a skipped shared mutation score when shared was selected with full=%s",
    (full) => {
      const { status, output } = runVerdict(
        scoped({ full, code: "true", shared: "true" }, "mutation-shared-aggregate"),
      );
      expect(status).toBe(JQ_REFUSED);
      expect(output).toContain(
        "@waitron/shared was selected but its mutation score job mutation-shared-aggregate was skipped",
      );
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it.each([
    { code: "true", shared: "false" },
    { code: "false", shared: "true" },
  ])(
    "accepts a skipped shared mutation score with scope %j",
    (outputs) => {
      expect(runVerdict(scoped(outputs, "mutation-shared-aggregate")).status).toBe(0);
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it.each([undefined, "", null, "TRUE"])("refuses an unreadable coverage mode %s", (full) => {
    const [{ id, gate }] = ciMergeJobs;
    const needs = scoped({ code: "true", [gate]: "true" }, id, "success");
    if (full === undefined) delete needs.changes.outputs.full;
    else needs.changes.outputs.full = full;
    expect(runVerdict(needs).status).toBe(JQ_REFUSED);
  });
  it("accepts skipped selected coverage in scoped mode and still refuses failed changes", () => {
    const [{ id, gate }] = ciMergeJobs;
    const needs = scoped({ full: "false", code: "true", [gate]: "true" }, id);
    expect(runVerdict(needs).status).toBe(0);
    needs.changes.result = "failure";
    expect(runVerdict(needs).status).toBe(JQ_REFUSED);
  });

  it(
    "fails when a selected package's coverage merge job was skipped, naming the package",
    () => {
      expect(ciMergeJobs.length).toBeGreaterThan(0);
      expect(
        ciMergeJobs.length,
        "raise MERGE_JOBS_BOUNDED and the merge cases' bounds with it",
      ).toBeLessThanOrEqual(MERGE_JOBS_BOUNDED);
      for (const { id, gate, pkg } of ciMergeJobs) {
        const { status, output } = runVerdict(scoped({ code: "true", [gate]: "true" }, id));
        expect(status, id).toBe(JQ_REFUSED);
        expect(output, id).toContain(`${id}: skipped`);
        expect(output, id).toContain(
          `${pkg} was selected but its coverage merge job ${id} was skipped`,
        );
      }
    },
    SEVEN_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "passes a skipped merge job whose package was not selected, or when no code changed",
    () => {
      for (const { id, gate } of ciMergeJobs) {
        for (const outputs of [
          { code: "true", [gate]: "false" },
          { code: "false", [gate]: "true" },
          {},
        ]) {
          expect(runVerdict(scoped(outputs, id)).status, `${id} ${JSON.stringify(outputs)}`).toBe(
            0,
          );
        }
      }
    },
    TWENTY_ONE_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "passes a selected package whose merge job succeeded",
    () => {
      for (const { id, gate } of ciMergeJobs) {
        expect(runVerdict(scoped({ code: "true", [gate]: "true" }, id, "success")).status, id).toBe(
          0,
        );
      }
    },
    SEVEN_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "lets a failed job's message win over a skipped merge job's",
    () => {
      const [{ id, gate }] = ciMergeJobs;
      const needs = scoped({ code: "true", [gate]: "true" }, id);
      needs.lint.result = "failure";
      const { status, output } = runVerdict(needs);
      expect(status).toBe(JQ_REFUSED);
      expect(output).toContain("not succeeded or skipped: lint");
      expect(output).not.toContain("was selected but");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  // Reads ci.yml and the step's jq as TEXT: each `-merge` job's gate and package, against the
  // step's table; the cases above prove by running it that the table is what the step reads.
  it("names every coverage merge job in ci.yml, with the gate and package that job reads", () => {
    const mergeIds = jobs.map(({ id }) => id).filter((id) => id.endsWith("-merge"));
    expect(ciMergeJobs.map(({ id }) => id).sort()).toEqual(mergeIds.sort());
    const table = [
      ...ciVerdictStep().script.matchAll(
        /^\s*"([a-z-]+-merge)": \{ gate: "([a-z_]+)", package: "([^"]+)" \},?$/gm,
      ),
    ].map(([, id, gate, pkg]) => ({ id, gate, pkg }));
    const byId = (a, b) => a.id.localeCompare(b.id);
    expect(table.sort(byId)).toEqual([...ciMergeJobs].sort(byId));
    for (const { id } of table) expect(needsOf(job("ci").body)).toContain(id);
  });
});

// A stand-in for `gh`, first on PATH. Call n writes its arguments to args.n, prints out.n (or the
// latest out file before it) and exits with status.n (default 0). With GH_STUB_HOLD set, each call
// first creates held, waits for release (giving up after 1200 polls 50 ms apart), and creates
// finished as it ends.
const GH_STUB = `#!/usr/bin/env bash
if [ -n "\${GH_STUB_SMALL_PAGES:-}" ]; then
  case "$*" in
    *jobs?per_page=100*) echo 'HTTP 502' >&2; exit 1 ;;
  esac
fi
if [ -n "\${GH_STUB_HOLD:-}" ]; then
  : > "$STUB_DIR/held"
  for ((i = 0; i < 1200; i++)); do
    [ -f "$STUB_DIR/release" ] && break
    /bin/sleep 0.05
  done
fi
n=$(( $(cat "$STUB_DIR/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$STUB_DIR/count"
printf '%s\n' "$@" > "$STUB_DIR/args.$n"
for ((i = n; i >= 1; i--)); do
  if [ -f "$STUB_DIR/out.$i" ]; then cat "$STUB_DIR/out.$i"; break; fi
done
if [ -n "\${GH_STUB_HOLD:-}" ]; then : > "$STUB_DIR/finished"; fi
exit "$(cat "$STUB_DIR/status.$n" 2>/dev/null || echo 0)"
`;

// A stand-in for `sleep`, first on PATH: it records each argument in sleeps and returns at once.
const SLEEP_STUB = `#!/usr/bin/env bash
echo "$1" >> "$STUB_DIR/sleeps"
`;
const STUBS = { gh: GH_STUB, sleep: SLEEP_STUB };

describe("the final shard duration warning", () => {
  let root;
  let bin;
  let realTimeout;
  const name = "Warn about slow server test jobs";
  beforeAll(() => {
    realTimeout = spawnSync(
      "sh",
      ["-c", "command -v gnutimeout || command -v gtimeout || command -v timeout"],
      { encoding: "utf8" },
    ).stdout.trim();
    expect(realTimeout).not.toBe("");
    root = mkdtempSync(join(tmpdir(), "ci-shard-duration-"));
    bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "gh"),
      '#!/usr/bin/env bash\necho "$$" > "$STUB_DIR/gh-pid"\nif [ "${GH_STUB_IGNORE_TERM:-}" = 1 ]; then trap \'\' TERM; fi\n' +
        GH_STUB.slice(GH_STUB.indexOf("\n") + 1),
    );
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(
      join(bin, "gnutimeout"),
      '#!/bin/sh\necho "$$" > "$STUB_DIR/timeout-pid"\nprintf \'%s\\n\' "$*" > "$STUB_DIR/deadline"\nexec "$REAL_TIMEOUT" "$@"\n',
    );
    chmodSync(join(bin, "gnutimeout"), 0o755);
  });
  afterAll(() => {
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  });

  const timedJob = (jobName, completedAt, extra = {}) => ({
    id: 1,
    name: jobName,
    status: "completed",
    conclusion: "success",
    runner_id: 1,
    started_at: "2026-11-08T00:00:00Z",
    completed_at: completedAt,
    ...extra,
  });
  function runWarning(
    rows,
    { needs = { "test-server": { result: "success" } }, pages, apiStatus = 0, ...env } = {},
  ) {
    const state = mkdtempSync(join(root, "run-"));
    writeFileSync(
      join(state, "out.1"),
      pages ?? JSON.stringify({ total_count: rows.length, jobs: rows }),
    );
    writeFileSync(join(state, "status.1"), String(apiStatus));
    const result = spawnSync("bash", ["-e", "-c", ciStepNamed(name).script], {
      encoding: "utf8",
      timeout: 5_000,
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        STUB_DIR: state,
        REAL_TIMEOUT: realTimeout,
        GH_TOKEN: "token",
        REPO: "o/r",
        RUN_ID: "123",
        RUN_ATTEMPT: "2",
        NEEDS: JSON.stringify(needs),
        ...env,
      },
    });
    if (result.error) {
      for (const file of ["timeout-pid", "gh-pid"]) {
        const path = join(state, file);
        if (!existsSync(path)) continue;
        try {
          process.kill(Number(readFileSync(path, "utf8").trim()), "SIGKILL");
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
      }
      throw result.error;
    }
    return { status: result.status, output: result.stdout + result.stderr, state };
  }

  it("warns above four minutes of job time but stays quiet at exactly four minutes", () => {
    const atLimit = runWarning([timedJob("test-server (1)", "2026-11-08T00:04:00Z")]);
    expect(atLimit.status).toBe(0);
    expect(atLimit.output).not.toContain("::warning::");
    const over = runWarning([timedJob("test-server (1)", "2026-11-08T00:04:01Z")]);
    expect(over.status).toBe(0);
    expect(over.output).toContain("::warning::");
    expect(over.output).toContain("test-server (1): 241s");
  });

  it("times the stream job and ignores unrelated and reuse jobs", () => {
    const result = runWarning(
      [
        timedJob("test-server-stream", "2026-11-08T00:04:01Z"),
        timedJob("test-till (1)", "2026-11-08T00:09:00Z"),
        timedJob("reuse-pr", "2026-11-08T00:09:00Z"),
      ],
      {
        needs: { "test-server-stream": { result: "success" }, "test-till": { result: "success" } },
      },
    );
    expect(result.status).toBe(0);
    expect(result.output).toContain("test-server-stream: 241s");
    expect(result.output).not.toContain("test-till");
    expect(result.output).not.toContain("reuse-pr");
    expect(result.output.toLowerCase()).not.toContain("refresh");
  });

  it("does not count server merge or stream siblings when only the server family is selected", () => {
    const result = runWarning([
      timedJob("test-server (1)", "2026-11-08T00:01:40Z"),
      timedJob("test-server-merge", "2026-11-08T00:05:00Z"),
      timedJob("test-server-stream", "2026-11-08T00:05:00Z"),
    ]);
    expect(result.status).toBe(0);
    expect(result.output).toContain("test-server (1): 100s");
    expect(result.output).not.toContain("test-server-merge");
    expect(result.output).not.toContain("test-server-stream");
    expect(result.output).not.toContain("::warning::");
  });

  it("gives the API its documented default deadline before the step's minute ends", () => {
    const result = runWarning([timedJob("test-server (1)", "2026-11-08T00:01:40Z")]);
    expect(result.status).toBe(0);
    expect(result.output).toContain("test-server (1): 100s");
    expect(readFileSync(join(result.state, "deadline"), "utf8")).toContain(
      "-k 2s 45 gh api --paginate",
    );
  });

  it("stays quiet for skipped families, including an unexpanded matrix, without asking the API", () => {
    const result = runWarning(
      [timedJob("test-server", null, { conclusion: "skipped", runner_id: 0 })],
      { needs: { "test-server": { result: "skipped" } }, apiStatus: 1 },
    );
    expect(result.status).toBe(0);
    expect(result.output).not.toContain("::warning::");
    expect(existsSync(join(result.state, "args.1"))).toBe(false);
  });

  it("does not time a skipped API row even if the family ran", () => {
    const result = runWarning([
      timedJob("test-server (1)", "2026-11-08T00:04:00Z"),
      timedJob("test-server (2)", null, { conclusion: "skipped" }),
    ]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain("::warning::");
  });

  it("combines more than ten slow jobs into one annotation", () => {
    const result = runWarning(
      Array.from({ length: 12 }, (_, index) =>
        timedJob(`test-server (${index + 1})`, "2026-11-08T00:04:01Z", { id: index + 1 }),
      ),
    );
    expect(result.status).toBe(0);
    expect(result.output.match(/::warning::/g)).toHaveLength(1);
    expect(result.output).toContain("test-server (1): 241s");
    expect(result.output).toContain("test-server (12): 241s");
  });

  it("reads every page from this run attempt and reports real selected rows", () => {
    const rows = [
      timedJob("test-server (1)", "2026-11-08T00:04:00Z"),
      timedJob("test-server (2)", "2026-11-08T00:04:01Z", { id: 2 }),
    ];
    const result = runWarning([], {
      pages: rows.map((row) => JSON.stringify({ total_count: 2, jobs: [row] })).join("\n"),
    });
    expect(result.status).toBe(0);
    expect(result.output).toContain("test-server (1): 240s");
    expect(result.output).toContain("test-server (2): 241s");
    expect(readFileSync(join(result.state, "args.1"), "utf8").trim().split("\n")).toEqual([
      "api",
      "--paginate",
      "repos/o/r/actions/runs/123/attempts/2/jobs?per_page=30",
    ]);
  });

  it.each([
    ["missing family", []],
    ["renamed family", [timedJob("server-tests (1)", "2026-11-08T00:04:01Z")]],
    ["unfinished job", [timedJob("test-server (1)", null, { status: "in_progress" })]],
    ["malformed date", [timedJob("test-server (1)", "invalid")]],
    ["negative interval", [timedJob("test-server (1)", "2026-11-07T23:59:59Z")]],
  ])("warns instead of failing when selected metadata has a %s", (_label, rows) => {
    const result = runWarning(rows);
    expect(result.status).toBe(0);
    expect(result.output).toContain("::warning::");
    expect(result.output).toContain("unavailable");
    expect(result.output).toContain("test-server");
  });

  it.each([
    ["API refusal", { apiStatus: 1 }],
    ["invalid JSON", { pages: "not json" }],
    ["partial pagination", { pages: JSON.stringify({ total_count: 2, jobs: [] }) }],
  ])("warns without failing for %s", (_label, options) => {
    const result = runWarning([], options);
    expect(result.status).toBe(0);
    expect(result.output.match(/::warning::/g)).toHaveLength(1);
    expect(result.output).toContain("unavailable");
  });

  it("bounds a hung API call inside the step and warns on its timeout", () => {
    const result = runWarning([], { GH_STUB_HOLD: "1", SHARD_DURATION_API_TIMEOUT: "1" });
    expect(result.status).toBe(0);
    expect(existsSync(join(result.state, "held"))).toBe(true);
    expect(readFileSync(join(result.state, "deadline"), "utf8")).toContain("1 gh api");
    expect(result.output).toContain("::warning::");
    expect(result.output).toContain("unavailable");
  });

  it("also bounds an API process that ignores the polite timeout signal", () => {
    const result = runWarning([], {
      GH_STUB_HOLD: "1",
      GH_STUB_IGNORE_TERM: "1",
      SHARD_DURATION_API_TIMEOUT: "1",
    });
    expect(result.status).toBe(0);
    expect(existsSync(join(result.state, "held"))).toBe(true);
    expect(result.output).toContain("::warning::");
    expect(result.output).toContain("unavailable");
  });

  it("times a cancelled running job but ignores an unassigned cancellation", () => {
    const ran = runWarning(
      [timedJob("test-server (1)", "2026-11-08T00:04:01Z", { conclusion: "cancelled" })],
      { needs: { "test-server": { result: "cancelled" } } },
    );
    expect(ran.status).toBe(0);
    expect(ran.output).toContain("test-server (1): 241s");
    expect(ran.output).toContain("::warning::");
    const unassigned = runWarning([
      timedJob("test-server (1)", null, { conclusion: "cancelled", runner_id: 0 }),
    ]);
    expect(unassigned.status).toBe(0);
    expect(unassigned.output).not.toContain("::warning::");
  });

  it("keeps the existing gate first and runs the bounded advisory step even after failure", () => {
    const { keys } = ciStepNamed(name);
    expect(keys).toContain("        if: always()");
    expect(keys).toContain("        timeout-minutes: 1");
    expect(keys).toContain("        continue-on-error: true");
    const body = job("ci").body.join("\n");
    expect(body.indexOf(`name: ${name}`)).toBeGreaterThan(body.indexOf(`name: ${JOBS_API_STEP}`));
  });
});

describe("the `ci` aggregate's jobs API cross-check", () => {
  // The stubs are built once; each run gets its own state directory, because a killed run's
  // leftover `gh` call still writes to the one it was given (the leftover-call case below).
  let root;
  let binDir;
  let lastStateDir;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "ci-jobs-api-"));
    binDir = join(root, "bin");
    mkdirSync(binDir);
    for (const [name, body] of Object.entries(STUBS)) {
      writeFileSync(join(binDir, name), body);
      chmodSync(join(binDir, name), 0o755);
    }
  });
  afterAll(() => {
    if (root !== undefined) rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });

  // The page shape (`total_count`, `jobs`) and the job names (`test-heavy (1)`, `image / smoke`) are
  // as read with `gh api --paginate "repos/clintongormley/waitron/actions/runs/37435589194/attempts/1/jobs?per_page=100"`;
  // the never-acquired entry's shape (`cancelled`, `runner_id` 0) is run 37368759185 attempt 1's
  // `test-dashboard`. A stub whose shape is wrong makes the cases that serve pages pass against
  // a script that fails in CI.
  const apiJob = (name, conclusion, status = "completed") => ({
    name,
    status,
    conclusion: status === "completed" ? conclusion : null,
    runner_id: 1,
  });
  const page = (jobsOnPage, total = jobsOnPage.length) =>
    JSON.stringify({ total_count: total, jobs: jobsOnPage });
  const needsFor = (...ids) =>
    Object.fromEntries(ids.map((id) => [id, { result: "success", outputs: {} }]));

  /**
   * Call n of the stub answers `answers[n-1]`: a string to print, or `{ out, status }`. Runs with
   * three tries and no delay unless `defaults` is set.
   */
  function prepareCrossCheck(
    needs,
    answers,
    { defaults = false, holdGh = false, identity = {} } = {},
  ) {
    const stateDir = mkdtempSync(join(root, "run-"));
    lastStateDir = stateDir;
    answers.forEach((answer, at) => {
      const { out, status } = typeof answer === "string" ? { out: answer, status: 0 } : answer;
      if (out !== undefined) writeFileSync(join(stateDir, `out.${at + 1}`), out);
      writeFileSync(join(stateDir, `status.${at + 1}`), String(status ?? 0));
    });
    const env = {
      PATH: `${binDir}:${process.env.PATH}`,
      STUB_DIR: stateDir,
      GH_TOKEN: "token",
      REPO: "o/r",
      RUN_ID: "123",
      RUN_ATTEMPT: "2",
      HEAD_SHA: "a".repeat(40),
      VERDICT_SCRIPT: ciJobsApiStep().script,
    };
    if (!defaults) Object.assign(env, { JOBS_API_TRIES: "3", JOBS_API_DELAY: "0" });
    if (holdGh) env.GH_STUB_HOLD = "1";
    Object.assign(env, identity);
    if (needs !== undefined) env.NEEDS = typeof needs === "string" ? needs : JSON.stringify(needs);
    return { env, stateDir };
  }
  const CROSS_CHECK_COMMAND = ["-c", 'exec bash -e -c "$VERDICT_SCRIPT" 2>&1'];

  /**
   * Starts a run whose every `gh` call waits for `release`, for the case to kill. The run leads its
   * own process group, so the case can end the leftover subshell too however it exits.
   */
  function startHeldCrossCheck(needs, answers) {
    const { env, stateDir } = prepareCrossCheck(needs, answers, { holdGh: true });
    const child = spawn("bash", CROSS_CHECK_COMMAND, { env, stdio: "ignore", detached: true });
    const exited = new Promise((done) => child.once("exit", (code, signal) => done(signal)));
    return { child, exited, stateDir };
  }

  function runCrossCheck(needs, answers, options) {
    const { env, stateDir } = prepareCrossCheck(needs, answers, options);
    const result = spawnSync("bash", CROSS_CHECK_COMMAND, {
      encoding: "utf8",
      env,
      timeout: VERDICT_SPAWN_TIMEOUT_MS,
    });
    if (result.error !== undefined || result.status === null) {
      throw new Error(
        `the cross-check script failed to run (killed after ${VERDICT_SPAWN_TIMEOUT_MS}ms?): ${result.error?.message ?? result.signal}`,
      );
    }
    const calls = callsIn(stateDir);
    const sleeps = existsSync(join(stateDir, "sleeps"))
      ? readFileSync(join(stateDir, "sleeps"), "utf8").split("\n").filter(Boolean)
      : [];
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      calls,
      sleeps,
      stateDir,
    };
  }
  const callsIn = (dir) =>
    existsSync(join(dir, "count")) ? Number(readFileSync(join(dir, "count"), "utf8")) : 0;
  const argsOfCall = (n) =>
    readFileSync(join(lastStateDir, `args.${n}`), "utf8")
      .split("\n")
      .filter(Boolean);

  it(
    "reads smaller pages after size-sensitive 502s without accepting partial or failed evidence",
    () => {
      const options = { identity: { GH_STUB_SMALL_PAGES: "1" } };
      const needs = needsFor("lint", "test-heavy");
      const pages =
        page([apiJob("lint", "success")], 2) +
        "\n" +
        page([apiJob("test-heavy (1)", "success")], 2);
      const passed = runCrossCheck(needs, [pages], options);
      expect(passed.status, passed.output).toBe(0);
      const partial = runCrossCheck(needs, [page([apiJob("lint", "success")], 2)], options);
      expect(partial.status, partial.output).not.toBe(0);
      expect(partial.output).toContain("read 1 of 2 jobs");
      const failed = runCrossCheck(
        needs,
        [
          page([apiJob("lint", "success")], 2) +
            "\n" +
            page([apiJob("test-heavy (1)", "failure")], 2),
        ],
        options,
      );
      expect(failed.status, failed.output).not.toBe(0);
      expect(failed.output).toContain("not succeeded or skipped: test-heavy (1)");
    },
    FOUR_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "refuses a job total that changes between smaller pages",
    () => {
      const result = runCrossCheck(needsFor("lint", "test-heavy"), [
        page([apiJob("lint", "success")], 2) +
          "\n" +
          page([apiJob("test-heavy (1)", "success")], 3),
      ]);
      expect(result.status, result.output).not.toBe(0);
      expect(result.output).toContain("job count changed between pages");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  const finishedJob = (name) => ({
    ...apiJob(name, null, "in_progress"),
    id: 456,
    run_id: 123,
    run_attempt: 2,
    head_sha: "a".repeat(40),
    steps: [
      { name: "Set up job", number: 1, status: "completed", conclusion: "success" },
      { name: "Run tests", number: 2, status: "completed", conclusion: "success" },
      { name: "Post checkout", number: 5, status: "completed", conclusion: "skipped" },
      { name: "Complete job", number: 6, status: "completed", conclusion: "success" },
    ],
  });

  it.each(["lint", "test-heavy (2)", "image / smoke"])(
    "accepts final needs success and complete exact-attempt steps for %s despite a delayed job status",
    (name) => {
      const id = name.split(/[ (/]/)[0];
      const result = runCrossCheck(needsFor(id), [page([finishedJob(name)])]);
      expect(result.status, result.output).toBe(0);
      expect(result.calls).toBe(1);
      expect(result.sleeps).toEqual([]);
      expect(result.output).toContain(`${name}: success (final needs and completed steps`);
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it.each(["failure", "cancelled", "unknown", null])(
    "refuses needs result %s even when the API reports success",
    (result) => {
      const check = runCrossCheck({ lint: { result } }, [page([apiJob("lint", "success")])]);
      expect(check.status, check.output).not.toBe(0);
      expect(check.output).toContain("not succeeded or skipped: lint");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it.each([
    ["another run", { run_id: 124 }],
    ["an earlier attempt", { run_attempt: 1 }],
    ["another head", { head_sha: "b".repeat(40) }],
    ["missing identity", { head_sha: undefined }],
    ["a queued job", { status: "queued" }],
    ["an unknown conclusion", { conclusion: "neutral" }],
    ["a missing conclusion", { conclusion: undefined }],
    ["an invalid job id", { id: 0 }],
    ["no runner", { runner_id: 0 }],
    ["missing steps", { steps: undefined }],
    ["empty steps", { steps: [] }],
  ])(
    "refuses delayed success evidence with %s",
    (_label, changes) => {
      const result = runCrossCheck(needsFor("lint"), [
        page([{ ...finishedJob("lint"), ...changes }]),
      ]);
      expect(result.status, result.output).not.toBe(0);
      expect(result.output).toContain("not completed: lint");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it.each([
    [
      "an unfinished step",
      (steps) => {
        steps[1].status = "in_progress";
      },
    ],
    [
      "a failed step",
      (steps) => {
        steps[1].conclusion = "failure";
      },
    ],
    [
      "an unknown step result",
      (steps) => {
        steps[1].conclusion = null;
      },
    ],
    [
      "a skipped setup",
      (steps) => {
        steps[0].conclusion = "skipped";
      },
    ],
    [
      "a skipped final step",
      (steps) => {
        steps.at(-1).conclusion = "skipped";
      },
    ],
    [
      "an unnamed step",
      (steps) => {
        steps[1].name = " ";
      },
    ],
    [
      "an invalid step number",
      (steps) => {
        steps[1].number = "2";
      },
    ],
    [
      "no setup",
      (steps) => {
        steps.shift();
      },
    ],
    [
      "a text number on the last step",
      (steps) => {
        steps.at(-1).number = "6";
      },
    ],
    [
      "a fractional step number",
      (steps) => {
        steps[1].number = 2.5;
      },
    ],
    [
      "a step after Complete job",
      (steps) => {
        steps.push({
          name: "Post checkout",
          number: 7,
          status: "completed",
          conclusion: "success",
        });
      },
    ],
    [
      "no final step",
      (steps) => {
        steps.pop();
      },
    ],
    [
      "a duplicated final step",
      (steps) => {
        steps.push({ ...steps.at(-1), number: 7 });
      },
    ],
    [
      "out-of-order steps",
      (steps) => {
        steps[2].number = 1;
      },
    ],
  ])(
    "refuses completed-step evidence with %s",
    (_label, changeSteps) => {
      const entry = finishedJob("lint");
      changeSteps(entry.steps);
      const result = runCrossCheck(needsFor("lint"), [page([entry])]);
      expect(result.status, result.output).not.toBe(0);
      expect(result.output).toContain("not completed: lint");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it.each([
    { RUN_ID: "" },
    { RUN_ID: "123.0" },
    { RUN_ATTEMPT: "" },
    { RUN_ATTEMPT: "2.0" },
    { HEAD_SHA: "" },
    { HEAD_SHA: "not-a-sha" },
  ])(
    "refuses delayed evidence without a valid workflow identity %j",
    (identity) => {
      const result = runCrossCheck(needsFor("lint"), [page([finishedJob("lint")])], { identity });
      expect(result.status, result.output).not.toBe(0);
      expect(result.output).toContain("not completed: lint");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "does not substitute steps for skipped needs or explicit final API failures",
    () => {
      const skipped = runCrossCheck({ lint: { result: "skipped" } }, [page([finishedJob("lint")])]);
      expect(skipped.status, skipped.output).not.toBe(0);
      expect(skipped.output).toContain("not completed: lint");
      const failed = runCrossCheck(needsFor("lint"), [
        page([{ ...finishedJob("lint"), status: "completed", conclusion: "failure" }]),
      ]);
      expect(failed.status, failed.output).not.toBe(0);
      expect(failed.output).toContain("not succeeded or skipped: lint");
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "refuses two physical shard names sharing a job id",
    () => {
      const result = runCrossCheck(needsFor("test-heavy"), [
        page([finishedJob("test-heavy (1)"), finishedJob("test-heavy (2)")]),
      ]);
      expect(result.status, result.output).not.toBe(0);
      expect(result.output).toContain("duplicate job evidence");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "refuses a malformed commit id even when the workflow and record agree",
    () => {
      const result = runCrossCheck(
        needsFor("lint"),
        [page([{ ...finishedJob("lint"), head_sha: "not-a-sha" }])],
        { identity: { HEAD_SHA: "not-a-sha" } },
      );
      expect(result.status, result.output).not.toBe(0);
      expect(result.output).toContain("not completed: lint");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "rereads duplicate pages and accepts only a later unambiguous answer",
    () => {
      const entry = finishedJob("lint");
      const result = runCrossCheck(needsFor("lint"), [page([entry, entry]), page([entry])]);
      expect(result.status, result.output).toBe(0);
      expect(result.calls).toBe(2);
      expect(result.output).toContain("Try 1 of 3: duplicate job evidence");
      expect(result.output).toContain("lint: success (final needs and completed steps");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "keeps checking every matrix shard and refuses duplicate evidence",
    () => {
      const one = finishedJob("test-heavy (1)");
      const two = { ...finishedJob("test-heavy (2)"), id: 457 };
      const needs = needsFor("test-heavy");
      const failed = runCrossCheck(needs, [page([one, apiJob(two.name, "failure")])]);
      expect(failed.status, failed.output).not.toBe(0);
      expect(failed.output).toContain("not succeeded or skipped: test-heavy (2)");
      const missing = runCrossCheck(needs, [page([one], 2)]);
      expect(missing.status, missing.output).not.toBe(0);
      expect(missing.output).toContain("read 1 of 2 jobs");
      const duplicate = runCrossCheck(needs, [page([one, { ...two, name: one.name }])]);
      expect(duplicate.status, duplicate.output).not.toBe(0);
      expect(duplicate.output).toContain("duplicate job evidence");
      const passed = runCrossCheck(needs, [page([one, two])]);
      expect(passed.status, passed.output).toBe(0);
      expect(passed.output).toContain("test-heavy (1): success (final needs and completed steps");
      expect(passed.output).toContain("test-heavy (2): success (final needs and completed steps");
    },
    FOUR_RUNS_TEST_TIMEOUT_MS,
  );

  it("is wired to always run, read this run's jobs with a token allowed to, allow twelve minutes inside a fifteen-minute job, and keep its default tries", () => {
    const { keys, step } = ciJobsApiStep();
    expect(keys).toContain("        if: always()");
    expect(keys).toContain("        timeout-minutes: 12");
    expect(job("ci").body).toContain("    timeout-minutes: 15");
    for (const line of [
      "          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
      "          REPO: ${{ github.repository }}",
      "          RUN_ID: ${{ github.run_id }}",
      "          RUN_ATTEMPT: ${{ github.run_attempt }}",
      "          HEAD_SHA: ${{ github.event.pull_request.head.sha || github.sha }}",
      "          NEEDS: ${{ toJSON(needs) }}",
    ]) {
      expect(step).toContain(line);
    }
    expect(lines.filter((line) => /^\s*JOBS_API_\w+\s*:/.test(line))).toEqual([]);

    expect(jobPermissions(job("ci").body)).toEqual(["actions: read"]);
  });

  it(
    "fails after twenty-one failed API calls, thirty seconds apart, with default settings",
    () => {
      const { status, output, calls, sleeps } = runCrossCheck(
        needsFor("lint"),
        Array.from({ length: 21 }, () => ({ status: 1 })),
        { defaults: true },
      );
      expect(status).not.toBe(0);
      expect(calls, output).toBe(21);
      expect(sleeps).toEqual(Array(20).fill("30"));
      expect(output).toContain("the jobs API call failed");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "accepts a needed job first marked completed at the last default poll, ten minutes later",
    () => {
      const { status, output, calls, sleeps } = runCrossCheck(
        needsFor("lint"),
        [
          ...Array(20).fill(page([apiJob("lint", null, "in_progress")])),
          page([apiJob("lint", "success")]),
        ],
        { defaults: true },
      );
      expect(status, output).toBe(0);
      expect(calls).toBe(21);
      expect(sleeps).toEqual(Array(20).fill("30"));
      expect(output).toContain("lint: success");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "fails after the default window when a needed job never becomes completed",
    () => {
      const { status, output, calls, sleeps } = runCrossCheck(
        needsFor("lint"),
        [page([apiJob("lint", null, "in_progress")])],
        { defaults: true },
      );
      expect(status).not.toBe(0);
      expect(calls, output).toBe(21);
      expect(sleeps).toEqual(Array(20).fill("30"));
      expect(output).toContain("not completed: lint");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it("keeps needed jobs on their IDs except the typecheck names pinned by the routing guard", () => {
    const needs = needsOf(job("ci").body);
    expect(needs.length).toBeGreaterThan(0);
    const named = needs.filter((id) => job(id).body.some((line) => /^ {4}name:/.test(line)));
    expect(named).toEqual(["typecheck"]);
  });

  it("never masks a needed job's failure with job-level continue-on-error", () => {
    const masked = [];
    const visited = new Set();
    const visit = (file, neededIds) => {
      if (visited.has(file)) return;
      visited.add(file);
      const blocks = jobBlocks(readFileSync(join(repoRoot, ".github/workflows", file), "utf8"));
      expect(blocks.length, file).toBeGreaterThan(0);
      for (const block of blocks) {
        if (neededIds && !neededIds.includes(block.id)) continue;
        if (block.lines.some((line) => /^ {4}continue-on-error:/.test(line)))
          masked.push(`${file}:${block.id}`);
        const called = block.lines
          .map((line) => /^ {4}uses: \.\/\.github\/workflows\/(\S+)\s*$/.exec(line)?.[1])
          .find(Boolean);
        if (called) visit(called);
      }
    };
    visit("ci.yml", needsOf(job("ci").body));
    expect(masked).toEqual([]);
  });

  // A kill ends the script's shell, not the `$(gh …)` subshell it is waiting on, so a killed run
  // can still call `gh` after the next run has started. Receipt: docs/developers/testing-guide.md,
  // "A `spawnSync` timeout kills only the process it started".
  it(
    "keeps a killed run's leftover call out of the next run's count",
    async () => {
      const killed = startHeldCrossCheck(needsFor("lint"), [page([apiJob("lint", "success")])]);
      try {
        await waitUntil(
          () => existsSync(join(killed.stateDir, "held")),
          LEFTOVER_STEP_WAIT_MS,
          "the killed run's `gh` call to start",
        );
        killed.child.kill("SIGTERM");
        expect(
          await within(killed.exited, LEFTOVER_STEP_WAIT_MS, "the killed run to end"),
          "the signal that ended the killed run",
        ).toBe("SIGTERM");

        const next = runCrossCheck(needsFor("lint"), [page([apiJob("lint", "success")])]);
        expect(next.status, next.output).toBe(0);
        expect(next.calls).toBe(1);

        writeFileSync(join(killed.stateDir, "release"), "");
        await waitUntil(
          () => existsSync(join(killed.stateDir, "finished")),
          LEFTOVER_STEP_WAIT_MS,
          "the killed run's leftover `gh` call to finish",
        );
        expect(callsIn(next.stateDir), "calls the next run saw after the leftover call").toBe(1);
        expect(callsIn(killed.stateDir), "calls the killed run's leftover call made").toBe(1);
      } finally {
        writeFileSync(join(killed.stateDir, "release"), "");
        try {
          process.kill(-killed.child.pid, "SIGKILL");
        } catch {
          // The group has already ended.
        }
      }
    },
    LEFTOVER_CALL_TEST_TIMEOUT_MS,
  );

  it(
    "reads this run attempt's jobs, every page of them",
    () => {
      const { status, calls } = runCrossCheck(needsFor("lint"), [
        page([apiJob("lint", "success")]),
      ]);
      expect(status).toBe(0);
      expect(calls).toBe(1);
      const args = argsOfCall(1);
      expect(args).toContain("api");
      expect(args).toContain("--paginate");
      expect(args).toContain("repos/o/r/actions/runs/123/attempts/2/jobs?per_page=30");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "passes when every needed job succeeded or was skipped, printing each one",
    () => {
      const { status, output } = runCrossCheck(
        needsFor("lint", "test-heavy", "image", "bundle-smoke"),
        [
          page([
            apiJob("lint", "success"),
            apiJob("test-heavy (1)", "success"),
            apiJob("test-heavy (2)", "success"),
            apiJob("image / smoke", "success"),
            apiJob("bundle-smoke", "skipped"),
            apiJob("ci", null, "in_progress"),
          ]),
        ],
      );
      expect(status, output).toBe(0);
      expect(output.split("\n").filter(Boolean)).toEqual([
        "lint: success",
        "test-heavy (1): success",
        "test-heavy (2): success",
        "image / smoke: success",
        "bundle-smoke: skipped",
      ]);

      const skippedCaller = runCrossCheck(needsFor("image"), [page([apiJob("image", "skipped")])]);
      expect(skippedCaller.status, skippedCaller.output).toBe(0);
      expect(skippedCaller.output).toBe("image: skipped\n");
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "accepts an absent needed job only when needs says skipped",
    () => {
      const skipped = runCrossCheck(
        {
          lint: { result: "success" },
          "test-till-merge": { result: "skipped" },
          typecheck: { result: "skipped" },
          "server-probe": { result: "skipped" },
        },
        [page([apiJob("lint", "success")])],
      );
      expect(skipped.status, skipped.output).toBe(0);
      expect(skipped.calls).toBe(1);
      expect(skipped.output).toBe(
        "lint: success\ntest-till-merge: skipped (needs; absent from jobs API)\ntypecheck: skipped (needs; absent from jobs API)\nserver-probe: skipped (needs; absent from jobs API)\n",
      );

      for (const [id, result] of [
        ["lint", "success"],
        ["server-probe", "success"],
      ]) {
        const missing = runCrossCheck({ [id]: { result } }, [page([])]);
        expect(missing.status, missing.output).not.toBe(0);
        expect(missing.calls).toBe(3);
        expect(missing.output).toContain(`no job in the jobs API for: ${id}`);
      }
    },
    THREE_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "requires a complete inventory even when a needed job was skipped and omitted",
    () => {
      const short = runCrossCheck(
        { lint: { result: "success" }, "test-till-merge": { result: "skipped" } },
        [page([apiJob("lint", "success")], 2)],
      );
      expect(short.status, short.output).not.toBe(0);
      expect(short.calls).toBe(3);
      expect(short.output).toContain("read 1 of 2 jobs");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "refuses absent failed needs and recorded failures even when needs says skipped",
    () => {
      const absentFailure = runCrossCheck({ lint: { result: "failure" } }, [page([])]);
      expect(absentFailure.status, absentFailure.output).not.toBe(0);
      expect(absentFailure.calls).toBe(1);
      expect(absentFailure.output).toContain("not succeeded or skipped: lint");

      const recordedFailure = runCrossCheck({ lint: { result: "skipped" } }, [
        page([apiJob("lint", "failure")]),
      ]);
      expect(recordedFailure.status, recordedFailure.output).not.toBe(0);
      expect(recordedFailure.calls).toBe(1);
      expect(recordedFailure.output).toContain("not succeeded or skipped: lint");
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it("fails the required check when the hosted Server typecheck fails", () => {
    const { status, output } = runCrossCheck(needsFor("typecheck"), [
      page([apiJob("typecheck", "success"), apiJob("typecheck (Server)", "failure")]),
    ]);
    expect(status, output).not.toBe(0);
    expect(output).toContain("typecheck: success\ntypecheck (Server): failure");
  });

  it(
    "fails at once on a job GitHub never gave a runner, though `needs` says it succeeded",
    () => {
      const never = { name: "test-ui", status: "completed", conclusion: "cancelled", runner_id: 0 };
      const { status, output, calls } = runCrossCheck(needsFor("lint", "test-ui"), [
        page([apiJob("lint", "success"), never]),
      ]);
      expect(status).not.toBe(0);
      expect(calls).toBe(1);
      const printed = output.split("\n");
      const errorAt = printed.findIndex((line) =>
        line.includes("not succeeded or skipped: test-ui"),
      );
      expect(errorAt, output).toBeGreaterThan(-1);
      expect(printed.slice(0, errorAt), output).toEqual(["lint: success", "test-ui: cancelled"]);
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "fails on any other completed conclusion, a missing one included",
    () => {
      for (const bad of ["failure", null, "neutral", "timed_out"]) {
        const { status, output, calls } = runCrossCheck(needsFor("lint"), [
          page([apiJob("lint", bad)]),
        ]);
        expect(status, String(bad)).not.toBe(0);
        expect(calls, String(bad)).toBe(1);
        expect(output, String(bad)).toContain("not succeeded or skipped: lint");
      }
    },
    FOUR_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "does not take a job whose name only starts with the needed id as that job",
    () => {
      const { status, output, calls } = runCrossCheck(needsFor("test-server"), [
        page([apiJob("test-server-stream", "success")]),
      ]);
      expect(status).not.toBe(0);
      expect(calls).toBe(3);
      expect(output).toContain("test-server: not in the jobs API");
      expect(output).toContain("no job in the jobs API for: test-server");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "combines every page, and retries until it has read as many jobs as the API counts",
    () => {
      const twoPages =
        page([apiJob("lint", "success")], 2) + "\n" + page([apiJob("typecheck", "success")], 2);
      const whole = runCrossCheck(needsFor("lint", "typecheck"), [twoPages]);
      expect(whole.status, whole.output).toBe(0);
      expect(whole.output).toBe("lint: success\ntypecheck: success\n");

      const short = runCrossCheck(needsFor("lint"), [page([apiJob("lint", "success")], 2)]);
      expect(short.status).not.toBe(0);
      expect(short.calls).toBe(3);
      expect(short.output).toContain("read 1 of 2 jobs");
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "fails when the API call fails on every try",
    () => {
      const failing = runCrossCheck(needsFor("lint"), [
        { status: 1 },
        { status: 1 },
        { status: 1 },
      ]);
      expect(failing.status).not.toBe(0);
      expect(failing.calls).toBe(3);
      expect(failing.output).toContain("the jobs API call failed");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "passes when the API call fails once and then succeeds",
    () => {
      const { status, output, calls } = runCrossCheck(needsFor("lint"), [
        { out: "", status: 1 },
        page([apiJob("lint", "success")]),
      ]);
      expect(status, output).toBe(0);
      expect(calls).toBe(2);
      expect(output).toContain("lint: success");
    },
    ONE_RUN_TEST_TIMEOUT_MS,
  );

  it(
    "waits for a needed job that has not completed, and fails if it never does",
    () => {
      const later = runCrossCheck(needsFor("lint"), [
        page([apiJob("lint", null, "in_progress")]),
        page([apiJob("lint", "success")]),
      ]);
      expect(later.status, later.output).toBe(0);
      expect(later.calls).toBe(2);

      const never = runCrossCheck(needsFor("lint"), [page([apiJob("lint", null, "in_progress")])]);
      expect(never.status).not.toBe(0);
      expect(never.calls).toBe(3);
      expect(never.output).toContain("lint: in_progress");
      expect(never.output).toContain("not completed: lint");
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it(
    "fails without calling the API when it was handed no needed jobs",
    () => {
      for (const needs of [undefined, "", "not json", "{}", "[]"]) {
        const { status, calls } = runCrossCheck(needs, [page([apiJob("lint", "success")])]);
        expect(status, String(needs)).not.toBe(0);
        expect(calls, String(needs)).toBe(0);
      }
    },
    FIVE_RUNS_TEST_TIMEOUT_MS,
  );
});

describe("the test shards", () => {
  it("splits shared mutation work into seven shards and gates their complete combined score at 90", () => {
    const shard = job("mutation-shared").body.join("\n");
    expect(job("mutation-shared").body).toContain("    timeout-minutes: 10");
    expect(shard).toContain("shard: [1, 2, 3, 4, 5, 6, 7]");
    expect(shard).toContain("fail-fast: false");
    expect(shard).toContain('FILES=$(node scripts/mutation-shard.mjs shared "$SHARD" "$TOTAL")');
    expect(shard).toContain('if [ -z "$FILES" ]; then');
    expect(shard).toContain(
      'pnpm --filter @waitron/shared exec stryker run stryker.ci.config.mjs --mutate "$FILES"',
    );
    expect(shard).toContain("name: mutation-report-shared-shard-${{ matrix.shard }}");
    expect(shard).toContain("path: packages/shared/reports/mutation/mutation.json");
    const aggregate = job("mutation-shared-aggregate").body.join("\n");
    expect(job("mutation-shared-aggregate").body).toContain("    timeout-minutes: 5");
    expect(aggregate).toContain("needs: [changes, mutation-shared]");
    const condition = (body) =>
      body
        .split("\n")
        .find((line) => line.startsWith("    if: "))
        .slice(8);
    expect(condition(aggregate)).toBe(
      `always() && needs.changes.result == 'success' && ${condition(shard)}`,
    );
    expect(aggregate).toContain("pattern: mutation-report-shared-shard-*");
    expect(aggregate).not.toContain("merge-multiple: true");
    expect(aggregate).toContain(
      "run: node scripts/mutation-aggregate.mjs mutation-reports --package shared --shards 7 --break 90",
    );
    expect(job("ci").body).toContain("      - mutation-shared-aggregate");
  });

  // A licence or sign-off failure leaves the scope outputs available.
  it("runs only lint, both root guard jobs and ci after changes failed with scope outputs set", () => {
    const context = routingContext();
    for (const { body } of jobs)
      for (const match of body.join("\n").matchAll(/needs\.changes\.outputs\.(\w+)/g))
        context.needs.changes.outputs[match[1]] = "true";
    context.needs.changes.outputs.server_route = "server";
    const downstream = jobs.filter(({ body }) => neededJobs(body).includes("changes"));
    expect(downstream.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["lint", "test-server", "mutation-shared-aggregate", "ci", "publish"]),
    );
    const run = () =>
      downstream.filter(({ body }) => runsAtGitHub(body, context)).map(({ id }) => id);

    context.needs["mutation-shared"] = { result: "failure" };
    expect(run()).toContain("mutation-shared-aggregate");

    context.needs.changes.result = "failure";
    Object.assign(context.needs.changes.outputs, { server_route: "", server_jobs: "" });
    for (const { id } of downstream) context.needs[id] = { result: "skipped" };
    context.needs.ci = { result: "failure" };
    expect(run().sort()).toEqual(["ci", "lint", "root-guards", "root-process-guards"]);
  });

  // A case's `pnpm ls` calls run side by side; when the case ends, pass or fail, the ones still
  // running are killed.
  let pnpmCalls = new AbortController();
  afterEach(() => {
    pnpmCalls.abort();
    pnpmCalls = new AbortController();
  });

  it("runs both UI packages sequentially and verifies the tarball", () => {
    const body = job("test-ui").body.join("\n");
    expect(literalFilters(shardStep(job("test-ui").body)).sort()).toEqual([
      "@waitron/ui",
      "@waitron/ui-core",
    ]);
    expect(body).toContain("--workspace-concurrency=1 test:coverage");
    expect(body.split("\n").map((line) => line.trim())).toContain(
      "- run: pnpm --filter @waitron/ui-core test:package",
    );
  });

  it("runs the nightly mutation packages through one bounded shard and score workflow", () => {
    const workflow = readFileSync(join(repoRoot, ".github/workflows/mutation.yml"), "utf8");
    expect(workflowTriggers(workflow).sort()).toEqual(["schedule", "workflow_dispatch"]);
    const crons = [...workflow.matchAll(/^ {4}- cron: "([^"]*)"/gm)].map((match) => match[1]);
    expect(crons.length).toBeGreaterThan(0);
    for (const cron of crons) expect(cron).toMatch(/^\d+ \d+ \* \* \*$/);
    const callers = mutationCallers(workflow);
    expect(callers.map((caller) => caller.package).sort()).toEqual(["db", "ui", "ui-core"]);
    for (const [pkg, total, browser, minutes, cap] of [
      ["db", 28, false, 25, 2],
      ["ui", 68, true, 50, 7],
      ["ui-core", 13, true, 25, 1],
    ]) {
      const caller = callers.find((candidate) => candidate.package === pkg);
      expect(caller.shards).toEqual(Array.from({ length: total }, (_, i) => i + 1));
      expect(caller.browser).toBe(browser);
      expect(caller.minutes).toBe(minutes);
      expect(caller.maxParallel).toBe(cap);
    }
    // About half of GitHub's 20 job slots stay free for pull requests while the nightly run works.
    expect(callers.reduce((sum, caller) => sum + caller.maxParallel, 0)).toBeLessThanOrEqual(10);
    for (const pkg of ["node-db", "handover"])
      expect(workflow).toContain("- run: pnpm --filter @waitron/" + pkg + " mutation");
    const common = readFileSync(join(repoRoot, ".github/workflows/mutation-sharded.yml"), "utf8");
    expect(common).toContain("shard: ${{ fromJSON(inputs.shards) }}");
    expect(common).toContain("fail-fast: false");
    const shard = readFileSync(join(repoRoot, ".github/workflows/mutation-shard.yml"), "utf8");
    expect(parse(shard).jobs.shard["timeout-minutes"]).toBe("${{ inputs.minutes }}");
    expect(shard).toContain("PACKAGE: ${{ inputs.package }}");
    expect(shard).toContain("SHARD: ${{ inputs.shard }}");
    expect(shard).toContain("TOTAL: ${{ inputs.total }}");
    expect(common).toContain("PACKAGE: ${{ inputs.package }}");
    expect(common).toContain("SHARDS: ${{ inputs.shards }}");
    expect(shard).toContain(
      'FILES=$(node scripts/mutation-shard.mjs "$PACKAGE" "$SHARD" "$TOTAL")',
    );
    expect(shard).toContain('if [ -z "$FILES" ]; then');
    expect(shard).toContain('pnpm --filter "@waitron/$PACKAGE" exec stryker run --mutate "$FILES"');
    expect(shard).toContain(
      "name: mutation-report-${{ inputs.package }}-shard-${{ inputs.shard }}",
    );
    expect(shard).toContain("path: packages/${{ inputs.package }}/reports/mutation/");
    expect(common).toContain("pattern: mutation-report-${{ inputs.package }}-shard-*");
    const aggregate = jobBlocks(common).find((job) => job.id === "aggregate");
    expect(aggregate.lines).toContain("    needs: mutation");
    expect(aggregate.lines).toContain("    if: always()");
    const steps = [...workflowSteps(shard), ...workflowSteps(common)];
    for (const name of ["Resolve installed Playwright version", "Cache Playwright browsers"])
      expect(steps.find((step) => step.step === name).if).toBe(
        "inputs.browser && runner.environment == 'github-hosted'",
      );
    expect(steps.find((step) => step.step === "Install Chromium").if).toBe("inputs.browser");
    expect(shard).toContain('pnpm --filter "@waitron/$PACKAGE" exec playwright install chromium');
    const score = steps.find((step) => step.step === "Score the package");
    expect(score.command.split("\n").map((line) => line.trim())).toContain(
      `TOTAL=$(node -e 'console.log(JSON.parse(process.env.SHARDS).length)')`,
    );
    expect(score.command).toContain(
      'node scripts/mutation-aggregate.mjs mutation-reports --package "$PACKAGE" --shards "$TOTAL" --break 90',
    );
    for (const step of steps) expect(step.command).not.toContain("${{ inputs.package }}");
  });

  // A1428: a hand-started run can name the packages to mutate. Weaker than its name for the job
  // graph: those assertions read mutation.yml as TEXT. The `pick` script itself is RUN.
  describe("mutation.yml's package choice", () => {
    const workflow = readFileSync(join(repoRoot, ".github/workflows/mutation.yml"), "utf8");
    const section = (id) => {
      const start = workflow.indexOf(`\n  ${id}:\n`);
      expect(start, `no \`${id}\` job in mutation.yml`).toBeGreaterThan(-1);
      const rest = workflow.slice(start + 1);
      const end = rest.slice(1).search(/\n {2}\S/);
      return end === -1 ? rest : rest.slice(0, end + 1);
    };
    const PACKAGES = {
      "ui-core": "ui_core",
      ui: "ui",
      db: "db",
      "node-db": "node_db",
      handover: "handover",
    };
    const pickScript = () => {
      const body = section("select").split("\n");
      const at = body.findIndex((line) => line.trim() === "- id: pick");
      expect(at, "no `pick` step in the select job").toBeGreaterThan(-1);
      const run = body.findIndex((line, index) => index > at && line === "        run: |");
      expect(run, "the `pick` step has no `run: |` block").toBeGreaterThan(-1);
      const script = [];
      for (const line of body.slice(run + 1)) {
        if (line.trim() !== "" && !line.startsWith("          ")) break;
        script.push(line.slice(10));
      }
      expect(script.join("").trim(), "the `pick` script is empty").not.toBe("");
      return script.join("\n");
    };
    let scratch;
    beforeAll(() => {
      scratch = mkdtempSync(join(tmpdir(), "mutation-pick-"));
    });
    afterAll(() => rmSync(scratch, { recursive: true, force: true }));
    let runs = 0;
    const pick = (requested) => {
      const output = join(scratch, `output-${++runs}`);
      writeFileSync(output, "");
      const result = spawnSync("bash", ["-e", "-c", pickScript()], {
        cwd: scratch,
        encoding: "utf8",
        timeout: 10_000,
        env: { ...process.env, REQUESTED: requested, GITHUB_OUTPUT: output },
      });
      expect(result.error).toBeUndefined();
      const written = readFileSync(output, "utf8").trim();
      return {
        status: result.status,
        message: `${result.stdout}${result.stderr}`,
        outputs: Object.fromEntries(
          written === "" ? [] : written.split("\n").map((line) => line.split("=")),
        ),
      };
    };
    const only = (...names) =>
      Object.fromEntries(
        Object.entries(PACKAGES).map(([name, key]) => [key, String(names.includes(name))]),
      );
    const every = only(...Object.keys(PACKAGES));
    const concurrency = () => {
      const block = /^concurrency:\n((?: {2}.*\n)+)/m.exec(workflow)?.[0];
      expect(block, "no top-level `concurrency:` block in mutation.yml").toBeDefined();
      return block;
    };

    it.each([
      ["", every],
      ["   ", every],
      [" \t\n", every],
      ["ui", only("ui")],
      ["ui-core", only("ui-core")],
      ["db, node-db", only("db", "node-db")],
      ["db node-db", only("db", "node-db")],
      ["handover,ui", only("handover", "ui")],
      ["ui,ui", only("ui")],
    ])(
      "given %j, selects exactly the packages named (all when none are)",
      (requested, expected) => {
        const result = pick(requested);
        expect(result.status, result.message).toBe(0);
        expect(result.outputs).toEqual(expected);
      },
    );

    it.each(["bogus", "shared", "fiscal", "ui,bogus", "UI", "*", "ui-", "-core"])(
      "refuses %j at once, naming the unknown word and the accepted names",
      (requested) => {
        const result = pick(requested);
        expect(result.status).not.toBe(0);
        const unknown = requested.split(",").find((word) => !(word in PACKAGES));
        expect(result.message).toContain("::error::");
        expect(result.message).toContain(`"${unknown}"`);
        for (const name of Object.keys(PACKAGES)) expect(result.message).toContain(name);
        expect(Object.values(result.outputs)).not.toContain("true");
      },
    );

    it("takes the packages input on a hand-started run, read only through the step's env", () => {
      const dispatch = workflow.slice(workflow.indexOf("\n  workflow_dispatch:") + 1);
      expect(dispatch).toMatch(
        /^ {2}workflow_dispatch:\n {4}inputs:\n {6}packages:\n(?: {8}.*\n)*? {8}type: string\n/,
      );
      expect(dispatch).toMatch(
        /^ {2}workflow_dispatch:\n {4}inputs:\n {6}packages:\n(?: {8}.*\n)*? {8}default: ""\n/,
      );
      expect(dispatch).toMatch(
        /^ {2}workflow_dispatch:\n {4}inputs:\n {6}packages:\n(?: {8}.*\n)*? {8}required: false\n/,
      );
      const select = section("select");
      expect(select).toContain("timeout-minutes: 5");
      expect(select).toContain("REQUESTED: ${{ inputs.packages }}");
      expect(pickScript(), "the script interpolates the input itself").not.toContain("${{");
      expect(workflow.replace(concurrency(), "").match(/inputs\.packages/g)).toHaveLength(1);
      for (const key of Object.values(PACKAGES))
        expect(select).toContain(`${key}: \${{ steps.pick.outputs.${key} }}`);
    });

    it("puts the packages text in the run's concurrency group, cancelling in progress", () => {
      const block = concurrency();
      expect(block).toContain(
        "  group: ${{ github.workflow }}-${{ github.ref }}-${{ inputs.packages }}\n",
      );
      expect(block).toContain("  cancel-in-progress: true\n");
    });

    it.each(Object.entries(PACKAGES))(
      "runs %s's jobs only when the select job chose it",
      (name, key) => {
        const jobs = section(`mutation-${name}`)
          .split("\n")
          .map((line) => line.trimEnd());
        expect(jobs).toContain("    needs: select");
        expect(jobs).toContain(`    if: needs.select.outputs.${key} == 'true'`);
      },
    );

    it("makes every job but select wait for it, directly or through its package's jobs", () => {
      const jobs = workflow.slice(workflow.indexOf("\njobs:\n"));
      const ids = [...jobs.matchAll(/^ {2}([a-z][a-z-]*):\n/gm)].map((match) => match[1]);
      expect(ids.length, "no jobs read from mutation.yml").toBeGreaterThan(5);
      expect(ids).toContain("select");
      for (const id of ids.filter((id) => id !== "select")) {
        const needs = /\n {4}needs: (\S+)\n/.exec(section(id))?.[1];
        expect(needs, `${id} waits for nothing`).toBeDefined();
        if (needs === "select") continue;
        expect(ids, `${id} waits for an unknown job`).toContain(needs);
        expect(section(needs), `${needs} does not wait for select`).toMatch(
          /\n {4}needs: select\n/,
        );
        expect(section(id), `${id} runs when ${needs} was skipped`).toContain(
          `\n    if: always() && needs.${needs}.result != 'skipped'\n`,
        );
      }
    });
  });

  it("isolates Provisioning into six coverage shards and enforces the merged result", () => {
    const name = "@waitron/provisioning";
    expect(OWN_SHARD_PACKAGES).toContain(name);
    expect(LIGHT_A_PACKAGES).not.toContain(name);
    expect(LIGHT_B_PACKAGES).not.toContain(name);
    const body = job("test-provisioning").body.join("\n");
    expect(body).toContain("shard: [1, 2, 3, 4, 5, 6]");
    expect(body).toContain("fail-fast: false");
    expect(body).toContain('pnpm --filter "@waitron/provisioning" test:shard');
    expect(job("test-provisioning-merge").body.join("\n")).toContain(
      'pnpm --filter "@waitron/provisioning" test:merge',
    );
    expect(job("ci").body.join("\n")).toContain("- test-provisioning-merge");
  });

  it.each(["identity", "workforce"])(
    "isolates %s on a membership-gated coverage runner and propagates its refusal",
    (gate) => {
      const name = `@waitron/${gate}`;
      const id = `test-${gate}`;
      expect(OWN_SHARD_PACKAGES).toContain(name);
      expect(LIGHT_A_PACKAGES).not.toContain(name);
      expect(LIGHT_B_PACKAGES).not.toContain(name);
      const body = job(id).body;
      expect(gatesRead(body)).toEqual(["code", gate]);
      expect(body.join("\n")).toContain(`${gate} == 'true'`);
      expect(body.join("\n")).toContain(`pnpm --filter "${name}" test:coverage`);
      expect(body.join("\n")).toContain("scripts/vitest-file-progress.mjs");
      expect(job("changes").body.join("\n")).toContain(
        `${gate}: \${{ steps.gates.outputs.${gate} }}`,
      );
      expect(needsOf(job("ci").body)).toContain(id);
      const needs = Object.fromEntries(
        needsOf(job("ci").body).map((needed) => [needed, { result: "success" }]),
      );
      needs.changes.outputs = { full: "false" };
      expect(runVerdict(needs).status).toBe(0);
      needs[id] = { result: "failure" };
      const refused = runVerdict(needs);
      expect(refused.status).toBe(JQ_REFUSED);
      expect(refused.output).toContain(`not succeeded or skipped: ${id}`);
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );

  it("isolates Bookings from the light bins", () => {
    const name = "@waitron/bookings";
    expect(OWN_SHARD_PACKAGES).toContain(name);
    expect(LIGHT_A_PACKAGES).not.toContain(name);
    expect(LIGHT_B_PACKAGES).not.toContain(name);
  });

  it("isolates fiscal-verifactu into four coverage shards and requires their merged result", () => {
    const body = job("test-fiscal-verifactu").body.join("\n");
    expect(body).toContain("shard: [1, 2, 3, 4]");
    expect(body).toContain("fail-fast: false");
    expect(body).toContain('pnpm --filter "@waitron/fiscal-verifactu" test:shard');
    const build = body.indexOf('pnpm --filter "@waitron/fiscal-verifactu" test:build-custodian');
    expect(build, "the shard must build the custody tool before its tests").toBeGreaterThan(-1);
    expect(build).toBeLessThan(
      body.indexOf('pnpm --filter "@waitron/fiscal-verifactu" test:shard'),
    );
    expect(job("test-fiscal-verifactu-merge").body.join("\n")).toContain(
      'pnpm --filter "@waitron/fiscal-verifactu" test:merge',
    );
    expect(job("ci").body.join("\n")).toContain("- test-fiscal-verifactu-merge");
  });

  // The owner's bound (2026-10-09): no test job should run past about four minutes. These limits
  // sit above that so a slow runner is not cut off, and well below GitHub's six hours.
  it("bounds test shards at ten minutes, merge jobs at five and the focused WebKit job at eight", () => {
    const minutesOf = (body) => Number(/^ {4}timeout-minutes: (\d+)$/m.exec(body.join("\n"))?.[1]);
    const testJobs = jobs.filter(({ id }) => id.startsWith("test-"));
    expect(testJobs.length).toBeGreaterThan(0);
    for (const { id, body } of testJobs) {
      expect(minutesOf(body), id).toBe(
        id.endsWith("-merge") ? 5 : id === "test-webkit-startup" ? 8 : 10,
      );
    }
    for (const id of ["root-guards", "root-process-guards"])
      expect(minutesOf(job(id).body), id).toBe(8);
    expect(minutesOf(job("lint").body), "lint").toBe(12);
  });

  it("caps light-bin package concurrency explicitly", () => {
    for (const id of ["test-light-a", "test-light-b"]) {
      expect(job(id).body.join("\n")).toContain("--workspace-concurrency=2");
    }
  });

  it("runs every selected package's tests after one package fails", () => {
    const several = jobs.flatMap(({ id, body }) =>
      body
        .map((line) => /\bpnpm (.*"\$@".*?) test:(?:coverage|shard)\b/.exec(line)?.[1])
        .filter((options) => options !== undefined)
        .map((options) => ({ id, options: options.split(" ") })),
    );
    expect(several.map(({ id }) => id).sort()).toEqual(["test-light-a", "test-light-b", "test-ui"]);
    for (const { id, options } of several) expect(options, id).toContain("--no-bail");
  });

  it("gives every browser package its own shard and installs Chromium there", () => {
    const browser = browserPackages();
    expect(browser.length).toBeGreaterThan(0);

    for (const name of browser) {
      const dedicated = shards.filter((shard) => shard.filters.includes(name));
      expect(dedicated, name).toHaveLength(1);

      const body = job(dedicated[0].id).body.join("\n");
      expect(body, name).toContain(`pnpm --filter ${name} exec playwright install chromium`);
    }
  });

  it("installs only Chromium's headless shell for the server's shards", () => {
    const installs = job("test-server")
      .body.filter((line) => line.includes("playwright install"))
      .map((line) => line.trim());
    expect(installs).toHaveLength(1);
    expect(installs[0]).toContain(
      "pnpm --filter @waitron/server exec playwright install chromium --only-shell",
    );
  });

  it("restores the browser jobs' Playwright cache for the server's shards and never saves to it", () => {
    const steps = workflowSteps(job("test-server").body.join("\n"));
    const install = steps.findIndex((step) => step.command.includes("playwright install"));
    const restore = steps.findIndex((step) => step.uses?.startsWith("actions/cache/restore@"));
    expect(restore).toBeGreaterThan(-1);
    expect(restore).toBeLessThan(install);
    expect(steps.filter((step) => step.uses?.startsWith("actions/cache@"))).toEqual([]);

    const shared = workflowSteps(job("test-ui").body.join("\n")).find((step) =>
      step.uses?.startsWith("actions/cache@"),
    );
    expect(steps[restore].with).toEqual(shared.with);
    expect(steps[restore].uses.split("@")[1]).toBe(shared.uses.split("@")[1]);
    expect(steps.find((step) => step.id === "playwright-version")?.command).toContain(
      "pnpm --filter @waitron/server exec playwright --version",
    );
  });

  it("were found, each with at least one filter", () => {
    expect(shards.length).toBeGreaterThan(1);
    for (const shard of shards) expect(shard.filters.length).toBeGreaterThan(0);
  });

  it(
    "cover every package declaring test:coverage exactly once, on a global scope",
    async () => {
      const declaring = membersDeclaringTests();
      expect(declaring.length).toBeGreaterThan(0);

      const selected = await Promise.all(
        shards.map((shard) => selects(shard.filters, pnpmCalls.signal)),
      );
      const runs = new Map();
      shards.forEach((shard, at) => {
        for (const name of selected[at]) {
          runs.set(name, [...(runs.get(name) ?? []), shard.id]);
        }
      });

      expect([...runs].filter(([, shardIds]) => shardIds.length > 1)).toEqual([]);

      expect(declaring.filter((name) => !runs.has(name))).toEqual([]);

      // Without this a package could be "covered" by a shard that then runs nothing for it.
      expect([...runs.keys()].filter((name) => !declaring.includes(name)).sort()).toEqual(
        [...PACKAGES_WITHOUT_TESTS].sort(),
      );
    },
    PNPM_LS_TEST_TIMEOUT_MS,
  );

  // Written as literal `!` filters in ci.yml and as the bin lists in changed-scope.mjs, and nothing
  // but this makes them agree: a package in neither exclusion set runs in BOTH shards, and one in
  // both exclusion sets stops being tested.
  it("subtract from each light shard exactly the own-shard packages and the other bin", () => {
    const excludedBy = (id) => {
      const shard = shards.find((candidate) => candidate.id === id);
      expect(shard, `ci.yml has no ${id} shard`).toBeDefined();
      return shard.filters
        .filter((filter) => filter.startsWith("!"))
        .map((filter) => filter.slice(1))
        .sort();
    };

    expect(excludedBy("test-light-a")).toEqual([...OWN_SHARD_PACKAGES, ...LIGHT_B_PACKAGES].sort());
    expect(excludedBy("test-light-b")).toEqual([...OWN_SHARD_PACKAGES, ...LIGHT_A_PACKAGES].sort());
  });

  it(
    "give each package its dedicated shard, with the UI pair sharing one",
    async () => {
      // Every shard is checked before any lookup starts: a lookup already running when a later
      // check throws is aborted by `afterEach` with nothing to receive its refusal.
      const dedicated = OWN_SHARD_PACKAGES.map((name) => {
        const found = shards.filter((shard) => shard.filters.includes(name));
        expect(found, name).toHaveLength(1);
        return found[0];
      });
      const answers = await Promise.all(
        dedicated.map((shard) => selects(shard.filters, pnpmCalls.signal)),
      );
      OWN_SHARD_PACKAGES.forEach((name, at) => {
        expect(answers[at]).toEqual(
          name === "@waitron/ui" || name === "@waitron/ui-core"
            ? ["@waitron/ui", "@waitron/ui-core"]
            : [name],
        );
      });
    },
    PNPM_LS_TEST_TIMEOUT_MS,
  );

  it("print each test file's progress, keeping the default reporter beside it", () => {
    const progress = '--reporter="$GITHUB_WORKSPACE/scripts/vitest-file-progress.mjs"';
    expect(existsSync(join(repoRoot, "scripts", "vitest-file-progress.mjs"))).toBe(true);

    const streamStep = job(STREAM_JOB).body;
    const steps = [
      ...jobs.map(({ id, body }) => ({ id, step: shardStep(body) })),
      {
        id: STREAM_JOB,
        step: streamStep.slice(
          streamStep.findIndex((l) =>
            /- name: Run the tests that need Litestream, versitygw or a small filesystem$/.test(l),
          ),
        ),
      },
    ].filter(({ step }) => step !== undefined);

    const commands = [];
    for (const { id, step } of steps) {
      const logical = step
        .filter((line) => !line.trim().startsWith("#"))
        .join("\n")
        .replace(/\\\n\s*/g, " ")
        .split("\n")
        .map((line) => line.trim());
      for (const command of logical) {
        // The selection guard (`pnpm … ls | node … runnable test:coverage`) runs no tests.
        if (command.includes(" runnable ")) continue;
        const script =
          /^(?:node scripts\/run-with-deadline\.mjs \d+ --diagnostics -- )?pnpm .*\b(test:coverage|test:shard)\b/.exec(
            command,
          )?.[1];
        if (script !== undefined) commands.push({ id, script, command });
      }
    }

    // Every shard job and the stream step has a test command; branches may select different commands.
    expect([...new Set(commands.map(({ id }) => id))].sort()).toEqual(
      steps.map(({ id }) => id).sort(),
    );
    for (const { id, script, command } of commands) {
      expect(command, id).toContain(progress);
      // test:coverage passes no reporter of its own, so a lone --reporter would REPLACE the
      // default one; test:shard's script already names it.
      if (script === "test:coverage") expect(command, id).toContain("--reporter=default");
    }
  });
});

describe("the scope gates", () => {
  // A gate the `changes` job never declares as an output is read as the empty string — not
  // `'true'` — so the job it gates silently never runs.
  it("are each declared as a `changes` job output", () => {
    const declared = outputsOf(job("changes").body);
    expect(declared).toContain("code");
    for (const gate of SCOPE_GATES) expect(declared).toContain(gate.output);
  });

  // A gate that gates nothing means a shard was planned and not wired.
  it("are each read by a job or the contract package-check step", () => {
    const read = new Set(jobs.flatMap((entry) => gatesRead(entry.body)));
    const contractStep = job("test-light-a")
      .body.join("\n")
      .match(
        / {6}- name: Check the contract package\n {8}run: pnpm --filter @waitron\/contract test:package\n {8}if: needs\.changes\.outputs\.contract == 'true'/,
      );
    expect(contractStep).not.toBeNull();
    read.add("contract");
    for (const gate of SCOPE_GATES) expect([...read]).toContain(gate.output);
  });

  // A shard gated on `code` alone runs on every code change. test-ui holds two packages and runs
  // when either one's gate is on.
  it("gate every shard on `code` plus its own package gate (test-ui: one per package)", () => {
    for (const shard of shards) {
      const read = gatesRead(job(shard.id).body);
      if (shard.id === "test-ui") expect(read).toEqual(["code", "ui", "ui_core"]);
      else expectGatedOnCodePlusOneScope(read);
    }
  });
});

describe("the image smoke's scoping", () => {
  // A pull request runs the image smoke only when an image input changed; a push to `main` still
  // Full verification smokes its image before publication.
  it("declares a `deploy` output on the `changes` job", () => {
    expect(outputsOf(job("changes").body)).toContain("deploy");
  });

  it("reads `deploy` to scope image-input runs", () => {
    const gates = gatesRead(job("image").body);
    expect(gates).toContain("deploy");
  });

  it("smokes full verification even without image-input changes", () => {
    const ifLine = job("image").body.find((line) => /^ {4}if:/.test(line)) ?? "";
    expect(ifLine).toContain("needs.changes.outputs.full == 'true'");
  });

  // The cases above check that `code`, `deploy` and the event guard are PRESENT, not how they
  // combine, so the real extracted `if:` is also evaluated as a truth table. GitHub's
  // `==`/`!=`/`&&`/`||` match JS once `==`→`===` and `!=`→`!==` (in that order: `!=`→`!==` first
  // would then be hit by `==`→`===` and become `!===`).
  const imageIf = () => {
    const line = job("image").body.find((entry) => /^ {4}if:/.test(entry)) ?? "";
    return line.replace(/^ {4}if:\s*/, "").trim();
  };
  const runsWhen = (expr, { event_name, code, deploy, full = "false" }) => {
    const js = expr
      .replace(/needs\.changes\.outputs\.code/g, JSON.stringify(code))
      .replace(/needs\.changes\.outputs\.deploy/g, JSON.stringify(deploy))
      .replace(/needs\.changes\.outputs\.full/g, JSON.stringify(full))
      .replace(/github\.event_name/g, JSON.stringify(event_name))
      .replace(/==/g, "===")
      .replace(/!=/g, "!==");
    // `new Function` evaluates our OWN workflow's boolean, extracted from the repo file — not
    // untrusted input.
    return Boolean(new Function(`return (${js});`)());
  };

  const cases = [
    {
      name: "full verification smokes its image",
      ctx: { event_name: "schedule", code: "true", deploy: "false", full: "true" },
      run: true,
    },
    {
      name: "a PR that changes no image input skips",
      ctx: { event_name: "pull_request", code: "true", deploy: "false" },
      run: false,
    },
    {
      name: "a PR that changes an image input runs",
      ctx: { event_name: "pull_request", code: "true", deploy: "true" },
      run: true,
    },
    // scripts/fake-bluez.py alone: root scope, so `code=false`, and still an image input.
    {
      name: "a PR that changes only a root-scope image input runs",
      ctx: { event_name: "pull_request", code: "false", deploy: "true" },
      run: true,
    },
    {
      name: "a push that changes only a root-scope image input runs",
      ctx: { event_name: "push", code: "false", deploy: "true" },
      run: true,
    },
    {
      name: "a docs-only PR skips",
      ctx: { event_name: "pull_request", code: "false", deploy: "false" },
      run: false,
    },
    {
      name: "a code push to main skips without an image input",
      ctx: { event_name: "push", code: "true", deploy: "false" },
      run: false,
    },
    {
      name: "a deploy push to main runs",
      ctx: { event_name: "push", code: "true", deploy: "true" },
      run: true,
    },
    {
      name: "a docs-only push skips",
      ctx: { event_name: "push", code: "false", deploy: "false" },
      run: false,
    },
  ];

  it.each(cases)("gates the image job so $name", ({ ctx, run }) => {
    expect(runsWhen(imageIf(), ctx)).toBe(run);
  });

  // The negative control: otherwise the truth table above could measure nothing.
  it.each([["||", "&&"]])("would catch the %s being flipped to %s", (from, to) => {
    const real = imageIf();
    const mutated = real.replace(from, to);
    expect(mutated).not.toBe(real);
    const differs = cases.some(({ ctx }) => runsWhen(real, ctx) !== runsWhen(mutated, ctx));
    expect(differs).toBe(true);
  });
});

describe("main push package gates", () => {
  const changes = job("changes").body;
  const fromGates = changes.slice(changes.indexOf("      - id: gates"));
  const nextStep = fromGates.findIndex((line, index) => index > 0 && line.startsWith("      - "));
  const step = nextStep === -1 ? fromGates : fromGates.slice(0, nextStep);
  const scriptAt = step.indexOf("        run: |");
  const script = step
    .slice(scriptAt + 1)
    .filter((line) => line.startsWith("          "))
    .map((line) => line.slice(10))
    .join("\n");
  const mainInput = step.find((line) => line.trimStart().startsWith("MAIN_PUSH:"));
  const packageJobs = jobs.filter(({ id }) => /^(test-|mutation-shared)/.test(id));

  it.each([
    ["push", "refs/heads/main", "packages", "true", "false", "none"],
    ["push", "refs/heads/main", "global", "true", "false", "none"],
    ["push", "refs/heads/main", "", "true", "false", "none"],
    ["push", "refs/heads/main", "documentation", "false", "false", "none"],
    ["push", "refs/heads/main", "root", "false", "false", "none"],
    ["pull_request", "refs/pull/1/merge", "packages", "true", "false", "server"],
    ["pull_request", "refs/pull/1/merge", "global", "true", "false", "all"],
    ["pull_request", "refs/pull/1/merge", "", "true", "false", "all"],
    ["schedule", "refs/heads/main", "global", "true", "true", "all"],
    ["workflow_dispatch", "refs/heads/main", "global", "true", "true", "all"],
    ["push", "refs/tags/v1.0.0", "global", "true", "true", "all"],
    ["push", "refs/heads/main", "global", "true", "false", "all", true],
  ])(
    "selects package work for %s %s scope=%s code=%s full=%s (%s)",
    (event, ref, scope, code, full, expected, omitInput = false) => {
      expect(scriptAt).toBeGreaterThan(-1);
      expect(packageJobs.length).toBeGreaterThan(0);
      const dir = mkdtempSync(join(tmpdir(), "ci-main-gates-"));
      try {
        const output = join(dir, "output");
        const env = {
          PATH: process.env.PATH,
          SCOPE: scope,
          PACKAGES: "@waitron/server",
          GITHUB_OUTPUT: output,
        };
        if (!omitInput)
          env.MAIN_PUSH = mainInput
            ? String(expressionValue(mainInput, { github: { event_name: event, ref } }))
            : "";
        const result = spawnSync("bash", ["-e", "-c", script], {
          cwd: repoRoot,
          env,
          encoding: "utf8",
          timeout: VERDICT_SPAWN_TIMEOUT_MS,
        });
        expect(result.status, result.stderr).toBe(0);
        const gates = Object.fromEntries(
          readFileSync(output, "utf8")
            .trim()
            .split("\n")
            .map((line) => line.split("=")),
        );
        expect(Object.keys(gates).sort()).toEqual(SCOPE_GATES.map(({ output }) => output).sort());
        if (expected === "server")
          expect(Object.keys(gates).filter((name) => gates[name] === "true")).toEqual(["server"]);
        else
          expect(
            Object.values(gates).every(
              (value) => value === (expected === "none" ? "false" : "true"),
            ),
          ).toBe(true);
        const outputs = { ...gates, code, full };
        const context = {
          needs: { changes: { result: "success", outputs } },
          always: () => true,
          cancelled: () => false,
        };
        const needs = Object.fromEntries(
          needsOf(job("ci").body).map((id) => [id, { result: "success", outputs: {} }]),
        );
        needs.changes.outputs = outputs;
        for (const { id, body } of packageJobs) {
          const enabled = jobCondition(body, context);
          if (expected === "none") expect(enabled, id).toBe(false);
          if (!enabled) needs[id].result = "skipped";
        }
        expect(jobCondition(job("test-server").body, context)).toBe(expected !== "none");
        for (const id of ["typecheck", "bundle-smoke"])
          expect(jobCondition(job(id).body, context), id).toBe(code === "true");
        expect(runVerdict(needs).status).toBe(0);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    TWO_RUNS_TEST_TIMEOUT_MS,
  );
});

describe("the WebKit start-up job", () => {
  it("runs on GitHub when the dashboard, till or ui-core is selected and skips when none is", () => {
    const { body } = job("test-webkit-startup");
    for (const [code, dashboard, till, uiCore, enabled] of [
      ["true", "true", "false", "false", true],
      ["true", "false", "true", "false", true],
      ["true", "false", "false", "true", true],
      ["true", "false", "false", "false", false],
      ["false", "true", "true", "false", false],
      ["false", "false", "false", "true", false],
    ]) {
      const context = routingContext();
      Object.assign(context.needs.changes.outputs, { code, dashboard, till, ui_core: uiCore });
      expect(runsAtGitHub(body, context)).toBe(enabled);
    }
    expect(body).toContain("    runs-on: ubuntu-latest");
  });

  it("blocks CI if either app's WebKit start-up suite fails", () => {
    const { body } = job("test-webkit-startup");
    const steps = workflowSteps(body.join("\n"));
    for (const app of ["dashboard", "till"]) {
      const suite = steps.find((step) =>
        step.command.includes(
          `--filter @waitron/${app} exec vitest run src/venue-theme-startup.test.ts`,
        ),
      );
      expect(suite?.env.WAITRON_STARTUP_ENGINES, app).toBe("webkit");
      expect(suite?.if, app).toBeUndefined();
      expect(suite?.continueOnError, app).toBeUndefined();
      expect(suite?.command.trim(), app).toBe(
        `node scripts/run-with-deadline.mjs 120 --diagnostics -- pnpm --fail-if-no-match --filter @waitron/${app} exec vitest run src/venue-theme-startup.test.ts --reporter=verbose`,
      );
    }
    expect(needsOf(job("ci").body)).toContain("test-webkit-startup");
    const apt = steps.find((step) => step.command.includes("install-deps webkit"));
    expect(apt?.command).toContain('Dpkg::Use-Pty "false"');
    expect(apt?.command).toContain('DPkg::Lock::Timeout "60";');
  });

  describe("recovers dpkg between the WebKit library install's attempts", () => {
    // The step's own shell, with sudo, timeout, dpkg, node, pnpm and sleep as shell functions and
    // SECONDS unset into a plain variable that only the stubbed install (90 seconds, its whole
    // deadline) and the stubbed sleep move, so no case sleeps.
    const stubs = String.raw`
      unset SECONDS
      SECONDS=0
      dpkg_calls=0
      log() { printf '%s\n' "$*" >> "$STUB_DIR/calls"; }
      pnpm() { echo /stub/playwright/cli.js; }
      gnutimeout() {
        if [ "$1" = --version ]; then echo "timeout (GNU coreutils) 9.4"; return 0; fi
        [ "$1 $2" = "-s KILL" ] || { log "timeout without -s KILL: $*"; return 99; }
        log "launch $3 at $SECONDS: $4"
        shift 3
        "$@"
      }
      sudo() {
        [ "$1" = -n ] || return 99
        shift
        while [[ $1 == *=* ]]; do shift; done
        case $1 in
          gnutimeout) "$@" ;;
          tee) cat > /dev/null ;;
          *) log "unexpected sudo $*"; return 99 ;;
        esac
      }
      node() { log "install $*"; SECONDS=$((SECONDS + 90)); return 1; }
      dpkg() {
        dpkg_calls=$((dpkg_calls + 1))
        if [ "$dpkg_calls" -gt 100 ]; then log "runaway"; exit 97; fi
        if [ "$dpkg_calls" -le "$DPKG_REFUSALS" ]; then
          echo "dpkg: error: dpkg database lock was locked by <unknown> process with pid 4429" >&2
          return 2
        fi
      }
      sleep() { log "sleep $1"; SECONDS=$((SECONDS + $1 + SLEEP_OVERRUN)); }
    `;
    let scratch;
    beforeAll(() => {
      scratch = mkdtempSync(join(tmpdir(), "webkit-dpkg-"));
    });
    afterAll(() => rmSync(scratch, { recursive: true, force: true }));

    function runInstall({ refusals, sleepOverrun = 0 }) {
      const steps = workflowSteps(job("test-webkit-startup").body.join("\n"));
      const apt = steps.find((step) => step.command.includes("install-deps webkit"));
      expect(apt?.command).toContain("dpkg --configure -a");
      const dir = mkdtempSync(join(scratch, "case-"));
      const result = spawnSync("bash", ["-e", "-c", `${stubs}\n${apt.command}`], {
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          STUB_DIR: dir,
          RUNNER_TEMP: dir,
          HOME: dir,
          DPKG_REFUSALS: String(refusals),
          SLEEP_OVERRUN: String(sleepOverrun),
        },
      });
      expect(result.error, `${result.stdout}${result.stderr}`).toBeUndefined();
      expect(readFileSync(join(dir, "webkit-apt.conf"), "utf8")).toBe(
        `Dpkg::Use-Pty "false";\nDPkg::Lock::Timeout "60";\nDir::Cache::Archives "${dir}/.cache/webkit-apt/";\nAPT::Keep-Downloaded-Packages "true";\n`,
      );
      expect(existsSync(join(dir, ".cache/webkit-apt/partial"))).toBe(true);
      const calls = existsSync(join(dir, "calls"))
        ? readFileSync(join(dir, "calls"), "utf8").trim().split("\n")
        : [];
      const launches = calls
        .map((call) => /^launch (-?\d+) at (\d+): dpkg$/.exec(call))
        .filter(Boolean)
        .map(([, seconds, at]) => ({ seconds: Number(seconds), at: Number(at) }));
      return { status: result.status, output: `${result.stdout}${result.stderr}`, calls, launches };
    }

    it("stops retrying once dpkg configures, then makes attempt 2", () => {
      const result = runInstall({ refusals: 2 });
      expect(result.status, result.output).toBe(1);
      expect(result.calls).toEqual([
        "launch 90 at 0: node",
        "install /stub/playwright/cli.js install-deps webkit",
        "launch 60 at 90: dpkg",
        "sleep 2",
        "launch 58 at 92: dpkg",
        "sleep 2",
        "launch 56 at 94: dpkg",
        "launch 90 at 94: node",
        "install /stub/playwright/cli.js install-deps webkit",
      ]);
      expect(result.output).not.toContain("still failing");
    });

    // A wait that overruns lands exactly on the deadline (2) or past it (5).
    it.each([0, 2, 5])(
      "launches no dpkg once 60 seconds are spent, then makes attempt 2, when each 2-second wait overruns by %i",
      (sleepOverrun) => {
        const result = runInstall({ refusals: 1000, sleepOverrun });
        expect(result.status, result.output).toBe(1);
        expect(result.calls.filter((call) => call.startsWith("install "))).toHaveLength(2);
        expect(result.calls.at(-1)).toBe("install /stub/playwright/cli.js install-deps webkit");
        expect(result.launches.length).toBeGreaterThan(1);
        for (const { seconds, at } of result.launches) {
          expect(seconds).toBeGreaterThan(0);
          expect(at + seconds).toBe(150);
        }
        const lastDpkg = result.launches.at(-1);
        expect(result.calls.at(-3)).toBe(`sleep 2`);
        const [, givenUpAt] = /^launch 90 at (\d+): node$/.exec(result.calls.at(-2)) ?? [];
        expect(Number(givenUpAt)).toBe(lastDpkg.at + 2 + sleepOverrun);
        expect(Number(givenUpAt)).toBeGreaterThanOrEqual(150);
        expect(result.output).toContain(
          `dpkg --configure -a still failing after ${givenUpAt - 90} seconds; trying attempt 2 anyway`,
        );
      },
    );
  });

  it("blocks CI if the dashboard colour field's WebKit run fails", () => {
    const steps = workflowSteps(job("test-webkit-startup").body.join("\n"));
    const suite = steps.find((step) => step.command.includes("src/widgets/color-field.test.ts"));
    expect(suite?.env.WAITRON_DASHBOARD_WEBKIT).toBe("1");
    expect(suite?.if).toBeUndefined();
    expect(suite?.continueOnError).toBeUndefined();
    expect(suite?.command.trim()).toBe(
      "node scripts/run-with-deadline.mjs 120 --diagnostics -- pnpm --fail-if-no-match --filter @waitron/dashboard exec vitest run src/widgets/color-field.test.ts --project webkit --reporter=verbose",
    );
  });

  it("blocks CI if the held form actions row's WebKit run fails", () => {
    const steps = workflowSteps(job("test-webkit-startup").body.join("\n"));
    const suite = steps.find((step) =>
      step.command.includes("src/components/wt-form-actions.held.test.ts"),
    );
    expect(suite?.env.WAITRON_UI_CORE_WEBKIT).toBe("1");
    expect(suite?.if).toBeUndefined();
    expect(suite?.continueOnError).toBeUndefined();
    expect(suite?.command.trim()).toBe(
      "node scripts/run-with-deadline.mjs 120 --diagnostics -- pnpm --fail-if-no-match --filter @waitron/ui-core exec vitest run src/components/wt-form-actions.held.test.ts --project webkit --reporter=verbose",
    );
  });

  it("installs the WebKit libraries from cached packages that only main saves", () => {
    const steps = workflowSteps(job("test-webkit-startup").body.join("\n"));
    const installAt = steps.findIndex((step) => step.command.includes("install-deps webkit"));
    const install = steps[installAt];
    expect(install.command).toContain('mkdir -p "$HOME/.cache/webkit-apt/partial"');
    expect(install.command).toContain(
      `printf 'Dir::Cache::Archives "%s/";\\n' "$HOME/.cache/webkit-apt" >> "$apt_config"`,
    );
    expect(install.command).toContain(
      `printf 'APT::Keep-Downloaded-Packages "true";\\n' >> "$apt_config"`,
    );

    const path = "~/.cache/webkit-apt/*.deb";
    const restoreAt = steps.findIndex(
      (step) => step.uses?.startsWith("actions/cache/restore@") && step.with.path === path,
    );
    expect(restoreAt, "the package restore").toBeGreaterThan(-1);
    expect(restoreAt, "restore before install").toBeLessThan(installAt);
    const restore = steps[restoreAt];
    const prefix =
      "webkit-apt-${{ runner.os }}-${{ runner.arch }}-${{ steps.playwright-version.outputs.release }}-";
    const withVersion = `${prefix}\${{ steps.playwright-version.outputs.version }}-`;
    expect(restore.with.key).toBe(`${withVersion}\${{ steps.playwright-version.outputs.month }}`);
    expect(restore.with["restore-keys"]).toBe("|");
    const body = job("test-webkit-startup").body;
    const keysAt = body.indexOf(
      "          restore-keys: |",
      body.indexOf(`          key: ${restore.with.key}`),
    );
    expect(body.slice(keysAt + 1, keysAt + 3)).toEqual([
      `            ${withVersion}`,
      `            ${prefix}`,
    ]);
    expect(body[keysAt + 3].trim()).toBe("");
    expect(restore.if).toBeUndefined();
    const clear = steps[restoreAt + 1];
    expect(clear.if).toBe(`steps.${restore.id}.outputs.cache-matched-key == ''`);
    expect(clear.timeoutMinutes).toBe("1");
    expect(clear.command.trim()).toBe('rm -rf -- "$HOME/.cache/webkit-apt"');
    const version = steps.find((step) => step.id === "playwright-version");
    expect(version.command).toContain('echo "month=$(date -u +%Y-%m)" >> "$GITHUB_OUTPUT"');

    const saves = steps.filter((step) => step.uses?.startsWith("actions/cache/save@"));
    expect(saves).toHaveLength(1);
    const [save] = saves;
    expect(steps.indexOf(save)).toBeGreaterThan(installAt);
    expect(save.if).toBe(
      `github.ref == 'refs/heads/main' && steps.${restore.id}.outputs.cache-hit != 'true'`,
    );
    expect(save.with.path).toBe(path);
    expect(save.with.key).toBe(`\${{ steps.${restore.id}.outputs.cache-primary-key }}`);
    for (const cacheStep of [restore, save]) {
      expect(cacheStep.continueOnError, cacheStep.step).toBe("true");
      expect(cacheStep.timeoutMinutes, cacheStep.step).toBe("2");
    }
  });

  it("restores Chromium and caches the WebKit browser under its own key", () => {
    const steps = workflowSteps(job("test-webkit-startup").body.join("\n"));
    const [chromium, webkit] = steps.filter((step) => step.uses?.startsWith("actions/cache"));
    expect(chromium.uses).toMatch(/^actions\/cache\/restore@/);
    expect(chromium.with.path).toBe("~/.cache/ms-playwright");
    expect(chromium.with.key).toMatch(/^playwright-/);
    expect(webkit.uses).toMatch(/^actions\/cache@/);
    expect(webkit.with.path).toBe("~/.cache/ms-playwright/webkit-*");
    expect(webkit.with.key).toMatch(/^playwright-webkit-/);
  });
});

describe("the sharded jobs", () => {
  const workforceDeadlineSeconds = 421;

  it.each([
    ["test-server", "Run the server shard", 404],
    [
      "test-server-stream",
      "Run the tests that need Litestream, versitygw or a small filesystem",
      415,
    ],
    ["test-heavy", "Run the db shard", 414],
    ["test-provisioning", "Run the provisioning shard", 409],
    ["test-identity", "Run the identity shard", 418],
    ["test-workforce", "Run the workforce shard", workforceDeadlineSeconds],
    ["test-light-a", "Run the light-a shard", 414],
    ["test-light-b", "Run the light-b shard", 424],
  ])("bounds %s's test command with its measured diagnostic deadline", (id, name, seconds) => {
    const step = jobSteps(id).find((step) => step.name === name);
    expect(step, id).toBeDefined();
    const command = step.script.replace(/\\\n\s*/g, " ");
    const deadline =
      /^node scripts\/run-with-deadline\.mjs (\d+) --diagnostics -- pnpm [^|\n]*\btest:(?:shard|coverage) --coverage\.enabled=/m.exec(
        command,
      );
    expect(deadline?.[1], id).toBe(String(seconds));
  });

  it("bound every browser package's shard command and retain deadline diagnostics", () => {
    const browser = browserPackages();
    expect(browser.length).toBeGreaterThan(0);
    for (const pkg of browser) {
      const shard = shards.find(({ filters }) => filters.includes(pkg));
      expect(shard, `${pkg} has no shard`).toBeDefined();
      const step = shardStep(job(shard.id).body)
        .filter((line) => !line.trim().startsWith("#"))
        .join("\n")
        .replace(/\\\n\s*/g, " ");
      const deadline =
        /node scripts\/run-with-deadline\.mjs (\d+) --diagnostics -- pnpm .*\btest:(?:shard|coverage)\b/.exec(
          step,
        );
      expect(deadline, shard.id).not.toBeNull();
      const seconds =
        pkg === "@waitron/workforce"
          ? workforceDeadlineSeconds
          : pkg === "@waitron/fiscal-verifactu"
            ? 420
            : pkg === "@waitron/till"
              ? 450
              : 360;
      expect(Number(deadline[1]), shard.id).toBe(seconds);
      expect(step, shard.id).toContain("set -euo pipefail");
    }
  });

  it("were found, and each has a matching merge job", () => {
    expect(shardedJobs.length).toBeGreaterThan(0);
    expect(mergeJobs.length).toBe(shardedJobs.length);
  });

  // Without this, deleting a sharded job's matrix would drop it from every case below unseen.
  it("are every job running test:shard, apart from the stream job", () => {
    expect(
      testShardJobs
        .filter(({ id }) => !shardedJobs.some((shard) => shard.id === id))
        .map(({ id }) => id),
    ).toEqual([STREAM_JOB]);
  });

  // If the matrix legs and the `--shard=i/N` denominator disagree, a bucket of files runs twice or
  // never — and because the merge job gates on whatever the blobs contain, a missing bucket is a
  // coverage HOLE that still reports green.
  it("run a matrix of exactly 1..N shards whose N equals the --shard denominator", () => {
    for (const { id, body } of shardedJobs) {
      const matrix = matrixShards(body);
      expect(matrix, `${id} has no strategy.matrix.shard list`).toBeDefined();
      const denom = shardDenominator(body);
      expect(denom, `${id} has no --shard=\${{ matrix.shard }}/N`).toBeDefined();
      expect(matrix).toEqual(Array.from({ length: denom }, (_, i) => String(i + 1)));
    }
  });

  // `pnpm --filter X test:shard -- <args>` forwards the `--` LITERALLY into the vitest command, and
  // vitest (cac) treats every option after a bare `--` as positional, so both flags are silently
  // dropped. The regex fails on `test:shard --` followed by a space/backslash/end (a bare separator)
  // but not on `--shard`/`--outputFile` (letters follow the `--`).
  it("forward --shard and --outputFile to test:shard without a bare `--` separator", () => {
    for (const shard of shardedJobs) {
      const step = shardStep(shard.body);
      expect(step, `${shard.id} has no "Run the … shard" step`).toBeDefined();
      const text = step.join("\n");
      expect(text).toMatch(/--shard=\$\{\{\s*matrix\.shard\s*\}\}\//);
      expect(text).toContain("--outputFile=");
      expect(
        text,
        `${shard.id}: a bare \`--\` after test:shard is forwarded into vitest and drops the flags`,
      ).not.toMatch(/test:shard\s+--(\s|\\|$)/);
    }
  });

  // Any of these wrong runs the gate on missing or stale blobs, or skips it while the shards ran.
  it("each pair to one merge job for the same package that needs it and shares its gate", () => {
    for (const shard of shardedJobs) {
      const shardGate = gatesRead(shard.body).filter((name) => name !== "code");
      const paired = mergeJobs.filter((merge) => merge.pkg === shard.pkg);
      expect(paired, `${shard.pkg} has ${paired.length} merge jobs, expected 1`).toHaveLength(1);
      expect(allNeedsOf(paired[0].body)).toContain(shard.id);
      expect(gatesRead(paired[0].body).filter((name) => name !== "code")).toEqual(shardGate);
    }
  });

  it("upload a blob artifact the merge job downloads by matching prefix", () => {
    for (const shard of shardedJobs) {
      const merge = mergeJobs.find((candidate) => candidate.pkg === shard.pkg);
      const upload = artifactUploadBase(shard.body);
      const download = artifactDownloadBase(merge.body);
      expect(upload, `${shard.id} uploads no matrix-named blob artifact`).toBeDefined();
      expect(download, `${merge.id} downloads no *-pattern blob artifact`).toBeDefined();
      expect(upload).toBe(download);
    }
  });

  // No shard job checks that its package has a test:shard script to run, so a shard that ran
  // nothing writes no blob and only a failing upload turns it red.
  it("fail a shard whose blob upload finds no file", () => {
    for (const shard of shardedJobs) {
      const step = artifactUploadStep(shard.body);
      expect(step, `${shard.id} uploads no matrix-named blob artifact`).toBeDefined();
      expect(
        step.map((line) => line.trim()),
        shard.id,
      ).toContain("if-no-files-found: error");
    }
  });

  it("gate every merge job on `code` plus exactly one scope gate", () => {
    for (const merge of mergeJobs) expectGatedOnCodePlusOneScope(gatesRead(merge.body));
  });

  // A shard given no files exits 1 ("No test files found"). Weaker than its name: it counts files
  // named `*.test.ts` under the package, not what the package's Vitest config includes.
  it(
    "run no more shards than the package has test files",
    () => {
      const paths = new Map(workspaceListing().map((pkg) => [pkg.name, pkg.path]));
      const testFiles = (dir) =>
        readdirSync(dir, { withFileTypes: true })
          .filter((entry) => !entry.name.startsWith(".") && entry.name !== "node_modules")
          .reduce(
            (count, entry) =>
              count +
              (entry.isDirectory()
                ? testFiles(join(dir, entry.name))
                : Number(entry.isFile() && entry.name.endsWith(".test.ts"))),
            0,
          );
      for (const { id, body, pkg } of shardedJobs) {
        expect(shardDenominator(body), id).toBeLessThanOrEqual(testFiles(paths.get(pkg)));
      }
    },
    PNPM_LS_TEST_TIMEOUT_MS,
  );

  it("pin each sharded package's shard count", () => {
    const counts = Object.fromEntries(
      shardedJobs.map(({ pkg, body }) => [pkg, shardDenominator(body)]),
    );
    expect(counts).toEqual({
      "@waitron/dashboard": 7,
      "@waitron/db": 3,
      "@waitron/fiscal-verifactu": 4,
      "@waitron/provisioning": 6,
      "@waitron/server": 24,
      "@waitron/venue-service": 4,
      "@waitron/till": 12,
    });
  });

  // `--merge-reports` runs no test, so a merge job installing a browser would pay for nothing.
  it("install no browser in a merge job", () => {
    for (const merge of mergeJobs) {
      expect(merge.body.join("\n"), merge.id).not.toContain("playwright install");
    }
  });
});

describe("the lint and root guard jobs", () => {
  it.each(["lint", "root-guards", "root-process-guards"])(
    "does not start %s when workflow and changes are cancelled",
    (id) => {
      const context = routingContext();
      context.cancelled = () => true;
      context.needs.changes.result = "cancelled";
      expect(jobCondition(job(id).body, context)).toBe(false);
    },
  );

  // The repo-level project runs in a job of its own so its time runs beside lint's rather than
  // inside it.
  it("runs root coverage only in root-guards, including failed classification", () => {
    const runsRoot = (body) =>
      body.some((line) => !line.trim().startsWith("#") && /pnpm vitest run --coverage/.test(line));
    expect(jobs.filter(({ body }) => runsRoot(body)).map(({ id }) => id)).toEqual(["root-guards"]);
    for (const id of ["lint", "root-guards", "root-process-guards"]) {
      expect(
        job(id).body.filter((line) => /^ {4}(if|needs):/.test(line)),
        id,
      ).toEqual([
        "    needs: changes",
        "    if: ${{ always() && !cancelled() && !inputs.server_probe }}",
      ]);
    }
  });

  it("excludes exactly the suites the hosted root job runs", () => {
    const workflow = parse(lines.join("\n"));
    const args = (id) => {
      const rootJob = workflow.jobs[id];
      const step = rootJob?.steps.find(({ run }) => run?.includes("pnpm vitest run"));
      expect(step, id).toBeDefined();
      expect(step.if, id).toBeUndefined();
      expect(step["continue-on-error"] ?? false, id).toBe(false);
      const result = spawnSync(
        "bash",
        ["-e", "-c", `pnpm() { printf '%s\\n' "$@"; return 17; }\n${step.run}`],
        {
          cwd: repoRoot,
          env: { ...process.env, ...workflow.env, ...rootJob.env, ...step.env },
          encoding: "utf8",
          timeout: 5_000,
        },
      );
      expect(result.status, result.stderr).toBe(17);
      return result.stdout.trimEnd().split("\n");
    };
    const [tool, command, ...suites] = args("root-process-guards");
    expect([tool, command]).toEqual(["vitest", "run"]);
    expect(suites.length).toBeGreaterThan(0);
    expect(new Set(suites).size).toBe(suites.length);
    for (const suite of suites) expect(existsSync(join(repoRoot, suite)), suite).toBe(true);
    expect(args("root-guards")).toEqual([
      "vitest",
      "run",
      "--coverage",
      ...suites.flatMap((suite) => ["--exclude", suite]),
    ]);
    expect(workflow.jobs["root-process-guards"]["runs-on"]).toBe("ubuntu-latest");
  });

  it("fetch full tagged history in both root-guards checkout attempts", () => {
    const checkouts = workflowSteps(job("root-guards").body.join("\n")).filter((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    expect(checkouts).toHaveLength(2);
    for (const step of checkouts)
      expect(step.with, step.step).toMatchObject({ "fetch-depth": "0", filter: "blob:none" });
  });

  it("leave lint running exactly lint and the format check", () => {
    const runs = job("lint")
      .body.map((line) => /^ {6}- run: (.*)$/.exec(line)?.[1])
      .filter((run) => run !== undefined)
      .map((run) => run.split(" ${{")[0]);
    expect(runs).toEqual(["pnpm install --frozen-lockfile", "pnpm lint", "pnpm format:check"]);
  });

  it("reuse lint results only on runs that are not full, and keep them from main alone", () => {
    const steps = workflowSteps(job("lint").body.join("\n"));
    const notFull = "needs.changes.outputs.full == 'false'";
    const indexOfCommand = (command) => steps.findIndex((step) => step.command === command);
    const indexOfAction = (action) =>
      steps.findIndex((step) => step.uses?.startsWith(`actions/cache/${action}@`));

    const restoreAt = indexOfAction("restore");
    const installAt = indexOfCommand("pnpm install --frozen-lockfile");
    expect(restoreAt, "the restore step").toBeGreaterThan(-1);
    expect(installAt, "the install step").toBeGreaterThan(-1);
    expect(restoreAt, "restore before install").toBeLessThan(installAt);
    const restore = steps[restoreAt];
    expect(restore.if).toBe(notFull);
    expect(restore.id, "the id the save step reads").toBe("lint-cache");
    const keyPrefix =
      "lint-results-${{ runner.os }}-${{ steps.lint-cache-key.outputs.node }}-${{ hashFiles('eslint.config.js', 'pnpm-lock.yaml', '**/package.json') }}-";
    expect(restore.with["restore-keys"]).toBe(keyPrefix);
    expect(restore.with.key).toBe(`${keyPrefix}\${{ steps.lint-cache-key.outputs.day }}`);
    expect(restore.with.path, "the folder holding both tools' results").toBe(
      "${{ runner.temp }}/lint-cache",
    );

    const keyAt = steps.findIndex((step) => step.id === "lint-cache-key");
    expect(keyAt, "the key step").toBeGreaterThan(-1);
    expect(keyAt, "the key before restore").toBeLessThan(restoreAt);
    const lastNodeSetupAt = steps.findLastIndex((step) =>
      step.uses?.startsWith("actions/setup-node@"),
    );
    expect(lastNodeSetupAt, "the Node setup").toBeGreaterThan(-1);
    expect(keyAt, "the key after both Node setup attempts").toBeGreaterThan(lastNodeSetupAt);
    const key = steps[keyAt];
    expect(key.if, key.step).toBe(notFull);
    const keyCommands = key.command
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    expect(keyCommands, key.step).toEqual([
      "version=$(node --version)",
      'echo "node=$version" >> "$GITHUB_OUTPUT"',
      'echo "day=$(date -u +%F)" >> "$GITHUB_OUTPUT"',
    ]);

    const checkAts = [
      ["pnpm lint", "eslint"],
      ["pnpm format:check", "prettier"],
    ].map(([script, tool]) =>
      indexOfCommand(
        `${script} \${{ ${notFull} && '--cache --cache-strategy content --cache-location "$RUNNER_TEMP/lint-cache/${tool}"' || '' }}`,
      ),
    );
    expect(checkAts, "both tools cached only when not full").not.toContain(-1);

    const saveAt = indexOfAction("save");
    expect(saveAt, "the save step").toBeGreaterThan(Math.max(...checkAts));
    const save = steps[saveAt];
    expect(save.if).toBe(
      `${notFull} && github.ref == 'refs/heads/main' && steps.lint-cache.outputs.cache-hit != 'true'`,
    );
    expect(save.with.path).toBe(restore.with.path);
    expect(save.with.key).toBe("${{ steps.lint-cache.outputs.cache-primary-key }}");

    for (const cacheStep of [restore, save]) {
      expect(cacheStep.continueOnError, cacheStep.step).toBe("true");
      expect(cacheStep.timeoutMinutes, cacheStep.step).toBe("1");
    }
  });
});

describe("pinned CI checkouts", () => {
  it("tests the PR head itself and admits main and maintenance branch events", () => {
    const branches = '    branches: [main, "maintenance/*"]';
    for (const event of ["push", "pull_request"])
      expect(lines[lines.indexOf(`  ${event}:`) + 1], event).toBe(branches);
    let count = 0;
    for (const { id, body } of jobs) {
      for (let i = 0; i < body.length; i++) {
        if (!/^ {6}(?:- | {2})uses: actions\/checkout@/.test(body[i])) continue;
        const end = body.findIndex((line, at) => at > i && /^ {6}- /.test(line));
        const step = body.slice(i, end === -1 ? undefined : end).join("\n");
        expect(step, id).toContain(
          "          ref: ${{ github.event.pull_request.head.sha || github.sha }}",
        );
        count++;
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});

/**
 * Holds that the step running a job's `test:shard` line has an `env:` key of its own, before its
 * `run:` key, setting TMPDIR to the in-memory /dev/shm. Reads the job's lines as TEXT.
 */
function expectTestShardStepTmpdirInMemory(body, what) {
  const run = body.findIndex(
    (line) => !line.trim().startsWith("#") && /pnpm .*\btest:shard\b/.test(line),
  );
  const stepStart = body.findLastIndex((line, at) => at < run && /^ {6}- /.test(line));
  expect(stepStart, `no step runs ${what}`).toBeGreaterThan(-1);
  const runKey = body.findIndex((line, at) => at > stepStart && /^ {8}run:/.test(line));
  expect(
    runKey,
    "the step's own run: key must come at or before its test:shard line",
  ).toBeGreaterThan(stepStart);
  expect(
    runKey,
    "the step's own run: key must come at or before its test:shard line",
  ).toBeLessThanOrEqual(run);
  const keys = body.slice(stepStart, runKey);
  const env = keys.findIndex((line) => /^ {8}env:\s*$/.test(line));
  expect(env, "the step needs an env: key of its own, before its run: key").toBeGreaterThan(-1);
  const after = keys.slice(env + 1);
  const end = after.findIndex((line) => !/^ {10}/.test(line));
  const mapping = end === -1 ? after : after.slice(0, end);
  expect(mapping, "the step's env: must set TMPDIR to the in-memory /dev/shm").toContain(
    "          TMPDIR: /dev/shm",
  );
}

/**
 * Each venue-service shard keeps its test databases (made by `useVenueDb` under `os.tmpdir()`) in
 * memory; why: ci-and-gates.md, "The venue-service shards keep their test databases in memory".
 * Read from ci.yml as TEXT, so a step an `if:` switches off, or a `run:` that sets TMPDIR again,
 * still passes.
 */
describe("the venue-service shards' test databases", () => {
  it("live in memory, not on the runner's disk", () => {
    expectTestShardStepTmpdirInMemory(job("test-venue-service").body, "the venue-service shard");
  });
});

/**
 * A venue-service shard whose browser never starts leaves a record of each start-up step; why:
 * ci-and-gates.md, "A failed venue-service shard keeps its browser start-up record". Reads ci.yml
 * as TEXT: it never runs a shard, so it cannot tell that the channels still print anything.
 */
describe("the venue-service shards' browser start-up record", () => {
  const body = job("test-venue-service").body.filter((line) => !line.trim().startsWith("#"));
  const step = shardStep(body) ?? [];
  const record = '"$RUNNER_TEMP/shard-diagnostics/shard.log"';

  it("turns on Vitest's browser channels and Playwright's browser log for the shard", () => {
    expect(step.length, "no venue-service shard step").toBeGreaterThan(0);
    const debug = step.map((line) => /^ {10}DEBUG: "?([^"]*)"?\s*$/.exec(line)?.[1]).find(Boolean);
    expect(debug?.split(",").sort()).toEqual([
      "pw:browser",
      "vitest:browser:api",
      "vitest:browser:playwright",
      "vitest:browser:pool",
    ]);
    expect(step).toContain('          VITEST_PW_DEBUG: "1"');
  });

  it("writes the shard's whole output to the record", () => {
    expect(step.join("\n")).toContain(`2>&1 | tee ${record}`);
  });

  it("does not fail a passing shard whose log the filter leaves empty", () => {
    expect(step).toContain("          set -euo pipefail");
    expect(step.join("\n")).toMatch(
      /\| \{ grep -v --line-buffered '[^']*' \|\| \[ \$\? -eq 1 \]; \}\s*$/,
    );
  });

  it("samples the runner's memory and processes into the same folder", () => {
    const sampler = body.findIndex((line) => /^ {6}- name: Sample the runner/.test(line));
    const shard = body.findIndex((line) => /^ {6}- name: Run the .* shard\s*$/.test(line));
    expect(sampler, "no sampler step").toBeGreaterThan(-1);
    expect(sampler, "the sampler must start before the shard").toBeLessThan(shard);
    expect(body.slice(sampler, shard).join("\n")).toContain(
      '"$RUNNER_TEMP/shard-diagnostics/resources.log"',
    );
  });

  it("snapshots the runner and keeps the folder when the shard fails or is cancelled, and only then", () => {
    const named = body.findIndex((line) =>
      /^ {10}name: venue-service-diagnostics-\$\{\{\s*matrix\.shard\s*\}\}\s*$/.test(line),
    );
    expect(named, "no diagnostics artifact").toBeGreaterThan(-1);
    const start = body.findLastIndex((line, at) => at < named && /^ {6}- /.test(line));
    const upload = body.slice(start, named + 3);
    expect(upload).toContain("        if: failure() || cancelled()");
    const snapshot = body.findIndex((line) => /^ {6}- name: Snapshot the runner/.test(line));
    expect(snapshot, "no snapshot step").toBeGreaterThan(-1);
    expect(body[snapshot + 1]).toBe("        if: failure() || cancelled()");
    expect(upload.join("\n")).toContain("actions/upload-artifact@");
    expect(upload).toContain("          path: ${{ runner.temp }}/shard-diagnostics/");
  });
});

/**
 * The tests that need Litestream, versitygw or a small filesystem (`STREAM_TEST_FILES`) run in a
 * job of their own, beside the apps/server shards: between them they need two downloaded binaries
 * and a tmpfs the job mounts. Their blob joins
 * the server's coverage merge. Read from ci.yml as TEXT, so a step an `if:` switches off still
 * passes.
 */
describe("the job of the tests that need Litestream, versitygw or a small filesystem", () => {
  const stream = () => job(STREAM_JOB);
  const streamText = () => stream().body.join("\n");

  it("names test files that exist", () => {
    for (const file of STREAM_TEST_FILES) {
      expect(existsSync(join(repoRoot, "apps", "server", file)), file).toBe(true);
    }
  });

  it("runs exactly those files, unsharded, after installing both binaries", () => {
    expect(streamText()).toContain('pnpm --filter "@waitron/server" test:shard');
    const body = stream().body;
    const start = body.findIndex(
      (line) => !line.trim().startsWith("#") && /pnpm .*\btest:shard\b/.test(line),
    );
    expect(start).toBeGreaterThan(-1);
    const step = body.slice(start);
    const args = step
      .slice(0, step.findIndex((line) => !line.trimEnd().endsWith("\\")) + 1)
      .join(" ");
    for (const file of STREAM_TEST_FILES) expect(args).toContain(` ${file}`);
    expect(args.match(/\bsrc\/\S+\.test\.ts\b/g)).toHaveLength(STREAM_TEST_FILES.length);
    expect(args).not.toContain("--shard=");
    for (const installer of STREAM_BINARY_INSTALLERS) {
      const at = body.findIndex((line) => line.includes(installer));
      expect(at, installer).toBeGreaterThan(-1);
      expect(at, installer).toBeLessThan(start);
    }
  });

  it("runs them with their temporary files in memory, not on the runner's disk", () => {
    expectTestShardStepTmpdirInMemory(stream().body, "the stream tests");
  });

  it("gives loopback a 1500-byte packet size before it runs them", () => {
    const body = stream().body;
    const code = (line) => !line.trim().startsWith("#");
    const run = body.findIndex((line) => code(line) && /pnpm .*\btest:shard\b/.test(line));
    const mtu = body.findIndex(
      (line) => code(line) && /^\s*(run:\s*)?sudo ip link set dev lo mtu 1500\s*$/.test(line),
    );
    expect(mtu, "no step runs `sudo ip link set dev lo mtu 1500`").toBeGreaterThan(-1);
    expect(mtu, "loopback's packet size must be set before the tests run").toBeLessThan(run);
  });

  // Each real-disk file fills its own filesystem, so one file's fill never takes another's room.
  it.each([
    ["start", "32m"],
    ["start-again", "32m"],
    ["from-spare", "48m"],
    ["backup-room", "32m"],
    ["handover", "32m"],
    ["placement", "64m"],
    ["restore", "32m"],
    ["pay-for-items", "32m"],
  ])(
    "mounts a small filesystem at %s before it runs them, under the shared test root",
    (folder, size) => {
      const dir = `full-disk/${folder}`;
      const body = stream().body;
      const code = (line) => !line.trim().startsWith("#");
      const run = body.findIndex((line) => code(line) && /pnpm .*\btest:shard\b/.test(line));
      const mount = body.findIndex(
        (line) =>
          code(line) &&
          line.trim() === `sudo mount -t tmpfs -o size=${size} tmpfs "$RUNNER_TEMP/${dir}"`,
      );
      expect(mount, `no step mounts a ${size} tmpfs at $RUNNER_TEMP/${dir}`).toBeGreaterThan(-1);
      expect(mount, "the small filesystem must be mounted before the tests run").toBeLessThan(run);
      const at = (text) => body.findIndex((line) => code(line) && line.trim() === text);
      expect(at(`mkdir -p "$RUNNER_TEMP/${dir}"`), `no mkdir of ${dir} before its mount`).toBe(
        mount - 1,
      );
      expect(
        at(`sudo chown "$(id -u):$(id -g)" "$RUNNER_TEMP/${dir}"`),
        `no chown of ${dir} after its mount`,
      ).toBe(mount + 1);
      const stepStart = body.findLastIndex((line, at) => at < run && /^ {6}- /.test(line));
      const runKey = body.findIndex((line, at) => at > stepStart && /^ {8}run:/.test(line));
      expect(body.slice(stepStart, runKey)).toContain(
        "          WAITRON_FULL_DISK_ROOT: ${{ runner.temp }}/full-disk",
      );
    },
  );

  it("hands the binaries' installers CI's token", () => {
    const body = stream().body;
    const installer = body.findIndex((line) => line.trim() === STREAM_BINARY_INSTALLERS[0]);
    expect(installer, "no step runs the Litestream installer").toBeGreaterThan(-1);
    const stepStart = body.findLastIndex((line, at) => at < installer && /^ {6}- /.test(line));
    const runKey = body.findIndex((line, at) => at > stepStart && /^ {8}run:/.test(line));
    expect(body.slice(stepStart, runKey)).toContain("          GITHUB_TOKEN: ${{ github.token }}");
  });

  it("is the only job that installs the binaries", () => {
    for (const { id, body } of jobs.filter(({ id }) => id !== STREAM_JOB)) {
      const code = body.filter((line) => !line.trim().startsWith("#")).join("\n");
      for (const installer of STREAM_BINARY_INSTALLERS) expect(code, id).not.toContain(installer);
    }
  });

  it("takes those files out of every apps/server shard", () => {
    const step = shardStep(job("test-server").body)?.join("\n") ?? "";
    for (const file of STREAM_TEST_FILES) expect(step).toContain(`--exclude ${file}`);
  });

  it("feeds its blob to the server's coverage merge", () => {
    const merge = job("test-server-merge");
    expect(allNeedsOf(merge.body)).toContain(STREAM_JOB);
    const download = artifactDownloadBase(merge.body);
    expect(download).toBe("server-blob");
    expect(streamText()).toMatch(new RegExp(`^ {10}name: ${download}-stream\\s*$`, "m"));
    expect(streamText()).toContain("path: apps/server/.vitest-reports/blob-stream.json");
    expect(streamText()).toContain("--outputFile=.vitest-reports/blob-stream.json");
    expect(streamText()).toContain("if-no-files-found: error");
  });

  it("is gated exactly as the apps/server shards are", () => {
    expect(gatesRead(stream().body).sort()).toEqual(gatesRead(job("test-server").body).sort());
  });
});

describe("the sharded packages' scripts", () => {
  // The sharding MECHANISM lives half in each sharded package's `test:shard` / `test:merge` scripts,
  // which ci.yml only NAMES. Two drifts there are SILENT, and nothing but these cases catches them:
  // a `test:shard` without `--coverage` writes a blob with no coverage map, which the merge passes
  // vacuously; a `test:merge` without `--coverage` checks no thresholds and passes green.
  const scripts = scriptsByPackage();
  const shardedPackages = [...new Set(shardedJobs.map((shard) => shard.pkg))];

  it("were found", () => {
    expect(shardedPackages.length).toBeGreaterThan(0);
  });

  it("each declare a test:shard that collects coverage into a blob with thresholds suppressed", () => {
    for (const pkg of shardedPackages) {
      const shard = scripts.get(pkg)?.["test:shard"];
      expect(shard, `${pkg} has no test:shard script`).toBeDefined();
      expect(shard).toContain("--coverage");
      expect(shard).toContain("--reporter=blob");
      expect(shard, `${pkg} must print failures even when the coverage merge is skipped`).toContain(
        "--reporter=default",
      );
      for (const metric of ["statements", "lines", "functions", "branches"]) {
        expect(shard, `${pkg} test:shard must zero the ${metric} threshold`).toContain(
          `--coverage.thresholds.${metric}=0`,
        );
      }
    }
  });

  it("each declare a test:merge that enforces coverage on the merged blobs", () => {
    for (const pkg of shardedPackages) {
      const merge = scripts.get(pkg)?.["test:merge"];
      expect(merge, `${pkg} has no test:merge script`).toBeDefined();
      expect(merge).toContain("--merge-reports");
      expect(merge, `${pkg} test:merge must pass --coverage or the gate checks nothing`).toContain(
        "--coverage",
      );
    }
  });

  it("share one test:shard across every sharded package", () => {
    // They are hand-copied across packages.
    expect(new Set(shardedPackages.map((pkg) => scripts.get(pkg)?.["test:shard"])).size).toBe(1);
  });

  it("merge a browser-mode package's blobs through the shard coverage merge, and the rest through plain v8", () => {
    // A browser package's plain merge reads coverage LOWER than an unsharded run: see
    // scripts/vitest-shard-coverage-merge.mjs.
    const plain = "vitest --merge-reports .vitest-reports --coverage";
    const browser = `${plain} --coverage.provider=custom --coverage.customProviderModule=../../scripts/vitest-shard-coverage-merge.mjs`;
    const browserMode = new Set(browserPackages());
    const expected = new Map(
      shardedPackages.map((pkg) => [pkg, browserMode.has(pkg) ? browser : plain]),
    );

    expect(new Map(shardedPackages.map((pkg) => [pkg, scripts.get(pkg)?.["test:merge"]]))).toEqual(
      expected,
    );
    expect([...expected.values()]).toContain(browser);
    expect([...expected.values()]).toContain(plain);
  });
});

/**
 * A workflow step must not capture the SERVER bundle's output in a `$(…)`: the bundle SERVES, so a
 * capture never returns and the step runs until the job's own limit kills it.
 *
 * It reads the workflow as TEXT, so it sees a `node …server.js` written literally and nothing
 * reached through a variable or a script.
 *
 * The credentials CLI is deliberately outside it: `packages/identity/dist/credentials-bin.js` refuses and
 * exits when `WAITRON_VENUE_DIR` is unset, so a capture of THAT one returns.
 */
describe("the server bundle's smoke steps", () => {
  const serverBundle = /node\s+\S*(?:server\.js|node-entry\.js)/;

  it("never capture a bundle that serves, because the capture would never return", () => {
    const captured = lines.filter(
      (line) => serverBundle.test(line) && /=\s*\$\(/.test(line) && !line.trim().startsWith("#"),
    );
    expect(
      captured,
      "a $(…) around the server bundle waits for a process that serves until it is killed; " +
        "background it, poll its log for server.listening, then kill it",
    ).toEqual([]);
  });

  it("bound every run of the bundle with a timeout", () => {
    const runs = lines.filter(
      (line) => serverBundle.test(line) && !line.trim().startsWith("#") && !/grep|echo/.test(line),
    );
    expect(runs.length, "expected the two bundle smoke steps to still be here").toBeGreaterThan(0);
    for (const line of runs) {
      expect(line, `this run of the bundle has no timeout: ${line.trim()}`).toMatch(/\btimeout\s/);
    }
  });
});

/** The ids of one workflow's jobs that run with the repository's default token permissions. */
function jobsWithoutPermissions(text) {
  const workflowLines = text.split("\n");
  if (workflowLines.some((line) => /^permissions:/.test(line))) return [];
  const jobsKey = workflowLines.indexOf("jobs:");
  if (jobsKey === -1) throw new Error("workflow has no top-level `jobs:` key");
  const uncovered = [];
  let current;
  for (const line of workflowLines.slice(jobsKey + 1)) {
    const id = /^ {2}([^\s#][^:]*):/.exec(line)?.[1];
    if (id !== undefined) {
      if (current !== undefined && !current.covered) uncovered.push(current.id);
      current = { id, covered: false };
    } else if (current !== undefined && /^ {4}permissions:/.test(line)) {
      current.covered = true;
    }
  }
  if (current === undefined) throw new Error("workflow has no jobs under `jobs:`");
  if (!current.covered) uncovered.push(current.id);
  return uncovered;
}

/** The ids of one workflow's jobs that run without a positive whole-number `timeout-minutes`. */
function jobsWithoutTimeout(text) {
  const workflowLines = text.split("\n");
  const jobsKey = workflowLines.indexOf("jobs:");
  if (jobsKey === -1) throw new Error("workflow has no top-level `jobs:` key");
  const unbounded = [];
  let current;
  const close = () => {
    if (current !== undefined && !current.bounded && !current.callsWorkflow)
      unbounded.push(current.id);
  };
  for (const line of workflowLines.slice(jobsKey + 1)) {
    const id = /^ {2}([^\s#][^:]*):/.exec(line)?.[1];
    if (id !== undefined) {
      close();
      current = { id, bounded: false, callsWorkflow: false };
    } else if (current !== undefined) {
      if (/^ {4}timeout-minutes: [1-9]\d*\s*(#.*)?$/.test(line)) current.bounded = true;
      if (/^ {4}uses:/.test(line)) current.callsWorkflow = true;
    }
  }
  if (current === undefined) throw new Error("workflow has no jobs under `jobs:`");
  close();
  return unbounded;
}

/**
 * A one-line YAML value with its quotes taken off: `'…'` with `''` read as `'`, and `"…"` with `\n`
 * and `\t` decoded and any other backslash dropped before the character it escapes. Any other
 * value, a quoted one left open on its line included, comes back as it is.
 */
function unquoted(value) {
  const single = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(value);
  if (single !== null) return single[1].replaceAll("''", "'");
  const double = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(value);
  if (double === null) return value;
  return double[1].replace(/\\(.)/g, (_, char) => ({ n: "\n", t: "\t" })[char] ?? char);
}

/**
 * Each step under a `steps:` key, with its `name:`, its `timeout-minutes:` value as written, and the
 * first line, unquoted, or `|`/`>` block of its `run:`, shell comments cut. Also its `id:`, `uses:`,
 * `if:` and `continue-on-error:` values, unquoted (`undefined` when absent), and its `env:` and
 * `with:` blocks as objects of the unquoted `key: value` lines one indent deeper (`{}` when absent).
 */
function workflowSteps(text) {
  const workflowLines = text.split("\n");
  const indentOf = (line) => line.search(/\S/);
  const isContent = (line) => line.trim() !== "" && !/^\s*#/.test(line);
  const steps = [];
  workflowLines.forEach((line, index) => {
    if (!/^\s*steps:\s*(#.*)?$/.test(line)) return;
    const first = workflowLines.slice(index + 1).find(isContent);
    if (first === undefined || !/^\s*- /.test(first)) return;
    const dash = indentOf(first);
    let step;
    let blockIndent;
    for (let at = index + 1; at < workflowLines.length; at += 1) {
      const current = workflowLines[at];
      if (blockIndent !== undefined) {
        if (!isContent(current) || indentOf(current) > blockIndent) {
          step.run.push(current);
          continue;
        }
        blockIndent = undefined;
      }
      if (!isContent(current)) continue;
      const indent = indentOf(current);
      if (indent < dash || (indent === dash && !/^\s*- /.test(current))) break;
      if (indent === dash) {
        const keyIndent = dash + 1 + current.slice(dash + 1).search(/\S/);
        step = { line: at + 1, name: undefined, run: [], keyIndent, env: {}, with: {} };
        steps.push(step);
      } else if (indent !== step.keyIndent) {
        if (step.mapping === undefined) continue;
        step.mapping.indent ??= indent;
        if (indent !== step.mapping.indent) continue;
        const [, mapKey, mapValue] = /^([\w.-]+):\s*(.*)$/.exec(current.trim()) ?? [];
        if (mapKey !== undefined) step[step.mapping.key][mapKey] = unquoted(mapValue.trim());
        continue;
      }
      step.mapping = undefined;
      const [, key, value] = /^([\w-]+):\s*(.*)$/.exec(current.slice(step.keyIndent)) ?? [];
      if (key === "name") step.name = value.trim();
      if (key === "timeout-minutes") step.timeoutMinutes = value.trim();
      if (key === "id") step.id = unquoted(value.trim());
      if (key === "uses") step.uses = unquoted(value.trim());
      if (key === "if") step.if = unquoted(value.trim());
      if (key === "continue-on-error") step.continueOnError = unquoted(value.trim());
      if ((key === "env" || key === "with") && /^(#.*)?$/.test(value.trim()))
        step.mapping = { key, indent: undefined };
      if (key !== "run") continue;
      if (/^[|>][-+\d]*\s*(#.*)?$/.test(value)) blockIndent = step.keyIndent;
      else step.run.push(unquoted(value));
    }
  });
  return steps.map(({ line, name, run, timeoutMinutes, ...settings }) => ({
    step: name ?? `the step at line ${line}`,
    timeoutMinutes,
    id: settings.id,
    uses: settings.uses,
    if: settings.if,
    continueOnError: settings.continueOnError,
    env: settings.env,
    with: settings.with,
    command: run
      .filter((runLine) => !/^\s*#/.test(runLine))
      .map((runLine) => runLine.replace(/\s#.*$/, ""))
      .join("\n"),
  }));
}

/** An `apt` or `apt-get` command running `word`, options before it included. */
const apt = (word, flags = "") =>
  new RegExp(`\\bapt(?:-get)?(?:\\s+(?:-[oc]\\s+\\S+|-\\S+))*\\s+${word}\\b`, flags);

/** The steps whose `run:` command installs with apt, and whether it updates the package list first. */
function aptInstallSteps(text) {
  return workflowSteps(text).flatMap(({ step, command }) => {
    const install = apt("install").exec(command);
    if (install === null) return [];
    return [{ step, updatesFirst: apt("update").test(command.slice(0, install.index)) }];
  });
}

/**
 * Every `apt update`, `apt install`, `apt-get update` or `apt-get install` in a step's `run:`
 * command, and whether it is bounded: run under `timeout <n>` on its own line (`sudo` allowed
 * before `timeout` and between it and the apt word) and carrying both
 * `-o Acquire::http::Timeout=<n>` and `-o Acquire::https::Timeout=<n>` before the word.
 */
function aptWaits(text) {
  const aptWait = apt("(?:update|install)", "g");
  const outerLimit = /(?:^|[\s;&|(!])(?:sudo\s+)?timeout\s+\d+\s+(?:sudo\s+)?$/;
  return workflowSteps(text).flatMap(({ step, command }) =>
    command.split("\n").flatMap((line) =>
      [...line.matchAll(aptWait)].map((found) => ({
        step,
        command: found[0],
        bounded:
          outerLimit.test(line.slice(0, found.index)) &&
          /-o\s+Acquire::http::Timeout=\d+\b/.test(found[0]) &&
          /-o\s+Acquire::https::Timeout=\d+\b/.test(found[0]),
      })),
    ),
  );
}

/**
 * Every Playwright `--with-deps` or `install-deps` in a step's `run:` command and whether it
 * runs under a deadline on the same line. The resolved GNU timeout must send KILL from inside
 * sudo. For plain timeouts the guard accepts `if`, `!` and `sudo` prefixes. Shell command
 * separators start a new command. The guard reads text and never checks process groups.
 */
function withDepsWaits(text) {
  const limited = /^\s*(?:if\s+|!\s*)?(?:sudo\s+)?(?:gnu)?timeout\s+\d+\s/;
  const rootLimited =
    /^\s*(?:if\s+|!\s*)?sudo -n APT_CONFIG="\$apt_config" "\$gnu_timeout" -s KILL [1-9]\d*\s/;
  return workflowSteps(text).flatMap(({ step, command }) =>
    command.split("\n").flatMap((line) =>
      [...line.matchAll(/--with-deps\b|\binstall-deps\b/g)].map((found) => {
        const command = line
          .slice(0, found.index)
          .split(/;|&&|\|\||\||(?<![<>&])&(?![&>])|\(/)
          .at(-1);
        const deadline = found[0] === "install-deps" ? rootLimited : limited;
        return { step, bounded: deadline.test(command) };
      }),
    ),
  );
}

const workflowsDir = join(repoRoot, ".github", "workflows");
const workflowFiles = readdirSync(workflowsDir)
  .filter((name) => /\.ya?ml$/.test(name))
  .sort();

function workflowTexts(name) {
  const text = readFileSync(join(workflowsDir, name), "utf8");
  if (name !== "mutation-shard.yml") return [text];
  const callers = mutationCallers(readFileSync(join(workflowsDir, "mutation.yml"), "utf8"));
  expect(callers.length).toBeGreaterThan(0);
  return callers.map(({ minutes }) => text.replaceAll("${{ inputs.minutes }}", String(minutes)));
}

/** A workflow file parsed as YAML; anything without an `on` throws, naming the file. */
function workflowOf(name, text) {
  let workflow;
  try {
    workflow = parse(text);
  } catch (error) {
    throw new Error(`${name}: ${error.message}`, { cause: error });
  }
  if (typeof workflow !== "object" || workflow === null || !("on" in workflow)) {
    throw new Error(`${name} has no \`on:\``);
  }
  return workflow;
}

function pushTriggered(name, text) {
  const { on } = workflowOf(name, text);
  if (Array.isArray(on)) return on.includes("push");
  return on === "push" || (typeof on === "object" && on !== null && Object.hasOwn(on, "push"));
}

/**
 * Fixed groups allowed on push because `queue: max` lets pending runs wait in turn rather than a
 * newer one cancelling the one waiting. Receipt: `docs/developers/ci-and-gates.md`, "Automatic
 * private package releases".
 */
const QUEUED_PUSH_GROUPS = ["publish-ui.yml"];

/** ci.yml's per-push group, whole: whitespace inside `${{ }}` aside, nothing else passes. */
const PER_PUSH_GROUP =
  /^\$\{\{\s*github\.workflow\s*\}\}-\$\{\{\s*github\.event_name\s*!=\s*'pull_request'\s*&&\s*github\.run_id\s*\|\|\s*github\.ref\s*\}\}$/;

/** Why a push workflow's top-level group fails the guard, or null when it passes. */
function pushGroupProblem(name, text) {
  const { concurrency: block } = workflowOf(name, text);
  if (block === undefined) return null;
  const {
    group,
    queue,
    "cancel-in-progress": cancel,
  } = typeof block === "string" ? { group: block } : (block ?? {});
  if (QUEUED_PUSH_GROUPS.includes(name)) {
    return String(queue) === "max" && String(cancel) === "false"
      ? null
      : `${name} is allowed a fixed group only with \`queue: max\` and \`cancel-in-progress: false\``;
  }
  return PER_PUSH_GROUP.test(String(group))
    ? null
    : `${name}'s group ${group} is not ci.yml's per-push expression, the only per-push group this guard accepts`;
}

describe("the push workflows' concurrency groups", () => {
  const PER_PUSH =
    "${{ github.workflow }}-${{ github.event_name != 'pull_request' && github.run_id || github.ref }}";
  const withGroup = (group) => `on: push\nconcurrency:\n  group: ${group}\n`;

  it("gives every push its own group in every push-triggered workflow", () => {
    const read = (name) => readFileSync(join(workflowsDir, name), "utf8");
    const pushed = workflowFiles.filter((name) => pushTriggered(name, read(name)));
    expect(pushed).toEqual(expect.arrayContaining(["ci.yml", ...QUEUED_PUSH_GROUPS]));
    expect(pushed.map((name) => pushGroupProblem(name, read(name))).filter(Boolean)).toEqual([]);
  });

  it("reports a group by ref, passes no group, and refuses a run-id-only group", () => {
    expect(pushGroupProblem("x.yml", withGroup("${{ github.ref }}"))).toMatch(/x\.yml/);
    expect(pushGroupProblem("x.yml", "on: push\njobs: {}\n")).toBeNull();
    expect(pushGroupProblem("x.yml", `on: push\nconcurrency: "${PER_PUSH}"\n`)).toBeNull();
    expect(pushGroupProblem("x.yml", withGroup("${{ github.run_id }}"))).toMatch(
      /x\.yml.*not ci\.yml's per-push expression/,
    );
  });

  it("refuses a fixed group with the expression only in a comment or behind `true ||`", () => {
    expect(pushGroupProblem("x.yml", withGroup(`fixed # ${PER_PUSH}`))).toMatch(/x\.yml/);
    const alwaysTrue = PER_PUSH.replace("${{ github.event_name", "${{ true || github.event_name");
    expect(pushGroupProblem("x.yml", withGroup(alwaysTrue))).toMatch(/x\.yml/);
  });

  it("reads quoted keys, flow-style documents and lists, and throws on a repeated key", () => {
    const quoted = '"on":\n  "push":\n"concurrency":\n  group: fixed\n';
    const flow = '  {"on": "push", "concurrency": {"group": "fixed"}}\n';
    const list = "on: [pull_request, push]\nconcurrency: fixed\n";
    for (const text of [quoted, flow, list]) {
      expect(pushTriggered("x.yml", text)).toBe(true);
      expect(pushGroupProblem("x.yml", text)).toMatch(/x\.yml/);
    }
    const repeated = `${withGroup(PER_PUSH)}concurrency:\n  group: fixed\n`;
    expect(() => pushGroupProblem("x.yml", repeated)).toThrow(/x\.yml.*unique/);
    expect(() => pushTriggered("x.yml", "jobs: {}\n")).toThrow(/x\.yml/);
  });

  it("does not take a nested input named push, or a comment, as a push trigger", () => {
    const input = "on:\n  workflow_dispatch:\n    inputs:\n      push:\n        type: boolean\n";
    expect(pushTriggered("x.yml", input)).toBe(false);
    expect(pushTriggered("x.yml", "on: workflow_dispatch # push\n")).toBe(false);
  });

  it("allows publish-ui.yml's fixed group only with `queue: max` and no cancellation", () => {
    const fixed = (extra) => `on: push\nconcurrency:\n  group: ui\n${extra}`;
    const queued = fixed("  queue: max\n  cancel-in-progress: false\n");
    expect(pushGroupProblem("publish-ui.yml", queued)).toBeNull();
    expect(pushGroupProblem("publish-ui.yml", fixed("  cancel-in-progress: false\n"))).toMatch(
      /publish-ui\.yml/,
    );
    expect(
      pushGroupProblem("publish-ui.yml", fixed("  queue: max\n  cancel-in-progress: true\n")),
    ).toMatch(/publish-ui\.yml/);
    expect(pushGroupProblem("other.yml", queued)).toMatch(/other\.yml/);
  });
});

describe("the workflow step reader", () => {
  it("reads a step's id, condition, action, settings, environment and inputs", () => {
    const text =
      "on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n" +
      "      - id: checkout\n" +
      "        name: Check out\n" +
      '        uses: "actions/checkout@v7"\n' +
      "        if: steps.x.outcome == 'failure'\n" +
      "        timeout-minutes: 2\n" +
      "        continue-on-error: true\n" +
      "        env:\n" +
      "          # a comment\n" +
      "          GIT_HTTP_LOW_SPEED_LIMIT: 1000\n" +
      "\n" +
      "          GIT_HTTP_LOW_SPEED_TIME: '20'\n" +
      "        with:\n" +
      "          fetch-depth: 0\n" +
      "      - name: plain\n" +
      "        run: echo hi\n";
    expect(workflowSteps(text)).toEqual([
      {
        step: "Check out",
        timeoutMinutes: "2",
        command: "",
        id: "checkout",
        uses: "actions/checkout@v7",
        if: "steps.x.outcome == 'failure'",
        continueOnError: "true",
        env: { GIT_HTTP_LOW_SPEED_LIMIT: "1000", GIT_HTTP_LOW_SPEED_TIME: "20" },
        with: { "fetch-depth": "0" },
      },
      {
        step: "plain",
        timeoutMinutes: undefined,
        command: "echo hi",
        id: undefined,
        uses: undefined,
        if: undefined,
        continueOnError: undefined,
        env: {},
        with: {},
      },
    ]);
  });
});

/**
 * Every job runs under a `permissions:` block of its own or its workflow's, never the repository's
 * default token permissions. It reads each workflow as TEXT, by indent: a job is any two-space key
 * after the `jobs:` line, and only a `permissions:` key at four-space indent covers it. So a job
 * written in flow style on one line is reported even when it names permissions, and any top-level
 * `permissions:` value, `write-all` included, counts as covering every job.
 */
describe("the workflows' token permissions", () => {
  it("reads a top-level block as covering every job, and a job's own block as covering it", () => {
    const shape = (top) =>
      `name: x\n${top}on: push\njobs:\n  a:\n    permissions:\n      contents: read\n    runs-on: x\n  b:\n    runs-on: x\n    steps:\n      - run: echo permissions:\n`;
    expect(jobsWithoutPermissions(shape(""))).toEqual(["b"]);
    expect(jobsWithoutPermissions(shape("permissions:\n  contents: read\n"))).toEqual([]);
  });

  it.each([
    ["  b: # comment", "b"],
    ['  "b":', '"b"'],
    ["  b: {runs-on: x}", "b"],
    ["  b: *j", "b"],
  ])("reads %j after a covered job as a job of its own", (jobLine, id) => {
    const covered = "  a:\n    permissions:\n      contents: read\n    runs-on: x\n";
    const text = `on: push\njobs:\n${covered}${jobLine}\n    runs-on: x\n`;
    expect(jobsWithoutPermissions(text)).toEqual([id]);
  });

  it("reads a first job whose line carries a comment", () => {
    const text =
      "on: push\njobs:\n  b: # comment\n    runs-on: x\n  a:\n    permissions:\n      contents: read\n";
    expect(jobsWithoutPermissions(text)).toEqual(["b"]);
  });

  it("reports a one-line flow-style job even when it names permissions", () => {
    const text = "on: push\njobs:\n  b: {permissions: {contents: read}, runs-on: x}\n";
    expect(jobsWithoutPermissions(text)).toEqual(["b"]);
  });

  it("were found", () => {
    expect(workflowFiles).toContain("ci.yml");
  });

  it("never leave a job on the repository's default token permissions", () => {
    const uncovered = workflowFiles.flatMap((name) =>
      jobsWithoutPermissions(readFileSync(join(workflowsDir, name), "utf8")).map(
        (job) => `${name}: ${job}`,
      ),
    );
    expect(
      uncovered,
      "give the workflow a top-level `permissions:` block (contents: read), or the job its own",
    ).toEqual([]);
  });
});

/**
 * Every job carries its own `timeout-minutes`; without one GitHub cancels it only after 360 minutes
 * (github/docs workflow-syntax.md, `jobs.<job_id>.timeout-minutes`: "Default: 360"). A job that
 * calls a reusable workflow is exempt: `timeout-minutes` is not among the keywords
 * reusing-workflow-configurations.md (main 7b807926d, read 2026-10-08) allows in "the job
 * containing the call"; a called workflow in this repository's .github/workflows/ is read here like
 * any other, and one in another repository is not read at all.
 * Weaker than its name: it reads TEXT by indent, so a flow-style job, or a `timeout-minutes`
 * written as an unsupported expression, is reported as unbounded. The local mutation workflow
 * is checked for each caller’s literal minutes; this does not judge whether a limit is sensible.
 */
describe("the workflows' job time limits", () => {
  const workflow = (jobs) => `on: push\njobs:\n${jobs}`;

  it("passes a job with a limit and reports one without", () => {
    expect(jobsWithoutTimeout(workflow("  a:\n    runs-on: x\n    timeout-minutes: 5\n"))).toEqual(
      [],
    );
    expect(jobsWithoutTimeout(workflow("  a:\n    runs-on: x\n    steps: []\n"))).toEqual(["a"]);
  });

  it("does not count a step's own limit as the job's", () => {
    const text = workflow(
      "  a:\n    runs-on: x\n    steps:\n      - run: echo\n        timeout-minutes: 5\n",
    );
    expect(jobsWithoutTimeout(text)).toEqual(["a"]);
  });

  it("reports a one-line flow-style job even when it names a limit", () => {
    expect(jobsWithoutTimeout(workflow("  a: {runs-on: x, timeout-minutes: 5}\n"))).toEqual(["a"]);
  });

  it("passes a limit when its line and the job's line carry a comment", () => {
    expect(
      jobsWithoutTimeout(workflow("  a: # note\n    runs-on: x\n    timeout-minutes: 5 # why\n")),
    ).toEqual([]);
  });

  it("passes a job that calls a reusable workflow", () => {
    const text = workflow("  a:\n    uses: ./.github/workflows/other.yml\n    secrets: inherit\n");
    expect(jobsWithoutTimeout(text)).toEqual([]);
  });

  it.each([["0"], ["2.5"], ["${{ inputs.minutes }}"], ["-5"]])("reports a limit of %j", (value) => {
    const text = workflow(`  a:\n    runs-on: x\n    timeout-minutes: ${value}\n`);
    expect(jobsWithoutTimeout(text)).toEqual(["a"]);
  });

  it("give every job a time limit", () => {
    const unbounded = workflowFiles.flatMap((name) => {
      return workflowTexts(name).flatMap((candidate) =>
        jobsWithoutTimeout(candidate).map((job) => `${name}: ${job}`),
      );
    });
    expect(
      unbounded,
      "give each job `timeout-minutes:` at four-space indent, set from its measured durations",
    ).toEqual([]);
  });
});

/**
 * A step that runs `apt install` or `apt-get install` runs `apt update` or `apt-get update` earlier
 * in its own `run:` command: the runner's baked-in package list can name a file the archive no
 * longer serves. It reads each workflow as TEXT, by indent: a step is a `- ` item under a `steps:`
 * key, its command is the first line of its own `run:` value, unquoted, or the indented block
 * under a `run: |` or `run: >`, and a shell comment is cut from a full-line `#` or a
 * whitespace-led ` #` to the end of the line, inside quotes too. An install it does not read
 * passes, among them one after a quoted ` #` on its line, on the second line of a `run:` value that
 * is neither `|` nor `>`, after an option whose value is a separate word (`-t noble-backports`), in
 * a step written in flow style (`- {run: …}`), in a composite or Docker action, in a script the
 * step calls, in a command built from a variable, and in one a tool runs itself
 * (`playwright install --with-deps`).
 * Any `apt update` or `apt-get update` text before the install counts, whether or not it runs.
 */
describe("the workflows' apt installs", () => {
  const workflow = (steps) => `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`;

  it("reports an install with no update before it", () => {
    const text = workflow(
      "      - name: deps\n        run: |\n          sudo apt-get install -y bluez\n",
    );
    expect(aptInstallSteps(text)).toEqual([{ step: "deps", updatesFirst: false }]);
  });

  it("does not count an update in an earlier step", () => {
    const text = workflow(
      "      - name: refresh\n        run: |\n          sudo apt-get update\n" +
        "      - name: deps\n        run: sudo apt-get install -y bluez\n",
    );
    expect(aptInstallSteps(text)).toEqual([{ step: "deps", updatesFirst: false }]);
  });

  it.each([
    [
      "a later line",
      "run: |\n          sudo apt-get install -y bluez\n          sudo apt-get update",
    ],
    ["later on the same line", "run: sudo apt-get install -y bluez && sudo apt-get update"],
  ])("does not count an update on %s than the install", (_where, run) => {
    const text = workflow(`      - name: deps\n        ${run}\n`);
    expect(aptInstallSteps(text)).toEqual([{ step: "deps", updatesFirst: false }]);
  });

  it.each([
    [
      "the step's name",
      "- name: apt-get update\n        run: sudo apt-get install -y bluez",
      "apt-get update",
    ],
    [
      "an env value",
      "- name: deps\n        env:\n          NOTE: apt-get update\n        run: sudo apt-get install -y bluez",
      "deps",
    ],
    [
      "a with value",
      "- name: deps\n        with:\n          note: apt-get update\n        run: sudo apt-get install -y bluez",
      "deps",
    ],
    [
      "a trailing shell comment",
      "- name: deps\n        run: |\n          echo noop # apt-get update\n          sudo apt-get install -y bluez",
      "deps",
    ],
  ])("does not count an update named in %s", (_where, step, name) => {
    expect(aptInstallSteps(workflow(`      ${step}\n`))).toEqual([
      { step: name, updatesFirst: false },
    ]);
  });

  it.each([
    [
      "a one-line step",
      "      - run: sudo apt-get update && sudo apt-get install -y bluez\n",
      "the step at line 6",
    ],
    [
      "an inline run",
      "      - name: deps\n        run: sudo apt-get update && sudo apt-get install -y bluez\n",
      "deps",
    ],
    [
      "one line of a block",
      "      - name: deps\n        run: |\n          sudo apt-get update && sudo apt-get install -y bluez\n",
      "deps",
    ],
    [
      "a folded block",
      "      - name: deps\n        run: >\n          sudo apt-get update &&\n          sudo apt-get install -y bluez\n",
      "deps",
    ],
    [
      "an option before the word",
      "      - name: deps\n        run: |\n          sudo apt-get -qq update\n          sudo apt-get -qq install -y bluez\n",
      "deps",
    ],
    [
      "plain apt",
      "      - name: deps\n        run: sudo apt update && sudo apt install -y bluez\n",
      "deps",
    ],
  ])("passes an update before the install in %s", (_shape, steps, name) => {
    expect(aptInstallSteps(workflow(steps))).toEqual([{ step: name, updatesFirst: true }]);
  });

  it.each([
    ["apt-get -y install bluez"],
    ["apt-get -o Acquire::Retries=3 install -y bluez"],
    ["apt -y install bluez"],
  ])("reports %j with no update", (command) => {
    const text = workflow(`      - name: deps\n        run: sudo ${command}\n`);
    expect(aptInstallSteps(text)).toEqual([{ step: "deps", updatesFirst: false }]);
  });

  it.each([
    [
      "a commented-out line",
      "run: |\n          # sudo apt-get install -y bluez\n          echo ok",
    ],
    ["a trailing shell comment", "run: echo ok # sudo apt-get install -y bluez"],
    [
      "a with value",
      "uses: some/action@v1\n        with:\n          script: sudo apt-get install -y bluez",
    ],
  ])("ignores an install in %s", (_where, body) => {
    expect(aptInstallSteps(workflow(`      - name: deps\n        ${body}\n`))).toEqual([]);
  });

  it("refresh apt's package list in the same step before every apt install", () => {
    const steps = workflowFiles.flatMap((name) =>
      aptInstallSteps(readFileSync(join(workflowsDir, name), "utf8")).map((found) => ({
        ...found,
        name,
      })),
    );
    expect(steps.length, "expected image-smoke's apt install to still be here").toBeGreaterThan(0);
    expect(
      steps.filter((found) => !found.updatesFirst).map((found) => `${found.name}: ${found.step}`),
      "run `sudo apt-get update` earlier in the same step's `run:` than its `apt-get install`: " +
        "the runner's baked-in package list can name a file the archive no longer serves",
    ).toEqual([]);
  });
});

/**
 * Every apt update or install in a step runs under an outer `timeout <n>` on its own line and
 * carries apt's own `Acquire::http::Timeout` and `Acquire::https::Timeout`: apt's read timeout did
 * not end a wait on a mirror sending a byte every 5 s, and the outer limit did (receipt:
 * docs/developers/ci-and-gates.md, "Every apt wait is bounded"). It reads each workflow as TEXT
 * through the same step reader as the case above, so it misses every install that case lists as
 * passing. It reads line by line, so a `timeout` at the end of a `\`-continued line is reported as
 * unbounded. It does not check that the step retries, nor judge the numbers.
 */
describe("the workflows' apt waits", () => {
  const workflow = (steps) => `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`;
  const options = "-o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30";
  const unbounded = (text) =>
    aptWaits(text)
      .filter((found) => !found.bounded)
      .map((found) => found.command);

  it.each([
    ["sudo timeout 60 apt-get"],
    ["timeout 60 apt-get"],
    ["timeout 60 sudo apt-get"],
    ["if sudo timeout 60 apt-get"],
  ])("passes %j with both options", (prefix) => {
    const text = workflow(`      - name: deps\n        run: ${prefix} ${options} update\n`);
    expect(aptWaits(text)).toEqual([
      { step: "deps", command: `apt-get ${options} update`, bounded: true },
    ]);
  });

  it.each([[`"timeout 60 apt-get ${options} update"`], [`'timeout 60 apt-get ${options} update'`]])(
    "passes the quoted run: value %j",
    (run) => {
      const text = workflow(`      - name: deps\n        run: ${run}\n`);
      expect(aptWaits(text)).toEqual([
        { step: "deps", command: `apt-get ${options} update`, bounded: true },
      ]);
    },
  );

  it("reports an apt command with no outer limit", () => {
    const text = workflow(
      `      - name: deps\n        run: sudo apt-get ${options} install -y bluez\n`,
    );
    expect(unbounded(text)).toEqual([`apt-get ${options} install`]);
  });

  it.each([
    ["the http", "-o Acquire::https::Timeout=30"],
    ["the https", "-o Acquire::http::Timeout=30"],
  ])("reports an apt command without %s read timeout", (_missing, kept) => {
    const text = workflow(
      `      - name: deps\n        run: sudo timeout 60 apt-get ${kept} update\n`,
    );
    expect(unbounded(text)).toEqual([`apt-get ${kept} update`]);
  });

  it("does not count a timeout on an earlier line", () => {
    const text = workflow(
      `      - name: deps\n        run: |\n          sudo timeout 60 true\n          sudo apt-get ${options} update\n`,
    );
    expect(unbounded(text)).toEqual([`apt-get ${options} update`]);
  });

  it("does not count a timeout that bounds a different command on the same line", () => {
    const text = workflow(
      `      - name: deps\n        run: timeout 60 true && sudo apt-get ${options} update\n`,
    );
    expect(unbounded(text)).toEqual([`apt-get ${options} update`]);
  });

  it("counts an update with no install, and each command on its own", () => {
    const text = workflow(
      "      - name: refresh\n        run: sudo apt-get update\n" +
        `      - name: deps\n        run: |\n          sudo timeout 60 apt-get ${options} update &&\n` +
        "            sudo apt install -y bluez\n",
    );
    expect(aptWaits(text)).toEqual([
      { step: "refresh", command: "apt-get update", bounded: false },
      { step: "deps", command: `apt-get ${options} update`, bounded: true },
      { step: "deps", command: "apt install", bounded: false },
    ]);
  });

  it("bound every apt update and install with an outer timeout and apt's own read timeouts", () => {
    const found = workflowFiles.flatMap((name) =>
      aptWaits(readFileSync(join(workflowsDir, name), "utf8")).map((wait) => ({ ...wait, name })),
    );
    expect(found.length, "expected image-smoke's apt commands to still be here").toBeGreaterThan(0);
    expect(
      found
        .filter((wait) => !wait.bounded)
        .map((wait) => `${wait.name}: ${wait.step}: ${wait.command}`),
      "run each apt-get as `sudo timeout <seconds> apt-get -o Acquire::http::Timeout=<n> " +
        "-o Acquire::https::Timeout=<n> …` inside a retry loop: apt's own read timeout did not " +
        "end a wait on a mirror sending a byte every 5 s",
    ).toEqual([]);
  });
});

/**
 * `playwright install --with-deps` runs apt-get where no `-o` option or guard above reaches it, so
 * it takes the same outer limit. Reads TEXT through the same step reader, line by line, and does
 * not check that the step retries or judge the number.
 */
describe("the workflows' Playwright dependency waits", () => {
  const workflow = (run) =>
    `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n      - name: browsers\n        run: ${run}\n`;

  it.each([
    ["timeout 600 pnpm exec playwright install --with-deps chromium", true],
    ["if sudo timeout 600 npx playwright install --with-deps chromium; then :; fi", true],
    ["pnpm exec playwright install --with-deps chromium", false],
    ["pnpm exec playwright install-deps webkit", false],
    ['sudo timeout 90 "$node" "$playwright_cli" install-deps webkit', false],
    ['sudo -n "$node" "$cli" install-deps webkit', false],
    ['"$gnu_timeout" -s KILL 90 "$node" "$playwright_cli" install-deps webkit', false],
    [
      'if sudo -n APT_CONFIG="$apt_config" "$gnu_timeout" -k 5 90 "$node" "$playwright_cli" install-deps webkit; then :; fi',
      false,
    ],
    [
      'if sudo -n APT_CONFIG="$apt_config" "$gnu_timeout" -s KILL 90 "$node" "$playwright_cli" install-deps webkit; then :; fi',
      true,
    ],
    ["timeout 60 true && pnpm exec playwright install --with-deps chromium", false],
    ["timeout 60 true & pnpm exec playwright install --with-deps chromium", false],
    ["timeout 600 pnpm exec playwright install 2>&1 --with-deps chromium", true],
    ['"timeout 600 pnpm exec playwright install --with-deps chromium"', true],
    ["'timeout 600 pnpm exec playwright install --with-deps chromium'", true],
    ['"pnpm exec playwright install --with-deps chromium"', false],
    ['"echo \\"x\\"\\ntimeout 600 pnpm exec playwright install --with-deps chromium"', true],
    [
      "|\n          timeout 600 true\n          pnpm exec playwright install --with-deps chromium",
      false,
    ],
  ])("reads %j as bounded: %s", (run, bounded) => {
    expect(withDepsWaits(workflow(run))).toEqual([{ step: "browsers", bounded }]);
  });

  it("finds no Playwright dependency install without an outer timeout", () => {
    const steps = workflowFiles.flatMap((name) =>
      workflowSteps(readFileSync(join(workflowsDir, name), "utf8")).map((step) => ({
        ...step,
        name,
      })),
    );
    expect(
      steps.some((step) => /playwright install/.test(step.command)),
      "expected the playwright install steps to still be read",
    ).toBe(true);
    expect(
      workflowFiles.flatMap((name) =>
        withDepsWaits(readFileSync(join(workflowsDir, name), "utf8"))
          .filter((wait) => !wait.bounded)
          .map((wait) => `${name}: ${wait.step}`),
      ),
      'Playwright dependency installs run apt-get: put a deadline around the command (docs/developers/ci-and-gates.md, "Every apt wait is bounded")',
    ).toEqual([]);
  });
});

/**
 * The top-level keys of a workflow's `on:` block, read as TEXT: the two-space keys after an `on:`
 * line, up to the next unindented line other than a comment. A one-line `on: push` or
 * `on: [push, pull_request]` is returned as its words. Weaker than its name: a flow-style block
 * spread over several lines, or a trigger spelled through an anchor, is not read.
 */
function workflowTriggers(text) {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => /^on:/.test(line));
  if (at === -1) return [];
  const inline = lines[at]
    .replace(/^on:/, "")
    .replace(/\s#.*$/, "")
    .trim();
  if (inline !== "") return inline.match(/[A-Za-z_]+/g) ?? [];
  const keys = [];
  for (const line of lines.slice(at + 1)) {
    if (line.startsWith("#")) continue;
    if (/^\S/.test(line)) break;
    const key = /^ {2}([A-Za-z_]+):/.exec(line);
    if (key !== null) keys.push(key[1]);
  }
  return keys;
}

/**
 * CodeQL scans `main` nightly and on request, never on a push or a pull request (owner,
 * 2026-10-11, A488), and stores nothing in the repository's shared Actions cache
 * (docs/developers/ci-and-gates.md, "CodeQL scans `main` nightly, and nothing waits for it").
 * Weaker than its name: it reads codeql.yml as TEXT, so it sees the two cache switches only as
 * lines in the file, not what the action does with them.
 */
describe("CodeQL's workflow", () => {
  it("reads a block of triggers and a one-line trigger", () => {
    expect(
      workflowTriggers("on:\n  schedule:\n    - cron: x\n  workflow_dispatch:\njobs:\n"),
    ).toEqual(["schedule", "workflow_dispatch"]);
    expect(workflowTriggers("on:\n  schedule:\n# note\n  push:\njobs:\n")).toEqual([
      "schedule",
      "push",
    ]);
    expect(workflowTriggers("on: [push, pull_request] # both\njobs:\n")).toEqual([
      "push",
      "pull_request",
    ]);
  });

  const codeql = () => readFileSync(join(workflowsDir, "codeql.yml"), "utf8");

  it("keeps CodeQL inside its measured 60-minute job ceiling", () => {
    const analyze = jobBlocks(codeql()).find((job) => job.id === "analyze");
    expect(analyze.lines).toContain("    timeout-minutes: 60");
  });

  it("runs only on its nightly schedule and by hand", () => {
    expect(workflowTriggers(codeql()).sort()).toEqual(["schedule", "workflow_dispatch"]);
    expect(codeql()).toMatch(/^ {4}- cron: "\d+ \d+ \* \* \*"/m);
  });

  it("saves no database and no extraction cache", () => {
    expect(codeql()).toMatch(/^ {2}CODEQL_OVERLAY_DATABASE_MODE: none$/m);
    expect(codeql()).toMatch(/^ {10}trap-caching: false$/m);
  });
});

describe("CI image provenance", () => {
  it.each(["ci.yml", "image-smoke.yml"])(
    "stamps all three images in %s and inspects smoke labels",
    (file) => {
      const workflow = readFileSync(join(repoRoot, ".github", "workflows", file), "utf8");
      const builds = workflow.split(/uses: docker\/build-push-action@[^\n]+/).slice(1);
      // ci.yml builds the app image twice: once to check, once to push.
      expect(builds).toHaveLength(file === "ci.yml" ? 4 : 3);
      for (const build of builds) {
        const withBlock = build.split(/\n {6}- /)[0];
        expect(withBlock).toContain("org.opencontainers.image.revision=${{ github.sha }}");
        expect(withBlock).toContain(
          "org.opencontainers.image.created=${{ steps.provenance.outputs.created }}",
        );
        expect(withBlock).toContain(
          "org.opencontainers.image.ref.name=${{ github.head_ref || github.ref_name }}",
        );
      }
      expect(workflow).toContain("id: provenance");
      expect(workflow).toContain("date -u '+%Y-%m-%dT%H:%M:%SZ'");
      if (file === "image-smoke.yml") {
        expect(workflow).toContain("docker image inspect --format '{{json .Config.Labels}}'");
        expect(workflow).toContain(
          "for image in waitron:ci waitron-print-agent:ci waitron-tunnel:ci",
        );
        expect(workflow).toContain("org.opencontainers.image.revision");
      }
    },
  );
});

/**
 * One workflow's jobs, each a two-space key under the top-level `jobs:` line with the lines from it
 * to the next job or the next top-level key, and `start`, the index of its first line in the
 * workflow. Empty when there is no `jobs:` line.
 */
function jobBlocks(text) {
  const workflowLines = text.split("\n");
  const jobsKey = workflowLines.indexOf("jobs:");
  const blocks = [];
  if (jobsKey === -1) return blocks;
  for (const [offset, line] of workflowLines.slice(jobsKey + 1).entries()) {
    if (/^\S/.test(line) && !/^#/.test(line)) break;
    const id = /^ {2}([^\s#][^:]*):/.exec(line)?.[1];
    if (id !== undefined) blocks.push({ id, lines: [], start: jobsKey + 1 + offset });
    blocks.at(-1)?.lines.push(line);
  }
  return blocks;
}

/**
 * One workflow's pnpm setups: every non-comment `uses: pnpm/action-setup` line, every step whose
 * `run:` command names `scripts/ci-setup-pnpm.sh` and whether it carries a positive
 * `timeout-minutes`, the jobs with a step running `pnpm`, and those of them whose first such step
 * comes before (or without) a step running `bash scripts/ci-setup-pnpm.sh`. Jobs are two-space keys
 * under `jobs:`; steps and their commands come from `workflowSteps`.
 */
function pnpmSetups(text) {
  const workflowLines = text.split("\n");
  const actionSetup = workflowLines
    .map((line, index) => ({ line: index + 1, text: line }))
    .filter(({ text: line }) => /^\s*(?:-\s+)?uses:\s*["']?pnpm\/action-setup\b/.test(line))
    .map(({ line }) => line);
  const setups = [];
  const pnpmJobs = [];
  const lateJobs = [];
  for (const { id, lines } of jobBlocks(text)) {
    const steps = workflowSteps(lines.join("\n"));
    for (const { command, timeoutMinutes } of steps) {
      if (!/\bscripts\/ci-setup-pnpm\.sh\b/.test(command)) continue;
      setups.push({ job: id, bounded: /^[1-9]\d*\s*(#.*)?$/.test(timeoutMinutes ?? "") });
    }
    const setupAt = steps.findIndex(({ command }) =>
      /\bbash scripts\/ci-setup-pnpm\.sh\b/.test(command),
    );
    const pnpmAt = steps.findIndex(({ command }) => /(?:^|[\s;&|(!])pnpm\s/m.test(command));
    if (pnpmAt === -1) continue;
    pnpmJobs.push(id);
    if (setupAt === -1 || setupAt > pnpmAt) lateJobs.push(id);
  }
  return { actionSetup, setups, pnpmJobs, lateJobs };
}

/**
 * Every pnpm setup runs `scripts/ci-setup-pnpm.sh` under a step `timeout-minutes`, never
 * `pnpm/action-setup`, whose self-installer has no time limit of its own (receipt:
 * docs/developers/ci-and-gates.md, "Every pnpm setup is bounded"). Weaker than its name: it reads
 * each workflow as TEXT and does not run it, so a setup inside a composite action or a reusable
 * workflow is invisible, and a `pnpm` reached through a script a step runs is not seen.
 */
describe("the workflows' pnpm setups", () => {
  const workflow = (steps) => `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`;
  const setup =
    "      - name: Set up pnpm\n        timeout-minutes: 5\n        run: bash scripts/ci-setup-pnpm.sh\n";

  it("passes a bounded setup before the job's first pnpm command", () => {
    const text = workflow(
      `${setup}      - name: install\n        run: pnpm install --frozen-lockfile\n`,
    );
    expect(pnpmSetups(text)).toEqual({
      actionSetup: [],
      setups: [{ job: "a", bounded: true }],
      pnpmJobs: ["a"],
      lateJobs: [],
    });
  });

  it("refuses a pnpm/action-setup step", () => {
    const text = workflow(
      "      - uses: pnpm/action-setup@v6\n        with:\n          version: 9.15.0\n",
    );
    expect(pnpmSetups(text).actionSetup).toEqual([6]);
  });

  it("passes a commented mention of pnpm/action-setup", () => {
    const text = workflow(`      # - uses: pnpm/action-setup@v6\n${setup}`);
    expect(pnpmSetups(text).actionSetup).toEqual([]);
  });

  it("refuses a setup step with no time limit", () => {
    const text = workflow(
      "      - name: Set up pnpm\n        run: bash scripts/ci-setup-pnpm.sh\n",
    );
    expect(pnpmSetups(text).setups).toEqual([{ job: "a", bounded: false }]);
  });

  it.each([
    [
      "a block, with no time limit",
      "|\n          echo setting up\n          bash scripts/ci-setup-pnpm.sh",
      false,
    ],
    ["a quoted line, with no time limit", '"bash scripts/ci-setup-pnpm.sh"', false],
    ["a block, with a time limit", "|\n          bash scripts/ci-setup-pnpm.sh", true],
  ])("reads a setup run from %s", (_shape, run, limited) => {
    const limit = limited ? "        timeout-minutes: 5\n" : "";
    const text = workflow(`      - name: Set up pnpm\n${limit}        run: ${run}\n`);
    expect(pnpmSetups(text).setups).toEqual([{ job: "a", bounded: limited }]);
  });

  it("does not count a job's time limit as the step's", () => {
    const text =
      "on: push\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 10\n    steps:\n" +
      "      - name: Set up pnpm\n        run: bash scripts/ci-setup-pnpm.sh\n";
    expect(pnpmSetups(text).setups).toEqual([{ job: "a", bounded: false }]);
  });

  it.each([
    ["no setup at all", "      - name: install\n        run: pnpm install\n"],
    ["the setup after it", `      - name: install\n        run: pnpm install\n${setup}`],
  ])("refuses a job that runs pnpm with %s before it", (_shape, steps) => {
    expect(pnpmSetups(workflow(steps)).lateJobs).toEqual(["a"]);
  });

  it("does not count pnpm named in a shell comment or a step name", () => {
    const text = workflow("      - name: pnpm install\n        run: echo ok # pnpm install\n");
    expect(pnpmSetups(text).lateJobs).toEqual([]);
  });

  const found = workflowFiles.map((name) => ({
    name,
    ...pnpmSetups(readFileSync(join(workflowsDir, name), "utf8")),
  }));

  it("finds setup steps to check", () => {
    expect(found.flatMap(({ setups }) => setups).length).toBeGreaterThan(0);
  });

  it("uses no pnpm/action-setup in any workflow", () => {
    expect(
      found.flatMap(({ name, actionSetup }) => actionSetup.map((line) => `${name}:${line}`)),
      "set pnpm up with `run: bash scripts/ci-setup-pnpm.sh` under a step `timeout-minutes`",
    ).toEqual([]);
  });

  it("gives every setup step its own time limit", () => {
    expect(
      found.flatMap(({ name, setups }) =>
        setups.filter((step) => !step.bounded).map((step) => `${name}: job ${step.job}`),
      ),
    ).toEqual([]);
  });

  it("sets pnpm up before each job's first pnpm command", () => {
    expect(
      found.find(({ name }) => name === "ci.yml").pnpmJobs.length,
      "expected ci.yml's jobs that run pnpm to still be read",
    ).toBeGreaterThan(0);
    expect(found.flatMap(({ name, lateJobs }) => lateJobs.map((job) => `${name}: ${job}`))).toEqual(
      [],
    );
  });
});

/**
 * One workflow's checkouts: an entry `{ job, step, shape }` for each first attempt of an
 * `actions/checkout@` step, where `step` is its `workflowSteps` label and `shape` is `"bounded"`
 * when it runs as the three steps in docs/developers/ci-and-gates.md, "Every checkout is bounded",
 * or else the first reason it does not. A checkout two steps after a first attempt, whose `if:`
 * names that attempt's id, is its second attempt and is not judged on its own.
 */
function checkoutAttempts(text) {
  const isCheckout = (step) => step?.uses?.startsWith("actions/checkout@") ?? false;
  const minutes = (step) => /^([1-9]\d*)\s*(?:#.*)?$/.exec(step?.timeoutMinutes ?? "")?.[1];
  const positive = (value) => /^[1-9]\d*$/.test(value ?? "");
  const same = (a, b) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const shapeOf = (first, stop, second) => {
    if (minutes(first) === undefined) return "no time limit";
    if (Number(minutes(first)) > 2) return "time limit too long";
    if (Number(minutes(first)) < 2) return "time limit too short";
    if (
      !positive(first.env.GIT_HTTP_LOW_SPEED_LIMIT) ||
      !positive(first.env.GIT_HTTP_LOW_SPEED_TIME)
    )
      return "no low-speed limit";
    if (first.id === undefined || first.continueOnError !== "true") return "a stall fails the job";
    const failed = `steps.${first.id}.outcome == 'failure'`;
    if (
      stop?.if !== failed ||
      !stop.command.includes("pgrep '^git(-remote-https?)?$'") ||
      !stop.command.includes("GITHUB_WORKSPACE") ||
      !stop.command.includes("kill -9")
    )
      return "leftover git not stopped";
    if (second?.uses !== first.uses || second.if !== failed) return "no second attempt";
    if (
      minutes(second) === undefined ||
      Number(minutes(second)) > 2 ||
      !same(second.env, first.env)
    )
      return "second attempt unbounded";
    if (!same(second.with, first.with)) return "second attempt differs";
    if (second.continueOnError === "true") return "second attempt cannot fail the job";
    return "bounded";
  };
  const attempts = [];
  for (const { id: job, lines, start } of jobBlocks(text)) {
    const steps = workflowSteps("\n".repeat(start) + lines.join("\n"));
    for (let at = 0; at < steps.length; at += 1) {
      const [first, stop, second] = steps.slice(at, at + 3);
      if (!isCheckout(first)) continue;
      attempts.push({ job, step: first.step, shape: shapeOf(first, stop, second) });
      if (
        first.id !== undefined &&
        isCheckout(second) &&
        (second.if ?? "").includes(`steps.${first.id}.`)
      )
        at += 2;
    }
  }
  return attempts;
}

/**
 * Every `actions/checkout` runs as three steps — a first attempt under a 2-minute step limit with
 * git's low-speed limit and `continue-on-error`, a step that stops its leftover git, and a second
 * attempt only when the first failed — because the action retries a fetch that fails but waits on
 * one that stalls (receipt: docs/developers/ci-and-gates.md, "Every checkout is bounded"). Weaker
 * than its name: it reads each workflow as TEXT and never runs one, so a checkout inside a
 * composite action or a called workflow outside `.github/workflows/`, or reached through an
 * expression or a YAML anchor, is not seen; it checks that the low-speed numbers are positive
 * whole numbers, not that they are the right size; and it checks the stop step's words, not
 * whether it stops anything. It also refuses valid YAML no site uses: a quoted
 * `timeout-minutes: "2"`, an `if:` wrapped in `${{ }}`, and a low-speed value followed by a
 * `# comment`.
 */
describe("the workflows' checkouts", () => {
  it("uses full Git history with on-demand blobs only in jobs that need ancestry", () => {
    const historyReaders = ["ci.yml:changes", "ci.yml:root-guards", "ci.yml:publish"];
    const checkouts = workflowFiles.flatMap((name) =>
      jobBlocks(readFileSync(join(workflowsDir, name), "utf8")).flatMap(({ id, lines }) =>
        workflowSteps(lines.join("\n"))
          .filter((step) => step.uses?.startsWith("actions/checkout@"))
          .map((step) => ({
            job: `${name}:${id}`,
            step: step.step,
            depth: step.with["fetch-depth"] ?? "1",
            filter: step.with.filter,
          })),
      ),
    );
    expect(checkouts.length).toBeGreaterThan(0);
    expect([...new Set(checkouts.map(({ job }) => job))]).toEqual(
      expect.arrayContaining(historyReaders),
    );
    for (const { job, step, depth, filter } of checkouts) {
      expect(depth, `${job}: ${step}`).toBe(historyReaders.includes(job) ? "0" : "1");
      expect(filter, `${job}: ${step} filter`).toBe(
        historyReaders.includes(job) ? "blob:none" : undefined,
      );
    }
  });

  const workflow = (steps) => `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`;
  const bounded = `      - id: checkout
        name: Check out the code
        uses: actions/checkout@v7
        timeout-minutes: 2
        continue-on-error: true
        env:
          GIT_HTTP_LOW_SPEED_LIMIT: 1000
          GIT_HTTP_LOW_SPEED_TIME: 20
      - name: Stop the first checkout's leftover git
        if: steps.checkout.outcome == 'failure'
        run: for p in $(pgrep '^git(-remote-https?)?$'); do [ "$(readlink /proc/$p/cwd)" = "$GITHUB_WORKSPACE" ] && kill -9 "$p" && echo "stopped git $p"; done; true
      - name: Check out the code, second attempt
        if: steps.checkout.outcome == 'failure'
        uses: actions/checkout@v7
        timeout-minutes: 2
        env:
          GIT_HTTP_LOW_SPEED_LIMIT: 1000
          GIT_HTTP_LOW_SPEED_TIME: 20
`;
  const [firstAttempt, stopStep, secondAttempt] = bounded.split(/(?=^ {6}- )/m);
  const withDepth = (step) => `${step}        with:\n          fetch-depth: 0\n`;
  const first = (shape) => ({ job: "a", step: "Check out the code", shape });
  const second = (shape) => ({ job: "a", step: "Check out the code, second attempt", shape });

  it("passes the bounded shape", () => {
    expect(checkoutAttempts(workflow(bounded))).toEqual([first("bounded")]);
  });

  it("passes the bounded shape with the same inputs on both attempts", () => {
    const text = workflow(withDepth(firstAttempt) + stopStep + withDepth(secondAttempt));
    expect(checkoutAttempts(text)).toEqual([first("bounded")]);
  });

  it("does not count a commented-out checkout", () => {
    expect(checkoutAttempts(workflow("      # - uses: actions/checkout@v7\n"))).toEqual([]);
  });

  it("refuses a lone checkout", () => {
    expect(checkoutAttempts(workflow("      - uses: actions/checkout@v7\n"))).toEqual([
      { job: "a", step: "the step at line 6", shape: "no time limit" },
    ]);
  });

  it("does not count a job's time limit as the checkout's", () => {
    const text =
      "on: push\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 10\n    steps:\n" +
      "      - name: Check out the code\n        uses: actions/checkout@v7\n";
    expect(checkoutAttempts(text)).toEqual([first("no time limit")]);
  });

  it.each([
    [
      "a first attempt with a 30-minute limit",
      bounded.replace("timeout-minutes: 2", "timeout-minutes: 30"),
      [first("time limit too long")],
    ],
    [
      "a first attempt with a 1-minute limit",
      bounded.replace("timeout-minutes: 2", "timeout-minutes: 1"),
      [first("time limit too short")],
    ],
    [
      "a second attempt with a 30-minute limit",
      firstAttempt + stopStep + secondAttempt.replace("timeout-minutes: 2", "timeout-minutes: 30"),
      [first("second attempt unbounded")],
    ],
    [
      "a stop step finding only processes named exactly git",
      bounded.replace("pgrep '^git(-remote-https?)?$'", "pgrep -x git"),
      [first("leftover git not stopped")],
    ],
    [
      "a low-speed window of 0 seconds",
      bounded.replace("GIT_HTTP_LOW_SPEED_TIME: 20", "GIT_HTTP_LOW_SPEED_TIME: 0"),
      [first("no low-speed limit")],
    ],
    [
      "no continue-on-error",
      bounded.replace("        continue-on-error: true\n", ""),
      [first("a stall fails the job")],
    ],
    [
      "a stop step waiting on another step",
      firstAttempt +
        stopStep.replace("steps.checkout.outcome", "steps.other.outcome") +
        secondAttempt,
      [first("leftover git not stopped")],
    ],
    [
      "a second attempt that always runs",
      firstAttempt +
        stopStep +
        secondAttempt.replace("        if: steps.checkout.outcome == 'failure'\n", ""),
      [first("no second attempt"), second("a stall fails the job")],
    ],
    [
      "a second attempt with no time limit",
      firstAttempt + stopStep + secondAttempt.replace("        timeout-minutes: 2\n", ""),
      [first("second attempt unbounded")],
    ],
    [
      "a second attempt without the low-speed limit",
      firstAttempt + stopStep + secondAttempt.replace(/ {8}env:\n(?: {10}.*\n)+/, ""),
      [first("second attempt unbounded")],
    ],
    [
      "a full history on the first attempt only",
      withDepth(firstAttempt) + stopStep + secondAttempt,
      [first("second attempt differs")],
    ],
    [
      "a second attempt that cannot fail the job",
      firstAttempt +
        stopStep +
        secondAttempt.replace(
          "        timeout-minutes: 2\n",
          "$&        continue-on-error: true\n",
        ),
      [first("second attempt cannot fail the job")],
    ],
    [
      "a first attempt without the low-speed byte rate",
      firstAttempt.replace("          GIT_HTTP_LOW_SPEED_LIMIT: 1000\n", "") +
        stopStep +
        secondAttempt,
      [first("no low-speed limit")],
    ],
    [
      "a first attempt with no id",
      bounded.replace("      - id: checkout\n        name:", "      - name:"),
      [first("a stall fails the job"), second("a stall fails the job")],
    ],
    [
      "a stop step not limited to the job's own directory",
      bounded.replace('"$GITHUB_WORKSPACE"', '"$PWD"'),
      [first("leftover git not stopped")],
    ],
    [
      "a stop step that does not force the kill",
      bounded.replace("kill -9", "kill"),
      [first("leftover git not stopped")],
    ],
    [
      "a second attempt using another version of the action",
      firstAttempt + stopStep + secondAttempt.replace("actions/checkout@v7", "actions/checkout@v6"),
      [first("no second attempt")],
    ],
    [
      "no stop step",
      firstAttempt + secondAttempt,
      [first("leftover git not stopped"), second("a stall fails the job")],
    ],
    ["no second attempt", firstAttempt + stopStep, [first("no second attempt")]],
    [
      "a double-quoted action and condition",
      bounded
        .replaceAll("uses: actions/checkout@v7", 'uses: "actions/checkout@v7"')
        .replaceAll(
          "if: steps.checkout.outcome == 'failure'",
          `if: "steps.checkout.outcome == 'failure'"`,
        ),
      [first("bounded")],
    ],
  ])("reads %s", (_shape, steps, expected) => {
    expect(checkoutAttempts(workflow(steps))).toEqual(expected);
  });

  const found = workflowFiles.map((name) => ({
    name,
    attempts: checkoutAttempts(readFileSync(join(workflowsDir, name), "utf8")),
  }));

  it("finds checkouts to check", () => {
    expect(found.find(({ name }) => name === "ci.yml").attempts.length).toBeGreaterThan(0);
    expect(found.flatMap(({ attempts }) => attempts).length).toBeGreaterThan(0);
  });

  it("bounds and retries every checkout in every workflow", () => {
    expect(
      found.flatMap(({ name, attempts }) =>
        attempts
          .filter(({ shape }) => shape !== "bounded")
          .map(({ job, shape }) => `${name}: job ${job}: ${shape}`),
      ),
      'run each checkout as the three steps in docs/developers/ci-and-gates.md, "Every checkout is bounded"',
    ).toEqual([]);
  });
});

// Read as TEXT; neither step is run here (check-signoff.test.mjs runs the sign-off step).
describe("the licence and sign-off checks", () => {
  const changesSteps = workflowSteps(job("changes").body.join("\n"));
  const indexOf = (predicate) => changesSteps.findIndex(predicate);

  it("verifies LICENSE byte-for-byte in the changes job", () => {
    const licence = changesSteps.find(({ step }) => step === "Verify LICENSE byte-for-byte");
    expect(licence).toBeDefined();
    expect(
      licence.command
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    ).toEqual([
      'echo "48255018b41fc0e965b1115af7e6779bc218bb8a6747d561da800d5022622aa2  LICENSE" \\',
      "| sha256sum -c -",
    ]);
  });

  // Jobs that run after a failed `changes` read its outputs, which a step failing before `gates`
  // would leave unset.
  it("runs both checks after the gates step", () => {
    const gates = indexOf(({ id }) => id === "gates");
    expect(gates).toBeGreaterThan(-1);
    expect(indexOf(({ step }) => step === "Verify LICENSE byte-for-byte")).toBeGreaterThan(gates);
    expect(indexOf(({ step }) => step === "Check Signed-off-by trailers")).toBeGreaterThan(gates);
  });

  it("has no separate licence workflow", () => {
    expect(existsSync(join(workflowsDir, "licence.yml"))).toBe(false);
  });
});

function isArtifactDownload(step) {
  return (
    (step?.uses?.startsWith("actions/download-artifact@") ?? false) ||
    (step?.command?.includes("scripts/download-coverage-blobs.mjs") ?? false)
  );
}

function artifactDownloadInputs(step) {
  if (step?.uses?.startsWith("actions/download-artifact@")) return step.with;
  const match =
    /^node scripts\/download-coverage-blobs\.mjs '([a-z][a-z-]+-blob-\*)' '([\w./-]+)' ([1-9]\d*)$/.exec(
      step?.command?.trim() ?? "",
    );
  return match ? { pattern: match[1], path: match[2], expected: Number(match[3]) } : {};
}

const failureIsFatal = (step) =>
  step?.continueOnError === undefined || step.continueOnError === "false";

function downloadAttempts(text) {
  const bounded = (step) => /^[12]$/.test(step?.timeoutMinutes ?? "");
  const sameInputs = (a, b) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const attempts = [];
  for (const { id: job, lines } of jobBlocks(text)) {
    const steps = workflowSteps(lines.join("\n"));
    for (let at = 0; at < steps.length; at += 1) {
      const [first, clear, second] = steps.slice(at, at + 3);
      if (!isArtifactDownload(first)) continue;
      const failed = `steps.${first.id}.outcome == 'failure'`;
      const inputs = artifactDownloadInputs(first);
      const path = inputs.path;
      const valid =
        first.id !== undefined &&
        first.if === undefined &&
        bounded(first) &&
        first.continueOnError === "true" &&
        (first.uses !== undefined || first.env.GH_TOKEN === "${{ github.token }}") &&
        /^[\w./-]+$/.test(path ?? "") &&
        path !== "." &&
        !path.startsWith("/") &&
        !path.split("/").includes("..") &&
        clear?.if === failed &&
        clear.timeoutMinutes === "1" &&
        failureIsFatal(clear) &&
        clear.command.trim() === `rm -rf -- "${path}"` &&
        isArtifactDownload(second) &&
        second?.uses === first.uses &&
        second.if === failed &&
        bounded(second) &&
        failureIsFatal(second) &&
        sameInputs(inputs, artifactDownloadInputs(second)) &&
        sameInputs(first.env, second.env);
      attempts.push({ job, bounded: Boolean(valid) });
      if (isArtifactDownload(second) && second.if === failed) at += 2;
    }
  }
  return attempts;
}

function networkTransfers(text) {
  return jobBlocks(text).flatMap(({ id, lines }) => {
    const jobMinutes = Number(/^ {4}timeout-minutes: ([1-9]\d*)$/m.exec(lines.join("\n"))?.[1]);
    const steps = workflowSteps(lines.join("\n"));
    return steps
      .filter((step) =>
        /^(?:actions\/cache(?:\/(?:restore|save))?|docker\/[^@]+|github\/codeql-action\/[^@]+)@/.test(
          step.uses ?? "",
        ),
      )
      .map((step) => {
        const cache = step.uses.startsWith("actions/cache");
        const outerOnly = step.uses.startsWith("github/codeql-action/analyze@");
        const bounded =
          Number.isFinite(jobMinutes) &&
          (outerOnly ||
            (/^[1-9]\d*$/.test(step.timeoutMinutes ?? "") &&
              Number(step.timeoutMinutes) <= jobMinutes));
        const browserCache = cache && step.with.path === "~/.cache/ms-playwright";
        const build = step.uses.startsWith("docker/build-push-action@");
        const browserBudget =
          !browserCache || (Number(step.timeoutMinutes) >= 2 && step.continueOnError === "true");
        const buildBudget = !build || Number(step.timeoutMinutes) === jobMinutes;
        const cleanup = steps[steps.indexOf(step) + 1];
        const browserCleanup =
          !browserCache ||
          (typeof step.id === "string" &&
            cleanup?.if === `steps.${step.id}.outcome == 'failure'` &&
            cleanup.timeoutMinutes === "1" &&
            failureIsFatal(cleanup) &&
            cleanup.command.trim() === 'rm -rf -- "$HOME/.cache/ms-playwright"');
        return {
          job: id,
          action: step.uses,
          bounded:
            bounded &&
            browserBudget &&
            buildBudget &&
            browserCleanup &&
            (cache || failureIsFatal(step)),
        };
      });
  });
}

describe("remaining network transfers", () => {
  const action = "actions/cache@v6";
  const fixture = (limit = "", extra = "", uses = action) =>
    `on: push\njobs:\n  a:\n    runs-on: x\n    timeout-minutes: 5\n    steps:\n      - uses: ${uses}\n${limit === "" ? "" : `        timeout-minutes: ${limit}\n`}${extra}`;
  it("accepts a bounded transfer and the analyze job's outer bound", () => {
    expect(networkTransfers(fixture("1"))).toEqual([{ job: "a", action, bounded: true }]);
    expect(networkTransfers(fixture("", "", "github/codeql-action/analyze@v4"))).toEqual([
      { job: "a", action: "github/codeql-action/analyze@v4", bounded: true },
    ]);
  });
  it.each(["", "0", "-1", "1.5", "6", "${{ inputs.minutes }}"])(
    "refuses an unbounded or excessive step limit %s",
    (limit) => {
      expect(networkTransfers(fixture(limit))).toEqual([{ job: "a", action, bounded: false }]);
    },
  );
  it("keeps browser caches optional with two minutes for server transfers", () => {
    const browser =
      "        id: browser-cache\n        with:\n          path: ~/.cache/ms-playwright\n";
    const optional = "        continue-on-error: true\n";
    const cleanup = `      - name: Clear incomplete browser cache
        if: steps.browser-cache.outcome == 'failure'
        timeout-minutes: 1
        run: rm -rf -- "$HOME/.cache/ms-playwright"
`;
    const restore = (limit, extra) => fixture(limit, extra + browser) + cleanup;
    const valid = restore("2", optional);
    expect(networkTransfers(valid)[0].bounded).toBe(true);
    expect(networkTransfers(restore("2", ""))[0].bounded).toBe(false);
    expect(networkTransfers(restore("1", optional))[0].bounded).toBe(false);
    expect(networkTransfers(valid.replace(cleanup, ""))[0].bounded).toBe(false);
    expect(
      networkTransfers(valid.replace("outcome == 'failure'", "outcome == 'success'"))[0].bounded,
    ).toBe(false);
  });
  it("leaves Docker builds the enclosing job's existing retry opportunity", () => {
    const build = "docker/build-push-action@v7";
    expect(networkTransfers(fixture("5", "", build))[0].bounded).toBe(true);
    expect(networkTransfers(fixture("2", "", build))[0].bounded).toBe(false);
  });
  it("keeps Docker and CodeQL failures fatal while preserving optional caches", () => {
    const optional = "        continue-on-error: true\n";
    expect(networkTransfers(fixture("1", optional))[0].bounded).toBe(true);
    for (const uses of [
      "docker/build-push-action@v7",
      "github/codeql-action/init@v4",
      "github/codeql-action/analyze@v4",
    ])
      expect(
        networkTransfers(
          fixture(uses.startsWith("docker/build-push") ? "5" : "1", optional, uses),
        )[0].bounded,
      ).toBe(false);
    expect(
      networkTransfers(
        fixture("1", "        continue-on-error: false\n", "docker/login-action@v4"),
      )[0].bounded,
    ).toBe(true);
  });
  it("ignores commented transfer sites", () => {
    expect(networkTransfers(fixture("1").replace("      - uses:", "      # - uses:"))).toEqual([]);
  });
  it("bounds every cache, Docker and CodeQL transfer, with analyze using its job limit", () => {
    const found = workflowFiles.flatMap((name) =>
      workflowTexts(name).flatMap((text) =>
        networkTransfers(text).map((entry) => ({
          workflow: name,
          ...entry,
        })),
      ),
    );
    expect(found.some((entry) => entry.action.startsWith("actions/cache"))).toBe(true);
    expect(found.some((entry) => entry.action.startsWith("docker/"))).toBe(true);
    expect(found.some((entry) => entry.action.startsWith("github/codeql-action"))).toBe(true);
    expect(found.filter((entry) => !entry.bounded)).toEqual([]);
  });
});

describe("the workflows' artifact downloads", () => {
  const workflow = (steps) => `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`;
  const first = `      - id: download
        uses: actions/download-artifact@v8
        timeout-minutes: 1
        continue-on-error: true
        with:
          pattern: service-blob-*
          path: packages/service/.vitest-reports
          merge-multiple: true
`;
  const clear = `      - name: Clear partial download
        if: steps.download.outcome == 'failure'
        timeout-minutes: 1
        run: rm -rf -- "packages/service/.vitest-reports"
`;
  const second = `      - uses: actions/download-artifact@v8
        if: steps.download.outcome == 'failure'
        timeout-minutes: 1
        with:
          pattern: service-blob-*
          path: packages/service/.vitest-reports
          merge-multiple: true
`;

  it("accepts the retry with identical inputs and a cleared partial directory", () => {
    expect(downloadAttempts(workflow(first + clear + second))).toEqual([
      { job: "a", bounded: true },
    ]);
  });

  const helper = (step) =>
    step
      .replace(
        "uses: actions/download-artifact@v8",
        "run: node scripts/download-coverage-blobs.mjs 'service-blob-*' 'packages/service/.vitest-reports' 4",
      )
      .replace(
        / {8}with:\n(?: {10}.*\n)+/,
        "        env:\n          GH_TOKEN: ${{ github.token }}\n",
      );

  for (const [kind, convert] of [
    ["action", (step) => step],
    ["helper", helper],
  ]) {
    it(`accepts literal false tolerance on ${kind} cleanup and retry`, () => {
      const explicit = (step) =>
        step.replace("        if:", "        continue-on-error: false\n        if:");
      expect(
        downloadAttempts(workflow(convert(first) + explicit(clear) + explicit(convert(second)))),
      ).toEqual([{ job: "a", bounded: true }]);
    });
    it.each(["true", "${{ true }}", "${{ false }}", "unsupported"])(
      `refuses %s tolerance on ${kind} cleanup or retry`,
      (value) => {
        const tolerate = (step) =>
          step.replace("        if:", `        continue-on-error: ${value}\n        if:`);
        for (const steps of [
          convert(first) + tolerate(clear) + convert(second),
          convert(first) + clear + tolerate(convert(second)),
        ]) {
          expect(downloadAttempts(workflow(steps))).toEqual([{ job: "a", bounded: false }]);
        }
      },
    );
  }

  it("accepts the authenticated coverage helper with the same bounds and cleanup", () => {
    expect(downloadAttempts(workflow(helper(first) + clear + helper(second)))).toEqual([
      { job: "a", bounded: true },
    ]);
  });

  it.each([
    ["missing retry", (text) => text.replace(helper(second), "")],
    [
      "missing authentication",
      (text) => text.replaceAll("          GH_TOKEN: ${{ github.token }}\n", ""),
    ],
    ["no first bound", (text) => text.replace("        timeout-minutes: 1\n", "")],
    [
      "wrong cleanup",
      (text) => text.replace('rm -rf -- "packages/service/.vitest-reports"', 'rm -rf -- "other"'),
    ],
    [
      "different retry pattern",
      (text) =>
        text.replaceAll("service-blob-*", "other-blob-*").replace("other-blob-*", "service-blob-*"),
    ],
    [
      "unsafe output path",
      (text) => text.replaceAll("packages/service/.vitest-reports", "../reports"),
    ],
    ["different retry count", (text) => text.replace(".vitest-reports' 4", ".vitest-reports' 3")],
    ["no expected count", (text) => text.replaceAll(".vitest-reports' 4", ".vitest-reports'")],
  ])("refuses the coverage helper with %s", (_label, change) => {
    const found = downloadAttempts(workflow(change(helper(first) + clear + helper(second))));
    expect(found.length).toBeGreaterThan(0);
    expect(found.every(({ bounded }) => bounded)).toBe(false);
  });

  it("gives every coverage helper's REST download read access to artifacts and the checked-out code", () => {
    const helperJobs = jobs.filter(({ body }) =>
      workflowSteps(body.join("\n")).some((step) =>
        step.command.includes("scripts/download-coverage-blobs.mjs"),
      ),
    );
    expect(helperJobs.map(({ id }) => id)).toContain("test-server-merge");
    expect(artifactDownloadBase(job("test-server-merge").body)).toBe("server-blob");
    expect(
      helperJobs
        .map(({ id, body }) => ({ id, granted: jobPermissions(body)?.toSorted() }))
        .filter(({ granted }) => JSON.stringify(granted) !== '["actions: read","contents: read"]'),
    ).toEqual([]);
  });

  it("downloads no coverage blob in ci.yml with the download action", () => {
    const blobDownloads = jobs.flatMap(({ id, body }) =>
      workflowSteps(body.join("\n"))
        .filter(isArtifactDownload)
        .map((step) => ({ job: id, step, pattern: artifactDownloadInputs(step).pattern ?? "" }))
        .filter(({ pattern }) => /-blob-\*$/.test(pattern)),
    );
    expect(blobDownloads.length).toBeGreaterThan(0);
    expect(
      blobDownloads
        .filter(({ step }) => step.uses?.startsWith("actions/download-artifact@"))
        .map(({ job: id, pattern }) => `${id}: ${pattern}`),
      "download coverage blobs with scripts/download-coverage-blobs.mjs, as test-server-merge does",
    ).toEqual([]);
  });

  const helperMerges = mergeJobs.flatMap(({ id, body }) => {
    const downloads = workflowSteps(body.join("\n"))
      .filter((step) => step.command.includes("scripts/download-coverage-blobs.mjs"))
      .map(artifactDownloadInputs);
    return downloads.length === 0 ? [] : [{ id, body, downloads }];
  });

  it("finds merge jobs that download with the coverage helper", () => {
    expect(helperMerges.map(({ id }) => id)).toContain("test-server-merge");
  });

  it("expects as many reports as the merge job's needed jobs upload", () => {
    const uploaded = (base, needed) => {
      const { body } = job(needed);
      const shards = artifactUploadBase(body) === base ? (matrixShards(body)?.length ?? 0) : 0;
      const stream = body.some((line) => line.trim() === `name: ${base}-stream`) ? 1 : 0;
      return shards + stream;
    };
    const found = helperMerges.flatMap(({ id, body, downloads }) =>
      downloads.map(({ pattern, expected }) => {
        const base = pattern?.slice(0, -2);
        const total = allNeedsOf(body).reduce((sum, needed) => sum + uploaded(base, needed), 0);
        return { job: id, expected, uploaded: total };
      }),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter(({ expected, uploaded }) => expected !== uploaded)).toEqual([]);
  });

  it("ignores commented downloads", () => {
    expect(downloadAttempts(workflow("      # - uses: actions/download-artifact@v8\n"))).toEqual(
      [],
    );
  });

  it.each([
    ["no retry", first],
    ["no first timeout", first.replace("        timeout-minutes: 1\n", "") + clear + second],
    ["no second timeout", first + clear + second.replace("        timeout-minutes: 1\n", "")],
    [
      "an excessive timeout",
      first.replace("timeout-minutes: 1", "timeout-minutes: 10") + clear + second,
    ],
    [
      "no tolerated first failure",
      first.replace("        continue-on-error: true\n", "") + clear + second,
    ],
    ["no cleanup", first + second],
    ["unbounded cleanup", first + clear.replace("        timeout-minutes: 1\n", "") + second],
    ["a different retry version", first + clear + second.replace("@v8", "@v7")],
    [
      "an unsafe path",
      (first + clear + second).replaceAll("packages/service/.vitest-reports", "reports$PART"),
    ],
    ["cleanup on success", first + clear.replace("== 'failure'", "== 'success'") + second],
    [
      "cleanup of the wrong directory",
      first + clear.replace("packages/service", "packages/other") + second,
    ],
    [
      "ignored cleanup failure",
      first +
        clear.replace("        run:", "        continue-on-error: true\n        run:") +
        second,
    ],
    [
      "an unconditional retry",
      first + clear + second.replace("        if: steps.download.outcome == 'failure'\n", ""),
    ],
    ["different retry inputs", first + clear + second.replace("service-blob-*", "other-blob-*")],
    [
      "a tolerated second failure",
      first +
        clear +
        second.replace(
          "        timeout-minutes:",
          "        continue-on-error: true\n        timeout-minutes:",
        ),
    ],
    [
      "a first attempt gated on success",
      first.replace("        uses:", "        if: success()\n        uses:") + clear + second,
    ],
    [
      "a missing download id",
      first.replace("      - id: download\n        uses:", "      - uses:") + clear + second,
    ],
    [
      "a parent path",
      (first + clear + second).replaceAll("packages/service/.vitest-reports", "../reports"),
    ],
    [
      "an absolute path",
      (first + clear + second).replaceAll("packages/service/.vitest-reports", "/reports"),
    ],
    [
      "the workspace root",
      (first + clear + second).replaceAll("packages/service/.vitest-reports", "."),
    ],
  ])("refuses %s", (_label, steps) => {
    const attempts = downloadAttempts(workflow(steps));
    expect(attempts.length).toBeGreaterThan(0);
    expect(attempts.every((attempt) => attempt.bounded)).toBe(false);
  });

  it("leaves job time outside both download attempts and cleanup", () => {
    const found = workflowFiles.flatMap((name) =>
      workflowTexts(name)
        .flatMap((text) => jobBlocks(text))
        .flatMap(({ id, lines }) => {
          const steps = workflowSteps(lines.join("\n"));
          const at = steps.findIndex(isArtifactDownload);
          if (at === -1) return [];
          const downloadBudget = steps
            .slice(at, at + 3)
            .reduce((sum, step) => sum + Number(step.timeoutMinutes), 0);
          const jobBudget = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(lines.join("\n"))?.[1]);
          return [{ workflow: name, job: id, fits: jobBudget > downloadBudget }];
        }),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((entry) => !entry.fits)).toEqual([]);
  });

  it("bounds and retries every artifact download in every workflow", () => {
    const found = workflowFiles.flatMap((name) =>
      downloadAttempts(readFileSync(join(workflowsDir, name), "utf8")).map((attempt) => ({
        workflow: name,
        ...attempt,
      })),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((attempt) => !attempt.bounded)).toEqual([]);
  });
});

function uploadAttempts(text) {
  const isUpload = (step) => step?.uses?.startsWith("actions/upload-artifact@") ?? false;
  const bounded = (step) => /^[12]$/.test(step?.timeoutMinutes ?? "");
  const inputsWithoutOverwrite = (inputs) =>
    JSON.stringify(
      Object.entries(inputs)
        .filter(([key]) => key !== "overwrite")
        .sort(),
    );
  const attempts = [];
  for (const { id: job, lines } of jobBlocks(text)) {
    const steps = workflowSteps(lines.join("\n"));
    for (let at = 0; at < steps.length; at += 1) {
      const [first, second] = steps.slice(at, at + 2);
      if (!isUpload(first)) continue;
      const mode = "always() && needs.changes.outputs.full == 'true'";
      const failed = `${first.if === mode ? mode : "always()"} && steps.${first.id}.outcome == 'failure'`;
      const valid =
        /^[A-Za-z_][\w-]*$/.test(first.id ?? "") &&
        steps.filter((step) => step.id === first.id).length === 1 &&
        [undefined, "always()", "failure() || cancelled()", mode].includes(first.if) &&
        bounded(first) &&
        first.continueOnError === "true" &&
        Boolean(first.with.name) &&
        Boolean(first.with.path) &&
        [undefined, "false"].includes(first.with.overwrite) &&
        second?.uses === first.uses &&
        second.if === failed &&
        bounded(second) &&
        failureIsFatal(second) &&
        second.with.overwrite === "true" &&
        inputsWithoutOverwrite(first.with) === inputsWithoutOverwrite(second.with);
      attempts.push({ job, bounded: Boolean(valid) });
      if (isUpload(second) && second.if === failed) at += 1;
    }
  }
  return attempts;
}

describe("the workflows' artifact uploads", () => {
  const workflow = (steps) => `on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n${steps}`;
  const first = `      - id: upload
        uses: actions/upload-artifact@v7
        if: always()
        timeout-minutes: 1
        continue-on-error: true
        with:
          name: service-blob-1
          path: packages/service/.vitest-reports/blob-1.json
          if-no-files-found: error
          retention-days: 1
`;
  const second = `      - uses: actions/upload-artifact@v7
        if: always() && steps.upload.outcome == 'failure'
        timeout-minutes: 1
        with:
          name: service-blob-1
          path: packages/service/.vitest-reports/blob-1.json
          if-no-files-found: error
          retention-days: 1
          overwrite: true
`;

  it.each(["always()", "failure() || cancelled()"])(
    "accepts the %s upload and strict retry",
    (gate) => {
      expect(
        uploadAttempts(workflow(first.replace("if: always()", `if: ${gate}`) + second)),
      ).toEqual([{ job: "a", bounded: true }]);
    },
  );

  it("accepts an ordinary success-only upload and explicit false on its retry", () => {
    expect(
      uploadAttempts(
        workflow(
          first.replace("        if: always()\n", "") +
            second.replace(
              "        timeout-minutes:",
              "        continue-on-error: false\n        timeout-minutes:",
            ),
        ),
      ),
    ).toEqual([{ job: "a", bounded: true }]);
  });

  it("ignores commented uploads", () => {
    expect(uploadAttempts(workflow("      # - uses: actions/upload-artifact@v7\n"))).toEqual([]);
  });

  it.each([
    ["no retry", first],
    ["no first timeout", first.replace("        timeout-minutes: 1\n", "") + second],
    ["no second timeout", first + second.replace("        timeout-minutes: 1\n", "")],
    ["an excessive timeout", first.replace("timeout-minutes: 1", "timeout-minutes: 10") + second],
    [
      "an intolerant first attempt",
      first.replace("        continue-on-error: true\n", "") + second,
    ],
    ["no upload id", first.replace("      - id: upload\n        uses:", "      - uses:") + second],
    [
      "a duplicate upload id",
      first + second.replace("      - uses:", "      - id: upload\n        uses:"),
    ],
    ["a retry gated by implicit success", first + second.replace("always() && ", "")],
    [
      "a retry on another upload's failure",
      first + second.replace("steps.upload.", "steps.other."),
    ],
    ["a retry on success", first + second.replace("== 'failure'", "== 'success'")],
    [
      "an unconditional retry",
      first + second.replace("        if: always() && steps.upload.outcome == 'failure'\n", ""),
    ],
    ["an unrecognised first-upload condition", first.replace("if: always()", "if: true") + second],
    ["another action version", first + second.replace("@v7", "@v6")],
    [
      "a tolerated retry failure",
      first +
        second.replace(
          "        timeout-minutes:",
          "        continue-on-error: true\n        timeout-minutes:",
        ),
    ],
    [
      "a retry with conditional error tolerance",
      first +
        second.replace(
          "        timeout-minutes:",
          "        continue-on-error: ${{ true }}\n        timeout-minutes:",
        ),
    ],
    ["no overwrite on retry", first + second.replace("          overwrite: true\n", "")],
    [
      "overwrite on the first attempt",
      first.replace("        with:", "        with:\n          overwrite: true") + second,
    ],
    ["another artifact name", first + second.replace("service-blob-1", "other-blob-1")],
    ["another source path", first + second.replace("packages/service/", "packages/other/")],
    [
      "a weakened missing-file refusal",
      first + second.replace("if-no-files-found: error", "if-no-files-found: warn"),
    ],
    ["changed retention", first + second.replace("retention-days: 1", "retention-days: 2")],
    [
      "a missing artifact name",
      (first + second).replaceAll("          name: service-blob-1\n", ""),
    ],
    [
      "a missing source path",
      (first + second).replaceAll(
        "          path: packages/service/.vitest-reports/blob-1.json\n",
        "",
      ),
    ],
  ])("refuses %s", (_label, steps) => {
    const attempts = uploadAttempts(workflow(steps));
    expect(attempts.length).toBeGreaterThan(0);
    expect(attempts.every((attempt) => attempt.bounded)).toBe(false);
  });

  it("leaves job time outside all upload attempts", () => {
    const found = workflowFiles.flatMap((name) =>
      workflowTexts(name)
        .flatMap((text) => jobBlocks(text))
        .flatMap(({ id, lines }) => {
          const uploads = workflowSteps(lines.join("\n")).filter((step) =>
            step.uses?.startsWith("actions/upload-artifact@"),
          );
          if (uploads.length === 0) return [];
          const budget = uploads.reduce((sum, step) => sum + Number(step.timeoutMinutes), 0);
          const jobBudget = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(lines.join("\n"))?.[1]);
          return [{ workflow: name, job: id, fits: jobBudget > budget }];
        }),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((entry) => !entry.fits)).toEqual([]);
  });

  it("bounds and retries every artifact upload in every workflow", () => {
    const found = workflowFiles.flatMap((name) =>
      uploadAttempts(readFileSync(join(workflowsDir, name), "utf8")).map((attempt) => ({
        workflow: name,
        ...attempt,
      })),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((attempt) => !attempt.bounded)).toEqual([]);
  });
});

// Weaker than its name: reads literal steps, not hosted execution, YAML validity or duplicate ids.
describe("the workflows' Node setups", () => {
  const sites = workflowFiles.flatMap((name) =>
    workflowTexts(name)
      .flatMap((text) => jobBlocks(text))
      .flatMap(({ id, lines }) => {
        const steps = workflowSteps(lines.join("\n"));
        return steps.some((step) => step.uses?.startsWith("actions/setup-node@"))
          ? [{ name, id, steps }]
          : [];
      }),
  );

  it("finds Node setup sites to check", () => {
    expect(sites.length).toBeGreaterThan(0);
  });

  it("restores the pnpm cache only on GitHub-hosted CI runners", () => {
    const routedInstalls = jobBlocks(lines.join("\n"))
      .filter((job) => job.lines.some((line) => /^ {4}runs-on:.*"self-hosted"/.test(line)))
      .map((job) => ({ id: job.id, steps: workflowSteps(job.lines.join("\n")) }))
      .filter(({ steps }) => steps.some((step) => /^\s*pnpm install\b/m.test(step.command)));
    expect(routedInstalls.length).toBeGreaterThan(0);

    for (const { id, steps } of routedInstalls) {
      const attempts = steps.filter((step) => step.uses?.startsWith("actions/setup-node@"));
      expect(attempts, id).toHaveLength(2);
      for (const attempt of attempts) {
        const cache = (environment) => {
          const input = attempt.with.cache;
          return input?.startsWith("${{")
            ? expressionValue(input, { runner: { environment } })
            : input;
        };
        const site = `${id} / ${attempt.step}`;
        expect(cache("self-hosted"), site).toBe("");
        expect(cache("github-hosted"), site).toBe("pnpm");
      }
    }
  });

  it.each(sites)(
    "bounds both attempts and retries only a failed first: $name / $id",
    ({ steps }) => {
      for (let at = 0; at < steps.length; at += 1) {
        const first = steps[at];
        if (!first.uses?.startsWith("actions/setup-node@")) continue;
        expect(first.id ?? "").toMatch(/^[A-Za-z_][A-Za-z0-9_-]*$/);
        expect(first.if).toBeUndefined();
        expect(first.continueOnError).toBe("true");
        const second = steps[at + 1];
        expect(second?.uses).toBe(first.uses);
        expect(second.if).toBe(`steps.${first.id}.outcome == 'failure'`);
        expect(second.continueOnError ?? "false").toBe("false");
        expect(second.with).toEqual(first.with);
        expect(second.env).toEqual(first.env);
        for (const attempt of [first, second]) {
          expect(attempt.timeoutMinutes).toMatch(/^[1-9]\d*$/);
          expect(Number(attempt.timeoutMinutes)).toBeLessThanOrEqual(2);
        }
        at += 1;
      }
    },
  );
});

describe("scoped tests and nightly full verification", () => {
  const context = (event, ref = "refs/heads/main", full = "false") => ({
    github: { event_name: event, ref, run_id: 123, workflow: "CI" },
    needs: {
      changes: {
        outputs: {
          full,
          code: "true",
          server_route: "server",
          ...Object.fromEntries(SCOPE_GATES.map(({ output }) => [output, "true"])),
        },
      },
      ci: { result: "success" },
    },
    startsWith: (text, prefix) => text.startsWith(prefix),
    always: () => true,
    cancelled: () => false,
  });
  it.each([
    ["pull_request", "refs/pull/1/merge", false],
    ["push", "refs/heads/main", false],
    ["schedule", "refs/heads/main", true],
    ["workflow_dispatch", "refs/heads/main", true],
    ["push", "refs/tags/v1.0.0", true],
  ])("uses full coverage for %s on %s: %s", (event, ref, want) => {
    const line = job("changes").body.find((line) => /^ {10}FULL:/.test(line));
    expect(line).toBeDefined();
    expect(expressionValue(line, context(event, ref))).toBe(want);
  });
  it.each(["false", "true"])(
    "carries coverage mode %s through the declared job output to coverage merges and the verdict",
    (full) => {
      const output = job("changes").body.find((line) => /^ {6}full:/.test(line));
      const propagated = output
        ? expressionValue(output, { steps: { classify: { outputs: { full } } } })
        : "";
      const c = context("workflow_dispatch", "refs/heads/main", propagated);
      for (const { id, body } of mergeJobs) {
        const expression = body.find((line) => /^ {4}if:/.test(line)).replace(/^ {4}if: /, "");
        expect(Boolean(runInNewContext(expression, c)), id).toBe(full === "true");
      }
      const needs = Object.fromEntries(
        needsOf(job("ci").body).map((id) => [
          id,
          {
            result:
              full === "false" && mergeJobs.some((merge) => merge.id === id)
                ? "skipped"
                : "success",
            outputs: {},
          },
        ]),
      );
      needs.changes.outputs = c.needs.changes.outputs;
      expect(runVerdict(needs).status).toBe(0);
    },
  );
  it("schedules the full suite nightly", () => {
    expect(lines.join("\n")).toMatch(/\n {2}schedule:\n {4}- cron: "0 2 \* \* \*"/);
  });
  it.each(["push", "schedule", "workflow_dispatch"])(
    "gives %s its own concurrency group",
    (event) => {
      const a = context(event);
      const b = context(event);
      b.github.run_id++;
      const group = (c) =>
        concurrency.group.replace(/\$\{\{ (.*?) \}\}/g, (_, expression) =>
          String(runInNewContext(expression, c)),
        );
      expect(group(a)).not.toBe(group(b));
      expect(expressionValue(concurrency.cancelInProgress, a)).toBe(false);
    },
  );
  it.each(mergeJobs)("runs $id coverage merge only in full mode", ({ id, body }) => {
    const line = body.find((line) => /^ {4}if:/.test(line));
    for (const [full, want] of [
      ["false", false],
      ["true", true],
    ]) {
      const expression = line.replace(/^ {4}if: /, "");
      expect(
        Boolean(runInNewContext(expression, context("push", "refs/heads/main", full))),
        id,
      ).toBe(want);
    }
  });
  it("disables coverage collection for every scoped package command", () => {
    const commands = jobs.flatMap(({ id, body }) =>
      body
        .filter(
          (line) => !line.trim().startsWith("#") && /pnpm .*\btest:(coverage|shard)\b/.test(line),
        )
        .map((line) => ({ id, line })),
    );
    expect(commands.length).toBeGreaterThan(0);
    for (const { id, line } of commands)
      expect(line, id).toContain("--coverage.enabled=${{ needs.changes.outputs.full }}");
  });
  it("gates coverage uploads with the same full mode as merge jobs", () => {
    for (const shard of [...shardedJobs, job("test-server-stream")]) {
      const at = shard.body.indexOf("      - id: upload_blob");
      const end = shard.body.findIndex((line, index) => index > at && /^ {6}- /.test(line));
      const step = at < 0 ? undefined : shard.body.slice(at, end < 0 ? undefined : end);
      expect(step, shard.id).toBeDefined();
      const line = step.find((line) => /^ {8}if:/.test(line));
      expect(line, shard.id).toContain("needs.changes.outputs.full == 'true'");
    }
  });
  it.each([
    ["push", "refs/heads/main", "false", false],
    ["pull_request", "refs/pull/1/merge", "false", false],
    ["workflow_dispatch", "refs/heads/feature", "true", false],
    ["schedule", "refs/heads/main", "true", true],
    ["workflow_dispatch", "refs/heads/main", "true", true],
    ["push", "refs/tags/v1.0.0", "true", true],
  ])("publishes verified images for %s on %s only when appropriate", (event, ref, full, want) => {
    const line = job("publish")
      .body.find((line) => /^ {4}if:/.test(line))
      .replace(/^ {4}if: /, "");
    expect(Boolean(runInNewContext(line, context(event, ref, full)))).toBe(want);
  });
});

describe("scoped shards retain their empty-selection guard", () => {
  it.each([...shardedJobs, job("test-server-stream")])(
    "refuses a missing test:shard script in $id before testing",
    ({ id, body }) => {
      const guard = body.findIndex((line) =>
        line.includes("| node scripts/changed-packages.mjs runnable test:shard"),
      );
      const run = body.findIndex(
        (line) => /pnpm .*\btest:shard\b/.test(line) && !line.trim().startsWith("#"),
      );
      expect(guard, id).toBeGreaterThan(-1);
      expect(guard, id).toBeLessThan(run);
    },
  );
});

describe("scoped selection commands", () => {
  /** The `changes` job's gates step, run for real over `scope` and `packages`. */
  const gateLines = (scope, packages) => {
    const command = workflowSteps(job("changes").body.join("\n")).find(
      (step) => step.id === "gates",
    ).command;
    const dir = mkdtempSync(join(tmpdir(), "brand-gates-"));
    try {
      const output = join(dir, "output");
      const result = spawnSync("bash", ["-c", command], {
        cwd: repoRoot,
        encoding: "utf8",
        timeout: 15000,
        env: { ...process.env, SCOPE: scope, PACKAGES: packages, GITHUB_OUTPUT: output },
      });
      expect(result.status, result.stderr).toBe(0);
      return readFileSync(output, "utf8").trim().split("\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const enabledGates = (scope, packages) =>
    gateLines(scope, packages)
      .filter((line) => line.endsWith("=true"))
      .sort();

  it("selects only the customer menu browser shard for a customer menu change", () => {
    expect(enabledGates("packages", "@waitron/customer-menu")).toEqual(["customer_menu=true"]);
    expect(gatesRead(job("test-customer-menu").body)).toEqual(["code", "customer_menu"]);
  });

  it.each(["brand", "packages"])("%s gates select exactly the changed packages", (scope) => {
    expect(
      enabledGates(scope, "@waitron/dashboard @waitron/setup @waitron/till @waitron/ui"),
    ).toEqual(["dashboard=true", "setup=true", "till=true", "ui=true"]);
  });

  it("packages gates leave a changed package's dependents untested", () => {
    expect(enabledGates("packages", "@waitron/db")).toEqual(["heavy=true"]);
  });

  it.each(["test-light-a", "test-light-b"])(
    "%s selects the changed packages without their dependents",
    (id) => {
      const step = workflowSteps(job(id).body.join("\n")).find((entry) =>
        /^Run the light-[ab] shard$/.test(entry.step),
      );
      const record =
        'pnpm() { printf "%s\\n" "$*"; }; node() { if [ "$1" = scripts/run-with-deadline.mjs ]; then shift 4; "$@"; else cat >/dev/null; fi; };\n';
      const command = step.command.replaceAll("${{ needs.changes.outputs.full }}", "false");
      const result = spawnSync("bash", ["-c", record + command], {
        env: {
          ...process.env,
          GITHUB_WORKSPACE: repoRoot,
          SCOPE: "packages",
          PACKAGES: "@waitron/shared @waitron/menu",
        },
        encoding: "utf8",
        timeout: 15000,
      });
      expect(result.status, result.stderr).toBe(0);
      const filters = result.stdout.split("\n")[0].match(/--filter [^!\s]\S*/g);
      expect(filters).toEqual(["--filter @waitron/shared", "--filter @waitron/menu"]);
    },
  );

  it.each([
    [1, false, "!@waitron/server"],
    [1, true, "!@waitron/server"],
    [2, true, "@waitron/server"],
  ])("typechecks member %i with hosted deadline=%s", (shard, hosted, filter) => {
    const jobSteps = workflowSteps(job("typecheck").body.join("\n"));
    const steps = jobSteps.filter(({ command }) => /\btypecheck\b/.test(command));
    expect(jobSteps[0].if).toBe("runner.environment == 'github-hosted'");
    expect(steps).toHaveLength(1);
    expect(steps[0].if).toBeUndefined();
    const context = routingContext();
    context.matrix.shard = shard;
    const filterExpression = steps[0].env.TYPECHECK_FILTER;
    const result = spawnSync("bash", ["-eo", "pipefail"], {
      encoding: "utf8",
      timeout: 3000,
      env: {
        ...process.env,
        TYPECHECK_FILTER: filterExpression ? expressionValue(filterExpression, context) : "",
      },
      input: [
        `pnpm() { printf 'pnpm <%s>\\n' "$*"; return 42; }`,
        `node() { printf 'wrapper <%s>\\n' "$*"; shift 3; "$@"; }`,
        "date() { echo 1000; }",
        hosted
          ? `export "$(GITHUB_ENV=/dev/stdout; ${jobSteps[0].command})"`
          : "unset TYPECHECK_DEADLINE_AT",
        "date() { echo 1025; }",
        steps[0].command,
      ].join("\n"),
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(42);
    const args = `-r --filter ${filter} --fail-if-no-match typecheck`;
    expect(result.stdout.match(/^pnpm <.*>$/gm)).toEqual([`pnpm <${args}>`]);
    expect(result.stdout.match(/^wrapper .*$/gm) ?? []).toEqual(
      hosted ? [`wrapper <scripts/run-with-deadline.mjs 255 -- pnpm ${args}>`] : [],
    );
  });

  // The gates step runs for real, and its answers feed the test-ui job's condition, its shard
  // step and its package check, as they would in a run.
  it.each([
    ["brand", "@waitron/ui", ["@waitron/ui"]],
    ["brand", "@waitron/dashboard @waitron/setup @waitron/till @waitron/ui", ["@waitron/ui"]],
    ["packages", "@waitron/ui", ["@waitron/ui"]],
    ["packages", "@waitron/ui-core", ["@waitron/ui-core"]],
    ["packages", "@waitron/db @waitron/ui-core", ["@waitron/ui-core"]],
    ["packages", "@waitron/ui-core @waitron/ui", ["@waitron/ui", "@waitron/ui-core"]],
    ["packages", "@waitron/dashboard", []],
    ["global", "", ["@waitron/ui", "@waitron/ui-core"]],
  ])("%s scope over %j executes the intended UI tests", (scope, packages, want) => {
    const outputs = {
      code: "true",
      full: "false",
      ...Object.fromEntries(gateLines(scope, packages).map((line) => line.split("="))),
    };
    const needs = { changes: { outputs } };
    expect(jobCondition(job("test-ui").body, { needs })).toBe(want.length > 0);
    if (want.length === 0) return;
    const expand = (text) =>
      text.replace(/\$\{\{ needs\.changes\.outputs\.(\w+) \}\}/g, (_, name) => outputs[name]);
    const ui = workflowSteps(job("test-ui").body.join("\n"));
    const step = ui.find((entry) => entry.step === "Run the ui shard");
    const env = Object.fromEntries(
      Object.entries(step.env).map(([name, value]) => [name, expand(value)]),
    );
    const record =
      'pnpm() { :; }; node() { case "$*" in *run-with-deadline*) printf "%s\\n" "$*";; esac; };\n';
    const result = spawnSync("bash", ["-c", record + expand(step.command)], {
      env: { ...process.env, GITHUB_WORKSPACE: repoRoot, ...env },
      encoding: "utf8",
      timeout: 15000,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.match(/--filter @waitron\/[a-z-]+/g)).toEqual(
      want.map((name) => `--filter ${name}`),
    );
    const packageCheck = ui.find((entry) => /ui-core test:package/.test(entry.command ?? ""));
    expect(Boolean(runInNewContext(packageCheck.if, { needs }))).toBe(
      want.includes("@waitron/ui-core"),
    );
  });
});

const PRODUCER_SETTINGS = [
  "WAITRON_PRODUCER_NAME",
  "WAITRON_PRODUCER_TAX_ID",
  "WAITRON_PRODUCER_ADDRESS",
];
const PRODUCER_VALUES = {
  WAITRON_PRODUCER_NAME: "PRODUCER PERSON",
  WAITRON_PRODUCER_TAX_ID: "00000000T",
  WAITRON_PRODUCER_ADDRESS: "1 Example Street, 00000 Nowhere (Province), Spain",
};
const PRODUCER_EMPTY_STEP = "Refuse to publish without the producer's three settings";
const PRODUCER_CHANGE_STEP = "Refuse a change of the producer's tax number that nobody allowed";
const PRODUCER_LOAD_STEP = "Build the app image for checking";
const PRODUCER_CHECK_STEP = "Check the producer's settings inside the built image";
const PRODUCER_VALID_STEP =
  "Run the box's own checks of the producer's settings in the built image";

/**
 * The publish job's steps in order: each one's lines, its `name:` and its `run: |` script,
 * dedented. Weaker than GitHub: expressions in `env:` and `with:` are read as text.
 */
function publishSteps() {
  return jobSteps("publish");
}

/** One job's steps, read as `publishSteps` reads the publish job's. */
function jobSteps(id) {
  const body = job(id).body;
  const stepsAt = body.findIndex((line) => /^ {4}steps:\s*$/.test(line));
  if (stepsAt === -1) throw new Error(`the \`${id}\` job has no \`steps:\``);
  const starts = [];
  for (let at = stepsAt + 1; at < body.length; at++) if (/^ {6}- /.test(body[at])) starts.push(at);
  return starts.map((start, index) => {
    const step = body.slice(start, starts[index + 1] ?? body.length);
    const name =
      step
        .find((line, at) => (at === 0 || /^ {8}\S/.test(line)) && /^(- )?name: /.test(line.trim()))
        ?.trim()
        .replace(/^(- )?name: /, "") ?? null;
    const runAt = step.findIndex((line) => /^ {8}run: \|\s*$/.test(line));
    const script = [];
    if (runAt !== -1)
      for (const line of step.slice(runAt + 1)) {
        if (line.trim() !== "" && !line.startsWith(" ".repeat(10))) break;
        script.push(line.slice(10));
      }
    const envOf = (key) =>
      step
        .find((line) => new RegExp(`^ {10}${key}: `).test(line))
        ?.replace(new RegExp(`^ {10}${key}: `), "")
        .trim();
    return { step, text: step.join("\n"), name, script: script.join("\n"), envOf };
  });
}

function publishStepNamed(name) {
  const named = publishSteps().filter((step) => step.name === name);
  if (named.length !== 1)
    throw new Error(`the \`publish\` job has ${named.length} steps named "${name}", not one`);
  return named[0];
}

/** A build step's `with:` block, one line per key or list entry, its comments dropped. */
const withBlock = (step) => {
  const at = step.step.findIndex((line) => /^ {8}with:\s*$/.test(line));
  if (at === -1) throw new Error(`the step "${step.name}" has no \`with:\``);
  const block = [];
  for (const line of step.step.slice(at + 1)) {
    if (line.trim() !== "" && !line.startsWith(" ".repeat(10))) break;
    if (line.trim() !== "" && !/^\s*#/.test(line)) block.push(line);
  }
  return block;
};

function runPublishScript(script, env, bin, timeout = 30_000) {
  return spawnSync("bash", ["-c", script], {
    encoding: "utf8",
    timeout,
    env: { PATH: bin ? `${bin}:${process.env.PATH}` : process.env.PATH, HOME: tmpdir(), ...env },
  });
}

describe("the publish job carries the producer's settings into the image", () => {
  const steps = publishSteps();
  const appBuilds = steps.filter(
    (step) =>
      /uses: docker\/build-push-action@/.test(step.text) &&
      /^ {10}file: deploy\/Dockerfile$/m.test(step.text) &&
      !/target:/.test(step.text),
  );

  it("passes the three secrets to both app builds, which differ only in load, push and tags", () => {
    expect(appBuilds.map((step) => step.name)).toEqual([PRODUCER_LOAD_STEP, "Publish to GHCR"]);
    const [load, push] = appBuilds.map(withBlock);
    for (const block of [load, push]) {
      expect(block).toContain("            WAITRON_BUILD_ID=${{ github.sha }}");
      for (const setting of PRODUCER_SETTINGS)
        expect(block).toContain(`            ${setting}=\${{ secrets.${setting} }}`);
    }
    expect(load).toContain("          load: true");
    expect(load.join("\n")).not.toMatch(/push: true/);
    expect(push).toContain("          push: true");
    expect(push).toContain("          tags: ${{ steps.tags.outputs.tags }}");
    expect(push.join("\n")).not.toMatch(/load: true/);
    const shared = (block) => block.filter((line) => !/^ {10}(load|push|tags):/.test(line));
    expect(shared(load)).toEqual(shared(push));
  });

  it("passes them to neither the print-agent build nor image-smoke", () => {
    const agent = steps.filter((step) => /target: print-agent/.test(step.text));
    expect(agent).toHaveLength(1);
    expect(agent[0].text).not.toMatch(/WAITRON_PRODUCER_/);
    const smoke = readFileSync(join(repoRoot, ".github", "workflows", "image-smoke.yml"), "utf8");
    expect(smoke).toContain("docker/build-push-action");
    expect(smoke).not.toMatch(/WAITRON_PRODUCER_/);
  });

  it("checks, guards, builds, compares and only then pushes", () => {
    const at = (name) => steps.findIndex((step) => step.name === name);
    const order = [
      PRODUCER_EMPTY_STEP,
      "Work out the tags to publish",
      PRODUCER_CHANGE_STEP,
      PRODUCER_LOAD_STEP,
      PRODUCER_CHECK_STEP,
      PRODUCER_VALID_STEP,
      "Publish the print-agent image to GHCR",
      "Publish to GHCR",
    ].map(at);
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The image the comparison runs is the one the load build tagged.
    const loadTags = withBlock(appBuilds[0]).find((line) => /^ {10}tags: /.test(line));
    const checked = publishStepNamed(PRODUCER_CHECK_STEP).envOf("CHECK_IMAGE");
    expect(checked).toMatch(/^\S+$/);
    expect(loadTags).toBe(`          tags: ${checked}`);
    expect(publishStepNamed(PRODUCER_VALID_STEP).envOf("CHECK_IMAGE")).toBe(checked);
  });

  it("asks main-tag-guard.sh under a time limit, and reads `:main`'s settings from its hand-back", () => {
    const tagsStep = publishStepNamed("Work out the tags to publish");
    expect(tagsStep.script).toMatch(/decision=\$\(timeout \d+ scripts\/main-tag-guard\.sh /);
    const out = tagsStep.envOf("MAIN_TAG_GUARD_ENV_OUT");
    expect(out).toMatch(/^\$\{\{ runner\.temp \}\}\/\S+$/);
    expect(publishStepNamed(PRODUCER_CHANGE_STEP).envOf("MAIN_IMAGE_ENV")).toBe(out);
  });

  describe("the empty-secret check", () => {
    const step = () => publishStepNamed(PRODUCER_EMPTY_STEP);

    it("reads each setting from its secret", () => {
      for (const setting of PRODUCER_SETTINGS)
        expect(step().envOf(setting)).toBe(`\${{ secrets.${setting} }}`);
    });

    it("passes all three set, printing lengths and never a value", () => {
      const result = runPublishScript(step().script, PRODUCER_VALUES);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("WAITRON_PRODUCER_ADDRESS: 49 characters");
      for (const value of Object.values(PRODUCER_VALUES))
        expect(result.stdout + result.stderr).not.toContain(value);
    });

    it.each(PRODUCER_SETTINGS)("fails when %s is empty", (setting) => {
      const result = runPublishScript(step().script, { ...PRODUCER_VALUES, [setting]: "" });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(setting);
    });
  });

  describe("the tax-number change guard", () => {
    const step = () => publishStepNamed(PRODUCER_CHANGE_STEP);
    const OTHER = "11111111H";
    const NUMBER = PRODUCER_VALUES.WAITRON_PRODUCER_TAX_ID;
    const carried = (value) => `WAITRON_PRODUCER_TAX_ID=${value}\n`;
    const run = ({ published, allowed = "", ref = "refs/heads/main", taxId = NUMBER }) => {
      const dir = mkdtempSync(join(tmpdir(), "producer-change-"));
      try {
        const file = join(dir, "main.env");
        if (published !== undefined) writeFileSync(file, published);
        return runPublishScript(step().script, {
          MAIN_IMAGE_ENV: file,
          REF: ref,
          WAITRON_PRODUCER_TAX_ID: taxId,
          WAITRON_PRODUCER_CHANGE_ALLOWED: allowed,
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("reads the new number from its secret and the allowance from a repository variable", () => {
      expect(step().envOf("WAITRON_PRODUCER_TAX_ID")).toBe(
        "${{ secrets.WAITRON_PRODUCER_TAX_ID }}",
      );
      expect(step().envOf("WAITRON_PRODUCER_CHANGE_ALLOWED")).toBe(
        "${{ vars.WAITRON_PRODUCER_CHANGE_ALLOWED }}",
      );
    });

    it("passes when `:main` carries no tax number, or nothing is published", () => {
      expect(run({ published: "PATH=/usr/bin\nWAITRON_BUILD_ID=abc\n" }).status).toBe(0);
      expect(run({ published: "" }).status).toBe(0);
    });

    it("passes when `:main` carries the same tax number", () => {
      const result = run({
        published: `WAITRON_PRODUCER_TAX_ID=${PRODUCER_VALUES.WAITRON_PRODUCER_TAX_ID}\n`,
      });
      expect(result.status, result.stderr).toBe(0);
    });

    it("fails on a different tax number, printing neither", () => {
      const result = run({ published: `WAITRON_PRODUCER_TAX_ID=${OTHER}\n` });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("WAITRON_PRODUCER_CHANGE_ALLOWED");
      expect(result.stdout + result.stderr).not.toContain(OTHER);
      expect(result.stdout + result.stderr).not.toContain(PRODUCER_VALUES.WAITRON_PRODUCER_TAX_ID);
    });

    it("passes a different tax number when the variable holds the new one", () => {
      const result = run({
        published: `WAITRON_PRODUCER_TAX_ID=${OTHER}\n`,
        allowed: PRODUCER_VALUES.WAITRON_PRODUCER_TAX_ID,
      });
      expect(result.status, result.stderr).toBe(0);
    });

    it("fails a different tax number when the variable holds any other value", () => {
      expect(
        run({ published: `WAITRON_PRODUCER_TAX_ID=${OTHER}\n`, allowed: OTHER }).status,
      ).not.toBe(0);
    });

    it("fails when there is no read of `:main` to compare with", () => {
      expect(run({ published: undefined }).status).not.toBe(0);
    });

    it("passes the same number spelled with blanks on `:main`'s side", () => {
      const result = run({ published: carried(`  ${NUMBER}\t`) });
      expect(result.status, result.stderr).toBe(0);
    });

    it("passes the same number spelled with blanks on the secret's side", () => {
      const result = run({ published: carried(NUMBER), taxId: `  ${NUMBER} ` });
      expect(result.status, result.stderr).toBe(0);
    });

    it("passes an allowed change whose variable or secret is spelled with blanks", () => {
      const onVariable = run({ published: carried(OTHER), allowed: ` ${NUMBER} ` });
      expect(onVariable.status, onVariable.stderr).toBe(0);
      const onSecret = run({ published: carried(OTHER), taxId: ` ${NUMBER} `, allowed: NUMBER });
      expect(onSecret.status, onSecret.stderr).toBe(0);
    });

    it("still fails a genuinely different number spelled with blanks, printing neither", () => {
      for (const result of [
        run({ published: carried(`  ${OTHER} `) }),
        run({ published: carried(OTHER), taxId: `  ${NUMBER} ` }),
      ]) {
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain("WAITRON_PRODUCER_CHANGE_ALLOWED");
        expect(result.stdout + result.stderr).not.toContain(OTHER);
        expect(result.stdout + result.stderr).not.toContain(NUMBER);
      }
    });

    it("fails a secret of blanks alone against a published number when nothing allows it", () => {
      expect(run({ published: carried(OTHER), taxId: "   " }).status).not.toBe(0);
    });

    // Taken from JavaScript's own trim, which a shell's [[:space:]] does not match.
    const blanks = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter(
      (character) => character.trim() === "",
    );
    const named = (character) => `U+${character.charCodeAt(0).toString(16).padStart(4, "0")}`;

    it.each(blanks.map((blank) => [named(blank), blank]))(
      "treats %s as a blank on either side, because a box's trim strips it",
      (name, blank) => {
        const padded = `${blank}${NUMBER}${blank}`;
        const secret = run({ published: carried(NUMBER), taxId: padded });
        expect(secret.status, `${name} on the secret: ${secret.stderr}`).toBe(0);
        // A line break cannot sit inside the line a published value is read from.
        if (blank === "\n") return;
        const published = run({ published: carried(padded) });
        expect(published.status, `${name} on :main: ${published.stderr}`).toBe(0);
      },
    );

    it.each(["​", "\u0085", "᠎"])(
      "does not treat %j as a blank, because a box's trim keeps it",
      (kept) => {
        const result = run({ published: carried(NUMBER), taxId: `${kept}${NUMBER}${kept}` });
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain("WAITRON_PRODUCER_CHANGE_ALLOWED");
      },
    );
  });

  // Main's path is main-tag-guard.sh, whose suite covers the read; a release tag reads directly.
  describe("the tags step on a release tag", () => {
    const bin = mkdtempSync(join(tmpdir(), "producer-tag-bin-"));
    afterAll(() => rmSync(bin, { recursive: true, force: true }));
    writeFileSync(
      join(bin, "docker"),
      '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/docker.args"\n' +
        'printf \'%s\' "$STUB_STDOUT"\nprintf \'%s\' "$STUB_STDERR" >&2\nexit "${STUB_STATUS:-0}"\n',
    );
    // macOS has no `timeout`; this stands in for it and records that the read ran under one.
    writeFileSync(
      join(bin, "timeout"),
      '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/timeout.args"\nshift\nexec "$@"\n',
    );
    for (const name of ["docker", "timeout"]) chmodSync(join(bin, name), 0o755);
    const run = (docker) => {
      const dir = mkdtempSync(join(tmpdir(), "producer-tag-"));
      try {
        const out = join(dir, "main-image.env");
        writeFileSync(join(dir, "output"), "");
        const result = spawnSync(
          "bash",
          ["-c", publishStepNamed("Work out the tags to publish").script],
          {
            cwd: repoRoot,
            encoding: "utf8",
            timeout: 30_000,
            env: {
              PATH: `${bin}:${process.env.PATH}`,
              HOME: tmpdir(),
              OWNER: "Example",
              REF: "refs/tags/v1.2.3",
              SHA: "a".repeat(40),
              REPOSITORY: "example/waitron",
              GITHUB_OUTPUT: join(dir, "output"),
              MAIN_TAG_GUARD_ENV_OUT: out,
              STUB_DIR: dir,
              STUB_STDOUT: docker.stdout ?? "",
              STUB_STDERR: docker.stderr ?? "",
              STUB_STATUS: String(docker.status ?? 0),
            },
          },
        );
        const read = (name) =>
          existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null;
        return {
          ...result,
          handBack: read("main-image.env"),
          dockerArgs: read("docker.args") ?? "",
          timeoutArgs: read("timeout.args") ?? "",
          output: read("output"),
        };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("reads `:main`'s settings once, under a time limit, and still tags the release", () => {
      const result = run({ stdout: "WAITRON_PRODUCER_TAX_ID=00000000T\n" });
      expect(result.status, result.stderr).toBe(0);
      expect(result.handBack).toContain("WAITRON_PRODUCER_TAX_ID=00000000T");
      expect(result.dockerArgs.trim().split("\n")).toHaveLength(1);
      expect(result.dockerArgs).toContain("ghcr.io/example/waitron:main");
      expect(result.timeoutArgs).toMatch(/^\d+ scripts\/published-image-env\.sh /);
      expect(result.output).toContain(
        "tags=ghcr.io/example/waitron:sha-aaaaaaa,ghcr.io/example/waitron:1.2.3",
      );
    });

    it("hands back an empty file when nothing is published under `:main` yet", () => {
      const result = run({
        stderr: "ERROR: ghcr.io/example/waitron:main: not found",
        status: 1,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.handBack).toBe("");
    });

    it("fails the step when the registry refuses the read", () => {
      const result = run({ stderr: "ERROR: 403 Forbidden", status: 1 });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("403 Forbidden");
      expect(result.output).not.toContain("tags=");
    });
  });

  describe("the in-image comparison", () => {
    const step = () => publishStepNamed(PRODUCER_CHECK_STEP);
    // `docker run … printenv NAME` answered from the environment the stub is given, prefixed INSIDE_.
    const bin = mkdtempSync(join(tmpdir(), "producer-check-bin-"));
    afterAll(() => rmSync(bin, { recursive: true, force: true }));
    writeFileSync(
      join(bin, "docker"),
      '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$DOCKER_ARGS"\nname="INSIDE_${!#}"\n' +
        '[ -n "${!name+set}" ] || exit 1\nprintf \'%s\\n\' "${!name}"\n',
    );
    chmodSync(join(bin, "docker"), 0o755);
    const run = (inside) => {
      const dir = mkdtempSync(join(tmpdir(), "producer-check-"));
      try {
        const args = join(dir, "docker.args");
        const result = runPublishScript(
          step().script,
          {
            ...PRODUCER_VALUES,
            CHECK_IMAGE: "waitron:check",
            DOCKER_ARGS: args,
            ...Object.fromEntries(Object.entries(inside).map(([k, v]) => [`INSIDE_${k}`, v])),
          },
          bin,
        );
        return { ...result, dockerArgs: existsSync(args) ? readFileSync(args, "utf8") : "" };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("reads each secret", () => {
      for (const setting of PRODUCER_SETTINGS)
        expect(step().envOf(setting)).toBe(`\${{ secrets.${setting} }}`);
    });

    it("reads the image under an outer timeout", () => {
      expect(step().script).toMatch(/\$\(timeout \d+ docker run /);
    });

    it("passes when the image carries each secret exactly, printing no value", () => {
      const result = run(PRODUCER_VALUES);
      expect(result.status, result.stderr).toBe(0);
      expect(result.dockerArgs).toContain("waitron:check");
      for (const setting of PRODUCER_SETTINGS) expect(result.dockerArgs).toContain(setting);
      for (const value of Object.values(PRODUCER_VALUES))
        expect(result.stdout + result.stderr).not.toContain(value);
    });

    it.each(PRODUCER_SETTINGS)(
      "fails when %s inside the image differs, printing neither",
      (setting) => {
        const result = run({ ...PRODUCER_VALUES, [setting]: "SOMETHING ELSE" });
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain(setting);
        expect(result.stdout + result.stderr).not.toContain("SOMETHING ELSE");
        expect(result.stdout + result.stderr).not.toContain(PRODUCER_VALUES[setting]);
      },
    );

    it("fails when a setting is missing from the image", () => {
      const rest = { ...PRODUCER_VALUES };
      delete rest.WAITRON_PRODUCER_ADDRESS;
      const result = run(rest);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(
        "could not read WAITRON_PRODUCER_ADDRESS inside the built image (exit 1)",
      );
    });
  });

  describe("the box's own checks, run in the built image", () => {
    const step = () => publishStepNamed(PRODUCER_VALID_STEP);
    // Only this step's shape is tested here; what the program itself answers is tested against the
    // real bundle in `apps/server/src/bin.commands.test.ts`.
    const bin = mkdtempSync(join(tmpdir(), "producer-valid-bin-"));
    afterAll(() => rmSync(bin, { recursive: true, force: true }));
    writeFileSync(
      join(bin, "docker"),
      [
        "#!/usr/bin/env bash",
        'printf \'%s\\n\' "$*" >> "$DOCKER_ARGS"',
        "printf '%s' \"$STUB_STDOUT\"",
        "printf '%s' \"$STUB_STDERR\" >&2",
        'exit "$STUB_STATUS"',
        "",
      ].join("\n"),
    );
    chmodSync(join(bin, "docker"), 0o755);
    const run = ({ status = 0, stdout = "", stderr = "" } = {}) => {
      const dir = mkdtempSync(join(tmpdir(), "producer-valid-"));
      try {
        const args = join(dir, "docker.args");
        const result = runPublishScript(
          step().script,
          {
            CHECK_IMAGE: "waitron:check",
            DOCKER_ARGS: args,
            STUB_STATUS: String(status),
            STUB_STDOUT: stdout,
            STUB_STDERR: stderr,
          },
          bin,
        );
        return { ...result, dockerArgs: existsSync(args) ? readFileSync(args, "utf8") : "" };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("runs the loaded image's own entry, without a pull or a network, under a time limit", () => {
      expect(step().envOf("CHECK_IMAGE")).toMatch(/^\S+$/);
      expect(step().script).toMatch(/^timeout \d+ docker run /m);
      expect(step().text).not.toMatch(/secrets\./);
    });

    // Text only: image-smoke builds the image, but nothing in a pull request runs this command in it.
    it("names the server program the build bundles and the image copies, and no separate one", () => {
      const build = JSON.parse(
        readFileSync(join(repoRoot, "apps", "server", "package.json"), "utf8"),
      ).scripts.build;
      expect(build.split(" ")).toContain("src/bin.ts=dist/server.js");
      expect(build).not.toContain("producer-check");
      const copies = (
        readFileSync(join(repoRoot, "deploy", "Dockerfile"), "utf8").match(
          /^COPY\b(?:[^\n]*\\\n)*[^\n]*/gm,
        ) ?? []
      ).map((copy) => copy.replace(/\\\n\s*/g, " ").split(/\s+/));
      const copied = (source, target) =>
        copies.some((words) => words.includes(source) && words.at(-1) === target);
      expect(copied("/src/apps/server/dist/server.js", "/app/")).toBe(true);
      expect(copied("/src/apps/server/dist/producer-check.js", "/app/")).toBe(false);
      expect(
        copied(
          "/src/apps/server/dist/producer-check.js.NOTICES.txt",
          "/app/third-party/npm/server/",
        ),
      ).toBe(false);
    });

    it("passes on the container's 0, running exactly the image's program with no pull or network", () => {
      const result = run({ stdout: "verifactu: the settings pass\n" });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("verifactu: the settings pass");
      expect(result.dockerArgs.trim().split(" ")).toEqual([
        "run",
        "--rm",
        "--pull",
        "never",
        "--network",
        "none",
        "--entrypoint",
        "node",
        "waitron:check",
        "/app/server.js",
        "check-producer",
      ]);
    });

    it("fails on the container's refusal and leaves its words in the log", () => {
      const result = run({ status: 1, stderr: "verifactu: sif.producer_unset\n" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("verifactu: sif.producer_unset");
    });
  });
});

const RELEASE_SOURCE_STEP = "Read the release tag and check its source branch";
const RELEASE_CHECK_STEP = "Check the release inside the built image";
const RELEASE_UNPUBLISHED_STEP = "Refuse a release version the registry already holds";
const AGENT_PUSH_STEP = "Publish the print-agent image to GHCR";
const TUNNEL_PUSH_STEP = "Publish the tunnel image to GHCR";
const ON_A_RELEASE_TAG = "        if: startsWith(github.ref, 'refs/tags/v')";

describe("the publish job on a release tag", () => {
  const steps = publishSteps();
  const at = (name) => steps.findIndex((step) => step.name === name);
  const builds = steps.filter((step) => /uses: docker\/build-push-action@/.test(step.text));
  const stubBin = (prefix, files) => {
    const bin = mkdtempSync(join(tmpdir(), prefix));
    afterAll(() => rmSync(bin, { recursive: true, force: true }));
    for (const [name, body] of Object.entries(files)) {
      writeFileSync(join(bin, name), body);
      chmodSync(join(bin, name), 0o755);
    }
    return bin;
  };
  // macOS has no `timeout`; this stands in for it and records each command it was given.
  const TIMEOUT_STUB =
    '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/timeout.args"\nshift\n' +
    'if [ "$1" = scripts/main-tag-guard.sh ]; then echo hold; exit 0; fi\nexec "$@"\n';

  describe("the tags step", () => {
    const bin = stubBin("release-tags-bin-", {
      docker: '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/docker.args"\nexit 0\n',
      timeout: TIMEOUT_STUB,
    });
    const run = (ref) => {
      const dir = mkdtempSync(join(tmpdir(), "release-tags-"));
      try {
        writeFileSync(join(dir, "output"), "");
        const result = runPublishScript(
          publishStepNamed("Work out the tags to publish").script,
          {
            OWNER: "Example",
            REF: ref,
            SHA: "a".repeat(40),
            REPOSITORY: "example/waitron",
            GITHUB_OUTPUT: join(dir, "output"),
            MAIN_TAG_GUARD_ENV_OUT: join(dir, "main-image.env"),
            STUB_DIR: dir,
          },
          bin,
        );
        const read = (name) =>
          existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
        return { ...result, output: read("output"), dockerArgs: read("docker.args") };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const outputs = (output) =>
      Object.fromEntries(
        output
          .split("\n")
          .filter((line) => line.includes("="))
          .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
      );

    it("hands on the tag's version without its `v`, and the image it will publish", () => {
      const result = run("refs/tags/v1.20.3");
      expect(result.status, result.stderr).toBe(0);
      expect(outputs(result.output)).toMatchObject({
        release_version: "1.20.3",
        release_image: "ghcr.io/example/waitron:1.20.3",
        tunnel_tags:
          "ghcr.io/example/waitron-tunnel:sha-aaaaaaa,ghcr.io/example/waitron-tunnel:1.20.3",
      });
    });

    it("hands on the full release candidate version for publication", () => {
      const result = run("refs/tags/v1.20.3-rc.1");
      expect(result.status, result.stderr).toBe(0);
      expect(outputs(result.output)).toMatchObject({
        release_version: "1.20.3-rc.1",
        release_image: "ghcr.io/example/waitron:1.20.3-rc.1",
      });
    });

    it("hands on an empty version on main", () => {
      const result = run("refs/heads/main");
      expect(result.status, result.stderr).toBe(0);
      expect(outputs(result.output)).toMatchObject({ release_version: "", release_image: "" });
    });

    it.each(["v1.2.3-rc1", "v01.2.3", "v1.2", "v1.2.3.4", "vx.y.z", `v1.2.${"9".repeat(50)}`])(
      "refuses the tag %s before reading the registry or naming any tag",
      (tag) => {
        const result = run(`refs/tags/${tag}`);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(tag);
        expect(result.dockerArgs).toBe("");
        expect(result.output).not.toContain("tags=");
      },
    );
  });

  it("passes the tag's version to both app builds and the print-agent build", () => {
    const buildsWithVersion = builds.filter((step) => step.name !== TUNNEL_PUSH_STEP);
    expect(buildsWithVersion.map((step) => step.name)).toEqual([
      PRODUCER_LOAD_STEP,
      AGENT_PUSH_STEP,
      "Publish to GHCR",
    ]);
    for (const build of buildsWithVersion)
      expect(withBlock(build), build.name).toContain(
        "            WAITRON_RELEASE_VERSION=${{ steps.tags.outputs.release_version }}",
      );
  });

  describe("the release source step", () => {
    const step = () => publishStepNamed(RELEASE_SOURCE_STEP);

    it("runs on a release tag only, before the first build, bounded as a checkout is", () => {
      expect(step().step).toContain(ON_A_RELEASE_TAG);
      expect(at(RELEASE_SOURCE_STEP)).toBeGreaterThan(-1);
      expect(at(RELEASE_SOURCE_STEP)).toBeLessThan(steps.indexOf(builds[0]));
      expect(step().step.some((line) => /^ {8}timeout-minutes: [1-9]\d*$/.test(line))).toBe(true);
      expect(step().envOf("GIT_HTTP_LOW_SPEED_LIMIT")).toMatch(/^[1-9]\d*$/);
      expect(step().envOf("GIT_HTTP_LOW_SPEED_TIME")).toMatch(/^[1-9]\d*$/);
      expect(step().script).toMatch(/timeout \d+ git fetch /);
    });

    describe("against a real repository", () => {
      const bin = stubBin("release-source-bin-", {
        timeout: TIMEOUT_STUB,
        gh: `#!/usr/bin/env bash
[ "$1 $2" = 'api repos/{owner}/{repo}/rules/branches/maintenance%2F1.x?per_page=100' ] || exit 1
printf '%s\n' "$2" >> "$STUB_DIR/rules.calls"
if [ "$RULES_MODE" = retry ] && [ "$(wc -l < "$STUB_DIR/rules.calls")" -eq 1 ]; then exit 1; fi
if [ "$RULES_MODE" = unavailable ]; then exit 1; fi
if [ "$RULES_MODE" = empty ]; then echo '[]'; exit 0; fi
echo '[{"type":"creation"},{"type":"deletion"},{"type":"non_fast_forward"},{"type":"pull_request"},{"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":true,"required_status_checks":[{"context":"ci"}]}}]'
`,
      });
      const root = mkdtempSync(join(tmpdir(), "release-on-main-"));
      afterAll(() => rmSync(root, { recursive: true, force: true }));
      const gitEnv = {
        PATH: process.env.PATH,
        HOME: root,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_AUTHOR_NAME: "Example",
        GIT_AUTHOR_EMAIL: "example@example.invalid",
        GIT_COMMITTER_NAME: "Example",
        GIT_COMMITTER_EMAIL: "example@example.invalid",
      };
      const git = (cwd, ...args) => {
        const result = spawnSync("git", args, { cwd, encoding: "utf8", env: gitEnv });
        if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
        return result.stdout.trim();
      };
      const origin = join(root, "origin");
      mkdirSync(origin);
      git(origin, "init", "-q", "-b", "main");
      git(origin, "commit", "-q", "--allow-empty", "-m", "one");
      const tagged = git(origin, "rev-parse", "HEAD");
      for (const message of ["two", "three"])
        git(origin, "commit", "-q", "--allow-empty", "-m", message);
      git(origin, "checkout", "-q", "-b", "side", tagged);
      git(origin, "commit", "-q", "--allow-empty", "-m", "off main");
      const offMain = git(origin, "rev-parse", "HEAD");
      git(origin, "branch", "maintenance/1.x", offMain);
      git(origin, "checkout", "-q", "maintenance/1.x");
      git(origin, "commit", "-q", "--allow-empty", "-m", "advanced branch tip");
      git(origin, "checkout", "-q", "main");
      git(origin, "tag", "v1.2.0", tagged);
      git(origin, "tag", "-a", "v1.2.3", tagged, "-m", "Waitron 1.2.3");
      git(origin, "tag", "-a", "v1.2.4-rc.1", tagged, "-m", "Waitron prerelease 1.2.4-rc.1");
      git(origin, "tag", "-a", "v1.2.4", tagged, "-m", "Waitron prerelease 1.2.4");
      git(origin, "tag", "-a", "v1.2.4-rc.2", tagged, "-m", "Waitron 1.2.4-rc.2");
      git(origin, "tag", "-a", "v1.2.5", offMain, "-m", "Waitron 1.2.5");
      git(origin, "tag", "-a", "v1.2.6", tagged, "-m", "Waitron prerelease 1.2.7");
      git(origin, "tag", "v1.2.7", tagged);
      git(origin, "tag", "-a", "v1.2.8", tagged, "-m", "Waitron 1.2.8", "-m", "Extra text");
      git(origin, "tag", "-a", "v1.2.9", "v1.2.3", "-m", "Waitron 1.2.9");

      const run = (sha, tag = "v1.2.3", { rules = "empty", shallow = false } = {}) => {
        const dir = mkdtempSync(join(root, "run-"));
        const remote = join(dir, "remote");
        const work = join(dir, "work");
        git(root, "clone", "-q", "--bare", "--shared", "--no-tags", origin, remote);
        git(remote, "fetch", "-q", "--no-tags", origin, "tag", "v1.2.0", "tag", tag);
        const output = join(dir, "output");
        mkdirSync(work);
        writeFileSync(output, "");
        git(work, "init", "-q");
        git(work, "remote", "add", "origin", `file://${remote}`);
        git(work, "fetch", "-q", "--no-tags", ...(shallow ? ["--depth", "1"] : []), "origin", sha);
        git(work, "checkout", "-q", "--detach", sha);
        git(work, "tag", tag, sha);
        for (const file of [
          "release/release-source.mjs",
          "box/release-list.mjs",
          "box/upgrades/contracts.mjs",
          "is-main-script.mjs",
        ]) {
          mkdirSync(dirname(join(work, "scripts", file)), { recursive: true });
          writeFileSync(join(work, "scripts", file), readFileSync(join(repoRoot, "scripts", file)));
        }
        const result = spawnSync("bash", ["-c", step().script], {
          cwd: work,
          encoding: "utf8",
          timeout: 30_000,
          env: {
            ...gitEnv,
            PATH: `${bin}:${process.env.PATH}`,
            GITHUB_SHA: sha,
            GITHUB_REF: `refs/tags/${tag}`,
            GITHUB_REF_NAME: tag,
            GITHUB_OUTPUT: output,
            STUB_DIR: dir,
            RULES_MODE: rules,
          },
        });
        return {
          ...result,
          timeoutArgs: readFileSync(join(dir, "timeout.args"), "utf8"),
          rulesCalls: existsSync(join(dir, "rules.calls"))
            ? readFileSync(join(dir, "rules.calls"), "utf8").trim().split("\n").length
            : 0,
          output: readFileSync(output, "utf8"),
        };
      };

      it("admits a tag still held by a protected branch after a failed rules request", () => {
        const result = run(offMain, "v1.2.5", { rules: "retry" });
        expect(result.status, result.stderr).toBe(0);
        expect(result.rulesCalls).toBe(2);
        expect(result.output).toContain("release_maintenance=true\n");
      });

      it("refuses a shallow history even with a protected maintenance branch", () => {
        const result = run(offMain, "v1.2.5", { rules: "protected", shallow: true });
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("full Git history");
        expect(result.output).toBe("");
      });

      it("passes a tag on a commit of main behind its tip", () => {
        const result = run(tagged);
        expect(result.status, result.stderr).toBe(0);
        expect(result.timeoutArgs).toMatch(/^\d+ git fetch /);
      });

      it.each(["empty", "unavailable"])(
        "refuses a tag without branch protection evidence (%s)",
        (rules) => {
          const result = run(offMain, "v1.2.5", { rules });
          expect(result.status).toBe(1);
          expect(result.stderr).toContain("v1.2.5");
          expect(result.stderr).toContain("not on main or a protected maintenance branch");
          expect(result.output).toBe("");
        },
      );

      it.each([
        ["v1.2.3", "false"],
        ["v1.2.4-rc.1", "true"],
      ])(
        "reads the prerelease flag for %s even when checkout has a lightweight tag",
        (tag, flag) => {
          const result = run(tagged, tag);
          expect(result.status, result.stderr).toBe(0);
          expect(result.output).toContain(`release_prerelease=${flag}\n`);
        },
      );

      it.each([
        ["v1.2.4", "must carry the Waitron release annotation"],
        ["v1.2.4-rc.2", "must carry the Waitron release annotation"],
        ["v1.2.5", "pointing directly to this commit"],
        ["v1.2.6", "must carry the Waitron release annotation"],
        ["v1.2.7", "pointing directly to this commit"],
        ["v1.2.8", "must carry the Waitron release annotation"],
        ["v1.2.9", "pointing directly to this commit"],
      ])(
        "refuses %s when it does not directly annotate this commit with its version",
        (tag, error) => {
          const result = run(tagged, tag);
          expect(result.status).toBe(1);
          expect(result.stderr).toContain(tag);
          expect(result.stderr).toContain(error);
          expect(result.output).toBe("");
        },
      );
    });
  });

  describe("the release check inside the built image", () => {
    const step = () => publishStepNamed(RELEASE_CHECK_STEP);
    const bin = stubBin("release-check-bin-", {
      docker:
        '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/docker.args"\n' +
        'printf \'%s\' "$STUB_STDERR" >&2\nexit "${STUB_STATUS:-0}"\n',
      timeout: TIMEOUT_STUB,
    });
    const run = ({ status = 0, stderr = "" } = {}) => {
      const dir = mkdtempSync(join(tmpdir(), "release-check-"));
      try {
        const result = runPublishScript(
          step().script,
          {
            CHECK_IMAGE: "waitron:check",
            RELEASE_VERSION: "1.2.3",
            STUB_DIR: dir,
            STUB_STATUS: String(status),
            STUB_STDERR: stderr,
          },
          bin,
        );
        const read = (name) =>
          existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
        return { ...result, dockerArgs: read("docker.args"), timeoutArgs: read("timeout.args") };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("runs on a release tag only, on the loaded image, after the checks and before the push", () => {
      expect(step().step).toContain(ON_A_RELEASE_TAG);
      expect(step().envOf("CHECK_IMAGE")).toBe(
        publishStepNamed(PRODUCER_VALID_STEP).envOf("CHECK_IMAGE"),
      );
      expect(step().envOf("RELEASE_VERSION")).toBe("${{ steps.tags.outputs.release_version }}");
      expect(at(RELEASE_CHECK_STEP)).toBeGreaterThan(at(PRODUCER_LOAD_STEP));
      expect(at(RELEASE_CHECK_STEP)).toBeLessThan(at("Publish to GHCR"));
    });

    it("runs the image's own check-release under a time limit, with no pull or network", () => {
      const result = run();
      expect(result.status, result.stderr).toBe(0);
      expect(result.timeoutArgs).toMatch(/^120 docker run /);
      expect(result.dockerArgs.trim().split(" ")).toEqual([
        "run",
        "--rm",
        "--pull",
        "never",
        "--network",
        "none",
        "--entrypoint",
        "node",
        "waitron:check",
        "/app/server.js",
        "check-release",
        "1.2.3",
      ]);
    });

    it("fails on the program's refusal and leaves its words in the log", () => {
      const result = run({ status: 1, stderr: "declaration.missing\n" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("declaration.missing");
    });
  });

  describe("the registry check before the push", () => {
    const step = () => publishStepNamed(RELEASE_UNPUBLISHED_STEP);
    const bin = stubBin("release-unpublished-bin-", {
      docker:
        '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/docker.args"\n' +
        'printf \'%s\' "$STUB_STDERR" >&2\nexit "${STUB_STATUS:-0}"\n',
      timeout: TIMEOUT_STUB,
    });
    const run = ({ status, stderr = "" }) => {
      const dir = mkdtempSync(join(tmpdir(), "release-unpublished-"));
      try {
        const result = runPublishScript(
          step().script,
          {
            RELEASE_IMAGE: "ghcr.io/example/waitron:1.2.3",
            STUB_DIR: dir,
            STUB_STATUS: String(status),
            STUB_STDERR: stderr,
          },
          bin,
        );
        const read = (name) =>
          existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
        return { ...result, dockerArgs: read("docker.args"), timeoutArgs: read("timeout.args") };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("runs on a release tag only, after the release check and just before the first push", () => {
      expect(step().step).toContain(ON_A_RELEASE_TAG);
      expect(step().envOf("RELEASE_IMAGE")).toBe("${{ steps.tags.outputs.release_image }}");
      expect(at(RELEASE_UNPUBLISHED_STEP)).toBeGreaterThan(at(RELEASE_CHECK_STEP));
      expect(at(RELEASE_UNPUBLISHED_STEP)).toBe(at(AGENT_PUSH_STEP) - 1);
    });

    // The check reads the app image alone, so that push has to be the last: a failed print-agent
    // push after it would leave a version the check refuses and the registry lacks half of.
    it("is followed by the print-agent push and then the app push, the app image last", () => {
      const pushes = steps.filter((step) => /^ {10}push: true$/m.test(step.text));
      expect(pushes.map((step) => step.name)).toEqual([
        AGENT_PUSH_STEP,
        TUNNEL_PUSH_STEP,
        "Publish to GHCR",
      ]);
      expect(at(RELEASE_UNPUBLISHED_STEP)).toBeLessThan(steps.indexOf(pushes[0]));
      expect(steps.at(-1).name).toBe("Publish to GHCR");
    });

    it("asks the registry under a time limit, and refuses a version already published", () => {
      const result = run({ status: 0 });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("ghcr.io/example/waitron:1.2.3");
      expect(result.timeoutArgs).toMatch(/^\d+ docker manifest inspect /);
      expect(result.dockerArgs.trim()).toBe("manifest inspect ghcr.io/example/waitron:1.2.3");
    });

    it("lets a version through that the registry does not know", () => {
      expect(run({ status: 1, stderr: "manifest unknown\n" }).status).toBe(0);
      expect(
        run({ status: 1, stderr: "no such manifest: ghcr.io/example/waitron:1.2.3\n" }).status,
      ).toBe(0);
    });

    it("fails when the registry cannot be read, rather than publishing", () => {
      const result = run({ status: 1, stderr: 'Get "https://ghcr.io/v2/x": denied\n' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("denied");
    });
  });
});

// The workflow's own group is unique per run, so two runs on one tag would both find the version
// unpublished and both push. GitHub keeps one pending run per group and cancels an older pending
// one, so only a tag's runs may share a group: main's must never wait behind, or displace, another.
describe("the publish job's concurrency group", () => {
  const block = () => {
    const body = job("publish").body;
    const at = body.findIndex((line) => /^ {4}concurrency:\s*$/.test(line));
    if (at === -1) throw new Error("the `publish` job has no `concurrency:` block");
    const entries = [];
    for (const line of body.slice(at + 1)) {
      if (!/^ {6}\S/.test(line)) break;
      entries.push(line.trim());
    }
    const valueOf = (key) => {
      const line = entries.find((entry) => entry.startsWith(`${key}:`));
      if (line === undefined) throw new Error(`publish's concurrency block has no \`${key}:\``);
      return line.slice(key.length + 1).trim();
    };
    return { group: valueOf("group"), cancelInProgress: valueOf("cancel-in-progress") };
  };
  const groupFor = (event, ref, runId) =>
    block().group.replace(/\$\{\{ (.*?) \}\}/g, (_, expression) =>
      String(
        runInNewContext(expression, {
          github: { event_name: event, ref, run_id: runId, workflow: "CI" },
          startsWith: (text, prefix) => text.startsWith(prefix),
        }),
      ),
    );

  it("is keyed to the tag on a release tag, and to the run everywhere else", () => {
    expect(block().group).toMatch(
      /startsWith\(github\.ref, 'refs\/tags\/v'\)\s*&&\s*github\.ref\s*\|\|\s*github\.run_id/,
    );
  });

  it("puts a tag push and a manual run on the same tag in one group", () => {
    const pushed = groupFor("push", "refs/tags/v1.2.3", 1);
    expect(pushed).toContain("refs/tags/v1.2.3");
    expect(groupFor("workflow_dispatch", "refs/tags/v1.2.3", 2)).toBe(pushed);
    expect(groupFor("push", "refs/tags/v1.2.4", 3)).not.toBe(pushed);
  });

  it.each(["push", "schedule", "workflow_dispatch"])(
    "gives each %s run on main a group of its own",
    (event) => {
      const first = groupFor(event, "refs/heads/main", 1);
      expect(groupFor(event, "refs/heads/main", 2)).not.toBe(first);
      expect(first).not.toContain("refs/");
    },
  );

  it("never cancels a publish that has started", () => {
    expect(block().cancelInProgress).toBe("false");
  });
});

const RELEASE_PULL_STEP = "Pull the published release image";
const RELEASE_ATTACH_STEP = "Attach the declaration to the GitHub Release";
const RELEASE_SIGN_STEP = "Sign the release file";
const RELEASE_UPLOAD_STEP = "Attach the signed file to the GitHub Release";

describe("the release job", () => {
  const body = () => job("release").body;
  const steps = () => jobSteps("release");
  const named = (name) => {
    const found = steps().filter((step) => step.name === name);
    if (found.length !== 1)
      throw new Error(`the \`release\` job has ${found.length} steps named "${name}", not one`);
    return found[0];
  };
  const at = (name) => steps().findIndex((step) => step.name === name);

  it("runs after publish, only when publish succeeded on a release tag", () => {
    expect(body()).toContain("    needs: [publish]");
    expect(body()).toContain(
      "    if: always() && !cancelled() && needs.publish.result == 'success' && startsWith(github.ref, 'refs/tags/v')",
    );
  });

  it.each([
    ["a published release tag", "refs/tags/v1.2.3", "success", false, true],
    ["a release tag publish refused", "refs/tags/v1.2.3", "failure", false, false],
    ["a release tag publish skipped", "refs/tags/v1.2.3", "skipped", false, false],
    ["main", "refs/heads/main", "success", false, false],
    ["a cancelled run", "refs/tags/v1.2.3", "success", true, false],
  ])("makes a Release for %s only when it should", (_name, ref, publish, cancelled, expected) => {
    const condition = body()
      .find((line) => /^ {4}if:/.test(line))
      .replace(/^ {4}if:\s*/, "")
      .replace(/needs\.publish\.result/g, JSON.stringify(publish))
      .replace(/github\.ref/g, JSON.stringify(ref))
      .replace(/always\(\)/g, "true")
      .replace(/cancelled\(\)/g, JSON.stringify(cancelled))
      .replace(/==/g, "===");
    expect(
      Boolean(new Function("startsWith", `return (${condition});`)((a, b) => a.startsWith(b))),
    ).toBe(expected);
  });

  it("has a time limit of its own", () => {
    expect(body().some((line) => /^ {4}timeout-minutes: [1-9]\d*\s*$/.test(line))).toBe(true);
  });

  it("may write the repository's contents and only read its packages", () => {
    expect(jobPermissions(body())).toEqual(["contents: write", "packages: read"]);
  });

  it("is the only job in ci.yml that may write the repository's contents", () => {
    const writers = jobs
      .filter(({ body: lines }) => (jobPermissions(lines) ?? []).includes("contents: write"))
      .map(({ id }) => id);
    expect(writers).toEqual(["release"]);
  });

  it("checks out the code with the bounded two attempts", () => {
    const text = readFileSync(join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
    expect(
      checkoutAttempts(text)
        .filter(({ job: id }) => id === "release")
        .map(({ shape }) => shape),
    ).toEqual(["bounded"]);
  });

  it("takes the version and the image from publish's own outputs", () => {
    const publish = job("publish").body;
    expect(publish).toContain("    outputs:");
    expect(publish).toContain("      release_version: ${{ steps.tags.outputs.release_version }}");
    expect(publish).toContain(
      "      release_image: ${{ format('{0}@{1}', steps.tags.outputs.release_repository, steps.push_app.outputs.digest) }}",
    );
    expect(named(RELEASE_PULL_STEP).envOf("RELEASE_IMAGE")).toBe(
      "${{ needs.publish.outputs.release_image }}",
    );
    expect(named(RELEASE_ATTACH_STEP).envOf("RELEASE_IMAGE")).toBe(
      "${{ needs.publish.outputs.release_image }}",
    );
    expect(named(RELEASE_ATTACH_STEP).envOf("RELEASE_VERSION")).toBe(
      "${{ needs.publish.outputs.release_version }}",
    );
  });

  it("takes the same prerelease choice from publish for the declaration and signed file", () => {
    const publish = job("publish").body;
    expect(publish).toContain(
      "      release_prerelease: ${{ steps.release_tag.outputs.release_prerelease }}",
    );
    for (const step of [RELEASE_ATTACH_STEP, RELEASE_SIGN_STEP])
      expect(named(step).envOf("RELEASE_PRERELEASE")).toBe(
        "${{ needs.publish.outputs.release_prerelease }}",
      );
    expect(job("publish").body).toContain(
      "      release_maintenance: ${{ steps.release_tag.outputs.release_maintenance }}",
    );
    expect(named(RELEASE_ATTACH_STEP).envOf("RELEASE_MAINTENANCE")).toBe(
      "${{ needs.publish.outputs.release_maintenance }}",
    );
  });

  it("logs in to GHCR and pulls before attaching the declaration", () => {
    const login = steps().findIndex((step) => /uses: docker\/login-action@/.test(step.text));
    expect(login).toBeGreaterThan(-1);
    expect(steps()[login].text).toContain("registry: ghcr.io");
    expect(at(RELEASE_PULL_STEP)).toBeGreaterThan(login);
    expect(at(RELEASE_ATTACH_STEP)).toBeGreaterThan(at(RELEASE_PULL_STEP));
    const attach = named(RELEASE_ATTACH_STEP);
    expect(attach.text).toMatch(
      /timeout \d+ scripts\/release\/github-release\.sh "\$RELEASE_VERSION" "\$RELEASE_IMAGE"/,
    );
    expect(attach.envOf("GH_TOKEN")).toBe("${{ secrets.GITHUB_TOKEN }}");
    expect(
      steps()
        .filter((step) => /GH_TOKEN/.test(step.text))
        .map((step) => step.name),
    ).toEqual([RELEASE_ATTACH_STEP, RELEASE_UPLOAD_STEP]);
    expect(attach.text).toMatch(/^ {8}timeout-minutes: [1-9]\d*\s*$/m);
  });

  it("signs with the digest of each pushed image in its own role", () => {
    const publish = job("publish").body;
    const pushes = workflowSteps(publish.join("\n")).filter((step) => step.with.push === "true");
    const app = pushes.find((step) => step.with.tags === "${{ steps.tags.outputs.tags }}");
    const printAgent = pushes.find((step) => step.with.target === "print-agent");
    const tunnel = pushes.find((step) => step.with.file === "deploy/tunnel/Dockerfile");
    expect(tunnel?.id).toBeTruthy();
    expect(tunnel.with.tags).toBe("${{ steps.tags.outputs.tunnel_tags }}");
    expect(tunnel.with.platforms).toBe("linux/amd64");
    expect(pushes.indexOf(tunnel)).toBeLessThan(pushes.indexOf(app));
    expect(publish).toContain("      tunnel_digest: ${{ steps." + tunnel.id + ".outputs.digest }}");
    expect(app?.id).toBeTruthy();
    expect(printAgent?.id).toBeTruthy();
    expect(app.id).not.toBe(printAgent.id);
    expect(app.with.platforms).toBe("linux/amd64");
    expect(printAgent.with.platforms).toBe(app.with.platforms);
    expect(publish).toContain("      app_digest: ${{ steps." + app.id + ".outputs.digest }}");
    expect(publish).toContain(
      "      print_agent_digest: ${{ steps." + printAgent.id + ".outputs.digest }}",
    );
    const sign = named(RELEASE_SIGN_STEP);
    expect(sign.envOf("RELEASE_TUNNEL_DIGEST")).toBe("${{ needs.publish.outputs.tunnel_digest }}");
    expect(sign.envOf("RELEASE_APP_DIGEST")).toBe("${{ needs.publish.outputs.app_digest }}");
    expect(sign.envOf("RELEASE_PRINT_AGENT_DIGEST")).toBe(
      "${{ needs.publish.outputs.print_agent_digest }}",
    );
    expect(sign.envOf("RELEASE_SOURCE_SHA")).toBe("${{ github.sha }}");
    expect(sign.envOf("RELEASE_VERSION")).toBe("${{ needs.publish.outputs.release_version }}");
  });

  it("gives the release environment key to the bounded signing step and uploads after the declaration", () => {
    expect(body()).toContain("    environment: release");
    const sign = named(RELEASE_SIGN_STEP);
    expect(sign.envOf("WAITRON_RELEASE_SIGNING_KEY")).toBe(
      "${{ secrets.WAITRON_RELEASE_SIGNING_KEY }}",
    );
    expect(sign.script).toMatch(/timeout [1-9]\d* node scripts\/release\/sign-release-list\.mjs/);
    const upload = named(RELEASE_UPLOAD_STEP);
    expect(upload.envOf("GH_TOKEN")).toBe("${{ secrets.GITHUB_TOKEN }}");
    expect(upload.script).toMatch(
      /timeout [1-9]\d* scripts\/release\/github-release\.sh --signed-file/,
    );
    const node = steps().findIndex((step) => /uses: actions\/setup-node@/.test(step.text));
    expect(node).toBeGreaterThan(at(RELEASE_ATTACH_STEP));
    expect(at(RELEASE_SIGN_STEP)).toBeGreaterThan(node);
    expect(at(RELEASE_UPLOAD_STEP)).toBeGreaterThan(at(RELEASE_SIGN_STEP));
  });

  describe("the pull", () => {
    const bin = mkdtempSync(join(tmpdir(), "release-pull-bin-"));
    afterAll(() => rmSync(bin, { recursive: true, force: true }));
    // The stand-in docker fails the first PULL_FAILURES pulls; `timeout` records its limit.
    writeFileSync(
      join(bin, "docker"),
      '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$STUB_DIR/docker.args"\n' +
        'n=$(wc -l < "$STUB_DIR/docker.args")\n[ "$n" -gt "$PULL_FAILURES" ]\n',
    );
    writeFileSync(
      join(bin, "timeout"),
      '#!/usr/bin/env bash\nprintf \'%s\\n\' "$1" >> "$STUB_DIR/timeout.args"\nshift\nexec "$@"\n',
    );
    chmodSync(join(bin, "docker"), 0o755);
    chmodSync(join(bin, "timeout"), 0o755);
    const run = (failures) => {
      const dir = mkdtempSync(join(tmpdir(), "release-pull-"));
      try {
        const result = runPublishScript(
          named(RELEASE_PULL_STEP).script,
          {
            RELEASE_IMAGE: "ghcr.io/example/waitron@sha256:" + "a".repeat(64),
            PULL_FAILURES: String(failures),
            STUB_DIR: dir,
          },
          bin,
        );
        const read = (name) =>
          existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
        return { ...result, docker: read("docker.args"), timeouts: read("timeout.args") };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    it("pulls the published image once when the first pull works, under a time limit", () => {
      const result = run(0);
      expect(result.status, result.stderr).toBe(0);
      expect(result.docker).toBe("pull ghcr.io/example/waitron@sha256:" + "a".repeat(64) + "\n");
      expect(result.timeouts).toMatch(/^[1-9]\d*\n$/);
    });

    it("tries a second time after a failed pull", () => {
      const result = run(1);
      expect(result.status, result.stderr).toBe(0);
      expect(result.docker.split("\n").filter(Boolean)).toHaveLength(2);
    });

    it("fails the step after two failed pulls", () => {
      const result = run(2);
      expect(result.status).not.toBe(0);
      expect(result.docker.split("\n").filter(Boolean)).toHaveLength(2);
    });
  });
});

describe("publish-upgrade-offer.yml", () => {
  it("declares manual dispatch and runs the publisher from tags in the release environment", () => {
    const workflow = readFileSync(join(workflowsDir, "publish-upgrade-offer.yml"), "utf8");
    expect(workflow).toMatch(/^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}offer:/m);
    expect(workflow).toContain("group: publish-upgrade-offer");
    expect(workflow).toContain("cancel-in-progress: false");
    expect(workflow).toContain("github.ref_type == 'tag'");
    expect(workflow).toContain("environment: release");
    const publisher = workflowSteps(workflow).find(({ command }) =>
      command.includes("scripts/release/publish-upgrade-offer.mjs"),
    );
    expect(publisher).toBeDefined();
    expect(publisher.env.OFFER_INPUT).toBe("${{ inputs.offer }}");
    expect(publisher.env.WAITRON_RELEASE_SIGNING_KEY).toBe(
      "${{ secrets.WAITRON_RELEASE_SIGNING_KEY }}",
    );
    expect(publisher.command).not.toContain("${{");
  });
});

describe("staff guide checks", () => {
  const workflow = parse(lines.join("\n")).jobs;
  const page = "apps/server/src/guide/gl/setup.md";
  const test = "apps/server/src/guide-content.test.ts";

  function selection(paths, EVENT = "pull_request", FULL = "false") {
    const run = (id, env) => {
      const step = workflow.changes.steps.find((step) => step.id === id);
      const dir = mkdtempSync(join(tmpdir(), "guide-ci-"));
      try {
        const output = join(dir, "output");
        const result = spawnSync(
          "bash",
          ["-c", step.run.replace("$(bash scripts/ci-diff-paths.sh)", '"$PATHS"')],
          {
            encoding: "utf8",
            env: {
              PATH: process.env.PATH,
              GITHUB_OUTPUT: output,
              EVENT,
              FULL,
              PATHS: paths.join("\n"),
              ...env,
            },
          },
        );
        expect(result.status, result.stderr).toBe(0);
        return Object.fromEntries(
          readFileSync(output, "utf8")
            .trim()
            .split("\n")
            .map((line) => line.split("=")),
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    const outputs = run("classify", {});
    Object.assign(
      outputs,
      run("gates", {
        MAIN_PUSH: String(EVENT === "push"),
        SCOPE: outputs.scope,
        PACKAGES: outputs.packages,
      }),
    );
    const context = { needs: { changes: { outputs } } };
    const enabled = (id) => jobCondition(job(id).body, context);
    return { outputs, enabled };
  }

  const till = "apps/till/src/api/server-router.ts";
  it.each([{ paths: [till] }, { paths: [page, till, "apps/setup/src/app.ts"] }])(
    "runs only the server readers for $paths",
    ({ paths }) => {
      const { enabled, outputs } = selection(paths);
      expect(outputs).toMatchObject({ scope: "packages", code: "true", server: "false" });
      for (const id of ["test-till-readers", "test-till", "typecheck", "bundle-smoke"])
        expect(enabled(id), id).toBe(true);
      for (const id of ["test-server", "test-server-stream"]) expect(enabled(id), id).toBe(false);
      for (const id of ["test-guides", "test-setup"])
        expect(enabled(id), id).toBe(paths.includes(page));
    },
  );
  it.each(["apps/server/src/boot.ts", "unknown.txt"])(
    "keeps all server tests for till alongside %s",
    (other) => {
      const { enabled } = selection([other, till]);
      expect(enabled("test-server")).toBe(true);
      expect(enabled("test-server-stream")).toBe(true);
      expect(enabled("test-till-readers")).toBe(false);
    },
  );
  it("keeps till readers inside ordinary main and full verification rules", () => {
    expect(selection([till], "push").enabled("test-till-readers")).toBe(false);
    expect(selection([till], "schedule", "true").enabled("test-till-readers")).toBe(false);
  });

  it("keeps the reader job off for brand assets", () => {
    const { outputs, enabled } = selection(["packages/ui/brand/png/waitron-lockup.png"]);
    expect(outputs).toMatchObject({ scope: "brand", till: "true", server: "false" });
    expect(enabled("test-till-readers")).toBe(false);
  });

  it("requires a successful result for selected till readers", () => {
    expect(workflow.ci.needs).toContain("test-till-readers");
    const changes = {
      result: "success",
      outputs: { full: "false", scope: "packages", till: "true", server: "false" },
    };
    expect(runVerdict({ changes }).status).not.toBe(0);
    for (const result of ["skipped", "cancelled", "failure", "success"])
      expect(runVerdict({ changes, "test-till-readers": { result } }).status === 0).toBe(
        result === "success",
      );
  });

  it("deploy prose preserves image and guide checks", () => {
    const readme = "deploy/README.md";
    const prose = selection([readme]);
    expect(prose.outputs.code).toBe("false");
    expect(prose.enabled("image")).toBe(true);
    const guides = selection([readme, page]);
    expect(guides.enabled("test-guides")).toBe(true);
    expect(guides.enabled("image")).toBe(true);
    const mixed = selection([readme, page, "apps/server/src/boot.ts"]);
    expect(mixed.outputs).toMatchObject({ scope: "packages", packages: "@waitron/server" });
    expect(mixed.enabled("image")).toBe(true);
    for (const id of ["test-guides", "test-till", "test-bookings", "mutation-shared"])
      expect(mixed.enabled(id), id).toBe(false);
  });

  it("runs guide suites and server typechecking without broad jobs for guide tests", () => {
    const { outputs, enabled } = selection([page, test, "docs/backlog.md"]);
    expect(outputs).toMatchObject({
      scope: "documentation",
      code: "false",
      guides: "true",
      guide_tests: "true",
    });
    expect(enabled("test-guides")).toBe(true);
    for (const id of ["test-server", "test-server-stream", "typecheck", "bundle-smoke"])
      expect(enabled(id), id).toBe(false);
    expect(workflow.changes.outputs.guides).toBe("${{ steps.classify.outputs.guides }}");
    expect(workflow.changes.outputs.guide_tests).toBe("${{ steps.classify.outputs.guide_tests }}");
    expect(workflow["test-guides"]["runs-on"]).toBe("ubuntu-latest");
    const steps = workflow["test-guides"].steps;
    expect(
      steps.some(
        (step) =>
          step.run ===
          "pnpm --filter @waitron/server exec vitest run src/guide- src/setup-certificate.test.ts src/boot.mirror-surface.test.ts src/boot.test.ts",
      ),
    ).toBe(true);
    expect(steps.find((step) => step.run === "pnpm --filter @waitron/server typecheck").if).toBe(
      "needs.changes.outputs.guide_tests == 'true' && needs.changes.outputs.code == 'false'",
    );
  });

  it("keeps the setup tests, typechecks and bundle for #6753", () => {
    const { enabled } = selection([page, test, "apps/setup/src/i18n/strings/restore-gl.ts"]);
    for (const id of ["test-guides", "test-setup", "typecheck", "bundle-smoke"])
      expect(enabled(id), id).toBe(true);
    expect(enabled("test-server")).toBe(false);
    expect(enabled("test-server-stream")).toBe(false);
  });

  it.each(["apps/server/src/guide-pages.ts", "unknown.txt"])(
    "relies on server checks for guides alongside %s",
    (other) => {
      const { enabled } = selection([page, test, other]);
      expect(enabled("test-server")).toBe(true);
      expect(enabled("test-guides")).toBe(false);
    },
  );

  it("leaves main and full verification alone", () => {
    expect(selection([page], "push").outputs).toMatchObject({ code: "true", server: "false" });
    const full = selection([page], "schedule", "true");
    expect(full.enabled("test-server")).toBe(true);
    expect(full.enabled("test-guides")).toBe(false);
  });

  it("requires a successful result for a selected guide job", () => {
    expect(workflow.ci.needs).toContain("test-guides");
    const changes = { result: "success", outputs: { full: "false", guides: "true" } };
    const failed = runVerdict({
      changes,
      "test-guides": { result: "failure" },
      lint: { result: "failure" },
    });
    expect(failed.output).toContain("lint: failure");
    expect(failed.output).toContain("test-guides: failure");
    expect(runVerdict({ changes }).status).not.toBe(0);
    for (const result of ["skipped", "cancelled", "failure", "success"]) {
      expect(runVerdict({ changes, "test-guides": { result } }).status === 0).toBe(
        result === "success",
      );
    }
  });
});
