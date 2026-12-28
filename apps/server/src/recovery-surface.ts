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
import { Hono } from "hono";
import type { SupportedLocale } from "@waitron/shared";
import type { StartAgainSurvey, chooseStartAgainLeftovers } from "@waitron/provisioning";
import type { Statfs } from "./free-bytes.js";
import { ENVIRONMENT_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import {
  GENERIC_WORDS,
  HOLDER_STALLED,
  OPERATOR_WORDS,
  RECOVERY_PAGE_WORDS,
  holderStalledText,
  type OperatorWords,
} from "./i18n/recovery-page.js";
import type { Logger } from "./logger.js";
import { escapeHtml } from "./html-page.js";
import { boxMessageLocale, type BoxMessage } from "./guide-pages.js";
import {
  REPORT_QUERY,
  renderBoxFormAnswer,
  renderStartFailurePage,
  reportMessage,
} from "./start-failure-page.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import { renderStartFailureReport } from "./start-failure-report.js";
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
`;

export interface RecoveryDeps {
  state: RecoveryState;
  logDir: string;
  /** The values masked out of the log tail and the last failure's detail; a rejection hides the log. */
  knownSecrets: () => Promise<readonly string[]>;
  onRetry: (level: RecoveryLevel) => Promise<void>;
  /** Bytes free on the box's disk, read for each report; null when it cannot be read. */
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

async function causeLines(deps: RecoveryDeps, state: RecoveryState, locale: SupportedLocale) {
  const lines = [operatorText(state)[locale].title];
  if (await deps.reports?.acceptedFor(state.lastErrorCode))
    lines.push(RECOVERY_PAGE_WORDS[locale].reportSent);
  return lines.map((line) => `<p>${escapeHtml(line)}</p>\n`).join("");
}

async function renderPage(
  deps: RecoveryDeps,
  locale: SupportedLocale,
  state: RecoveryState = deps.state,
  section = "",
  answer?: string,
  secondaryRetry = false,
): Promise<BoxMessage> {
  const page = RECOVERY_PAGE_WORDS[locale];
  const text = operatorText(state)[locale];
  // An `answer` (a finished choice, or the open Go back form) replaces that form and the text above it.
  const body =
    answer ??
    `${await causeLines(deps, state, locale)}<p>${escapeHtml(text.action)}</p>
${section}${RETRY_FORM}
<button${secondaryRetry ? ' class="secondary"' : ""} type="submit">${escapeHtml(page.retry)}</button>
</form>
`;
  return {
    title: state.refused === true ? page.stoppedHeading : page.heading,
    body,
    style: RECOVERY_STYLE,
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
    if (startAgain === undefined) return renderPage(deps, view.locale);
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
      return renderPage(deps, view.locale, state);
    }
    const section = renderStartAgainSection({
      survey: startAgain.survey,
      locale: view.locale,
      secure: view.secure,
      ...(view.message === undefined ? {} : { message: view.message }),
      ...(view.chosen === undefined ? {} : { chosen: view.chosen }),
    });
    if (view.message?.kind === "moved")
      return renderPage(deps, view.locale, deps.state, "", section);
    return renderPage(deps, view.locale, deps.state, section, undefined, view.secure);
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
    if (!form && !(method === "GET" && ["/", "/recovery-api/report"].includes(path))) return next();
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
    if (view.unfinished) environmentUnfinished = true;
    if (environmentUnfinished)
      return renderPage(deps, view.locale, {
        ...deps.state,
        lastErrorCode: "setup.environment_move_unfinished",
      });
    const section = renderEnvironmentSection(view);
    if (view.message?.kind === "moved") environmentAnswer = view;
    if (view.stopped)
      return renderPage(
        deps,
        view.locale,
        deps.state,
        `<p>${escapeHtml(ENVIRONMENT_RECOVERY_WORDS[view.locale].stopped)}</p>`,
      );
    const answer =
      environmentAnswer && renderEnvironmentSection({ ...environmentAnswer, locale: view.locale });
    return renderPage(deps, view.locale, deps.state, section, answer);
  };
  const drawRestore = async (view: EnvironmentView) => {
    if (view.message?.kind === "notFinished") enabled = false;
    const section = await renderRestoreDiscard(deps.restore!, view, deps.log);
    if (section === "")
      return (deps.environment === undefined ? startAgainPage : drawEnvironment)(view);
    return renderPage(
      deps,
      view.locale,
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
    const section = await renderBookingsRecovery(failedStart!, view);
    return renderPage(deps, view.locale, deps.state, "", section);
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
    return renderPage(deps, view.locale, deps.state, "", drawn.lead);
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
    const onBox = requestProvenFromBox(c);
    const goingBack = failedStart !== undefined && c.req.query(GO_BACK_QUERY) !== undefined;
    const links = new URLSearchParams(goingBack ? { [GO_BACK_QUERY]: "" } : {});
    // The box's own browser cannot save a file.
    if (!onBox && c.req.query(REPORT_QUERY) !== undefined) {
      const report = reportMessage(locale, links);
      links.set(REPORT_QUERY, "");
      return c.html(renderStartFailurePage(locale, report, links));
    }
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
    if (onBox) {
      page.body += leaveWhenDone("/box-screen", true);
      page.style += ".report { display: none; }";
    }
    return c.html(renderStartFailurePage(locale, page, links));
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

  app.get("/recovery-api/report", async (c) =>
    c.text(await renderStartFailureReport(deps), 200, {
      "Cache-Control": "no-store",
      "Content-Disposition": 'attachment; filename="waitron-report.txt"',
      "X-Content-Type-Options": "nosniff",
    }),
  );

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
