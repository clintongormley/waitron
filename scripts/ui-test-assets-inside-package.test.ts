import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Contract: no file under `src` or `test` in `packages/ui` or `packages/ui-core` names a file outside
 * its own package by a relative path written as one string literal in `new URL(…, import.meta.url)`,
 * a static `import … from`, a bare `import`, an `export … from` or an `import(…)`; a query such
 * as `?url`, `?raw` or `?inline` is dropped before the path is resolved. Stryker runs each package's
 * tests in a copy of the package under `.stryker-tmp/`, where such a path names nothing and the
 * nightly mutation run's first test run fails.
 *
 * Weaker than its name: it reads `.ts` files under those two packages' `src` and `test` only, so
 * their root files (such as `vitest.config.ts`), `packages/ui/demo`, `.mjs` files and every other
 * package go unread. A path held in a variable, a `fetch(…)`, an `import.meta.glob(…)`, an
 * `import(…)` with a second argument, `vi.mock`, `vi.importActual`, `import.meta.resolve` and a
 * path that climbs out and back in under the package's own folder are invisible to it. It also
 * refuses such a path written in a comment, in a string, or in an `import type`.
 */

const repoRoot = join(import.meta.dirname, "..");
const packageRoot = join(repoRoot, "packages/ui");
const ROOTS = ["src", "test"];

const RELATIVE = String.raw`(\.{1,2}\/[^"'\`]*)`;
const RELATIVE_TARGETS = [
  new RegExp(
    String.raw`new\s+URL\(\s*(["'\`])${RELATIVE}\1\s*,\s*import\.meta\.url\s*,?\s*\)`,
    "g",
  ),
  new RegExp(String.raw`\b(?:import|export)\b[^;"'\`]*?\bfrom\s*(["'])${RELATIVE}\1`, "g"),
  new RegExp(String.raw`\bimport\s*(["'])${RELATIVE}\1`, "g"),
  new RegExp(String.raw`\bimport\(\s*(["'\`])${RELATIVE}\1\s*\)`, "g"),
];

/**
 * Each relative target in `source`, read as `file`, that resolves outside `root` once any `?query`
 * is dropped, in source order.
 */
export function escapingTargets(file: string, source: string, root: string): string[] {
  return RELATIVE_TARGETS.flatMap((pattern) => [...source.matchAll(pattern)])
    .sort((a, b) => a.index - b.index)
    .map((match) => match[2]!)
    .filter((target) => {
      const landed = relative(root, resolve(dirname(file), target.split("?")[0]!));
      return landed === ".." || landed.startsWith(`..${sep}`);
    });
}

function tsFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return tsFilesIn(full);
    return entry.isFile() && entry.name.endsWith(".ts") ? [full] : [];
  });
}

describe("ui and ui-core test assets stay inside their own package", () => {
  it("refuses a relative URL that climbs out of the package", () => {
    const file = join(packageRoot, "src/test-helpers.ts");
    const source =
      'const f = new URL(\n  "../../../apps/server/src/assets/x.ttf",\n  import.meta.url,\n);';
    expect(escapingTargets(file, source, packageRoot)).toEqual([
      "../../../apps/server/src/assets/x.ttf",
    ]);
  });

  it("accepts a relative URL that stays inside the package", () => {
    const file = join(packageRoot, "src/test-helpers.ts");
    const source =
      'new URL("../test/fonts/phone.ttf", import.meta.url); new URL("./x.png", import.meta.url)';
    expect(escapingTargets(file, source, packageRoot)).toEqual([]);
  });

  it("refuses a relative import that climbs out of the package, query and all", () => {
    const file = join(packageRoot, "src/test-helpers.ts");
    const source = [
      'import fontUrl from "../../../apps/server/src/assets/invoice-noto-sans.ttf?url";',
      'import "../../shared/src/side-effect.js";',
      'export { a } from "../../shared/src/a.js";',
      "export * from '../../shared/src/b.js';",
      'const c = await import("../../shared/src/c.js");',
      'import type {\n  D,\n} from "../../shared/src/d.js";',
      'import raw from "../../../apps/server/x.svg?raw";',
      'import inline from "../../../apps/server/y.png?inline";',
    ].join("\n");
    expect(escapingTargets(file, source, packageRoot)).toEqual([
      "../../../apps/server/src/assets/invoice-noto-sans.ttf?url",
      "../../shared/src/side-effect.js",
      "../../shared/src/a.js",
      "../../shared/src/b.js",
      "../../shared/src/c.js",
      "../../shared/src/d.js",
      "../../../apps/server/x.svg?raw",
      "../../../apps/server/y.png?inline",
    ]);
  });

  it("accepts relative imports that stay inside the package, and package names", () => {
    const file = join(packageRoot, "src/components/wt-thing.ts");
    const source = [
      'import { x } from "./wt-button.js";',
      'import svg from "../assets/x.svg?raw";',
      'export { y } from "../test-helpers.js";',
      'const z = await import("./wt-lazy.js");',
      'import { html } from "lit";',
      'import { money } from "@waitron/shared";',
      'import "../../test/fonts/README.md?raw";',
    ].join("\n");
    expect(escapingTargets(file, source, packageRoot)).toEqual([]);
  });

  it.each([
    ["packages/ui", 400],
    ["packages/ui-core", 100],
  ])("finds no file under src or test in %s that reaches outside it", (dir, floor) => {
    const root = join(repoRoot, dir);
    const files = ROOTS.flatMap((folder) => tsFilesIn(join(root, folder)));
    expect(files.length).toBeGreaterThan(floor);
    const escaping = files.flatMap((file) =>
      escapingTargets(file, readFileSync(file, "utf8"), root).map(
        (target) => `${relative(repoRoot, file)}: ${target}`,
      ),
    );
    expect(escaping).toEqual([]);
  });
});
