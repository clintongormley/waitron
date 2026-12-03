import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const root = join(import.meta.dirname, "..");
const remaining: Record<string, number> = {
  "apps/dashboard/src/screens/dashboard-overview-screen.ts": 1,
  "apps/dashboard/src/screens/dashboard-sales-screen.ts": 2,
  "apps/dashboard/src/screens/planned-actual-screen.ts": 1,
  "apps/dashboard/src/widgets/department-takings-table.ts": 1,
  "apps/dashboard/src/widgets/top-sellers-table.ts": 1,
  "packages/adjustments/src/dashboard/adjustment-report-screen.ts": 1,
  "packages/adjustments/src/dashboard/reason-tables.ts": 1,

  // Editable drafts and print previews.
  "apps/dashboard/src/widgets/course-list.ts": 1,
  "apps/dashboard/src/widgets/extra-list-form.ts": 1,
  "apps/dashboard/src/widgets/menu-print-editor.ts": 1,
  "apps/dashboard/src/widgets/option-list-form.ts": 1,
  "apps/dashboard/src/widgets/product-editor.ts": 1,
  "apps/dashboard/src/widgets/variant-table.ts": 1,

  // Rota, scheduling and venue grids.
  "packages/staffing/src/dashboard/rota-by-area.ts": 1,
  "packages/staffing/src/dashboard/rota-by-person.ts": 1,
  "packages/staffing/src/dashboard/staffing-month.ts": 1,
  "packages/venue-service/src/dashboard/add-dates-calendar.ts": 1,
  "packages/venue-service/src/dashboard/floor-plans-screen.ts": 1,
  "packages/venue-service/src/dashboard/opening-hours-month.ts": 1,
  "packages/venue-service/src/dashboard/opening-hours-year.ts": 1,
  "packages/venue-service/src/dashboard/routing-grid.ts": 1,
  "packages/venue-service/src/dashboard/routing-preview.ts": 1,
};

// Weaker than a rendered check: sees literal opening tags in production TypeScript under
// dashboard app and module dashboard sources. Computed tags and DOM calls escape it.
function tableCount(file: string, source: string): number {
  if (!source.includes("<table")) return 0;
  let count = 0;
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node))
      count += [...node.text.matchAll(/<table(?=[\s>]|$)/g)].length;
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  return count;
}

test("dashboard reports use the shared table", () => {
  const sources = [
    ...sourceFilesIn(root, "apps/dashboard/src"),
    ...sourceFilesIn(root, "packages"),
  ];
  const counts: Record<string, number> = {};
  for (const file of sources) {
    if (
      !/^(apps\/dashboard\/src\/|packages\/[^/]+\/src\/dashboard\/)/.test(file) ||
      !file.endsWith(".ts") ||
      /\.test\.ts$|\/(?:test|testing|\.stryker-tmp)\//.test(file)
    )
      continue;
    const count = tableCount(file, readFileSync(join(root, file), "utf8"));
    if (count > 0) counts[file] = count;
  }
  expect(counts).toEqual(remaining);
});
