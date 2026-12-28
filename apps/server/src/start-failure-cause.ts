import type { ErrorCode, SupportedLocale } from "@waitron/shared";
import type { DeploymentEnvironment } from "./config.js";
import "./errors.js";
import {
  BOOT_INCOMPLETE,
  HOLDER_STALLED,
  OPERATOR_WORDS,
  RECOVERY_PAGE_WORDS,
} from "./i18n/recovery-page.js";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import type { RecoveryState } from "./recovery-state.js";

const wordsIn = (locale: SupportedLocale) => {
  const { title: kept, action: keptLine } = OPERATOR_WORDS["setup.start_again_kept"]![locale];
  const { heading, reportSent } = RECOVERY_PAGE_WORDS[locale];
  return { ...START_FAILURE_CAUSE_WORDS[locale], heading, reportSent, kept, keptLine };
};
type Word = keyof ReturnType<typeof wordsIn>;

interface Layout {
  title: Word;
  line?: Word;
  /** Says that this box cannot be used, unless a way out of it stands below. */
  unusable?: true;
  retry?: true;
  /** How to open the restaurant on another box: only by switching to a spare, or by any way.
   *  Not drawn yet. */
  other?: "spare" | "steps";
}
type Cause = Layout | ((state: RecoveryState, box?: DeploymentEnvironment) => Layout);

const UNKNOWN: Layout = { title: "heading", retry: true, other: "spare" };
const DATA: Layout = { title: "dataClosed", retry: true, other: "spare" };
const SETTINGS: Layout = { title: "settingsClosed", retry: true, other: "spare" };
const VERSION: Layout = { title: "version", unusable: true, other: "steps" };
const UPDATE: Layout = { title: "version", line: "dataStill", other: "spare" };
const RECOVERY: Layout = { title: "recovery", unusable: true, other: "steps" };
const MOVE: Layout = { title: "move", unusable: true, other: "steps" };
const AGAIN: Layout = { title: "again", retry: true };

/** What the page shows for each recorded code; any other code is `UNKNOWN`. */
export const START_FAILURE_CAUSES: Partial<
  Record<
    | ErrorCode
    | "reset.space"
    | "reset.archive_failed"
    | typeof BOOT_INCOMPLETE
    | typeof HOLDER_STALLED,
    Cause
  >
> = {
  [BOOT_INCOMPLETE]: UNKNOWN,
  "sif.allocation_invalid": UNKNOWN,
  [HOLDER_STALLED]: { title: "heading", line: "stuck", retry: true },
  "node.emergency_copy_unactivated": { title: "heading", line: "emergencyCopy", unusable: true },
  "storage.disk_full": { title: "diskFull", unusable: true, other: "steps" },
  "reset.space": { title: "diskFull", unusable: true },
  "provisioning.database_unreachable": DATA,
  "server.config_missing": SETTINGS,
  "server.config_invalid": SETTINGS,
  "node.state_missing": SETTINGS,
  "node.membership_missing": SETTINGS,
  "restore.membership_invalid": SETTINGS,
  "provisioning.database_ahead": VERSION,
  "provisioning.schema_mismatch": VERSION,
  "migrations.set_missing": VERSION,
  "sif.producer_unset": VERSION,
  "sif.producer_invalid": VERSION,
  "sif.producer_changed": VERSION,
  "software_producer.invalid": VERSION,
  "server.unreleased_build": VERSION,
  "migrations.apply_failed": UPDATE,
  "migrations.incomplete": UPDATE,
  // A start puts back protections that are missing, but not ones that were altered.
  "append_only.triggers_changed": ({ refusedTriggers: names }) =>
    names?.missing.length && !names.altered.length
      ? { title: "invoices", retry: true }
      : { title: "invoices", unusable: true, other: "steps" },
  "deployment.environment_mismatch": (_state, box) => ({
    title: "wrongData",
    ...(box && { line: box === "production" ? "practiceData" : "realData" }),
  }),
  "setup.start_again_files_found": { title: "again", line: "mayBelong" },
  "setup.start_again_kept": { title: "kept", line: "keptLine" },
  "restore.placement_failed": { title: "recovery", retry: true },
  "restore.flow_unreadable": RECOVERY,
  "restore.manifest_invalid": RECOVERY,
  "restore.archive_resource_limit": RECOVERY,
  "restore.database_set_aside": RECOVERY,
  "handover.placement_failed": { title: "move", retry: true },
  "handover.placement_no_room": MOVE,
  "handover.accepted_copy_missing": MOVE,
  "handover.copy_mismatch": MOVE,
  "handover.preparation_state_unusable": MOVE,
  "setup.environment_move_unfinished": AGAIN,
  "setup.start_again_move_unfinished": AGAIN,
  "setup.start_again_incomplete": AGAIN,
  "go_live.swap_unfinished": { title: "swap", retry: true },
  "reset.archive_failed": { title: "notReset", retry: true },
};

/** `Object.hasOwn`: the code comes from a file on the box, and `toString` would otherwise find an
 *  inherited function. */
function layoutOf(state: RecoveryState, box?: DeploymentEnvironment): Layout {
  const code = state.lastErrorCode;
  if (code === null || !Object.hasOwn(START_FAILURE_CAUSES, code)) return UNKNOWN;
  const cause = START_FAILURE_CAUSES[code as keyof typeof START_FAILURE_CAUSES]!;
  return typeof cause === "function" ? cause(state, box) : cause;
}

/** Whether the page names no cause, so that a start without bookings may help. */
export const causeUnknown = (state: RecoveryState) => layoutOf(state) === UNKNOWN;

/** `sent`: Waitron has this failure's report. `wayOut`: a way out of this box stands below.
 *  `box`: what this box is set up for. */
export function startFailureText(
  state: RecoveryState,
  locale: SupportedLocale,
  given: { sent: boolean; wayOut: boolean; box?: DeploymentEnvironment | undefined },
): { title: string; lines: string[]; retry: boolean } {
  const { title, line, unusable, retry = false } = layoutOf(state, given.box);
  const words = wordsIn(locale);
  const own = line ? [words[line]] : [];
  const sent = given.sent ? [words.reportSent] : [];
  const stop = unusable && !given.wayOut ? [words.unusable] : [];
  let lines = retry ? [...own, ...sent] : [...sent, ...own, ...stop];
  if (stop.length > 0 && !line) lines = [[...stop, ...sent].join(" ")];
  return { title: words[title], lines, retry };
}
