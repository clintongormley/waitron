import { expect } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import type { TillApp } from "./till-app.js";
import type { NoLongerApplies } from "./state/discount-check-words.js";
import type { DiscountSheet, TillDiscountsCheckDialog } from "./widgets/discounts-check-dialog.js";
import type { TillSupervisorOverrideDialog } from "./widgets/supervisor-override-dialog.js";

/** The refusal dt-c 1 answers: the Set lunch's 50% no longer applies. */
export const menuGone = {
  discountId: "d-50",
  why: "set_menu_gone",
  on: { kind: "set_menu", targetName: "Set lunch" },
  action: "discount_percent",
  percentBp: 5000,
  amount: null,
} satisfies NoLongerApplies;

export const refused = (...discounts: object[]) => ({
  code: "adjustment.no_longer_applies",
  status: 409,
  workingOrderId: "wo-4",
  discounts,
});

/** `menuGone` as the bill holds it. */
export const heldMenu: PendingDiscountView = {
  id: "d-50",
  lines: [],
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

/** Where `question`'s window and the frost behind it start and end, once it stands still. */
async function questionPlace(question: DiscountSheet) {
  await question.updateComplete;
  const shared = question.shadowRoot!.querySelector("wt-step-sheet")!;
  await shared.updateComplete;
  const panel = shared.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
  await slidIn(panel);
  const { left, right, width } = panel.getBoundingClientRect();
  const frost = getComputedStyle(panel, "::backdrop");
  const px = (...lengths: string[]) => lengths.reduce((sum, length) => sum + parseFloat(length), 0);
  return {
    middle: (left + right) / 2,
    width,
    frostStart: px(frost.borderLeftWidth, frost.paddingLeft),
    frostEnd: innerWidth - px(frost.borderRightWidth, frost.paddingRight),
  };
}

const orderColumn = (el: TillApp) =>
  (
    el
      .shadowRoot!.querySelector("till-table-order-screen")
      ?.shadowRoot!.querySelector("[data-draft-pane]") ??
    el.shadowRoot!.querySelector("till-counter-screen")!.shadowRoot!.querySelector(".basket-cell")!
  ).getBoundingClientRect();

/** `question` is inside the order column, and the menu beside it and the column's line are clear. */
export async function expectInOrderColumn(el: TillApp, question: DiscountSheet): Promise<void> {
  const place = await questionPlace(question);
  const column = orderColumn(el);
  expect(column.left).toBeGreaterThan(0);
  expect(place.middle).toBeCloseTo((column.left + column.right) / 2, 0);
  expect(place.width).toBeCloseTo(Math.min(576, column.width), 0);
  expect(place.frostStart).toBeCloseTo(column.left + 1, 0);
  expect(place.frostEnd).toBeCloseTo(column.right, 0);
}

/** `question` and its frost have the whole screen, as on a phone. */
export async function expectAcrossScreen(question: DiscountSheet): Promise<void> {
  const place = await questionPlace(question);
  expect(place.middle).toBeCloseTo(innerWidth / 2, 0);
  expect(place.width).toBeCloseTo(Math.min(576, innerWidth), 0);
  expect([place.frostStart, place.frostEnd]).toEqual([0, innerWidth]);
}

const pinWindow = (pin: TillSupervisorOverrideDialog) =>
  pin
    .shadowRoot!.querySelector("wt-dialog")!
    .shadowRoot!.querySelector("dialog")!
    .getBoundingClientRect();

/** The approver's window is centred in the order column and fits inside it. */
export function expectPinInOrderColumn(el: TillApp, pin: TillSupervisorOverrideDialog): void {
  const { left, right } = pinWindow(pin);
  const column = orderColumn(el);
  expect(column.left).toBeGreaterThan(0);
  expect((left + right) / 2).toBeCloseTo((column.left + column.right) / 2, 0);
  expect(left).toBeGreaterThan(column.left);
  expect(right).toBeLessThan(column.right);
}

/** The approver's window is centred in the screen, as on a phone. */
export function expectPinInMiddle(pin: TillSupervisorOverrideDialog): void {
  const { left, right } = pinWindow(pin);
  expect((left + right) / 2).toBeCloseTo(innerWidth / 2, 0);
}
