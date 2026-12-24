import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

class InventoryUnavailable extends Error {}
class GitHubUnreadable extends InventoryUnavailable {}
const HOSTED_SLOTS = 20;

function inventoryReader({ request, healthInventory }) {
  return healthInventory ? (path) => request(path, { healthInventory: true }) : request;
}

async function inventory(
  request,
  path,
  key,
  limit,
  pageSize = 100,
  read = 1,
  staleCount,
  plannerShortfall,
  retryIncompleteRead,
) {
  const entries = [];
  let total;
  for (let page = 1; ; page++) {
    const requestPath = `${path}${path.includes("?") ? "&" : "?"}per_page=${pageSize}&page=${page}`;
    const answer = await request(requestPath);
    const unavailable = (message) => {
      const ids = (rows) =>
        Array.isArray(rows)
          ? rows
              .map((row) => row?.id)
              .filter(Number.isSafeInteger)
              .sort((a, b) => a - b)
              .join(",")
          : "invalid";
      return new InventoryUnavailable(
        `${message}; path=${requestPath}; page=${page}; read=${read}; ` +
          `starting_total=${total ?? "none"}; ` +
          `reply_total=${Number.isSafeInteger(answer.total_count) ? answer.total_count : "invalid"}; ` +
          `rows=${entries.length}; ids=${ids(entries)}; page_ids=${ids(answer[key])}`,
      );
    };
    if (!(
      Number.isSafeInteger(answer.total_count) &&
      answer.total_count >= 0 &&
      (limit !== undefined || answer.total_count <= 1000) &&
      Array.isArray(answer[key])
    ))
      throw unavailable("Incomplete server inventory");
    total ??= answer.total_count;
    entries.push(...answer[key]);
    if (!(entries.length <= answer.total_count)) throw unavailable("Incomplete server inventory");
    assert.ok(
      new Set(entries.map((entry) => entry.id)).size === entries.length,
      new InventoryUnavailable("Duplicate server inventory"),
    );
    if (answer.total_count !== total) {
      if (read === 1)
        return inventory(
          request,
          path,
          key,
          limit,
          pageSize,
          2,
          !answer[key].length && staleCount ? { ...staleCount, entries, total } : undefined,
          plannerShortfall,
          retryIncompleteRead,
        );
      if (read === 2 && retryIncompleteRead) {
        const kind = key === "jobs" ? "job" : "workflow";
        const message = `CI ${kind} count changed on reread; path=${requestPath}; starting_total=${total}; reply_total=${answer.total_count}`;
        if (await retryIncompleteRead(message))
          return inventory(request, path, key, limit, pageSize, 3);
      }
      throw unavailable("Incomplete server inventory");
    }
    if (entries.length >= Math.min(total, limit ?? total))
      return entries.slice(0, limit ?? entries.length);
    if (!answer[key].length) {
      if (plannerShortfall && read === 2) {
        plannerShortfall(unavailable("discovery count shortfall").message);
        return entries;
      }
      if (read === 1)
        return inventory(
          request,
          path,
          key,
          limit,
          pageSize,
          2,
          staleCount && { ...staleCount, entries, total },
          plannerShortfall,
          retryIncompleteRead,
        );
      const byId = (a, b) => a.id - b.id;
      if (
        staleCount?.entries &&
        isDeepStrictEqual([...entries].sort(byId), [...staleCount.entries].sort(byId))
      ) {
        staleCount.report?.(
          `Stale queued CI inventory count: ${path}; run ids=${entries
            .map((entry) => entry.id)
            .sort((a, b) => a - b)
            .join(",")}; rows=${entries.length}; counts=${staleCount.total},${total}`,
        );
        return entries;
      }
      const error = unavailable(
        `Incomplete server inventory: empty page after ${entries.length} of ${total} entries`,
      );
      if (
        read === 2 &&
        key === "workflow_runs" &&
        (await retryIncompleteRead?.(`CI workflow list ended short on reread: ${error.message}`))
      )
        return inventory(request, path, key, limit, pageSize, 3);
      throw error;
    }
  }
}

function owned(run, repositoryId) {
  return (
    run.repository?.id === repositoryId &&
    run.head_repository?.id === repositoryId &&
    ["push", "pull_request", "schedule", "workflow_dispatch"].includes(run.event)
  );
}
async function runJobs(options, run, attempt = run.run_attempt) {
  const { repository } = options;
  const jobs = await inventory(
    inventoryReader(options),
    `/repos/${repository}/actions/runs/${run.id}/attempts/${attempt}/jobs`,
    "jobs",
    undefined,
    30,
    1,
    undefined,
    undefined,
    options.retryIncompleteRead,
  );
  assert.ok(
    jobs.every(
      (job) =>
        job.run_id === run.id &&
        job.run_attempt === attempt &&
        job.head_sha === run.head_sha &&
        Array.isArray(job.labels),
    ),
    "Foreign server job inventory",
  );
  return jobs;
}
async function serverJobs(options, run, attempt = run.run_attempt) {
  const { repositoryId, prefix = "dt" } = options;
  return (await runJobs(options, run, attempt)).filter((job) =>
    serverLabel(job, repositoryId, prefix, run.id, attempt),
  );
}
const serverLabel = (job, repositoryId, prefix, runId, attempt) =>
  job.labels.includes("self-hosted") &&
  job.labels.some((label) => label.startsWith(`${prefix}-${repositoryId}-${runId}-${attempt}-`));
function plannerSkip(options, run, jobs, reason) {
  for (const job of jobs)
    options.report?.(
      `Planner rescue skipped: run=${run.id} attempt=${run.run_attempt} job=${job.id}; ${reason}.`,
    );
}
const assigned = (job) =>
  job.status !== "completed" && (job.status === "in_progress" || job.runner_id > 0);
const busyRunnerStart = (job) =>
  job.status === "in_progress" && job.runner_id > 0 ? Date.parse(job.started_at) : NaN;
const waitingForRunner = (job) =>
  ["queued", "pending", "waiting", "requested"].includes(job.status);
const hostedJob = (job) => job.labels.length > 0 && !job.labels.includes("self-hosted");
const waitingSince = (job) => Date.parse(job.started_at || job.created_at);
const old = (job, now) => now - waitingSince(job) >= 300_000;
const pickedUpRecently = (job, now) => {
  const age = now - Date.parse(job.started_at);
  return job.runner_id > 0 && age >= 0 && age < 300_000;
};

async function readInventory(read, unavailable) {
  try {
    return await read();
  } catch (error) {
    if (!unavailable) throw error;
    unavailable.push(error.message);
    return [];
  }
}

export async function serverHealth(options, unavailable, staleQueuedCount, plannerShortfall) {
  const { repository, repositoryId, now = Date.now(), prefix = "dt" } = options;
  const workflow = options.mutationOnly ? "mutation.yml" : "ci.yml";
  const statuses = options.mutationOnly
    ? ["queued", "in_progress", "pending"]
    : ["queued", "in_progress"];
  // Exclude the whole start second so a job reported within it cannot establish prior occupancy.
  const firstScanSecond = Math.floor(now / 1000) * 1000;
  const busyRunnerStarts = new Map();
  assert.match(repository, /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/);
  const runs = new Map();
  for (const status of statuses) {
    for (const run of await readInventory(
      () =>
        inventory(
          inventoryReader(options),
          `/repos/${repository}/actions/workflows/${workflow}/runs?status=${status}`,
          "workflow_runs",
          undefined,
          100,
          1,
          status === "queued" ? staleQueuedCount : undefined,
          options.plannersOnly || status === "queued" ? plannerShortfall : undefined,
          options.retryIncompleteRead,
        ),
      unavailable,
    )) {
      if (owned(run, repositoryId)) runs.set(run.id, run);
    }
  }
  const waitingRuns = [],
    deferredPlanners = [],
    waitingWithRecentPickup = new Set(),
    recentPickups = [];
  let running = 0,
    queued = 0,
    hosted = 0,
    progressing = false,
    recent = false;
  for (const run of runs.values()) {
    if (options.plannersOnly && run.event !== "pull_request") continue;
    const excluded =
      options.plannersOnly &&
      (run.run_attempt !== 1 || Object.hasOwn(options.hostedAttempts ?? {}, run.id));
    if (excluded && !options.plannerSkipReason) {
      deferredPlanners.push(run);
      continue;
    }
    let jobs;
    try {
      jobs = await readInventory(async () => {
        const inventory = await runJobs(options, run);
        if (options.plannersOnly) return inventory;
        const server = inventory.filter((job) =>
          serverLabel(job, repositoryId, prefix, run.id, run.run_attempt),
        );
        hosted += inventory.filter(
          (job) => hostedJob(job) && (job.status === "in_progress" || waitingForRunner(job)),
        ).length;
        return server;
      }, unavailable);
    } catch (error) {
      if (options.onUnreadableJob && error instanceof GitHubUnreadable)
        options.onUnreadableJob(error.message, run.id);
      else if (options.plannerSkipReason)
        options.report?.(
          `Planner diagnostics unavailable: run=${run.id} attempt=${run.run_attempt}; ${error.message}`,
        );
      else throw error;
      continue;
    }
    if (options.plannersOnly) {
      for (const job of jobs.filter(
        (job) =>
          job.name === "changes" &&
          job.status === "queued" &&
          !job.runner_id &&
          job.labels.includes("self-hosted"),
      )) {
        let reason;
        if (options.plannerSkipReason) {
          if (old(job, now)) reason = options.plannerSkipReason;
        } else if (
          !job.labels.includes(
            `${options.prefix || "dt"}-${repositoryId}-${run.id}-${run.run_attempt}-changes-1`,
          )
        ) {
          reason = "planning label mismatch";
        } else if (!old(job, now)) {
          const field = job.started_at ? "started_at" : "created_at";
          const age = now - Date.parse(job[field]);
          reason = Number.isFinite(age)
            ? `waiting ${age} ms from ${field}; five minutes required`
            : "job age unknown";
        }
        if (reason) plannerSkip(options, run, [job], reason);
      }
      if (options.plannerSkipReason) continue;
      jobs = jobs.filter((job) =>
        serverLabel(job, repositoryId, prefix || "dt", run.id, run.run_attempt),
      );
    }
    if (options.strandedOnly) {
      options.observe(run, jobs);
      const waiting = jobs.filter((job) => strandedJob(options, run, job));
      if (run.run_attempt === 1 && waiting.length) waitingRuns.push({ ...run, waiting });
      continue;
    }
    running += jobs.filter(assigned).length;
    recentPickups.push(...jobs.filter((job) => pickedUpRecently(job, now)));
    for (const job of jobs) {
      const start = busyRunnerStart(job);
      if (start < firstScanSecond) {
        const earliest = busyRunnerStarts.get(job.runner_id) ?? start;
        busyRunnerStarts.set(job.runner_id, Math.min(earliest, start));
      }
    }
    queued += jobs.filter((job) => waitingForRunner(job) && !assigned(job)).length;
    progressing ||= jobs.some(
      (job) =>
        job.runner_id > 0 &&
        [job.started_at, job.completed_at].some((time) => now - Date.parse(time) < 300_000),
    );
    recent ||= jobs.some(
      (job) =>
        job.status === "queued" ||
        assigned(job) ||
        (job.runner_id > 0 && now - Date.parse(job.completed_at) < 300_000),
    );
    const waiting = jobs.filter(
      (job) =>
        job.status === "queued" &&
        !job.runner_id &&
        old(job, now) &&
        (!options.plannersOnly ||
          (job.name === "changes" &&
            job.labels.includes(
              `${options.prefix || "dt"}-${repositoryId}-${run.id}-${run.run_attempt}-changes-1`,
            ))),
    );
    if (waiting.length) {
      waitingRuns.push(options.plannersOnly ? { ...run, plannerJobs: waiting } : run);
      if (jobs.some((job) => pickedUpRecently(job, now))) waitingWithRecentPickup.add(run.id);
    }
  }
  return {
    stuck: !options.plannersOnly && (running || progressing) ? [] : waitingRuns,
    waitingRuns,
    waitingWithRecentPickup,
    recentPickups,
    running,
    busyRunnerStarts,
    scanStartedAt: now,
    queued,
    hosted,
    recent,
    ...(options.plannersOnly ? { deferredPlanners } : {}),
  };
}

function validCapacity(capacity) {
  return (
    capacity &&
    ["observedAt", "slots", "serverRunning", "serverWaiting"].every(
      (key) => Number.isSafeInteger(capacity[key]) && capacity[key] >= 0,
    )
  );
}

export async function serverRoute(options) {
  // The run-created cutoff also omits queued retries of older runs.
  const since = new Date((options.now ?? Date.now()) - 86_400_000).toISOString();
  const firstBatch = (options.attempt ?? 1) === 1 && options.families;
  let retriedInventory = false;
  const recent = {
    ...options,
    retryIncompleteRead: async (message) => {
      if (!firstBatch || retriedInventory) return false;
      retriedInventory = true;
      options.report?.(message);
      await (options.wait ?? delay)(10_000);
      return true;
    },
    request: (path, requestOptions) =>
      options.request(
        path.includes("/runs?status=queued")
          ? `${path}&created=${encodeURIComponent(">=" + since)}`
          : path,
        requestOptions,
      ),
  };
  const { runId, attempt = 1, request, repository, repositoryId } = recent;
  const unavailable = [];
  if (attempt > 1) {
    const cancelled = await readInventory(async () => {
      const run = await request(`/repos/${repository}/actions/runs/${runId}`);
      assert.ok(run.id === runId && owned(run, repositoryId), "Foreign retry run");
      const jobs = await serverJobs(options, run, attempt - 1);
      return jobs.filter(
        (job) =>
          job.status === "completed" &&
          job.conclusion === "cancelled" &&
          !job.runner_id &&
          old(job, Date.parse(job.completed_at)),
      );
    }, unavailable);
    if (cancelled.length) {
      return {
        route: "hosted",
        reason: "A previous attempt waited for the server and was cancelled.",
      };
    }
  }
  const state = await serverHealth(recent, unavailable, {
    report: (message) => options.report?.(`${message}; created>=${since}`),
  });
  const stalled = state.stuck.length
    ? `No running or recently progressing server work was observed in readable runs; server work has waited five minutes in runs ${state.stuck.map((run) => run.id).join(", ")}.`
    : "";
  if (stalled && (!firstBatch || unavailable.length)) {
    const unreadable = unavailable.length
      ? ` Other CI inventory could not be verified: ${unavailable.join("; ")}`
      : "";
    return { route: "hosted", reason: stalled + unreadable };
  }
  if (unavailable.length)
    return {
      route: "hosted",
      blind: true,
      reason: `CI inventory could not be verified; using GitHub: ${unavailable.join("; ")}`,
    };
  const now = options.now ?? Date.now();
  let capacity, currentCapacity;
  try {
    capacity = typeof options.capacity === "function" ? options.capacity() : options.capacity;
    assert.ok(validCapacity(capacity), "Unknown server capacity");
    const age = now - capacity.observedAt;
    currentCapacity = age >= 0 && age < 300_000;
    if (stalled) assert.ok(currentCapacity, "Capacity snapshot is out of date");
  } catch (error) {
    if (stalled)
      return {
        route: "hosted",
        reason: `${stalled} CI capacity could not be verified: ${error.message}.`,
      };
    throw error;
  }
  const capacitySummary = `Server: ${capacity.serverRunning} running, ${capacity.serverWaiting} queued / ${capacity.slots} slots; snapshot age ${Math.max(0, now - capacity.observedAt)} ms.`;
  if (firstBatch) {
    const { slots, serverRunning, serverWaiting, hostedRunning, hostedWaiting, observedAt } =
      capacity;
    let serverJobLimit = Math.max(0, slots - serverRunning - serverWaiting);
    let balanceSummary = "";
    if (
      slots > 0 &&
      !stalled &&
      currentCapacity &&
      [hostedRunning, hostedWaiting].every((count) => Number.isSafeInteger(count) && count >= 0)
    ) {
      const enabled = options.families.filter((family) => family.enabled);
      const batch = enabled.reduce((sum, family) => sum + family.count, 0);
      const placeable = enabled.reduce(
        (sum, { count, server = count }) => sum + Math.min(count, server),
        0,
      );
      const visibleServer = state.running + state.queued;
      // The same admitted job can occupy a published slot and still appear queued in CI.
      const serverLoad = Math.max(serverRunning + serverWaiting, visibleServer);
      const freeSlots = Math.max(0, slots - serverLoad);
      const hostedLoad = Math.max(hostedRunning + hostedWaiting, state.hosted);
      // Solve (serverLoad + s) / slots = (hostedLoad + batch - s) / 20.
      const balanced = Math.ceil(
        ((hostedLoad + batch) * slots - serverLoad * HOSTED_SLOTS) / (slots + HOSTED_SLOTS),
      );
      const extraServerJobs =
        hostedRunning >= HOSTED_SLOTS ? Math.min(freeSlots, hostedWaiting) : 0;
      serverJobLimit = Math.min(placeable, Math.max(freeSlots, balanced) + extraServerJobs);
      balanceSummary = ` Capacity observed at ${observedAt}; ${visibleServer} visible server jobs; GitHub: ${hostedRunning} running, ${hostedWaiting} queued / ${HOSTED_SLOTS} slots, ${state.hosted} visible hosted jobs; ${serverJobLimit} of ${batch} jobs on server (${Math.max(0, serverJobLimit - freeSlots)} beyond free slots).`;
      if (extraServerJobs > 0)
        balanceSummary += ` A full GitHub queue allows up to ${extraServerJobs} extra server jobs.`;
    }
    return {
      route: "hosted",
      serverJobLimit,
      reason: `${stalled ? stalled + " " : ""}${capacitySummary}${balanceSummary} Dependent jobs use GitHub on the first attempt.`,
    };
  }
  if (capacity.slots > 0 && capacity.serverRunning === 0 && capacity.serverWaiting === 0)
    return {
      route: "server",
      reason: `${capacitySummary} Idle server capacity wins every hosted comparison.`,
    };
  const runs = new Map();
  for (const status of ["queued", "in_progress"]) {
    for (const run of await inventory(
      request,
      `/repos/${repository}/actions/runs?status=${status}`,
      "workflow_runs",
    )) {
      assert.equal(run.repository?.id, repositoryId, "Foreign hosted run inventory");
      runs.set(run.id, run);
    }
  }
  let running = 0,
    queued = 0;
  for (const run of runs.values()) {
    for (const job of await runJobs(options, run)) {
      if (!hostedJob(job)) continue;
      if (job.status === "in_progress") running++;
      if (waitingForRunner(job)) queued++;
    }
  }
  return {
    route:
      capacity.slots &&
      (capacity.serverRunning + capacity.serverWaiting) * HOSTED_SLOTS <=
        (running + queued) * capacity.slots
        ? "server"
        : "hosted",
    reason: `${capacitySummary} Waitron hosted jobs: ${running} running, ${queued} queued / ${HOSTED_SLOTS} slots.`,
  };
}

function currentServerCapacity(options, checkingQueue = false) {
  let capacity;
  try {
    capacity = typeof options.capacity === "function" ? options.capacity() : options.capacity;
  } catch {
    capacity = undefined;
  }
  const { slots, serverSlots, serverRunning, observedAt } = capacity ?? {};
  // During a quota hold `slots` offers nothing to new work; `serverSlots` is the usable pool.
  const pool = Number.isSafeInteger(serverSlots) && serverSlots >= 0 ? serverSlots : slots;
  const age = (options.now ?? Date.now()) - observedAt;
  const readable = [slots, serverRunning, observedAt].every(Number.isSafeInteger);
  if (readable && (checkingQueue || validCapacity(capacity)))
    options.report?.(
      `${checkingQueue ? "Queue check" : "Planner rescue"} capacity: ${serverRunning}/${pool} server slots occupied; observation age ${age} ms${slots === 0 && pool > 0 ? "; no slots offered to new work" : ""}.`,
    );
  else if (checkingQueue) options.report?.("Queue check capacity unavailable.");
  const current =
    readable && slots >= 0 && pool > 0 && serverRunning >= 0 && age >= 0 && age < 300_000;
  return { observation: capacity, current: current ? { ...capacity, slots: pool } : undefined };
}

function controllerOccupancy(observation) {
  const { serverOccupied, serverPromised, serverOccupancyObservedAt } = observation ?? {};
  const readAt =
    Number.isSafeInteger(serverOccupancyObservedAt) && serverOccupancyObservedAt >= 0
      ? new Date(serverOccupancyObservedAt).toJSON()
      : null;
  if (!readAt || ![serverOccupied, serverPromised].every((n) => Number.isSafeInteger(n) && n >= 0))
    return "Controller occupancy breakdown unavailable.";
  return `Controller occupancy: ${serverOccupied} occupied, ${serverPromised} promised; read ${readAt}.`;
}

function stalledMutation(options, run, jobs) {
  const { repositoryId, prefix = "dt", now = Date.now() } = options;
  if (
    !owned(run, repositoryId) ||
    run.path !== ".github/workflows/mutation.yml" ||
    !["schedule", "workflow_dispatch"].includes(run.event) ||
    jobs.some(assigned)
  )
    return false;
  return jobs.some((job) => {
    const match = /^mutation-(ui|db|ui-core) \/ mutation \(([1-9]\d*)\) \/ shard$/.exec(job.name);
    return (
      match &&
      job.status === "queued" &&
      old(job, now) &&
      job.labels.includes("self-hosted") &&
      job.labels.includes(`${prefix}-${repositoryId}-${run.id}-1-mutation-${match[1]}-${match[2]}`)
    );
  });
}

function strandedJob({ repositoryId, prefix = "dt", now = Date.now() }, run, job) {
  return (
    job.name !== "changes" &&
    job.status === "queued" &&
    !job.runner_id &&
    now - waitingSince(job) > 1_800_000 &&
    serverLabel(job, repositoryId, prefix, run.id, 1)
  );
}

export async function recoverServer(options) {
  const { request, repository, wait = delay, plannersOnly = false, mutationOnly = false } = options;
  const capacity = plannersOnly ? currentServerCapacity(options).current : undefined;
  if (capacity && capacity.serverRunning >= capacity.slots) {
    options.report?.("Planner rescue skipped: server is full in a fresh capacity snapshot.");
    try {
      await serverHealth({ ...options, plannerSkipReason: "server full" });
    } catch (error) {
      options.report?.(`Planner diagnostics unavailable: ${error.message}`);
    }
    return { retried: [] };
  }
  const { strandedOnly } = options;
  const failedOnly = mutationOnly || strandedOnly;
  const pickups = [];
  const observe = (run, jobs) => {
    for (const job of jobs)
      if (job.runner_id > 0 && Date.parse(job.started_at) <= (options.now ?? Date.now()))
        pickups.push({ created: Date.parse(run.created_at), started: Date.parse(job.started_at) });
  };
  const retried = [],
    preserved = [],
    state = await serverHealth(
      {
        ...options,
        observe,
        onUnreadableJob: plannersOnly ? (message) => options.report?.(message) : undefined,
      },
      undefined,
      undefined,
      plannersOnly ? (message) => options.report?.(`Planner ${message}`) : undefined,
    );
  if (!failedOnly && !plannersOnly && state.stuck.length && (await completedServerTraffic(options)))
    return { retried };

  const oldest = (failedOnly ? state.waitingRuns : state.stuck).sort(
    (a, b) =>
      Date.parse(a.run_started_at || a.created_at) - Date.parse(b.run_started_at || b.created_at),
  );
  let completed,
    remaining = 10;
  for (const run of oldest) {
    const overtaken = (job) =>
      pickups.some((p) => p.created > Date.parse(run.created_at) && p.started > waitingSince(job));
    if (strandedOnly) {
      const newer = () => run.waiting.some(overtaken);
      if (!newer()) {
        completed ??= await inventory(
          inventoryReader(options),
          `/repos/${repository}/actions/workflows/ci.yml/runs?status=completed`,
          "workflow_runs",
          100,
        );
        while (remaining && completed.length && !newer()) {
          const other = completed.shift();
          if (
            owned(other, options.repositoryId) &&
            oldest.some(
              (candidate) => Date.parse(other.created_at) > Date.parse(candidate.created_at),
            )
          ) {
            remaining--;
            observe(other, await serverJobs(options, other));
          }
        }
      }
      if (!newer()) continue;
    }
    if (run.run_attempt > 1) {
      preserved.push(run.id);
      continue;
    }
    const path = `/repos/${repository}/actions/runs/${run.id}`;
    const openHead = async (current) => {
      for (const { number } of current.pull_requests ?? []) {
        if (!Number.isSafeInteger(number)) continue;
        const pull = await request(`/repos/${repository}/pulls/${number}`);
        if (
          pull.number === number &&
          pull.state === "open" &&
          pull.head?.sha === run.head_sha &&
          pull.head.repo?.id === options.repositoryId &&
          pull.base?.repo?.id === options.repositoryId
        )
          return true;
      }
      return false;
    };
    let retryRefusal;
    const eligible = async (cancelled = false) => {
      const current = await request(path);
      const skip = (reason) => {
        if (!plannersOnly) return;
        if (cancelled) retryRefusal = `post-cancel verification: ${reason}`;
        else plannerSkip(options, run, run.plannerJobs, reason);
      };
      if (
        current.id !== run.id ||
        current.run_attempt !== run.run_attempt ||
        current.head_sha !== run.head_sha ||
        (!cancelled && current.status === "completed")
      ) {
        skip("run identity changed or completed");
        return;
      }
      if (plannersOnly) {
        if (
          !owned(current, options.repositoryId) ||
          current.workflow_id !== run.workflow_id ||
          current.event !== "pull_request" ||
          current.pull_requests?.length !== 1 ||
          current.pull_requests[0].number !== run.pull_requests?.[0]?.number
        ) {
          skip("PR link missing or changed");
          return;
        }
        if (!(await openHead(current))) {
          skip("PR head changed or identity is not an open owned PR");
          return;
        }
      }
      if (
        strandedOnly &&
        (current.event !== run.event ||
          !owned(current, options.repositoryId) ||
          current.workflow_id !== run.workflow_id ||
          (run.event === "pull_request" && !(await openHead(current))))
      ) {
        options.report?.(`Skipped CI run ${run.id}. Run or PR changed.`);
        return;
      }
      const jobs = await runJobs(options, current);
      if (strandedOnly) {
        if (
          jobs.some(assigned) ||
          !jobs.some((job) => strandedJob(options, current, job) && overtaken(job))
        ) {
          preserved.push(run.id);
          return;
        }
        const failures = jobs
          .filter(
            (job) =>
              job.conclusion === "failure" ||
              (job.runner_id > 0 && ["timed_out", "cancelled"].includes(job.conclusion)),
          )
          .map((job) => job.id);
        options.report?.(
          `Stranded CI run ${run.id}, retry includes earlier failures: ${failures.join(", ") || "none"}.`,
        );
        return current;
      }
      if (mutationOnly) {
        if (current.workflow_id !== run.workflow_id || !stalledMutation(options, current, jobs))
          return;
        const capacity = (await options.refreshCapacity()).read;
        if (currentServerCapacity({ ...options, capacity }).current?.mutationAtLimit === true) {
          options.report?.(`Mutation run ${run.id} is waiting for its server share.`);
          return;
        }
        return current;
      }
      if (plannersOnly) {
        const planners = jobs.filter(
          (job) =>
            job.name === "changes" &&
            job.labels.includes("self-hosted") &&
            job.labels.includes(
              `${options.prefix || "dt"}-${options.repositoryId}-${run.id}-1-changes-1`,
            ),
        );
        const matchingState = planners.filter((job) =>
          cancelled
            ? job.status === "completed" && job.conclusion === "cancelled"
            : job.status === "queued" && !job.runner_id,
        );
        if (!matchingState.some((job) => old(job, options.now ?? Date.now()))) {
          if (!cancelled) skip("planning job no longer queued unassigned and old");
          else if (!planners.length) skip("planning job is missing or its label changed");
          else if (!matchingState.length) skip("planning job did not complete as cancelled");
          else skip("cancelled planning job age is unknown or below five minutes");
          return;
        }
      }
      if (
        jobs.some(
          (job) =>
            job.name !== "server-queue-watchdog" &&
            !(
              job.name === "changes" &&
              job.status === "completed" &&
              job.conclusion === "success"
            ) &&
            (assigned(job) ||
              job.runner_id > 0 ||
              (job.status === "completed" && !["skipped", "cancelled"].includes(job.conclusion))),
        )
      ) {
        skip("other work has started or completed");
        preserved.push(run.id);
        return;
      }
      return current;
    };
    if (!plannersOnly && !failedOnly && !(await eligible())) continue;
    if (
      !plannersOnly &&
      !failedOnly &&
      !(await serverHealth(options)).stuck.some(
        (current) => current.id === run.id && current.run_attempt === run.run_attempt,
      )
    )
      continue;
    let current;
    try {
      current = await eligible();
    } catch (error) {
      if (!plannersOnly || !(error instanceof GitHubUnreadable)) throw error;
      options.report?.(error.message);
      continue;
    }
    if (!current) continue;
    const beforeCancel = current;
    if (strandedOnly)
      options.report?.(
        `Recovering CI run ${run.id}. If this pass stops before retry, intervention is needed.`,
      );
    if (plannersOnly)
      options.report?.(
        `Recovering PR run ${run.id}; cancellation/retry pending. If this pass stops, intervention is needed.`,
      );
    try {
      await request(path + "/force-cancel", { method: "POST" });
    } catch (error) {
      throw new Error(
        `Stuck run ${run.id} force-cancel refused; intervention needed: ${error.message}`,
        { cause: error },
      );
    }
    for (let poll = 0; poll < 24; poll++) {
      current = await request(path);
      assert.ok(
        current.id === run.id &&
          current.run_attempt === run.run_attempt &&
          current.head_sha === run.head_sha,
        "Stuck run changed during cancellation",
      );
      if (current.status === "completed") break;
      await wait(5000);
    }
    assert.equal(current.status, "completed", "Stuck run cancellation did not finish");
    if (strandedOnly && current.conclusion !== "cancelled")
      throw new Error(
        `CI run ${run.id} ended with ${current.conclusion} without retry. Manual intervention needed.`,
      );
    if (current.conclusion === "cancelled") {
      try {
        if (strandedOnly && run.event === "pull_request" && !(await openHead(beforeCancel))) {
          options.report?.(`Cancelled CI run ${run.id} is obsolete.`);
          break;
        }
        if (plannersOnly) {
          if (!(await eligible(true))) {
            const number = run.pull_requests[0].number;
            const pull = await request(`/repos/${repository}/pulls/${number}`);
            if (
              pull.number === number &&
              (pull.state === "closed" ||
                (typeof pull.head?.sha === "string" && pull.head.sha !== run.head_sha))
            ) {
              options.report?.(`Cancelled PR run ${run.id} is obsolete; not retried.`);
              continue;
            }
            throw new Error(
              "Current-head PR identity or work could not be verified after cancellation",
            );
          }
        }
        await request(path + (failedOnly ? "/rerun-failed-jobs" : "/rerun"), { method: "POST" });
        retried.push(run.id);
        if (plannersOnly) options.report?.(`Retried PR run ${run.id} on GitHub.`);
      } catch (error) {
        if (strandedOnly)
          throw new Error(`Cancelled CI run ${run.id}, intervention needed: ${error.message}`, {
            cause: error,
          });
        if (!plannersOnly) throw error;
        if (retryRefusal) plannerSkip(options, run, run.plannerJobs, retryRefusal);
        throw new Error(`Cancelled PR run ${run.id}; intervention needed: ${error.message}`, {
          cause: error,
        });
      }
    }
    if (!plannersOnly) break;
  }
  for (const run of state.deferredPlanners ?? []) {
    try {
      const jobs = (await runJobs(options, run)).filter(
        (job) =>
          job.name === "changes" &&
          job.status === "queued" &&
          !job.runner_id &&
          job.labels.includes("self-hosted") &&
          old(job, options.now ?? Date.now()),
      );
      const reason = run.run_attempt !== 1 ? "retry run" : "run marked for hosted recovery";
      plannerSkip(options, run, jobs, reason);
    } catch (error) {
      options.report?.(
        `Planner diagnostics unavailable: run=${run.id} attempt=${run.run_attempt}; ${error.message}`,
      );
    }
  }
  return { retried, ...(preserved.length ? { preserved } : {}) };
}

async function* recentlyCompletedServerJobs(options, now) {
  const { repository, repositoryId } = options;
  const runs = await inventory(
    inventoryReader(options),
    `/repos/${repository}/actions/workflows/ci.yml/runs?status=completed`,
    "workflow_runs",
    100,
  );
  for (const run of runs) {
    if (!owned(run, repositoryId) || now - Date.parse(run.updated_at) > 300_000) continue;
    yield await serverJobs(options, run);
  }
}

async function completedServerTraffic(options) {
  const now = options.now ?? Date.now();
  for await (const jobs of recentlyCompletedServerJobs(options, now))
    if (jobs.some((job) => job.runner_id > 0 && now - Date.parse(job.completed_at) < 300_000))
      return true;
  return false;
}

async function completedServerPickups(options, now) {
  const pickups = [];
  for await (const jobs of recentlyCompletedServerJobs(options, now))
    pickups.push(...jobs.filter((job) => pickedUpRecently(job, now)));
  return pickups;
}

export async function needsServerProbe(options) {
  return !(await serverHealth(options)).recent && !(await completedServerTraffic(options));
}

export async function healthCommand(command, requestOptions, { report, output, refreshCapacity }) {
  const options = { ...requestOptions, healthInventory: command !== "route" };
  try {
    if (command === "mutation-route") {
      const { live, read } = await refreshCapacity();
      const capacity = live && read();
      const age = (options.now ?? Date.now()) - capacity.observedAt;
      const server =
        live &&
        age >= 0 &&
        age < 300_000 &&
        capacity.serverWaiting === 0 &&
        capacity.serverRunning < capacity.slots &&
        Number.isSafeInteger(capacity.mutationFree) &&
        capacity.mutationFree > 0;
      const route = server ? "server" : "hosted";
      output(`server_route=${route}`);
      report(`Mutation route: ${route}. Capacity: ${JSON.stringify(capacity)}`);
    } else if (command === "route") {
      let answer;
      try {
        answer = await serverRoute({ ...options, report });
      } catch (error) {
        answer = {
          route: "hosted",
          blind: true,
          reason: `CI routing inputs could not be verified; using GitHub: ${error.message}`,
        };
      }
      if (options.families) {
        const families = options.families.filter((family) => family.enabled);
        let remaining = answer.serverJobLimit ?? 0;
        const serverJobs = {};
        for (const { id, count, server = count } of families) {
          if (remaining === 0) break;
          const selected = Math.min(count, server, remaining);
          serverJobs[id] = selected;
          remaining -= selected;
        }
        output(`server_families=${JSON.stringify(families)}`);
        output(`server_jobs=${JSON.stringify(serverJobs)}`);
        output(`server_route_attempt=${options.attempt}`);
        if (options.attempt === 1)
          report(`CI server job candidates: ${JSON.stringify(serverJobs)}`);
      }
      output(`server_route=${answer.route}`);
      report(`CI route: ${answer.route}; ${answer.reason}`);
      if (answer.blind) report(`CI_ROUTE_BLIND run=${options.runId} attempt=${options.attempt}`);
    } else if (command === "check") {
      let short = false;
      const unreadableRuns = [];
      const state = await serverHealth(
        {
          ...options,
          plannersOnly: false,
          onUnreadableJob: (message, runId) => {
            unreadableRuns.push(runId);
            report(message);
          },
        },
        undefined,
        undefined,
        (message) => {
          short = true;
          report(`Queued workflow ${message}`);
        },
      );
      const waitingRunIds = state.waitingRuns.map((run) => run.id).join(", ");
      const update = waitingRunIds ? await refreshCapacity?.() : undefined;
      const { observation, current: capacity } = waitingRunIds
        ? currentServerCapacity(
            { ...options, capacity: update?.read ?? options.capacity, report },
            true,
          )
        : {};
      const controllerReadAt = capacity?.serverOccupancyObservedAt ?? capacity?.observedAt;
      const runnersBusyAtScanStart = state.busyRunnerStarts.size;
      if (capacity && capacity.serverRunning >= capacity.slots) {
        report(`Server runner pool is full. Runs ${waitingRunIds} are still waiting.`);
      } else if (
        capacity &&
        update?.live &&
        Number.isSafeInteger(controllerReadAt) &&
        controllerReadAt >= 0 &&
        runnersBusyAtScanStart >= capacity.slots &&
        capacity.serverRunning +
          [...state.busyRunnerStarts.values()].filter((start) => start > controllerReadAt).length >=
          capacity.slots
      ) {
        const scanTime = new Date(state.scanStartedAt).toISOString();
        report(
          `Server runner pool is full based on ${runnersBusyAtScanStart} busy runners at scan start ${scanTime}. Runs ${waitingRunIds} are still waiting.`,
        );
      } else {
        const { waitingWithRecentPickup } = state;
        if (waitingWithRecentPickup.size)
          report(
            `Recent server pickup in waiting runs ${[...waitingWithRecentPickup].join(", ")}.`,
          );
        const candidates = state.waitingRuns.filter((run) => !waitingWithRecentPickup.has(run.id));
        let pickups;
        if (capacity && candidates.length) {
          try {
            const completed = await completedServerPickups(options, state.scanStartedAt);
            pickups = [
              ...new Map(
                [...state.recentPickups, ...completed].map((job) => [job.id, job]),
              ).values(),
            ];
          } catch (error) {
            report(
              `Completed CI runs unreadable; could not confirm the queue is moving: ${error.message}`,
            );
          }
        }
        const free = capacity && capacity.slots - capacity.serverRunning;
        const unpickedRunIds = candidates.map((run) => run.id).join(", ");
        if (pickups?.length >= free) {
          report(
            `Server queue is moving: ${pickups.length} server jobs started in the last five minutes; runs ${unpickedRunIds} are still waiting; ${free} of ${capacity.slots} slots free.`,
          );
        } else if (unpickedRunIds) {
          const occupancy = controllerOccupancy(observation);
          const partial = unreadableRuns.length
            ? ` Unreadable job inventory for run IDs ${unreadableRuns.join(", ")}.`
            : "";
          report(occupancy);
          assert.fail(
            `SERVER STUCK: runs ${unpickedRunIds} have jobs waiting at least five minutes for a server runner. ${occupancy}${partial}`,
          );
        }
      }
      if (short)
        report("Queued workflow inventory was short; unread runs may contain waiting work.");
      else if (!waitingRunIds && !unreadableRuns.length)
        report("No stalled server queue needs attention.");
    } else if (
      ["recover", "recover-planners", "recover-mutation", "recover-stranded"].includes(command)
    ) {
      const { retried, preserved = [] } = await recoverServer({
        ...options,
        plannersOnly: command === "recover-planners",
        strandedOnly: command === "recover-stranded",
        mutationOnly: command === "recover-mutation",
        refreshCapacity,
        report,
      });
      if (preserved.length)
        report(
          `Preserved runs ${preserved.join(", ")} because work has started or completed, or this is already a retry.`,
        );
      if (retried.length || !preserved.length)
        report(
          retried.length
            ? `SERVER STUCK: cancelled and retried runs ${retried.join(", ")} after ${command === "recover-stranded" ? "a server job waited over thirty minutes" : `five minutes without assigned${command === "recover" ? " or recently progressing server" : ""} work`}.`
            : command === "recover-planners"
              ? "No planner was retried."
              : command === "recover-stranded"
                ? "No stranded CI run was retried."
                : "No stalled server run needed recovery.",
        );
    } else {
      assert.equal(command, "probe", "Unknown server health command");
      if (await needsServerProbe(options)) {
        await options.request(`/repos/${options.repository}/actions/workflows/ci.yml/dispatches`, {
          method: "POST",
          body: { ref: options.ref, inputs: { server_probe: true } },
        });
        report("Dispatched one server pickup probe after no recent server traffic was observed.");
      } else report("Server traffic was observed; no idle probe is needed.");
    }
  } catch (error) {
    if (!(error instanceof InventoryUnavailable)) throw error;
    report(
      command === "recover-planners"
        ? `Server inventory unavailable; planner recovery stopped: ${error.message}`
        : `Server inventory unavailable; ${command} made no change: ${error.message}`,
    );
  }
}

export function githubRequest(
  path,
  { method = "GET", body, token, healthInventory = false } = {},
  execute = execFileSync,
) {
  const args = ["api", path, "--method", method];
  if (body !== undefined) args.push("--input", "-");
  const options = {
    encoding: "utf8",
    timeout: 15000,
    maxBuffer: 2 * 1024 * 1024,
    input: body === undefined ? undefined : JSON.stringify(body),
    ...(token ? { env: { ...process.env, GH_TOKEN: token } } : {}),
  };
  const retries = healthInventory ? 2 : 1;
  let result;
  for (let attempt = 0; ; attempt++) {
    try {
      result = execute("gh", args, options);
      break;
    } catch (error) {
      const text = `${error.stderr ?? ""}\n${error.message}`;
      const status =
        error.code === "ETIMEDOUT"
          ? "timed out"
          : (/\bHTTP 5\d\d\b/.exec(text)?.[0] ?? /unexpected end of JSON input/.exec(text)?.[0]);
      if (method !== "GET" || !status || /\bHTTP 4\d\d\b/.test(text)) throw error;
      if (attempt === retries) {
        if (healthInventory) throw new GitHubUnreadable(`GitHub unreadable: ${path} (${status})`);
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    }
  }
  return result.trim() ? JSON.parse(result) : null;
}

export async function main(command, env = process.env, request = githubRequest) {
  const report = (line) => {
    console.log(line);
    appendFileSync(env.GITHUB_STEP_SUMMARY, line + "\n");
  };
  const snapshot = () => JSON.parse(env.CAPACITY);
  const refreshCapacity = async () => {
    let read = snapshot;
    let source = "snapshot (no read token)";
    if (env.CAPACITY_READ_TOKEN) {
      try {
        const response = await request(
          `/repos/${env.GITHUB_REPOSITORY}/actions/variables/DISPOSABLE_TESTS_CAPACITY`,
          { token: env.CAPACITY_READ_TOKEN },
        );
        const fresh = JSON.parse(response.value);
        assert.ok(validCapacity(fresh), "Unknown server capacity");
        read = () => fresh;
        source = "fresh";
      } catch {
        source = "snapshot (fresh read failed)";
      }
    }
    return {
      live: source === "fresh",
      read: () => {
        report(`CI capacity source: ${source}`);
        return read();
      },
    };
  };
  const capacity =
    command === "route" || command === "recover-planners"
      ? (await refreshCapacity()).read
      : snapshot;
  await healthCommand(
    command,
    {
      request,
      repository: env.GITHUB_REPOSITORY,
      repositoryId: Number(env.GITHUB_REPOSITORY_ID),
      runId: Number(env.GITHUB_RUN_ID),
      attempt: Number(env.GITHUB_RUN_ATTEMPT),
      capacity,
      families: env.FAMILIES ? JSON.parse(env.FAMILIES) : undefined,
      hostedAttempts:
        command === "recover-planners" && env.HOSTED_ATTEMPTS
          ? JSON.parse(env.HOSTED_ATTEMPTS)
          : {},
      prefix: env.LABEL_PREFIX || "dt",
      ref: "main",
    },
    {
      output: (line) => appendFileSync(env.GITHUB_OUTPUT, line + "\n"),
      report,
      refreshCapacity,
    },
  );
}
// Inline rather than scripts/is-main-script.mjs: CI downloads this file alone to $RUNNER_TEMP.
function isMainScript() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMainScript()) await main(process.argv[2]);
