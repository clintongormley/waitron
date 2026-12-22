import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

function readsTill(file) {
  const text = readFileSync(file, "utf8");
  if (!/(?:\/|["'`])till(?:\/|["'`])/.test(text)) return false;
  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      if (/(?:\.\.\/|apps\/|@waitron\/)till(?:\/|$)/.test(node.text)) return true;
      if (
        /^(?:\.\/)*till(?:\/|$)/.test(node.text) &&
        ts.isCallExpression(node.parent) &&
        /^(?:.*\.)?(?:join|resolve)$/.test(node.parent.expression.getText())
      )
        return true;
    }
    return ts.forEachChild(node, visit);
  }
  return visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
}

it("runs every server file reading the till in the focused job", () => {
  const readers = ["src", "test", "scripts"]
    .flatMap((dir) => sourceFilesIn("apps/server", dir))
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .filter(
      (file) =>
        !["scripts/a1308/time-today-wake.ts", "scripts/a1761/live-measure.ts"].includes(file),
    )
    .filter((file) => readsTill("apps/server/" + file));
  const jobs = parse(readFileSync(".github/workflows/ci.yml", "utf8")).jobs;
  const command = "pnpm --filter @waitron/server exec vitest run ";
  const step = jobs["test-till-readers"]?.steps.find(({ run }) => run?.startsWith(command));
  const files = step?.run.slice(command.length).trim().split(/\s+/) ?? [];
  expect(files.sort()).toEqual(readers.sort());
  expect(files.every((file) => file.endsWith(".test.ts"))).toBe(true);
});
