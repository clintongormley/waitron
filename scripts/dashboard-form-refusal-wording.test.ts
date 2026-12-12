import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const instructions =
  /\b(?:(?:correct|complete) the (?:highlighted|marked) (?:fields?|staffing blocks)|(?:corrige|completa) (?:los|el) campos? (?:marcados?|señalados?|resaltados?)|(?:cal corregir|corregeix|corregix|completa) (?:els|el) camps? (?:marcats?|assenyalats?))\b/iu;

it("keeps generic correction instructions out of Dashboard, Setup, Till and custodian forms", () => {
  const sources = globSync(
    [
      "apps/{dashboard,setup}/src/**/*.ts",
      "packages/{dashboard-kit,dashboard-modules}/src/**/*.ts",
      "packages/*/src/{dashboard,setup}/**/*.ts",
      "apps/till/src/**/*.ts",
      "packages/workforce/src/hours-ui/**/*.ts",
      "packages/fiscal-verifactu/src/custodian/**/*.ts",
    ],
    {
      cwd: root,
      exclude: ["**/*.test.ts", "**/testing/**"],
      withFileTypes: true,
    },
  );
  const offenders: string[] = [];
  for (const entry of sources) {
    if (!entry.isFile()) continue;
    const filename = join(entry.parentPath, entry.name);
    const file = relative(root, filename);
    const tree = ts.createSourceFile(
      file,
      readFileSync(filename, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) && instructions.test(node.text)) {
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        offenders.push(`${file}:${line + 1} — ${node.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  expect(offenders.sort()).toEqual([]);
});
