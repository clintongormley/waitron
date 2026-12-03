import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const UI = "packages/ui/src/components";
const VENUE = "packages/venue-service/src/dashboard";
const STAFFING = "packages/staffing/src/dashboard";

const SHARED_MENU = `${UI}/wt-row-actions.ts`;
const COORDINATE_WRITES = new Map([
  ["apps/dashboard/src/dashboard-app.ts", 2],
  ["apps/dashboard/src/widgets/product-appearance.ts", 2],
  [`${UI}/wt-colour-chooser.ts`, 2],
  [`${UI}/wt-combobox.ts`, 2],
  [`${UI}/wt-help-tooltip.ts`, 2],
  [`${UI}/wt-relative-time.ts`, 2],
  [`${STAFFING}/rota-popup.ts`, 4],
  [`${VENUE}/paint-grid-parts.ts`, 4],
]);
const LEGACY_IMPORTS = new Set([
  `${STAFFING}/rota-popup.ts`,
  `${STAFFING}/staffing-grid.ts`,
  `${VENUE}/calendar-day-box.ts`,
  `${VENUE}/paint-grid-add-hours.ts`,
  `${VENUE}/paint-grid.ts`,
]);

function sourceFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (
      entry.name.startsWith(".") ||
      /^(node_modules|dist|test|tests|testing|demo)$/.test(entry.name)
    )
      return [];
    const file = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFilesIn(file);
    return entry.isFile() &&
      file.endsWith(".ts") &&
      !/(?:^test[-.]|\.test[-.]|\.d\.ts$)/.test(entry.name)
      ? [file]
      : [];
  });
}

const anchoredName = /^(popup|popover|panel|menu|#popup|#popover|#panel|#menu)$/;
const coordinate = /^(top|left|insetBlockStart|insetInlineStart)$/;

function coordinateWrites(file: ts.SourceFile): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const property = node.left;
      if (ts.isPropertyAccessExpression(property) && coordinate.test(property.name.text)) {
        const style = property.expression;
        if (ts.isPropertyAccessExpression(style) && style.name.text === "style") {
          const element = style.expression;
          const name = ts.isPropertyAccessExpression(element) ? element.name : element;
          if (
            (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) &&
            anchoredName.test(name.text)
          )
            count++;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return count;
}

test("new anchored pop-ups use shared placement", () => {
  const writes = new Map<string, number>();
  const imports = new Set<string>();
  for (const file of ["apps", "packages"].flatMap((dir) => sourceFilesIn(join(ROOT, dir)))) {
    const name = relative(ROOT, file);
    const source = readFileSync(file, "utf8");
    if (
      name === SHARED_MENU ||
      (!COORDINATE_WRITES.has(name) && !/\b(popover|showPopover|placePopover)\b/.test(source))
    )
      continue;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const count = coordinateWrites(tree);
    if (count) writes.set(name, count);
    if (
      tree.statements.some((statement) => {
        if (!ts.isImportDeclaration(statement)) return false;
        const bindings = statement.importClause?.namedBindings;
        return (
          bindings &&
          ts.isNamedImports(bindings) &&
          bindings.elements.some(
            (binding) => (binding.propertyName ?? binding.name).text === "placePopover",
          )
        );
      })
    )
      imports.add(name);
  }
  expect(writes).toEqual(COORDINATE_WRITES);
  expect(imports).toEqual(LEGACY_IMPORTS);
});
