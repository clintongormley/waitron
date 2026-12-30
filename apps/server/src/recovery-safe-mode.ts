import type { Hono } from "hono";
import { join } from "node:path";
import { AppError, decodeMasterKeyCode } from "@waitron/shared";
import { lockVenueDatabase, readCurrentMasterKeyCheck } from "@waitron/db";
import { readDurableHostJson, writeDurableHostJson } from "@waitron/provisioning";
import { address } from "./start-failure-page.js";
import { bottomText } from "./recovery-start-again.js";
import { recoverySignInFields, SIGN_IN_STYLE } from "./recovery-sign-in.js";
import { escapeHtml as e } from "./html-page.js";
import { clearSafeMode, canPauseMore } from "./safe-mode.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { readStartFailureBox, type StartFailureBox } from "./start-failure-box.js";
import { causeUnknown } from "./start-failure-cause.js";
import { SAFE_MODE_FILE, VENUE_FILE, openBackupQuery, venuePageRisk } from "@waitron/store";
import { checkAdministratorInCopy } from "@waitron/identity";
import { masterKeyMatches } from "@waitron/credentials";
import {
  retryStart,
  readRecoveryState,
  type RecoveryState,
  updateRecoveryState,
  writeRecoveryState,
} from "./recovery-state.js";
import { withRecoveryLock } from "./recovery-lock.js";
import {
  type AuthorizeAdministrator,
  choiceClosed,
  mountAdministratorChoice,
  type AdministratorView,
  type ChoiceDrawn,
} from "./recovery-administrator.js";
import { SAFE_MODE_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export interface FailedStartDeps {
  roots: { stateDir: string; venueDir: string };
  baseEnv: NodeJS.ProcessEnv;
  onFinished: () => Promise<void>;
  /** Whether the restaurant sells, or may sell, on another box, where the change is refused. */
  elsewhere?: () => Promise<boolean>;
}
export function canChangeFailedStart(state: RecoveryState): boolean {
  return (
    state.level === "recovery" && !state.refused && state.lastErrorCode !== "storage.disk_full"
  );
}
const route = "/recovery-api/safe-mode";
export async function safeModeNode(deps: FailedStartDeps): Promise<string | undefined> {
  const state = await readRecoveryState(deps.roots.stateDir);
  if (!canChangeFailedStart(state) || !causeUnknown(state)) return;
  const { safeModeNodeId } = await readStartFailureBox(deps);
  if (
    safeModeNodeId &&
    (await readRecoveryDatabase(deps.roots, (db) =>
      canPauseMore(deps.roots.stateDir, safeModeNodeId, db),
    ))
  )
    return safeModeNodeId;
}
export async function renderSafeModeRecovery(
  view: AdministratorView,
  offered: () => Promise<boolean>,
  place?: StartFailureBox,
): Promise<ChoiceDrawn> {
  const text = SAFE_MODE_RECOVERY_WORDS[view.locale];
  if (view.stopped || view.message?.kind === "notFinished" || !(await offered()))
    return choiceClosed(view, {
      notFinished: bottomText({ kind: "failed" }, view.locale),
      unavailable: bottomText({ kind: "notOffered" }, view.locale),
    });
  const { locale, message } = view;
  const live = place?.is === "paired" || place?.backupDestination?.kind === "storage";
  return {
    form: `<dl class="sizes"><dt>${e(text.works)}</dt><dd>${e(live ? text.worksLive : text.worksList)}</dd><dt>${e(text.off)}</dt><dd>${e(text.offList)}</dd></dl>
${[text.cards, text.bookings, text.ends].map((line) => `<p class="line">${e(line)}</p>`).join("")}
<form method="post" action="${route}" class="box-form" novalidate>
${recoverySignInFields(view, "safe", "safe-mode-password", message?.kind === "moveUnavailable" ? bottomText({ kind: "notOffered" }, locale) : undefined)}
<div class="foot"><a class="quiet" href="${address(locale)}">${e(text.cancel)}</a><button type="submit" name="choice" value="move">${e(text.move)}</button></div>
</form>`,
    style:
      SIGN_IN_STYLE +
      `.sizes { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--wt-space-2) var(--wt-space-4); margin: var(--wt-space-3) 0; }
.sizes dt { color: var(--wt-color-text-muted); }
.sizes dd { margin: 0; }`,
  };
}
export function mountSafeModeRecovery(
  app: Hono,
  deps: FailedStartDeps,
  render: (view: AdministratorView) => Promise<string>,
  log?: Logger,
): void {
  mountAdministratorChoice(
    app,
    {
      path: route,
      namedOrMasterKey: true,
      stateDir: deps.roots.stateDir,
      throttleId: "3e394bdd-919e-4d65-a2f7-a89036d80691",
      eventPrefix: "recovery.safe_mode",
      onFinished: deps.onFinished,
      choose: async (authorize) => {
        const hold = await lockVenueDatabase(deps.roots.venueDir);
        try {
          const nodeId = await safeModeNode(deps).catch(() => undefined);
          if (!nodeId || (await deps.elsewhere?.())) throw new AppError("setup.not_ready", {});
          await authorizeInCopy(join(deps.roots.venueDir, VENUE_FILE), authorize);
          const file = join(deps.roots.stateDir, SAFE_MODE_FILE);
          const previous = await readDurableHostJson(file, 1024);
          await writeDurableHostJson(file, { nodeId, startedAt: new Date().toISOString() }, 1024);
          try {
            await updateRecoveryState(
              { read: readRecoveryState, write: writeRecoveryState, lock: withRecoveryLock },
              deps.roots.stateDir,
              retryStart("safe"),
            );
          } catch (error) {
            if (previous === null) await clearSafeMode(deps.roots.stateDir);
            else await writeDurableHostJson(file, previous, 1024);
            throw error;
          }
          return "";
        } finally {
          hold.release();
        }
      },
    },
    render,
    log,
  );
}

export async function authorizeInCopy(file: string, authorize: AuthorizeAdministrator) {
  if (venuePageRisk(file)) throw new AppError("setup.not_ready", {});
  const opened = await openBackupQuery(file);
  try {
    await authorize(async (input) => {
      if ("email" in input) return checkAdministratorInCopy(opened.query, input);
      const current = await readCurrentMasterKeyCheck(opened.query);
      if (!current || !masterKeyMatches(decodeMasterKeyCode(input.masterKey), current.checkValue))
        throw new AppError("setup.owner_required", {});
    });
  } finally {
    await opened.close();
  }
}
