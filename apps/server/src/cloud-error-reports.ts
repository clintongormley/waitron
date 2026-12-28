import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { incidentRelease } from "@waitron/core";
import {
  type Database,
  defineSettingsDocument,
  readSettings,
  saveSettings,
  withTransaction,
} from "@waitron/db";
import { mkdirDurable, writeFileDurable } from "@waitron/provisioning";
import { AppError, INCIDENT_SOURCES } from "@waitron/shared";
import { CLOUD_ERROR_REPORTS_FILE } from "@waitron/store";
import { sql } from "drizzle-orm";
import {
  cloudReportBinding,
  sameCloudReportBinding,
  type CloudReportBinding,
} from "./cloud-report-binding.js";
import type { CloudConnection } from "./cloud-client.js";
import { errnoOf } from "./errno.js";
import type { JobDefinition } from "./job-runner.js";

interface Options {
  db: Database;
  stateDir: string;
  venueDir: string;
  environment: string;
  connection?: Pick<CloudConnection, "errorReportRegistration" | "sendErrorReport">;
}

export const CLOUD_ERROR_REPORTS = defineSettingsDocument<{ enabled: boolean }>({
  module: "cloud_error_reports",
  version: 1,
  transfers: false,
  defaults: () => ({ enabled: true }),
  parse(value) {
    const enabled = (value as { enabled?: unknown } | null)?.enabled;
    return typeof enabled === "boolean"
      ? { ok: true, doc: { enabled } }
      : { ok: false, field: "enabled" };
  },
});

type Cursor = { row: string; id: string };
type Occurrence = Cursor & { code: string; source: string; version: string; time: string };
type Pending = { end: Cursor | null; operationId: string; body: string };
type State = CloudReportBinding & {
  /** The database's choice, for a start that cannot read it. */
  enabled?: boolean;
  /** When reports were last turned back on: a failed start from before then is never sent. */
  since?: number;
  cursor: Cursor | null;
  pending?: Pending;
  unreadableReplies?: Pick<ReportedOccurrence, "code" | "version" | "time">[];
};

// A bounded read lets the next pass take the rest of a large run of the same error.
const occurrencesPerReport = 500;
const intervalMs = 10_000;
const sources = new Set<string>(INCIDENT_SOURCES);

type ReportedOccurrence = Pick<Occurrence, "code" | "source" | "version"> & {
  time: number;
  count: number;
};

export function isReportableCode(code: string): boolean {
  return code.length <= 128 && /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(code);
}

export function errorReportBody(error: ReportedOccurrence): string {
  const { code, source, version, time, count } = error;
  return JSON.stringify({ code, source, version, time, count, logs: [] });
}

export function errorReportExample(
  now: Date,
  version: string | null = incidentRelease(),
): string | undefined {
  if (version === null) return undefined;
  return errorReportBody({
    code: "route.dish_not_sent",
    source: "device",
    version,
    time: now.getTime(),
    count: 2,
  });
}

export function errorReportExampleField(now = new Date()): { errorReportExample?: string } {
  const example = errorReportExample(now);
  return example === undefined ? {} : { errorReportExample: example };
}

export function createCloudErrorReports({
  db,
  stateDir,
  venueDir,
  environment,
  connection,
}: Options) {
  const file = join(stateDir, CLOUD_ERROR_REPORTS_FILE);
  const binding = cloudReportBinding(db, venueDir, environment, async () =>
    connection?.errorReportRegistration(),
  );
  let tail = Promise.resolve();
  let active: AbortController | undefined;
  function turn<T>(action: () => Promise<T>): Promise<T> {
    const result = tail.then(action);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  async function read(): Promise<State | undefined | null> {
    let value: unknown;
    try {
      value = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if (errnoOf(error) === "ENOENT") return undefined;
      if (error instanceof SyntaxError) return null;
      throw error;
    }
    if (!value || typeof value !== "object") return null;
    const state = value as State;
    if (!("cursor" in state)) return null;
    return state.venue === binding.venue() ? state : undefined;
  }
  async function start(enabled: boolean, cursor: Cursor | null): Promise<State> {
    const current = await binding.current(enabled);
    if (!current.venue) throw new AppError("cloud.not_configured", {});
    return { ...current, venue: current.venue, cursor };
  }
  async function save(state: State): Promise<void> {
    await mkdirDurable(dirname(file), 0o700);
    await writeFileDurable(file, JSON.stringify(state), 0o600);
  }
  function latest(): Cursor | null {
    return (
      db.get<Cursor>(
        sql`select cast(rowid as text) as row, id from incidents order by rowid desc limit 1`,
      ) ?? null
    );
  }
  function cursorMatches(cursor: Cursor | null): boolean {
    return (
      cursor === null ||
      db.get<{ id: string }>(sql`
      select id from incidents where rowid = cast(${cursor.row} as integer)
    `)?.id === cursor.id
    );
  }
  async function bound(): Promise<{ state: State; registration?: string } | undefined> {
    if (!connection) return undefined;
    let state = await read();
    const { doc, revision } = await readSettings(db, CLOUD_ERROR_REPORTS);
    if (state === null) return undefined;
    // A replacement has the choice but no position separating earlier opt-outs.
    state ??= await start(doc.enabled, revision ? latest() : null);
    if (state.enabled !== doc.enabled) {
      state.enabled = doc.enabled;
      await save(state);
    }
    if (!doc.enabled) return undefined;
    const current = await binding.current();
    const { registration } = current;
    if (!sameCloudReportBinding(state, current) || !cursorMatches(state.cursor)) {
      state.database = current.database;
      state.cursor = latest();
      if (state.registration !== undefined || registration !== undefined)
        state.registration = registration ?? null;
      delete state.pending;
      delete state.unreadableReplies;
      await save(state);
    }
    return { state, registration };
  }
  async function prepare(): Promise<{ pending: Pending; registration: string } | undefined> {
    const { state, registration } = (await bound()) ?? {};
    if (!state || !registration) return undefined;
    if (state.pending) return { pending: state.pending, registration };
    const waiting = state.unreadableReplies?.shift();
    if (waiting) {
      const body = errorReportBody({ ...waiting, source: "fiscal_filing", count: 1 });
      state.registration = registration;
      state.pending = { end: state.cursor, operationId: randomUUID(), body };
      await save(state);
      return { pending: state.pending, registration };
    }

    const rows = db.all<Occurrence>(sql`
      select cast(rowid as text) as row, id, code, source, release_version as version, detected_at as time
      from incidents where rowid > cast(${state.cursor?.row ?? "0"} as integer)
        and severity = 'error' and release_version is not null
      order by rowid limit ${occurrencesPerReport}
    `);
    const first = rows[0];
    if (!first) {
      if (state.registration === undefined) {
        state.registration = registration;
        await save(state);
      }
      return undefined;
    }
    let end = first;
    let count = 0;
    let time = Date.parse(first.time);
    for (const row of rows) {
      if (row.code !== first.code || row.source !== first.source || row.version !== first.version)
        break;
      end = row;
      count++;
      time = Math.max(time, Date.parse(row.time));
    }
    state.registration = registration;
    const cursor = { row: end.row, id: end.id };
    if (
      !sources.has(first.source) ||
      !isReportableCode(first.code) ||
      !Number.isSafeInteger(time) ||
      time < 0
    ) {
      state.cursor = cursor;
      await save(state);
      return undefined;
    }
    const body = errorReportBody({ ...first, time, count });
    state.pending = { end: cursor, operationId: randomUUID(), body };
    await save(state);
    return { pending: state.pending, registration };
  }
  return {
    enabled: async () =>
      (await read()) !== null && (await readSettings(db, CLOUD_ERROR_REPORTS)).doc.enabled,
    setEnabled: (enabled: boolean, initialiseOnly = false, personId: string | null = null) =>
      turn(async () => {
        const { doc, revision } = await readSettings(db, CLOUD_ERROR_REPORTS);
        if (revision && (initialiseOnly || (doc.enabled === enabled && (await read()) !== null)))
          return doc.enabled;
        const state = await start(enabled, latest());
        if (enabled && !doc.enabled) state.since = Date.now();
        // Establish the cutoff before allowing sends. A failed opt-out must not reset the queue.
        if (enabled) await save({ ...state, enabled: doc.enabled });
        await withTransaction(db, (tx) =>
          saveSettings(tx, CLOUD_ERROR_REPORTS, {
            doc: { enabled },
            expectedRevision: revision,
            personId,
          }),
        );
        if (!enabled) active?.abort();
        await save({ ...state, enabled });
        return enabled;
      }),
    queue: (code: string) =>
      turn(async () => {
        const { state, registration } = (await bound()) ?? {};
        const version = incidentRelease();
        if (!state || version === null) return;
        if (registration) state.registration = registration;
        const waiting = (state.unreadableReplies ??= []);
        // A save can fail with the file already in place, so the caller queues the code again.
        if (!waiting.some((reply) => reply.code === code && reply.version === version))
          waiting.push({ code, version, time: Date.now() });
        await save(state);
      }),
    async run(signal: AbortSignal): Promise<boolean> {
      const attempt = await turn(async () => {
        if (signal.aborted || active) return undefined;
        const batch = await prepare();
        if (!batch || signal.aborted) return undefined;
        active = new AbortController();
        return { ...batch, controller: active };
      });
      if (!attempt) return false;
      const { controller, pending, registration } = attempt;
      const request = AbortSignal.any([signal, controller.signal]);
      try {
        if (request.aborted) return false;
        try {
          await connection!.sendErrorReport(
            registration,
            pending.operationId,
            pending.body,
            request,
          );
        } catch (error) {
          if (request.aborted) return false;
          if (!(error instanceof AppError && error.code === "cloud.request_invalid")) throw error;
        }
        await turn(async () => {
          const state = await read();
          if (request.aborted || state?.pending?.operationId !== pending.operationId) return;
          state.cursor = pending.end;
          delete state.pending;
          await save(state);
        });
        return true;
      } finally {
        active = undefined;
      }
    },
  };
}

export function cloudErrorReportsJob(
  reports: ReturnType<typeof createCloudErrorReports>,
  isPrimary: () => boolean,
): JobDefinition {
  return {
    name: "cloud.error_reports",
    applies: isPrimary,
    minSleepMs: intervalMs,
    maxSleepMs: 60_000,
    backoff: { firstMs: 30_000, maxMs: 300_000 },
    async pass({ signal }) {
      const sent = await reports.run(signal);
      return { nextDueAt: sent ? new Date(Date.now() + intervalMs) : null };
    },
  };
}
