/**
 * Only the allowed files name the box's spare file, its release marker, or the functions that
 * delete and write the spare: the start on a nearly full disk (`node-entry.ts`) releases it; a
 * start with room (`node-entry.ts`) writes it back with `topUpSpare`, and the running box
 * (`boot.ts`) through `spareRestorer`, whose `restoreSpare` closure only the free-space watch and
 * Box status's Free button receive. Each allowed file must still name its entry. Reading the
 * marker (`spareReleased`) is not guarded: it changes nothing, and an options field of that name
 * would match it.
 *
 * Weaker than its name: it reads TEXT — a non-test `.ts` file under `apps/<app>/src` or
 * `packages/<package>/src` naming `SPARE_SPACE_FILE`, `"spare-space"` in any quotes,
 * `SPARE_SPACE_RELEASED_FILE`, `"spare-space.released"` in any quotes, `releaseSpare`,
 * `topUpSpare`, `spareRestorer` or `restoreSpare` — so a path built another way, or a function
 * reached under another name, escapes it.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

const NAMES: ReadonlyArray<{ pattern: RegExp; allowed: readonly string[] }> = [
  {
    pattern: /\bSPARE_SPACE_FILE\b|["'`]spare-space["'`]/,
    allowed: [
      "apps/server/src/spare-space.ts",
      "packages/provisioning/src/index.ts",
      "packages/provisioning/src/environment-recovery-move.ts", // Names them only to leave them in place.
      "packages/provisioning/src/go-live-swap.ts", // Names them only to leave them in place.
      "packages/store/src/state-layout.ts",
      "packages/handover/src/manifest.ts", // Declares names; writes nothing.
    ],
  },
  {
    pattern: /\breleaseSpare\b/,
    allowed: ["apps/server/src/node-entry.ts", "apps/server/src/spare-space.ts"],
  },
  {
    pattern: /\bSPARE_SPACE_RELEASED_FILE\b|["'`]spare-space\.released["'`]/,
    allowed: [
      "apps/server/src/spare-space.ts",
      "packages/provisioning/src/index.ts",
      "packages/provisioning/src/environment-recovery-move.ts", // Names them only to leave them in place.
      "packages/provisioning/src/go-live-swap.ts", // Names them only to leave them in place.
      "packages/store/src/state-layout.ts",
      "packages/handover/src/manifest.ts", // Declares names; writes nothing.
    ],
  },
  {
    pattern: /\btopUpSpare\b/,
    allowed: ["apps/server/src/node-entry.ts", "apps/server/src/spare-space.ts"],
  },
  {
    pattern: /\bspareRestorer\b/,
    allowed: ["apps/server/src/boot.ts", "apps/server/src/spare-space.ts"],
  },
  {
    pattern: /\brestoreSpare\b/,
    allowed: [
      "apps/server/src/boot.ts",
      "apps/server/src/free-space-now.ts",
      "apps/server/src/free-space-watch.ts",
    ],
  },
];

function sourceFilesIn(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) out.push(...sourceFilesIn(full));
    else if (stats.isFile() && entry.endsWith(".ts") && !entry.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

function srcRoots(): string[] {
  const roots: string[] = [];
  for (const top of ["apps", "packages"]) {
    for (const entry of readdirSync(join(ROOT, top))) {
      const src = join(ROOT, top, entry, "src");
      try {
        if (statSync(src).isDirectory()) roots.push(src);
      } catch {
        // A package with no src folder has nothing to scan.
      }
    }
  }
  return roots;
}

/** Each file that names a guarded name without being allowed to, with the name's pattern. */
function strays(files: ReadonlyArray<{ path: string; text: string }>): string[] {
  const found: string[] = [];
  for (const { path, text } of files) {
    for (const { pattern, allowed } of NAMES) {
      if (pattern.test(text) && !allowed.includes(path)) found.push(`${path}: ${pattern.source}`);
    }
  }
  return found.sort();
}

describe("the spare file guard (weaker than its name: reads text)", () => {
  it("only the allowed files name the spare file or delete or write it", () => {
    const files = srcRoots()
      .flatMap(sourceFilesIn)
      .map((file) => ({
        path: relative(ROOT, file).split(sep).join("/"),
        text: readFileSync(file, "utf8"),
      }));
    expect(strays(files)).toEqual([]);
    // Each allowed file still names its entry, so a file that stops using a name loses its pass.
    for (const { pattern, allowed } of NAMES) {
      for (const path of allowed) {
        expect(
          files.some((file) => file.path === path && pattern.test(file.text)),
          `${path}: ${pattern.source}`,
        ).toBe(true);
      }
    }
  });

  it("passes each allowed file's legitimate use and refuses the same use elsewhere", () => {
    const releases = 'import { releaseSpare } from "./spare-space.js";';
    const tops = 'import { SPARE_SPACE_BYTES, topUpSpare } from "./spare-space.js";';
    expect(
      strays([
        { path: "apps/server/src/node-entry.ts", text: releases },
        { path: "apps/server/src/node-entry.ts", text: tops },
        {
          path: "packages/store/src/state-layout.ts",
          text: 'export const SPARE_SPACE_FILE = "spare-space";',
        },
        {
          path: "packages/handover/src/manifest.ts",
          text: 'const entries = ["spare-space", "spare-space.released"];',
        },
      ]),
    ).toEqual([]);
    expect(
      strays([
        { path: "apps/server/src/free-space-now.ts", text: releases },
        { path: "apps/server/src/first-setup-entry.ts", text: releases },
        { path: "apps/server/src/first-setup-entry.ts", text: tops },
        { path: "apps/server/src/start-space.ts", text: 'join(stateDir, "spare-space")' },
        {
          path: "apps/server/src/unlisted-write.ts",
          text: 'await writeFile(join(stateDir, "spare-space"), "control");',
        },
      ]),
    ).toEqual([
      "apps/server/src/first-setup-entry.ts: \\breleaseSpare\\b",
      "apps/server/src/first-setup-entry.ts: \\btopUpSpare\\b",
      "apps/server/src/free-space-now.ts: \\breleaseSpare\\b",
      "apps/server/src/start-space.ts: \\bSPARE_SPACE_FILE\\b|[\"'`]spare-space[\"'`]",
      "apps/server/src/unlisted-write.ts: \\bSPARE_SPACE_FILE\\b|[\"'`]spare-space[\"'`]",
    ]);
  });

  it("passes the start's release, the running box's write-back and a marker option, and refuses them elsewhere", () => {
    expect(
      strays([
        {
          path: "apps/server/src/node-entry.ts",
          text: 'import { releaseSpare, topUpSpare } from "./spare-space.js";',
        },
        {
          path: "apps/server/src/boot.ts",
          text: 'import { spareReleased, spareRestorer } from "./spare-space.js";',
        },
        {
          path: "apps/server/src/disk-full-state.ts",
          text: "spareReleased?: () => Promise<boolean>;",
        },
      ]),
    ).toEqual([]);
    expect(
      strays([
        {
          path: "apps/server/src/boot.ts",
          text: 'import { topUpSpare } from "./spare-space.js";',
        },
        {
          path: "apps/server/src/free-space-watch.ts",
          text: 'import { spareRestorer } from "./spare-space.js";',
        },
        { path: "apps/server/src/start-space.ts", text: 'join(stateDir, "spare-space.released")' },
        { path: "apps/server/src/backup-sweep.ts", text: "join(stateDir, `spare-space`)" },
        {
          path: "apps/server/src/backup-staging-turn.ts",
          text: "join(stateDir, `spare-space.released`)",
        },
        { path: "apps/server/src/backup-run.ts", text: "watch({ restoreSpare })" },
      ]),
    ).toEqual([
      "apps/server/src/backup-run.ts: \\brestoreSpare\\b",
      "apps/server/src/backup-staging-turn.ts: \\bSPARE_SPACE_RELEASED_FILE\\b|[\"'`]spare-space\\.released[\"'`]",
      "apps/server/src/backup-sweep.ts: \\bSPARE_SPACE_FILE\\b|[\"'`]spare-space[\"'`]",
      "apps/server/src/boot.ts: \\btopUpSpare\\b",
      "apps/server/src/free-space-watch.ts: \\bspareRestorer\\b",
      "apps/server/src/start-space.ts: \\bSPARE_SPACE_RELEASED_FILE\\b|[\"'`]spare-space\\.released[\"'`]",
    ]);
  });
});
