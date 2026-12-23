import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { setMenuPartsLeft } from "@waitron/core";
import { billReopenings, correctivesOf, saleLines, sales, type Transaction } from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  isZeroDecimal,
  subtractDecimal,
  type Decimal,
} from "@waitron/shared";
import { productKey } from "./added-rows.js";
import { givenBackSql } from "./closed-bill-money.js";
import type { KeptBillLines } from "./kept-bill-lines.js";
import { soldGross } from "./receipt-lines.js";
import { readRestatedInvoice, type RateMoney, type RestatedInvoice } from "./restated-invoice.js";
import { originalsOf } from "./sale-originals.js";
import type { TillSaleLine, TillSaleResult } from "./till-sale.js";

type InvoiceRow = Pick<
  typeof saleLines.$inferSelect,
  "id" | "setMenuRole" | "setMenuPart" | "productId" | "name" | "variantName" | "lineGross"
>;

type Sale = typeof sales.$inferSelect;

/**
 * The total, VAT split and lines `sale` prints, its lines as `linesOf` builds a sale's own: a
 * restatement prints its corrected bill's total and split, and the lines kept when a reopened bill
 * was last closed ({@link keptLines}) or, with none, its invoice's lines with what its versions gave
 * back taken off them and the lines its versions added; any other sale prints its own
 * ({@link ownLines}).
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
      lines: await ownLines(tx, sale, linesOf),
    };
  }
  const [invoice] = await tx.select().from(sales).where(eq(sales.id, sale.correctsSaleId!));
  const printed = await linesOf(invoice!);
  const lines = withRestatedDiscounts(printed.lines.lines, printed.dishes, restated);
  const kept = await keptLines(tx, invoice!, restated);
  if (kept !== null)
    return {
      total: restated.total,
      vatBreakdown: restated.vatBreakdown,
      lines: inPlaceOf(printed.lines, kept, lines.slice(printed.dishes.length)),
    };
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

type Printed = Pick<TillSaleResult, "lines" | "billAdjustments">;

/** What the filed rows say of the document printed, for {@link standsFor} to check kept lines
 * against. */
type Filed = Pick<RestatedInvoice, "versions" | "vatBreakdown" | "advances"> & {
  charged: readonly Pick<InvoiceRow, "productId" | "name" | "variantName">[];
};

function inPlaceOf<Lines extends { lines: TillSaleLine[] }>(
  own: Lines,
  kept: Printed,
  advances: readonly TillSaleLine[],
): Lines {
  const rest: Lines & Printed = { ...own };
  delete rest.billAdjustments;
  return { ...rest, ...kept, lines: [...kept.lines, ...advances] };
}

/** The lines of a sale that restates nothing: its own, or, for an invoice made from a receipt or
 * invoice after a reopened bill's close corrected it, the lines kept then when {@link keptLines}
 * finds they stand for it. */
async function ownLines<Lines extends { lines: TillSaleLine[] }>(
  tx: Transaction,
  sale: Sale,
  linesOf: (sale: Sale) => Promise<{ dishes: readonly InvoiceRow[]; lines: Lines }>,
): Promise<Lines> {
  const printed = await linesOf(sale);
  // A bill's own receipt or invoice was made from no other sale.
  if (sale.workingOrderId !== null || (sale.correctsSaleId !== null && !sale.replacesOriginal))
    return printed.lines;
  const advances = printed.lines.lines.slice(printed.dishes.length);
  const kept = await keptLines(tx, sale, {
    versions: [],
    vatBreakdown: sale.vatBreakdown.map(({ rate, base, tax }) => ({
      rate: decimal(rate),
      base: decimal(base),
      tax: decimal(tax),
    })),
    charged: printed.dishes.filter((row) => (row.lineGross ?? 0) > 0),
    advances: advances.map((line) => ({
      rate: decimalToBasisPoints(decimal(line.vatRate!)),
      gross: centsOf(line.gross),
      base: centsOf(line.net?.base ?? "0.00"),
    })),
  });
  return kept === null ? printed.lines : inPlaceOf(printed.lines, kept, advances);
}

/**
 * The goods lines to print for `invoice` as the corrections {@link countedCorrections} selects leave
 * it: the ones kept with the last of them this box wrote, never the latest dated, as the box's clock
 * can step back. Null, for the paper to be worked out from the filed rows
 * instead, when that one kept none, kept them in a version not known here, or {@link standsFor}
 * refuses them.
 */
async function keptLines(tx: Transaction, invoice: Sale, filed: Filed): Promise<Printed | null> {
  const [last] = await tx
    .select({ kept: billReopenings.printedLines })
    .from(sales)
    .leftJoin(billReopenings, eq(billReopenings.correctiveSaleId, sales.id))
    .where(
      and(
        countedCorrections(invoice, filed.versions),
        // A correction of the customer's details holds no line and changes no dish.
        sql`exists (select 1 from ${saleLines} where ${saleLines.saleId} = ${sales.id})`,
      ),
    )
    .orderBy(desc(sql`${sales}.rowid`))
    .limit(1);
  const kept = last?.kept as KeptBillLines | null | undefined;
  return kept?.version === 1 && standsFor(kept, invoice, filed) ? printedOf(kept, invoice) : null;
}

/** The corrections in `versions`, and every one written before `invoice` of a sale it was made
 * from; for a replacement, before the sale it replaces, which it repeats as issued. */
const countedCorrections = (invoice: Sale, versions: readonly string[]) =>
  and(
    sql`${sales.id} in (${originalsOf(invoice.id)}
      select c.id from originals o join sales c on ${correctivesOf(sql`c`, sql`o.id`)})`,
    or(
      inArray(sales.id, [...versions]),
      sql`${sales}.rowid < (select rowid from sales where id = ${
        invoice.replacesOriginal ? invoice.correctsSaleId : invoice.id
      })`,
    ),
  );

/** Whether `kept` may be stored for the correction `saleId`: its own paper prints them, or never
 * prints them, as one by differences and one that counts money given back do not. An invoice made
 * from the corrected sale later may print those kept with one by differences. */
export async function correctionPrints(
  tx: Transaction,
  saleId: string,
  kept: KeptBillLines,
): Promise<boolean> {
  const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
  const restated = await readRestatedInvoice(tx, sale!);
  if (restated === null) return true;
  const [invoice] = await tx.select().from(sales).where(eq(sales.id, sale!.correctsSaleId!));
  if (standsFor(kept, invoice!, restated)) return true;
  const [givenBack] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(and(countedCorrections(invoice!, restated.versions), givenBackSql(sql`${sales}`)))
    .limit(1);
  return givenBack !== undefined;
}

const isFull = (invoice: Sale) => invoice.counterpartyTaxId !== null;
const printedOf = (kept: KeptBillLines, invoice: Sale): Printed =>
  isFull(invoice) ? kept.invoice : kept.receipt;

/**
 * Whether `kept` prints what `filed` says `invoice` came to: its lines add up to the split they were
 * priced at, that split less the advances is the filed one at every rate, and each product still
 * charged has a line. The lines are added up over all rates at once: a free dish prints as sold,
 * while the split shares the bill's price over it.
 */
function standsFor(kept: KeptBillLines, invoice: Sale, filed: Filed): boolean {
  const full = isFull(invoice);
  const { lines } = printedOf(kept, invoice);
  const split = splitCents(kept.vatBreakdown);
  const left = new Map<number, { gross: number; base: number }>();
  const add = ({ rate, gross, base }: RateMoney, sign: 1 | -1) => {
    const was = left.get(rate) ?? { gross: 0, base: 0 };
    left.set(rate, { gross: was.gross + sign * gross, base: was.base + sign * base });
  };
  for (const money of [...split, ...filed.advances]) add(money, 1);
  for (const money of splitCents(filed.vatBreakdown)) add(money, -1);
  const products = new Set(kept.products);
  return (
    sum(lines.map((line) => centsOf(line.gross))) === sum(split.map(({ gross }) => gross)) &&
    (!full ||
      sum(lines.map((line) => centsOf(line.net!.base))) === sum(split.map(({ base }) => base))) &&
    [...left.values()].every(({ gross, base }) => gross === 0 && (!full || base === 0)) &&
    filed.charged.every((row) => products.has(productKey(row)))
  );
}

const centsOf = (amount: string) => decimalToCents(decimal(amount));

const sum = (cents: readonly number[]) => cents.reduce((total, each) => total + each, 0);

function splitCents(split: readonly { rate: string; base: string; tax: string }[]): RateMoney[] {
  return split.map((group) => {
    const base = centsOf(group.base);
    return {
      rate: decimalToBasisPoints(decimal(group.rate)),
      gross: base + centsOf(group.tax),
      base,
    };
  });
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
