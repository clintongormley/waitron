import type { Hono } from "hono";
import { join } from "node:path";
import { AppError } from "@waitron/shared";
import { lockVenueDatabase } from "@waitron/db";
import { writeDurableHostJson } from "@waitron/provisioning";
import { address } from "./start-failure-page.js";
import { bottomText } from "./recovery-start-again.js";
import { formLine } from "./guide-pages.js";
import { escapeHtml as e } from "./html-page.js";
import { clearSafeMode, safeModeOwner } from "./safe-mode.js";
import { readStartFailureBox } from "./start-failure-box.js";
import { causeUnknown } from "./start-failure-cause.js";
import { SAFE_MODE_FILE, VENUE_FILE } from "@waitron/store";
import { readRestoreAdminVerifiers } from "./restore-request.js";
import {
  retryStart,
  readRecoveryState,
  type RecoveryState,
  updateRecoveryState,
  writeRecoveryState,
} from "./recovery-state.js";
import { withRecoveryLock } from "./recovery-lock.js";
import {
  choiceClosed,
  mountAdministratorChoice,
  administratorPasswordField,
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
  if (safeModeNodeId && (await safeModeOwner(deps.roots.stateDir)) !== safeModeNodeId)
    return safeModeNodeId;
}
export async function renderSafeModeRecovery(
  view: AdministratorView,
  offered: () => Promise<boolean>,
): Promise<ChoiceDrawn> {
  const text = SAFE_MODE_RECOVERY_WORDS[view.locale];
  if (view.stopped || view.message?.kind === "notFinished" || !(await offered()))
    return choiceClosed(view, {
      notFinished: bottomText({ kind: "failed" }, view.locale),
      unavailable: bottomText({ kind: "notOffered" }, view.locale),
    });
  const { locale, message } = view;
  const error =
    message?.kind === "moveUnavailable"
      ? bottomText({ kind: "notOffered" }, locale)
      : message
        ? bottomText(message, locale)
        : "";
  return {
    form: `<dl class="sizes"><dt>${e(text.works)}</dt><dd>${e(text.worksList)}</dd><dt>${e(text.off)}</dt><dd>${e(text.offList)}</dd></dl>
${[text.cards, text.bookings, text.ends].map((line) => `<p class="line">${e(line)}</p>`).join("")}
<form method="post" action="${route}" class="box-form" novalidate>
${administratorPasswordField(locale, message, "safe-mode-password")}
${error ? formLine(error) : ""}
<div class="foot"><a class="quiet" href="${address(locale)}">${e(text.cancel)}</a><button type="submit" name="choice" value="move">${e(text.move)}</button></div>
</form>`,
    style: `.sizes { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--wt-space-2) var(--wt-space-4); margin: var(--wt-space-3) 0; }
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
      stateDir: deps.roots.stateDir,
      throttleId: "3e394bdd-919e-4d65-a2f7-a89036d80691",
      eventPrefix: "recovery.safe_mode",
      onFinished: deps.onFinished,
      choose: async (authorize) => {
        const hold = await lockVenueDatabase(deps.roots.venueDir);
        try {
          const nodeId = await safeModeNode(deps).catch(() => undefined);
          if (!nodeId || (await deps.elsewhere?.())) throw new AppError("setup.not_ready", {});
          await authorize(await readRestoreAdminVerifiers(join(deps.roots.venueDir, VENUE_FILE)));
          await writeDurableHostJson(
            join(deps.roots.stateDir, SAFE_MODE_FILE),
            { nodeId, startedAt: new Date().toISOString() },
            1024,
          );
          try {
            await updateRecoveryState(
              { read: readRecoveryState, write: writeRecoveryState, lock: withRecoveryLock },
              deps.roots.stateDir,
              retryStart("safe"),
            );
          } catch (error) {
            await clearSafeMode(deps.roots.stateDir);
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
