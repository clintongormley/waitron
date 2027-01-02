import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bundle } from "../bundle-node.mjs";

const BOX = dirname(fileURLToPath(import.meta.url));
const SPAWN_TIMEOUT_MS = 20_000;
vi.setConfig({ testTimeout: SPAWN_TIMEOUT_MS + 10_000 });

// The USB drive module's set and the system update's set sit behind links, box/storage and
// box/system-update, that build.sh makes and waitron.sh renames over to switch sets. A module whose
// entry check compares the path as typed answers nothing when started through it.
describe("a host module run through a linked folder", () => {
  let scratch;
  let linked;
  beforeAll(() => {
    // Resolved first, so the only link on the way is the one under test (macOS's /var is another).
    scratch = realpathSync(mkdtempSync(join(tmpdir(), "host-entry-")));
    linked = join(scratch, "storage");
    symlinkSync(BOX, linked);
  });
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  const run = (module, input = "") =>
    spawnSync(process.execPath, [join(linked, module)], {
      input,
      encoding: "utf8",
      timeout: SPAWN_TIMEOUT_MS,
    });

  it.each(["storage-host.mjs", "network-host.mjs", "name-tag-host.mjs", "system/system-host.mjs"])(
    "%s answers a request it cannot read",
    (module) => {
      const child = run(module, "not a request\n");
      expect(child.status).toBe(0);
      expect(JSON.parse(child.stdout)).toEqual({ ok: false, reason: "request_invalid" });
    },
  );

  it("bundling the disk reader into the installer does not run box startup", () => {
    const outfile = join(scratch, "installer-disk-inspection.mjs");
    bundle([{ entry: join(BOX, "../../apps/server/src/installer-disk-inspection.ts"), outfile }], {
      run: (tool, args) =>
        execFileSync(join(BOX, "../../apps/server/node_modules/.bin", tool), args),
    });
    const child = spawnSync(process.execPath, [outfile], {
      // Empty: Stripe's SDK, in this bundle, writes a hint to stderr under Claude Code.
      env: {},
      encoding: "utf8",
      timeout: SPAWN_TIMEOUT_MS,
    });
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toBe('{"status":"unavailable"}\n');
    expect(child.stderr).toBe("");
  });

  it("disk-start.mjs refuses to start without root and a mode", () => {
    const child = run("disk-start.mjs");
    expect(child.status).toBe(1);
    expect(child.stderr).toContain("disk_start.refused");
  });
});

describe("host module entry checks", () => {
  // Weaker than its name: reads source text, one line at a time.
  it("compare the resolved real path of the script node was given, never its path as typed", () => {
    const checks = readdirSync(BOX, { recursive: true })
      .filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs"))
      .flatMap((name) =>
        readFileSync(join(BOX, name), "utf8")
          .split("\n")
          .filter((line) => line.includes("process.argv[1]") && line.includes("import.meta.url"))
          .map((line) => ({ name, line })),
      );
    expect(checks.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        "disk-start.mjs",
        "installer-return.mjs",
        "name-tag-host.mjs",
        "network-change.mjs",
        "network-host.mjs",
        "storage-host.mjs",
        join("system", "services.mjs"),
        join("system", "system-host.mjs"),
        join("system", "update.mjs"),
        join("upgrades", "cli.mjs"),
      ]),
    );
    expect(
      checks.filter(
        ({ line }) =>
          !line.includes("realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)"),
      ),
    ).toEqual([]);
  });
});

it.each([
  "installer-return.mjs",
  "installer-hardware.mjs",
  "disk-start.mjs",
  "name-tag-host.mjs",
  "network-host.mjs",
  "network-change.mjs",
  "storage-host.mjs",
  "system/update.mjs",
  "system/services.mjs",
  "system/system-host.mjs",
])("%s loads under the system Node without built-in SQLite", (module) => {
  const child = spawnSync(
    process.execPath,
    ["--no-experimental-sqlite", "--input-type=module", "-e", `import "./${module}"`],
    { cwd: BOX, encoding: "utf8", timeout: SPAWN_TIMEOUT_MS },
  );
  expect(child.status, child.stderr).toBe(0);
});
