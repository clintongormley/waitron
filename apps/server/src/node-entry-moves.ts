import { AppError, isAppError } from "@waitron/shared";
import { errnoOf } from "./errno.js";
import type { EntryDeps } from "./node-entry-deps.js";
import { resumeEnvironmentRecovery } from "./recovery-environment.js";
import "./errors.js";

/** Finishes a move of the box's files that an earlier start did not, before a database is opened. */
export async function resumeBoxMove(
  deps: EntryDeps,
): Promise<{ deps: EntryDeps; environmentMoveError: AppError | undefined }> {
  let environmentMoveError: AppError | undefined;
  try {
    const resumed = await resumeEnvironmentRecovery(deps);
    if (resumed !== null)
      deps = {
        ...deps,
        ...resumed,
        baseEnv: {
          ...deps.baseEnv,
          WAITRON_STATE_DIR: resumed.stateDir,
          WAITRON_VENUE_DIR: resumed.venueDir,
        },
      };
  } catch (error) {
    environmentMoveError = new AppError(
      "setup.environment_move_unfinished",
      {},
      {
        reason: isAppError(error) ? error.code : (errnoOf(error) ?? "move_failed"),
      },
    );
  }
  return { deps, environmentMoveError };
}
