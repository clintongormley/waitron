import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { LOG_FILE_NAME, type VenueHolderKind } from "@waitron/db";
import { builtRelease, formatAbsoluteTime, formatBytes } from "@waitron/shared";
import { errnoOf } from "./errno.js";
import { maskEmail } from "./log-personal-data.js";
import type { RecoveryDeps } from "./recovery-surface.js";
import { redactSecrets } from "./redact-secrets.js";
import { UnreadableKeys } from "./box-env.js";
import { secretMask } from "./recovery-secrets.js";

export type FailureReportDeps = Omit<RecoveryDeps, "onRetry">;

const HOLDER_NAMES: Record<VenueHolderKind, string> = {
  server: "the main Waitron program",
  restore: "a restore from a backup",
  rejoin: "a rejoin of this box to its venue",
  provisioning: "the Waitron setup command",
  script: "another Waitron program",
};

const MAX_LOG_LINES = 200;
// Starts only where a run of address characters starts, so a long run is read once. A version after
// the @ is a package's.
const EMAIL =
  /(?<![\p{L}\p{M}\p{N}._%+&'-])[\p{L}\p{M}\p{N}._%+&'-]+@(?!\d+\.\d)[\p{L}\p{M}\p{N}.-]+\.\p{L}+/gu;

interface LogView {
  shown: (text: string) => string;
  /** The log exists, but its secrets cannot all be masked, so none of it is shown. */
  hidden: boolean | "keys";
  tail: string[];
  /** The detail `node-entry.ts` recorded for the latest start, when that start failed. */
  lastFailure: { at: string; detail: string } | null;
}

type BootLine = { event?: unknown; at?: unknown; detail?: unknown } & Record<string, unknown>;

/** A `server.boot_*` line as `node-entry.ts` writes it, or null for any other line or a torn one. */
function bootLine(line: string): BootLine | null {
  if (!line.includes('"server.boot_')) return null;
  try {
    return JSON.parse(line) as BootLine;
  } catch {
    return null;
  }
}

/**
 * Walks back to the latest start's own lines. A later `server.boot_started` with no failure after it
 * means the latest start hung or was killed, and an older failure would describe another start.
 */
function lastFailureIn(lines: readonly string[]): LogView["lastFailure"] {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const parsed = bootLine(lines[index]!);
    if (parsed?.event === "server.boot_started") return null;
    if (parsed?.event === "server.boot_failed" && typeof parsed.detail === "string") {
      return { at: String(parsed.at), detail: parsed.detail };
    }
  }
  return null;
}

/** A failed start's detail on lines of its own, below the rest of its record. */
function tailLine(line: string): string {
  const parsed = bootLine(line);
  if (parsed?.event !== "server.boot_failed" || typeof parsed.detail !== "string") return line;
  const { detail, ...rest } = parsed;
  return `${JSON.stringify(rest)}\n${detail}`;
}

/**
 * Never throws: a box that failed before it ever wrote a log still has to serve its report. Hides
 * the log when the secrets cannot be read, or one is too short to mask (`recovery-secrets.ts`).
 */
async function readLog(deps: Pick<RecoveryDeps, "logDir" | "knownSecrets">): Promise<LogView> {
  const none = { shown: () => "", hidden: false, tail: [], lastFailure: null };
  const hidden = { ...none, hidden: true };
  let text: string;
  try {
    text = await readFile(join(deps.logDir, LOG_FILE_NAME), "utf8");
  } catch {
    return none;
  }
  let mask: ((text: string) => string) | null;
  try {
    mask = secretMask(await deps.knownSecrets());
  } catch (error) {
    return error instanceof UnreadableKeys ? { ...none, hidden: "keys" } : hidden;
  }
  if (mask === null) return hidden;
  // The whole text first, for a secret written across lines; each shown line again, for a detail
  // that `JSON.parse` decoded from an escape no spelling matches (`\u0071`).
  const lines = mask(text)
    .split("\n")
    .filter((line) => line !== "");
  const shown = (line: string) => mask(line).replace(EMAIL, maskEmail);
  // Read from the whole file, so the tail's line cap cannot cut the failure off.
  const lastFailure = lastFailureIn(lines);
  return {
    shown,
    hidden: false,
    tail: lines.slice(-MAX_LOG_LINES).map((line) => shown(tailLine(line))),
    lastFailure:
      lastFailure === null
        ? null
        : { at: shown(lastFailure.at), detail: shown(lastFailure.detail) },
  };
}

/** `undefined` means no reader was given, so the report carries no free-space line at all. */
type FreeSpaceReading = number | null | undefined;

async function readFreeSpace(deps: FailureReportDeps): Promise<FreeSpaceReading> {
  if (deps.freeSpace === undefined) return undefined;
  let bytes: number | null;
  try {
    bytes = await deps.freeSpace();
  } catch (error) {
    deps.log?.("warn", "recovery.free_space_unreadable", { errno: errnoOf(error) ?? null });
    return null;
  }
  if (bytes === null) deps.log?.("warn", "recovery.free_space_unreadable", { errno: null });
  return bytes;
}

const shownTime = (at: string) =>
  Number.isFinite(Date.parse(at)) ? formatAbsoluteTime(at, "en-GB") : at;

function levelLine({ state, uncounted, refusedAtStart }: FailureReportDeps): string {
  if (state.refused === true) return "Stopped while running.";
  if (refusedAtStart === true)
    return "This start was refused before it began, and was not counted.";
  if (uncounted === true) return "This start was not counted: the disk is full.";
  return `Failed ${state.failures} times.`;
}

export async function startFailureDetails(deps: FailureReportDeps) {
  const { lastErrorCode, lastFailureAt, holderKind, refused, refusedTriggers } = deps.state;
  const [log, freeBytes, fault, sent] = await Promise.all([
    readLog(deps),
    readFreeSpace(deps),
    deps.reports?.detailsFor?.(lastErrorCode),
    deps.reports?.acceptedFor(lastErrorCode),
  ]);
  const release = builtRelease();
  const { missing, altered } = (refused && refusedTriggers) || { missing: [], altered: [] };
  return {
    log,
    freeBytes,
    code: fault?.code ?? lastErrorCode,
    lastFailureAt,
    sent,
    unsent: fault?.unsent,
    version: (release.bundled && release.version) || null,
    holder: holderKind && HOLDER_NAMES[holderKind],
    missing: missing.map(redactSecrets).join(", "),
    altered: altered.map(redactSecrets).join(", "),
  };
}
function* detailLines(
  deps: FailureReportDeps,
  details: Awaited<ReturnType<typeof startFailureDetails>>,
): Generator<string> {
  const { freeBytes, code, lastFailureAt, missing, altered, holder, version } = details;
  const { level } = deps.state;
  yield `Level: ${level}. ${levelLine(deps)}`;
  if (freeBytes !== undefined) {
    const amount = freeBytes === null ? "unknown" : formatBytes(freeBytes, "en-GB");
    yield `Free space on the box's disk: ${amount}.`;
  }
  if (missing) yield `Missing triggers: ${missing}`;
  if (altered) yield `Changed triggers: ${altered}`;
  if (holder) yield `Stuck program: ${holder}`;
  const at = lastFailureAt === null ? "never" : shownTime(lastFailureAt);
  yield `Last error: ${code ?? "none"} at ${at}`;
  yield `Version: ${version || "not a release"}`;
}

/** What Waitron needs to find the fault, in English whatever the page's language. */
export async function renderStartFailureReport(
  deps: FailureReportDeps,
  movedFolder?: string,
): Promise<string> {
  const details = await startFailureDetails(deps);
  const { log } = details;
  const lines = ["Waitron problem report", "", ...detailLines(deps, details)];
  if (movedFolder) lines.push(`Files moved to: ${movedFolder}`);
  lines.push("");
  if (log.hidden)
    lines.push(
      log.hidden === "keys"
        ? "The log, and why the last start failed, are hidden: the box could not read its keys."
        : "The log, and why the last start failed, are hidden: a settings file on the box could not be read, or a secret value has fewer than 8 characters and cannot be hidden safely.",
    );
  else {
    if (log.lastFailure !== null) {
      const { at, detail } = log.lastFailure;
      lines.push(`Why the last start failed (${shownTime(at)})`, detail, "");
    }
    lines.push("Log tail (times in UTC)", ...(log.tail.length === 0 ? ["(no log yet)"] : log.tail));
  }
  return `${lines.join("\n")}\n`;
}
