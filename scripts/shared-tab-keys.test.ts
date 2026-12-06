import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const ROOT = join(import.meta.dirname, "..");
const SHARED = "packages/ui/src/popup-helpers.ts";

function hasHorizontalKeySwitch(node: ts.Node): boolean {
  if (ts.isSwitchStatement(node)) {
    const keys = new Set(
      node.caseBlock.clauses.flatMap((clause) =>
        ts.isCaseClause(clause) && ts.isStringLiteralLike(clause.expression)
          ? [clause.expression.text]
          : [],
      ),
    );
    if (
      ["ArrowLeft", "ArrowRight", "Home", "End"].every((key) => keys.has(key)) &&
      !keys.has("ArrowUp") &&
      !keys.has("ArrowDown")
    )
      return true;
  }
  return ts.forEachChild(node, (child) => hasHorizontalKeySwitch(child) || undefined) ?? false;
}

// Weaker than its name: sees only switches with all four literal cases and no vertical keys.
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
