import type { WorkingOrderStore } from "../state/working-order.js";
import type { TillBillDiscountRow } from "./bill-discount-row.js";

/** The Remove of the last discount drawn in `root` that was given on any of `lineIds`, else the
 * open button of the basket row holding one of them, else null. */
export async function discountedRowControl(
  root: ParentNode,
  store: WorkingOrderStore,
  lineIds: readonly string[],
): Promise<HTMLElement | null> {
  const given = [...root.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")].filter(
    ({ discount }) =>
      discount.target.kind === "line" &&
      discount.origin !== "bill_share" &&
      discount.lines.some(({ lineId }) => lineIds.includes(lineId)),
  );
  const last = given.at(-1);
  if (last !== undefined) {
    await last.updateComplete;
    const remove = last.renderRoot.querySelector<HTMLElement>("[data-discount-remove]");
    if (remove !== null) return remove;
  }
  const at = store.lines.findIndex((line) =>
    (line.portionLineIds ?? [line.workingOrderLineId]).some(
      (id) => id !== undefined && lineIds.includes(id),
    ),
  );
  return at < 0 ? null : root.querySelector<HTMLElement>(`[data-draft-row="${at}"]`);
}
