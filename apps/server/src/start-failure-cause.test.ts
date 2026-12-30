import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import "./errors.js";
import { FRESH, type RecoveryState } from "./recovery-state.js";
import { OPERATOR_WORDS, RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { recoveryApp, type RecoveryDeps } from "./recovery-surface.js";
import { START_FAILURE_CAUSES, waitsForAnotherVersion } from "./start-failure-cause.js";
import { NO_SECRETS } from "./testing/no-secrets.js";
import { reportAndPage, waitingRecovery } from "./testing/start-failure-report.js";

/** Title and lines, then whether Try again stands below. */
type Shown = [text: string[], retry: boolean];

const UNUSABLE = "This box cannot be used.";
const UNKNOWN: Shown = [["Waitron did not start"], true];
const DISK: Shown = [["The box's disk is full", UNUSABLE], false];
const SETTINGS: Shown = [[...UNKNOWN[0], "This box's settings are damaged or missing."], true];
const VERSION: Shown = [
  [
    "This version of Waitron does not work on this box",
    "The restaurant's data is still on this box.",
  ],
  false,
];
const INSTALL: Shown = [["Waitron is not installed correctly on this box", UNUSABLE], false];
const INVOICES: Shown = [
  ["Waitron stopped to protect this restaurant's invoices", UNUSABLE],
  false,
];
const RECOVERY = "Recovering from backup did not finish";
const RECOVERY_LOST: Shown = [[RECOVERY, UNUSABLE], false];
const MOVE = "Moving the restaurant to this box did not finish";
const MOVE_LOST: Shown = [[MOVE, UNUSABLE], false];
const AGAIN: Shown = [["Setting up this box again did not finish"], true];

const EXPECTED: Record<string, Shown> = {
  "server.boot_incomplete": UNKNOWN,
  "sif.allocation_invalid": UNKNOWN,
  "provisioning.database_holder_stalled": [
    [...UNKNOWN[0], "Part of Waitron is stuck. Turning the box off and on again frees it."],
    true,
  ],
  "node.emergency_copy_unactivated": [
    [...UNKNOWN[0], "The emergency copy on this box has not been activated yet.", UNUSABLE],
    false,
  ],
  "storage.disk_full": DISK,
  "reset.space": [[DISK[0][0]!], true],
  "provisioning.database_unreachable": [["Waitron cannot open this restaurant's data"], true],
  "server.config_missing": SETTINGS,
  "server.config_invalid": SETTINGS,
  "node.state_missing": SETTINGS,
  "node.membership_missing": SETTINGS,
  "restore.membership_invalid": SETTINGS,
  "provisioning.database_ahead": VERSION,
  "provisioning.schema_mismatch": VERSION,
  "migrations.set_missing": VERSION,
  "sif.producer_unset": INSTALL,
  "sif.producer_invalid": INSTALL,
  "sif.producer_changed": INSTALL,
  "software_producer.invalid": INSTALL,
  "server.unreleased_build": INSTALL,
  "migrations.apply_failed": VERSION,
  "migrations.incomplete": VERSION,
  "append_only.triggers_changed": INVOICES,
  "deployment.environment_mismatch": [["This box cannot use this restaurant's data"], false],
  "setup.start_again_files_found": [
    [...AGAIN[0], "There is data on this box that may belong to a restaurant."],
    false,
  ],
  "setup.start_again_kept": [
    [
      "Start again did not finish, and everything on this box was kept.",
      "Nothing was moved. This page stays until Waitron is reinstalled on this box. If Waitron is reinstalled, everything on this box is lost, the kept files included.",
    ],
    false,
  ],
  "restore.placement_failed": [[RECOVERY], true],
  "restore.flow_unreadable": RECOVERY_LOST,
  "restore.manifest_invalid": RECOVERY_LOST,
  "restore.archive_resource_limit": RECOVERY_LOST,
  "restore.database_set_aside": RECOVERY_LOST,
  "handover.placement_failed": [[MOVE], true],
  "handover.placement_no_room": MOVE_LOST,
  "handover.accepted_copy_missing": MOVE_LOST,
  "handover.copy_mismatch": MOVE_LOST,
  "handover.preparation_state_unusable": MOVE_LOST,
  "setup.environment_move_unfinished": AGAIN,
  "setup.start_again_move_unfinished": AGAIN,
  "setup.start_again_incomplete": AGAIN,
  "go_live.swap_unfinished": [["The change between Preparation and Live did not finish"], true],
  "reset.archive_failed": [["This box has not been reset"], true],
};

const wordsIn = (locale: "en-GB" | "es-ES") => [
  ...Object.values(START_FAILURE_CAUSE_WORDS[locale]),
  ...Object.values(OPERATOR_WORDS["setup.start_again_kept"]![locale]),
  RECOVERY_PAGE_WORDS[locale].heading,
];
const spanish = (line: string) => wordsIn("es-ES")[wordsIn("en-GB").indexOf(line)];

async function shown(change: Partial<RecoveryState>, deps: Partial<RecoveryDeps> = {}) {
  const app = recoveryApp({
    state: { ...FRESH, level: "recovery", failures: 3, ...change },
    logDir: "/nonexistent",
    knownSecrets: NO_SECRETS,
    onRetry: async () => {},
    ...deps,
  });
  const read = async (language: string) => {
    const html = (await reportAndPage(app, language)).page.body.replaceAll("&#39;", "'");
    const texts = (pattern: RegExp) => [...html.matchAll(pattern)].map((match) => match[1]!);
    const [title] = texts(/<h1>(.*?)<\/h1>/g);
    expect(texts(/<title>(.*?)<\/title>/g)).toEqual([title]);
    const forms = texts(/<form[^>]* action="\/recovery-api\/([^"?]*)/g);
    const [button = null] = texts(/<button type="submit">(.*?)<\/button>/g);
    return {
      text: [title, ...texts(/<p[^>]*>(?:<svg.*?<span>)?(.*?)(?:<\/span>)?<\/p>/g)],
      button,
      forms,
      rows: texts(/<strong>(.*?)</g),
    };
  };
  return { en: await read("en-GB"), es: await read("es-ES") };
}

const expected = ([text, retry]: Shown) => {
  const below = { forms: retry ? ["retry"] : [], rows: [] };
  return {
    en: { text, button: retry ? "Try again" : null, ...below },
    es: { text: text.map(spanish), button: retry ? "Reintentar" : null, ...below },
  };
};

it("has an expected page for every cause in the table", () => {
  expect(Object.keys(START_FAILURE_CAUSES).sort()).toEqual(Object.keys(EXPECTED).sort());
});

it.each(Object.entries(EXPECTED))("shows its own page for %s", async (lastErrorCode, page) => {
  expect(await shown({ lastErrorCode })).toEqual(expected(page));
});

it.each([null, "some.code.invented.later", "toString", "constructor", "__proto__"])(
  "names no cause for %s",
  async (lastErrorCode) => {
    expect(await shown({ lastErrorCode })).toEqual(expected(UNKNOWN));
  },
);

it.each([
  [{ missing: ["a"], altered: [] }, true],
  [{ missing: ["a"], altered: ["b"] }, false],
  [{ missing: [], altered: ["b"] }, false],
  [{ missing: [], altered: [] }, false],
])("offers Try again for protections %j: %s", async (refusedTriggers, retry) => {
  const lastErrorCode = "append_only.triggers_changed";
  const page: Shown = retry ? [[INVOICES[0][0]!], true] : INVOICES;
  const stopped = { lastErrorCode, refused: true as const, refusedTriggers };
  expect(await shown(stopped)).toEqual(expected(page));
});

it.each([
  ["production", "The data is from practice, and this box is set up for real sales."],
  ["", "The data is from real sales, and this box is set up for practice."],
])("says which data does not belong on a box set to '%s'", async (WAITRON_ENV, line) => {
  const roots = { stateDir: "/nonexistent/state", venueDir: "/nonexistent/venue" };
  const environment = { roots, baseEnv: { WAITRON_ENV }, onFinished: async () => {} };
  const page = await shown({ lastErrorCode: "deployment.environment_mismatch" }, { environment });
  expect([page.en.text[1], page.es.text[1]]).toEqual([line, spanish(line)]);
  expect([page.en.button, page.es.button]).toEqual([null, null]);
});

it.each(["storage.disk_full", "restore.manifest_invalid"])(
  "does not call the box unusable for %s where Discard stands",
  async (lastErrorCode) => {
    await using dir = await mkdtempDisposable(join(tmpdir(), "wt-discard-"));
    const restore = await waitingRecovery(dir.path);
    const { en, es } = await shown({ lastErrorCode }, { restore });
    expect(en.rows).toEqual(["Discard this recovery"]);
    const title = EXPECTED[lastErrorCode]![0][0]!;
    expect([en.text, es.text]).toEqual([[title], [spanish(title)]]);
  },
);

const SENT = "A report has been sent to Waitron.";
it.each([
  [null, [...UNKNOWN[0], SENT]],
  ["storage.disk_full", [DISK[0][0], `${UNUSABLE} ${SENT}`]],
  ["migrations.incomplete", [VERSION[0][0], SENT, VERSION[0][1]]],
  ["sif.producer_changed", [INSTALL[0][0], `${UNUSABLE} ${SENT}`]],
  [
    "provisioning.database_holder_stalled",
    [...EXPECTED["provisioning.database_holder_stalled"]![0], SENT],
  ],
  [
    "node.emergency_copy_unactivated",
    [UNKNOWN[0][0], SENT, ...EXPECTED["node.emergency_copy_unactivated"]![0].slice(1)],
  ],
])("puts the report's line where %s has it", async (lastErrorCode, text) => {
  const reports = { acceptedFor: async () => true };
  expect((await shown({ lastErrorCode }, { reports })).en.text).toEqual(text);
});

it("waits for another version only for a cause that a start of the running one cannot cure", () => {
  vi.stubGlobal("__WAITRON_RELEASE_VERSION__", { version: "1.2.2" });
  onTestFinished(() => void vi.unstubAllGlobals());
  const waiting = (version?: string) =>
    Object.keys(START_FAILURE_CAUSES).filter((lastErrorCode) =>
      waitsForAnotherVersion({ ...FRESH, lastErrorCode, ...(version && { version }) }),
    );
  expect(waiting("1.2.2").sort()).toEqual([
    "migrations.incomplete",
    "migrations.set_missing",
    "provisioning.database_ahead",
    "provisioning.schema_mismatch",
    "server.unreleased_build",
    "sif.producer_changed",
    "sif.producer_invalid",
    "sif.producer_unset",
    "software_producer.invalid",
  ]);
  expect([waiting("1.2.1"), waiting()]).toEqual([[], []]);
});
