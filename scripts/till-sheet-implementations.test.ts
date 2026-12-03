import { globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..");

// Literal matches in source files only. This cannot identify computed names or a copy that uses
// different names for its markup and paint.
test("new till sheets use the shared sheet without adding legacy groups or paint", () => {
  const uses: string[] = [];
  const sources = "{apps/*/src,packages/*/src,packages/ui/demo}/**/*.{ts,css}";
  for (const file of globSync(sources, {
    cwd: ROOT,
    exclude: ["**/test/**", "**/tests/**", "**/testing/**", "**/*.test.ts", "**/*.d.ts"],
  })) {
    const source = join(ROOT, file);
    if (!statSync(source).isFile()) continue;
    const legacy =
      /\bBottomSheet\b|\bdata-sheet-group\b|\bsheet-variant\b|--wt-color-menu-sheet-(ground|handle)\b(?!-)/;
    if (legacy.test(readFileSync(source, "utf8"))) uses.push(file);
  }
  expect(uses).toEqual([]);
});
