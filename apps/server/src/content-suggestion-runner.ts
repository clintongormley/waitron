import { randomUUID } from "node:crypto";
import type { JobDefinition } from "./job-runner.js";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import { AppError, hasCode, isAppError, type ErrorCode } from "@waitron/shared";
import {
  readActiveSuggestionJob,
  recordSuggestionJobEnded,
  recordSuggestionJobProgress,
  recordSuggestionJobRefused,
  recordSuggestionJobReleased,
  recordSuggestionJobSubmitted,
  storeSuggestionPage,
  type SuggestionJobRow,
  type SuggestionPage,
  type TranslationContext,
} from "@waitron/menu";
import type { CloudConnection } from "./cloud-client.js";
import type { CloudReason } from "./cloud-translation.js";
import "@waitron/menu/src/errors.js";
import "./errors.js";

export type RunnerStep = "idle" | "wait" | "again";

export const JOB_LIFETIME_MS = 24 * 60 * 60 * 1000;

const POLL_MS = 5000;
const IDLE_MS = 60000;
const FIRST_BACKOFF_MS = 5000;
const LAST_BACKOFF_MS = 60000;

const FAILURE: Record<CloudReason, "provider" | "consent" | "limit"> = {
  provider_unavailable: "provider",
  provider_failed: "provider",
  consent_required: "consent",
  limit_reached: "limit",
};

export interface ContentSuggestionRunnerDeps {
  db: Database;
  connection: Pick<CloudConnection, "translation" | "translationService">;
  context: TranslationContext;
  isPrimary: () => boolean;
  now?: () => Date;
}

function is(error: unknown, code: ErrorCode): boolean {
  return isAppError(error) && error.code === code;
}

function submitRefusal(
  error: unknown,
): { refusal: "consent" | "limit" | "job_running"; fits: number | null } | null {
  if (!isAppError(error)) return null;
  if (hasCode(error, "content.suggestion_limit_reached"))
    return { refusal: "limit", fits: error.params.fits };
  if (error.code === "content.suggestion_consent_required")
    return { refusal: "consent", fits: null };
  if (error.code === "content.suggestion_job_running")
    return { refusal: "job_running", fits: null };
  return null;
}

export function createContentSuggestionRunner(deps: ContentSuggestionRunnerDeps) {
  const now = deps.now ?? (() => new Date());
  const { translation } = deps.connection;
  const record = (fn: (tx: Transaction) => Promise<void>) => withTransaction(deps.db, fn);

  /** Ends an open job; a finished one only needs its release recorded. */
  async function close(
    job: SuggestionJobRow,
    state: "failed" | "expired",
    failure: "not_connected" | "rejected" | null,
  ): Promise<RunnerStep> {
    const at = now();
    await record((tx) =>
      job.state === "submitting" || job.state === "running"
        ? recordSuggestionJobEnded(tx, job.id, state, failure, at)
        : recordSuggestionJobReleased(tx, job.id),
    );
    return "again";
  }

  async function submit(
    job: SuggestionJobRow,
    body: string,
    signal?: AbortSignal,
  ): Promise<RunnerStep> {
    try {
      // The job's id is the operation ID, so a retry is the same job to Cloud.
      const reply = await translation.submit(job.id, body, signal);
      await record((tx) => recordSuggestionJobSubmitted(tx, job.id, reply));
      return "again";
    } catch (error) {
      const refused = submitRefusal(error);
      if (refused) {
        const at = now();
        await record((tx) =>
          recordSuggestionJobRefused(tx, job.id, refused.refusal, refused.fits, at),
        );
        return "again";
      }
      if (is(error, "cloud.request_invalid")) return close(job, "failed", "rejected");
      throw error;
    }
  }

  async function poll(
    job: SuggestionJobRow,
    cloudJobId: string,
    signal?: AbortSignal,
  ): Promise<RunnerStep> {
    try {
      const status = await translation.status(cloudJobId, signal);
      if (status.state === "queued" || status.state === "running") {
        await record((tx) => recordSuggestionJobProgress(tx, job.id, status));
        return "wait";
      }
      if (status.state === "done" || status.state === "partly_done") {
        // Collect's reply carries no reason; the status that finished the job does.
        const reason =
          status.reason === "limit_reached" || status.reason === "provider_failed"
            ? { reason: status.reason }
            : {};
        let cursor = job.collectCursor ?? 0;
        for (;;) {
          const collected = await translation.collect(cloudJobId, cursor, signal);
          const page: SuggestionPage = { ...collected, cursor, ...reason };
          const at = now();
          const stored = await withTransaction(deps.db, (tx) =>
            storeSuggestionPage(tx, job.id, page, deps.context, at),
          );
          if (stored !== "stored" || collected.nextCursor === null) return "again";
          cursor = collected.nextCursor;
        }
      }
      if (status.state === "failed") {
        const failure = FAILURE[status.reason!];
        const at = now();
        await record((tx) => recordSuggestionJobEnded(tx, job.id, "failed", failure, at));
        return "again";
      }
      return await close(job, "expired", null);
    } catch (error) {
      if (is(error, "content.suggestion_expired")) return close(job, "expired", null);
      if (is(error, "cloud.request_invalid")) {
        await abandon(job, signal);
        return close(job, "failed", "rejected");
      }
      throw error;
    }
  }

  async function release(
    job: SuggestionJobRow,
    cloudJobId: string,
    signal?: AbortSignal,
  ): Promise<RunnerStep> {
    try {
      await translation.release(cloudJobId, signal);
    } catch (error) {
      if (!is(error, "content.suggestion_expired")) throw error;
    }
    await record((tx) => recordSuggestionJobReleased(tx, job.id));
    return "again";
  }

  async function abandon(
    job: Pick<SuggestionJobRow, "id">,
    signal?: AbortSignal,
    atExpiry = false,
  ): Promise<void> {
    try {
      await translation.abandon(job.id, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      if (!atExpiry && !is(error, "cloud.request_invalid") && !is(error, "cloud.not_configured"))
        throw error;
    }
  }

  const drafts = new Map<(signal?: AbortSignal) => Promise<RunnerStep>, (error: unknown) => void>();

  function draft(
    body: string,
    client: AbortSignal,
  ): Promise<{ names: Record<string, string>; placeholder: boolean }> {
    return new Promise((resolve, reject) => {
      client.throwIfAborted();
      const id = randomUUID();
      let cleanup = false;
      let started = false;
      let jobId: string | undefined;
      function cancel() {
        if (!started) drafts.delete(advance);
        reject(client.reason);
      }
      async function advance(signal?: AbortSignal): Promise<RunnerStep> {
        if (cleanup) {
          await abandon({ id }, signal);
          drafts.delete(advance);
          return "again";
        }
        let finished = false;
        try {
          client.throwIfAborted();
          if (!jobId) {
            if ((await deps.connection.translationService()) !== "on")
              throw new AppError("cloud.not_configured", {});
            client.throwIfAborted();
            started = true;
            jobId = (await translation.submit(id, body, signal)).jobId;
            return "again";
          }
          const { state, reason } = await translation.status(jobId, signal);
          if (state === "queued" || state === "running") return "wait";
          const page = state === "done" ? await translation.collect(jobId, 0, signal) : null;
          await translation.release(jobId, signal);
          finished = true;
          const result = page?.results[0];
          if (!result && reason === "limit_reached")
            throw new AppError("content.suggestion_limit_reached", { fits: 0 });
          if (!result && reason === "consent_required")
            throw new AppError("content.suggestion_consent_required", {});
          if (!result) throw new AppError("content.suggestion_service_unavailable", {});
          resolve({ names: result.names, placeholder: result.placeholder });
        } catch (error) {
          reject(error);
          cleanup = started && !finished && !submitRefusal(error);
        }
        client.removeEventListener("abort", cancel);
        if (cleanup) await abandon({ id }, signal);
        drafts.delete(advance);
        return "again";
      }
      client.addEventListener("abort", cancel, { once: true });
      drafts.set(advance, (error) => {
        if (started) return;
        client.removeEventListener("abort", cancel);
        drafts.delete(advance);
        reject(error);
      });
    });
  }

  async function step(signal?: AbortSignal): Promise<RunnerStep> {
    if (!deps.isPrimary()) return "idle";
    const job = await withTransaction(deps.db, (tx) => readActiveSuggestionJob(tx));
    if (!job) {
      const advance = drafts.keys().next().value;
      if (!advance) return "idle";
      try {
        return await advance(signal);
      } catch (error) {
        for (const failWaiting of drafts.values()) failWaiting(error);
        throw error;
      }
    }
    // A refusal that keeps coming back would otherwise hold the run open, refusing every new one. A
    // job made more than its lifetime ahead of now was made before the clock stepped back.
    const age = now().getTime() - Date.parse(job.createdAt);
    const incomplete = job.state === "failed" && job.failure === "rejected";
    const unfinished = job.state === "submitting" || job.state === "running";
    if (age >= JOB_LIFETIME_MS || age < -JOB_LIFETIME_MS) {
      if (unfinished || incomplete) await abandon(job, signal, true);
      return close(job, "expired", null);
    }
    const service = await deps.connection.translationService();
    if (service === "not_connected") return close(job, "failed", "not_connected");
    if (incomplete || (unfinished && service === "off")) await abandon(job, signal);
    if (incomplete) return close(job, "failed", "rejected");
    if (service === "off") return close(job, "failed", "not_connected");
    if (job.state === "submitting")
      return job.body === null ? close(job, "failed", "rejected") : submit(job, job.body, signal);
    if (job.cloudJobId === null) return close(job, "failed", "rejected");
    return job.state === "running"
      ? poll(job, job.cloudJobId, signal)
      : release(job, job.cloudJobId, signal);
  }

  return { step, draft, hasDrafts: () => drafts.size > 0 };
}

export type ContentSuggestionRunner = ReturnType<typeof createContentSuggestionRunner>;

export function suggestionsJob(
  runner: ContentSuggestionRunner,
  isPrimary: () => boolean,
  onError?: (error: unknown) => void,
): JobDefinition {
  return {
    name: "cloud.suggestions",
    applies: isPrimary,
    minSleepMs: 0,
    maxSleepMs: IDLE_MS,
    backoff: { firstMs: FIRST_BACKOFF_MS, maxMs: LAST_BACKOFF_MS },
    async pass({ now, signal }) {
      try {
        const next = await runner.step(signal);
        return {
          nextDueAt: new Date(
            now.getTime() + (next === "again" ? 0 : next === "wait" ? POLL_MS : IDLE_MS),
          ),
        };
      } catch (error) {
        if (!signal.aborted) {
          onError?.(error);
          throw error;
        }
        return { nextDueAt: null };
      }
    },
  };
}
