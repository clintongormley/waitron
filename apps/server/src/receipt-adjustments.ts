import { readBillAdjustments } from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import { invoiceSeries, saleReissues, sales, saleLines } from "@waitron/db";
import { formatInvoiceNumber, receiptGrosses } from "@waitron/core";
import { splitGross } from "@waitron/menu";
import { and, eq, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  addDecimal,
  basisPointsToDecimal,
  centsToDecimal,
  compareDecimal,
  type Decimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  decimalToThousandths,
  isZeroDecimal,
  localCalendarDate,
  negateDecimal,
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
} from "@waitron/shared";
import {
  groupByParent,
  soldGross,
  ticketLinesFrom,
  trimQuantityForDisplay,
  withReceiptListPrices,
  type ReceiptSource,
} from "./receipt-lines.js";
import { VENUE_SERVICE } from "./modules.js";
import type { AdvanceGroup } from "./advance-deduction.js";
import { advanceOwnGroups } from "./advance-own-groups.js";
import { withPrintedParts } from "./printed-set-menu-parts.js";
import type { ReceiptAdjustment, TillSaleLine, TillSaleResult } from "./till-sale.js";
import type { PricedInvoice } from "./working-order-invoice.js";
import {
  hasStoredLines,
  readStoredOrder,
  type GrossOrder,
  type OrderLineIdentity,
} from "./stored-order-lines.js";

/**
 * `lines`, each holding the gross unit price it was sold at: a line rebuilt from a sale's rows takes
 * it from its order's stored line of the same number, and only while that line still has the same
 * quantity, price quantity and total; otherwise, and when the order holds no line, it gets none.
 * `read` is the order as a caller already read it, null when it has no stored lines.
 */
async function withSoldPrices(
  tx: Transaction,
  workingOrderId: string | null,
  lines: readonly ReceiptSource[],
  read?: GrossOrder | null,
): Promise<readonly ReceiptSource[]> {
  if (
    workingOrderId === null ||
    read === null ||
    lines.every((line) => line.grossUnitPrice !== undefined) ||
    (read === undefined && !(await hasStoredLines(tx, workingOrderId)))
  ) {
    return lines;
  }
  const same = (a: string, b: string) => compareDecimal(decimal(a), decimal(b)) === 0;
  const stored = new Map(
    (read ?? (await readStoredOrder(tx, workingOrderId))).gross.lines.map((line) => [
      line.lineNo,
      line,
    ]),
  );
  return lines.map((line) => {
    const order = stored.get(line.lineNo);
    return line.grossUnitPrice === undefined &&
      order !== undefined &&
      same(order.quantity, line.quantity) &&
      same(order.priceQuantity ?? "1", line.priceQuantity ?? "1") &&
      same(order.lineGross, line.lineGross)
      ? { ...line, grossUnitPrice: order.grossUnitPrice }
      : line;
  });
}

/**
 * The receipt's lines for `priced` (`ticketLinesFrom`), with the comps and discounts it prints as
 * their own lines: each line's beneath the row it was made on, or the part it carved off, and each
 * on the whole bill after the goods. When the bill's records no longer add up to its lines (a part
 * cancelled after it was discounted, for one) each dish instead prints what its rows lost, which
 * always adds up. Presentation only: nothing here is filed. `advanceGroups`, by advance, are the
 * groups the sale's advance lines were taken from, when the caller holds them.
 */
export async function receiptLines(
  tx: Transaction,
  workingOrderId: string | null,
  priced: { lines: readonly ReceiptSource[] },
  identities: readonly Pick<OrderLineIdentity, "id" | "listUnitGross" | "lineIds">[],
  saleId?: string,
  stored?: GrossOrder | null,
  advanceGroups?: ReadonlyMap<string, { groups: readonly AdvanceGroup[] }>,
): Promise<Pick<TillSaleResult, "lines" | "billAdjustments">> {
  const filed = saleId === undefined ? undefined : await readFiledLines(tx, saleId);
  const dishes = await dishLines(tx, workingOrderId, priced, identities, filed, stored);
  const advances = filed?.filter((row) => row.advance !== null) ?? [];
  if (advances.length === 0) return dishes;
  const fullInvoice = filed![0]!.counterpartyTaxId !== null;
  const own =
    advanceGroups ??
    (await advanceOwnGroups(
      tx,
      advances.map((row) => row.deductsSaleId!),
      saleId,
    ));
  // A reversal and its replacement can name the same advance at different balances.
  const reversed = new Map<string, readonly AdvanceGroup[]>();
  for (const source of new Set(advances.map((row) => row.reversedSaleId))) {
    if (source === null) continue;
    const rows = advances.filter((row) => row.reversedSaleId === source);
    const earlier = await advanceOwnGroups(
      tx,
      rows.map((row) => row.deductsSaleId!),
      source,
    );
    for (const row of rows) reversed.set(row.id, earlier.get(row.deductsSaleId!)!.groups);
  }
  const grosses = receiptGrosses(
    filed!.map((row) => ({
      id: row.id,
      lineTotal: row.base,
      lineGross: row.gross,
      vatRate: row.rate,
    })),
    filed![0]!.vatBreakdown,
  );
  return {
    ...dishes,
    lines: [
      ...dishes.lines,
      ...advances.map((row) =>
        advanceLine(
          row,
          grosses.get(row.id)!,
          fullInvoice,
          reversed.get(row.id) ?? own.get(row.deductsSaleId!)!.groups,
        ),
      ),
    ],
  };
}

const reversedLine = alias(saleLines, "reversed_line");
const advanceSales = alias(sales, "advance_sales");
const advanceSeries = alias(invoiceSeries, "advance_series");
const advanceReissues = alias(saleReissues, "advance_reissues");
const advanceInvoices = alias(sales, "advance_invoices");
const advanceInvoiceSeries = alias(invoiceSeries, "advance_invoice_series");

/** The sale's filed lines, each line taking an advance off naming that advance as its own ticket
 * does, or, once its receipt was made a full invoice, as that full invoice does. One read,
 * whatever the number of lines. */
async function readFiledLines(tx: Transaction, saleId: string) {
  const rows = await tx
    .select({
      id: saleLines.id,
      lineNo: saleLines.lineNo,
      descriptions: saleLines.descriptions,
      quantity: saleLines.quantity,
      unitPrice: saleLines.unitPrice,
      priceQuantity: saleLines.priceQuantity,
      base: saleLines.lineTotal,
      rate: saleLines.vatRate,
      gross: saleLines.lineGross,
      listGross: saleLines.listGross,
      listUnitPriceGross: saleLines.listUnitPriceGross,
      setMenuPart: saleLines.setMenuPart,
      setMenuRole: saleLines.setMenuRole,
      counterpartyTaxId: sales.counterpartyTaxId,
      vatBreakdown: sales.vatBreakdown,
      reissued: saleReissues.invoiceSaleId,
      reversedSaleId: reversedLine.saleId,
      advanceRole: saleLines.advanceRole,
      deductsSaleId: saleLines.deductsSaleId,
      advanceTicket: {
        code: advanceSeries.code,
        number: advanceSales.invoiceNumber,
        issuedAt: advanceSales.issuedAt,
        offset: advanceSales.issuedOffsetMinutes,
      },
      fullInvoiceTicket: {
        code: advanceInvoiceSeries.code,
        number: advanceInvoices.invoiceNumber,
        issuedAt: advanceInvoices.issuedAt,
        offset: advanceInvoices.issuedOffsetMinutes,
      },
    })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    // A replacement repeats the lines of the invoice it replaces, and only an original is replaced.
    .leftJoin(
      saleReissues,
      or(
        eq(saleReissues.invoiceSaleId, sales.id),
        and(eq(sales.replacesOriginal, true), eq(saleReissues.invoiceSaleId, sales.correctsSaleId)),
      ),
    )
    .leftJoin(reversedLine, eq(reversedLine.id, saleLines.correctsLineId))
    .leftJoin(advanceSales, eq(advanceSales.id, saleLines.deductsSaleId))
    .leftJoin(advanceSeries, eq(advanceSeries.id, advanceSales.seriesId))
    .leftJoin(advanceReissues, eq(advanceReissues.originalSaleId, saleLines.deductsSaleId))
    .leftJoin(advanceInvoices, eq(advanceInvoices.id, advanceReissues.invoiceSaleId))
    .leftJoin(advanceInvoiceSeries, eq(advanceInvoiceSeries.id, advanceInvoices.seriesId))
    .where(eq(sales.id, saleId))
    .orderBy(saleLines.lineNo);
  return withPrintedParts(rows).map(
    ({ reissued, advanceRole, advanceTicket, fullInvoiceTicket, ...row }) => {
      const ticket = fullInvoiceTicket.number === null ? advanceTicket : fullInvoiceTicket;
      return {
        ...row,
        reissued: reissued !== null,
        advance:
          advanceRole !== "deduction"
            ? null
            : {
                invoiceNumber: formatInvoiceNumber(ticket.code!, ticket.number!),
                issuedOn: localCalendarDate(new Date(ticket.issuedAt!), ticket.offset!),
              },
      };
    },
  );
}

const ZERO_MONEY = decimal("0.00");

type FiledLine = Awaited<ReturnType<typeof readFiledLines>>[number];

/** A line taking an advance off, never merged with another; beneath it, when `groups` has the
 * line's rate, the advance's own figures at that rate, which can differ from the line's own base
 * where AEAT's sign rule moved what was left (`advance-deduction.ts`). A line taking off less than
 * the advance's gross at its rate (Keep the difference) shows the part it took, split as
 * `keptCredit` in `bill-advances.ts` split it when the invoice was issued. */
function advanceLine(
  row: FiledLine,
  gross: Decimal,
  fullInvoice: boolean,
  groups: readonly AdvanceGroup[],
): TillSaleLine {
  const rate = basisPointsToDecimal(row.rate);
  const group = groups.find((group) => compareDecimal(group.rate, rate) === 0);
  // A credit of the invoice gives the line back at a positive gross.
  const taken = compareDecimal(gross, ZERO_MONEY) < 0 ? negateDecimal(gross) : gross;
  const own =
    group === undefined || compareDecimal(taken, addDecimal(group.base, group.tax)) >= 0
      ? group
      : splitGross(taken, rate);
  return {
    descriptions: row.descriptions,
    quantity: trimQuantityForDisplay(thousandthsToDecimal(row.quantity)),
    gross,
    vatRate: rate,
    parentLineNo: null,
    advance: own === undefined ? row.advance! : { ...row.advance!, base: own.base, tax: own.tax },
    ...(fullInvoice
      ? {
          net: {
            unitPrice: centsToDecimal(row.unitPrice),
            priceQuantity: thousandthsToDecimal(row.priceQuantity),
            base: centsToDecimal(row.base),
            rate,
            tax: subtractDecimal(gross, centsToDecimal(row.base)),
          },
        }
      : {}),
  };
}

/** The goods lines a receipt of `invoice` prints when its rows are filed as priced: a full invoice's
 * as filed, a simplified one's as sold. {@link receiptLines} of a bill whose sale is not written
 * yet. */
export async function pricedReceiptLines(
  tx: Transaction,
  invoice: Pick<PricedInvoice, "id" | "priced" | "gross" | "identities">,
  fullInvoice: boolean,
): Promise<Pick<TillSaleResult, "lines" | "billAdjustments">> {
  const cents = (amount: string | null | undefined) =>
    amount == null ? null : decimalToCents(decimal(amount));
  const rows = withReceiptListPrices(invoice.priced.lines, invoice.identities);
  const filed = withPrintedParts(
    rows.map((row) => ({
      lineNo: row.lineNo,
      rate: decimalToBasisPoints(decimal(row.vatRate)),
      setMenuRole: row.setMenuRole ?? null,
      setMenuPart: cents(row.setMenuPart),
      counterpartyTaxId: fullInvoice ? "" : null,
      reissued: false,
      gross: cents(row.lineGross),
      base: cents(row.lineTotal)!,
      unitPrice: cents(row.unitPrice)!,
      priceQuantity: decimalToThousandths(decimal(row.priceQuantity ?? "1")),
      listGross: cents(row.listGross),
      listUnitPriceGross: cents(row.listUnitPriceGross),
    })),
  );
  const lines = rows.map((row, i) => ({ ...row, lineGross: invoice.gross.lines[i]!.lineGross }));
  return dishLines(tx, invoice.id, { lines }, invoice.identities, filed, undefined);
}

async function dishLines(
  tx: Transaction,
  workingOrderId: string | null,
  priced: { lines: readonly ReceiptSource[] },
  identities: readonly Pick<OrderLineIdentity, "id" | "listUnitGross" | "lineIds">[],
  filed:
    | readonly Pick<
        FiledLine,
        | "lineNo"
        | "rate"
        | "setMenuPart"
        | "counterpartyTaxId"
        | "reissued"
        | "gross"
        | "base"
        | "unitPrice"
        | "priceQuantity"
        | "listGross"
        | "listUnitPriceGross"
      >[]
    | undefined,
  stored: GrossOrder | null | undefined,
): Promise<Pick<TillSaleResult, "lines" | "billAdjustments">> {
  const each = await VENUE_SERVICE.readLinesSoldInEach(
    tx,
    identities.flatMap((identity, i) => (priced.lines[i]?.unitName != null ? [identity.id] : [])),
  );
  // A full invoice prints no price each, so it never reads the order's lines for one.
  const fullInvoice = filed?.[0]?.counterpartyTaxId != null;
  let lines = ticketLinesFrom(
    {
      lines: fullInvoice
        ? priced.lines
        : await withSoldPrices(tx, workingOrderId, priced.lines, stored),
    },
    identities,
  ).map((line, i) => (each.has(identities[i]!.id) ? { ...line, soldInEach: true as const } : line));
  if (filed !== undefined) {
    const byLineNo = new Map(filed.map((line) => [line.lineNo, line]));
    // Every caller gives a line's sold amount, so a divided set menu's filed part is added back.
    lines = lines.map((line, i) => {
      const row = byLineNo.get(priced.lines[i]!.lineNo)!;
      const vatRate = basisPointsToDecimal(row.rate);
      if (row.setMenuPart === null) return { ...line, vatRate };
      const setMenuPart = centsToDecimal(row.setMenuPart);
      return {
        ...line,
        vatRate,
        gross: addDecimal(decimal(line.gross), setMenuPart),
        setMenuPart,
      };
    });
    if (fullInvoice) {
      lines = lines.map((line, i) => {
        const row = byLineNo.get(priced.lines[i]!.lineNo)!;
        // A full invoice made from a receipt stores a list total on every line, and a list unit
        // price only where the receipt's line had one.
        const keepsUnitPrice = row.reissued && row.listUnitPriceGross === null;
        const listGross = keepsUnitPrice && row.listGross === row.gross ? null : row.listGross;
        const display = { ...line };
        delete display.listGross;
        delete display.listUnitPriceGross;
        delete display.unitPriceGross;
        delete display.priceQuantity;
        return {
          ...display,
          // A free item's share of the price paid (A445) is on the filed row, not the bill's line.
          ...(row.gross === null ? {} : { gross: centsToDecimal(row.gross) }),
          ...(listGross === null ? {} : { listGross: centsToDecimal(listGross) }),
          ...(listGross === null
            ? {}
            : row.listUnitPriceGross !== null
              ? { listUnitPriceGross: centsToDecimal(row.listUnitPriceGross) }
              : keepsUnitPrice
                ? { keepsUnitPrice: true as const }
                : {}),
          net: {
            unitPrice: centsToDecimal(row.unitPrice),
            priceQuantity: thousandthsToDecimal(row.priceQuantity),
            base: centsToDecimal(row.base),
            rate: basisPointsToDecimal(row.rate),
            ...(row.gross === null
              ? {}
              : { tax: subtractDecimal(centsToDecimal(row.gross), centsToDecimal(row.base)) }),
          },
        };
      });
    }
  }
  if (!lines.some((line) => line.listGross !== undefined)) return { lines };
  const records = workingOrderId === null ? [] : await readBillAdjustments(tx, workingOrderId);

  // A row grouped from portions stands for each of its lines, and so takes each one's records.
  const rowIndex = new Map<string | undefined, number>(
    identities.flatMap((identity, i) => (identity.lineIds ?? [identity.id]).map((id) => [id, i])),
  );
  const byLine = new Map<number, ReceiptAdjustment[]>();
  const onBill: ReceiptAdjustment[] = [];
  let placed = true;
  let takenOff = decimal("0.00");
  for (const record of records) {
    // A record that took nothing, as a 10% after Free on its dish, prints nothing; `withFamilies`
    // still reads its splits.
    if (isZeroDecimal(record.reduction)) continue;
    takenOff = addDecimal(takenOff, record.reduction);
    const entry: ReceiptAdjustment = {
      kind: record.full ? "comp" : "discount",
      ...(record.percentBp === null ? {} : { percentBp: record.percentBp }),
      amount: record.reduction,
    };
    if (record.lineId === null) {
      onBill.push(entry);
      continue;
    }
    // Only a part carved off the line moves to the row split from it: a whole line can also split,
    // into two prices, and that second row can be numbered after other dishes.
    const row = record.partOfLine
      ? record.splits.find((split) => split.from === record.lineId)?.to
      : record.lineId;
    const at = rowIndex.get(row);
    if (at === undefined) {
      placed = false;
      continue;
    }
    const entries = byLine.get(at);
    if (entries === undefined) byLine.set(at, [entry]);
    else entries.push(entry);
  }

  const listed = sumDecimals(
    lines.map((line) => (line.listGross === undefined ? soldGross(line) : decimal(line.listGross))),
  );
  const charged = sumDecimals(lines.map(soldGross));
  if (placed && compareDecimal(subtractDecimal(listed, takenOff), charged) === 0) {
    return {
      lines: withFamilies(lines, records, rowIndex).map((line, i) =>
        withEntries(line, byLine.get(i)),
      ),
      ...(onBill.length === 0 ? {} : { billAdjustments: onBill }),
    };
  }
  return { lines: perDish(lines) };
}

/**
 * Marks each filed row of a dish family — the dish groups an adjustment's splits joined — with the
 * index of the family's first row. A dish group no split joined to another is left unmarked.
 */
function withFamilies(
  lines: TillSaleLine[],
  records: readonly { splits: readonly { from: string; to: string }[] }[],
  rowIndex: ReadonlyMap<string | undefined, number>,
): TillSaleLine[] {
  if (!lines.some((line) => line.net !== undefined)) return lines;
  const first = lines.map((_, i) => i);
  const find = (i: number): number => {
    while (first[i] !== i) i = first[i] = first[first[i]!]!;
    return i;
  };
  const join = (a: number, b: number) => {
    const [x, y] = [find(a), find(b)];
    first[Math.max(x, y)] = Math.min(x, y);
  };
  for (const { splits } of records) {
    for (const { from, to } of splits) {
      const [a, b] = [rowIndex.get(from), rowIndex.get(to)];
      if (a !== undefined && b !== undefined) join(a, b);
    }
  }
  const at = new Map(lines.map((line, i) => [line, i]));
  const groups = groupByParent(lines);
  for (const { dish, options } of groups) {
    for (const option of options) join(at.get(dish)!, at.get(option)!);
  }
  const dishGroups = new Map<number, number>();
  for (const { dish } of groups) {
    const family = find(at.get(dish)!);
    dishGroups.set(family, (dishGroups.get(family) ?? 0) + 1);
  }
  return lines.map((line, i) => {
    const family = find(i);
    return line.net !== undefined && dishGroups.get(family)! > 1
      ? { ...line, dishFamily: family }
      : line;
  });
}

function withEntries(line: TillSaleLine, entries: ReceiptAdjustment[] | undefined): TillSaleLine {
  return entries === undefined ? line : { ...line, adjustments: entries };
}

/**
 * One entry per dish, on the dish's row, for what its changed rows lost: a comp when every one of
 * them now costs nothing.
 */
function perDish(lines: TillSaleLine[]): TillSaleLine[] {
  const entries = new Map<TillSaleLine, ReceiptAdjustment[]>();
  for (const { dish, options } of groupByParent(lines)) {
    const changed = [dish, ...options].filter((line) => line.listGross !== undefined);
    if (changed.length === 0) continue;
    const lost = sumDecimals(
      changed.map((line) => subtractDecimal(decimal(line.listGross!), soldGross(line))),
    );
    const comp = changed.every((line) => isZeroDecimal(soldGross(line)));
    entries.set(dish, [{ kind: comp ? "comp" : "discount", amount: lost }]);
  }
  return lines.map((line) => withEntries(line, entries.get(line)));
}
