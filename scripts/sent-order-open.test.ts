/**
 * An order goes back to `open` by a status-only update in three cases
 * (`working_orders_enforce_transition`'s to-open branch, in `packages/db/triggers/core.sql`). Two
 * are a placed order with no sale: a sent Counter order in a pay-after-sending zone, and one
 * holding a held discount; the database then allows anything an open order allows. Only
 * `apps/server/src/sent-order-open.ts` takes those two: `withSentOrderOpen` and
 * `withPlacedOrderOpenForDiscounts` are each called only from the files `CALLERS` names. The third
 * is a placed or settled bill with an open `bill_reopenings` row, written before the status change
 * in `openCheckedBill` for a reopening or a rolled-back price preview.
 *
 * Weaker than its name: it reads LITERALS. In every `.ts` file under `apps/` and `packages/` except
 * `.d.ts`, `*.test.ts` and files under `testing/`, it flags a `status` property (bare, quoted or a
 * literal computed key) whose value is the literal `"open"` (any quotes, through `as`, `satisfies`,
 * `!` or parentheses) inside the arguments of a `.set(…)` call or inside a `set: {…}` object; and
 * `status = 'open'` after `update working_orders … set` and before any `where` in one string or
 * template literal. A status held in a variable, built by a call, spread from another object, or
 * interpolated into `sql` is unseen. The caller lists read calls by name: a call through
 * another name (an alias, a re-export, a function held in a variable), a call through a namespace
 * import, or the function passed without being called is unseen.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, test, vi } from "vitest";
import { decodeEscapes, sourceFilesIn } from "./no-till-as-issuer.mjs";

vi.mock("typescript", async (importOriginal) => {
  const actual = await importOriginal<typeof import("typescript")>();
  return { default: { ...actual.default } };
});

const ROOT = join(import.meta.dirname, "..");
const ALLOWED = "apps/server/src/sent-order-open.ts";
const REOPEN = "apps/server/src/bill-reopen.ts";
/** The functions in {@link ALLOWED} that write the open status, and the product files calling each. */
const CALLERS = {
  withPlacedOrderOpenForDiscounts: [
    "apps/server/src/bill-discounts-api.ts",
    "apps/server/src/bill-discounts-crystallise.ts",
    "apps/server/src/bill-discounts-give.ts",
  ],
  withSentOrderOpen: [
    "apps/server/src/adjustments-api.ts",
    "apps/server/src/bill-payment-settlement.ts",
    "apps/server/src/booking-choice.ts",
    "apps/server/src/day-close-held.ts",
    "apps/server/src/line-cancel.ts",
    "apps/server/src/pay-for-items.ts",
    "apps/server/src/working-order-counter.ts",
  ],
};
const SQL_SET_OPEN =
  /\bupdate\s+(?:"?working_orders"?|\$\{\s*workingOrders\s*\})\s+set\b(?:(?!\bwhere\b)[^;`])*?(?:"status"|\bstatus\b)\s*=\s*'open'/gi;

const productFiles = ["apps", "packages"]
  .flatMap((dir) => sourceFilesIn(ROOT, dir))
  .filter(
    (path: string) =>
      path.endsWith(".ts") && !path.endsWith(".d.ts") && !/\.test\.ts$|(^|\/)testing\//.test(path),
  );

function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  if (ts.isComputedPropertyName(name) && ts.isStringLiteralLike(name.expression))
    return name.expression.text;
  return undefined;
}

function literalText(node: ts.Expression): string | undefined {
  let value = node;
  while (
    ts.isAsExpression(value) ||
    ts.isSatisfiesExpression(value) ||
    ts.isParenthesizedExpression(value) ||
    ts.isTypeAssertionExpression(value) ||
    ts.isNonNullExpression(value)
  )
    value = value.expression;
  return ts.isStringLiteralLike(value) ? value.text : undefined;
}

/** Whether `node` sits in the arguments of a `.set(…)` call or in the object of a `set:` key. */
function insideSet(node: ts.Node): boolean {
  for (let child = node, parent = node.parent; parent !== undefined;) {
    if (
      ts.isCallExpression(parent) &&
      child !== parent.expression &&
      ts.isPropertyAccessExpression(parent.expression) &&
      parent.expression.name.text === "set"
    )
      return true;
    if (
      ts.isPropertyAssignment(parent) &&
      child === parent.initializer &&
      propertyName(parent.name) === "set"
    )
      return true;
    child = parent;
    parent = parent.parent;
  }
  return false;
}

const hasWriteWords = (text: string): boolean => /status/i.test(text) && /open/i.test(text);

/** The 1-based lines of `source` that write the literal open status to an order. */
function openingWrites(source: string): number[] {
  if (!hasWriteWords(source)) {
    if (!source.includes("\\") || !hasWriteWords(decodeEscapes(source))) return [];
  }
  const file = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  const lines = new Set<number>();
  const lineAt = (position: number) => file.getLineAndCharacterOfPosition(position).line + 1;
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      propertyName(node.name) === "status" &&
      literalText(node.initializer) === "open" &&
      insideSet(node)
    )
      lines.add(lineAt(node.getEnd()));
    const text = ts.isTemplateExpression(node)
      ? node.getText(file)
      : ts.isStringLiteralLike(node)
        ? node.text
        : undefined;
    if (text !== undefined)
      for (const match of text.matchAll(SQL_SET_OPEN)) {
        const end = match.index + match[0].length;
        lines.add(lineAt(node.getStart(file)) + text.slice(0, end).split("\n").length - 1);
      }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...lines].sort((a, b) => a - b);
}

const OUTSIDE = "<outside a named function>";

/**
 * For each of `lines`, the name of the innermost function declaration holding it, or
 * {@link OUTSIDE} for a line no named function declaration holds (an arrow function or a function
 * expression held in a variable, or top-level code).
 */
function functionsHolding(source: string, lines: number[]): string[] {
  const file = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  const lineAt = (position: number) => file.getLineAndCharacterOfPosition(position).line + 1;
  const holders = new Map<number, string>();
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
      const [from, to] = [lineAt(node.getStart(file)), lineAt(node.getEnd())];
      for (const line of lines) if (line >= from && line <= to) holders.set(line, node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return [...new Set(lines.map((line) => holders.get(line) ?? OUTSIDE))].sort();
}

function directCalls(source: string, name: string): number[] {
  if (!source.includes(name)) return [];
  const file = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === name
    )
      lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

/** The product files that call `name` directly. */
function filesCalling(files: string[], name: string): string[] {
  return files.filter(
    (path) => directCalls(readFileSync(join(ROOT, path), "utf8"), name).length > 0,
  );
}

describe("sent-order-open guard", () => {
  test.each([
    [`await tx.update(t)\n  .set({ status: "open" })`, [2]],
    [`tx.update(t).set({ "status": 'open' })`, [1]],
    ["tx.update(t).set({ status: `open` })", [1]],
    [`tx.update(t).set({ status: "open" as const })`, [1]],
    [`tx.update(t).set({ status: ("open" satisfies Status) })`, [1]],
    [`tx.update(t).set({ ["status"]: "open" })`, [1]],
    [`tx.insert(t).values(row).onConflictDoUpdate({ target: t.id, set: { status: "open" } })`, [1]],
    ["sql`update working_orders\n set status = 'open' where id = 1`", [2]],
    [`sql\`update working_orders set "status" = 'open' where id = 1\``, [1]],
    [`sql.raw("update working_orders set status = 'open' where id = 1")`, [1]],
    ["sql`UPDATE working_orders SET STATUS = 'OPEN' WHERE id = 1`", [1]],
    ['tx.update(t).set({ revision: sql`${t.revision} + 1`, status: "open" })', [1]],
    [`tx.update(t).set({ meta: { a: 1 }, note: "})", status: "open" })`, [1]],
    [`tx.update(t).set({ pattern: /[("']/, status: "open" })`, [1]],
    ["sql`update ${workingOrders} set status = 'open' where id = 1`", [1]],
    ["sql`update tabs set status = 'open' where id = 1`", []],
    ["sql`update working_orders set label = 'x' where status = 'open'`", []],
    [`tx.update(t).set({ status: "placed" }).where(eq(t.status, "open"))`, []],
    [`tx.insert(t).values({ status: "open" })`, []],
    [`// tx.update(t).set({ status: "open" })`, []],
  ])("reads %j", (source, lines) => {
    expect(openingWrites(source)).toEqual(lines);
  });

  test.each([
    String.raw`tx.update(t).set({ st\u0061tus: "op\x65n" })`,
    String.raw`sql.raw("update working_orders set st\x61tus = 'op\u0065n' where id = 1")`,
  ])("finds writes that spell status and open with escapes: %j", (source) => {
    expect(source).not.toMatch(/status|open/i);
    expect(openingWrites(source)).toEqual([1]);
  });

  test("skips parsing text missing either required word", () => {
    const parse = vi.spyOn(ts, "createSourceFile");
    try {
      expect(openingWrites('const label = "open";')).toEqual([]);
      expect(openingWrites(String.raw`const status = "\u00a0";`)).toEqual([]);
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });

  test("selects product sources by their real suffixes", () => {
    expect(productFiles).toEqual(
      expect.arrayContaining([ALLOWED, "apps/server/src/printer-test-page.ts"]),
    );
    expect(productFiles.filter((path: string) => /\.test\.ts$|\/testing\//.test(path))).toEqual([]);
  });

  test("only sent-order-open.ts and bill-reopen.ts write a literal open status to an order", () => {
    const found = productFiles.filter(
      (path: string) => openingWrites(readFileSync(join(ROOT, path), "utf8")).length > 0,
    );
    expect(found.sort()).toEqual([REOPEN, ALLOWED]);
  });

  test("only a reopening or its price preview calls the bill opening write", () => {
    const source = readFileSync(join(ROOT, REOPEN), "utf8");
    expect(functionsHolding(source, openingWrites(source))).toEqual(["openCheckedBill"]);
    expect(functionsHolding(source, directCalls(source, "openCheckedBill"))).toEqual([
      "previewReopenedBill",
      "reopenBill",
      "reopenForAdvance",
    ]);
  });

  test("sent-order-open.ts writes the open status only inside its two reopens", () => {
    const source = readFileSync(join(ROOT, ALLOWED), "utf8");
    expect(functionsHolding(source, openingWrites(source))).toEqual(Object.keys(CALLERS).sort());
  });

  test.each(Object.entries(CALLERS))("%s is called only from its listed files", (name, files) => {
    expect(filesCalling(productFiles, name).sort()).toEqual(files);
  });
});
