import type { WorkingOrderStore } from "../state/working-order.js";
import type { TillBillDiscountRow } from "./bill-discount-row.js";

const enabled = (control: HTMLElement | null): control is HTMLElement =>
  control !== null && (control as HTMLElement & { disabled?: boolean }).disabled !== true;

/** The enabled Remove of the last discount drawn in `root` that was given on any of `given`, else
 * the enabled open or details button of the basket row holding one of `row`, else null. */
export async function discountedRowControl(
  root: ParentNode,
  store: WorkingOrderStore,
  given: readonly string[],
  row: readonly string[],
): Promise<HTMLElement | null> {
  const drawn = [...root.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")].filter(
    ({ discount }) =>
      discount.target.kind === "line" &&
      discount.origin !== "bill_share" &&
      discount.lines.some(({ lineId }) => given.includes(lineId)),
  );
  const last = drawn.at(-1);
  if (last !== undefined) {
    await last.updateComplete;
    const remove = last.renderRoot.querySelector<HTMLElement>("[data-discount-remove]");
    if (enabled(remove)) return remove;
  }
  const at = store.lines.findIndex((line) =>
    (line.portionLineIds ?? [line.workingOrderLineId]).some(
      (id) => id !== undefined && row.includes(id),
    ),
  );
  if (at < 0) return null;
  const controls = root.querySelectorAll<HTMLElement>(
    `[data-draft-row="${at}"], [data-line-detail="${at}"]`,
  );
  return [...controls].find(enabled) ?? null;
}
