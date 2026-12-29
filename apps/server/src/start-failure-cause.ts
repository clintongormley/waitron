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
import { sellsElsewhere, type StartFailureBox } from "./start-failure-box.js";

const wordsIn = (locale: SupportedLocale) => {
  const { title: kept, action: keptLine } = OPERATOR_WORDS["setup.start_again_kept"]![locale];
  const { heading, reportSent } = RECOVERY_PAGE_WORDS[locale];
  return { ...START_FAILURE_CAUSE_WORDS[locale], heading, reportSent, kept, keptLine };
};
type Word = keyof ReturnType<typeof wordsIn>;

interface Layout {
  title: Word;
  line?: Word;
  /** Drawn as the page's red line. */
  red?: Word;
  /** Says that this box cannot be used, unless a way out of it stands below. */
  unusable?: true;
  retry?: true;
  /** How to open the restaurant on another box: only by switching to a spare, or by any way. */
  other?: "spare" | "steps";
  /** The main box may have stopped for good, so a spare never says that it can keep working. */
  takingOver?: true;
}
type Cause = Layout | ((state: RecoveryState, box?: DeploymentEnvironment) => Layout);

const UNKNOWN: Layout = { title: "heading", retry: true, other: "spare" };
const DATA: Layout = { title: "dataClosed", retry: true, other: "spare" };
const SETTINGS: Layout = { title: "heading", red: "settingsFault", retry: true, other: "spare" };
const VERSION: Layout = { title: "version", unusable: true, other: "steps" };
const UPDATE: Layout = { title: "version", line: "dataStill", other: "spare" };
const RECOVERY: Layout = { title: "recovery", unusable: true, other: "steps" };
const MOVE: Layout = { title: "move", unusable: true, other: "steps", takingOver: true };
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
  "node.emergency_copy_unactivated": {
    title: "heading",
    line: "emergencyCopy",
    unusable: true,
    takingOver: true,
  },
  "storage.disk_full": { title: "diskFull", unusable: true, other: "steps" },
  "reset.space": { title: "diskFull", retry: true },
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
      ? { title: "invoices", retry: true, other: "spare" }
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
  "handover.placement_failed": { title: "move", retry: true, takingOver: true },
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

export function setupAfterFailure(state: RecoveryState): boolean {
  const cause = layoutOf(state);
  return cause === DATA || cause === SETTINGS;
}

export function alteredProtection(state: RecoveryState) {
  return (
    state.lastErrorCode === "append_only.triggers_changed" &&
    !!state.refusedTriggers?.altered.length
  );
}

export const failedUpdate = (state: RecoveryState) => layoutOf(state) === UPDATE;

export function backupOffered(state: RecoveryState) {
  const layout = layoutOf(state);
  if (alteredProtection(state)) return true;
  if (state.lastErrorCode === "append_only.triggers_changed")
    return !!state.triedAgain && !!state.refusedTriggers?.missing.length;
  if (state.refused) return false;
  return layout === VERSION || layout === UPDATE || (layout === UNKNOWN && !!state.triedAgain);
}

export const isStuck = (state: RecoveryState) => state.lastErrorCode === HOLDER_STALLED;

/** One way to open the restaurant on another box; `join` is the name `{join}` stands for. */
export type OtherBoxWay = { title: string; line?: string; steps: string[]; join: string };

function otherBoxWays(
  { other, takingOver }: Layout,
  { is, practice }: StartFailureBox,
  words: ReturnType<typeof wordsIn>,
  wayOut: boolean,
): OtherBoxWay[] {
  if (!other) return [];
  const { join, shutDown, scanSpare, openSetup, chooseJoin, scanOther, salesLost: line } = words;
  const spare = { steps: [shutDown, scanSpare], join };
  const another = { line, steps: [shutDown, openSetup, chooseJoin], join };
  const steps = other === "steps" && !wayOut && !practice;
  if (is === "paired") return [{ title: words.switchToSpare, ...spare }];
  if (is === "unknown")
    return [
      { title: words.ifOther, steps: [shutDown, scanOther], join },
      ...(steps ? [{ title: words.ifNoOther, ...another }] : []),
    ];
  const only = is === "main" || (takingOver && (is === "spare" || is === "moving"));
  return only && steps ? [{ title: words.recoverElsewhere, ...another }] : [];
}

/** Stands for the report's sentence in a line that the page may still be given. */
export const REPORT_TO_COME = "{report}";

/** `sent`: Waitron has this failure's report; undefined where it never will. `wayOut`: a way out of this box stands below.
 *  `box`: what this box is set up for. `place`: which of the restaurant's boxes this one is. */
export function startFailureText(
  state: RecoveryState,
  locale: SupportedLocale,
  given: {
    sent: boolean | undefined;
    wayOut: boolean;
    box?: DeploymentEnvironment | undefined;
    place?: StartFailureBox | undefined;
  },
): { title: string; red?: string; lines: string[]; retry: boolean; ways: OtherBoxWay[] } {
  const layout = layoutOf(state, given.box);
  const { title, line, red, unusable } = layout;
  const { place } = given;
  // Such a box shows no Open setup, so this is its only way on.
  const barred = title === "wrongData" && sellsElsewhere(place);
  const retry = layout.retry ?? barred;
  const heading = barred && place?.is !== "moving" ? "notMain" : title;
  const words = wordsIn(locale);
  const own = line ? [words[line]] : [];
  const sent = given.sent === undefined ? [] : [given.sent ? words.reportSent : REPORT_TO_COME];
  const stop = unusable && !given.wayOut ? [words.unusable] : [];
  let lines = retry ? [...own, ...sent] : [...sent, ...own, ...stop];
  if (stop.length > 0 && !line) lines = [[...stop, ...sent].join(" ")];
  if (place?.is === "replaced") lines.unshift(words.sellsElsewhere);
  if (place?.is === "spare" && !layout.takingOver) lines.unshift(words.isSpare);
  const ways = place ? otherBoxWays(layout, place, words, given.wayOut) : [];
  return { title: words[heading], ...(red && { red: words[red] }), lines, retry, ways };
}
