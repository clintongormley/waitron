import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const instructions =
  /\b(?:correct the (?:highlighted|marked) (?:fields?|staffing blocks)|corrige (?:los|el) campos? (?:marcados?|señalados?)|(?:corregeix|corregix) (?:els|el) camps? (?:marcats?|assenyalats?))\b/iu;

it("keeps generic correction instructions out of Dashboard and Setup forms", () => {
  const sources = globSync(
    [
      "apps/{dashboard,setup}/src/**/*.ts",
      "packages/{dashboard-kit,dashboard-modules}/src/**/*.ts",
      "packages/*/src/{dashboard,setup}/**/*.ts",
      "packages/workforce/src/hours-ui/attendance-correction-dialog.ts",
    ],
    {
      cwd: root,
      exclude: ["**/*.test.ts", "**/testing/**"],
      withFileTypes: true,
    },
  );
  // Orders still reads these four copies until #5362 removes its footer.
  const orders = new Set([
    "apps/dashboard/src/i18n/strings.ts:Correct the highlighted fields to continue.",
    "apps/dashboard/src/i18n/strings.ts:Corrige los campos marcados para continuar.",
    "apps/dashboard/src/i18n/strings/sign-in-shell.ts:Corregeix els camps marcats per continuar.",
    "apps/dashboard/src/i18n/strings/sign-in-shell.ts:Corregix els camps marcats per a continuar.",
  ]);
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
        const legacyOrder =
          ts.isPropertyAssignment(node.parent) &&
          ts.isStringLiteral(node.parent.name) &&
          node.parent.name.text === "form.fix_fields" &&
          orders.delete(`${file}:${node.text}`);
        if (!legacyOrder) {
          const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
          offenders.push(`${file}:${line + 1} — ${node.text}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  expect(offenders.sort()).toEqual([]);
  expect([...orders], "Remove unused Orders wording exceptions").toEqual([]);
});
