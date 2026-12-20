import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

/**
 * Every server file that files a sale with core's `recordSale` is listed here. A file that issues a
 * bill calls `closeReopenedSourcesFirst` before it, so a dish moved off a reopened bill is never
 * charged on two live receipts; an advance ticket links no dish and need not. Weaker than its name: it reads
 * text, finding `recordSale(` and `closeReopenedSourcesFirst(` in non-test `.ts` files under
 * `apps/server/src` (not `testing/`). It does not see a call through another name, and it checks
 * only that the first `closeReopenedSourcesFirst(` comes before the first `recordSale(` in the file,
 * not that both are on the same path.
 */

const serverSource = join(import.meta.dirname, "..", "apps", "server", "src");

const ISSUES_A_BILL = new Set(["working-order-invoice.ts", "bill-payment-settlement.ts"]);
const LINKS_NO_DISH = new Set(["bill-advances.ts", "booking-advance.ts"]);

function inspect(file: string, text: string): string[] {
  const filed = text.indexOf("recordSale(");
  if (filed < 0) return [];
  if (LINKS_NO_DISH.has(file)) return [];
  if (!ISSUES_A_BILL.has(file)) return [`${file}: calls recordSale and is not listed`];
  const closed = text.indexOf("closeReopenedSourcesFirst(");
  return closed >= 0 && closed < filed
    ? []
    : [`${file}: calls recordSale without closeReopenedSourcesFirst before it`];
}

function sourceFiles(): string[] {
  return readdirSync(serverSource, { recursive: true, encoding: "utf8" }).filter(
    (file) =>
      file.endsWith(".ts") &&
      !file.endsWith(".test.ts") &&
      !file.split(/[\\/]/).includes("testing"),
  );
}

it("every server file that files a sale is listed, and a bill closes its reopened sources first", () => {
  const files = sourceFiles();
  expect(
    files
      .filter((file) => readFileSync(join(serverSource, file), "utf8").includes("recordSale("))
      .sort(),
  ).toEqual([...ISSUES_A_BILL, ...LINKS_NO_DISH].sort());
  expect(
    files.flatMap((file) => inspect(file, readFileSync(join(serverSource, file), "utf8"))),
  ).toEqual([]);
});

it("refuses a bill filed before its reopened sources close, or by an unlisted file", () => {
  const late = "await recordSale(tx);\nawait closeReopenedSourcesFirst(tx);";
  expect(inspect("working-order-invoice.ts", late)).toEqual([
    "working-order-invoice.ts: calls recordSale without closeReopenedSourcesFirst before it",
  ]);
  expect(inspect("bill-payment-settlement.ts", "await recordSale(tx);")).toEqual([
    "bill-payment-settlement.ts: calls recordSale without closeReopenedSourcesFirst before it",
  ]);
  expect(inspect("new-bill-path.ts", "await recordSale(tx);")).toEqual([
    "new-bill-path.ts: calls recordSale and is not listed",
  ]);
});

it("accepts an advance ticket, and a bill that closes its sources first", () => {
  expect(inspect("booking-advance.ts", "await recordSale(tx);")).toEqual([]);
  expect(
    inspect(
      "working-order-invoice.ts",
      "await closeReopenedSourcesFirst(tx);\nawait recordSale(tx);",
    ),
  ).toEqual([]);
});
