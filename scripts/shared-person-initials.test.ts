import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const accountMenu = "apps/dashboard/src/account-menu.ts";
const tableShortName = "packages/shared/src/table-short-name.ts";
const declaration = /\bfunction\s+initials\s*\(/;
const arrow = /\bconst\s+initials\s*=\s*\([^)]*\)\s*(?::\s*[\w.]+\s*)?=>/;

function hasCopy(source: string): boolean {
  return declaration.test(source) || arrow.test(source);
}

// The scan matches declarations and parenthesized const arrows with a plain return type or none.
// Complex return types, renamed helpers, inline expressions and table abbreviations can pass.
it("keeps person initials in the shared helper", () => {
  const files = globSync("{apps,packages}/**/*.ts", {
    cwd: root,
    exclude: [
      "**/{node_modules,dist,build,coverage,test-results,test,testing,fixtures}/**",
      "**/*.test.*",
    ],
    withFileTypes: true,
  });
  const copies = files.flatMap((file) => {
    if (!file.isFile()) return [];
    const filename = join(file.parentPath, file.name);
    return hasCopy(readFileSync(filename, "utf8")) ? [relative(root, filename)] : [];
  });
  expect(copies.sort()).toEqual([]);
});

it("allows the table short name to compute its own abbreviation", () => {
  expect(hasCopy(readFileSync(join(root, tableShortName), "utf8"))).toBe(false);
});

it("uses the shared initials helper in the dashboard account menu", () => {
  expect(readFileSync(join(root, accountMenu), "utf8")).toMatch(/\bpersonInitials\s*\(/);
});
