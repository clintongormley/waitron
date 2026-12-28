import { leaveWhenDone } from "./waiting-page.js";
import { requestProvenFromBox } from "./request-from-box.js";
import { mountRecoveryReset } from "./recovery-reset.js";
import { isSecure } from "./encrypted-connection.js";
import {
  mountBookingsRecovery,
  renderBookingsRecovery,
  type FailedStartDeps,
} from "./recovery-bookings.js";
import { renderEnvironmentSection } from "./recovery-administrator.js";
import {
  GO_BACK_QUERY,
  mountGoBack,
  renderGoBack,
  renderGoBackOpener,
  wayBackOnce,
  type WayBack,
} from "./recovery-go-live.js";
import {
  mountRestoreDiscard,
  renderRestoreDiscard,
  type RestoreRecoveryDeps,
} from "./recovery-restore.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Hono } from "hono";
import { formatAbsoluteTime, formatBytes, type SupportedLocale } from "@waitron/shared";
import { LOG_FILE_NAME } from "@waitron/db";
import type { StartAgainSurvey, chooseStartAgainLeftovers } from "@waitron/provisioning";
import type { Statfs } from "./free-bytes.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import {
  GENERIC_WORDS,
  HOLDER_STALLED,
  OPERATOR_WORDS,
  RECOVERY_PAGE_WORDS,
  REPORT_SENT_WORDS,
  holderStalledText,
  type OperatorWords,
  type RecoveryDetail,
} from "./i18n/recovery-page.js";
import { DECLARATION_LINK_WORDS } from "./i18n/declaration-page.js";
import { errnoOf } from "./errno.js";
import type { Logger } from "./logger.js";
import { escapeHtml } from "./html-page.js";
import {
  BOX_FORM_STYLE,
  boxMessageLocale,
  renderBoxFormAnswer,
  renderBoxMessage,
  type BoxMessage,
} from "./guide-pages.js";
import { redactSecrets } from "./redact-secrets.js";
import { secretMask } from "./recovery-secrets.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import type { RecoveryLevel, RecoveryState } from "./recovery-state.js";
import type { StartReports } from "./start-reports.js";
import {
  mountStartAgainChoice,
  renderStartAgainSection,
  type StartAgainView,
} from "./recovery-start-again.js";

import {
  mountEnvironmentChoice,
  type EnvironmentRecoveryDeps,
  type EnvironmentView,
} from "./recovery-environment.js";

export { BOOT_INCOMPLETE, HOLDER_STALLED } from "./i18n/recovery-page.js";

const MAX_LOG_LINES = 200;
const RETRY_FORM = '<form method="post" action="/recovery-api/retry" class="box-form">';
/** Puts HTML right above and right below the retry form of a page that has one. */
function aroundRetryForm(body: string, { above = "", below = "" }): string {
  const start = body.indexOf(RETRY_FORM);
  if (start === -1) return body;
  const end = body.indexOf("</form>", start) + "</form>".length;
  return `${body.slice(0, start)}${above}${body.slice(start, end)}${below}${body.slice(end)}`;
}
const RECOVERY_STYLE = `
.reset-offer { display: block; margin-block-start: var(--wt-space-5); }
.reset-offer p { margin: 0 0 var(--wt-space-2); }
.reset-offer wt-input {
margin-block-start: var(--wt-space-4);
max-width: var(--wt-form-max-width);
}
.reset-offer wt-button + wt-button { margin-inline-start: var(--wt-space-1); }
.reset-offer wt-form-actions { margin-top: var(--wt-space-4); }
.recovery-details {
display: grid;
grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
gap: var(--wt-space-1) var(--wt-space-4);
}
.recovery-details dt { color: var(--wt-color-text-muted); }
.recovery-details dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 480px) {
.recovery-details { grid-template-columns: minmax(0, 1fr); gap: 0; }
.recovery-details dd { margin-block-end: var(--wt-space-2); }
}
pre {
overflow-x: auto;
padding: var(--wt-space-3);
border: 1px solid var(--wt-color-border);
border-radius: var(--wt-radius-md);
background: var(--wt-color-surface-sunken);
font-size: var(--wt-font-size-sm);
}
`;

export interface RecoveryDeps {
  state: RecoveryState;
  logDir: string;
  /** The values masked out of the log tail and the last failure's detail; a rejection hides the log. */
  knownSecrets: () => Promise<readonly string[]>;
  onRetry: (level: RecoveryLevel) => Promise<void>;
  /** Bytes free on the box's disk, read on every request; null when it cannot be read. */
  freeSpace?: () => Promise<number | null>;
  /** This start could not record its failure, so `failures` does not count it. */
  uncounted?: true;
  /** This start was refused before it began, so `failures` does not count it. */
  refusedAtStart?: true;
  log?: Logger;
  reports?: Pick<StartReports, "acceptedFor">;
  environment?: EnvironmentRecoveryDeps;
  restore?: RestoreRecoveryDeps;
  failedStart?: FailedStartDeps;
  /** Present when the start found files a cut-off Start again did not create. */
  startAgain?: {
    roots: { stateDir: string; venueDir: string };
    survey: Extract<StartAgainSurvey, { kind: "choice" }>;
    /** `keyRingVariables` of the real environment, for the Move's ring copy. */
    environmentKeys: Readonly<Record<string, string>>;
    onFinished: () => Promise<void>;
    choose?: typeof chooseStartAgainLeftovers;
    now?: () => Date;
    statfs?: Statfs;
  };
}

interface LogView {
  /** The log exists, but its secrets cannot all be masked, so none of it is shown. */
  hidden: boolean;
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
 * Never throws: a box that failed before it ever wrote a log still has to serve this page. Hides
 * the log when the secrets cannot be read, or one is too short to mask (`recovery-secrets.ts`).
 */
async function readLog(deps: Pick<RecoveryDeps, "logDir" | "knownSecrets">): Promise<LogView> {
  const none = { hidden: false, tail: [], lastFailure: null };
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
  } catch {
    return hidden;
  }
  if (mask === null) return hidden;
  // The whole text first, for a secret written across lines; each shown line again, for a detail
  // that `JSON.parse` decoded from an escape no spelling matches (`\u0071`).
  const lines = mask(text)
    .split("\n")
    .filter((line) => line !== "");
  // Read from the whole file, so the tail's line cap cannot cut the failure off.
  const lastFailure = lastFailureIn(lines);
  return {
    hidden: false,
    tail: lines.slice(-MAX_LOG_LINES).map((line) => mask(tailLine(line))),
    lastFailure: lastFailure === null ? null : { ...lastFailure, detail: mask(lastFailure.detail) },
  };
}

/**
 * `Object.hasOwn`: the code comes from a file on the box, and a code of `toString` would otherwise
 * find an inherited function and crash the one page a failed box can still serve.
 */
function operatorText(state: RecoveryState): OperatorWords {
  const { lastErrorCode } = state;
  if (lastErrorCode === HOLDER_STALLED) return holderStalledText(state.holderKind);
  if (lastErrorCode === null) return GENERIC_WORDS;
  if (!Object.hasOwn(OPERATOR_WORDS, lastErrorCode)) return GENERIC_WORDS;
  const entries: Readonly<Record<string, OperatorWords | undefined>> = OPERATOR_WORDS;
  return entries[lastErrorCode] ?? GENERIC_WORDS;
}

function detailRow([label, value]: RecoveryDetail): string {
  return `<dt>${escapeHtml(label)}:</dt> <dd>${escapeHtml(value)}</dd>
`;
}

function triggerRows(
  state: RecoveryState,
  page: (typeof RECOVERY_PAGE_WORDS)[SupportedLocale],
): string {
  if (state.refused !== true || state.refusedTriggers === undefined) return "";
  const { missing, altered } = state.refusedTriggers;
  const names = (list: readonly string[]) => list.map((name) => redactSecrets(name)).join(", ");
  const lines = [
    ...(missing.length > 0 ? [page.missingTriggers(names(missing))] : []),
    ...(altered.length > 0 ? [page.changedTriggers(names(altered))] : []),
  ];
  return lines.map(detailRow).join("");
}

/** `undefined` means no reader was given, so the page carries no free-space line at all. */
type FreeSpaceReading = number | null | undefined;

async function readFreeSpace(deps: RecoveryDeps): Promise<FreeSpaceReading> {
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

function freeSpaceRow(bytes: FreeSpaceReading, locale: SupportedLocale): string {
  if (bytes === undefined) return "";
  const page = RECOVERY_PAGE_WORDS[locale];
  const amount = bytes === null ? page.unknownSpace : formatBytes(bytes, locale);
  return detailRow(page.freeSpace(amount));
}

/** What happened, and whether Waitron has been told of it. */
async function causeLines(
  { reports }: RecoveryDeps,
  state: RecoveryState,
  locale: SupportedLocale,
): Promise<string> {
  const { lastErrorCode } = state;
  const sent = lastErrorCode !== null && (await reports?.acceptedFor(lastErrorCode));
  return [operatorText(state)[locale].title, ...(sent ? [REPORT_SENT_WORDS[locale]] : [])]
    .map((line) => `<p>${escapeHtml(line)}</p>\n`)
    .join("");
}
const shownTime = (at: string, locale: SupportedLocale) =>
  Number.isFinite(Date.parse(at)) ? formatAbsoluteTime(at, locale) : at;

async function renderPage(
  deps: RecoveryDeps,
  log: LogView,
  locale: SupportedLocale,
  freeBytes: FreeSpaceReading,
  state: RecoveryState = deps.state,
  section = "",
  answer?: string,
  secondaryRetry = false,
): Promise<BoxMessage> {
  const page = RECOVERY_PAGE_WORDS[locale];
  const text = operatorText(state)[locale];
  const refused = state.refused === true;
  const heading = refused ? page.stoppedHeading : page.heading;
  const status = refused
    ? page.stoppedStatus(state.level)
    : deps.refusedAtStart === true
      ? page.refusedAtStartStatus(state.level)
      : deps.uncounted === true
        ? page.uncountedStatus(state.level)
        : page.status(state.level, state.failures);
  const lastError = page.lastError(
    state.lastErrorCode ?? page.noCode,
    state.lastFailureAt === null ? page.noTime : shownTime(state.lastFailureAt, locale),
  );
  const tail = log.hidden
    ? `<p>${escapeHtml(page.logHidden)}</p>`
    : `<pre>${
        log.tail.length === 0
          ? escapeHtml(page.noLog)
          : log.tail.map((line) => escapeHtml(line)).join("\n")
      }</pre>`;
  const lastFailure =
    log.lastFailure === null
      ? ""
      : `<h2>${escapeHtml(page.lastFailure(shownTime(log.lastFailure.at, locale)))}</h2>
<pre>${escapeHtml(log.lastFailure.detail)}</pre>
`;
  // The retry form sits above the details section: the operator's action is the point of the page.
  // An `answer` (a finished choice, or the open Go back form) replaces that form and the text above it.
  const lead =
    answer ??
    `${await causeLines(deps, state, locale)}<p>${escapeHtml(text.action)}</p>
${section}${RETRY_FORM}
<button${secondaryRetry ? ' class="secondary"' : ""} type="submit">${escapeHtml(page.retry)}</button>
</form>
`;
  return {
    title: heading,
    body: `${lead}<section>
<h2>${escapeHtml(page.details)}</h2>
<dl class="recovery-details">
${detailRow(status)}${freeSpaceRow(freeBytes, locale)}${triggerRows(state, page)}${detailRow(lastError)}</dl>
</section>
${lastFailure}<h2>${escapeHtml(page.logTail)}</h2>
${tail}
<p><a href="/legal/declaration">${escapeHtml(DECLARATION_LINK_WORDS.title)}</a></p>`,
    style: BOX_FORM_STYLE + RECOVERY_STYLE,
  };
}

/**
 * The recovery page, drawn as the kept page once `isKept()` answers true or the view's code is the
 * kept one, and as the move-unfinished page or the moved answer, with no choice, from the first view
 * that asks for it.
 */
export function startAgainDraw(
  deps: RecoveryDeps,
  isKept: () => boolean,
): (view: Omit<StartAgainView, "code"> & { code?: StartAgainView["code"] }) => Promise<BoxMessage> {
  const { startAgain } = deps;
  // A recorded Move has changed the files the survey listed, so its form must not come back.
  let moveUnfinished = false;
  let moved: StartAgainView["message"];
  return async (view) => {
    const [log, freeBytes] = await Promise.all([readLog(deps), readFreeSpace(deps)]);
    if (startAgain === undefined) return renderPage(deps, log, view.locale, freeBytes);
    if (view.code === "setup.start_again_move_unfinished") moveUnfinished = true;
    if (view.message?.kind === "moved") moved = view.message;
    if (moved !== undefined) view = { ...view, message: moved };
    const settled = moveUnfinished
      ? "setup.start_again_move_unfinished"
      : isKept() || view.code === "setup.start_again_kept"
        ? "setup.start_again_kept"
        : null;
    if (settled !== null) {
      const state: RecoveryState = { ...deps.state, lastErrorCode: settled };
      return renderPage(deps, log, view.locale, freeBytes, state);
    }
    const section = renderStartAgainSection({
      survey: startAgain.survey,
      locale: view.locale,
      secure: view.secure,
      ...(view.message === undefined ? {} : { message: view.message }),
      ...(view.chosen === undefined ? {} : { chosen: view.chosen }),
    });
    if (view.message?.kind === "moved")
      return renderPage(deps, log, view.locale, freeBytes, deps.state, "", section);
    return renderPage(
      deps,
      log,
      view.locale,
      freeBytes,
      deps.state,
      section,
      undefined,
      view.secure,
    );
  };
}

/**
 * Served instead of trading once boot has failed past the retry threshold, or on the first start
 * after the running server stopped itself (`refused`). There is no
 * degraded-but-trading mode.
 */
export function recoveryApp(deps: RecoveryDeps) {
  const app = new Hono();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = 0;
  let enabled = false;
  let requested = false;
  const retry = () => {
    if (requested) return;
    requested = true;
    clearTimeout(timer);
    return deps.onRetry("normal");
  };
  const arm = () => {
    if (enabled && !requested && !active)
      timer = setTimeout(() => restartAfterResponse(undefined, retry, deps.log), 300_000);
  };
  const startRetry = () => {
    enabled = !deps.refusedAtStart && !deps.state.refused;
    arm();
    return () => {
      enabled = false;
      clearTimeout(timer);
    };
  };
  app.use(async ({ req: { method, path } }, next) => {
    const form = method === "POST" && path.startsWith("/recovery-api/");
    if (!form && !(method === "GET" && path === "/")) return next();
    clearTimeout(timer);
    active++;
    try {
      await next();
    } finally {
      active--;
      arm();
    }
  });
  const { startAgain } = deps;
  // Kept in-process only: the next start reads the recorded Keep from disk and refuses with it.
  let kept = false;
  const startAgainPage = startAgainDraw(deps, () => kept);
  let environmentAnswer: EnvironmentView | undefined;
  let environmentUnfinished = false;
  const drawEnvironment = async (view: EnvironmentView) => {
    const [log, freeBytes] = await Promise.all([readLog(deps), readFreeSpace(deps)]);
    if (view.unfinished) environmentUnfinished = true;
    if (environmentUnfinished)
      return renderPage(deps, log, view.locale, freeBytes, {
        ...deps.state,
        lastErrorCode: "setup.environment_move_unfinished",
      });
    const section = renderEnvironmentSection(view);
    if (view.message?.kind === "moved") environmentAnswer = view;
    if (view.stopped)
      return renderPage(
        deps,
        log,
        view.locale,
        freeBytes,
        deps.state,
        `<p>${escapeHtml(ENVIRONMENT_RECOVERY_WORDS[view.locale].stopped)}</p>`,
      );
    const answer =
      environmentAnswer && renderEnvironmentSection({ ...environmentAnswer, locale: view.locale });
    return renderPage(deps, log, view.locale, freeBytes, deps.state, section, answer);
  };
  const drawRestore = async (view: EnvironmentView) => {
    if (view.message?.kind === "notFinished") enabled = false;
    const [log, freeBytes] = await Promise.all([readLog(deps), readFreeSpace(deps)]);
    const section = await renderRestoreDiscard(deps.restore!, view, deps.log);
    if (section === "")
      return (deps.environment === undefined ? startAgainPage : drawEnvironment)(view);
    return renderPage(
      deps,
      log,
      view.locale,
      freeBytes,
      deps.state,
      view.message?.kind === "moved" ? "" : section,
      view.message?.kind === "moved" ? section : undefined,
    );
  };
  const drawBase =
    deps.restore !== undefined
      ? drawRestore
      : deps.environment === undefined
        ? startAgainPage
        : drawEnvironment;

  const failedStart = deps.state.refused ? undefined : deps.failedStart;
  type View = EnvironmentView & { wayBack: WayBack };
  /** The page as first opened, without what an answered form says. */
  const unanswered = ({ locale, secure, wayBack }: View): View => ({ locale, secure, wayBack });
  const drawBookings = async (view: View) => {
    if (view.message?.kind !== "moved") return addBookings(await drawBase(unanswered(view)), view);
    const [log, freeBytes] = await Promise.all([readLog(deps), readFreeSpace(deps)]);
    const section = await renderBookingsRecovery(failedStart!, view);
    return renderPage(deps, log, view.locale, freeBytes, deps.state, "", section);
  };
  const addBookings = async (base: BoxMessage, view: View) => {
    if (!failedStart) return base;
    const above = await renderBookingsRecovery(failedStart, view);
    const below = await renderGoBackOpener(view.locale, view.wayBack);
    return { ...base, body: aroundRetryForm(base.body, { above, below }) };
  };
  const draw = async (view: View) => addBookings(await drawBase(view), view);
  const drawGoBack = async (view: View) => {
    const drawn = await renderGoBack(
      failedStart!,
      view,
      await causeLines(deps, deps.state, view.locale),
    );
    if ("line" in drawn) {
      const base = await draw(unanswered(view));
      return { ...base, body: aroundRetryForm(base.body, { above: drawn.line }) };
    }
    const [log, freeBytes] = await Promise.all([readLog(deps), readFreeSpace(deps)]);
    return renderPage(deps, log, view.locale, freeBytes, deps.state, "", drawn.lead);
  };
  const withBookings =
    (render: (view: EnvironmentView) => Promise<BoxMessage>) => async (view: View) =>
      addBookings(await render(view), unanswered(view));
  const wayBackFor = (secure: boolean): WayBack =>
    failedStart === undefined ? async () => false : wayBackOnce(failedStart.roots, secure);
  const formAnswer =
    <Asked extends Pick<StartAgainView, "locale" | "secure" | "message">>(
      render: (view: Asked & { wayBack: WayBack }) => Promise<BoxMessage>,
    ) =>
    (view: Asked) => {
      const wayBack = wayBackFor(view.secure);
      return renderBoxFormAnswer(
        view.locale,
        (locale) => render({ ...view, locale, wayBack }),
        view.message?.kind === "moved",
      );
    };
  const reset = failedStart && mountRecoveryReset(app, failedStart, deps.log);
  if (failedStart) {
    mountBookingsRecovery(app, failedStart, formAnswer(drawBookings), deps.log);
    mountGoBack(app, failedStart, formAnswer(drawGoBack), deps.log);
  }

  app.get("/box-screen", (c) => {
    if (!requestProvenFromBox(c)) return c.notFound();
    c.header("Cache-Control", "no-store");
    if (c.req.query("refresh") === undefined) return c.redirect("/");
    c.header("X-Waitron-Recovery", "1");
    return c.body(null, 204);
  });
  app.get("/", async (c) => {
    const locale = boxMessageLocale(c);
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    const secure = isSecure(c);
    const goingBack = failedStart !== undefined && c.req.query(GO_BACK_QUERY) !== undefined;
    const page = await (goingBack ? drawGoBack : draw)({
      locale,
      secure,
      wayBack: wayBackFor(secure),
    });
    const entry = secure && (await reset?.());
    if (entry) {
      const offer = `<setup-recovery-reset class="reset-offer" lang="${locale}"></setup-recovery-reset>
<script type="module" src="/recovery-ui/${entry}"></script>`;
      page.body = aroundRetryForm(page.body, { below: offer });
    }
    if (requestProvenFromBox(c)) {
      page.body += leaveWhenDone("/box-screen", true);
    }
    const links = new URLSearchParams(goingBack ? { [GO_BACK_QUERY]: "" } : {});
    return c.html(renderBoxMessage(locale, page, links));
  });

  if (startAgain !== undefined)
    mountStartAgainChoice(app, startAgain, formAnswer(startAgainPage), deps.log, () => {
      kept = true;
    });

  if (deps.environment !== undefined)
    mountEnvironmentChoice(
      app,
      deps.environment,
      formAnswer(withBookings(drawEnvironment)),
      deps.log,
    );

  if (deps.restore !== undefined)
    mountRestoreDiscard(app, deps.restore, formAnswer(withBookings(drawRestore)), deps.log);

  // Named one by one, to leave out the clear count and the trigger names.
  app.get("/recovery-api/status", (c) => {
    const { failures, level, lastErrorCode, lastFailureAt, holderKind } = deps.state;
    const refused = deps.state.refused === true;
    return c.json({ failures, level, lastErrorCode, lastFailureAt, holderKind, refused });
  });

  app.post("/recovery-api/retry", (c) => {
    restartAfterResponse(outgoingOf(c), retry, deps.log);
    return c.json({ ok: true });
  });

  return Object.assign(app, { startRetry });
}
