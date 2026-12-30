import { discardRestoreSetAside } from "./restore-file-placement.js";
import { RESTORE_DISCARD_WORDS } from "./i18n/recovery-actions.js";
import { START_FAILURE_FRAME_WORDS } from "./i18n/start-failure-page.js";
import type { Hono } from "hono";
import { AppError } from "@waitron/shared";
import { lockVenueDatabase } from "@waitron/db";
import { readRestoreFlowPhase } from "@waitron/provisioning";
import {
  CLOUD_RECOVERY_FILE,
  SCRATCH_DIR,
  SETUP_OPERATION_FILE,
  TRADING_ENV_FILE,
} from "@waitron/store";
import { lstat, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { RECOVERY_FILES } from "./state-secrets.js";
import { OPTIONAL_BACKUP_STATE } from "./backup-optional-state.js";
import { PREVIOUS_SECRET_SUFFIX, STAGED_SECRET_SUFFIX } from "./restore-secrets.js";
import { recoverySignInFields, SIGN_IN_STYLE } from "./recovery-sign-in.js";
import { clearRestorePlacement, restorePreviousIdentity } from "./restore-request.js";
import { hasStagedNodeKey, matchesStagedNodeKey } from "./restore-request.js";
import { endRestoreFlow, restoreAdminVerifiers } from "./restore-flow.js";
import { removeFileDurable, syncFolderHolding, stagedPath } from "./fs-atomic.js";
import {
  cleared,
  readRecoveryState,
  updateRecoveryState,
  writeRecoveryState,
} from "./recovery-state.js";
import { withRecoveryLock } from "./recovery-lock.js";
import {
  choiceClosed,
  mountAdministratorChoice,
  renderEnvironmentSection,
  type AdministratorView,
  type ChoiceDrawn,
} from "./recovery-administrator.js";
import "./errors.js";

export interface RestoreRecoveryDeps {
  roots: { stateDir: string; venueDir: string };
  onFinished: () => Promise<void>;
}

/** Whether a waiting recovery can be discarded, before or after it began to copy. */
export type DiscardOffer = "before" | "after" | undefined;
export async function discardOffered(
  { roots }: RestoreRecoveryDeps,
  log?: Logger,
): Promise<DiscardOffer> {
  if ((await restoreAdminVerifiers(roots.stateDir, log)) === null) return undefined;
  return (await readRestoreFlowPhase(roots.stateDir)) === "staged" ? "before" : "after";
}

export async function renderRestoreDiscard(
  view: AdministratorView,
  offered: () => Promise<DiscardOffer>,
  stateDir: string,
): Promise<ChoiceDrawn> {
  const text = RESTORE_DISCARD_WORDS[view.locale];
  const { dataKept } = START_FAILURE_FRAME_WORDS[view.locale];
  const offer = view.stopped ? undefined : await offered();
  if (!(view.secure && offer)) return choiceClosed(view, text);
  const query = (await hasStagedNodeKey(stateDir)) ? "discard" : undefined;
  const form = renderEnvironmentSection({
    fields: (error) => recoverySignInFields(view, query, { backupPassword: text.password }, error),
    ...view,
    path: "/recovery-api/restore/discard",
    variant: "danger",
    text: { ...text, detail: offer === "before" ? dataKept : text.after },
    focusStop: true,
  });
  return { form, style: SIGN_IN_STYLE };
}

async function discard(deps: RestoreRecoveryDeps): Promise<void> {
  const { stateDir } = deps.roots;
  const phase = await readRestoreFlowPhase(stateDir);
  if (phase === null) throw new AppError("setup.not_ready", {});
  if (phase !== "staged") {
    await clearRestorePlacement(deps.roots);
    await discardRestoreSetAside(deps.roots.venueDir);
  } else {
    const identity = join(stateDir, TRADING_ENV_FILE);
    if (
      await lstat(identity).then(
        () => false,
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return true;
          throw error;
        },
      )
    ) {
      await restorePreviousIdentity(stateDir);
    }
  }
  const names = new Set([
    ...RECOVERY_FILES,
    ...OPTIONAL_BACKUP_STATE,
    ...ALL_MODULES.flatMap(
      (module) =>
        module.backup?.verification?.entries
          .filter((entry) => entry.name.startsWith("secrets/"))
          .map((entry) => entry.name.slice("secrets/".length)) ?? [],
    ),
  ]);
  for (const name of names) {
    const path = join(stateDir, name);
    if (phase !== "staged" && !name.startsWith("tls/")) await removeFileDurable(path);
    for (const suffix of [
      STAGED_SECRET_SUFFIX,
      stagedPath(STAGED_SECRET_SUFFIX),
      PREVIOUS_SECRET_SUFFIX,
    ])
      await removeFileDurable(`${path}${suffix}`);
  }
  await removeFileDurable(join(stateDir, SETUP_OPERATION_FILE));
  await removeFileDurable(join(stateDir, CLOUD_RECOVERY_FILE));
  await rm(join(stateDir, SCRATCH_DIR), { recursive: true, force: true });
  await syncFolderHolding(join(stateDir, SCRATCH_DIR));
  await endRestoreFlow(stateDir);
  await updateRecoveryState(
    { read: readRecoveryState, write: writeRecoveryState, lock: withRecoveryLock },
    stateDir,
    cleared,
  );
}

export function mountRestoreDiscard(
  app: Hono,
  deps: RestoreRecoveryDeps,
  render: (view: AdministratorView) => Promise<string>,
  log?: Logger,
): void {
  mountAdministratorChoice(
    app,
    {
      path: "/recovery-api/restore/discard",
      stateDir: deps.roots.stateDir,
      stagedKey: (key) => matchesStagedNodeKey(deps.roots.stateDir, key),
      throttleId: "2272eac2-2e3b-4472-a7a9-f01f0ba802ed",
      onFinished: deps.onFinished,
      eventPrefix: "recovery.restore_discard",
      choose: async (authorize) => {
        const hold = await lockVenueDatabase(deps.roots.venueDir);
        try {
          const hashes = await restoreAdminVerifiers(deps.roots.stateDir, log);
          if (hashes === null) throw new AppError("setup.not_ready", {});
          await authorize(hashes);
          await discard(deps);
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
