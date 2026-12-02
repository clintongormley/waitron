import type { saleLines } from "@waitron/db";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  isZeroDecimal,
  shareByWeight,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import { soldGross } from "./receipt-lines.js";
import type { RestatedInvoice } from "./restated-invoice.js";
import type { TillSaleLine } from "./till-sale.js";

type InvoiceRow = Pick<typeof saleLines.$inferSelect, "id" | "setMenuRole" | "setMenuPart">;

/**
 * The invoice's receipt `lines`, one per entry of `dishes` in order and then the advances, as the
 * corrected bill `restated` shows them: each line keeps its quantity and prints what was given back
 * off it as a discount beneath it, a full one when nothing is left of its price. What was given
 * back off divided set menus' shares prints on the set menus' own rows; as a dish names no set
 * menu, it is shared over them by their price, as core's `setMenuPartsLeft` shares it. A full
 * invoice's lines state filed figures instead (`filedAfter`).
 */
export function withRestatedDiscounts(
  lines: readonly TillSaleLine[],
  dishes: readonly InvoiceRow[],
  restated: RestatedInvoice,
): TillSaleLine[] {
  const rows = new Map(restated.rows.map((row) => [row.line.id, row]));
  const shares = new Map<string, Decimal>();
  const menus = dishes.filter(
    (row) => row.setMenuRole === "set_menu" && row.setMenuPart !== null && row.setMenuPart < 0,
  );
  const sharesTaken = sumDecimals(restated.rows.map((row) => row.setMenuPartTaken));
  if (menus.length > 0 && !isZeroDecimal(sharesTaken)) {
    const weights = shareByWeight(
      sharesTaken,
      menus.map((row) => centsToDecimal(-row.setMenuPart!)),
    );
    menus.forEach((row, i) => shares.set(row.id, weights[i]!));
  }
  return lines.map((line, i) => {
    const dish = dishes[i];
    if (dish === undefined) return line;
    const row = rows.get(dish.id);
    if (line.net !== undefined) return row === undefined ? line : filedAfter(line, line.net, row);
    const off = addDecimal(row?.discount ?? ZERO, shares.get(dish.id) ?? ZERO);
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
  });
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
