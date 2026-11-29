import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Contract: no file under `packages/ui/src` or `packages/ui/test` names a file outside
 * `packages/ui` through `new URL("<relative path>", import.meta.url)`. Stryker runs the ui tests in a
 * copy of the package under `.stryker-tmp/`, where such a path names nothing and the nightly
 * mutation run's first test run fails.
 *
 * Weaker than its name: it reads `.ts` files only, and only a path written as one string literal
 * directly inside `new URL(…, import.meta.url)`. A path held in a variable, built from parts, or
 * reached through `fetch`, `import()` or a Vite `?url` import is invisible to it.
 */

const repoRoot = join(import.meta.dirname, "..");
const packageRoot = join(repoRoot, "packages/ui");
const ROOTS = ["src", "test"];

const RELATIVE_URL = /new\s+URL\(\s*(["'`])(\.{1,2}\/[^"'`]*)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g;

/** Each relative `new URL` target in `source`, read as `file`, that resolves outside `root`. */
export function escapingTargets(file: string, source: string, root: string): string[] {
  return [...source.matchAll(RELATIVE_URL)]
    .map((match) => match[2]!)
    .filter((target) => {
      const landed = relative(root, resolve(dirname(file), target));
      return landed === ".." || landed.startsWith(`..${sep}`);
    });
}

function tsFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === ".stryker-tmp" ? [] : tsFilesIn(full);
    return entry.isFile() && entry.name.endsWith(".ts") ? [full] : [];
  });
}

describe("ui test assets stay inside packages/ui", () => {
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

  it("finds no file under src or test that reaches outside the package", () => {
    const files = ROOTS.flatMap((root) => tsFilesIn(join(packageRoot, root)));
    expect(files.length).toBeGreaterThan(100);
    const escaping = files.flatMap((file) =>
      escapingTargets(file, readFileSync(file, "utf8"), packageRoot).map(
        (target) => `${relative(repoRoot, file)}: ${target}`,
      ),
    );
    expect(escaping).toEqual([]);
  });
});
