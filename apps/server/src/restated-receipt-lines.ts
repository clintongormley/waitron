import { eq, inArray } from "drizzle-orm";
import { setMenuPartsLeft } from "@waitron/core";
import { sales, type saleLines, type Transaction } from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  decimalToCents,
  isZeroDecimal,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import { soldGross } from "./receipt-lines.js";
import { readRestatedInvoice, type RestatedInvoice } from "./restated-invoice.js";
import type { TillSaleLine } from "./till-sale.js";

type InvoiceRow = Pick<typeof saleLines.$inferSelect, "id" | "setMenuRole" | "setMenuPart">;

type Sale = typeof sales.$inferSelect;

/**
 * The total, VAT split and lines `sale` prints, its lines as `linesOf` builds a sale's own: a
 * restatement prints its corrected bill's total and split, its invoice's lines with what its
 * versions gave back taken off them, and the lines its versions added; any other sale prints its
 * own.
 */
export async function readVersionLines<Lines extends { lines: TillSaleLine[] }>(
  tx: Transaction,
  sale: Sale,
  linesOf: (sale: Sale) => Promise<{ dishes: readonly InvoiceRow[]; lines: Lines }>,
): Promise<{
  total: Decimal;
  vatBreakdown: RestatedInvoice["vatBreakdown"] | Sale["vatBreakdown"];
  lines: Lines & { reductions?: RestatedInvoice["reductions"] };
}> {
  const restated = await readRestatedInvoice(tx, sale);
  if (restated === null) {
    return {
      total: centsToDecimal(sale.total),
      vatBreakdown: sale.vatBreakdown,
      lines: (await linesOf(sale)).lines,
    };
  }
  const [invoice] = await tx.select().from(sales).where(eq(sales.id, sale.correctsSaleId!));
  const printed = await linesOf(invoice!);
  const lines = withRestatedDiscounts(printed.lines.lines, printed.dishes, restated);
  const added = await addedLines(tx, invoice!.id, restated, linesOf);
  return {
    total: restated.total,
    vatBreakdown: restated.vatBreakdown,
    lines: {
      ...printed.lines,
      lines: [
        ...lines.slice(0, printed.dishes.length),
        ...added.filter((line) => !line.advance),
        ...lines.slice(printed.dishes.length),
        ...added.filter((line) => line.advance),
      ],
      ...(restated.reductions.length === 0 ? {} : { reductions: restated.reductions }),
    },
  };
}

/** The lines `restated`'s versions added naming no line of the invoice, as each version's own
 * receipt builds them, with what later versions took off them. */
async function addedLines(
  tx: Transaction,
  invoiceId: string,
  restated: RestatedInvoice,
  linesOf: (
    sale: Sale,
  ) => Promise<{ dishes: readonly InvoiceRow[]; lines: { lines: TillSaleLine[] } }>,
): Promise<TillSaleLine[]> {
  const rows = restated.rows.filter(
    ({ line }) => line.saleId !== invoiceId && !restated.backedOut.includes(line.id),
  );
  if (rows.length === 0) return [];
  const versions = await tx
    .select()
    .from(sales)
    .where(inArray(sales.id, [...new Set(rows.map((row) => row.line.saleId))]));
  const printedById = new Map<string, TillSaleLine>();
  for (const version of versions) {
    const printed = await linesOf(version);
    restated.deductionIds
      .get(version.id)!
      .forEach((id, i) => printedById.set(id, printed.lines.lines[printed.dishes.length + i]!));
    printed.dishes.forEach((dish, i) => printedById.set(dish.id, printed.lines.lines[i]!));
  }
  return rows.map((row) => withDiscount(printedById.get(row.line.id)!, row, ZERO));
}

/**
 * The invoice's receipt `lines`, one per entry of `dishes` in order and then the advances, as the
 * corrected bill `restated` shows them: each line keeps its quantity and prints what was given back
 * off it as a discount beneath it, a full one when nothing is left of its price. What was given
 * back off divided set menus' shares prints on the set menus' own rows, shared over them by
 * core's `setMenuPartsLeft`. A full
 * invoice's lines state filed figures instead (`filedAfter`). An advance a version backed out is
 * left off.
 */
function withRestatedDiscounts(
  lines: readonly TillSaleLine[],
  dishes: readonly InvoiceRow[],
  restated: RestatedInvoice,
): TillSaleLine[] {
  const rows = new Map(restated.rows.map((row) => [row.line.id, row]));
  const partsLeft = setMenuPartsLeft(
    dishes,
    new Map(restated.rows.map((row) => [row.line.id, decimalToCents(row.setMenuPartTaken)])),
  );
  const shareTaken = (dish: InvoiceRow): Decimal =>
    dish.setMenuRole === "set_menu" && dish.setMenuPart !== null && dish.setMenuPart < 0
      ? centsToDecimal(partsLeft.get(dish.id)! - dish.setMenuPart)
      : ZERO;
  // The advances follow the dishes in the order of their deduction lines.
  const deductions = restated.rows.filter((row) => row.line.advanceRole === "deduction");
  const backedOut = new Set(restated.backedOut);
  return lines.flatMap((line, i) => {
    const dish = dishes[i];
    if (dish === undefined) {
      return backedOut.has(deductions[i - dishes.length]!.line.id) ? [] : [line];
    }
    return [withDiscount(line, rows.get(dish.id), shareTaken(dish))];
  });
}

/** `line` with what the versions gave back off it, `row`'s discount and `shareTaken`, beneath it. */
function withDiscount(
  line: TillSaleLine,
  row: RestatedInvoice["rows"][number] | undefined,
  shareTaken: Decimal,
): TillSaleLine {
  if (line.net !== undefined) return row === undefined ? line : filedAfter(line, line.net, row);
  const off = addDecimal(row?.discount ?? ZERO, shareTaken);
  if (isZeroDecimal(off)) return line;
  const sold = soldGross(line);
  const left = subtractDecimal(sold, off);
  return {
    ...line,
    gross: line.setMenuPart === undefined ? left : addDecimal(decimal(line.setMenuPart), left),
    listGross: line.listGross ?? sold,
    adjustments: [
      ...(line.adjustments ?? []),
      {
        kind: line.listGross === undefined && isZeroDecimal(left) ? "comp" : "discount",
        amount: off,
      },
    ],
  };
}

const ZERO = decimal("0.00");

/**
 * A full invoice's line after the versions: its table states filed figures, so the line's gross,
 * base, VAT and part are what is left of its filed ones, and everything given back off it, its
 * set-menu share included, prints beneath it from the filed total it keeps at its unit price, as a
 * full invoice reissued from a receipt prints what corrections took (`keepsUnitPrice`).
 */
function filedAfter(
  line: TillSaleLine,
  net: NonNullable<TillSaleLine["net"]>,
  row: RestatedInvoice["rows"][number],
): TillSaleLine {
  const off = addDecimal(row.discount, row.setMenuPartTaken);
  if (isZeroDecimal(off)) return line;
  const gross = subtractDecimal(decimal(line.gross), off);
  const base = subtractDecimal(decimal(net.base), row.baseTaken);
  return {
    ...line,
    gross,
    ...(line.setMenuPart === undefined
      ? {}
      : { setMenuPart: subtractDecimal(decimal(line.setMenuPart), row.setMenuPartTaken) }),
    listGross: line.listGross ?? line.gross,
    ...(line.listUnitPriceGross === undefined ? { keepsUnitPrice: true as const } : {}),
    net: { ...net, base, ...(net.tax === undefined ? {} : { tax: subtractDecimal(gross, base) }) },
    adjustments: [
      ...(line.adjustments ?? []),
      {
        kind: line.listGross === undefined && isZeroDecimal(gross) ? "comp" : "discount",
        amount: off,
      },
    ],
  };
}
