import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { expect, test, vi } from "vitest";
import { runTypecheck } from "./typecheck.mjs";
import { workspaceMembers } from "./workspace-members.mjs";

vi.mock("node:fs/promises", { spy: true });
vi.mock("node:child_process", { spy: true });
vi.mock("node:os", { spy: true });

const root = resolve(import.meta.dirname, "..");
const launcher = pathToFileURL(join(root, "scripts/typecheck.mjs")).href;
const typecheckScript = (member) =>
  JSON.parse(readFileSync(join(root, member, "package.json"), "utf8")).scripts?.typecheck;

const pausedCompiler = `#!/bin/sh
printf 'start %s\\n' "$FAKE_COMPILER_EXIT" >> "$FAKE_COMPILER_EVENTS"
printf 'compiler: ["%s","%s","%s"]\\n' "$1" "$2" "$3"
IFS= read -r done
printf 'end %s\\n' "$FAKE_COMPILER_EXIT" >> "$FAKE_COMPILER_EVENTS"
exit "$FAKE_COMPILER_EXIT"
`;

function compilerFixture(cwd, nativeProgram = pausedCompiler) {
  const modules = join(cwd, "node_modules");
  const typescript = join(modules, "typescript");
  const native = join(modules, "@typescript", `typescript-darwin-${process.arch}`);
  mkdirSync(join(typescript, "bin"), { recursive: true });
  mkdirSync(join(native, "lib"), { recursive: true });
  writeFileSync(join(typescript, "package.json"), JSON.stringify({ bin: { tsc: "bin/tsc" } }));
  writeFileSync(join(typescript, "bin", "tsc"), "process.exit(23);\n");
  writeFileSync(join(native, "package.json"), "{}");
  writeFileSync(join(native, "lib", "tsc"), nativeProgram, { mode: 0o755 });
}

function startCompiler(
  cwd,
  lockFile,
  exitCode,
  watch = false,
  name = "@waitron/server",
  freeGiB = 23,
) {
  if (watch) {
    mkdirSync(join(cwd, "node_modules"), { recursive: true });
    symlinkSync(
      realpathSync(join(root, "apps/server/node_modules/typescript")),
      join(cwd, "node_modules/typescript"),
    );
    writeFileSync(
      join(cwd, "tsconfig.json"),
      '{"files":["input.ts"],"compilerOptions":{"types":[]}}',
    );
    writeFileSync(join(cwd, "input.ts"), "export const input: number = 1;\n");
  } else {
    compilerFixture(cwd);
  }
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ name }));
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
      import { runTypecheck } from ${JSON.stringify(launcher)};
      const [, lockFile, ...args] = process.argv;
      process.exitCode = await runTypecheck(args, { lockFile, freeMemory: () => ${freeGiB} * 1024 ** 3 });
    `,
      lockFile,
      "--noEmit",
      "--pretty",
      "false",
      ...(watch ? ["--watch"] : []),
    ],
    {
      cwd,
      detached: watch,
      env: {
        ...process.env,
        FAKE_COMPILER_EXIT: String(exitCode),
        FAKE_COMPILER_EVENTS: join(dirname(lockFile), "compiler-events"),
      },
    },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  return { child, closed: once(child, "close"), stdout: () => stdout, stderr: () => stderr };
}

function stopWatch(child) {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

// Linux CI checks the launcher and routing. macOS also exercises the native file lock.
test.runIf(process.platform === "darwin").each([false, true])(
  "below 24 GiB keeps the second checkout waiting for the first compiler (wrapper cancelled: %s)",
  async (cancelled) => {
    const dir = mkdtempSync(join(tmpdir(), "wt-typecheck-"));
    const lockFile = join(dir, "slot");
    const first = startCompiler(join(dir, "a"), lockFile, 2, cancelled);
    const ready = 'compiler: ["--noEmit","--pretty","false"]';
    const wait = { timeout: 5000 };
    let second;
    try {
      const firstReady = cancelled ? "Found 0 errors. Watching for file changes." : ready;
      await vi.waitFor(() => expect(first.stdout()).toContain(firstReady), wait);
      if (cancelled) {
        const exit = once(first.child, "exit");
        expect(first.child.kill("SIGKILL")).toBe(true);
        expect(await exit).toEqual([null, "SIGKILL"]);
        expect(
          spawnSync("/usr/bin/lockf", ["-k", "-t", "0", lockFile, "/usr/bin/true"]).status,
        ).toBe(75);
      }
      second = startCompiler(join(dir, "b"), lockFile, 0);
      await vi.waitFor(
        () => expect(second.stderr() + second.stdout()).toMatch(/Waiting for|compiler:/),
        wait,
      );
      expect(second.stdout()).toBe("");
      expect(second.stderr()).toContain(`Waiting for the Waitron typecheck slot at ${lockFile}`);
      if (cancelled) stopWatch(first.child);
      else {
        // Give an unlocked waiter time to start before recording the holder's exit.
        await delay(1000);
        first.child.stdin.end();
      }
      expect(await first.closed).toEqual(cancelled ? [null, "SIGKILL"] : [2, null]);
      await vi.waitFor(() => expect(second.stdout()).toContain(ready), wait);
      second.child.stdin.end();
      expect(await second.closed).toEqual([0, null]);
      if (!cancelled) {
        expect(readFileSync(join(dir, "compiler-events"), "utf8")).toBe(
          "start 2\nend 2\nstart 0\nend 0\n",
        );
      }
    } finally {
      if (cancelled) stopWatch(first.child);
      else first.child.stdin.end();
      second?.child.stdin.end();
      await Promise.allSettled([first.closed, second?.closed]);
      rmSync(dir, { recursive: true });
    }
  },
  20_000, // Three 5-second waits, a 1-second hold, and time to start and stop the compilers.
);

test.runIf(process.platform === "darwin").each([0, 1])(
  "at 24 GiB runs two Servers and admits the third when slot %i frees",
  async (released) => {
    const dir = mkdtempSync(join(tmpdir(), "wt-typecheck-"));
    const runs = [];
    const wait = { timeout: 5000 };
    try {
      for (const id of [1, 2, 3]) {
        const run = startCompiler(
          join(dir, String(id)),
          join(dir, "slot"),
          id,
          false,
          "@waitron/server",
          24,
        );
        runs.push(run);
        await vi.waitFor(
          () => expect(run.stdout() + run.stderr()).toMatch(/compiler:|Waiting/),
          wait,
        );
        if (id < 3) expect(run.stdout()).toContain("compiler:");
        else expect(run.stderr()).toContain("Waiting for");
      }
      runs[released].child.stdin.end();
      expect(await runs[released].closed).toEqual([released + 1, null]);
      await vi.waitFor(() => expect(runs[2].stdout()).toContain("compiler:"), wait);
      expect(readFileSync(join(dir, "compiler-events"), "utf8")).toBe(
        `start 1\nstart 2\nend ${released + 1}\nstart 3\n`,
      );
    } finally {
      for (const run of runs) run.child.stdin.end();
      await Promise.allSettled(runs.map((run) => run.closed));
      rmSync(dir, { recursive: true });
    }
  },
  25_000,
);

test.runIf(process.platform === "darwin")(
  "UI starts alongside Server while Shared waits for UI",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "wt-typecheck-"));
    const lockFile = join(dir, "slot");
    const server = startCompiler(join(dir, "a"), lockFile, 1);
    const wait = { timeout: 5000 };
    let ui;
    let shared;
    try {
      await vi.waitFor(() => expect(server.stdout()).toContain("compiler:"), wait);
      ui = startCompiler(join(dir, "b"), lockFile, 2, false, "@waitron/ui");
      await vi.waitFor(() => expect(ui.stdout() + ui.stderr()).toMatch(/compiler:|Waiting/), wait);
      expect(ui.stdout()).toContain("compiler:");
      shared = startCompiler(join(dir, "c"), lockFile, 3, false, "@waitron/shared", 24);
      await vi.waitFor(() => expect(shared.stderr()).toContain("Waiting for"), wait);
      ui.child.stdin.end();
      expect(await ui.closed).toEqual([2, null]);
      await vi.waitFor(() => expect(shared.stdout()).toContain("compiler:"), wait);
      shared.child.stdin.end();
      expect(await shared.closed).toEqual([3, null]);
      server.child.stdin.end();
      expect(await server.closed).toEqual([1, null]);
      expect(readFileSync(join(dir, "compiler-events"), "utf8")).toBe(
        "start 1\nstart 2\nend 2\nstart 3\nend 3\nend 1\n",
      );
    } finally {
      for (const run of [server, ui, shared]) run?.child.stdin.end();
      await Promise.allSettled([server.closed, ui?.closed, shared?.closed]);
      rmSync(dir, { recursive: true });
    }
  },
  25_000,
);

test("Server retries unavailable and low Mac readings before taking the extra slot", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "wt-typecheck-cli-"));
  const lockFile = join(cwd, "slot");
  const warning = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    compilerFixture(cwd, "#!/bin/sh\nexit 23\n");
    writeFileSync(join(cwd, "package.json"), '{"name":"@waitron/server"}');
    vi.mocked(totalmem).mockReturnValue(32 * 1024 ** 3);
    const readings = [
      [1, "System-wide memory free percentage: 80%"],
      [0, "unknown"],
      [0, "System-wide memory free percentage: 74%"],
      [0, "System-wide memory free percentage: 76%"],
    ];
    const real = await vi.importActual("node:child_process");
    vi.mocked(spawnSync).mockImplementation((command, args, options) => {
      if (command !== "/usr/bin/memory_pressure") return real.spawnSync(command, args, options);
      expect(args).toEqual(["-Q"]);
      const [status, stdout] = readings.shift();
      return { status, stdout };
    });
    for (let i = 0; i < readings.length; i++)
      vi.mocked(open).mockRejectedValueOnce({ code: "EAGAIN" });
    expect(await runTypecheck([], { cwd, platform: "darwin", lockFile })).toBe(23);
    expect(vi.mocked(open).mock.calls.map(([file]) => file)).toEqual([
      lockFile,
      lockFile,
      lockFile,
      lockFile,
      `${lockFile}.second`,
    ]);
    expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Waiting for"));
  } finally {
    vi.mocked(open).mockReset();
    vi.mocked(totalmem).mockReset();
    vi.mocked(spawnSync).mockReset();
    warning.mockRestore();
    rmSync(cwd, { recursive: true });
  }
}, 10_000);

test("a denied second slot waits for the original Server lock", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "wt-typecheck-cli-"));
  const lockFile = join(cwd, "slot");
  const warning = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    compilerFixture(cwd, "#!/bin/sh\nexit 23\n");
    writeFileSync(join(cwd, "package.json"), '{"name":"@waitron/server"}');
    vi.mocked(open)
      .mockRejectedValueOnce({ code: "EAGAIN" })
      .mockRejectedValueOnce({ code: "EACCES" });
    expect(
      await runTypecheck([], {
        cwd,
        platform: "darwin",
        lockFile,
        freeMemory: () => 24 * 1024 ** 3,
      }),
    ).toBe(23);
    expect(vi.mocked(open).mock.calls.map(([file]) => file)).toEqual([
      lockFile,
      `${lockFile}.second`,
      lockFile,
    ]);
    expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Waiting for"));
  } finally {
    vi.mocked(open).mockReset();
    warning.mockRestore();
    rmSync(cwd, { recursive: true });
  }
});

test.each([
  ["linux", null, null, undefined, undefined],
  ["darwin", "EAGAIN", "Waiting for the Waitron typecheck slot", undefined, "8GiB"],
  ["darwin", "EAGAIN", "Waiting for", undefined, "8GiB", "@waitron/ui"],
  ["darwin", "EPERM", "Running without the lock", "6GiB", "6GiB"],
  ["darwin", "EACCES", "Running without the lock", undefined, "8GiB"],
  ["darwin", "EACCES", "Running without the lock", undefined, "8GiB", "@waitron/ui"],
  ["darwin", "EROFS", null, undefined, "8GiB"],
])(
  "returns the compiler status on %s when opening the slot gives %s (case %#)",
  async (platform, refusal, message, override, memoryTarget, name = "@waitron/server") => {
    const cwd = mkdtempSync(join(tmpdir(), "wt-typecheck-cli-"));
    const lockFile = join(cwd, "slot");
    const warning = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      vi.stubEnv("GOMEMLIMIT", override);
      compilerFixture(
        cwd,
        `#!/bin/sh\n[ "$GOMEMLIMIT" = "${memoryTarget}" ] || exit 24\nexit 23\n`,
      );
      writeFileSync(join(cwd, "package.json"), JSON.stringify({ name }));
      if (refusal)
        vi.mocked(open).mockRejectedValueOnce(Object.assign(new Error(refusal), { code: refusal }));
      const freeMemory = () => (name === "@waitron/ui" ? 24 * 1024 ** 3 : 0);
      const check = runTypecheck(["--noEmit"], { cwd, platform, lockFile, freeMemory });
      if (refusal === "EROFS") await expect(check).rejects.toMatchObject({ code: "EROFS" });
      else expect(await check).toBe(23);
      if (refusal) {
        const expected = name === "@waitron/ui" ? `${lockFile}.other` : lockFile;
        expect(vi.mocked(open).mock.calls[0][0]).toBe(expected);
        if (refusal === "EAGAIN") expect(vi.mocked(open).mock.calls[1][0]).toBe(expected);
        if (refusal === "EACCES")
          expect(warning).toHaveBeenCalledWith(expect.stringContaining(`at ${expected}. Running`));
      }
      if (message)
        expect(warning).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(message));
      else expect(warning).not.toHaveBeenCalled();
    } finally {
      vi.mocked(open).mockReset();
      vi.unstubAllEnvs();
      warning.mockRestore();
      rmSync(cwd, { recursive: true });
    }
  },
);

test("all workspace member typechecks take the same route", () => {
  const members = workspaceMembers().filter(({ dir }) => typecheckScript(dir));
  expect(members.find(({ dir }) => dir === "apps/server")?.name).toBe("@waitron/server");
  expect(members.length).toBeGreaterThan(1);
  for (const { dir } of members) {
    for (const command of typecheckScript(dir).split(" && ")) {
      expect(command, dir).toMatch(/^node \.\.\/\.\.\/scripts\/typecheck\.mjs --noEmit\b/);
    }
  }
});
