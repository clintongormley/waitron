/**
 * A pick-one choice is the joined bar (`wt-segmented-control`), not a group of `aria-pressed`
 * buttons (docs/developers/design-system.md → Tabs and the joined bar). The listed files still draw
 * such a group; the list only shrinks.
 *
 * Weaker than its name: it reads the literal text of templates and strings in tracked product
 * `.ts` files, so markup built at run time is invisible to it, and a second group added to a
 * listed file passes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";
import { sourceFilesIn } from "./no-till-as-issuer.mjs";

const LISTED = new Set([
  "apps/server/src/guide-pages.ts",
  "apps/till/src/screens/table-set-menu-views.ts",
  "apps/till/src/widgets/settlement-document-dialog.ts",
  "apps/till/src/widgets/till-shell.ts",
  "packages/staffing/src/dashboard/rota-view.ts",
]);

const pressedButton = /<(?:button|wt-button)\b[^>]*?\saria-pressed=/g;

function insideListCallback(node: ts.Node): boolean {
  for (let at = node.parent; at; at = at.parent) {
    if (!ts.isCallExpression(at)) continue;
    const callee = at.expression;
    const name = ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : ts.isIdentifier(callee)
        ? callee.text
        : "";
    if (["map", "flatMap", "repeat"].includes(name)) return true;
  }
  return false;
}

/** Counts the literals that draw a group: two pressed buttons, or one drawn once per item. */
function pressedGroups(source: string): number {
  const file = ts.createSourceFile("source.ts", source, ts.ScriptTarget.Latest, true);
  let groups = 0;
  const visit = (node: ts.Node): void => {
    let text: string | undefined;
    if (ts.isTemplateExpression(node))
      text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join("${}");
    else if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node)) text = node.text;
    if (text !== undefined) {
      const pressed = text.match(pressedButton)?.length ?? 0;
      if (pressed >= 2 || (pressed === 1 && insideListCallback(node))) groups += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return groups;
}

it.each([
  [
    "a pressed button per item",
    "items.map((i) => html`<button aria-pressed=${i.on}>${i.name}</button>`)",
    1,
  ],
  [
    "a repeated pressed wt-button",
    "repeat(xs, (x) => x, (x) => html`<wt-button aria-pressed=${x}></wt-button>`)",
    1,
  ],
  [
    "two literal pressed buttons",
    'html`<button aria-pressed="true">A</button><button aria-pressed="false">B</button>`',
    1,
  ],
  [
    "a string built per item",
    'xs.map((x) => `<button type="button" aria-pressed="${x}">x</button>`)',
    1,
  ],
  ["one toggle", "html`<button aria-pressed=${this.on}>Help</button>`", 0],
  ["a style rule", 'css`button[aria-pressed="true"] { color: red; }`', 0],
  [
    "the joined bar's radios",
    'xs.map((x) => html`<button role="radio" aria-checked=${x}>x</button>`)',
    0,
  ],
])("%s", (_name, source, groups) => {
  expect(pressedGroups(source)).toBe(groups);
});

it("lists exactly the product files that still draw a group of pressed buttons", () => {
  const root = join(import.meta.dirname, "..");
  const drawing = sourceFilesIn(root)
    .filter(
      (path: string) =>
        /^(?:apps|packages)\/[^/]+\/src\/.+\.ts$/.test(path) &&
        !/\.(?:test|test-helpers|test-support)\.ts$/.test(path) &&
        !/\/testing\//.test(path),
    )
    .filter((path: string) => pressedGroups(readFileSync(join(root, path), "utf8")) > 0);
  expect(
    drawing.filter((path: string) => !LISTED.has(path)),
    "new groups of pressed buttons: use wt-segmented-control",
  ).toEqual([]);
  expect(
    [...LISTED].filter((path) => !drawing.includes(path)),
    "listed files with no group left: remove them from LISTED",
  ).toEqual([]);
});
