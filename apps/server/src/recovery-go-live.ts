import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Hono } from "hono";
import { checkWayBack, goBackToPractice } from "@waitron/provisioning";
import { AppError, isAppError } from "@waitron/shared";
import {
  GO_LIVE_PACK_NOTE_FILE,
  GO_LIVE_PRACTICE_DIR,
  VENUE_DIR_NAME,
  VENUE_FILE,
} from "@waitron/store";
import { soldIn } from "./go-live-check.js";
import { readStopped } from "./go-live-swap-start.js";
import { formLine } from "./guide-pages.js";
import { finishedPage } from "./start-failure-page.js";
import { escapeHtml } from "./html-page.js";
import {
  BOOKINGS_RECOVERY_WORDS,
  ENVIRONMENT_RECOVERY_WORDS,
  GO_BACK_WORDS,
} from "./i18n/recovery-actions.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import type { Logger } from "./logger.js";
import {
  mountAdministratorChoice,
  renderEnvironmentSection,
  type AdministratorView,
  type ChoiceDrawn,
} from "./recovery-administrator.js";
import type { FailedStartDeps } from "./recovery-bookings.js";
import { bottomText } from "./recovery-start-again.js";
import { readRestoreAdminVerifiers } from "./restore-request.js";
import "./errors.js";

type Roots = FailedStartDeps["roots"];
const PATH = "/recovery-api/go-live/back";
export const GO_BACK_QUERY = "go-back";

const hasSold = (roots: Roots) => async () =>
  (await readStopped(roots, async (db) => soldIn(db) !== undefined)) ?? true;
/** Whether live can still give way to practice. Opens live's database, and after a power cut
 * copies it whole. */
export const goBackOffered = (roots: Roots) =>
  checkWayBack(roots, hasSold(roots)).then(
    () => true,
    () => false,
  );

export async function renderGoBack(
  { roots }: FailedStartDeps,
  view: AdministratorView,
  offered: () => Promise<boolean>,
): Promise<ChoiceDrawn> {
  const { locale, message } = view;
  const text = GO_BACK_WORDS[locale];
  const shared = ENVIRONMENT_RECOVERY_WORDS[locale];
  if (view.stopped) return { above: `<p>${escapeHtml(shared.stopped)}</p>\n` };
  if (message?.kind !== "moved" && !(await offered())) {
    if (message === undefined) return { above: "" };
    const said = message.kind === "notOffered" ? text.opened : bottomText(message, locale);
    return { above: formLine(said || WAITING_PAGE_WORDS[locale].carryOn.failed) };
  }
  // The note says that nobody was given the new pack.
  const packGiven = !existsSync(join(roots.stateDir, GO_LIVE_PACK_NOTE_FILE));
  const form = renderEnvironmentSection({
    ...view,
    path: PATH,
    passwordId: "go-back-password",
    text: { ...shared, ...text, wrong: BOOKINGS_RECOVERY_WORDS[locale].wrong },
    ...(packGiven ? { secureDetail: text.pack } : {}),
    focusStop: true,
    completed: text.done,
  });
  return { form };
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
