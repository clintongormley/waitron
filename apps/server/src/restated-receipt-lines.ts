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
 * menu, it is shared over them by their price, as core's `setMenuPartsLeft` shares it.
 */
export function withRestatedDiscounts(
  lines: readonly TillSaleLine[],
  dishes: readonly InvoiceRow[],
  restated: RestatedInvoice,
): TillSaleLine[] {
  const taken = new Map<string, Decimal>(
    restated.rows.map(({ line, discount }) => [line.id, discount]),
  );
  const menus = dishes.filter(
    (row) => row.setMenuRole === "set_menu" && row.setMenuPart !== null && row.setMenuPart < 0,
  );
  const sharesTaken = sumDecimals(restated.rows.map((row) => row.setMenuPartTaken));
  if (menus.length > 0 && !isZeroDecimal(sharesTaken)) {
    const shares = shareByWeight(
      sharesTaken,
      menus.map((row) => centsToDecimal(-row.setMenuPart!)),
    );
    menus.forEach((row, i) => taken.set(row.id, addDecimal(taken.get(row.id)!, shares[i]!)));
  }
  return lines.map((line, i) => {
    const off = dishes[i] === undefined ? undefined : taken.get(dishes[i].id);
    if (off === undefined || isZeroDecimal(off)) return line;
    const sold = soldGross(line);
    const left = subtractDecimal(sold, off);
    const listGross = line.listGross ?? sold;
    return {
      ...line,
      gross: line.setMenuPart === undefined ? left : addDecimal(decimal(line.setMenuPart), left),
      listGross,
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
