import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, cp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, URL } from "node:url";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it, vi } from "vitest";
import { TESTED_SYSTEM_DATE } from "../box/system/tested-date.mjs";
import { runDeclarationCommand } from "../../packages/fiscal-verifactu/src/declaration/command.ts";
import { withReleaseBlocker } from "../../packages/fiscal-verifactu/test/declaration.ts";
import {
  declarationArgs,
  main,
  madridDate,
  nodeAsk,
  nodeRun,
  prepareRelease,
  releasedVersions,
  tagRelease,
} from "./waitron-release.mjs";

const SPAWN_TIMEOUT_MS = 30_000;
vi.setConfig({ testTimeout: SPAWN_TIMEOUT_MS + 10_000 });

const HEAD_SHA = "1c57940203777e2a408258d34e363718c3d89181";
const OTHER_SHA = "d0e0923c5da1b576505e45e39e195906681e2ebc";
const NOW = new Date("2026-11-11T10:00:00Z");
const FILE = "packages/fiscal-verifactu/declarations/v1.0.0.md";
const LS_REMOTE = `${OTHER_SHA}\trefs/tags/v0.9.0\n${OTHER_SHA}\trefs/tags/pre-sqlite-migration\n`;
const PR_BODY =
  `Adds ${FILE}, the declaration for Waitron 1.0.0, ` +
  "which the producer read and signed with `pnpm release prepare`.";

const SHOWN = { show: true };
// The timeout guard counts a numeric literal in this expected call as a real test wait.
const TAG_PUSH = { show: true, timeout: 60 * 60 * 1000 };
const argvOnly = (calls) => calls.map((call) => call.filter((part) => typeof part === "string"));

const RUN_SUCCESS = '[{"status":"completed","conclusion":"success"}]\n';
const ON_MAIN = { "git rev-parse --abbrev-ref HEAD": "main\n" };

const tagPath = (version = "1.0.0") => [
  ["git", "rev-parse", "--abbrev-ref", "HEAD"],
  ["git", "status", "--porcelain", "--untracked-files=no"],
  ["git", "fetch", "origin", "main"],
  ["git", "rev-parse", "HEAD"],
  ["git", "rev-parse", "origin/main"],
  ["git", "cat-file", "-e", `HEAD:packages/fiscal-verifactu/declarations/v${version}.md`],
  ["pnpm", "--filter", "@waitron/fiscal-verifactu", "declaration", "check", "--version", version],
  ["git", "ls-remote", "--tags", "origin", "refs/tags/v*"],
  [
    "gh",
    "run",
    "list",
    "--workflow",
    "ci.yml",
    "--branch",
    "main",
    "--event",
    "push",
    "--commit",
    HEAD_SHA,
    "--json",
    "status,conclusion",
    "--limit",
    "1",
  ],
  ["git", "tag", "-a", `v${version}`, "-m", `Waitron ${version}`],
  ["git", "push", "origin", `v${version}`, TAG_PUSH],
];

const happyPath = (version = "1.0.0", place = "Elche", date = "2026-11-11") => [
  ["git", "rev-parse", "--abbrev-ref", "HEAD"],
  ["git", "status", "--porcelain", "--untracked-files=no"],
  ["git", "fetch", "origin", "main"],
  ["git", "rev-parse", "HEAD"],
  ["git", "rev-parse", "origin/main"],
  ["git", "ls-remote", "--tags", "origin", "refs/tags/v*"],
  [
    "pnpm",
    "--filter",
    "@waitron/fiscal-verifactu",
    "declaration",
    "show",
    "--version",
    version,
    "--place",
    place,
    "--date",
    date,
  ],
  [
    "pnpm",
    "--filter",
    "@waitron/fiscal-verifactu",
    "declaration",
    "write",
    "--version",
    version,
    "--place",
    place,
    "--date",
    date,
  ],
  ["git", "add", `packages/fiscal-verifactu/declarations/v${version}.md`],
  ["git", "commit", "-s", "-m", `Release ${version}`],
  ["git", "push", "-u", "origin", `release/${version}`, SHOWN],
  [
    "gh",
    "pr",
    "create",
    "--base",
    "main",
    "--title",
    `Release ${version}`,
    "--body",
    `Adds packages/fiscal-verifactu/declarations/v${version}.md, the declaration for Waitron ${version}, ` +
      "which the producer read and signed with `pnpm release prepare`.",
    SHOWN,
  ],
];

function fakeRun(answers = {}) {
  const calls = [];
  const run = (file, args, options) => {
    const key = [file, ...args].join(" ");
    calls.push(options === undefined ? [file, ...args] : [file, ...args, options]);
    if (Object.hasOwn(answers, key)) {
      const answer = answers[key];
      if (answer instanceof Error) throw answer;
      return answer;
    }
    if (key === "git rev-parse --abbrev-ref HEAD") return "release/1.0.0\n";
    if (key === "git rev-parse HEAD" || key === "git rev-parse origin/main") return `${HEAD_SHA}\n`;
    if (key.startsWith("git ls-remote")) return LS_REMOTE;
    if (key.includes(" declaration show ")) return "THE DECLARATION TEXT\n";
    if (key.startsWith("gh run list")) return RUN_SUCCESS;
    return "";
  };
  return { run, calls };
}

async function prepare({ answers, answer = "yes", version = "1.0.0", base } = {}) {
  const { run, calls } = fakeRun(answers);
  const printed = [];
  const prompts = [];
  const ask = async (prompt) => {
    prompts.push(prompt);
    printed.push("(asked)");
    return answer;
  };
  let error;
  try {
    await prepareRelease({
      version,
      place: "Elche",
      base,
      run,
      ask,
      now: NOW,
      print: (text) => printed.push(text),
    });
  } catch (caught) {
    error = caught;
  }
  return { calls, printed, prompts, error };
}

const forbidden = (calls) =>
  calls.filter(
    ([file, ...args]) =>
      args.includes("show") ||
      args.includes("write") ||
      (file === "git" && ["commit", "push", "add"].includes(args[0])) ||
      file === "gh",
  );

describe("releasedVersions", () => {
  it("keeps release tags and skips peeled copies, sorted numerically", () => {
    const output = [
      `${OTHER_SHA}\trefs/tags/v1.10.0`,
      `${OTHER_SHA}\trefs/tags/vfoo`,
      `${OTHER_SHA}\trefs/tags/v1.9.0`,
      `${OTHER_SHA}\trefs/tags/pre-sqlite-migration`,
      `${OTHER_SHA}\trefs/tags/v1.9.0^{}`,
      "",
    ].join("\n");
    expect(releasedVersions(output)).toEqual(["1.9.0", "1.10.0"]);
  });

  it("orders the alpha, beta, release candidate and stable tags", () => {
    const expected = [
      "1.2.0",
      "1.3.0-alpha.1",
      "1.3.0-beta.1",
      "1.3.0-rc.2",
      "1.3.0-rc.10",
      "1.3.0",
    ];
    const output = [...expected]
      .reverse()
      .map((version) => `${OTHER_SHA}\trefs/tags/v${version}`)
      .join("\n");
    expect(releasedVersions(output)).toEqual(expected);
  });

  it("sorts versions past JavaScript's exact whole numbers", () => {
    const output = [
      `${OTHER_SHA}\trefs/tags/v9007199254740993.0.0`,
      `${OTHER_SHA}\trefs/tags/v9007199254740992.0.0`,
    ].join("\n");
    expect(releasedVersions(output)).toEqual(["9007199254740992.0.0", "9007199254740993.0.0"]);
  });

  it("leaves out a tag whose version is longer than 50 characters", () => {
    const output = [
      `${OTHER_SHA}\trefs/tags/v1.0.${"9".repeat(47)}`,
      `${OTHER_SHA}\trefs/tags/v1.0.0`,
    ].join("\n");
    expect(releasedVersions(output)).toEqual(["1.0.0"]);
  });
});

describe("madridDate", () => {
  it("answers the day in Madrid, not in UTC", () => {
    expect(madridDate(new Date("2026-10-21T22:30:00Z"))).toBe("2026-10-22");
    expect(madridDate(new Date("2026-10-21T21:30:00Z"))).toBe("2026-10-21");
  });
});

describe("prepareRelease", () => {
  it("issues the happy path's commands in order and prints the declaration whole", async () => {
    const { calls, printed, prompts, error } = await prepare();
    expect(error).toBeUndefined();
    expect(calls).toEqual(happyPath());
    expect(printed.join("")).toContain("THE DECLARATION TEXT\n");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatch(/yes/);
    expect(calls.at(-1).at(-2)).toBe(PR_BODY);
  });

  it("shows the box system's date before it asks for yes", async () => {
    const { printed } = await prepare();
    const [, day, docker] =
      /^Box system: Debian fixes up to (\d{1,2} [A-Z][a-z]+ \d{4}), Docker (\d+\.\d+\.\d+)\n$/.exec(
        printed.at(-2),
      );
    expect(new Date(`${day} UTC`)).toEqual(new Date(TESTED_SYSTEM_DATE));
    const list = new URL("../box/system/docker-packages.txt", import.meta.url);
    expect(readFileSync(list, "utf8")).toContain(`docker-ce=5:${docker}-`);
    expect(printed.at(-1)).toBe("(asked)");
  });

  it("accepts an answer of yes surrounded by spaces", async () => {
    const { calls, error } = await prepare({ answer: "  yes \n" });
    expect(error).toBeUndefined();
    expect(calls).toEqual(happyPath());
  });

  it.each(["YES", "y", "", "yes please"])(
    "stops on the answer %j with nothing written",
    async (answer) => {
      const { calls, error } = await prepare({ answer });
      expect(error?.message).toMatch(/not signed/);
      expect(calls).toEqual(happyPath().slice(0, 7));
    },
  );

  it("stops before asking when show exits non-zero", async () => {
    const { calls, prompts, error } = await prepare({
      answers: {
        [happyPath()[6].join(" ")]: new Error("pnpm exited with status 1"),
      },
    });
    expect(error?.message).toMatch(/status 1/);
    expect(prompts).toEqual([]);
    expect(calls).toEqual(happyPath().slice(0, 7));
  });

  const refusals = [
    [
      "a base outside the release branches",
      { base: "side" },
      /base must be main or a maintenance branch/,
      0,
    ],
    ["a version that does not parse", { version: "1.0" }, /is not a version/, 0],
    [
      "a branch other than release/<version>",
      { answers: { "git rev-parse --abbrev-ref HEAD": "main\n" } },
      /release\/1\.0\.0/,
      1,
    ],
    [
      "uncommitted changes",
      { answers: { "git status --porcelain --untracked-files=no": " M package.json\n" } },
      /uncommitted/,
      2,
    ],
    [
      "a HEAD that is not origin/main",
      { answers: { "git rev-parse origin/main": `${OTHER_SHA}\n` } },
      /origin\/main/,
      5,
    ],
    [
      "a version already tagged",
      {
        answers: { "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.0.0\n` },
      },
      /already released/,
      6,
    ],
    [
      "a version not above the highest released",
      {
        answers: { "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.0.1\n` },
      },
      /1\.0\.1/,
      6,
    ],
  ];

  it.each(refusals)(
    "refuses %s with nothing shown or written",
    async (_, options, message, count) => {
      const { calls, error } = await prepare(options);
      expect(error?.message).toMatch(message);
      expect(calls).toEqual(happyPath().slice(0, count));
      expect(forbidden(calls)).toEqual([]);
    },
  );

  it("orders versions numerically: with v1.9.0 released, 1.10.0 passes and 1.8.9 refuses", async () => {
    const answers = (version) => ({
      "git rev-parse --abbrev-ref HEAD": `release/${version}\n`,
      "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.9.0\n`,
    });
    const passes = await prepare({ version: "1.10.0", answers: answers("1.10.0") });
    expect(passes.error).toBeUndefined();
    expect(passes.calls).toEqual(happyPath("1.10.0"));
    const refuses = await prepare({ version: "1.8.9", answers: answers("1.8.9") });
    expect(refuses.error?.message).toMatch(/not above 1\.9\.0/);
    expect(forbidden(refuses.calls)).toEqual([]);
  });

  it("passes when nothing has been released yet", async () => {
    const { calls, error } = await prepare({
      answers: { "git ls-remote --tags origin refs/tags/v*": "" },
    });
    expect(error).toBeUndefined();
    expect(calls).toEqual(happyPath());
  });
});

describe("maintenance release CLI", () => {
  const base = "maintenance/1.x";
  const version = "1.2.1";
  const rulesCall = "gh api repos/{owner}/{repo}/rules/branches/maintenance%2F1.x?per_page=100";
  const rules = (context = "ci", strict = true) => [
    { type: "creation" },
    { type: "deletion" },
    { type: "non_fast_forward" },
    { type: "pull_request" },
    {
      type: "required_status_checks",
      parameters: {
        required_status_checks: [{ context }],
        strict_required_status_checks_policy: strict,
      },
    },
  ];
  const answers = {
    "git rev-parse --abbrev-ref HEAD": `release/${version}\n`,
    [`git rev-parse origin/${base}`]: `${HEAD_SHA}\n`,
    "git rev-parse origin/main": `${OTHER_SHA}\n`,
    "git rev-parse --is-shallow-repository": "false\n",
    "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v2.0.0\n${HEAD_SHA}\trefs/tags/v1.2.0\n`,
    [`git tag --merged ${HEAD_SHA} --list v*`]: "v1.2.0\n",
    [`git merge-base --all ${HEAD_SHA} origin/main`]: `${HEAD_SHA}\n`,
    [`git tag --points-at ${HEAD_SHA} --list v*`]: "v1.2.0\n",
    [rulesCall]: JSON.stringify(rules()),
  };

  it("opens the declaration PR on maintenance from a fresh release fork", async () => {
    const result = await prepare({ base, version, answers });
    expect(result.error).toBeUndefined();
    expect(result.calls.at(-1).slice(0, 5)).toEqual(["gh", "pr", "create", "--base", base]);
  });

  it("does not ask for a signature if the branch lacks the latest lower stable release", async () => {
    const result = await prepare({
      base,
      version,
      answers: { ...answers, [`git tag --merged ${HEAD_SHA} --list v*`]: "v1.1.0\n" },
    });
    expect(result.error?.message).toContain("latest lower stable release v1.2.0");
    expect(result.prompts).toEqual([]);
  });

  const prerelease = "1.2.0-alpha.3";
  const prereleaseAnswers = {
    ...answers,
    "git rev-parse --abbrev-ref HEAD": `release/${prerelease}\n`,
    "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.2.0-alpha.1\n${HEAD_SHA}\trefs/tags/v1.2.0-alpha.2\n`,
    [`git tag --merged ${HEAD_SHA} --list v*`]: "v1.2.0-alpha.1\nv1.2.0-alpha.2\n",
    [`git tag --points-at ${HEAD_SHA} --list v*`]: "v1.2.0-alpha.2\n",
  };

  const sibling = "8b30997c7562581b658a9f64239c333ecc3a7843";
  const missingLatestPrerelease = {
    ...prereleaseAnswers,
    "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.2.0-alpha.1\n${sibling}\trefs/tags/v1.2.0-alpha.2\n`,
    [`git merge-base --all ${HEAD_SHA} origin/main`]: `${OTHER_SHA}\n`,
    [`git tag --merged ${HEAD_SHA} --list v*`]: "v1.2.0-alpha.1\n",
    [`git tag --points-at ${OTHER_SHA} --list v*`]: "v1.2.0-alpha.1\n",
    [`git tag --points-at ${HEAD_SHA} --list v*`]: "",
  };

  it("prepares a maintenance prerelease from the latest lower prerelease when there is no stable release", async () => {
    const result = await prepare({ base, version: prerelease, answers: prereleaseAnswers });
    expect(result.error).toBeUndefined();
    expect(result.calls.at(-1).slice(0, 5)).toEqual(["gh", "pr", "create", "--base", base]);
  });

  it("refuses to prepare a maintenance prerelease if only an older prerelease is in its history", async () => {
    const result = await prepare({
      base,
      version: prerelease,
      answers: missingLatestPrerelease,
    });
    expect(result.error?.message).toContain("latest lower release v1.2.0-alpha.2");
    expect(result.prompts).toEqual([]);
  });

  it("uses the lower stable release when preparing a prerelease after a stable release", async () => {
    const version = "1.2.1-alpha.2";
    const result = await prepare({
      base,
      version,
      answers: {
        ...answers,
        "git rev-parse --abbrev-ref HEAD": `release/${version}\n`,
        "git ls-remote --tags origin refs/tags/v*": `${HEAD_SHA}\trefs/tags/v1.2.0\n${OTHER_SHA}\trefs/tags/v1.2.1-alpha.1\n`,
      },
    });
    expect(result.error).toBeUndefined();
  });

  it("still requires a lower stable release to prepare a stable maintenance release", async () => {
    const result = await prepare({
      base,
      version,
      answers: { ...prereleaseAnswers, "git rev-parse --abbrev-ref HEAD": `release/${version}\n` },
    });
    expect(result.error?.message).toContain("latest lower stable release");
    expect(result.prompts).toEqual([]);
  });

  it.each([
    ["no rules", "[]"],
    ["an unavailable API", new Error("GitHub unavailable")],
    ["no restriction on creation", JSON.stringify(rules().slice(1))],
    ["a loose CI rule", JSON.stringify(rules("ci", false))],
    ["another check instead of ci", JSON.stringify(rules("lint"))],
  ])("refuses to sign with %s", async (_, rulesAnswer) => {
    const result = await prepare({
      base,
      version,
      answers: { ...answers, [rulesCall]: rulesAnswer },
    });
    expect(result.error?.message).toContain("protected");
    expect(result.prompts).toEqual([]);
  });

  const runList = `gh run list --workflow ci.yml --branch ${base} --event push --commit ${HEAD_SHA} --json status,conclusion --limit 1`;
  const tagAnswers = {
    ...answers,
    "git rev-parse --abbrev-ref HEAD": `${base}\n`,
    [`git merge-base --all ${HEAD_SHA} origin/main`]: `${OTHER_SHA}\n`,
    [`git tag --points-at ${OTHER_SHA} --list v*`]: "v1.2.0\n",
  };

  it("tags only after finding green push CI on the exact maintenance branch tip", async () => {
    const { run, calls } = fakeRun(tagAnswers);
    await tagRelease({ version, run });
    expect(argvOnly(calls).map((call) => call.join(" "))).toContain(runList);
    expect(calls.at(-1)).toEqual(["git", "push", "origin", `v${version}`, TAG_PUSH]);
  });

  it("refuses a maintenance tag without its own green push CI", async () => {
    const { run, calls } = fakeRun({ ...tagAnswers, [runList]: "[]" });
    await expect(tagRelease({ version, run })).rejects.toThrow(`no CI run on ${base}`);
    expect(calls.some(([file, command]) => file === "git" && command === "push")).toBe(false);
  });

  it("refuses to tag from a maintenance branch still pointing at a commit of main", async () => {
    const { run, calls } = fakeRun({ ...answers, "git rev-parse --abbrev-ref HEAD": `${base}\n` });
    await expect(tagRelease({ version, run })).rejects.toThrow("still points at a commit of main");
    expect(calls.some(([file, command]) => file === "git" && command === "push")).toBe(false);
  });

  it("rechecks the latest lower prerelease before tagging when there is no stable release", async () => {
    const { run, calls } = fakeRun({
      ...missingLatestPrerelease,
      "git rev-parse --abbrev-ref HEAD": `${base}\n`,
    });
    await expect(tagRelease({ version: prerelease, run })).rejects.toThrow(
      "latest lower release v1.2.0-alpha.2",
    );
    expect(
      calls.some(
        ([file, command, option]) => file === "git" && command === "tag" && option === "-a",
      ),
    ).toBe(false);
  });

  it("rechecks the latest lower stable release before tagging", async () => {
    const { run, calls } = fakeRun({
      ...tagAnswers,
      [`git tag --merged ${HEAD_SHA} --list v*`]: "v1.1.0\n",
    });
    await expect(tagRelease({ version, run })).rejects.toThrow(
      "latest lower stable release v1.2.0",
    );
    expect(calls.some(([file, command]) => file === "git" && command === "push")).toBe(false);
  });
});

describe("tagRelease", () => {
  const tag = async (answers = {}) => {
    const { run, calls } = fakeRun({ ...ON_MAIN, ...answers });
    let error;
    try {
      await tagRelease({ version: "1.0.0", run });
    } catch (caught) {
      error = caught;
    }
    return { calls, error };
  };
  const tagged = (calls) =>
    calls.filter(([file, command]) => file === "git" && ["tag", "push"].includes(command));
  const runList = tagPath()[8].join(" ");

  it("issues the happy path's commands in order", async () => {
    const { calls, error } = await tag();
    expect(error).toBeUndefined();
    expect(calls).toEqual(tagPath());
  });

  it.each([
    [
      "a branch other than main",
      { "git rev-parse --abbrev-ref HEAD": "release/1.0.0\n" },
      /branch main/,
      1,
    ],
    [
      "a declaration file missing from HEAD",
      { [tagPath()[5].join(" ")]: new Error("git cat-file exited with status 128") },
      /v1\.0\.0\.md is not committed/,
      6,
    ],
    [
      "a check that exits non-zero",
      { [tagPath()[6].join(" ")]: new Error("pnpm --filter exited with status 1") },
      /status 1/,
      7,
    ],
    [
      "a tag that already exists",
      { "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.0.0\n` },
      /already released/,
      8,
    ],
    [
      "an unused version below a published prerelease",
      { "git ls-remote --tags origin refs/tags/v*": `${OTHER_SHA}\trefs/tags/v1.1.0-rc.1\n` },
      /not above 1\.1\.0-rc\.1/,
      8,
    ],
    [
      "a run still in progress",
      { [runList]: '[{"status":"in_progress","conclusion":""}]' },
      /in_progress/,
      9,
    ],
    [
      "a run that failed",
      { [runList]: '[{"status":"completed","conclusion":"failure"}]' },
      /failure/,
      9,
    ],
    ["no run at all", { [runList]: "[]" }, /no CI run/, 9],
  ])("refuses %s with no tag and no push", async (_, answers, message, count) => {
    const { calls, error } = await tag(answers);
    expect(error?.message).toMatch(message);
    expect(calls).toEqual(tagPath().slice(0, count));
    expect(tagged(calls)).toEqual([]);
  });

  it("deletes the tag it made when the push stops, and refuses with the push's message", async () => {
    const push = "git push origin v1.0.0";
    const { calls, error } = await tag({ [push]: new Error(`${push} exited with status 1`) });
    expect(error?.message).toBe(`${push} exited with status 1`);
    expect(calls).toEqual([...tagPath(), ["git", "tag", "-d", "v1.0.0"]]);
  });

  it("keeps the push's message and says the tag is still here when deleting it also fails", async () => {
    const push = "git push origin v1.0.0";
    const remove = "git tag -d v1.0.0";
    const { calls, error } = await tag({
      [push]: new Error(`${push} exited with status 1`),
      [remove]: new Error("git tag exited with status 1"),
    });
    expect(error?.message).toBe(
      `${push} exited with status 1; v1.0.0 is still on this machine: delete it with git tag -d v1.0.0 before trying again`,
    );
    expect(calls).toEqual([...tagPath(), ["git", "tag", "-d", "v1.0.0"]]);
  });
});

describe("main", () => {
  const deps = (overrides = {}) => {
    const { run, calls } = fakeRun();
    const errors = [];
    return {
      calls,
      errors,
      deps: {
        run,
        ask: async () => "yes",
        now: () => NOW,
        print: () => {},
        printError: (text) => errors.push(text),
        ...overrides,
      },
    };
  };

  it("runs prepare and answers 0", async () => {
    const { calls, deps: d } = deps();
    expect(await main(["prepare", "1.0.0", "--place", "Elche"], d)).toBe(0);
    expect(calls).toEqual(happyPath());
  });

  it("runs tag and answers 0", async () => {
    const { run, calls } = fakeRun(ON_MAIN);
    const { deps: d } = deps({ run });
    expect(await main(["tag", "1.0.0"], d)).toBe(0);
    expect(calls).toEqual(tagPath());
  });

  it.each([
    [[]],
    [["tag"]],
    [["tag", "1.0.0", "2.0.0"]],
    [["tag", "1.0.0", "--place", "Elche"]],
    [["prepare"]],
    [["prepare", "1.0.0"]],
    [["prepare", "1.0.0", "--place"]],
    [["prepare", "1.0.0", "2.0.0", "--place", "Elche"]],
    [["prepare", "1.0.0", "--place", "Elche", "--other", "x"]],
  ])("prints usage and answers 1 for %j, running nothing", async (argv) => {
    const { calls, errors, deps: d } = deps();
    expect(await main(argv, d)).toBe(1);
    expect(calls).toEqual([]);
    expect(errors.join("")).toMatch(/usage: pnpm release prepare <version> --place <place>/);
  });

  it("prints a refusal and answers 1", async () => {
    const { errors, deps: d } = deps({ ask: async () => "no" });
    expect(await main(["prepare", "1.0.0", "--place", "Elche"], d)).toBe(1);
    expect(errors.join("")).toMatch(/^release: .*not signed/);
  });
});

describe("the real wrappers", () => {
  it("nodeRun answers a command's standard output", () => {
    expect(nodeRun(process.execPath, ["-e", "process.stdout.write('out')"])).toBe("out");
  });

  it("nodeRun throws naming the command and its status, never its output", () => {
    expect(() =>
      nodeRun(process.execPath, ["-e", "process.stdout.write('SECRET'); process.exit(3)"]),
    ).toThrow(/^node exited with status 3$/);
  });

  it("nodeRun names the signal that ended a command", () => {
    expect(() => nodeRun(process.execPath, ["-e", "process.kill(process.pid, 'SIGKILL')"])).toThrow(
      /^node exited with status SIGKILL$/,
    );
  });

  it("nodeRun names a shown command's status too", () => {
    expect(() => nodeRun(process.execPath, ["-e", "process.exit(4)"], SHOWN)).toThrow(
      /^node exited with status 4$/,
    );
  });

  it("nodeRun says when a command could not start", () => {
    expect(() => nodeRun("waitron-release-no-such-command", ["push"])).toThrow(
      /^waitron-release-no-such-command push could not start \(ENOENT\)$/,
    );
  });

  it("nodeRun stops a command that runs past its time", () => {
    expect(() =>
      nodeRun(process.execPath, ["-e", "setTimeout(() => {}, 10_000)"], { timeout: 100 }),
    ).toThrow(/^node did not finish within 0\.1 seconds$/);
  });

  it.each([
    [
      ["--filter", "@waitron/fiscal-verifactu", "declaration", "show", "--place", "Elche"],
      "declaration show",
    ],
    [["push", "-u", "origin", "release/1.0.0"], "push"],
    [
      ["pr", "create", "--base", "main", "--title", "Release 1.0.0", "--body", PR_BODY],
      "pr create",
    ],
    [["fetch", "origin", "main"], "fetch origin main"],
  ])("nodeRun names the step for %j, never the options' values", (args, step) => {
    expect(() => nodeRun("waitron-release-no-such-command", args)).toThrow(
      new Error(`waitron-release-no-such-command ${step} could not start (ENOENT)`),
    );
  });

  const moduleRunning = (body) =>
    spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { nodeRun } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "waitron-release.mjs")).href)};\n${body}`,
      ],
      { encoding: "utf8", timeout: 10_000, killSignal: "SIGKILL" },
    );

  it("nodeRun sends a shown command's standard output to the terminal, and returns an unshown one's", () => {
    const result = moduleRunning(`
      nodeRun(process.execPath, ["-e", "process.stdout.write('SHOWN-MARKER')"], { show: true });
      const quiet = nodeRun(process.execPath, ["-e", "process.stdout.write('QUIET-MARKER')"]);
      process.stderr.write("returned " + quiet);
    `);
    expect(result.error).toBeUndefined();
    expect(result.stdout).toBe("SHOWN-MARKER");
    expect(result.stderr).toBe("returned QUIET-MARKER");
  });

  it("nodeRun ends a command that ignores the polite stop once its time is up", () => {
    // The stand-in ends itself after 15 seconds, so a regression cannot leave it running for ever.
    const result = moduleRunning(`
      const start = Date.now();
      try {
        nodeRun(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 15_000)"], { timeout: 200 });
      } catch (error) {
        process.stdout.write(error.message + "|" + (Date.now() - start));
      }
    `);
    expect(result.error).toBeUndefined();
    const [message, elapsed] = result.stdout.split("|");
    expect(message).toBe("node did not finish within 0.2 seconds");
    expect(Number(elapsed)).toBeLessThan(5_000);
  });

  it("nodeAsk prints the prompt and answers one line", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks = [];
    output.on("data", (chunk) => chunks.push(chunk));
    const answer = nodeAsk("Sign? ", input, output);
    input.write("yes\nmore\n");
    expect(await answer).toBe("yes");
    expect(Buffer.concat(chunks).toString()).toBe("Sign? ");
  });

  it("nodeAsk answers an empty line when the input ends first", async () => {
    const input = new PassThrough();
    const answer = nodeAsk("Sign? ", input, new PassThrough());
    input.end();
    expect(await answer).toBe("");
  });
});

// The stand-ins are written once for the file: executing a freshly written file is much slower on
// macOS than executing it again. What a case varies travels in the environment.
const STUB_BIN = mkdtempSync(join(tmpdir(), "waitron-release-bin-"));
afterAll(() => rmSync(STUB_BIN, { recursive: true, force: true }));
const STUB = `#!/bin/sh
printf '%s' "$(basename "$0")" >> "$WT_CALLS"
for argument in "$@"; do printf '\\037%s' "$argument" >> "$WT_CALLS"; done
printf '\\036' >> "$WT_CALLS"
call="$(basename "$0") $*"
case "$call" in
  "git push"*) echo "the hook's own words" ;;
  "gh pr create"*) echo https://example.invalid/pull/1 ;;
esac
if [ -n "$WT_FAIL" ]; then
  case "$call" in "$WT_FAIL"*) echo FAILED-CALL-OUTPUT; exit 1 ;; esac
fi
case "$call" in
  "git rev-parse --abbrev-ref HEAD") echo "\${WT_BRANCH:-release/1.0.0}" ;;
  "gh run list"*) echo '[{"status":"completed","conclusion":"success"}]' ;;
  "git rev-parse HEAD"|"git rev-parse origin/main") echo ${HEAD_SHA} ;;
  "git ls-remote"*) printf '${OTHER_SHA}\\trefs/tags/v0.9.0\\n' ;;
  *" declaration show "*) echo THE DECLARATION TEXT ;;
esac
`;
for (const name of ["git", "gh", "pnpm"]) {
  writeFileSync(join(STUB_BIN, name), STUB);
  chmodSync(join(STUB_BIN, name), 0o755);
}

function runEntryPoint(argv, extraEnv, input) {
  const calls = join(STUB_BIN, `calls-${process.pid}`);
  writeFileSync(calls, "");
  const env = { ...process.env, PATH: `${STUB_BIN}:${process.env.PATH}`, WT_CALLS: calls };
  Object.assign(env, extraEnv);
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "GIT_PREFIX",
  ]) {
    delete env[name];
  }
  const result = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "waitron-release.mjs"), ...argv],
    {
      env,
      input,
      encoding: "utf8",
      timeout: SPAWN_TIMEOUT_MS,
    },
  );
  const recorded = readFileSync(calls, "utf8")
    .split("\u001e")
    .filter(Boolean)
    .map((call) => call.split("\u001f"));
  return { result, recorded };
}

describe("the entry point", () => {
  it("runs prepare end to end through the real wrappers with yes on standard input", () => {
    const { result, recorded } = runEntryPoint(
      ["prepare", "1.0.0", "--place", "Elche"],
      {},
      "yes\n",
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("THE DECLARATION TEXT\n");
    expect(result.stdout).toContain("the hook's own words\nhttps://example.invalid/pull/1\n");
    expect(recorded).toEqual(argvOnly(happyPath("1.0.0", "Elche", madridDate(new Date()))));
  });

  it("runs tag end to end through the real wrappers", () => {
    const { result, recorded } = runEntryPoint(["tag", "1.0.0"], { WT_BRANCH: "main" }, "");
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("the hook's own words\n");
    expect(recorded).toEqual(argvOnly(tagPath()));
  });

  it("tags a prerelease after the same declaration and CI checks", () => {
    const version = "1.0.0-rc.1";
    const { result, recorded } = runEntryPoint(["tag", version], { WT_BRANCH: "main" }, "");
    expect(result.status, result.stderr).toBe(0);
    expect(recorded).toEqual([
      ...argvOnly(tagPath(version).slice(0, -2)),
      ["git", "tag", "-a", "v1.0.0-rc.1", "-m", "Waitron prerelease 1.0.0-rc.1"],
      ["git", "push", "origin", "v1.0.0-rc.1"],
    ]);
  });

  it("refuses the old flag before running release commands", () => {
    const { result, recorded } = runEntryPoint(
      ["tag", "1.0.0", "--prerelease"],
      { WT_BRANCH: "main" },
      "",
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("usage:");
    expect(recorded).toEqual([]);
  });

  it("names the step that stopped prepare, and prints none of its output", () => {
    const { result, recorded } = runEntryPoint(
      ["prepare", "1.0.0", "--place", "Elche"],
      { WT_FAIL: "pnpm --filter @waitron/fiscal-verifactu declaration show" },
      "yes\n",
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("release: pnpm declaration show exited with status 1\n");
    expect(result.stdout).not.toContain("FAILED-CALL-OUTPUT");
    expect(recorded).toHaveLength(7);
  });

  it("shows the hook's words when the tag's push stops, and deletes the tag", () => {
    const { result, recorded } = runEntryPoint(
      ["tag", "1.0.0"],
      { WT_BRANCH: "main", WT_FAIL: "git push origin v1.0.0" },
      "",
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toBe("release: git push origin v1.0.0 exited with status 1\n");
    expect(result.stdout).toBe("the hook's own words\nFAILED-CALL-OUTPUT\n");
    expect(recorded).toEqual([...argvOnly(tagPath()), ["git", "tag", "-d", "v1.0.0"]]);
  });
});

describe("the package command", () => {
  const PREFIX = ["--filter", "@waitron/fiscal-verifactu", "declaration"];
  const PRODUCER = {
    WAITRON_PRODUCER_NAME: "PRODUCER PERSON",
    WAITRON_PRODUCER_TAX_ID: "00000000T",
    WAITRON_PRODUCER_ADDRESS: "1 Example Street, 00000 Nowhere (Province), Spain",
  };
  const DECLARATIONS = join(import.meta.dirname, "../../packages/fiscal-verifactu/declarations");

  it.each([
    [declarationArgs("show", "1.0.0", "Elche", "2026-11-11")],
    [declarationArgs("write", "1.0.0", "Elche", "2026-11-11")],
    [declarationArgs("check", "1.0.0")],
  ])("takes %j, refusing it for the template's release blockers only", async (args) => {
    expect(args.slice(0, 3)).toEqual(PREFIX);
    const root = await mkdtemp(join(tmpdir(), "waitron-release-declaration-"));
    try {
      await cp(DECLARATIONS, join(root, "declarations"), { recursive: true });
      const blocked = withReleaseBlocker(await readFile(join(DECLARATIONS, "template.md"), "utf8"));
      await writeFile(join(root, "declarations/template.md"), blocked);
      await writeFile(join(root, "declarations/v1.0.0.md"), blocked);
      let stderr = "";
      const status = await runDeclarationCommand(args.slice(3), {
        root,
        env: PRODUCER,
        stdout: () => {},
        stderr: (text) => (stderr += text),
      });
      expect(stderr).toMatch(/^declaration\.release_blocked /);
      expect(status).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
