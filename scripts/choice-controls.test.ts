/**
 * A product file does not write its own group of `aria-pressed` buttons: one choice is the joined
 * bar (`wt-segmented-control`, DESIGN.md → Patterns → Tabs, pick-one bar and on/off pills) and
 * several at once are round pills (`togglePill`). Each listed file is held to its number of such groups;
 * the numbers only shrink.
 *
 * Weaker than its name: it reads the literal text of templates and strings in product `.ts` files
 * under `apps/` and `packages/`, so markup built at run time is invisible to it, and a group
 * swapped for another in a listed file passes. A button template drawn by a helper called from a
 * list callback also escapes the count. The changed-dish check only looks for the shared bar's
 * opening tag in the file text. The dialog's browser test checks what each discount renders.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it, vi } from "vitest";
import { decodeEscapes, sourceFilesIn } from "./no-till-as-issuer.mjs";

vi.mock("typescript", async (importOriginal) => {
  const actual = await importOriginal<typeof import("typescript")>();
  return { default: { ...actual.default } };
});

const LISTED: Readonly<Record<string, number>> = {
  "apps/server/src/guide-pages.ts": 1,
  "packages/staffing/src/dashboard/rota-view.ts": 1,
};

const pressedButton = /<(?:button|wt-button)\b[^>]*?\saria-pressed=/g;

it("finds the shared bar's opening tag in the changed-dish file", () => {
  const file = join(import.meta.dirname, "../apps/till/src/widgets/changed-dish-dialog.ts");
  expect(readFileSync(file, "utf8")).toContain("<wt-segmented-control");
});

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
  if (!decodeEscapes(source).includes("aria-pressed")) return 0;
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
  [
    "an escaped attribute name",
    "items.map((i) => html`<button aria\\u002dpressed=${i.on}>${i.name}</button>`)",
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

it("skips parsing text without aria-pressed", () => {
  const parse = vi.spyOn(ts, "createSourceFile");
  try {
    expect(pressedGroups("items.map((i) => html`<button aria-checked=${i.on}>x</button>`)")).toBe(
      0,
    );
    expect(pressedGroups(String.raw`const space = "\u00a0";`)).toBe(0);
    expect(parse).not.toHaveBeenCalled();
  } finally {
    parse.mockRestore();
  }
});

it("holds each product file to its listed number of groups of pressed buttons", () => {
  const root = join(import.meta.dirname, "..");
  const found: Record<string, number> = {};
  for (const path of ["apps", "packages"].flatMap((d) => sourceFilesIn(root, d))) {
    if (
      !/^(?:apps|packages)\/[^/]+\/src\/.+\.ts$/.test(path) ||
      /\.(?:test|test-helpers|test-support)\.ts$/.test(path) ||
      /\/testing\//.test(path)
    )
      continue;
    const groups = pressedGroups(readFileSync(join(root, path), "utf8"));
    if (groups > 0) found[path] = groups;
  }
  const unlisted = Object.keys(found).filter((path) => !(path in LISTED));
  expect(
    unlisted,
    "new groups of pressed buttons: use wt-segmented-control for one choice, togglePill for several",
  ).toEqual([]);
  expect(
    Object.entries(LISTED)
      .filter(([path, listed]) => (found[path] ?? 0) !== listed)
      .map(([path, listed]) => `${path}: listed ${listed}, found ${found[path] ?? 0}`),
    "a listed file's number of groups changed: a new group uses wt-segmented-control or togglePill; for fewer, lower the number, removing the file at 0",
  ).toEqual([]);
});
