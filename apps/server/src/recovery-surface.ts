import { readRestoreFlow } from "./restore-flow.js";
import { recoverySignInFields, SIGN_IN_STYLE } from "./recovery-sign-in.js";
import { mountSetup } from "./start-clock-waiting.js";
import { spaceCache, spaceUsed } from "./start-failure-space.js";
import { randomUUID } from "node:crypto";
import { mountRecoveryBackup } from "./recovery-backup.js";
import {
  type BackupOffer,
  backupForm,
  backupOffer,
  preparingBackup,
} from "./recovery-backup-page.js";
import { requestFromBox, requestProvenFromBox } from "./request-from-box.js";
import { mountRecoveryReset, renderRecoveryReset, resetName } from "./recovery-reset.js";
import { isSecure } from "./encrypted-connection.js";
import { mountSetupChoice, setupPasswords, movePath, type SetupChoice } from "./recovery-setup.js";
import { OPEN_SETUP_WORDS, START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import {
  safeModeNode,
  mountSafeModeRecovery,
  renderSafeModeRecovery,
  type FailedStartDeps,
} from "./recovery-safe-mode.js";
import {
  renderEnvironmentSection,
  type AdministratorView,
  type ChoiceDrawn,
} from "./recovery-administrator.js";
import { GO_BACK_QUERY, goBackOffered, mountGoBack, renderGoBack } from "./recovery-go-live.js";
import {
  discardOffered,
  mountRestoreDiscard,
  renderRestoreDiscard,
  type DiscardOffer,
  type RestoreRecoveryDeps,
} from "./recovery-restore.js";
import { Hono } from "hono";
import { deploymentEnvironmentFor } from "@waitron/db";
import {
  BOX_CANNOT_START,
  formatDecimalNumber,
  readVariable,
  type SupportedLocale,
} from "@waitron/shared";
import { loadBoxEnv } from "./box-env.js";
import { boxHostClient } from "./box-host-client.js";
import type { StartAgainSurvey, chooseStartAgainLeftovers } from "@waitron/provisioning";
import type { Statfs } from "./free-bytes.js";
import {
  ENVIRONMENT_RECOVERY_WORDS,
  GO_BACK_WORDS,
  SAFE_MODE_RECOVERY_WORDS,
  RESTORE_DISCARD_WORDS,
} from "./i18n/recovery-actions.js";
import { START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import {
  REPORT_TO_COME,
  causeUnknown,
  alteredProtection,
  backupOffered,
  isBrokenVersion,
  isStuck,
  startFailureText,
  waitsForAnotherVersion,
} from "./start-failure-cause.js";
import type { Logger } from "./logger.js";
import { escapeHtml } from "./html-page.js";
import { boxMessageLocale, formLine, type BoxMessage } from "./guide-pages.js";
import {
  REPORT_QUERY,
  START_HEADER,
  choiceRows,
  otherBoxSections,
  renderBoxFormAnswer,
  renderStartFailurePage,
  reportMessage,
  restartingPage,
} from "./start-failure-page.js";
import { outgoingOf, restartAfterResponse } from "./restart-after-response.js";
import { renderStartFailureReport, type FailureReportDeps } from "./start-failure-report.js";
import type { RecoveryState } from "./recovery-state.js";
import {
  readStartFailureBox,
  sellsElsewhere,
  type BoxFiles,
  type StartFailureBox,
} from "./start-failure-box.js";
import { installsItself, type InstallHost, type InstallsItself } from "./start-failure-install.js";
import type { StartReports } from "./start-reports.js";
import { bottomText, mountStartAgainChoice, type StartAgainView } from "./recovery-start-again.js";

import {
  mountEnvironmentChoice,
  unsentOnDisk,
  type EnvironmentRecoveryDeps,
  type EnvironmentView,
} from "./recovery-environment.js";

export { BOOT_INCOMPLETE, HOLDER_STALLED } from "./i18n/recovery-page.js";

export interface RecoveryDeps {
  state: RecoveryState;
  logDir: string;
  /** The values masked out of the log tail and the last failure's detail; a rejection hides the log. */
  knownSecrets: () => Promise<readonly string[]>;
  onRetry: (source: "pressed" | "automatic") => Promise<void>;
  /** Bytes free on the box's disk, read for each report; null when it cannot be read. */
  freeSpace?: () => Promise<number | null>;
  /** This start could not record its failure, so `failures` does not count it. */
  uncounted?: true;
  /** This start was refused before it began, so `failures` does not count it. */
  refusedAtStart?: true;
  log?: Logger;
  olderLog?: true;
  reports?: Pick<StartReports, "acceptedFor"> & Partial<Pick<StartReports, "detailsFor">>;
  /** The files that say which of the restaurant's boxes this one is. */
  box?: BoxFiles;
  /** Asked whether this box installs a repaired version by itself. */
  host?: InstallHost;
  environment?: EnvironmentRecoveryDeps;
  restore?: RestoreRecoveryDeps;
  setup?: SetupChoice;
  failedStart?: FailedStartDeps;
  /** Present when the start found files a cut-off Start again did not create. */
  startAgain?: {
    reportLog?: Logger;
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

/** What the box is set up for, or undefined when its setting cannot be read. */
const boxEnvironment = async ({ roots, baseEnv }: EnvironmentRecoveryDeps) => {
  const env = await loadBoxEnv(baseEnv, roots.stateDir);
  return deploymentEnvironmentFor(readVariable(env, "WAITRON_ENV")) ?? undefined;
};

interface PageParts {
  emergencyRetry?: boolean;
  state?: RecoveryState;
  section?: string;
  backup?: BackupOffer;
  /** Stands right over Try again. */
  above?: string;
  rows?: string;
  installs?: InstallsItself;
}
const lineOf = (line: string) =>
  line.endsWith(REPORT_TO_COME)
    ? `<p class="line" role="status" data-report>${escapeHtml(line.slice(0, -REPORT_TO_COME.length).trim())}</p>\n`
    : `<p class="line">${escapeHtml(line)}</p>\n`;

type FailurePage = BoxMessage & { red?: string | undefined };
/** `place`: read once, when the page is built. */
type PageDeps = RecoveryDeps & {
  backupSaved?: boolean;
  place?: Promise<StartFailureBox> | undefined;
  sizes?: ReturnType<typeof spaceCache>;
};

async function renderPage(
  deps: PageDeps,
  locale: SupportedLocale,
  parts: PageParts = {},
): Promise<FailurePage> {
  const { state = deps.state, section = "", above = "", rows = "", installs } = parts;
  const page = RECOVERY_PAGE_WORDS[locale];
  // A page over a cause of its own has no report: Waitron was told of the start's failure only.
  const ownCause = state.lastErrorCode !== deps.state.lastErrorCode;
  const sent = ownCause ? undefined : await deps.reports?.acceptedFor(state.lastErrorCode);
  const box = deps.environment && (await boxEnvironment(deps.environment));
  const place = await deps.place;
  const text = startFailureText(state, locale, {
    sent,
    emergencyRetry: !!parts.emergencyRetry,
    wayOut: parts.emergencyRetry || rows !== "" || (!!parts.backup && alteredProtection(state)),
    box,
    place,
    installs,
  });
  const lines =
    (text.red ? formLine(text.red) : "") +
    text.lines
      .map(lineOf)
      .join("")
      .replace("{name}", `<strong>${escapeHtml(place?.spare?.hostname ?? "")}</strong>`);
  const retry =
    text.retry && !deps.backupSaved
      ? `<form method="post" action="/recovery-api/retry" class="box-form">
${state.triedAgain && !text.red && !(parts.backup && parts.backup !== true) ? formLine(state.triedSafeMode ? SAFE_MODE_RECOVERY_WORDS[locale].failed : START_FAILURE_FRAME_WORDS[locale].triedAgain) : ""}<button type="submit"${parts.backup || place?.is === "replaced" ? ' class="secondary"' : ""}>${escapeHtml(page.retry)}</button>
</form>\n`
      : "";
  if (parts.backup) {
    return {
      ...backupOffer(
        locale,
        state,
        text.title,
        lines,
        retry,
        rows,
        parts.backup,
        place?.backupDestination,
      ),
      red: text.red,
    };
  }
  const full =
    state.lastErrorCode === "storage.disk_full" ||
    state.lastErrorCode === "reset.space" ||
    (parts.emergencyRetry && state.lastErrorCode === "restore.archive_resource_limit");
  const sizes = full && deps.box ? await spaceUsed(deps.box, deps.logDir, locale, deps.sizes) : "";
  return {
    title: text.title,
    red: text.red,
    body: lines + section + above + retry + rows + otherBoxSections(text.ways) + sizes,
  };
}

const environmentChoices = (locale: SupportedLocale) => {
  const words = ENVIRONMENT_RECOVERY_WORDS[locale];
  return [
    {
      query: "recover",
      name: words.recoverTitle,
      detail: BOX_CANNOT_START[locale].salesLost,
      move: words.recover,
    },
    { query: "set-up", name: words.move, detail: words.detail, move: words.move },
  ] as const;
};

export function startAgainDraw(
  deps: PageDeps,
  isKept: () => boolean,
): (
  view: Omit<StartAgainView, "code"> & { code?: StartAgainView["code"] },
  around?: PageParts,
) => Promise<FailurePage> {
  const { startAgain } = deps;
  // A recorded Move has changed the files the survey listed, so its form must not come back.
  let moveUnfinished = false;
  return async (view, around = {}) => {
    if (startAgain === undefined) return renderPage(deps, view.locale, around);
    if (view.code === "setup.start_again_move_unfinished") moveUnfinished = true;
    const settled = moveUnfinished
      ? "setup.start_again_move_unfinished"
      : isKept() || view.code === "setup.start_again_kept"
        ? "setup.start_again_kept"
        : null;
    if (settled !== null) {
      const state: RecoveryState = { ...deps.state, lastErrorCode: settled };
      return renderPage(deps, view.locale, { ...around, state });
    }
    const { locale, secure, message } = view;
    if (message?.kind === "diskFull")
      return renderPage(deps, locale, {
        state: { ...deps.state, lastErrorCode: "storage.disk_full" },
        rows: choiceRows(locale, environmentChoices(locale)),
      });
    const words = START_AGAIN_PAGE_WORDS[locale];
    if (!secure)
      return renderPage(deps, locale, {
        ...around,
        section: message ? formLine(bottomText(message, locale)) : "",
      });
    const choices = environmentChoices(locale);
    if (!view.confirmation && !message)
      return renderPage(deps, locale, { ...around, rows: choiceRows(locale, choices) });
    const choice = choices[view.recover ? 0 : 1];
    return {
      title: choice.name,
      style: SIGN_IN_STYLE,
      body: renderEnvironmentSection({
        ...view,
        fields: (refusal) => recoverySignInFields(view, undefined, "start-again-password", refusal),
        path: "/recovery-api/start-again" + (view.recover ? "?recover" : ""),
        text: { ...ENVIRONMENT_RECOVERY_WORDS[locale], ...choice },
        secureDetail: words.interrupted,
        listed: startAgain.survey.digest,
        focusStop: true,
      }),
    };
  };
}

/**
 * Served instead of trading once boot has failed past the retry threshold, or on the first start
 * after the running server stopped itself (`refused`).
 */
export function recoveryApp(given: RecoveryDeps) {
  // The files of a box with a part still running may be in use, and its page says nothing of them.
  const place = given.box && !isStuck(given.state) ? readStartFailureBox(given.box) : undefined;
  const deps = { ...given, place, sizes: spaceCache(), backupSaved: false };
  const app = new Hono();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = 0;
  let enabled = false;
  let requested = false;
  // Names this start, so that an open page can tell a later start's answers from its own.
  const id = randomUUID();
  let restarting = false;
  const retry = (source: "pressed" | "automatic") => {
    if (requested || deps.backupSaved) return;
    requested = true;
    clearTimeout(timer);
    return deps.onRetry(source);
  };
  let backup: ReturnType<typeof mountRecoveryBackup> | undefined;
  const arm = () => {
    if (enabled && !requested && !active)
      timer = setTimeout(() => {
        if (backup?.busy()) arm();
        else restartAfterResponse(undefined, () => retry("automatic"), deps.log);
      }, 300_000);
  };
  const stopRetry = () => {
    enabled = false;
    clearTimeout(timer);
  };
  const startRetry = () => {
    enabled =
      !deps.backupSaved &&
      !deps.refusedAtStart &&
      !deps.state.refused &&
      !waitsForAnotherVersion(deps.state);
    arm();
    return stopRetry;
  };
  const mark = `<meta name="waitron-start" content="${id}"></head>`;
  const emergency =
    deps.restore &&
    readRestoreFlow(deps.restore.roots.stateDir)
      .then((flow) => flow?.request?.emergencyRestore === true)
      .catch(() => false);
  app.use(async (c, next) => {
    const { method, path } = c.req;
    if (
      path !== "/recovery-api/report-sent" &&
      path !== "/box-screen" &&
      path !== "/recovery-api/status" &&
      (enabled || waitsForAnotherVersion(deps.state)) &&
      emergency &&
      (await emergency)
    ) {
      if (
        (enabled && method === "POST" && path === "/recovery-api/retry") ||
        (method === "GET" && path === "/recovery-api/report")
      )
        return next();
      if (method !== "GET" || path !== "/") return c.body(null, 409);
      c.header("Cache-Control", "no-store");
      c.header("Vary", "Accept-Language");
      const locale = boxMessageLocale(c);
      const links = new URLSearchParams();
      const first = await renderPage({ ...deps, place: undefined }, locale, {
        emergencyRetry: true,
      });
      const details = c.req.query(REPORT_QUERY) !== undefined;
      const message = details
        ? await reportMessage(locale, links, deps, first, requestProvenFromBox(c))
        : first;
      if (details) links.set(REPORT_QUERY, "");
      return c.html(renderStartFailurePage(locale, message, links).replace("</head>", mark));
    }
    const move = method === "POST" && path === movePath;
    if (move && (requested || restarting)) return c.body(null, 409);
    const form = move || (method === "POST" && path.startsWith("/recovery-api/"));
    if (
      !form &&
      !(
        method === "GET" &&
        ["/", "/recovery-api/report", "/recovery-api/backup/progress"].includes(path)
      )
    )
      return next();
    clearTimeout(timer);
    active++;
    try {
      await next();
    } finally {
      active--;
      arm();
    }
    if (c.res.headers.get("Content-Type")?.startsWith("text/html")) {
      c.res = new Response((await c.res.text()).replace("</head>", mark), c.res);
    }
  });
  const { startAgain } = deps;
  // Kept in-process only: the next start reads the recorded Keep from disk and refuses with it.
  let kept = false;
  const startAgainPage = startAgainDraw(deps, () => kept);
  let environmentUnfinished = false;
  const elsewhere = async () => sellsElsewhere(await deps.place);
  const failedStart = deps.state.refused ? undefined : deps.failedStart;
  const setupEntry =
    failedStart &&
    mountSetup(
      app,
      "/recovery-ui",
      readVariable(failedStart.baseEnv, "WAITRON_SETUP_APP_DIR"),
      deps.log,
    );
  const reset = failedStart && mountRecoveryReset(app, failedStart, setupEntry, deps.log);
  /** What this box allows now, each looked up at the first call only. Make new ones for each request. */
  const offersFor = (secure: boolean) => {
    const once = <T>(ask: () => Promise<T>) => {
      let asked: Promise<T> | undefined;
      return () => (asked ??= ask());
    };
    const start = secure ? failedStart : undefined;
    return {
      installs: once(async () => {
        const place = await deps.place;
        if (!given.box || place?.is !== "main" || !isBrokenVersion(deps.state)) return undefined;
        return installsItself(given.host ?? boxHostClient(), given.box.roots.stateDir, place);
      }),
      setup: once(async () => (start && deps.setup ? setupPasswords(start) : undefined)),
      unsent: once(async () =>
        deps.environment && (await boxEnvironment(deps.environment)) === "preproduction"
          ? unsentOnDisk(deps.environment.roots, deps.log)
          : undefined,
      ),
      safeMode: once(async () => {
        if (start === undefined || !causeUnknown(deps.state)) return false;
        if ((await deps.place)?.is === "replaced") return false;
        return !!(await safeModeNode(start).catch(() => undefined));
      }),
      goBack: once(async () => start !== undefined && goBackOffered(start.roots)),
      reset: once(async () => (start === undefined ? undefined : reset?.())),
      discard: once(
        async (): Promise<DiscardOffer> => deps.restore && discardOffered(deps.restore, deps.log),
      ),
    };
  };
  type View = EnvironmentView & { offers: ReturnType<typeof offersFor> };
  const canSave = async (offers: View["offers"]) => {
    const box = await deps.place;
    return (
      backupOffered(deps.state) &&
      !(await offers.safeMode()) &&
      box?.is === "main" &&
      !box.practice &&
      !(await offers.goBack()) &&
      !(await offers.reset()) &&
      !(await offers.discard())
    );
  };
  const rowsFor = async ({ locale, secure, offers }: View) => {
    const words = START_FAILURE_FRAME_WORDS[locale];
    const rows = [];
    if (await offers.safeMode())
      rows.push({
        query: "safe",
        name: SAFE_MODE_RECOVERY_WORDS[locale].move,
        detail: SAFE_MODE_RECOVERY_WORDS[locale].row,
      });
    if (await offers.goBack()) {
      const { move: name, detail } = GO_BACK_WORDS[locale];
      rows.push({ query: GO_BACK_QUERY, name, detail });
    }
    if (await offers.reset())
      rows.push({ query: "reset", name: resetName(locale), detail: words.dataLost });
    const discard = secure && (await offers.discard());
    if (discard)
      rows.push({
        query: "discard",
        name: RESTORE_DISCARD_WORDS[locale].move,
        detail: discard === "before" ? words.dataKept : words.dataLost,
      });
    if (
      secure &&
      deps.environment &&
      !environmentUnfinished &&
      !(await elsewhere()) &&
      !(await offers.discard())
    )
      rows.push(...environmentChoices(locale));
    let afterSteps = "";
    if (await offers.setup()) {
      const place = (await deps.place)?.is;
      const words = OPEN_SETUP_WORDS[locale];
      const row = {
        query: "setup",
        name: words.move,
        detail: words.line,
      };
      if (place === "paired" || place === "unknown") {
        const heading =
          place === "paired" ? words.heading : START_FAILURE_CAUSE_WORDS[locale].ifNoOther;
        afterSteps = "<h2>" + escapeHtml(heading) + "</h2>" + choiceRows(locale, [row]);
      } else rows.push(row);
    }
    return { rows: choiceRows(locale, rows), afterSteps };
  };
  /** The first page as first opened, with `above` over Try again. */
  const drawFirst = async ({ locale, secure, offers }: View, above = "") => {
    const view = { locale, secure, offers };
    const { rows, afterSteps } = await rowsFor(view);
    const message = await drawChoices(view, { above, rows, installs: await offers.installs() });
    return { ...message, body: message.body + afterSteps };
  };
  const drawChoices = async (view: View, around: PageParts) => {
    const { locale, offers } = view;
    if (await offers.discard()) return renderPage(deps, locale, around);
    if (!deps.environment) return startAgainPage(view, around);
    if (environmentUnfinished)
      return renderPage(deps, locale, {
        ...around,
        state: { ...deps.state, lastErrorCode: "setup.environment_move_unfinished" },
      });
    if (await elsewhere()) return renderPage(deps, locale, around);
    return renderPage(deps, locale, { ...around, section: await unsentWarning(view) });
  };
  async function unsentWarning({ offers, locale }: View, choice?: "recover" | "again") {
    const count = await offers.unsent();
    if (!count) return "";
    const words = ENVIRONMENT_RECOVERY_WORDS[locale];
    if (count === "unknown") return lineOf(choice === "again" ? words.staysAgain : words.unknown);
    const detail =
      choice === "again"
        ? words.staysAgain
        : choice === "recover"
          ? words.staysRecover
          : words.dataStays;
    return (
      lineOf(
        count === 1
          ? words.unsentOne
          : words.unsentMany.replace("{count}", formatDecimalNumber(count, locale, 0)),
      ) + lineOf(detail)
    );
  }
  const choicePage =
    (name: (locale: SupportedLocale) => string, render: (view: View) => Promise<ChoiceDrawn>) =>
    async (view: View): Promise<BoxMessage> => {
      const drawn = await render(view);
      if ("above" in drawn) return drawFirst(view, drawn.above);
      return { title: name(view.locale), body: drawn.form, style: drawn.style ?? "" };
    };
  const drawSafeMode = choicePage(
    (locale) => SAFE_MODE_RECOVERY_WORDS[locale].move,
    async (view) => renderSafeModeRecovery(view, view.offers.safeMode, await deps.place),
  );
  const drawGoBack = choicePage(
    (locale) => GO_BACK_WORDS[locale].move,
    (view) => renderGoBack(view, view.offers.goBack),
  );
  const drawReset = choicePage(resetName, async ({ locale, offers }) => {
    const entry = await offers.reset();
    return entry ? renderRecoveryReset(locale, entry) : { above: "" };
  });
  const drawDiscard = choicePage(
    (locale) => RESTORE_DISCARD_WORDS[locale].move,
    (view) => {
      if (view.message?.kind === "notFinished") enabled = false;
      return renderRestoreDiscard(view, view.offers.discard, deps.restore!.roots.stateDir);
    },
  );
  const formAnswer =
    <
      Asked extends Pick<
        AdministratorView,
        "locale" | "secure" | "message" | "restarting" | "recover"
      >,
    >(
      render: (view: Asked & Pick<View, "offers">) => Promise<BoxMessage>,
    ) =>
    async (view: Asked) => {
      deps.sizes.clear();
      if (view.restarting || view.message?.kind === "moved") restarting = true;
      if (restarting) return restartingPage(view.locale, view.recover);
      const offers = offersFor(view.secure);
      const answer = { ...view, offers, setupEntry };
      return renderBoxFormAnswer(view.locale, (locale) => render({ ...answer, locale }));
    };
  const drawEnvironment = async (view: View): Promise<BoxMessage> => {
    if (view.unfinished) environmentUnfinished = true;
    if (
      view.stopped ||
      environmentUnfinished ||
      (await elsewhere()) ||
      (await view.offers.discard())
    )
      return drawFirst(view);
    if (view.message?.kind === "notOffered" || view.message?.kind === "insecure")
      return drawFirst(view, formLine(bottomText(view.message, view.locale)));
    if (!view.secure) return drawFirst(view);
    const choice = environmentChoices(view.locale)[view.recover ? 0 : 1];
    return {
      title: choice.name,
      style: SIGN_IN_STYLE,
      body:
        (await unsentWarning(view, view.recover ? "recover" : "again")) +
        renderEnvironmentSection({
          ...view,
          fields: (refusal) =>
            recoverySignInFields(
              view,
              view.recover ? "recover" : "set-up",
              "start-again-password",
              refusal,
            ),
          path: "/recovery-api/environment/start-again" + (view.recover ? "?recover" : ""),
          text: { ...ENVIRONMENT_RECOVERY_WORDS[view.locale], ...choice },
          focusStop: true,
        }),
    };
  };
  const pages: Record<string, (view: View) => Promise<BoxMessage>> = {};
  if (deps.failedStart && (failedStart || backupOffered(deps.state))) {
    const drawBackup = async (view: View & { unreadable?: boolean }) => {
      if (!view.secure || view.stopped || !(await canSave(view.offers))) return drawFirst(view);
      if (view.unreadable)
        return renderPage(deps, view.locale, {
          backup: { cause: "damaged" },
          rows: (await rowsFor(view)).rows,
        });
      return backupForm(view, alteredProtection(deps.state));
    };
    pages.backup = drawBackup;
    backup = mountRecoveryBackup(
      app,
      deps.failedStart,
      () => canSave(offersFor(true)),
      formAnswer(drawBackup),
      deps.log ?? (() => {}),
      () => {
        deps.backupSaved = true;
        stopRetry();
      },
    );
  }
  if (failedStart) {
    Object.assign(pages, { safe: drawSafeMode, [GO_BACK_QUERY]: drawGoBack, reset: drawReset });
    mountSafeModeRecovery(app, { ...failedStart, elsewhere }, formAnswer(drawSafeMode), deps.log);
    mountGoBack(app, failedStart, formAnswer(drawGoBack), deps.log);
  }
  if (failedStart && deps.setup) {
    const draw = choicePage(
      (locale) => OPEN_SETUP_WORDS[locale].move,
      async (view) => {
        const hashes = await view.offers.setup();
        if (!hashes)
          return {
            above: view.message
              ? formLine(
                  view.secure
                    ? WAITING_PAGE_WORDS[view.locale].carryOn.failed
                    : OPEN_SETUP_WORDS[view.locale].insecure,
                )
              : "",
          };
        return {
          style: SIGN_IN_STYLE,
          form: renderEnvironmentSection({
            ...view,
            path: "/recovery-api/setup",
            focusStop: true,
            secureDetail: (await deps.place)?.practice
              ? undefined
              : OPEN_SETUP_WORDS[view.locale].unsent,
            fields: (refusal) =>
              hashes.length
                ? recoverySignInFields(view, "setup", "start-again-password", refusal)
                : refusal
                  ? formLine(refusal)
                  : "",
            text: {
              ...ENVIRONMENT_RECOVERY_WORDS[view.locale],
              ...OPEN_SETUP_WORDS[view.locale],
            },
          }),
        };
      },
    );
    pages.setup = draw;
    mountSetupChoice(app, failedStart, deps.setup, formAnswer(draw), deps.log);
  }
  if (deps.restore) {
    pages.discard = drawDiscard;
    mountRestoreDiscard(app, deps.restore, formAnswer(drawDiscard), deps.log);
  }

  app.get("/box-screen", (c) => {
    if (!requestProvenFromBox(c)) return c.notFound();
    c.header("Cache-Control", "no-store");
    if (c.req.query("refresh") === undefined) return c.redirect("/");
    return c.body(null, 204);
  });
  app.get("/", async (c) => {
    const locale = boxMessageLocale(c);
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Accept-Language");
    if (restarting) return c.html(restartingPage(locale, c.req.query("recover") !== undefined));
    const secure = isSecure(c);
    const onBox = requestProvenFromBox(c);
    const asked = Object.keys(pages).find(
      (query) => c.req.query(query) !== undefined && (query !== "backup" || !requestFromBox(c)),
    );
    const view = {
      locale,
      secure,
      offers: offersFor(secure),
      setupEntry,
      useKey: c.req.query("key") !== undefined,
    };
    const showBackup =
      !asked && pages.backup && secure && !requestFromBox(c) && (await canSave(view.offers));
    const preparing = c.req.query("preparing") !== undefined;
    const copy =
      showBackup && (preparing || c.req.query("saved") !== undefined)
        ? backup?.result(c)
        : undefined;
    const result = preparing || (typeof copy === "object" && "name" in copy) ? copy : undefined;
    const links = new URLSearchParams(asked === undefined ? {} : { [asked]: "" });
    if (view.useKey) links.set("key", "");
    if (result) links.set("preparing", "");
    if (c.req.query(REPORT_QUERY) !== undefined) {
      const first = await drawFirst({ locale, secure, offers: offersFor(secure) });
      const fromSetup = deps.setup && c.req.query("from-setup") !== undefined;
      const back = fromSetup ? new URLSearchParams({ recover: "" }) : links;
      const report = await reportMessage(locale, back, deps, first, onBox);
      if (fromSetup) links.set("from-setup", "");
      links.set(REPORT_QUERY, "");
      return c.html(renderStartFailurePage(locale, report, links));
    }
    const draw = asked === undefined ? drawFirst : pages[asked]!;
    const page =
      result === "preparing"
        ? preparingBackup(locale)
        : result === "failed"
          ? backupForm(view, alteredProtection(deps.state), true)
          : result || showBackup
            ? await renderPage(deps, locale, {
                backup: result ?? true,
                rows: result && "name" in result ? "" : (await rowsFor(view)).rows,
              })
            : await draw(view);
    return c.html(renderStartFailurePage(locale, page, links));
  });

  if (startAgain) {
    pages.recover = (view) => startAgainPage({ ...view, confirmation: true, recover: true });
    pages["set-up"] = (view) => startAgainPage({ ...view, confirmation: true });
  }
  const movedFolder =
    startAgain &&
    mountStartAgainChoice(app, startAgain, formAnswer(startAgainPage), deps.log, () => {
      kept = true;
    });

  if (deps.environment !== undefined) {
    pages.recover = (view) => drawEnvironment({ ...view, recover: true });
    pages["set-up"] = drawEnvironment;
    mountEnvironmentChoice(
      app,
      { ...deps.environment, elsewhere },
      formAnswer(drawEnvironment),
      deps.log,
    );
  }

  mountFailureReport(app, deps, id, movedFolder);

  // Named one by one, to leave out the clear count and the trigger names.
  app.get("/recovery-api/status", (c) => {
    const { failures, level, lastErrorCode, lastFailureAt, holderKind } = deps.state;
    const refused = deps.state.refused === true;
    return c.json({ failures, level, lastErrorCode, lastFailureAt, holderKind, refused });
  });

  app.post("/recovery-api/retry", (c) => {
    if (deps.backupSaved) return c.body(null, 409);
    restarting = true;
    restartAfterResponse(outgoingOf(c), () => retry("pressed"), deps.log);
    if (!c.req.header("Accept")?.includes("text/html")) return c.json({ ok: true });
    c.header("Cache-Control", "no-store");
    return c.html(restartingPage(boxMessageLocale(c)));
  });

  return Object.assign(app, { startRetry });
}

export function mountFailureReport(
  app: Hono,
  deps: FailureReportDeps,
  id: string,
  movedFolder?: () => string | undefined,
) {
  app.get("/recovery-api/report", async (c) =>
    c.text(await renderStartFailureReport(deps, movedFolder?.()), 200, {
      "Cache-Control": "no-store",
      "Content-Disposition": 'attachment; filename="waitron-report.txt"',
      "X-Content-Type-Options": "nosniff",
    }),
  );

  app.get("/recovery-api/report-sent", async (c) => {
    c.header("Cache-Control", "no-store");
    c.header(START_HEADER, id);
    if (!(await deps.reports?.acceptedFor(deps.state.lastErrorCode))) return c.body(null, 204);
    return c.text(RECOVERY_PAGE_WORDS[boxMessageLocale(c)].reportSent);
  });
}
