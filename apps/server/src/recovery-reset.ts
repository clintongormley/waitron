import { isDevMode } from "./config.js";
import { mountSetup } from "./start-clock-waiting.js";
import type { Hono } from "hono";
import {
  deploymentEnvironmentFor,
  lockVenueDatabase,
  readPracticeMode,
  type NodeDatabase,
} from "@waitron/db";
import { AppError, RESET_BOX, readVariable, type SupportedLocale } from "@waitron/shared";
import { NODE_FILE } from "@waitron/store";
import { readBoxFilesStrictly } from "./box-env.js";
import { isSecure } from "./encrypted-connection.js";
import { escapeHtml } from "./html-page.js";
import { START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import type { Logger } from "./logger.js";
import { changeUnfinished, notServingPrimary, replacedOrHandedOver } from "./other-box-check.js";
import type { ChoiceDrawn } from "./recovery-administrator.js";
import { sentFromThisOrigin } from "./own-page.js";
import { canChangeFailedStart, type FailedStartDeps } from "./recovery-safe-mode.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { formBody } from "./recovery-start-again.js";
import { cleared, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { selfResetStatus, stageSelfReset } from "./self-reset.js";
import { freeBytes } from "./free-bytes.js";
import { address } from "./start-failure-page.js";
import { START_FREE_SPACE_FLOOR } from "./start-space.js";

function preproduction(env: NodeJS.ProcessEnv) {
  const intent = readVariable(env, "WAITRON_ONBOARDING_INTENT");
  return (
    deploymentEnvironmentFor(readVariable(env, "WAITRON_ENV")) === "preproduction" &&
    (!intent || intent === "demo" || intent === "prepare")
  );
}

export async function recoveryResetStatus({ roots, baseEnv }: FailedStartDeps) {
  const { stateDir, venueDir } = roots;
  const state = await readRecoveryState(stateDir);
  if (!canChangeFailedStart(state))
    return state.lastErrorCode === "storage.disk_full" ? "full" : "unavailable";
  for (const dir of [stateDir, venueDir]) {
    const free = await freeBytes(dir);
    if (free === null) return "unavailable";
    if (free < START_FREE_SPACE_FLOOR) return "full";
  }
  const files = await readBoxFilesStrictly(stateDir);
  if (!preproduction(files) || !preproduction(baseEnv)) return "environment";
  const nodeId = readVariable(files, "WAITRON_NODE_ID");
  const override = readVariable(baseEnv, "WAITRON_NODE_ID");
  if (!nodeId || (override && override !== nodeId)) return "unavailable";
  if (await replacedOrHandedOver(stateDir, nodeId)) return "remove_other_boxes";
  if (await changeUnfinished(stateDir)) return "reset_pending";
  return readRecoveryDatabase(roots, async (db) =>
    readRecoveryDatabase(
      roots,
      async (handle) => {
        const node = handle as NodeDatabase;
        if (await notServingPrimary(node, nodeId)) return "remove_other_boxes";
        return selfResetStatus(
          { stateDir, environment: "preproduction", isReadOnly: () => false },
          db,
          node,
          nodeId,
          false,
        );
      },
      NODE_FILE,
    ),
  );
}

export const resetName = (locale: SupportedLocale) =>
  RESET_BOX[locale === "ca-ES-valencia" ? "va" : (locale.slice(0, 2) as keyof typeof RESET_BOX)][
    "servers.self_reset"
  ];

const RESET_STYLE = `
setup-recovery-reset { display: block; }
setup-recovery-reset p { margin: 0 0 var(--wt-space-3); }
setup-recovery-reset wt-input {
margin-block-start: var(--wt-space-4);
}
setup-recovery-reset wt-button + wt-button { margin-inline-start: var(--wt-space-1); }
`;

/** The page's question, which `apps/setup/src/screens/recovery-reset.ts` draws. */
export function renderRecoveryReset(locale: SupportedLocale, entry: string): ChoiceDrawn {
  const back = address(locale);
  const form = `<setup-recovery-reset lang="${locale}" back="${back}"></setup-recovery-reset>
<noscript><a class="box-button secondary" href="${back}">${escapeHtml(START_FAILURE_FRAME_WORDS[locale].back)}</a></noscript>
<script type="module" src="/recovery-ui/${entry}"></script>`;
  return { form, style: RESET_STYLE };
}

/** None where the read fails: a database from before the mode was saved has no column for it, and
 * its box must still be able to reset. */
function savedMode(roots: FailedStartDeps["roots"]) {
  return readRecoveryDatabase(roots, readPracticeMode).catch(() => null);
}

export function mountRecoveryReset(app: Hono, deps: FailedStartDeps, log?: Logger) {
  app.post("/recovery-api/reset", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!isSecure(c) || !c.req.header("Origin") || !sentFromThisOrigin(c))
      return c.json({ reason: "origin" }, 403);
    const form = new URLSearchParams(await formBody(c).catch(() => ""));
    if (form.size !== 1 || form.get("confirmation") !== "reset")
      return c.json({ reason: "confirmation" }, 400);
    const { stateDir, venueDir } = deps.roots;
    const hold = await lockVenueDatabase(venueDir).catch(() => null);
    if (!hold) return c.json({ reason: "unavailable" }, 409);
    try {
      const reason = await recoveryResetStatus(deps).catch(() => "unavailable");
      if (reason !== "available") return c.json({ reason }, 409);
      await stageSelfReset(
        c,
        {
          stateDir,
          restart: deps.onFinished,
          devMode: isDevMode(deps.baseEnv),
          demo:
            readVariable(deps.baseEnv, "WAITRON_ONBOARDING_INTENT") === "demo" ||
            (await savedMode(deps.roots)) === "demo",
        },
        (stage) =>
          withRecoveryLock(stateDir, async () => {
            const current = await readRecoveryState(stateDir);
            if (!canChangeFailedStart(current)) throw new AppError("setup.not_ready", {});
            await stage();
            await writeRecoveryState(stateDir, cleared(current));
          }),
        log,
      );
      return c.json({ ok: true }, 202);
    } catch {
      return c.json({ reason: "notFinished" }, 500);
    } finally {
      hold.release();
    }
  });
  const root = readVariable(deps.baseEnv, "WAITRON_SETUP_APP_DIR");
  const entry = mountSetup(app, "/recovery-ui", root, log);
  return async () =>
    entry && (await recoveryResetStatus(deps).catch(() => null)) === "available"
      ? entry
      : undefined;
}
