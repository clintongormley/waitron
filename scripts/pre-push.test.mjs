import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const root = join(import.meta.dirname, "..");
const zero = "0".repeat(40);

// The hook's budget, with Vitest's per-test timeout kept well above it, because Vitest failing a
// test for its duration alone reports a healthy run as broken. Note the bound is NOT derived from the
// spawn timeout: a case may `invoke()` three times, and `git()` below spawns with no timeout at all,
// so the healthy worst case is a sum this file does not bound. It is set from measuring the cases,
// with room. Guard: `scripts/spawn-timeout-budget.test.ts`, which checks only that the bound clears
// the largest SINGLE wait; receipt in `docs/developers/testing-guide.md`.
const HOOK_TIMEOUT_MS = 15_000;
vi.setConfig({ testTimeout: HOOK_TIMEOUT_MS + 10_000 });

// Exercise the real shell and classifiers; pnpm records requests without launching nested suites.
function fixture(
  path,
  run,
  {
    signed = true,
    fail = "",
    emptySelection = false,
    realFormat = false,
    realEnglish = false,
  } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "waitron-push-"));
  // Outside `dir`, because the fixture runs `git add .` there.
  const remote = mkdtempSync(join(tmpdir(), "waitron-push-remote-"));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_NAMESPACE",
  ])
    delete env[key];
  function git(...args) {
    const result = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  }
  const log = join(dir, "calls.jsonl");
  try {
    for (const file of [
      ".husky/pre-push",
      "scripts/check-signoff.sh",
      "scripts/changed-packages.mjs",
      "scripts/changed-scope.mjs",
      "scripts/run-with-deadline.mjs",
      "scripts/is-main-script.mjs",
    ]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      cpSync(join(root, file), join(dir, file));
    }
    for (const name of ["source", "consumer", "ui", "dashboard", "setup", "till"]) {
      const folder = join(
        dir,
        ["dashboard", "setup", "till"].includes(name) ? "apps" : "packages",
        name,
      );
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, "package.json"),
        JSON.stringify({
          name: `@waitron/${name}`,
          scripts: { typecheck: "tsc --noEmit", "test:coverage": "vitest" },
          ...(name === "consumer" ? { dependencies: { "@waitron/source": "workspace:*" } } : {}),
        }),
      );
    }
    mkdirSync(join(dir, "packages/source/src"), { recursive: true });
    writeFileSync(
      join(dir, "packages/source/src/deleted.ts"),
      realEnglish ? "const mesa = 1;\n" : "base\n",
    );
    mkdirSync(join(dir, "bin"));
    writeFileSync(
      join(dir, "bin", "pnpm"),
      `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const isEnglish = args.includes("../../scripts/check-english-only.ts");
const input = isEnglish ? fs.readFileSync(0, "utf8") : undefined;
const call = isEnglish ? [...args, { changedPaths: [...new Set(input.split("\\n").filter(Boolean))].sort() }] : args;
fs.appendFileSync(process.env.PUSH_LOG, JSON.stringify(call) + "\\n");
const kind = isEnglish ? "English-only check" : args.includes("ls") ? "ls" : args.includes("vitest") ? "root-tests" : args.includes("prettier") ? "format:check" : args.includes("eslint") ? "lint" : args.at(-1);
if (process.env.PUSH_FAIL === kind) process.exit(17);
if (process.env.PUSH_REAL_FORMAT === "1" && kind === "format:check") {
  const result = require("node:child_process").spawnSync(process.execPath,
    [${JSON.stringify(join(root, "node_modules/prettier/bin/prettier.cjs"))}, ...(args[0] === "exec" ? args.slice(2) : ["--check", "."])], { stdio: "inherit" });
  process.exit(result.status ?? 1);
}
if (process.env.PUSH_REAL_ENGLISH === "1" && isEnglish) {
  const result = require("node:child_process").spawnSync("pnpm", args, {
    cwd: ${JSON.stringify(root)}, input, stdio: ["pipe", "inherit", "inherit"],
    env: { ...process.env, PATH: ${JSON.stringify(env.PATH)} },
  });
  process.exit(result.status ?? 1);
}
if (kind === "ls") {
  const selected = process.env.PUSH_EMPTY === "1" && args.includes("--filter") ? [] :
    ["source", "consumer", "ui", "dashboard", "setup", "till"].map(name => ({ name: "@waitron/" + name, path: path.join(process.cwd(), ["dashboard", "setup", "till"].includes(name) ? "apps" : "packages", name) }));
  console.log(JSON.stringify(selected));
}
`,
      { mode: 0o755 },
    );
    writeFileSync(log, "");
    git("init", "-q");
    git("config", "user.name", "Hook fixture");
    git("config", "user.email", "hook@example.test");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "/dev/null");
    git("add", ".");
    git("commit", "-qs", "-m", "Fixture base");
    const base = git("rev-parse", "HEAD");
    git("init", "-q", "--bare", remote);
    git("remote", "add", "origin", remote);
    git("push", "-q", "origin", `${base}:refs/heads/main`);
    git("update-ref", "refs/remotes/origin/main", base);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "changed\n");
    git("add", path);
    git("commit", signed ? "-qs" : "-q", "-m", "Fixture change");
    const head = git("rev-parse", "HEAD");
    const ref = (local = head, remote = base) =>
      `refs/heads/feature ${local} refs/heads/feature ${remote}\n`;
    const invoke = (input = ref(), extraEnv = {}) => {
      writeFileSync(log, "");
      const result = spawnSync("sh", ["-e", ".husky/pre-push"], {
        cwd: dir,
        input,
        encoding: "utf8",
        timeout: HOOK_TIMEOUT_MS,
        env: {
          ...env,
          PATH: `${join(dir, "bin")}:${env.PATH}`,
          PUSH_LOG: log,
          PUSH_FAIL: fail,
          PUSH_EMPTY: emptySelection ? "1" : "0",
          PUSH_REAL_FORMAT: realFormat ? "1" : "0",
          PUSH_REAL_ENGLISH: realEnglish ? "1" : "0",
          WAITRON_PRE_PUSH_FETCH_SECONDS: "5",
          ...extraEnv,
        },
      });
      if (result.error) throw result.error;
      const calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
      return { ...result, calls, checks: calls.filter((args) => !args.includes("ls")) };
    };
    run({ invoke, ref, base, head, git, dir, remote });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
  }
}

// The pushed branch tip `head` rebased onto an UNSIGNED main commit touching the consumer package.
function rebaseOntoUnsignedMain({ git, dir, base, head }) {
  git("checkout", "-q", "--detach", base);
  mkdirSync(join(dir, "packages/consumer/src"), { recursive: true });
  writeFileSync(join(dir, "packages/consumer/src/index.ts"), "main\n");
  git("add", "packages/consumer/src/index.ts");
  git("commit", "-q", "-m", "Main squash without a sign-off");
  const main = git("rev-parse", "HEAD");
  git("push", "-q", "origin", `${main}:refs/heads/main`);
  git("update-ref", "refs/remotes/origin/main", main);
  git("cherry-pick", head);
  return { main, rebased: git("rev-parse", "HEAD") };
}

// A new main commit, fetched by the hook from the remote, that the pushed branch does not have yet.
function advanceMain(
  { git, dir, base },
  paths = ["packages/consumer/src/index.ts", "pnpm-lock.yaml"],
) {
  git("checkout", "-q", "--detach", base);
  for (const path of paths) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), "main\n");
  }
  git("add", ...paths);
  git("commit", "-qs", "-m", "Main moves on");
  const moved = git("rev-parse", "HEAD");
  git("push", "-q", "origin", `${moved}:refs/heads/main`);
  git("update-ref", "refs/remotes/origin/main", moved);
  return moved;
}

// Another worktree fetching at the same moment: the hook's first read of origin/main sees the
// fetched commit, and the shared ref then moves to `to`.
function moveOriginMainAfterFirstRead(dir, to) {
  const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const mark = join(dir, "origin-main-moved");
  writeFileSync(
    join(dir, "bin", "git"),
    `#!/bin/sh
if [ "$1" = rev-parse ] && [ "$4" = 'origin/main^{commit}' ] && [ ! -e '${mark}' ]; then
  '${realGit}' "$@" && : >'${mark}' && '${realGit}' update-ref refs/remotes/origin/main ${to}
  exit
fi
exec '${realGit}' "$@"
`,
    { mode: 0o755 },
  );
}

const install = ["install", "--frozen-lockfile"];
const whole = [install, ["format:check"], ["lint"]];
const cached = ["--cache", "--cache-strategy", "content", "--cache-location"];
const cheap = (...paths) => [
  install,
  [
    "exec",
    "prettier",
    "--check",
    "--ignore-unknown",
    ...cached,
    "node_modules/.cache/waitron-pre-push/prettier",
    "--",
    ...paths,
  ],
  [
    "exec",
    "eslint",
    "--no-warn-ignored",
    ...cached,
    "node_modules/.cache/waitron-pre-push/eslint",
    "--",
    ...paths,
  ],
];
const englishCommand = [
  "--dir",
  "apps/server",
  "exec",
  "node",
  "--import",
  "tsx",
  "../../scripts/check-english-only.ts",
];
const english = (...paths) => [...englishCommand, expect.any(String), { changedPaths: paths }];
const source = "packages/source/src/index.ts";
const checks = [...cheap(source), english(source)];

describe("pre-push fast checks", () => {
  it("checks changed files and dependent types, leaving tests to CI", () => {
    fixture("packages/source/src/index.ts", ({ invoke }) => {
      const result = invoke();
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks).toEqual([...checks, ["--filter", "...@waitron/source", "typecheck"]]);
    });
  });
  it("uses the main merge base for a new branch", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, head }) => {
      const result = invoke(ref(head, zero));
      expect(result.status, result.stderr).toBe(0);
      expect(result.checks).toEqual([...checks, ["--filter", "...@waitron/source", "typecheck"]]);
    });
  });
  it("checks changed machinery without running tests or package work", () => {
    fixture("scripts/helper.mjs", ({ invoke }) => {
      const result = invoke();
      expect(result.status, result.stderr).toBe(0);
      expect(result.checks).toEqual(cheap("scripts/helper.mjs"));
    });
  });
  const pointers = [
    "exec",
    "vitest",
    "run",
    "--maxWorkers=2",
    "scripts/claude-md-pointers.test.ts",
  ];
  const topic = "docs/developers/conventions-data.md";
  it.each([
    topic,
    "docs/developers/products.md",
    "docs/developers/example.txt",
    "CLAUDE.md",
    ".claude/rules/ci.md",
  ])("checks pointers once on a docs-only push to main changing %s", (file) => {
    fixture(file, ({ invoke, head, base }) => {
      const result = invoke(`refs/heads/main ${head} refs/heads/main ${base}\n`);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks).toEqual([...cheap(file).slice(0, 2), pointers]);
      expect(result.stdout).not.toContain("and tests skipped");
    });
  });
  it("blocks a failed pointer check", () => {
    fixture(topic, ({ invoke, head, base }) => {
      const result = invoke(`refs/heads/main ${head} refs/heads/main ${base}\n`, {
        PUSH_FAIL: "root-tests",
      });
      expect(result.status).toBe(1);
      expect(result.stdout).toContain("pre-push BLOCKED: 'document pointers' failed");
      expect(result.stdout).toContain(`pnpm ${pointers.join(" ")}`);
    });
  });
  it("checks pointers once before lint on a machinery push with multiple documents", () => {
    fixture("scripts/helper.mjs", ({ invoke, git, dir, ref }) => {
      mkdirSync(join(dir, ".claude/rules"), { recursive: true });
      writeFileSync(join(dir, ".claude/rules/ci.md"), "rule");
      writeFileSync(join(dir, "CLAUDE.md"), "root");
      git("add", ".claude/rules/ci.md", "CLAUDE.md");
      git("commit", "-qs", "-m", "Update rules");
      const result = invoke(ref(git("rev-parse", "HEAD")));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      const [, format, lint] = cheap(".claude/rules/ci.md", "CLAUDE.md", "scripts/helper.mjs");
      expect(result.checks).toEqual([install, format, pointers, lint]);
      expect(result.stdout).not.toContain("and tests skipped");
    });
  });
  it.each(["docs/developers/sub/test.md", ".claude/rules/sub/test.md", "docs/CLAUDE.md"])(
    "skips pointer checks for unrelated document %s",
    (file) => {
      fixture(file, ({ invoke }) => {
        const result = invoke();
        expect(result.status, result.stdout + result.stderr).toBe(0);
        expect(result.checks).toEqual(cheap(file).slice(0, 2));
      });
    },
  );
  it("checks the install and formatting for documentation", () => {
    fixture("docs/guide.md", ({ invoke }) => {
      const result = invoke();
      expect(result.status, result.stderr).toBe(0);
      expect(result.checks).toEqual(cheap("docs/guide.md").slice(0, 2));
    });
  });
  it("skips deletion-only pushes and still checks an update beside a deletion", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref }) => {
      const deleted = ref(zero);
      expect(invoke(deleted).calls).toEqual([]);
      expect(invoke(deleted).status).toBe(0);
      expect(invoke(deleted + ref()).checks).toEqual([
        ...checks,
        ["--filter", "...@waitron/source", "typecheck"],
      ]);
    });
  });
  it.each(["empty", "unknown", "global"])(
    "keeps whole-workspace typechecking for %s ranges",
    (kind) => {
      fixture(
        kind === "global" ? "tsconfig.base.json" : "packages/source/src/index.ts",
        ({ invoke, ref, head }) => {
          const result = invoke(
            kind === "empty" ? "" : kind === "unknown" ? ref(head, "f".repeat(40)) : ref(),
          );
          expect(result.status, result.stdout + result.stderr).toBe(0);
          if (kind !== "global") {
            expect(result.stdout).toContain("CI will run the English-only check");
          }
          expect(result.checks).toEqual([
            ...whole,
            ...(kind === "global" ? [english("tsconfig.base.json")] : []),
            ["typecheck"],
          ]);
        },
      );
    },
  );
  it("keeps literal filenames and skips deleted paths and symlinks", () => {
    fixture("packages/source/src/a [literal] $name.ts", ({ invoke, ref, git, dir }) => {
      const kept = "packages/source/src/a [literal] $name.ts";
      git("rm", "packages/source/src/deleted.ts");
      symlinkSync("a [literal] $name.ts", join(dir, "packages/source/src/link.ts"));
      git("add", ".");
      git("commit", "-qs", "-m", "Delete a path and add a symlink");
      const result = invoke(ref(git("rev-parse", "HEAD")));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks.slice(0, 4)).toEqual([
        ...cheap(kept),
        english(kept, "packages/source/src/deleted.ts", "packages/source/src/link.ts"),
      ]);
    });
  });
  it("skips empty file lists without losing the remaining checks", () => {
    fixture("packages/source/src/index.ts", ({ invoke, dir }) => {
      rmSync(join(dir, "packages/source/src/index.ts"));
      const result = invoke();
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks).toEqual([
        install,
        english(source),
        ["--filter", "...@waitron/source", "typecheck"],
      ]);
    });
  });
  it("blocks a malformed changed file with real cached Prettier, then accepts its correction", () => {
    fixture(
      "packages/source/src/index.ts",
      ({ invoke, dir }) => {
        const file = join(dir, "packages/source/src/index.ts");
        writeFileSync(
          join(dir, ".prettierignore"),
          ".husky/\nscripts/\nbin/\npackages/*/package.json\npackages/source/src/deleted.ts\ncalls.jsonl\n",
        );
        writeFileSync(file, "const value={answer:42}\n");
        const bad = invoke();
        expect(bad.status, bad.stdout + bad.stderr).toBe(1);
        expect(bad.stdout).toContain("'format check' failed");
        expect(bad.stderr).toContain("packages/source/src/index.ts");
        writeFileSync(file, "const value = { answer: 42 };\n");
        expect(invoke().status).toBe(0);
        expect(existsSync(join(dir, "node_modules/.cache/waitron-pre-push/prettier"))).toBe(true);
        writeFileSync(file, "const value={answer:43}\n");
        expect(invoke().status).toBe(1);
      },
      { realFormat: true },
    );
  });
  it.each([".husky/pre-push", "docs/guide.md"])(
    "accepts unsupported or ignored changed file %s",
    (path) => {
      fixture(
        path,
        ({ invoke, dir }) => {
          if (path === ".husky/pre-push") cpSync(join(root, path), join(dir, path));
          writeFileSync(join(dir, ".prettierignore"), "docs/\n");
          const result = invoke();
          expect(result.status, result.stdout + result.stderr).toBe(0);
        },
        { realFormat: true },
      );
    },
  );
  it("blocks non-English changes and accepts the correction within the pushed paths", () => {
    const changed = "apps/setup/src/first-setup-session.test.ts";
    const translation = "packages/source/src/i18n/words.ts";
    const outside = "scripts/fixture-word.ts";
    const linked = "packages/source/src/linked.ts";
    const missing = "packages/source/src/missing.ts";
    const replaced = "packages/source/src/former-directory";
    const samples = [translation, outside, missing, replaced + "/index.ts"];
    fixture(
      changed,
      ({ invoke, dir, git, ref }) => {
        for (const path of samples) {
          mkdirSync(dirname(join(dir, path)), { recursive: true });
          writeFileSync(join(dir, path), "const mesa = 1;\n");
        }
        writeFileSync(join(dir, changed), "// Heading\nconst mesa = 1;\nconst huella = 2;\n");
        symlinkSync("../../../" + outside, join(dir, linked));
        git("add", changed, linked, ...samples);
        git("commit", "-qs", "--amend", "--no-edit");
        const push = ref(git("rev-parse", "HEAD"));
        rmSync(join(dir, missing));
        rmSync(join(dir, replaced), { recursive: true });
        writeFileSync(join(dir, replaced), "const table = 1;\n");

        const bad = invoke(push + push);
        const finding = changed + ":2: mesa";
        expect(bad.status, bad.stdout + bad.stderr).toBe(1);
        expect(bad.stdout).toContain("'English-only check' failed");
        expect(
          bad.stderr.split("\n").filter((line) => line.startsWith(finding)),
          bad.stderr,
        ).toHaveLength(1);
        expect(bad.stderr).toContain(`${changed}:3: huella`);
        expect(bad.stderr).toContain("Use English");
        expect(bad.stderr).toContain("move translated text to its translation home");
        expect(bad.stderr).toContain("KEEPS_NON_ENGLISH");

        const reproduced = spawnSync("pnpm", [...englishCommand, dir, changed], {
          cwd: root,
          input: "",
          encoding: "utf8",
          timeout: HOOK_TIMEOUT_MS,
        });
        expect(reproduced.status, reproduced.stderr).toBe(1);
        expect(reproduced.stderr).toContain(finding);

        writeFileSync(join(dir, changed), "const table = 1;\n");
        const fixed = invoke(push);
        expect(fixed.status, fixed.stdout + fixed.stderr).toBe(0);
      },
      { realEnglish: true },
    );
  }, 55_000);
  it("blocks unsigned commits before running pnpm", () => {
    fixture(
      "packages/source/src/index.ts",
      ({ invoke }) => {
        const result = invoke();
        expect(result.status).not.toBe(0);
        expect(result.stdout).toContain("sign-off (DCO)");
        expect(result.calls).toEqual([]);
      },
      { signed: false },
    );
  });
  it("accepts a rebased branch over an unsigned main commit and checks only the branch's own changes", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, head, ...repo }) => {
      const { rebased } = rebaseOntoUnsignedMain({ head, ...repo });
      const result = invoke(ref(rebased, head));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks).toEqual([...checks, ["--filter", "...@waitron/source", "typecheck"]]);
    });
  });
  it.each(["rebase", "merge"])(
    "scopes a %s over a lockfile change from where the branch left a freshly fetched origin/main",
    (how) => {
      fixture("packages/source/src/index.ts", ({ invoke, ref, base, head, git, dir }) => {
        const moved = advanceMain({ git, dir, base });
        if (how === "rebase") {
          git("cherry-pick", head);
        } else {
          git("checkout", "-q", "--detach", head);
          git("merge", "-q", "--no-edit", "--signoff", moved);
        }
        const result = invoke(ref(git("rev-parse", "HEAD"), head));
        expect(result.status, result.stdout + result.stderr).toBe(0);
        expect(result.checks).toEqual([...checks, ["--filter", "...@waitron/source", "typecheck"]]);
      });
    },
  );
  it("keeps whole-workspace checks for a rebase over a lockfile change when origin/main cannot be refreshed", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, base, head, git, dir }) => {
      advanceMain({ git, dir, base });
      git("cherry-pick", head);
      git("remote", "set-url", "origin", join(dir, "no-such-remote"));
      const result = invoke(ref(git("rev-parse", "HEAD"), head));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.stdout).toContain("could not refresh origin/main");
      expect(result.checks).toEqual([
        ...whole,
        english("packages/consumer/src/index.ts", source, "pnpm-lock.yaml"),
        ["typecheck"],
      ]);
    });
  });
  it("typechecks both packages a rebased branch changes, and not main's lockfile change", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, base, head, git, dir }) => {
      const consumer = "packages/consumer/src/branch.ts";
      mkdirSync(join(dir, "packages/consumer/src"), { recursive: true });
      writeFileSync(join(dir, consumer), "branch\n");
      git("add", consumer);
      git("commit", "-qs", "-m", "Branch changes the consumer too");
      const pushed = git("rev-parse", "HEAD");
      advanceMain({ git, dir, base }, ["pnpm-lock.yaml"]);
      git("cherry-pick", head, pushed);
      const result = invoke(ref(git("rev-parse", "HEAD"), pushed));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks).toEqual([
        ...cheap(consumer, source),
        english(consumer, source),
        ["--filter", "...@waitron/consumer", "--filter", "...@waitron/source", "typecheck"],
      ]);
    });
  });
  it("checks a change the branch had pushed and drops in a rebase", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, base, head, git, dir }) => {
      const dropped = "packages/ui/src/index.ts";
      mkdirSync(join(dir, "packages/ui/src"), { recursive: true });
      writeFileSync(join(dir, dropped), "branch\n");
      git("add", dropped);
      git("commit", "-qs", "-m", "Branch changes the UI package");
      const pushed = git("rev-parse", "HEAD");
      advanceMain({ git, dir, base });
      git("cherry-pick", head);
      const result = invoke(ref(git("rev-parse", "HEAD"), pushed));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks).toEqual([
        ...cheap(source),
        english(source, dropped),
        ["--filter", "...@waitron/source", "--filter", "...@waitron/ui", "typecheck"],
      ]);
    });
  });
  it.each([
    ["an existing", (head) => head],
    ["a new", () => zero],
  ])(
    "scopes %s ref from the fetched origin/main even if the ref moves after the fetch",
    (_kind, remoteTip) => {
      fixture("packages/source/src/index.ts", ({ invoke, ref, base, head, git, dir }) => {
        advanceMain({ git, dir, base });
        git("cherry-pick", head);
        moveOriginMainAfterFirstRead(dir, base);
        const result = invoke(ref(git("rev-parse", "HEAD"), remoteTip(head)));
        expect(result.status, result.stdout + result.stderr).toBe(0);
        expect(existsSync(join(dir, "origin-main-moved"))).toBe(true);
        expect(result.checks).toEqual([...checks, ["--filter", "...@waitron/source", "typecheck"]]);
      });
    },
  );
  it("still refuses the branch's own unsigned commit after a rebase, naming it and not main's", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, head, git, dir, ...repo }) => {
      const { main } = rebaseOntoUnsignedMain({ head, git, dir, ...repo });
      writeFileSync(join(dir, "packages/source/src/index.ts"), "unsigned\n");
      git("commit", "-qam", "Branch change without a sign-off");
      const unsigned = git("rev-parse", "HEAD");
      const result = invoke(ref(unsigned, head));
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain(unsigned.slice(0, 7));
      expect(result.stdout).not.toContain(main.slice(0, 7));
      expect(result.calls).toEqual([]);
    });
  });
  it("refuses an unsigned commit in the range when there is no origin/main to leave it out by", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, head, git, ...repo }) => {
      const { main, rebased } = rebaseOntoUnsignedMain({ head, git, ...repo });
      git("--git-dir", repo.remote, "update-ref", "-d", "refs/heads/main");
      git("update-ref", "-d", "refs/remotes/origin/main");
      const result = invoke(ref(rebased, head));
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain(main.slice(0, 7));
      expect(result.calls).toEqual([]);
    });
  });
  it("refuses an unsigned commit placed on a local origin/main the remote never had", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, base, head, git, dir }) => {
      git("checkout", "-q", "--detach", base);
      mkdirSync(join(dir, "packages/consumer/src"), { recursive: true });
      writeFileSync(join(dir, "packages/consumer/src/index.ts"), "forged\n");
      git("add", "packages/consumer/src/index.ts");
      git("commit", "-q", "-m", "Unsigned commit on a hand-made origin/main");
      const forged = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/main", forged);
      git("cherry-pick", head);
      const result = invoke(ref(git("rev-parse", "HEAD"), base));
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain(forged.slice(0, 7));
      expect(result.calls).toEqual([]);
    });
  });
  it("checks every commit in the range when origin/main cannot be refreshed", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, head, git, dir, ...repo }) => {
      const { main, rebased } = rebaseOntoUnsignedMain({ head, git, dir, ...repo });
      git("remote", "set-url", "origin", join(dir, "no-such-remote"));
      const result = invoke(ref(rebased, head));
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("could not refresh origin/main");
      expect(result.stdout).toContain(main.slice(0, 7));
      expect(result.calls).toEqual([]);
    });
  });
  it("gives up on a fetch that outlasts its deadline and checks every commit in the range", () => {
    fixture("packages/source/src/index.ts", ({ invoke, ref, head, git, dir, ...repo }) => {
      const { main, rebased } = rebaseOntoUnsignedMain({ head, git, dir, ...repo });
      git("config", "remote.origin.uploadpack", "sleep 60 #");
      const started = Date.now();
      const result = invoke(ref(rebased, head), { WAITRON_PRE_PUSH_FETCH_SECONDS: "1" });
      expect(Date.now() - started).toBeLessThan(HOOK_TIMEOUT_MS);
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("could not refresh origin/main");
      expect(result.stdout).toContain(main.slice(0, 7));
      expect(result.calls).toEqual([]);
    });
  });
  it("offers the --no-verify skip to the owner only, never to an agent", () => {
    fixture(
      "packages/source/src/index.ts",
      ({ invoke }) => {
        const result = invoke();
        expect(result.status).not.toBe(0);
        const skipLines = result.stdout.split("\n").filter((line) => line.includes("--no-verify"));
        expect(skipLines).toHaveLength(1);
        expect(skipLines[0]).toContain("owner only");
        expect(skipLines[0]).toContain("in an emergency");
        expect(skipLines[0]).toContain("agents never");
      },
      { fail: "lint" },
    );
  });
  it.each(["--frozen-lockfile", "format:check", "lint", "English-only check", "typecheck"])(
    "blocks a failed %s check",
    (fail) => {
      fixture(
        "packages/source/src/index.ts",
        ({ invoke }) => {
          const result = invoke();
          expect(result.status).not.toBe(0);
          expect(result.stdout).toContain("pre-push BLOCKED");
          const index = [
            "--frozen-lockfile",
            "format:check",
            "lint",
            "English-only check",
            "typecheck",
          ].indexOf(fail);
          expect(result.checks).toEqual(
            [...checks, ["--filter", "...@waitron/source", "typecheck"]].slice(0, index + 1),
          );
        },
        { fail },
      );
    },
  );
  it("refuses an empty scoped selection before claiming typechecks passed", () => {
    fixture(
      "packages/source/src/index.ts",
      ({ invoke }) => {
        const result = invoke();
        expect(result.status).not.toBe(0);
        expect(result.stdout + result.stderr).toContain("no workspace member was selected");
        expect(result.checks).toEqual(checks);
      },
      { emptySelection: true },
    );
  });
});

describe("brand selection", () => {
  it("typechecks brand readers without their dependents", () => {
    fixture("packages/ui/brand/logo.svg", ({ invoke }) => {
      const result = invoke();
      expect(result.status, result.stderr).toBe(0);
      const typecheck = result.calls.find((args) => args.at(-1) === "typecheck");
      expect(typecheck.join(" ")).toBe(
        "--filter @waitron/dashboard --filter @waitron/setup --filter @waitron/till --filter @waitron/ui typecheck",
      );
      expect(result.stdout).toContain("brand readers");
    });
  });

  it("retains the source package when a rebase moves an already pushed file into brand", () => {
    fixture("packages/source/src/index.ts", ({ invoke, git, base, head, ref, dir }) => {
      advanceMain({ git, dir, base });
      git("cherry-pick", head);
      mkdirSync(join(dir, "packages/ui/brand"), { recursive: true });
      git("mv", "packages/source/src/index.ts", "packages/ui/brand/logo.svg");
      git("commit", "-qs", "-m", "Move to brand");
      const result = invoke(ref(git("rev-parse", "HEAD"), head));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.checks.at(-1)).toEqual([
        "--filter",
        "...@waitron/source",
        "--filter",
        "...@waitron/ui",
        "typecheck",
      ]);
    });
  });

  it("retains the source package when a file moves into brand", () => {
    fixture("packages/source/src/index.ts", ({ invoke, git, head, ref, dir }) => {
      mkdirSync(join(dir, "packages/ui/brand"), { recursive: true });
      git("mv", "packages/source/src/index.ts", "packages/ui/brand/logo.svg");
      git("commit", "-qs", "-m", "Move to brand");
      const result = invoke(ref(git("rev-parse", "HEAD"), head));
      expect(result.status, result.stderr).toBe(0);
      expect(result.calls.find((args) => args.at(-1) === "typecheck")).toContain(
        "...@waitron/source",
      );
    });
  });
});
