import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { checkWayBack, goBackToPractice } from "@waitron/provisioning";
import { AppError, isAppError, type SupportedLocale } from "@waitron/shared";
import {
  GO_LIVE_PACK_NOTE_FILE,
  GO_LIVE_PRACTICE_DIR,
  VENUE_DIR_NAME,
  VENUE_FILE,
} from "@waitron/store";
import { soldIn } from "./go-live-check.js";
import { readStopped } from "./go-live-swap-start.js";
import { BOX_LANGUAGE, formLine } from "./guide-pages.js";
import { finishedPage } from "./start-failure-page.js";
import { escapeHtml } from "./html-page.js";
import {
  BOOKINGS_RECOVERY_WORDS,
  ENVIRONMENT_RECOVERY_WORDS,
  GO_BACK_WORDS,
} from "./i18n/recovery-actions.js";
import { GENERIC_WORDS } from "./i18n/recovery-page.js";
import type { Logger } from "./logger.js";
import {
  mountAdministratorChoice,
  renderEnvironmentSection,
  type AdministratorView,
} from "./recovery-administrator.js";
import type { FailedStartDeps } from "./recovery-bookings.js";
import { bottomText } from "./recovery-start-again.js";
import { readRestoreAdminVerifiers } from "./restore-request.js";
import "./errors.js";

type Roots = FailedStartDeps["roots"];
const PATH = "/recovery-api/go-live/back";
/** Asks the failed-start page to show the form in place of its others. */
export const GO_BACK_QUERY = "go-back";

const hasSold = (roots: Roots) => async () =>
  (await readStopped(roots, async (db) => soldIn(db) !== undefined)) ?? true;
const offered = async (roots: Roots, secure: boolean) =>
  secure &&
  checkWayBack(roots, hasSold(roots)).then(
    () => true,
    () => false,
  );

/** Whether live can still give way to practice, looked up at the first call only: that opens live's
 * database, and after a power cut copies it whole. Make a new one for each request. */
export type WayBack = () => Promise<boolean>;
export function wayBackOnce(roots: Roots, secure: boolean): WayBack {
  let asked: Promise<boolean> | undefined;
  return () => (asked ??= offered(roots, secure));
}

/** The button that opens the form, over HTTPS only, while live can still give way to practice. */
export async function renderGoBackOpener(
  locale: SupportedLocale,
  wayBack: WayBack,
): Promise<string> {
  if (!(await wayBack())) return "";
  const href = escapeHtml(`/?${BOX_LANGUAGE}=${locale}&${GO_BACK_QUERY}`);
  return `<p class="reset-offer"><a class="box-button danger" href="${href}">${escapeHtml(GO_BACK_WORDS[locale].move)}</a></p>
`;
}

/** `lead` takes the place of the page's forms and starts with `cause`, the line naming why the
 * start failed, until the choice is made; `line` is drawn above the forms. */
export async function renderGoBack(
  { roots }: FailedStartDeps,
  view: AdministratorView & { wayBack: WayBack },
  cause: string,
): Promise<{ lead: string } | { line: string }> {
  const { locale, message } = view;
  const text = GO_BACK_WORDS[locale];
  const shared = ENVIRONMENT_RECOVERY_WORDS[locale];
  if (view.stopped) return { line: `<p>${escapeHtml(shared.stopped)}</p>` };
  if (message?.kind !== "moved" && !(await view.wayBack())) {
    if (message === undefined) return { line: "" };
    const said = message.kind === "notOffered" ? text.opened : bottomText(message, locale);
    return { line: formLine(said || GENERIC_WORDS[locale].action) };
  }
  // The note says that nobody was given the new pack.
  const packGiven = !existsSync(join(roots.stateDir, GO_LIVE_PACK_NOTE_FILE));
  const section = renderEnvironmentSection({
    ...view,
    path: PATH,
    passwordId: "go-back-password",
    text: { ...shared, ...text, wrong: BOOKINGS_RECOVERY_WORDS[locale].wrong },
    ...(packGiven ? { secureDetail: text.pack } : {}),
    focusStop: true,
    completed: text.done,
  });
  if (message?.kind === "moved") return { lead: section };
  return { lead: `${cause}<h2>${escapeHtml(text.move)}</h2>\n${section}` };
}

export function mountGoBack(
  app: Hono,
  { roots, onFinished }: FailedStartDeps,
  render: (view: AdministratorView) => Promise<string>,
  log?: Logger,
): void {
  const practice = join(roots.stateDir, GO_LIVE_PRACTICE_DIR, VENUE_DIR_NAME, VENUE_FILE);
  mountAdministratorChoice(
    app,
    {
      path: PATH,
      stateDir: roots.stateDir,
      throttleId: "15a0a473-e290-43e6-9843-cac294634e8d",
      eventPrefix: "recovery.go_live_back",
      unexpectedFailure: "failed",
      onFinished,
      completedPage: finishedPage(GO_BACK_WORDS),
      choose: async (authorize) => {
        await goBackToPractice(roots, hasSold(roots), async () =>
          authorize(await readRestoreAdminVerifiers(practice).catch(() => [])),
        ).catch((error: unknown) => {
          if (isAppError(error) && error.reason === "opened")
            throw new AppError("setup.not_ready", {});
          throw error;
        });
        return "";
      },
    },
    render,
    log,
  );
}
