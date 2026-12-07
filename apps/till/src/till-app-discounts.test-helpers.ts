import type { PendingDiscountView } from "@waitron/shared";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import type { TillApp } from "./till-app.js";
import type { TillDiscountsCheckDialog } from "./widgets/discounts-check-dialog.js";

/** The refusal dt-c 1 answers: the Set lunch's 50% no longer applies. */
export const menuGone = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Set lunch" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
};

export const refused = (...discounts: object[]) => ({
  code: "adjustment.no_longer_applies",
  status: 409,
  workingOrderId: "wo-4",
  discounts,
});

/** `menuGone` as the bill holds it. */
export const heldMenu: PendingDiscountView = {
  id: "d-50",
  lineIds: [],
  target: { kind: "set_menu", lineId: "line-1" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
  takes: "0.00",
  holds: "set_menu_gone",
  origin: "given",
  reasonName: "Regular",
};

export const sheet = (el: TillApp) =>
  el.shadowRoot!.querySelector<TillDiscountsCheckDialog>("till-discounts-check-dialog");
export const inSheet = (el: TillApp, selector: string) => [
  ...(sheet(el)?.shadowRoot?.querySelectorAll<HTMLElement>(selector) ?? []),
];
export const sentences = (el: TillApp) =>
  inSheet(el, "[data-check-sentence]").map((node) => node.textContent!.trim());

/** The bar that says what was done. */
export const bar = (el: TillApp) =>
  el.shadowRoot!.querySelector<WtToast>("wt-toast[data-submitted-toast]")!;
export const said = (toast: WtToast) =>
  toast.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim() ?? "";
