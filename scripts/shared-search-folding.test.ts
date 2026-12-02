import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");

// Text scan of direct calls in non-test .ts files under apps and packages. Misses indexOf,
// startsWith, nested arguments and expressions split across statements, such as folding into a
// variable before calling includes on it.
const substringSearch =
  /\b(?:to(?:Locale)?LowerCase|foldForSearch)\s*\([^()]*\)\s*\.\s*includes\s*\(/;

it("uses shared search for text matching", () => {
  const files = globSync("{apps,packages}/**/*.ts", {
    cwd: root,
    exclude: ["**/{node_modules,dist,build,coverage,test-results}/**", "**/*.test.*"],
    withFileTypes: true,
  });
  const offenders = files.flatMap((file) => {
    if (!file.isFile()) return [];
    const filename = join(file.parentPath, file.name);
    const path = relative(root, filename);
    let source = readFileSync(filename, "utf8");
    if (path === "packages/fiscal-verifactu/src/put-right.ts")
      source = source.replace('message.toLowerCase().includes("descripcionoperacion")', "");
    if (path === "apps/dashboard/src/screens/diagnostics-screen.ts")
      source = source.replace("foldForSearch(logText).includes(query)", "");
    return substringSearch.test(source) ? [path] : [];
  });
  expect(offenders.sort()).toEqual([]);
});
