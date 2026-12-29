import { RECOVERY_BACKUP_WORDS } from "./i18n/recovery-backup.js";
import type { Hono } from "hono";
import { join } from "node:path";
import { AppError, readVariable } from "@waitron/shared";
import {
  lockVenueDatabase,
  openVenueDatabase,
  readSettings,
  saveSettings,
  withTransaction,
  type NodeDatabase,
} from "@waitron/db";
import { readNodeMode } from "@waitron/node-db";
import { loadBoxEnv } from "./box-env.js";
import { VENUE_FILE, NODE_FILE } from "@waitron/store";
import { MODULES_SETTINGS } from "./modules.js";
import { readRecoveryDatabase } from "./recovery-environment.js";
import { readRestoreAdminVerifiers } from "./restore-request.js";
import {
  cleared,
  readRecoveryState,
  type RecoveryState,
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
import { BOOKINGS_RECOVERY_WORDS } from "./i18n/recovery-actions.js";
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
export async function bookingsOffered(deps: FailedStartDeps): Promise<boolean> {
  const state = await readRecoveryState(deps.roots.stateDir);
  if (!canChangeFailedStart(state)) return false;
  const nodeId = readVariable(
    await loadBoxEnv(deps.baseEnv, deps.roots.stateDir),
    "WAITRON_NODE_ID",
  );
  if (!nodeId) return false;
  const role = await readRecoveryDatabase(
    deps.roots,
    (db) => readNodeMode(db as NodeDatabase, nodeId),
    NODE_FILE,
  );
  return (
    role.mode === "primary" &&
    role.singletonRole === "primary" &&
    (await readRecoveryDatabase(
      deps.roots,
      async (db) => (await readSettings(db, MODULES_SETTINGS)).doc.modules.bookings !== false,
    ))
  );
}
export async function renderBookingsRecovery(
  view: AdministratorView,
  offered: () => Promise<boolean>,
  backupSaved = false,
): Promise<ChoiceDrawn> {
  const text = BOOKINGS_RECOVERY_WORDS[view.locale];
  if (view.stopped || !(await offered())) return choiceClosed(view, text);
  const form = renderEnvironmentSection({
    ...view,
    path: "/recovery-api/bookings/off",
    passwordId: "bookings-password",
    text,
    secureDetail: backupSaved
      ? [RECOVERY_BACKUP_WORDS[view.locale].laterSales, text.secureDetail]
      : text.secureDetail,
    variant: "secondary",
  });
  return { form };
}
export function mountBookingsRecovery(
  app: Hono,
  deps: FailedStartDeps,
  render: (view: AdministratorView) => Promise<string>,
  log?: Logger,
): void {
  mountAdministratorChoice(
    app,
    {
      path: "/recovery-api/bookings/off",
      stateDir: deps.roots.stateDir,
      throttleId: "3e394bdd-919e-4d65-a2f7-a89036d80691",
      eventPrefix: "recovery.bookings",
      onFinished: deps.onFinished,
      choose: async (authorize) => {
        const hold = await lockVenueDatabase(deps.roots.venueDir);
        try {
          if ((await deps.elsewhere?.()) || !(await bookingsOffered(deps).catch(() => false)))
            throw new AppError("setup.not_ready", {});
          await authorize(await readRestoreAdminVerifiers(join(deps.roots.venueDir, VENUE_FILE)));
          const opened = await openVenueDatabase(deps.roots.venueDir);
          try {
            await withTransaction(opened.venue, async (tx) => {
              const { doc, revision } = await readSettings(tx, MODULES_SETTINGS);
              await saveSettings(tx, MODULES_SETTINGS, {
                doc: { modules: { ...doc.modules, bookings: false } },
                expectedRevision: revision,
                personId: null,
              });
            });
          } finally {
            await opened.close();
          }
          await updateRecoveryState(
            { read: readRecoveryState, write: writeRecoveryState, lock: withRecoveryLock },
            deps.roots.stateDir,
            cleared,
          );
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
