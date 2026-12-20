import { isDevMode } from "./config.js";
import { mountSetup } from "./start-clock-waiting.js";
import type { Hono } from "hono";
import { join } from "node:path";
import { deploymentEnvironmentFor, lockVenueDatabase, type NodeDatabase } from "@waitron/db";
import { readHandoverRestriction, readNodeModeRow } from "@waitron/node-db";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import { AppError, readVariable } from "@waitron/shared";
import {
  NODE_FILE,
  ENVIRONMENT_RECOVERY_MOVE_FILE,
  RESET_REQUEST_FILE,
  PENDING_ADOPTION_FILE,
  REPLACED_RESET_FILE,
} from "@waitron/store";
import { readBoxFilesStrictly } from "./box-env.js";
import { fileExists } from "./box-tls-install.js";
import { isSecure } from "./encrypted-connection.js";
import type { Logger } from "./logger.js";
import { sentFromThisOrigin } from "./own-page.js";
import { canChangeFailedStart, type FailedStartDeps } from "./recovery-bookings.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { withRecoveryLock } from "./recovery-lock.js";
import { formBody } from "./recovery-start-again.js";
import { cleared, readRecoveryState, writeRecoveryState } from "./recovery-state.js";
import { selfResetStatus, stageSelfReset } from "./self-reset.js";
import { hasRelinquishmentMark, hasReplacementMark } from "./stop-mark.js";
import { freeBytes } from "./free-bytes.js";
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
  if ((await hasReplacementMark(stateDir)) || (await hasRelinquishmentMark(stateDir, nodeId)))
    return "remove_other_boxes";
  for (const name of [
    ENVIRONMENT_RECOVERY_MOVE_FILE,
    RESET_REQUEST_FILE,
    PENDING_ADOPTION_FILE,
    REPLACED_RESET_FILE,
  ]) {
    if (await fileExists(join(stateDir, name))) return "reset_pending";
  }
  if ((await readRestoreFlowPhase(stateDir)) !== null) return "reset_pending";
  return readRecoveryDatabase(roots, async (db) =>
    readRecoveryDatabase(
      roots,
      async (handle) => {
        const node = handle as NodeDatabase;
        const role = await readNodeModeRow(node, nodeId);
        if (
          role?.mode !== "primary" ||
          role.singletonRole !== "primary" ||
          (await readHandoverRestriction(node, nodeId)) !== null
        )
          return "remove_other_boxes";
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
          demo: readVariable(deps.baseEnv, "WAITRON_ONBOARDING_INTENT") === "demo",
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
