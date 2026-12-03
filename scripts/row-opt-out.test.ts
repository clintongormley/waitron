import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Contract: a click anywhere on a dashboard table row opens it, so no column outside the shared
 * table opts out of row opening with `activatesRow`. The one exception is the Products list's
 * Available cell (owner, 2026-12-03), in `apps/dashboard/src/widgets/product-list.ts`.
 *
 * Weaker than its name: it reads only `.ts` files under `apps/` and `packages/`, less `*.test.ts`
 * and `packages/ui/src/components/wt-data-table*`, and looks for the text `activatesRow`. A column
 * that sets it under another spelling, such as a computed key, escapes it; a mention in a comment
 * or a string counts.
 */

const repoRoot = join(import.meta.dirname, "..");
const ROOTS = ["apps", "packages"];
const ALLOWED = ["apps/dashboard/src/widgets/product-list.ts"];
const TABLE = "packages/ui/src/components/wt-data-table";

/**
 * Every non-test `.ts` file under `dir`. The DIRECTORY branch is taken first: a failing browser test
 * writes its screenshot into a directory named after the test file.
 */
function sourceFilesIn(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) out.push(...sourceFilesIn(full));
    else if (stats.isFile() && full.endsWith(".ts") && !full.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

describe("the tree", () => {
  const users: string[] = [];
  for (const file of ROOTS.flatMap((root) => sourceFilesIn(join(repoRoot, root)))) {
    const name = relative(repoRoot, file);
    if (name.startsWith(TABLE)) continue;
    if (readFileSync(file, "utf8").includes("activatesRow")) users.push(name);
  }

  it("keeps row opt-outs to the Products list's Available cell", () => {
    expect(users.sort()).toEqual(ALLOWED);
  });
});
