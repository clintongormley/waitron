import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const instructions =
  /\b(?:(?:correct|complete) the (?:highlighted|marked) (?:fields?|staffing blocks)|(?:corrige|completa) (?:los|el) campos? (?:marcados?|señalados?|resaltados?)|(?:cal corregir|corregeix|corregix|completa) (?:els|el) camps? (?:marcats?|assenyalats?))\b/iu;
const ordersKey = "form.fix_fields";
const ordersScreen = "apps/dashboard/src/screens/orders-screen.ts";
const attendanceDialog = "packages/workforce/src/hours-ui/attendance-correction-dialog.ts";

it("keeps generic correction instructions out of Dashboard and Setup forms", () => {
  const sources = globSync(
    [
      "apps/{dashboard,setup}/src/**/*.ts",
      "packages/{dashboard-kit,dashboard-modules}/src/**/*.ts",
      "packages/*/src/{dashboard,setup}/**/*.ts",
      attendanceDialog,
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
      if (ts.isStringLiteralLike(node)) {
        const property = ts.isPropertyAssignment(node.parent) ? node.parent : undefined;
        const declaration =
          property &&
          ts.isStringLiteral(property.name) &&
          property.name.text === ordersKey &&
          ts.isStringLiteralLike(property.initializer) &&
          `${file}:${property.initializer.text}`;
        const legacyValue =
          declaration && node === property.initializer && orders.delete(declaration);
        // The shared attendance dialog still uses this key in its Till branch.
        const misplacedKey =
          node.text === ordersKey &&
          file !== ordersScreen &&
          file !== attendanceDialog &&
          !(declaration && orders.has(declaration));
        if (misplacedKey || (instructions.test(node.text) && !legacyValue)) {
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
