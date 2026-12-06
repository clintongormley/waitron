import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const SHARED = "packages/ui/src/popup-helpers.ts";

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
      usesRemainder(left) &&
      usesRemainder(right)
    )
      return true;
  }
  return ts.forEachChild(node, (child) => hasHorizontalKeySwitch(child) || undefined) ?? false;
}

// Weaker than its name: reads .ts files under app and package src/ folders. It sees only
// switches with four literal cases, remainder arithmetic on both arrows, and no vertical keys.
it("keeps the horizontal tab key calculation in the shared helper", () => {
  const copies = [...sourceFilesIn(ROOT, "apps"), ...sourceFilesIn(ROOT, "packages")]
    .filter((file) => file !== SHARED && /^(apps|packages)\/[^/]+\/src\/.+\.ts$/.test(file))
    .filter((file) => !/(\.test[-.]|\.spec\.|\.d\.ts$|\/(test|tests|testing)\/)/.test(file))
    .filter((file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      return (
        source.includes("ArrowLeft") &&
        hasHorizontalKeySwitch(ts.createSourceFile(file, source, ts.ScriptTarget.Latest))
      );
    });
  expect(copies).toEqual([]);
});
