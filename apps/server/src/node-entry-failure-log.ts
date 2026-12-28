import { isAppError, MAX_CAUSE_DEPTH } from "@waitron/shared";
import { createRotatingFileSink } from "./log-file.js";
import { maskPersonalData } from "./log-personal-data.js";
import { createLogger, type Logger } from "./logger.js";
import { redactSecrets } from "./redact-secrets.js";

/** An `AppError`'s params as one line, or a placeholder when they will not serialise. */
function paramsLine(params: unknown): string {
  try {
    return `params: ${JSON.stringify(params, maskPersonalData)}`;
  } catch {
    return "params: (not serialisable)";
  }
}

/**
 * What a failed boot reports, to the installer's channel and to the log file the recovery page's
 * report reads: the outer error's name, message and stack, then each wrapped `cause` by name and message
 * down to `MAX_CAUSE_DEPTH` levels in all, and an `AppError`'s params at whichever of those levels
 * carries them, all through `redactSecrets`, with the params through the personal-data mask as
 * well.
 */
export function failureDetail(error: unknown): string {
  const lines: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    const prefix = depth === 0 ? "" : "caused by: ";
    if (current instanceof Error) {
      lines.push(`${prefix}${current.name}: ${current.message}`);
      if (depth === 0) lines.push(current.stack ?? "(no stack)");
      if (isAppError(current)) lines.push(paramsLine(current.params));
    } else {
      lines.push(`${prefix}non-error thrown: ${String(current)}`);
    }
    if (typeof current !== "object" || current === null) break;
    const cause: unknown = (current as { cause?: unknown }).cause;
    if (cause === undefined || cause === current) break;
    current = cause;
  }
  return redactSecrets(lines.join("\n"));
}

/**
 * A logger onto the log file the page's report reads, for the lines written before the server's own logger
 * exists or after it has gone. It appends and never rotates: this start may be a second copy refused
 * beside a running server, whose sink rotates the same file by a size it keeps in memory. A failed
 * write is reported once on `log` and never thrown, because this runs on the failure path, whose
 * outcome it must not change.
 */
export function pageLog(logDir: string, now: () => Date, log: Logger): Logger {
  return createLogger(
    createRotatingFileSink({ dir: logDir, maxBytes: Number.POSITIVE_INFINITY, maxFiles: 1 }, () =>
      log("warn", "log.file_unavailable"),
    ),
    now,
  );
}
