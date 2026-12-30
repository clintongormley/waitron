import { RECOVERY_STATE_FILE } from "@waitron/store";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { VENUE_HOLDER_KINDS, type VenueHolderKind } from "@waitron/db";
import { builtRelease, type ErrorCode } from "@waitron/shared";
import { bootReader } from "./boot-reader.js";
import { writeFileDurable } from "./fs-atomic.js";

/** Where a box sits on the escalation, and therefore whether it can still SELL. */
export type RecoveryLevel = "normal" | "recovery";

export interface RecoveryState {
  setupRetried?: true;
  triedAgain?: true;
  triedSafeMode?: true;
  failures: number;
  level: RecoveryLevel;
  lastErrorCode: string | null;
  lastFailureAt: string | null;
  /** How many times the count has been cleared. An attempt that takes its own failure back uses it
   *  to tell whether a clear has already removed that failure (`withoutAttempt`). */
  clears: number;
  /** Which kind of program held the venue folder when a start was refused by a holder that had
   *  stopped writing its heartbeat. Absent when unknown, and for every other failure. */
  holderKind?: VenueHolderKind;
  /** Present, and true, only when the running server stopped itself; it holds the box at
   *  `recovery` whatever the count, until a clear. */
  refused?: true;
  /** The trigger names whose fault made the running server stop; kept only beside `refused`. */
  refusedTriggers?: RefusedTriggers;
  /** The release number of the build that failed; absent for a build without one. */
  version?: string;
  /** Linux's id of the machine start it failed in; kept only beside `version`. */
  bootId?: string;
}

export interface RefusedTriggers {
  missing: string[];
  altered: string[];
}

export const FRESH: RecoveryState = {
  failures: 0,
  level: "normal",
  lastErrorCode: null,
  lastFailureAt: null,
  clears: 0,
};

const RECOVERY_AT = 3;

export function levelFor(failures: number, refused = false, triedAgain = false): RecoveryLevel {
  return refused || failures >= (triedAgain ? 1 : RECOVERY_AT) ? "recovery" : "normal";
}

export function runningVersion(): string | undefined {
  const release = builtRelease();
  return release.bundled ? (release.version ?? undefined) : undefined;
}

/**
 * The one builder of a failure record. The holder's kind is carried only when given: it names the
 * program holding the folder, and a later failure of any other kind must not show that name.
 */
function failureRecord(
  state: RecoveryState,
  failures: number,
  errorCode: string,
  at: Date,
  holderKind?: VenueHolderKind,
): RecoveryState {
  const refused = state.refused === true;
  const record: RecoveryState = {
    failures,
    level: levelFor(failures, refused, state.triedAgain),
    lastErrorCode: errorCode,
    lastFailureAt: at.toISOString(),
    clears: state.clears,
  };
  if (state.triedAgain) record.triedAgain = true;
  if (state.triedSafeMode) record.triedSafeMode = true;
  if (holderKind !== undefined) record.holderKind = holderKind;
  if (refused) {
    record.refused = true;
    if (state.refusedTriggers !== undefined) record.refusedTriggers = state.refusedTriggers;
  }
  const version = runningVersion();
  if (version !== undefined) {
    record.version = version;
    const { id } = bootReader().readBoot();
    if (id !== null) record.bootId = id;
  }
  return record;
}

export function afterFailure(state: RecoveryState, errorCode: string, at: Date): RecoveryState {
  return failureRecord(state, state.failures + 1, errorCode, at);
}

/**
 * Read `<stateDir>/recovery.json`. An absent OR unreadable file is FRESH, never a throw: this is
 * the file consulted on the path that exists to recover a broken box, so a corrupt copy of it must
 * not itself be what prevents booting.
 */
export async function readRecoveryState(stateDir: string): Promise<RecoveryState> {
  let text: string;
  try {
    text = await readFile(join(stateDir, RECOVERY_STATE_FILE), "utf8");
  } catch {
    return FRESH;
  }
  try {
    const raw = JSON.parse(text) as Partial<RecoveryState>;
    const failures = typeof raw.failures === "number" && raw.failures >= 0 ? raw.failures : 0;
    const refused = raw.refused === true;
    const state: RecoveryState = {
      failures,
      level: levelFor(failures, refused, raw.triedAgain === true),
      lastErrorCode: typeof raw.lastErrorCode === "string" ? raw.lastErrorCode : null,
      lastFailureAt: typeof raw.lastFailureAt === "string" ? raw.lastFailureAt : null,
      clears: Number.isSafeInteger(raw.clears) && (raw.clears as number) >= 0 ? raw.clears! : 0,
    };
    // The page turns the kind into wording through a closed table, so only a member of the set
    // is kept.
    const kind = VENUE_HOLDER_KINDS.find((known) => known === raw.holderKind);
    if (raw.triedAgain === true) state.triedAgain = true;
    if (state.triedAgain && raw.triedSafeMode === true) state.triedSafeMode = true;
    if (raw.setupRetried === true) state.setupRetried = true;
    if (kind !== undefined) state.holderKind = kind;
    if (typeof raw.version === "string") state.version = raw.version;
    if (typeof raw.bootId === "string") state.bootId = raw.bootId;
    if (refused) {
      state.refused = true;
      const triggers = triggersIn(raw.refusedTriggers);
      if (triggers !== undefined) state.refusedTriggers = triggers;
    }
    return state;
  } catch {
    return FRESH;
  }
}

function namesIn(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((name) => typeof name === "string")
    ? [...(value as string[])]
    : undefined;
}

/** The names reach the recovery page's report, so only the two lists of strings are kept, and nothing else. */
function triggersIn(value: unknown): RefusedTriggers | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { missing, altered } = value as Record<string, unknown>;
  const missingNames = namesIn(missing);
  const alteredNames = namesIn(altered);
  if (missingNames === undefined || alteredNames === undefined) return undefined;
  return { missing: missingNames, altered: alteredNames };
}

/** 0600: it sits beside the vault key in the state volume. */
export async function writeRecoveryState(stateDir: string, state: RecoveryState): Promise<void> {
  await writeFileDurable(
    join(stateDir, RECOVERY_STATE_FILE),
    `${JSON.stringify(state, null, 2)}\n`,
    0o600,
  );
}

/** The same count, now carrying `errorCode` — a failed attempt whose count was written before it
 *  started. */
export function withFailureCode(
  current: RecoveryState,
  errorCode: string,
  at: Date,
  holderKind?: VenueHolderKind,
): RecoveryState {
  return failureRecord(current, current.failures, errorCode, at, holderKind);
}

/** What a start serves, never writes, when it cannot record itself because the disk is full. */
export function fullDiskAtStart(current: RecoveryState, at: Date): RecoveryState {
  return { ...withFailureCode(current, "storage.disk_full", at), level: "recovery" };
}

/** What a start serves, never writes, when it refuses `code` before it begins. */
export function refusedAtStart(current: RecoveryState, code: ErrorCode, at: Date): RecoveryState {
  return { ...withFailureCode(current, code, at), level: "recovery" };
}

/** The count back to nothing, one clear on from `current`. */
export function cleared(current: RecoveryState): RecoveryState {
  return { ...FRESH, clears: current.clears + 1 };
}

export function retryStart(source: "pressed" | "automatic" | "safe") {
  return (current: RecoveryState): RecoveryState => {
    const next = cleared(current);
    if (source !== "automatic" || current.triedAgain) next.triedAgain = true;
    if (source === "safe" || (source === "automatic" && current.triedSafeMode))
      next.triedSafeMode = true;
    return next;
  };
}

/**
 * What a start makes of the failure an earlier one saved. `waits`: starting it again cannot cure it.
 * Nothing here lifts a refusal the running server made itself.
 */
export function beforeStart(
  state: RecoveryState,
  waits: (state: RecoveryState) => boolean,
): RecoveryState {
  if (state.refused || state.failures === 0) return state;
  if (state.version !== runningVersion()) return cleared(state);
  if (state.level !== "recovery" || state.bootId === undefined || !waits(state)) return state;
  const { id } = bootReader().readBoot();
  return id === null || id === state.bootId ? state : retryStart("pressed")(state);
}

/** The running server stopped itself: the next start serves the page, whatever the count. */
export function refusedWhileRunning(
  current: RecoveryState,
  errorCode: string,
  at: Date,
  triggers: RefusedTriggers,
): RecoveryState {
  return withFailureCode({ ...current, refused: true, refusedTriggers: triggers }, errorCode, at);
}

/** A server that stayed up clears the count, but not a refusal it made itself in that time. */
export function stayedUpClear(current: RecoveryState): RecoveryState {
  return current.refused === true ? current : cleared(current);
}

function sameState(a: RecoveryState, b: RecoveryState): boolean {
  return (
    a.triedAgain === b.triedAgain &&
    a.triedSafeMode === b.triedSafeMode &&
    a.setupRetried === b.setupRetried &&
    a.failures === b.failures &&
    a.clears === b.clears &&
    a.lastErrorCode === b.lastErrorCode &&
    a.lastFailureAt === b.lastFailureAt &&
    a.holderKind === b.holderKind &&
    a.refused === b.refused &&
    a.version === b.version &&
    sameNames(a.refusedTriggers?.missing, b.refusedTriggers?.missing) &&
    sameNames(a.refusedTriggers?.altered, b.refusedTriggers?.altered)
  );
}

function sameNames(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

/**
 * Takes back the one failure an attempt counted before it started (`wrote`, made from `before`).
 */
export function withoutAttempt(
  current: RecoveryState,
  before: RecoveryState,
  wrote: RecoveryState,
): RecoveryState {
  if (sameState(current, wrote)) {
    const restored = { ...before };
    delete restored.setupRetried;
    return restored;
  }
  if (current.clears !== wrote.clears) return current;
  const failures = Math.max(0, current.failures - 1);
  return { ...current, failures, level: levelFor(failures, current.refused, current.triedAgain) };
}

export interface RecoveryStore {
  lock: <T>(stateDir: string, body: () => Promise<T>) => Promise<T>;
  read: (stateDir: string) => Promise<RecoveryState>;
  write: (stateDir: string, state: RecoveryState) => Promise<void>;
}

/**
 * Reads `recovery.json`, applies `change` and writes the result, all under `store.lock`. A lock
 * rather than a check before the write: a check and the write that follows it are two steps, and
 * another process can write between them.
 */
export async function updateRecoveryState(
  store: RecoveryStore,
  stateDir: string,
  change: (current: RecoveryState) => RecoveryState,
): Promise<{ before: RecoveryState; after: RecoveryState }> {
  return await store.lock(stateDir, async () => {
    const before = await store.read(stateDir);
    const after = change(before);
    await store.write(stateDir, after);
    return { before, after };
  });
}
