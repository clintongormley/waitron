import { verifyPassword } from "@waitron/identity";
import { basename } from "node:path";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import { OPERATOR_WORDS } from "./i18n/recovery-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { isSecure } from "./encrypted-connection.js";
import type { Context, Hono } from "hono";
import { chooseStartAgainLeftovers, errnoOf, rootRelativePath } from "@waitron/provisioning";
import { AppError, hasCode, isAppError, type SupportedLocale } from "@waitron/shared";
import { FULL_DISK_BYTES, fullDiskFailure } from "./boot-failure.js";
import "./errors.js";
import type { Logger } from "./logger.js";
import { sentFromThisOrigin } from "./own-page.js";
import { escapeHtml } from "./html-page.js";
import { boxMessageLocale } from "./guide-pages.js";
import { renderBoxFormAnswer, restartingPage } from "./start-failure-page.js";
import type { RecoveryDeps } from "./recovery-surface.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import { lowestFreeBytes } from "./start-space.js";

export type StartAgainMessage =
  | {
      kind:
        | "passwordMissing"
        | "choiceMissing"
        | "wrongPassword"
        | "filesChanged"
        | "notOffered"
        | "insecure"
        | "otherPage"
        | "busy"
        | "diskFull"
        | "moveUnavailable"
        | "notSaved"
        | "notFinished"
        | "failed";
    }
  | { kind: "throttled"; minutes: number }
  | { kind: "moved"; folder: string };

export function bottomText(message: StartAgainMessage, locale: SupportedLocale): string {
  const text = START_AGAIN_PAGE_WORDS[locale];
  switch (message.kind) {
    case "moveUnavailable":
      return ENVIRONMENT_RECOVERY_WORDS[locale].unavailable;
    case "choiceMissing":
    case "otherPage":
    case "insecure":
    case "notFinished":
    case "failed":
      return WAITING_PAGE_WORDS[locale].carryOn.failed;
    case "passwordMissing":
    case "wrongPassword":
    case "diskFull":
    case "moved":
      return "";
    case "throttled":
      return text.throttled(message.minutes);
    default:
      return text[message.kind];
  }
}

export function passwordInput(
  passwordInvalid: string,
  id = "start-again-password",
  field: "password" | "masterKey" = "password",
): string {
  return `<input type="password" id="${escapeHtml(id)}" name="${field}" autocomplete="${field === "masterKey" ? "off" : "current-password"}" required${passwordInvalid}>`;
}

export interface StartAgainView {
  code:
    | "setup.start_again_files_found"
    | "setup.start_again_kept"
    | "setup.start_again_move_unfinished";
  locale: SupportedLocale;
  secure: boolean;
  message?: StartAgainMessage;
  recover?: boolean;
  confirmation?: boolean;
  email?: string;
}

/** Draws the whole recovery page for `view`; the route sets the status and headers. */
export type StartAgainRender = (view: StartAgainView) => string | Promise<string>;

type StartAgainDeps = NonNullable<RecoveryDeps["startAgain"]>;

const MAX_FORM_BYTES = 4096;
const FORM_FIELDS = ["email", "password", "choice", "listed"] as const;

class Refusal {
  constructor(
    readonly status: 400 | 403 | 409 | 429,
    readonly message: StartAgainMessage,
    readonly secure = true,
  ) {}
}

function invalid(field: string): never {
  throw new AppError("setup.request_invalid", { field });
}

export async function formBody(c: Context, maxBytes = MAX_FORM_BYTES): Promise<string> {
  const type = c.req.header("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") invalid("body");
  const reader = c.req.raw.body?.getReader();
  if (reader === undefined) invalid("body");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        invalid("body");
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

interface Form {
  email: string;
  password: string | undefined;
  choice: "keep" | "move" | "stop" | undefined;
  listed: string | undefined;
}

function parseForm(body: string): Form {
  const params = new URLSearchParams(body);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length) invalid("body");
  if (keys.some((key) => !(FORM_FIELDS as readonly string[]).includes(key))) invalid("body");
  const value = (key: (typeof FORM_FIELDS)[number]) => {
    const found = params.get(key);
    return found === null || found === "" ? undefined : found;
  };
  const choice = value("choice");
  return {
    email: value("email")?.trim().toLowerCase() ?? "",
    password: value("password"),
    choice: choice === "keep" || choice === "move" || choice === "stop" ? choice : undefined,
    listed: value("listed"),
  };
}

async function refusalFor(error: unknown, deps: StartAgainDeps, log?: Logger): Promise<Refusal> {
  if (isAppError(error)) {
    if (hasCode(error, "setup.request_invalid")) {
      const field = error.params.field;
      if (field === "password") return new Refusal(400, { kind: "passwordMissing" });
      if (field === "choice") return new Refusal(400, { kind: "choiceMissing" });
      return new Refusal(400, { kind: "failed" });
    }
    if (hasCode(error, "password.throttled"))
      return new Refusal(429, {
        kind: "throttled",
        minutes: Math.ceil(error.params.retryAfterSeconds / 60),
      });
    switch (error.code) {
      case "setup.owner_required":
        return new Refusal(403, { kind: "wrongPassword" });
      case "setup.start_again_files_changed":
        return new Refusal(409, { kind: "filesChanged" });
      case "setup.not_ready":
      case "setup.start_again_kept":
        return new Refusal(409, { kind: "notOffered" });
      case "provisioning.database_in_use":
        return new Refusal(409, { kind: "busy" });
      case "setup.start_again_set_aside_unavailable":
        return new Refusal(409, { kind: "moveUnavailable" });
      case "setup.attempt_invalid": {
        const free = await lowestFreeBytes([deps.roots.stateDir, deps.roots.venueDir], deps.statfs);
        return new Refusal(409, {
          kind: free !== null && free < FULL_DISK_BYTES ? "diskFull" : "notSaved",
        });
      }
    }
  }
  if (!isAppError(error)) {
    const free = await lowestFreeBytes([deps.roots.stateDir, deps.roots.venueDir], deps.statfs);
    if (fullDiskFailure(error, free)) return new Refusal(409, { kind: "diskFull" });
  }
  logChoiceFailed(error, deps, log);
  return new Refusal(409, { kind: "failed" });
}

/** The cause a warning may carry: a code's own reason, else an errno and a root-relative path. */
function failureReason(error: unknown, deps: StartAgainDeps): string | undefined {
  if (isAppError(error)) return error.reason;
  const errno = errnoOf(error);
  const where = rootRelativePath(deps.roots, error);
  if (where === undefined) return errno;
  return `${errno ?? "unknown"} ${where}`;
}

function logChoiceFailed(error: unknown, deps: StartAgainDeps, log?: Logger): void {
  const reason = failureReason(error, deps);
  log?.("warn", "recovery.start_again_choice_failed", {
    errorCode: isAppError(error) ? error.code : null,
    ...(reason === undefined ? {} : { reason }),
  });
}

export function movedFolder(setAside: { state: string; venue: string }): string {
  const parent = setAside.state.slice(0, setAside.state.lastIndexOf("/"));
  return `state/${parent}`;
}

function keptPage(locale: SupportedLocale): Promise<string> {
  return renderBoxFormAnswer(locale, (lang) => {
    const kept = OPERATOR_WORDS["setup.start_again_kept"]![lang];
    return { title: kept.title, body: `<p>${escapeHtml(kept.action)}</p>\n` };
  });
}

/**
 * `POST /recovery-api/start-again`: the interrupted setup form. Refuses
 * before choosing unless the request came over TLS from this page; the password goes to `choose`
 * alone and is never logged.
 */
export function mountStartAgainChoice(
  app: Hono,
  deps: StartAgainDeps,
  render: StartAgainRender,
  log?: Logger,
  onKept?: () => void,
): () => string | undefined {
  const choose = deps.choose ?? chooseStartAgainLeftovers;
  const now = deps.now ?? (() => new Date());
  // A recorded Move that did not finish is resumed by the next start, so no second choice may be
  // recorded over it from a stale form.
  let moveUnfinished = false;
  // A finished Move has changed the files the form listed, so a stale form chooses nothing.
  let moved: { kind: "moved"; folder: string } | undefined;

  app.post("/recovery-api/start-again", async (c) => {
    const locale = boxMessageLocale(c);
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    const page = async (status: 200 | Refusal["status"], view: Omit<StartAgainView, "locale">) =>
      c.html(await render({ ...view, locale }), status);
    const code = "setup.start_again_files_found" as const;
    if (moveUnfinished)
      return page(409, { code: "setup.start_again_move_unfinished", secure: isSecure(c) });
    if (moved !== undefined) return page(409, { code, secure: isSecure(c), message: moved });

    let email: string | undefined;
    let result: Awaited<ReturnType<typeof choose>>;
    try {
      if (!isSecure(c)) throw new Refusal(403, { kind: "insecure" }, false);
      if (!sentFromThisOrigin(c)) throw new Refusal(403, { kind: "otherPage" });
      const form = parseForm(await formBody(c));
      if (form.choice === "stop") return page(200, { code, secure: true });
      email = form.email;
      if (form.password === undefined) invalid("password");
      if (form.choice === undefined) invalid("choice");
      if (!form.email) invalid("email");
      if (form.listed === undefined) invalid("listed");
      result = await choose({
        roots: deps.roots,
        password: form.password,
        verify: async (password, stored, email) =>
          (await verifyPassword(password, stored)) && email.trim().toLowerCase() === form.email,
        choice: form.choice,
        listed: form.listed,
        now,
        environmentKeys: deps.environmentKeys,
      });
    } catch (error) {
      if (isAppError(error) && hasCode(error, "setup.start_again_move_unfinished")) {
        moveUnfinished = true;
        // Drawn first: the draw holds the page on this code, which a throwing logger must not skip.
        const answer = await page(409, { code: error.code, secure: true });
        try {
          logChoiceFailed(error, deps, log);
        } catch {
          // The choice is answered; a failed log line must not turn the answer into a 500.
        }
        return answer;
      }
      const refusal = error instanceof Refusal ? error : await refusalFor(error, deps, log);
      if (isAppError(error) && hasCode(error, "password.throttled"))
        c.header("Retry-After", String(error.params.retryAfterSeconds));
      return page(refusal.status, {
        code,
        secure: refusal.secure,
        message: refusal.message,
        ...(email &&
        (refusal.message.kind === "wrongPassword" || refusal.message.kind === "throttled")
          ? { email }
          : {}),
        ...(c.req.query("recover") !== undefined ? { recover: true } : {}),
      });
    }
    // Outside the catch: the choice is recorded, so a failure to draw must not say nothing changed.
    // Logged after the answer is drawn: a throwing logger must neither skip the draw that holds the
    // page on its answer nor turn the answer into a 500.
    const logChoice = () => {
      try {
        const fields = {
          choice: result.choice,
          ...(result.choice === "move" ? { folder: basename(movedFolder(result.setAside)) } : {}),
          attemptId: deps.survey.attemptId,
          units: deps.survey.units.length,
        };
        if (result.choice === "move")
          deps.reportLog?.("info", "recovery.start_again_choice", fields);
        log?.("info", "recovery.start_again_choice", fields);
      } catch {
        // The choice is answered either way.
      }
    };
    const recorded = async (
      view: Omit<StartAgainView, "locale">,
      fallback: () => string | Promise<string>,
    ) => {
      let answer: Response;
      try {
        answer = await page(200, view);
      } catch {
        answer = c.html(await fallback(), 200);
        try {
          log?.("warn", "recovery.start_again_draw_failed", { choice: result.choice });
        } catch {
          // The recorded page is answered either way.
        }
      }
      logChoice();
      return answer;
    };
    if (result.choice === "keep") {
      onKept?.();
      return recorded({ code: "setup.start_again_kept", secure: true }, () => keptPage(locale));
    }
    moved = { kind: "moved", folder: movedFolder(result.setAside) };
    restartAfterResponse(outgoingOf(c), deps.onFinished, log);
    const recover = c.req.query("recover") !== undefined;
    return recorded({ code, secure: true, message: moved, ...(recover ? { recover } : {}) }, () =>
      restartingPage(locale, recover),
    );
  });
  return () => moved?.folder;
}
