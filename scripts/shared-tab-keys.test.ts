import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const SOURCES = [...sourceFilesIn(ROOT, "apps"), ...sourceFilesIn(ROOT, "packages")]
  .filter((file) => /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
  .filter((file) => !/(\.test[-.]|\.spec\.|\.d\.ts$|\/(test|tests|testing)\/)/.test(file));

function usesRemainder(node: ts.Node): true | undefined {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PercentToken)
    return true;
  return ts.forEachChild(node, usesRemainder);
}

function hasHorizontalKeySwitch(node: ts.Node): boolean {
  if (ts.isSwitchStatement(node)) {
    const cases = new Map(
      node.caseBlock.clauses.flatMap((clause) =>
        ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression)
          ? [[clause.expression.text, clause] as const]
          : [],
      ),
    );
    const left = cases.get("ArrowLeft");
    const right = cases.get("ArrowRight");
    if (
      left &&
      right &&
      cases.has("Home") &&
      cases.has("End") &&
      !cases.has("ArrowUp") &&
      !cases.has("ArrowDown") &&
      (usesRemainder(left) || usesRemainder(right))
    )
      return true;
  }
  return ts.forEachChild(node, (child) => hasHorizontalKeySwitch(child) || undefined) ?? false;
}

function keyCopies(shared: string, matches: (node: ts.Node) => boolean): string[] {
  return SOURCES.filter((file) => {
    if (file === shared) return false;
    const source = readFileSync(join(ROOT, file), "utf8");
    return (
      source.includes("ArrowLeft") &&
      matches(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true))
    );
  });
}

function hasCalendarArrowMap(node: ts.Node): boolean {
  if (ts.isObjectLiteralExpression(node)) {
    const offsets = new Map(
      node.properties.flatMap((property) =>
        ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
          ? [[property.name.text, property.initializer.getText()] as const]
          : [],
      ),
    );
    if (
      offsets.get("ArrowLeft") === "-1" &&
      offsets.get("ArrowRight") === "1" &&
      offsets.get("ArrowUp") === "-7" &&
      offsets.get("ArrowDown") === "7"
    )
      return true;
  }
  return ts.forEachChild(node, (child) => hasCalendarArrowMap(child) || undefined) ?? false;
}

// Weaker than its name: sees only switches with four literal cases, remainder arithmetic
// on an arrow, and no vertical keys in product TypeScript under app and package src/ folders.
it("keeps the horizontal tab key calculation in the shared helper", () => {
  expect(keyCopies("packages/ui/src/popup-helpers.ts", hasHorizontalKeySwitch)).toEqual([]);
});

// Weaker than its name: sees only the four literal day offsets in one object.
it("keeps the calendar arrow offsets in the shared calendar helper", () => {
  expect(
    keyCopies("packages/venue-service/src/dashboard/calendar-grid.ts", hasCalendarArrowMap),
  ).toEqual([]);
});
