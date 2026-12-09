import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
// These ranges set dates for all sections of their reports.
const pageDateFilters = new Set([
  "apps/dashboard/src/screens/dashboard-sales-screen.ts",
  "packages/adjustments/src/dashboard/adjustment-report-screen.ts",
]);

// A screen that draws its own filter row passes. This reads Lit markup in dashboard source files.
// It cannot trace a filter rendered in another module or tell which request a date changes.
it("puts the date chip first on dashboard tables that use the shared Filters panel", () => {
  const dashboardFiles = [
    ...sourceFilesIn(root, "apps/dashboard/src"),
    ...sourceFilesIn(root, "packages").filter((file) =>
      /^packages\/[^/]+\/src\/dashboard\//.test(file),
    ),
  ].filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));

  const misplaced = dashboardFiles.filter((file) => {
    const source = readFileSync(join(root, file), "utf8");
    if (!source.includes("<wt-data-table") || !/filtersLabel=|slot="filters-start"/.test(source)) {
      return false;
    }
    return [...source.matchAll(/<wt-date-range-filter\b[\s\S]*?(?=<\/wt-date-range-filter)/g)].some(
      ([markup]) => {
        if (pageDateFilters.has(file) && markup.includes('class="pickers"')) return false;
        if (/\spreset-field(?=\s|>)/.test(markup)) return false;
        return !/\sslot=(?:"toolbar-date"|\$\{\w+ \? "toolbar-date" : nothing\})/.test(markup);
      },
    );
  });

  expect(misplaced).toEqual([]);
});
