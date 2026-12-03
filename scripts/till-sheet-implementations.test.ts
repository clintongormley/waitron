import { globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const TILL = "apps/till/src";
const UI = "packages/ui/src/components";
const LEGACY_USES = new Map([
  [`${TILL}/screens/find-bill-sheets.ts`, 3],
  [`${TILL}/screens/table-bill-controls.ts`, 2],
  [`${TILL}/screens/table-party-menu.ts`, 1],
  [`${TILL}/screens/till-find-bill-screen.ts`, 2],
  [`${TILL}/widgets/bill-note-menu.ts`, 1],
  [`${TILL}/widgets/bottom-sheet.ts`, 1],
  [`${TILL}/widgets/device-sheet.ts`, 1],
  [`${TILL}/widgets/discounts-check-dialog.ts`, 3],
  [`${TILL}/widgets/floor-bar.ts`, 6],
  [`${TILL}/widgets/floor-menu-layers.ts`, 16],
  [`${TILL}/widgets/floor-zone-menu.ts`, 1],
  [`${TILL}/widgets/move-station-sheet.ts`, 1],
  [`${TILL}/widgets/sent-dish-sheet.ts`, 3],
  [`${TILL}/widgets/table-details-sheet.ts`, 1],
  ["packages/ui-core/src/tokens/structure.css", 1],
  [`${UI}/menu-sheet-styles.ts`, 1],
  [`${UI}/wt-row-actions.ts`, 5],
  [`${UI}/wt-step-sheet.ts`, 3],
]);

// Literal matches in source files only. This cannot identify computed names or a copy that uses
// different names for its markup and paint.
test("new till sheets use the shared sheet without adding legacy groups or paint", () => {
  const uses = new Map<string, number>();
  for (const file of globSync(["apps/*/src/**/*.{ts,css}", "packages/*/src/**/*.{ts,css}"], {
    cwd: ROOT,
    exclude: ["**/test/**", "**/tests/**", "**/testing/**", "**/*.test.ts", "**/*.d.ts"],
  })) {
    const source = join(ROOT, file);
    if (!statSync(source).isFile()) continue;
    const count = readFileSync(source, "utf8").match(
      /\bBottomSheet\b|\bdata-sheet-group\b|--wt-color-menu-sheet-ground\b/g,
    )?.length;
    if (count) uses.set(file, count);
  }
  expect(uses).toEqual(LEGACY_USES);
});
