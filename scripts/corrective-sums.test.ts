import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Contract: a reader that sums, counts or tests for a sale's correctives goes through
 * `correctivesOf` (`packages/db/src/correctives-of.ts`). A replacement repeats its original's full
 * total, so a reader matching `corrects_sale_id` directly counts a replaced sale twice, and it
 * misses a receipt's full-invoice refunds (`sale_reissues`).
 *
 * Weaker than its name: it reads TEXT, line by line, in non-test `.ts` files under `apps/*\/src`
 * and `packages/*\/src` (`testing/` folders left out). It flags an SQL equality on
 * `corrects_sale_id`, a Drizzle `eq(`/`inArray(` whose first argument is a `correctsSaleId`
 * column, and a call to `ownCorrectivesOf(`. A sum built any other way passes it: a column renamed
 * through an alias in a `sql` template, a comparison split across lines, an `in (…)` list, a column
 * wrapped in a function call, as in `c.id = coalesce(s.restates_sale_id, s.corrects_sale_id)`, `ownCorrectivesOf` under
 * another name, any other helper it does not recognise, or SQL outside those folders, such as the `sale_settlements_check_coverage` trigger in `packages/db/triggers/core.sql`.
 */

const repoRoot = join(import.meta.dirname, "..");

const SQL_EQUALITY = /\bcorrects_sale_id\s*=(?!=)|=\s*[\w$]+\.corrects_sale_id\b/;
const DRIZZLE_MATCH = /\b(?:eq|inArray)\(\s*[\w$.]+\.correctsSaleId\s*,/;
/** `ownCorrectivesOf` leaves out a receipt's full-invoice correctives, so it is no sum of what a sale owes. */
const OWN_CORRECTIVES = /\bownCorrectivesOf\(/;

/**
 * The lines that may match, each by file, a fragment of the line and how many lines it matches,
 * with why it is not a sum of what a sale owes. The count keeps a second copy of an allowed line
 * from passing unseen.
 */
const ALLOWED: readonly { file: string; fragment: string; lines: number; reason: string }[] = [
  {
    file: "packages/db/src/correctives-of.ts",
    fragment: "corrects_sale_id = ${saleId}",
    lines: 2,
    reason: "the helper itself",
  },
  {
    file: "packages/db/src/correctives-of.ts",
    fragment: "on correctives_of_ir.corrects_sale_id = correctives_of_ri.invoice_sale_id",
    lines: 1,
    reason: "the helper itself: a full invoice's replacement",
  },
  {
    file: "apps/server/src/orders-list.ts",
    fragment: "where (x.id = r.sale_id or x.corrects_sale_id = r.sale_id",
    lines: 1,
    reason:
      "the number search finds a bill by its own invoice or any corrective of it, its replacement included",
  },
  {
    file: "apps/server/src/orders-list.ts",
    fragment:
      "or x.corrects_sale_id in (select y.id from sales y where y.corrects_sale_id = r.sale_id",
    lines: 1,
    reason: "the number search finds a bill by a corrective of its replacement",
  },
  {
    file: "apps/server/src/orders-detail.ts",
    fragment: "eq(sales.correctsSaleId, saleId), eq(sales.replacesOriginal, true)",
    lines: 1,
    reason: "finds the replacement itself, to list it as Replaced by",
  },
  {
    file: "apps/server/src/latest-version-sql.ts",
    fragment:
      "on replacement.corrects_sale_id = ${invoiceId} and replacement.replaces_original = 1",
    lines: 1,
    reason: "finds the invoice's replacement itself, whose restatements carry its newest customer",
  },
  {
    file: "apps/server/src/latest-version-sql.ts",
    fragment: "on version.corrects_sale_id = coalesce(replacement.id, ${invoiceId})",
    lines: 1,
    reason: "finds the newest restatement of the invoice or its replacement, to read its customer",
  },
  {
    file: "apps/server/src/deferred-payment-export.ts",
    fragment: "eq(correction.correctsSaleId, deferredClosures.saleId)",
    lines: 1,
    reason: "finds the replacement itself (joined with replacesOriginal), to name it",
  },
  {
    file: "apps/server/src/deferred-payment-export.ts",
    fragment: "eq(fullReplacement.correctsSaleId, fullInvoice.id)",
    lines: 1,
    reason:
      "finds the full invoice's replacement itself (joined with replacesOriginal), to name it as Invoiced again as; it sums nothing",
  },
  {
    file: "apps/server/src/find-bill-bills.ts",
    fragment: "rp.corrects_sale_id = x.invoice_sale_id and rp.replaces_original = 1",
    lines: 1,
    reason:
      "finds a receipt's full invoice's replacement itself, to search its number; it sums nothing",
  },
  {
    file: "apps/server/src/find-bill-bills.ts",
    fragment: "join sales lv on lv.corrects_sale_id = x.invoice_sale_id",
    lines: 1,
    reason:
      "finds the documents that correct or replace a receipt's full invoice, to search the customer they name; it sums nothing",
  },
  {
    file: "apps/server/src/cancel-credit.ts",
    fragment: ".where(eq(sales.correctsSaleId, invoice.id))",
    lines: 1,
    reason: "a receipt with ANY corrective, its replacement included, is credited, never cancelled",
  },
  {
    file: "packages/reporting/src/vat-movements.ts",
    fragment: "left join sales o on o.id = root.corrects_sale_id",
    lines: 1,
    reason: "finds the original of a replacement a corrective corrects, to read its own day",
  },
  {
    file: "apps/server/src/wrong-vat-rates.ts",
    fragment: "join sales o on o.id = c.corrects_sale_id",
    lines: 1,
    reason: "finds the invoice a corrective, already chosen by correctivesOf, corrects, to name it",
  },
  {
    file: "packages/reporting/src/vat-movements.ts",
    fragment: "left join sales r on r.corrects_sale_id = t.root_id and r.replaces_original = 1",
    lines: 1,
    reason:
      "finds a sale's replacement, whose supply day places the sale's correctives and their voids, and whose issue date dates the move of each corrective made before it",
  },
  {
    file: "packages/reporting/src/vat-movements.ts",
    fragment: "where r.corrects_sale_id = st.id and r.replaces_original = 1",
    lines: 1,
    reason: "finds a sale's replacement, whose issue date places the sale when it is the earlier",
  },
  {
    file: "packages/reporting/src/vat-movements.ts",
    fragment: "join sales o on o.id = st.corrects_sale_id",
    lines: 1,
    reason:
      "finds a replacement's original, to take the replacement's split off the original's own day",
  },
  {
    file: "packages/reporting/src/vat-movements.ts",
    fragment: "join sales c indexed by sales_corrects_idx on c.corrects_sale_id = x.id",
    lines: 1,
    reason:
      "walks down from a sale to each non-replacement corrective, each read as its own movement; a replacement and its correctives are reached as starting points of their own",
  },
  {
    file: "packages/reporting/src/vat-movements.ts",
    fragment: "left join sales cor on cor.id = m.corrects_sale_id",
    lines: 1,
    reason: "finds the invoice a movement's invoice corrects, to name it on the corrections list",
  },
  {
    file: "apps/server/src/accountant-export.ts",
    fragment: "eq(replacement.correctsSaleId, sales.id), eq(replacement.replacesOriginal, true)",
    lines: 1,
    reason:
      "looks up a replaced sale's supply day to list the sale under that day; it totals nothing a sale owes",
  },
  {
    file: "apps/server/src/taken-over-correction.ts",
    fragment: "join sales n on n.id = filed.corrects_sale_id",
    lines: 1,
    reason: "finds the invoice a request's correction was filed against, to name it",
  },
  {
    file: "packages/core/src/correction-target.ts",
    fragment:
      "where version.corrects_sale_id = ${targetId} and version.restates_sale_id is not null",
    lines: 1,
    reason: "finds the version a correction was filed against, to name it; it sums nothing",
  },
  {
    file: "packages/core/src/correction-target.ts",
    fragment: "inArray(sales.correctsSaleId, [...saleIds]), eq(sales.replacesOriginal, true)",
    lines: 1,
    reason: "finds the replacement itself, the invoice a later correction is filed against",
  },
  {
    file: "packages/reporting/src/top-sellers.ts",
    fragment:
      "where (cs.corrects_sale_id = ds.corrects_sale_id or cs.corrects_sale_id = ${originalSale})",
    lines: 1,
    reason:
      "nets corrective lines against the line they name, the invoice's own or one an earlier correction added; a replacement's name none",
  },
  {
    file: "packages/reporting/src/top-sellers.ts",
    fragment: "left join sales dt on dt.id = ds.corrects_sale_id",
    lines: 1,
    reason:
      "finds the invoice a corrective corrects, to reach the one it replaced; it sums nothing",
  },
  {
    file: "apps/server/src/corrective-delivery.ts",
    fragment: "eq(sales.correctsSaleId, targetId),",
    lines: 1,
    reason:
      "lists an invoice's corrective full invoices, its replacement left out, to read how the last one went; it sums nothing",
  },
  {
    file: "packages/orders-sales/src/invoice-typing.ts",
    fragment: "eq(sales.correctsSaleId, receiptId),",
    lines: 1,
    reason:
      "finds a receipt's replacement written before its credit, to name it on the credit and the full invoice; it sums nothing",
  },
  {
    file: "apps/server/src/orders-detail.ts",
    fragment: "eq(sales.correctsSaleId, link.creditId), eq(sales.replacesOriginal, true)",
    lines: 1,
    reason: "finds the credit's replacement itself, to name it beside the credit",
  },
  {
    file: "apps/server/src/find-bill-transactions.ts",
    fragment: "from sales t where t.id = s.corrects_sale_id",
    lines: 1,
    reason:
      "reads the sale a corrective corrects, to type the row; its correctives are summed through correctivesOf",
  },
  {
    file: "packages/fiscal-verifactu/src/filing-cases.ts",
    fragment: "where replacement.corrects_sale_id = corrective.corrects_sale_id",
    lines: 1,
    reason:
      "asks whether a refused correction's bill has a replacement, for the fix the page offers; it sums nothing",
  },
  {
    file: "packages/fiscal-verifactu/src/receipt-and-invoice-held.ts",
    fragment:
      "where replacement.corrects_sale_id = ${saleId} and replacement.replaces_original = 1",
    lines: 1,
    reason:
      "finds a receipt's or full invoice's replacement, whose filing says whether AEAT holds it; it sums nothing",
  },
  {
    file: "packages/db/src/correctives-of.ts",
    fragment: "ownCorrectivesOf(",
    lines: 2,
    reason: "the helper itself, and correctivesOf building on it",
  },
  {
    file: "apps/server/src/sale-payments.ts",
    fragment: "ownCorrectivesOf(",
    lines: 2,
    reason:
      "a link's full invoice lists the refunds filed against its original before it, and the deposits the original backed out before the link; later ones print on its own correctives",
  },
  {
    file: "apps/server/src/partial-corrective.ts",
    fragment: ".where(inArray(sales.correctsSaleId, targets))",
    lines: 1,
    reason:
      "finds the newest corrective of each deposit's correction target, the credit a filing printed, to read its print status",
  },
  {
    file: "apps/server/src/bill-reopen-change.ts",
    fragment: "ownCorrectivesOf(",
    lines: 1,
    reason:
      "finds the money given back on the bill's own receipt before it was reissued, row by row, to keep it at the close",
  },
  {
    file: "apps/server/src/copied-row-dishes.ts",
    fragment: "eq(sales.correctsSaleId, link.originalId), eq(sales.replacesOriginal, true)",
    lines: 1,
    reason: "finds the replacement itself, to read the rows a full invoice copied from it",
  },
  {
    file: "apps/server/src/customer-search-visits.ts",
    fragment: "from documents d join sales s on s.corrects_sale_id = d.id",
    lines: 1,
    reason: "lists the corrective invoices of the bills a customer search found; it sums nothing",
  },
];

function sourceFilesIn(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry !== "testing") out.push(...sourceFilesIn(full));
    } else if (st.isFile() && full.endsWith(".ts") && !full.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

function productionSources(): string[] {
  return ["apps", "packages"]
    .flatMap((root) =>
      readdirSync(join(repoRoot, root)).map((name) => join(repoRoot, root, name, "src")),
    )
    .filter((dir) => statSync(dir, { throwIfNoEntry: false })?.isDirectory() === true)
    .flatMap(sourceFilesIn)
    .map((file) => relative(repoRoot, file))
    .sort();
}

/** Every matching line, as `file: line`. */
function correctiveMatches(file: string, source: string): string[] {
  return source
    .split("\n")
    .filter(
      (line) => SQL_EQUALITY.test(line) || DRIZZLE_MATCH.test(line) || OWN_CORRECTIVES.test(line),
    )
    .map((line) => `${file}: ${line.trim()}`);
}

function matchesEntry(match: string, entry: (typeof ALLOWED)[number]): boolean {
  return match.startsWith(`${entry.file}: `) && match.includes(entry.fragment);
}

describe("sums of a sale's correctives go through correctivesOf", () => {
  const matches = productionSources().flatMap((file) =>
    correctiveMatches(file, readFileSync(join(repoRoot, file), "utf8")),
  );

  it("scans a non-empty tree", () => {
    expect(productionSources().length).toBeGreaterThan(500);
    expect(matches.length).toBeGreaterThan(0);
  });

  it("finds no corrective match outside the allowlist", () => {
    expect(matches.filter((match) => !ALLOWED.some((entry) => matchesEntry(match, entry)))).toEqual(
      [],
    );
  });

  it("matches each allowlist entry on exactly as many lines as it names", () => {
    const wrong = ALLOWED.map((entry) => ({
      entry: `${entry.file}: ${entry.fragment}`,
      expected: entry.lines,
      found: matches.filter((match) => matchesEntry(match, entry)).length,
    })).filter(({ expected, found }) => expected !== found);
    expect(wrong).toEqual([]);
  });
});

describe("negative controls", () => {
  it("flags the shapes the readers used before correctivesOf", () => {
    const shapes = [
      "coalesce((select sum(c.total) from sales c where c.corrects_sale_id = s.id),0)",
      "exists (select 1 from sales c where c.corrects_sale_id = r.sale_id)",
      ".where(eq(corrections.correctsSaleId, saleId)),",
      ".innerJoin(correction, eq(correction.correctsSaleId, deferredClosures.saleId))",
      ".where(inArray(sales.correctsSaleId, [...saleIds]))",
      "join sales c on s.id = c.corrects_sale_id",
      "ownCorrectivesOf(sql`${sales}`, sql`${saleId}`),",
    ];
    expect(shapes.map((line) => correctiveMatches("x.ts", line).length)).toEqual(
      shapes.map(() => 1),
    );
  });

  it("leaves a filter, a walk to the original and a lookup of the original alone", () => {
    const shapes = [
      "where s.corrects_sale_id is null",
      "select g.sale_id, s.corrects_sale_id from invoice_scope g",
      ".where(eq(sales.id, sale.correctsSaleId))",
      "isNull(sales.correctsSaleId),",
    ];
    expect(shapes.flatMap((line) => correctiveMatches("x.ts", line))).toEqual([]);
  });
});
